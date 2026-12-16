// tests/clinic-data-reset.test.mjs
// Patient deletion, "start fresh" clinic reset and finance entry edits.
// Fake data only.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import {
  setClinicResetStoreForTesting,
  deletePatientRecordsServer,
  deleteAllPatientsServer,
  wipeClinicDataServer,
  phoneMatchKey,
} from '../src/lib/server/clinic-data-reset.ts'
import { buildRevenueEditPatch } from '../src/lib/finance-entry-edit.ts'
import { buildUnifiedFinancialReport, resolveAppointmentFinancials } from '../src/lib/financial-reporting.ts'

function memoryStore(seed) {
  const docs = new Map(Object.entries(seed))
  return {
    docs,
    async queryAllByField(collection, field, value) {
      const out = []
      for (const [path, data] of docs.entries()) {
        const [col, id, ...rest] = path.split('/')
        if (col !== collection || rest.length) continue
        if (String(data?.[field] ?? '') === String(value)) out.push({ id, ...data })
      }
      return out
    },
    async deleteMany(paths) {
      for (const p of paths) docs.delete(p)
      return new Set(paths).size
    },
    async listIdsWithPrefix(collection, prefix) {
      const ids = []
      for (const path of docs.keys()) {
        const [col, id] = path.split('/')
        if (col === collection && id.startsWith(prefix)) ids.push(id)
      }
      return ids.sort()
    },
  }
}

function seed() {
  return {
    'clinics/c1': { slug: 'demo', doctorName: 'Dr Test' },
    'clinics/c2': { slug: 'other' },
    'branches/b1': { clinic_id: 'c1', name: 'Main' },
    'services/s1': { clinic_id: 'c1', name: 'Consult', price: 200 },
    'rx_protocols/r1': { clinic_id: 'c1', name: 'Flu' },
    'clinic_lab_tests/t1': { clinicId: 'c1', name: 'CBC' },
    // Patient A (two visits, one with +20 format)
    'appointments/a1': { clinic_id: 'c1', phone: '01000000001', patientId: 'p1', date: '2026-12-10' },
    'appointments/a2': { clinicId: 'c1', phone: '+201000000001', date: '2026-12-11' },
    // Patient B
    'appointments/a3': { clinic_id: 'c1', phone: '01000000002', date: '2026-12-11' },
    // Other clinic, same phone as A: must never be touched
    'appointments/x1': { clinic_id: 'c2', phone: '01000000001', date: '2026-12-11' },
    'clinic_patients/p1': { clinicId: 'c1', phone: '01000000001', normalizedPhone: '01000000001' },
    'clinic_patients/p2': { clinicId: 'c1', phone: '01000000002' },
    'clinic_patients/px': { clinicId: 'c2', phone: '01000000001' },
    'prescriptions/rx1': { clinic_id: 'c1', patientPhone: '01000000001', appointmentId: 'a1' },
    'prescriptions/rx2': { clinic_id: 'c1', patientPhone: '01000000002' },
    'invoices/a1': { clinic_id: 'c1', patientPhone: '01000000001' },
    'patient_accounts/pa1': { clinic_id: 'c1', phone: '01000000001' },
    'clinic_lab_orders/o1': { clinicId: 'c1', patientId: 'p1', orderDate: '2026-12-11' },
    'clinic_lab_results/lr1': { clinicId: 'c1', orderId: 'o1' },
    'whatsapp_jobs/w1': { clinicId: 'c1', appointmentId: 'a1' },
    'notifications/n1': { clinicId: 'c1', recipientType: 'patient', recipientTarget: '01000000001' },
    'notifications/n2': { clinicId: 'c1', recipientType: 'staff', recipientTarget: 'doctor' },
    'clinic_expenses/e1': { clinicId: 'c1', amount: 50 },
    'clinic_expenses/ex': { clinicId: 'c2', amount: 70 },
    'clinic_purchases/pu1': { clinicId: 'c1', totalAmount: 100 },
    'clinic_inventory_items/i1': { clinicId: 'c1', name: 'Gloves' },
    'clinic_counters/c1_patient_code_4d': { lastValue: 1005 },
    'clinic_counters/c1_lab_q_b1_2026-12-11': { lastValue: 3 },
    'clinic_counters/c1_x_patient_code_4d': { lastValue: 1200 }, // clinic "c1_x" shares the prefix
    'clinic_daily_counters/c1_b1_2026-12-11': { clinicId: 'c1' },
    'clinic_daily_counters/c1_x_2026-12-11': { clinicId: 'c1_x' },
  }
}

test('phoneMatchKey treats local and international forms as one phone', () => {
  assert.equal(phoneMatchKey('01000000001'), phoneMatchKey('+201000000001'))
  assert.equal(phoneMatchKey('201000000001'), phoneMatchKey('010 0000 0001'))
  assert.equal(phoneMatchKey('12'), '')
})

test('deleting one patient removes all their records in this clinic only', async () => {
  const store = memoryStore(seed())
  setClinicResetStoreForTesting(store)
  try {
    const res = await deletePatientRecordsServer({ clinicId: 'c1', phone: '01000000001' })
    for (const p of ['appointments/a1', 'appointments/a2', 'clinic_patients/p1', 'prescriptions/rx1', 'invoices/a1',
      'patient_accounts/pa1', 'clinic_lab_orders/o1', 'clinic_lab_results/lr1', 'whatsapp_jobs/w1', 'notifications/n1']) {
      assert.equal(store.docs.has(p), false, `${p} should be deleted`)
    }
    for (const p of ['appointments/a3', 'appointments/x1', 'clinic_patients/p2', 'clinic_patients/px', 'prescriptions/rx2', 'notifications/n2']) {
      assert.equal(store.docs.has(p), true, `${p} must stay`)
    }
    assert.deepEqual(res.affectedDates, ['2026-12-10', '2026-12-11'])
    assert.deepEqual(res.affectedLabDates, ['2026-12-11'])
    await assert.rejects(() => deletePatientRecordsServer({ clinicId: 'c1', phone: '01999999999' }), /PATIENT_NOT_FOUND/)
  } finally {
    setClinicResetStoreForTesting(null)
  }
})

test('delete all patients keeps finance, settings and other clinics, resets patient codes', async () => {
  const store = memoryStore(seed())
  setClinicResetStoreForTesting(store)
  try {
    await deleteAllPatientsServer({ clinicId: 'c1' })
    const left = [...store.docs.keys()]
    assert.ok(!left.some((p) => /^(appointments|prescriptions|invoices|clinic_patients|patient_accounts|clinic_lab_orders)\/(a|rx|p|pa|o)\d/.test(p)))
    assert.ok(store.docs.has('appointments/x1'))
    assert.ok(store.docs.has('clinic_patients/px'))
    assert.ok(store.docs.has('notifications/n2'), 'staff notifications stay')
    assert.ok(store.docs.has('clinic_expenses/e1'), 'finance stays')
    assert.ok(!store.docs.has('clinic_counters/c1_patient_code_4d'))
    assert.ok(!store.docs.has('clinic_daily_counters/c1_b1_2026-12-11'))
    assert.ok(store.docs.has('clinic_counters/c1_x_patient_code_4d'), 'other clinic counter with a shared prefix stays')
    assert.ok(store.docs.has('clinic_daily_counters/c1_x_2026-12-11'), 'other clinic daily counter stays')
  } finally {
    setClinicResetStoreForTesting(null)
  }
})

test('reset clinic wipes every record but keeps the account, settings and other clinics', async () => {
  const store = memoryStore(seed())
  setClinicResetStoreForTesting(store)
  try {
    const res = await wipeClinicDataServer({ clinicId: 'c1' })
    assert.ok(res.totalDeleted > 10)
    const kept = ['clinics/c1', 'branches/b1', 'services/s1', 'rx_protocols/r1', 'clinic_lab_tests/t1',
      'clinics/c2', 'appointments/x1', 'clinic_patients/px', 'clinic_expenses/ex',
      'clinic_counters/c1_x_patient_code_4d', 'clinic_daily_counters/c1_x_2026-12-11']
    for (const p of kept) assert.ok(store.docs.has(p), `${p} must stay`)
    const gone = ['notifications/n2', 'clinic_expenses/e1', 'clinic_purchases/pu1', 'clinic_inventory_items/i1',
      'clinic_counters/c1_patient_code_4d', 'clinic_counters/c1_lab_q_b1_2026-12-11', 'appointments/a3']
    for (const p of gone) assert.ok(!store.docs.has(p), `${p} should be deleted`)
  } finally {
    setClinicResetStoreForTesting(null)
  }
})

test('revenue edit patch rewrites price and paid, keeps an edit history', () => {
  const appt = { servicePrice: 300, originalPrice: 300, discount: { amount: 50 }, paymentStatus: 'paid', paymentMethod: 'cash' }
  const patch = buildRevenueEditPatch(appt, { netPrice: 200, paidAmount: 120, paymentMethod: 'instapay' }, 'doc', '2026-12-16T00:00:00Z')
  const fin = resolveAppointmentFinancials({ ...appt, ...patch })
  assert.equal(fin.netPrice, 200)
  assert.equal(fin.paidAmt, 120)
  assert.equal(fin.dueAmt, 80)
  assert.equal(fin.paymentBucket, 'instapay')
  assert.equal(patch.financeEditHistory.length, 1)
  assert.throws(() => buildRevenueEditPatch(appt, { netPrice: 100, paidAmount: 150 }, 'doc', 'now'), /INVALID_PAID_AMOUNT/)
  assert.throws(() => buildRevenueEditPatch(appt, { netPrice: -1, paidAmount: 0 }, 'doc', 'now'), /INVALID_AMOUNT/)
})

test('removed revenue entries leave every financial total', () => {
  const appointments = [
    { id: 'a', date: '2026-12-10', servicePrice: 250, paymentStatus: 'paid', paymentMethod: 'cash' },
    { id: 'b', date: '2026-12-10', servicePrice: 400, paymentStatus: 'paid', paymentMethod: 'cash', financeRemoved: true },
  ]
  const report = buildUnifiedFinancialReport({
    appointments, expenses: [], purchases: [], inventoryItems: [], labOrders: [], branches: [],
    fromDate: '2026-12-01', toDate: '2026-12-31', branchId: 'all',
  })
  assert.equal(report.summary.totalCollected, 250)
  assert.equal(resolveAppointmentFinancials(appointments[1]).paidAmt, 0)
})

test('destructive routes are server-side, doctor-only and the reset asks for the password', () => {
  const patients = fs.readFileSync('src/app/api/clinic/[slug]/patients/delete/route.ts', 'utf8')
  const reset = fs.readFileSync('src/app/api/clinic/[slug]/reset/route.ts', 'utf8')
  const finance = fs.readFileSync('src/app/api/clinic/[slug]/finance/entries/route.ts', 'utf8')
  for (const src of [patients, reset, finance]) {
    assert.match(src, /getCurrentClinicStaff/)
    assert.match(src, /role !== 'doctor'/)
    assert.match(src, /sameOriginMutation/)
  }
  assert.match(reset, /verifyPassword\(password/)
  assert.match(reset, /TOO_MANY_ATTEMPTS/)
  const page = fs.readFileSync('src/app/clinic/[slug]/admin/patients/page.tsx', 'utf8')
  assert.doesNotMatch(page, /deleteDoc\(/, 'patients page must not delete from the browser (rules deny it)')
})
