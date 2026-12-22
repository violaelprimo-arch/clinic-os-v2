import 'server-only'

import { LEGACY_TO_TENANT_MAPPINGS, computePayloadChecksum } from './firestore-migration'

export const CLINIC_SCOPED_EXTRA_COLLECTIONS: Array<{
  collection: string
  clinicIdField: 'clinicId' | 'clinic_id'
}> = [
  { collection: 'notification_outbox', clinicIdField: 'clinicId' },
  { collection: 'push_outbox', clinicIdField: 'clinicId' },
  { collection: 'whatsapp_logs', clinicIdField: 'clinicId' },
  { collection: 'clinic_lab_partners', clinicIdField: 'clinicId' },
  { collection: 'user_clinic_links', clinicIdField: 'clinicId' },
]

export const DELETION_STEP_ORDER = [
  'block_access_and_revoke_sessions',
  'disable_bookings_and_cancel_tasks',
  'delete_firestore_records',
  'delete_storage_media',
  'remove_mappings_and_bindings',
  'write_audit_and_verify_cleanup',
] as const

export type DeletionStepName = (typeof DELETION_STEP_ORDER)[number]

export interface ClinicDeletionAdapter {
  readDoc: (path: string) => Promise<Record<string, any> | null>
  writeDoc: (path: string, data: Record<string, any>, merge?: boolean) => Promise<void>
  deleteDoc: (path: string) => Promise<void>
  queryByField: (collection: string, field: string, value: string, limit?: number) => Promise<Array<Record<string, any>>>
  deleteStorageObject?: (objectPath: string) => Promise<boolean>
  invalidateCache?: (clinicId: string, slug: string) => Promise<void>
}

export interface ClinicDeletionInventory {
  clinicId: string
  slug: string
  clinicName: string
  countsByCollection: Record<string, number>
  totalRecords: number
  mediaPaths: string[]
  totalMediaFiles: number
  pendingTasksCount: number
  inventoryHash: string
  confirmationToken: string
  generatedAt: string
  retentionPolicy: {
    auditRetentionDays: number
    requiresVerifiedBackup: boolean
  }
}

export interface ClinicDeletionJobState {
  jobId: string
  clinicId: string
  slug: string
  status: 'in_progress' | 'completed' | 'failed_partial'
  ownerEmail: string
  startedAt: string
  updatedAt: string
  completedAt?: string
  completedSteps: DeletionStepName[]
  deletedCountsByCollection: Record<string, number>
  deletedMediaCount: number
  cancelledTasksCount: number
  verificationRemainingCount?: number
  verified: boolean
  lastError?: string
}

function getDeletionSecret(): string {
  return (
    process.env.CLINIC_SESSION_SECRET ||
    process.env.AUTH_SECRET ||
    process.env.OWNER_ACCESS_SECRET ||
    'dev-clinic-deletion-secret'
  )
}

async function signConfirmationToken(payload: Record<string, unknown>): Promise<string> {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(getDeletionSecret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(encoded))
  return `${encoded}.${Buffer.from(new Uint8Array(sig)).toString('base64url')}`
}

export async function verifyDeletionConfirmationToken(
  token: string,
  expected: { clinicId: string; slug: string; ownerEmail: string },
): Promise<{ valid: boolean; inventoryHash?: string; reason?: string }> {
  const parts = String(token || '').split('.')
  if (parts.length !== 2) return { valid: false, reason: 'INVALID_TOKEN_FORMAT' }
  const [encoded, sigB64] = parts
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(getDeletionSecret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  )
  const sigBytes = Buffer.from(sigB64, 'base64url')
  const ok = await crypto.subtle.verify('HMAC', key, sigBytes, new TextEncoder().encode(encoded))
  if (!ok) return { valid: false, reason: 'INVALID_TOKEN_SIGNATURE' }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
    if (parsed.clinicId !== expected.clinicId || parsed.slug !== expected.slug) {
      return { valid: false, reason: 'CLINIC_MISMATCH' }
    }
    if (String(parsed.ownerEmail || '').toLowerCase() !== expected.ownerEmail.toLowerCase()) {
      return { valid: false, reason: 'OWNER_MISMATCH' }
    }
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return { valid: false, reason: 'TOKEN_EXPIRED' }
    }
    return { valid: true, inventoryHash: String(parsed.inventoryHash || '') }
  } catch {
    return { valid: false, reason: 'TOKEN_PARSE_ERROR' }
  }
}

export function extractClinicMediaStoragePaths(clinic: Record<string, any>, clinicId: string): string[] {
  const candidates = [
    clinic.logoUrl,
    clinic.thermalMonoLogoUrl,
    clinic.heroImage,
    clinic.doctorImage,
    clinic.prescriptionTemplateUrl,
    clinic.labSettings?.logoUrl,
    clinic.labSettings?.report?.templateUrl,
    clinic.labSettings?.report?.signatureUrl,
    clinic.labSettings?.report?.stampUrl,
  ]
  const paths = new Set<string>()
  for (const raw of candidates) {
    if (typeof raw !== 'string' || !raw.trim()) continue
    // Only delete clinic-owned Firebase Storage paths, never shared/brand static assets
    if (raw.includes(`/clinics/${clinicId}/`) || raw.includes(`clinics%2F${clinicId}%2F`)) {
      const match = raw.match(/\/o\/([^?]+)/)
      if (match?.[1]) {
        paths.add(decodeURIComponent(match[1]))
      } else if (raw.startsWith(`clinics/${clinicId}/`)) {
        paths.add(raw)
      }
    }
  }
  return Array.from(paths)
}

export async function inventoryClinicForDeletion(
  adapter: ClinicDeletionAdapter,
  clinicId: string,
  ownerEmail: string,
): Promise<ClinicDeletionInventory> {
  const clinic = await adapter.readDoc(`clinics/${clinicId}`)
  if (!clinic) {
    throw new Error('CLINIC_NOT_FOUND')
  }

  const slug = String(clinic.slug || '').trim().toLowerCase()
  const clinicName = String(clinic.clinicName || clinic.name || slug || clinicId)
  const countsByCollection: Record<string, number> = { clinics: 1 }
  let totalRecords = 1
  let pendingTasksCount = 0

  for (const mapping of LEGACY_TO_TENANT_MAPPINGS) {
    const docs = await adapter.queryByField(mapping.legacyCollection, mapping.clinicIdField, clinicId, 1000)
    countsByCollection[mapping.legacyCollection] = docs.length
    totalRecords += docs.length
    if (mapping.legacyCollection === 'whatsapp_jobs') {
      pendingTasksCount += docs.filter((d) =>
        ['pending', 'scheduled', 'waiting_for_connection', 'queued'].includes(String(d.status || '')),
      ).length
    }
  }

  for (const extra of CLINIC_SCOPED_EXTRA_COLLECTIONS) {
    const docs = await adapter.queryByField(extra.collection, extra.clinicIdField, clinicId, 1000)
    countsByCollection[extra.collection] = docs.length
    totalRecords += docs.length
    if (extra.collection === 'push_outbox' || extra.collection === 'notification_outbox') {
      pendingTasksCount += docs.filter((d) => String(d.status || '') === 'pending').length
    }
  }

  const waCfg = await adapter.readDoc(`clinic_whatsapp_configs/${clinicId}`)
  if (waCfg) {
    countsByCollection.clinic_whatsapp_configs = 1
    totalRecords += 1
  }

  const mediaPaths = extractClinicMediaStoragePaths(clinic, clinicId)
  const inventoryHash = await computePayloadChecksum({ clinicId, slug, countsByCollection, mediaPaths })
  const confirmationToken = await signConfirmationToken({
    clinicId,
    slug,
    ownerEmail,
    inventoryHash,
    exp: Date.now() + 15 * 60 * 1000,
  })

  return {
    clinicId,
    slug,
    clinicName,
    countsByCollection,
    totalRecords,
    mediaPaths,
    totalMediaFiles: mediaPaths.length,
    pendingTasksCount,
    inventoryHash,
    confirmationToken,
    generatedAt: new Date().toISOString(),
    retentionPolicy: {
      auditRetentionDays: 1825,
      requiresVerifiedBackup: true,
    },
  }
}

export async function executeClinicDeletion(
  adapter: ClinicDeletionAdapter,
  params: {
    clinicId: string
    ownerEmail: string
    confirmSlug: string
    confirmationToken: string
    backupVerified: boolean
    retentionAcknowledged: boolean
    backupRef?: string
    jobId?: string
  },
): Promise<ClinicDeletionJobState> {
  if (!params.backupVerified) throw new Error('BACKUP_VERIFICATION_REQUIRED')
  if (!params.retentionAcknowledged) throw new Error('RETENTION_ACKNOWLEDGEMENT_REQUIRED')

  const clinic = await adapter.readDoc(`clinics/${params.clinicId}`)
  const existingAudit = await adapter.readDoc(`deleted_clinics_audit/${params.clinicId}`)
  if (!clinic && existingAudit) {
    // Idempotent replay after already-completed deletion
    return {
      jobId: params.jobId || `del_${params.clinicId}`,
      clinicId: params.clinicId,
      slug: String(existingAudit.slug || params.confirmSlug),
      status: 'completed',
      ownerEmail: params.ownerEmail,
      startedAt: String(existingAudit.deletedAt || new Date().toISOString()),
      updatedAt: new Date().toISOString(),
      completedAt: String(existingAudit.deletedAt || new Date().toISOString()),
      completedSteps: [...DELETION_STEP_ORDER],
      deletedCountsByCollection: existingAudit.deletedCountsByCollection || {},
      deletedMediaCount: Number(existingAudit.deletedMediaCount || 0),
      cancelledTasksCount: Number(existingAudit.cancelledTasksCount || 0),
      verificationRemainingCount: 0,
      verified: true,
    }
  }
  if (!clinic) throw new Error('CLINIC_NOT_FOUND')

  const slug = String(clinic.slug || '').trim().toLowerCase()
  if (params.confirmSlug.trim().toLowerCase() !== slug) {
    throw new Error('CONFIRM_SLUG_MISMATCH')
  }

  const tokenCheck = await verifyDeletionConfirmationToken(params.confirmationToken, {
    clinicId: params.clinicId,
    slug,
    ownerEmail: params.ownerEmail,
  })
  if (!tokenCheck.valid) {
    throw new Error(tokenCheck.reason || 'INVALID_CONFIRMATION_TOKEN')
  }

  const jobId = params.jobId || `del_${params.clinicId}`
  const existingJob = (await adapter.readDoc(`clinic_deletion_jobs/${jobId}`)) as ClinicDeletionJobState | null
  const state: ClinicDeletionJobState = existingJob && existingJob.clinicId === params.clinicId
    ? { ...existingJob, status: 'in_progress', updatedAt: new Date().toISOString(), lastError: undefined }
    : {
        jobId,
        clinicId: params.clinicId,
        slug,
        status: 'in_progress',
        ownerEmail: params.ownerEmail,
        startedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        completedSteps: [],
        deletedCountsByCollection: {},
        deletedMediaCount: 0,
        cancelledTasksCount: 0,
        verified: false,
      }

  const persistJob = async () => {
    state.updatedAt = new Date().toISOString()
    await adapter.writeDoc(`clinic_deletion_jobs/${jobId}`, state, true)
  }

  try {
    // Step 1: Immediate access block & session revocation
    if (!state.completedSteps.includes('block_access_and_revoke_sessions')) {
      const nextVersion = Number(clinic.credentialsVersion || 0) + 1000
      await adapter.writeDoc(
        `clinics/${params.clinicId}`,
        {
          isActive: false,
          isDeleted: true,
          status: 'deleted',
          deletedAt: state.startedAt,
          deletedBy: params.ownerEmail,
          credentialsVersion: nextVersion,
        },
        true,
      )
      if (slug) {
        await adapter.writeDoc(
          `slug_directory/${slug}`,
          {
            clinicId: params.clinicId,
            slug,
            status: 'deleted',
            deletedAt: state.startedAt,
            updatedAt: new Date().toISOString(),
          },
          true,
        )
      }
      if (adapter.invalidateCache) {
        await adapter.invalidateCache(params.clinicId, slug).catch(() => {})
      }
      state.completedSteps.push('block_access_and_revoke_sessions')
      await persistJob()
    }

    // Step 2: Disable bookings & cancel pending WhatsApp/Push/Notification tasks
    if (!state.completedSteps.includes('disable_bookings_and_cancel_tasks')) {
      let cancelled = 0
      for (const taskCol of ['whatsapp_jobs', 'push_outbox', 'notification_outbox']) {
        const rows = await adapter.queryByField(taskCol, 'clinicId', params.clinicId, 1000)
        for (const row of rows) {
          if (['pending', 'scheduled', 'waiting_for_connection', 'queued'].includes(String(row.status || ''))) {
            await adapter.writeDoc(
              `${taskCol}/${row.id}`,
              { status: 'cancelled_clinic_deleted', cancelledAt: new Date().toISOString() },
              true,
            )
            cancelled++
          }
        }
      }
      state.cancelledTasksCount += cancelled
      state.completedSteps.push('disable_bookings_and_cancel_tasks')
      await persistJob()
    }

    // Step 3: Delete eligible Firestore records & tenant subcollections
    if (!state.completedSteps.includes('delete_firestore_records')) {
      for (const mapping of LEGACY_TO_TENANT_MAPPINGS) {
        const docs = await adapter.queryByField(mapping.legacyCollection, mapping.clinicIdField, params.clinicId, 1000)
        let deletedHere = 0
        for (const doc of docs) {
          await adapter.deleteDoc(`${mapping.legacyCollection}/${doc.id}`)
          deletedHere++
        }
        state.deletedCountsByCollection[mapping.legacyCollection] =
          (state.deletedCountsByCollection[mapping.legacyCollection] || 0) + deletedHere

        // Also delete any migrated subcollection documents under clinics/{clinicId}/{subcollection}
        const subColPath = `clinics/${params.clinicId}/${mapping.targetSubcollection}`
        const subDocs = await adapter.queryByField(subColPath, 'clinicId', params.clinicId, 1000).catch(() => [])
        for (const sDoc of subDocs) {
          await adapter.deleteDoc(`${subColPath}/${sDoc.id}`)
        }
      }

      for (const extra of CLINIC_SCOPED_EXTRA_COLLECTIONS) {
        if (extra.collection === 'user_clinic_links') continue
        const docs = await adapter.queryByField(extra.collection, extra.clinicIdField, params.clinicId, 1000)
        let deletedHere = 0
        for (const doc of docs) {
          await adapter.deleteDoc(`${extra.collection}/${doc.id}`)
          deletedHere++
        }
        state.deletedCountsByCollection[extra.collection] =
          (state.deletedCountsByCollection[extra.collection] || 0) + deletedHere
      }

      state.completedSteps.push('delete_firestore_records')
      await persistJob()
    }

    // Step 4: Delete associated clinic-scoped storage media
    if (!state.completedSteps.includes('delete_storage_media')) {
      const mediaPaths = extractClinicMediaStoragePaths(clinic, params.clinicId)
      if (adapter.deleteStorageObject) {
        for (const objectPath of mediaPaths) {
          const ok = await adapter.deleteStorageObject(objectPath)
          if (ok) state.deletedMediaCount++
        }
      }
      state.completedSteps.push('delete_storage_media')
      await persistJob()
    }

    // Step 5: Remove slug/user/WhatsApp mappings, custom domain bindings & root clinic doc
    if (!state.completedSteps.includes('remove_mappings_and_bindings')) {
      const links = await adapter.queryByField('user_clinic_links', 'clinicId', params.clinicId, 500)
      for (const link of links) {
        await adapter.deleteDoc(`user_clinic_links/${link.id}`)
      }
      await adapter.deleteDoc(`clinic_whatsapp_configs/${params.clinicId}`).catch(() => {})
      await adapter.deleteDoc(`clinics/${params.clinicId}`)
      state.deletedCountsByCollection.clinics = 1
      if (adapter.invalidateCache) {
        await adapter.invalidateCache(params.clinicId, slug).catch(() => {})
      }
      state.completedSteps.push('remove_mappings_and_bindings')
      await persistJob()
    }

    // Step 6: Preserve minimal legal deletion audit & verify 0 remaining tenant records
    let remaining = 0
    for (const mapping of LEGACY_TO_TENANT_MAPPINGS) {
      const left = await adapter.queryByField(mapping.legacyCollection, mapping.clinicIdField, params.clinicId, 10)
      remaining += left.length
    }
    const rootStillExists = await adapter.readDoc(`clinics/${params.clinicId}`)
    if (rootStillExists) remaining += 1

    state.verificationRemainingCount = remaining
    if (remaining > 0) {
      state.status = 'failed_partial'
      state.verified = false
      state.lastError = `CLEANUP_VERIFICATION_FAILED:${remaining}_RECORDS_REMAIN`
      await persistJob()
      return state
    }

    const completedAt = new Date().toISOString()
    const retentionUntil = new Date(Date.now() + 1825 * 24 * 60 * 60 * 1000).toISOString()
    await adapter.writeDoc(
      `deleted_clinics_audit/${params.clinicId}`,
      {
        clinicId: params.clinicId,
        slug,
        deletedAt: completedAt,
        deletedBy: params.ownerEmail,
        backupRef: params.backupRef || 'owner-verified',
        deletedCountsByCollection: state.deletedCountsByCollection,
        deletedMediaCount: state.deletedMediaCount,
        cancelledTasksCount: state.cancelledTasksCount,
        retentionUntil,
      },
      true,
    )

    state.completedSteps.push('write_audit_and_verify_cleanup')
    state.status = 'completed'
    state.completedAt = completedAt
    state.verified = true
    await persistJob()
    return state
  } catch (err) {
    state.status = 'failed_partial'
    state.verified = false
    state.lastError = err instanceof Error ? err.message : 'UNKNOWN_DELETION_ERROR'
    await persistJob().catch(() => {})
    throw err
  }
}
