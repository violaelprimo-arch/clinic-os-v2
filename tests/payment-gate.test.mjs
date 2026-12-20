import test from 'node:test'
import assert from 'node:assert/strict'

import { executeQueueTransition } from '../src/lib/server/queue-transition.ts'
import {
  answerPaymentCheck,
  appointmentFee,
  buildPendingPaymentCheck,
  isPaymentCheckPending,
  needsPaymentCheck,
} from '../src/lib/payment-gate.ts'

function makeQueue(extra = {}) {
  const docs = new Map([
    ['appointments/a1', { id: 'a1', clinic_id: 'c1', branch_id: 'main', date: '2026-12-04', queue_number: 1, patientName: 'مريض تجريبي 1', status: 'waiting', servicePrice: 400, paymentStatus: 'unpaid', ...extra.a1 }],
    ['appointments/a2', { id: 'a2', clinic_id: 'c1', branch_id: 'main', date: '2026-12-04', queue_number: 2, patientName: 'مريض تجريبي 2', status: 'waiting', servicePrice: 400, paymentStatus: 'paid', ...extra.a2 }],
  ])
  const notifications = []
  const deps = {
    now: () => Date.parse('2026-12-04T10:00:00.000Z'),
    getToday: () => '2026-12-04',
    readDocument: async (p) => docs.get(p) || null,
    queryDocumentsByFields: async (col) =>
      col === 'appointments'
        ? Array.from(docs.entries()).filter(([k]) => k.startsWith('appointments/')).map(([, v]) => ({ ...v }))
        : [],
    commitDocumentPatches: async (patches) => {
      for (const p of patches) docs.set(p.path, { ...(docs.get(p.path) || {}), ...p.data })
    },
    createServerNotification: async (n) => { notifications.push(n); return 'n' },
    dispatchPatientPushNotification: async () => ({}),
    scheduleBackgroundTask: (fn) => { void fn() },
  }
  return { docs, deps, notifications }
}

const doctor = { clinicId: 'c1', user: { role: 'doctor', name: 'د. تجربة' } }
const assistant = { clinicId: 'c1', user: { role: 'assistant', branchId: 'main', name: 'استقبال' } }

test('payment gate helpers', () => {
  assert.equal(needsPaymentCheck({ servicePrice: 300, paymentStatus: 'unpaid' }), true)
  assert.equal(needsPaymentCheck({ servicePrice: 300, paymentStatus: 'paid' }), false)
  assert.equal(needsPaymentCheck({ servicePrice: 0 }), false, 'free visits are never gated')
  assert.equal(appointmentFee({ price: '250' }), 250)
  const pending = buildPendingPaymentCheck('2026-12-04T10:00:00.000Z', 'doctor')
  assert.equal(isPaymentCheckPending({ paymentCheck: pending }), true)
  const answered = answerPaymentCheck(pending, 'unpaid', '2026-12-04T10:01:00.000Z', 'reception')
  assert.equal(answered.status, 'unpaid')
  assert.equal(answered.requestedAt, pending.requestedAt)
})

test('doctor calling an unpaid patient asks reception instead of starting the visit', async () => {
  const { docs, deps, notifications } = makeQueue()
  const res = await executeQueueTransition({ slug: 'demo', staff: doctor, appointmentId: 'a1', action: 'start' }, deps)
  assert.equal(res.ok, true)
  assert.equal(res.body.paymentCheckRequestedId, 'a1')
  assert.equal(res.body.calledId, null)
  const a1 = docs.get('appointments/a1')
  assert.equal(a1.status, 'waiting', 'patient stays in the queue')
  assert.equal(a1.paymentStatus, 'unpaid', 'the call must not mark the visit as paid')
  assert.equal(a1.paymentCheck.status, 'pending')
  assert.equal(notifications.length, 1)
  assert.equal(notifications[0].type, 'payment_check')
  assert.equal(notifications[0].recipientType, 'staff')
})

test('doctor calling a paid patient starts normally', async () => {
  const { docs, deps } = makeQueue()
  const res = await executeQueueTransition({ slug: 'demo', staff: doctor, appointmentId: 'a2', action: 'start' }, deps)
  assert.equal(res.ok, true)
  assert.equal(res.body.paymentCheckRequestedId, null)
  assert.equal(docs.get('appointments/a2').status, 'in_progress')
})

test('reception can still call in a patient (they collect at the desk)', async () => {
  const { docs, deps } = makeQueue()
  const res = await executeQueueTransition({ slug: 'demo', staff: assistant, appointmentId: 'a1', action: 'start' }, deps)
  assert.equal(res.ok, true)
  assert.equal(docs.get('appointments/a1').status, 'in_progress')
})

test('doctor skip does not auto-start an unpaid next patient', async () => {
  const { docs, deps } = makeQueue({ a1: { status: 'in_progress', paymentStatus: 'paid' }, a2: { paymentStatus: 'unpaid' } })
  const res = await executeQueueTransition({ slug: 'demo', staff: doctor, appointmentId: 'a1', action: 'skip' }, deps)
  assert.equal(res.ok, true)
  assert.equal(docs.get('appointments/a1').status, 'skipped')
  assert.equal(docs.get('appointments/a2').status, 'waiting')
  assert.equal(docs.get('appointments/a2').paymentCheck.status, 'pending')
})
