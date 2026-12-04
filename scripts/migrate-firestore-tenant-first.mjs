import fs from 'node:fs'
import path from 'node:path'
import {
  computePayloadChecksum,
  runTenantFirstMigration,
  rollbackTenantFirstMigration,
} from '../src/lib/server/firestore-migration.ts'

const args = new Set(process.argv.slice(2))
const execute = args.has('--execute')
const rollback = args.has('--rollback')
const backupVerified = args.has('--backup-verified')
const approved = args.has('--approved')

const clinicArg = process.argv.find((a) => a.startsWith('--clinic='))
const clinicId = clinicArg ? clinicArg.split('=')[1] : undefined

console.log('[Firestore Migration CLI]', {
  mode: rollback ? 'rollback' : execute ? 'execute' : 'dry-run',
  clinicId: clinicId || 'ALL',
  backupVerified,
  approved,
})

// Uses firebase-rest when configured, or exits cleanly with guidance in dry-run
const {
  firebaseServerConfigured,
  queryDocuments,
  queryAllDocumentsByField,
  readDocument,
  writeDocument,
  deleteDocument,
} = await import('../src/lib/server/firebase-rest.ts')

if (!firebaseServerConfigured()) {
  console.log('FIREBASE_SERVER_NOT_CONFIGURED: skipping live Firestore connection.')
  process.exit(0)
}

const store = {
  readDoc: (p) => readDocument(p),
  writeDoc: (p, data, merge) => writeDocument(p, data, merge),
  deleteDoc: (p) => deleteDocument(p),
  queryByField: (col, field, val, limit = 500) =>
    queryAllDocumentsByField(col, field, val, limit),
  listClinics: () => queryDocuments('clinics'),
}

if (rollback) {
  const reportArg = process.argv.find((a) => a.startsWith('--report='))
  if (!reportArg) {
    console.error('Missing --report=<path-to-migration-report.json>')
    process.exit(1)
  }
  const reportPath = path.resolve(reportArg.split('=')[1])
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'))
  const res = await rollbackTenantFirstMigration(store, report.writtenTargetPaths || [], { approved })
  console.log('Rollback result:', res)
  process.exit(0)
}

const clinics = await store.listClinics()
const backupChecksum = await computePayloadChecksum({ count: clinics.length, ids: clinics.map((c) => c.id) })

const report = await runTenantFirstMigration(store, {
  clinicId,
  dryRun: !execute,
  backupVerified,
  backupChecksum,
  approved,
})

console.log(JSON.stringify(report, null, 2))
