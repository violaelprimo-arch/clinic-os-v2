// Old-patient import, full export and trial result. Made-up people only.
import test from 'node:test'
import assert from 'node:assert/strict'
import { parsePatientSheet, normalizeImportPhone, normalizeImportDate } from '../src/lib/patient-import.ts'
import { createInMemoryErpStore, setErpStoreForTesting, importClinicPatientsServer, allocateOrGetClinicPatientServer } from '../src/lib/server/erp-store.ts'
import { buildClinicExport } from '../src/lib/clinic-export.ts'
import { buildTrialReport, trialReportWindow } from '../src/lib/trial-report.ts'
import { mergeLandingConfig, trialSubmissionSchema } from '../src/lib/landing-config.ts'

const row = (name, phone, extra = {}) => ({ name, phone, age: '', birthDate: '', gender: '', previousFileNumber: '', notes: '', ...extra })

test('sheet: header under a title, lost zero, Arabic digits, bad rows and repeats', () => {
  const r = parsePatientSheet([
    ['كشف مرضى العيادة'],
    ['م', 'اسم المريض', 'رقم الموبايل', 'السن', 'رقم الملف', 'ملاحظات'],
    ['1', 'تجربة أول', '1000000001', '40', '77', 'حساسية بنسلين'],
    ['2', 'تجربة ثاني', '٠١٠٠٠٠٠٠٠٠٢', '', '', ''],
    ['3', 'تجربة أول', '01000000001', '', '', ''],
    ['4', '', '01000000003', '', '', ''],
    ['5', 'تجربة رابع', '123', '', '', ''],
    ['', '', '', '', '', ''],
  ])
  assert.deepEqual(r.rows.map((x) => x.phone), ['+201000000001', '+201000000002'])
  assert.equal(r.rows[0].previousFileNumber, '77')
  assert.equal(r.rows[0].notes, 'حساسية بنسلين')
  assert.equal(r.duplicates, 1)
  assert.deepEqual(r.rejected, [{ row: 6, problem: 'name' }, { row: 7, problem: 'phone' }])
  assert.deepEqual(parsePatientSheet([['اسم المريض'], ['تجربة']]).missingColumns, ['phone'])
  assert.equal(normalizeImportPhone('01000000001 / 01100000001'), '+201000000001')
  assert.equal(normalizeImportDate('5/3/1980'), '1980-03-05')
  assert.equal(normalizeImportDate('31/2/1980'), '')
})

test('import: unique codes, safe to repeat, one clinic only, later booking reuses the file', async () => {
  const store = createInMemoryErpStore()
  setErpStoreForTesting(store)
  try {
    const before = await allocateOrGetClinicPatientServer({ clinicId: 'c1', name: 'موجود', phone: '+201000000009' })
    const rows = [row('موجود', '+201000000009'), row('تجربة أول', '+201000000001', { notes: 'قديم' }), row('تجربة ثاني', '+201000000001')]
    assert.deepEqual(await importClinicPatientsServer('c1', rows), { created: 2, existing: 1 })
    assert.deepEqual(await importClinicPatientsServer('c1', rows), { created: 0, existing: 3 })
    const files = await store.queryAllByField('clinic_patients', 'clinicId', 'c1')
    assert.equal(files.length, 3)
    assert.equal(new Set(files.map((f) => f.patientCode)).size, 3)
    const booked = await allocateOrGetClinicPatientServer({ clinicId: 'c1', name: 'تجربة أول', phone: '+201000000001' })
    assert.equal(booked.id, files.find((f) => f.name === 'تجربة أول').id)
    assert.ok(!files.some((f) => f.id !== before.id && f.patientCode === before.patientCode))
    const next = await allocateOrGetClinicPatientServer({ clinicId: 'c1', name: 'جديد', phone: '+201000000005' })
    assert.ok(!files.some((f) => f.patientCode === next.patientCode))
    assert.equal((await store.queryAllByField('clinic_patients', 'clinicId', 'c2')).length, 0)
  } finally { setErpStoreForTesting(null) }
})

test('import continues with 5-digit codes after 9999', async () => {
  const store = createInMemoryErpStore({ 'clinic_counters/c1_patient_code_4d': { lastValue: 9998 } })
  setErpStoreForTesting(store)
  try {
    await importClinicPatientsServer('c1', [row('أ أ', '+201000000001'), row('ب ب', '+201000000002'), row('ت ت', '+201000000003')])
    const codes = (await store.queryAllByField('clinic_patients', 'clinicId', 'c1')).map((f) => f.patientCode)
    assert.deepEqual(codes, ['9999', '10001', '10002'])
  } finally { setErpStoreForTesting(null) }
})

test('export joins files with visits across phone formats and keeps medicines', () => {
  const data = buildClinicExport({
    files: [{ id: 'f', name: 'تجربة أول', phone: '+201000000001', patientCode: '1001', importedNotes: 'قديم' }],
    visits: [
      { id: 'a', patientName: 'تجربة أول', phone: '01000000001', date: '2026-12-01', status: 'completed' },
      { id: 'b', patientName: 'تجربة أول', phone: '01000000001', date: '2026-12-09', status: 'cancelled' },
    ],
    prescriptions: [{ id: 'r', patientName: 'تجربة أول', patientPhone: '01000000001', date: '2026-12-01', drugs: [{ name: 'دواء', dosage: 'قرص', duration: '5 أيام', notes: '' }] }],
  })
  assert.equal(data.patients.length, 1)
  assert.equal(data.patients[0].visits, 1)
  assert.equal(data.patients[0].lastVisit, '2026-12-01')
  assert.equal(data.patients[0].notes, 'قديم')
  assert.equal(data.visits.length, 2)
  assert.equal(data.prescriptions[0].drugs, 'دواء - قرص - 5 أيام')
})

test('trial result counts only the trial period, and only appears near the end', () => {
  const clinic = { isTrial: true, activationDate: '2027-01-01', expirationDate: '2027-01-07' }
  assert.equal(trialReportWindow(clinic, new Date('2027-01-03T10:00:00Z')).visible, false)
  const range = trialReportWindow(clinic, new Date('2027-01-06T10:00:00Z'))
  assert.equal(range.visible, true)
  assert.equal(trialReportWindow({ ...clinic, isTrial: false }), null)
  const report = buildTrialReport(range, [
    { patientName: 'أ', phone: '01000000001', createdAt: '2027-01-02T20:30:00Z', source: 'online', trackOpenedAt: 'x', status: 'completed' },
    { patientName: 'ب', phone: '01000000002', createdAt: '2027-01-02T12:00:00Z', source: 'in_clinic', bookedBy: {}, status: 'completed' },
    { patientName: 'ج', phone: '01000000003', createdAt: '2027-01-02T12:00:00Z', source: 'online', status: 'cancelled' },
    { patientName: 'د', phone: '01000000004', createdAt: '2026-12-20T12:00:00Z', source: 'online', status: 'completed' },
  ], [{ createdAt: '2027-01-02T20:30:00Z' }, { createdAt: '2026-12-02T20:30:00Z' }])
  assert.deepEqual(
    [report.onlineBookings, report.nightBookings, report.trackedPatients, report.completedVisits, report.patients, report.prescriptions],
    [1, 1, 1, 2, 3, 1],
  )
})

test('landing: saved orders gain the guarantees once; the form keeps the help requests', () => {
  const order = mergeLandingConfig({ sectionOrder: ['hero', 'steps', 'pricing'] }).sectionOrder
  assert.deepEqual(order, ['hero', 'steps', 'guarantees', 'pricing'])
  assert.deepEqual(mergeLandingConfig({ sectionOrder: order }).sectionOrder, order)
  const base = { doctorName: 'تجربة', clinicName: 'تجربة', phone: '01000000001', email: 'a@example.com' }
  assert.equal(trialSubmissionSchema.parse({ ...base, wantsTraining: true }).wantsTraining, true)
  assert.equal(trialSubmissionSchema.parse(base).wantsDataTransfer, false)
})
