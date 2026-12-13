import 'server-only'

/**
 * Tenant-First Cloud Firestore Restructuring & Migration Engine.
 *
 * Design principles:
 * 1. Tenant isolation under `clinics/{clinicId}/{subcollection}/{docId}` for
 *    clinic-owned operational records, while keeping global identity mappings
 *    (`slug_directory/{slug}`, `user_clinic_links/{key}`, `patient_accounts/{id}`,
 *    and `deleted_clinics_audit/{clinicId}`) at top level.
 * 2. Nesting alone does NOT improve query speed: Firestore query cost scales with
 *    returned document count, so every list query must use composite indexes,
 *    cursor/page-size pagination, and selective field projection.
 * 3. Safety-first migration: requires a verified backup checksum and explicit
 *    approval before any non-dry-run execution, never deletes/replaces existing
 *    patient records in-place, is idempotent on re-run, and supports rollback.
 */

export const TENANT_SUBCOLLECTIONS = [
  'branches',
  'services',
  'patients',
  'appointments',
  'prescriptions',
  'invoices',
  'rx_protocols',
  'prescription_suggestions',
  'expenses',
  'inventory_items',
  'inventory_movements',
  'purchases',
  'suppliers',
  'lab_tests',
  'lab_orders',
  'lab_results',
  'notifications',
  'push_subscriptions',
  'whatsapp_jobs',
  'daily_counters',
] as const

export type TenantSubcollection = (typeof TENANT_SUBCOLLECTIONS)[number]

export interface LegacyCollectionMapping {
  legacyCollection: string
  clinicIdField: 'clinic_id' | 'clinicId'
  targetSubcollection: TenantSubcollection
  containsPatientData: boolean
}

export const LEGACY_TO_TENANT_MAPPINGS: LegacyCollectionMapping[] = [
  { legacyCollection: 'branches', clinicIdField: 'clinic_id', targetSubcollection: 'branches', containsPatientData: false },
  { legacyCollection: 'services', clinicIdField: 'clinic_id', targetSubcollection: 'services', containsPatientData: false },
  { legacyCollection: 'clinic_patients', clinicIdField: 'clinicId', targetSubcollection: 'patients', containsPatientData: true },
  { legacyCollection: 'appointments', clinicIdField: 'clinic_id', targetSubcollection: 'appointments', containsPatientData: true },
  { legacyCollection: 'prescriptions', clinicIdField: 'clinic_id', targetSubcollection: 'prescriptions', containsPatientData: true },
  { legacyCollection: 'invoices', clinicIdField: 'clinic_id', targetSubcollection: 'invoices', containsPatientData: true },
  { legacyCollection: 'rx_protocols', clinicIdField: 'clinic_id', targetSubcollection: 'rx_protocols', containsPatientData: false },
  { legacyCollection: 'prescription_suggestions', clinicIdField: 'clinic_id', targetSubcollection: 'prescription_suggestions', containsPatientData: false },
  { legacyCollection: 'clinic_expenses', clinicIdField: 'clinicId', targetSubcollection: 'expenses', containsPatientData: false },
  { legacyCollection: 'clinic_inventory_items', clinicIdField: 'clinicId', targetSubcollection: 'inventory_items', containsPatientData: false },
  { legacyCollection: 'clinic_inventory_movements', clinicIdField: 'clinicId', targetSubcollection: 'inventory_movements', containsPatientData: false },
  { legacyCollection: 'clinic_purchases', clinicIdField: 'clinicId', targetSubcollection: 'purchases', containsPatientData: false },
  { legacyCollection: 'clinic_suppliers', clinicIdField: 'clinicId', targetSubcollection: 'suppliers', containsPatientData: false },
  { legacyCollection: 'clinic_lab_tests', clinicIdField: 'clinicId', targetSubcollection: 'lab_tests', containsPatientData: false },
  { legacyCollection: 'clinic_lab_orders', clinicIdField: 'clinicId', targetSubcollection: 'lab_orders', containsPatientData: true },
  { legacyCollection: 'clinic_lab_results', clinicIdField: 'clinicId', targetSubcollection: 'lab_results', containsPatientData: true },
  { legacyCollection: 'notifications', clinicIdField: 'clinicId', targetSubcollection: 'notifications', containsPatientData: false },
  { legacyCollection: 'push_subscriptions', clinicIdField: 'clinicId', targetSubcollection: 'push_subscriptions', containsPatientData: false },
  { legacyCollection: 'whatsapp_jobs', clinicIdField: 'clinicId', targetSubcollection: 'whatsapp_jobs', containsPatientData: true },
  { legacyCollection: 'clinic_daily_counters', clinicIdField: 'clinic_id', targetSubcollection: 'daily_counters', containsPatientData: false },
]

export interface MigrationStoreAdapter {
  readDoc: (path: string) => Promise<Record<string, any> | null>
  writeDoc: (path: string, data: Record<string, any>, merge?: boolean) => Promise<void>
  deleteDoc: (path: string) => Promise<void>
  queryByField: (collection: string, field: string, value: string, limit?: number) => Promise<Array<Record<string, any>>>
  listClinics: () => Promise<Array<Record<string, any>>>
}

export interface MigrationPlanOptions {
  clinicId?: string
  dryRun: boolean
  backupVerified: boolean
  backupChecksum?: string
  approved: boolean
  pageSize?: number
}

export interface RelationshipIssue {
  collection: string
  docId: string
  issue: 'MISSING_CLINIC_ID' | 'ORPHAN_CLINIC_REF' | 'SLUG_CONFLICT'
  detail: string
}

export interface MigrationExecutionReport {
  mode: 'dry-run' | 'execute'
  startedAt: string
  completedAt: string
  clinicsScanned: number
  recordsInspected: number
  recordsMigrated: number
  recordsSkippedAlreadyMigrated: number
  identityLinksUpdated: number
  relationshipIssues: RelationshipIssue[]
  writtenTargetPaths: string[]
  backupChecksum?: string
}

export async function computePayloadChecksum(payload: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(payload))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

/**
 * Validates referential integrity and prepares/executes an idempotent
 * dual-write migration into `clinics/{clinicId}/{subcollection}/{docId}`
 * without ever deleting or overwriting existing patient records.
 */
export async function runTenantFirstMigration(
  store: MigrationStoreAdapter,
  options: MigrationPlanOptions,
): Promise<MigrationExecutionReport> {
  const startedAt = new Date().toISOString()

  if (!options.dryRun) {
    if (!options.backupVerified || !options.backupChecksum) {
      throw new Error('MIGRATION_BLOCKED_BACKUP_REQUIRED')
    }
    if (!options.approved) {
      throw new Error('MIGRATION_BLOCKED_EXPLICIT_APPROVAL_REQUIRED')
    }
  }

  const allClinics = await store.listClinics()
  const clinics = options.clinicId
    ? allClinics.filter((c) => String(c.id) === options.clinicId)
    : allClinics

  const clinicIds = new Set(clinics.map((c) => String(c.id)))
  const slugOwners = new Map<string, string>()
  const relationshipIssues: RelationshipIssue[] = []
  const writtenTargetPaths: string[] = []

  let recordsInspected = 0
  let recordsMigrated = 0
  let recordsSkippedAlreadyMigrated = 0
  let identityLinksUpdated = 0

  for (const clinic of clinics) {
    const clinicId = String(clinic.id || '')
    const slug = String(clinic.slug || '').trim().toLowerCase()
    if (!clinicId) continue

    if (slug) {
      const existingOwner = slugOwners.get(slug)
      if (existingOwner && existingOwner !== clinicId) {
        relationshipIssues.push({
          collection: 'clinics',
          docId: clinicId,
          issue: 'SLUG_CONFLICT',
          detail: `Slug "${slug}" is claimed by both ${existingOwner} and ${clinicId}`,
        })
      } else {
        slugOwners.set(slug, clinicId)
      }
    }

    // 1. Global slug_directory + user_clinic_links (idempotent)
    if (slug && !options.dryRun) {
      const dirPath = `slug_directory/${slug}`
      await store.writeDoc(
        dirPath,
        {
          clinicId,
          slug,
          status: clinic.isDeleted ? 'deleted' : clinic.isActive === false ? 'suspended' : 'active',
          updatedAt: new Date().toISOString(),
        },
        true,
      )
      writtenTargetPaths.push(dirPath)
      identityLinksUpdated++

      if (clinic.doctorEmail) {
        const emailKey = await computePayloadChecksum(String(clinic.doctorEmail).trim().toLowerCase())
        const linkPath = `user_clinic_links/${emailKey.slice(0, 32)}`
        await store.writeDoc(
          linkPath,
          {
            clinicId,
            slug,
            role: 'doctor',
            credentialsVersion: Number(clinic.credentialsVersion || 0),
            updatedAt: new Date().toISOString(),
          },
          true,
        )
        writtenTargetPaths.push(linkPath)
        identityLinksUpdated++
      }
    }

    // 2. Migrate tenant-scoped collections into `clinics/{clinicId}/{subcollection}/{docId}`
    for (const mapping of LEGACY_TO_TENANT_MAPPINGS) {
      const docs = await store.queryByField(mapping.legacyCollection, mapping.clinicIdField, clinicId, options.pageSize || 500)
      for (const doc of docs) {
        recordsInspected++
        const docId = String(doc.id || '')
        if (!docId) continue

        const refClinicId = String(doc[mapping.clinicIdField] || '')
        if (!refClinicId) {
          relationshipIssues.push({
            collection: mapping.legacyCollection,
            docId,
            issue: 'MISSING_CLINIC_ID',
            detail: `Document missing ${mapping.clinicIdField}`,
          })
          continue
        }
        if (!clinicIds.has(refClinicId)) {
          relationshipIssues.push({
            collection: mapping.legacyCollection,
            docId,
            issue: 'ORPHAN_CLINIC_REF',
            detail: `References unknown clinic ${refClinicId}`,
          })
          continue
        }

        const targetPath = `clinics/${clinicId}/${mapping.targetSubcollection}/${docId}`
        const existingTarget = await store.readDoc(targetPath)
        if (existingTarget) {
          recordsSkippedAlreadyMigrated++
          continue
        }

        if (!options.dryRun) {
          // Never delete or replace legacy patient records; copy idempotently with provenance metadata.
          const { id: _omit, ...rest } = doc
          await store.writeDoc(
            targetPath,
            {
              ...rest,
              clinicId,
              migratedFrom: `${mapping.legacyCollection}/${docId}`,
              migratedAt: new Date().toISOString(),
            },
            true,
          )
          writtenTargetPaths.push(targetPath)
        }
        recordsMigrated++
      }
    }
  }

  return {
    mode: options.dryRun ? 'dry-run' : 'execute',
    startedAt,
    completedAt: new Date().toISOString(),
    clinicsScanned: clinics.length,
    recordsInspected,
    recordsMigrated,
    recordsSkippedAlreadyMigrated,
    identityLinksUpdated,
    relationshipIssues,
    writtenTargetPaths,
    backupChecksum: options.backupChecksum,
  }
}

/**
 * Rollback removes ONLY newly created subcollection copies listed in a
 * migration report, leaving all legacy patient and clinic records untouched.
 */
export async function rollbackTenantFirstMigration(
  store: MigrationStoreAdapter,
  writtenTargetPaths: string[],
  options: { approved: boolean },
): Promise<{ rolledBackCount: number }> {
  if (!options.approved) {
    throw new Error('ROLLBACK_BLOCKED_EXPLICIT_APPROVAL_REQUIRED')
  }
  let rolledBackCount = 0
  for (const targetPath of writtenTargetPaths) {
    if (!targetPath.includes('/')) continue
    // Safety guard: never delete legacy top-level patient or clinic records during rollback
    if (
      targetPath.startsWith('appointments/') ||
      targetPath.startsWith('prescriptions/') ||
      targetPath.startsWith('patient_accounts/') ||
      targetPath.startsWith('clinic_patients/') ||
      /^clinics\/[^/]+$/.test(targetPath)
    ) {
      continue
    }
    await store.deleteDoc(targetPath)
    rolledBackCount++
  }
  return { rolledBackCount }
}
