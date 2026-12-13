import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computePayloadChecksum,
  runTenantFirstMigration,
  rollbackTenantFirstMigration,
} from '../src/lib/server/firestore-migration.ts'
import {
  inventoryClinicForDeletion,
  executeClinicDeletion,
} from '../src/lib/server/clinic-deletion.ts'

function createSyntheticDb() {
  const docs = new Map()
  const deletedStorage = []
  const invalidatedCaches = []

  const seed = (path, data) => {
    docs.set(path, { ...data })
  }

  const adapter = {
    readDoc: async (path) => {
      const val = docs.get(path)
      if (!val) return null
      const id = path.split('/').pop()
      return { id, ...val }
    },
    writeDoc: async (path, data, merge = true) => {
      const prev = merge ? docs.get(path) || {} : {}
      docs.set(path, { ...prev, ...data })
    },
    deleteDoc: async (path) => {
      docs.delete(path)
    },
    queryByField: async (collection, field, value) => {
      const prefix = `${collection}/`
      const out = []
      for (const [k, v] of docs.entries()) {
        if (!k.startsWith(prefix)) continue
        const rest = k.slice(prefix.length)
        if (rest.includes('/')) continue
        if (String(v?.[field] || '') === String(value)) {
          out.push({ id: rest, ...v })
        }
      }
      return out
    },
    listClinics: async () => {
      const out = []
      for (const [k, v] of docs.entries()) {
        if (!k.startsWith('clinics/')) continue
        const rest = k.slice('clinics/'.length)
        if (rest.includes('/')) continue
        out.push({ id: rest, ...v })
      }
      return out
    },
    deleteStorageObject: async (objectPath) => {
      deletedStorage.push(objectPath)
      return true
    },
    invalidateCache: async (clinicId, slug) => {
      invalidatedCaches.push({ clinicId, slug })
    },
  }

  return { docs, seed, adapter, deletedStorage, invalidatedCaches }
}

test('1. Tenant-first migration dry-run, idempotent execute & safe rollback preserve legacy patient records', async () => {
  const { docs, seed, adapter } = createSyntheticDb()
  seed('clinics/synth-mig-1', {
    slug: 'synth-mig-1',
    clinicName: 'Synthetic Migration Clinic',
    doctorEmail: 'doc@synth-mig.test',
    credentialsVersion: 2,
    isActive: true,
  })
  seed('appointments/appt-1', { clinic_id: 'synth-mig-1', patientName: 'مريض تجريبي', date: '2026-12-04' })
  seed('prescriptions/rx-1', { clinic_id: 'synth-mig-1', patientPhone: '01000000001' })

  const dryReport = await runTenantFirstMigration(adapter, {
    clinicId: 'synth-mig-1',
    dryRun: true,
    backupVerified: false,
    approved: false,
  })
  assert.equal(dryReport.mode, 'dry-run')
  assert.equal(dryReport.recordsInspected, 2)
  assert.equal(dryReport.recordsMigrated, 2)
  assert.equal(dryReport.relationshipIssues.length, 0)
  assert.equal(docs.has('clinics/synth-mig-1/appointments/appt-1'), false)

  await assert.rejects(
    () =>
      runTenantFirstMigration(adapter, {
        clinicId: 'synth-mig-1',
        dryRun: false,
        backupVerified: false,
        approved: true,
      }),
    /MIGRATION_BLOCKED_BACKUP_REQUIRED/,
  )

  const checksum = await computePayloadChecksum({ count: 1 })
  const execReport = await runTenantFirstMigration(adapter, {
    clinicId: 'synth-mig-1',
    dryRun: false,
    backupVerified: true,
    backupChecksum: checksum,
    approved: true,
  })
  assert.equal(execReport.recordsMigrated, 2)
  assert.equal(docs.has('clinics/synth-mig-1/appointments/appt-1'), true)
  assert.equal(docs.has('clinics/synth-mig-1/prescriptions/rx-1'), true)
  assert.equal(docs.has('slug_directory/synth-mig-1'), true)
  // Legacy patient records must NEVER be deleted during migration
  assert.equal(docs.has('appointments/appt-1'), true)
  assert.equal(docs.has('prescriptions/rx-1'), true)

  // Idempotent second run skips already-migrated copies
  const rerunReport = await runTenantFirstMigration(adapter, {
    clinicId: 'synth-mig-1',
    dryRun: false,
    backupVerified: true,
    backupChecksum: checksum,
    approved: true,
  })
  assert.equal(rerunReport.recordsMigrated, 0)
  assert.equal(rerunReport.recordsSkippedAlreadyMigrated, 2)

  // Rollback cleans up only newly written subcollection copies
  const rb = await rollbackTenantFirstMigration(adapter, execReport.writtenTargetPaths, { approved: true })
  assert.ok(rb.rolledBackCount >= 2)
  assert.equal(docs.has('clinics/synth-mig-1/appointments/appt-1'), false)
  assert.equal(docs.has('appointments/appt-1'), true)
})

test('2. Audited clinic deletion removes only target synthetic clinic and isolates sibling clinic', async () => {
  const { docs, seed, adapter, deletedStorage, invalidatedCaches } = createSyntheticDb()

  seed('clinics/synth-del-clinic', {
    slug: 'synth-del',
    clinicName: 'Synthetic Delete Clinic',
    credentialsVersion: 3,
    logoUrl: 'https://firebasestorage.googleapis.com/v0/b/clinic-os-d2d1b.appspot.com/o/clinics%2Fsynth-del-clinic%2Flogo.png?alt=media',
    heroImage: '/brand/yalla-clinic/logo-light-bg.png', // shared asset must NOT be deleted
  })
  seed('appointments/del-appt-1', { clinic_id: 'synth-del-clinic', patientName: 'A' })
  seed('prescriptions/del-rx-1', { clinic_id: 'synth-del-clinic', patientPhone: '01011111111' })
  seed('whatsapp_jobs/del-wa-1', { clinicId: 'synth-del-clinic', status: 'pending' })
  seed('push_outbox/del-push-1', { clinicId: 'synth-del-clinic', status: 'pending' })
  seed('clinic_whatsapp_configs/synth-del-clinic', { mode: 'vps' })

  // Sibling clinic that MUST remain completely untouched
  seed('clinics/synth-keep-clinic', { slug: 'synth-keep', clinicName: 'Keep Clinic', isActive: true })
  seed('appointments/keep-appt-1', { clinic_id: 'synth-keep-clinic', patientName: 'B' })

  const inv = await inventoryClinicForDeletion(adapter, 'synth-del-clinic', 'yallacodex@gmail.com')
  assert.equal(inv.totalRecords, 6)
  assert.equal(inv.totalMediaFiles, 1)
  assert.equal(inv.pendingTasksCount, 2)

  // Rejects mismatched slug
  await assert.rejects(
    () =>
      executeClinicDeletion(adapter, {
        clinicId: 'synth-del-clinic',
        ownerEmail: 'yallacodex@gmail.com',
        confirmSlug: 'wrong-slug',
        confirmationToken: inv.confirmationToken,
        backupVerified: true,
        retentionAcknowledged: true,
      }),
    /CONFIRM_SLUG_MISMATCH/,
  )

  const job = await executeClinicDeletion(adapter, {
    clinicId: 'synth-del-clinic',
    ownerEmail: 'yallacodex@gmail.com',
    confirmSlug: 'synth-del',
    confirmationToken: inv.confirmationToken,
    backupVerified: true,
    retentionAcknowledged: true,
    backupRef: 'backup-2026-12-04',
  })

  assert.equal(job.status, 'completed')
  assert.equal(job.verified, true)
  assert.equal(job.verificationRemainingCount, 0)
  assert.equal(job.cancelledTasksCount, 2)
  assert.equal(job.deletedMediaCount, 1)
  assert.deepEqual(deletedStorage, ['clinics/synth-del-clinic/logo.png'])
  assert.ok(invalidatedCaches.length >= 1)

  // Target clinic records deleted; tombstone + legal audit preserved
  assert.equal(docs.has('clinics/synth-del-clinic'), false)
  assert.equal(docs.has('appointments/del-appt-1'), false)
  assert.equal(docs.has('prescriptions/del-rx-1'), false)
  assert.equal(docs.get('slug_directory/synth-del')?.status, 'deleted')
  assert.equal(docs.get('deleted_clinics_audit/synth-del-clinic')?.slug, 'synth-del')

  // Sibling clinic isolation verified
  assert.equal(docs.has('clinics/synth-keep-clinic'), true)
  assert.equal(docs.has('appointments/keep-appt-1'), true)

  // Idempotent replay after deletion
  const replay = await executeClinicDeletion(adapter, {
    clinicId: 'synth-del-clinic',
    ownerEmail: 'yallacodex@gmail.com',
    confirmSlug: 'synth-del',
    confirmationToken: inv.confirmationToken,
    backupVerified: true,
    retentionAcknowledged: true,
  })
  assert.equal(replay.status, 'completed')
  assert.equal(replay.verified, true)
})
