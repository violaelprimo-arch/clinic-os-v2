// tests/lab-workflow.test.mjs
// Doctor lab requests wait for the lab to book them, results open only after the
// patient did the test, approved radiology reports go out on WhatsApp, and the
// clinic and the lab keep separate stock.
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  isLabOrderAwaitingCheckIn,
  isLabOrderWaitingInQueue,
  isLabOrderPerformed,
  isLabOrderPendingResult,
  isLabOrderResultFinal,
  resolveInventoryItemScope,
} from '../src/lib/clinic-erp.ts'
import { buildLabQueueProjection } from '../src/lib/queue-projections.ts'
import { buildLabResultWhatsAppSummary } from '../src/lib/lab-result-message.ts'
import { buildWpSenderMessage } from '../src/lib/server/whatsapp-scheduler.ts'
import {
  createInMemoryErpStore,
  setErpStoreForTesting,
  createLabOrderServer,
  checkInLabOrderServer,
  upsertInventoryItemServer,
  createPurchaseServer,
} from '../src/lib/server/erp-store.ts'

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())

test('doctor request from a prescription is not booked in the lab queue', async () => {
  const store = createInMemoryErpStore()
  setErpStoreForTesting(store)
  try {
    const order = await createLabOrderServer({
      clinicId: 'c-wf',
      patientId: 'p1',
      patientName: 'مريض تجريبي',
      patientPhone: '01000000001',
      prescriptionId: 'rx-1',
      tests: [
        { testId: 't1', testName: 'CBC', testCode: 'CBC', price: 150 },
        { testId: 't2', testName: 'HbA1c', testCode: 'A1C', price: 200 },
      ],
      requestedBy: 'doctor@example.test',
      assignLabQueue: false,
    })
    assert.equal(order.labQueueNumber, undefined)
    assert.equal(order.awaitingCheckIn, true)
    assert.equal(isLabOrderAwaitingCheckIn(order), true)
    assert.equal(isLabOrderWaitingInQueue(order), false)

    // TV / lab queue projection ignores it.
    const proj = buildLabQueueProjection({
      clinic: { id: 'c-wf', labEnabled: true },
      date: order.orderDate,
      branchId: 'main',
      labOrders: [order],
    })
    assert.equal(proj.totalWaitingLab, 0)

    // The nurse books only the CBC today; the HbA1c stays as a doctor request.
    const { order: booked, remainderOrder } = await checkInLabOrderServer({
      clinicId: 'c-wf',
      orderId: order.id,
      testIndexes: [0],
      paymentStatus: 'paid',
      actor: 'lab@example.test',
    })
    assert.equal(booked.status, 'awaiting_sample')
    assert.equal(booked.awaitingCheckIn, false)
    assert.equal(booked.labQueueNumber, 1)
    assert.equal(booked.orderDate, today)
    assert.deepEqual(booked.tests.map((t) => t.testName), ['CBC'])
    assert.equal(booked.totalPrice, 150)
    assert.equal(booked.paidAmount, 150)
    assert.equal(booked.paymentStatus, 'paid')
    assert.equal(isLabOrderWaitingInQueue(booked), true)

    assert.ok(remainderOrder)
    assert.deepEqual(remainderOrder.tests.map((t) => t.testName), ['HbA1c'])
    assert.equal(isLabOrderAwaitingCheckIn(remainderOrder), true)
    assert.notEqual(remainderOrder.orderNumber, booked.orderNumber)

    // Booking the same request twice is refused.
    await assert.rejects(
      () => checkInLabOrderServer({ clinicId: 'c-wf', orderId: order.id, actor: 'lab@example.test' }),
      /LAB_ORDER_ALREADY_BOOKED/,
    )
    // Another clinic cannot book it.
    await assert.rejects(
      () => checkInLabOrderServer({ clinicId: 'other', orderId: remainderOrder.id, actor: 'x' }),
      /LAB_ORDER_NOT_FOUND/,
    )
  } finally {
    setErpStoreForTesting(null)
  }
})

test('lab portal order with a queue number is booked straight away', async () => {
  const store = createInMemoryErpStore()
  setErpStoreForTesting(store)
  try {
    const order = await createLabOrderServer({
      clinicId: 'c-wf2',
      patientName: 'مريض تجريبي',
      patientPhone: '01000000002',
      tests: [{ testId: 't1', testName: 'CBC', testCode: 'CBC', price: 150 }],
      requestedBy: 'lab@example.test',
      assignLabQueue: true,
    })
    assert.equal(order.awaitingCheckIn, undefined)
    assert.equal(isLabOrderWaitingInQueue(order), true)
  } finally {
    setErpStoreForTesting(null)
  }
})

test('legacy prescription orders without the flag still wait for check-in', () => {
  assert.equal(isLabOrderAwaitingCheckIn({ status: 'requested', prescriptionId: 'rx' }), true)
  assert.equal(isLabOrderAwaitingCheckIn({ status: 'requested', prescriptionId: 'rx', labQueueNumber: 3 }), false)
  assert.equal(isLabOrderAwaitingCheckIn({ status: 'requested' }), false)
  assert.equal(isLabOrderAwaitingCheckIn({ status: 'requested', prescriptionId: 'rx', awaitingCheckIn: false }), false)
})

test('result editors only open orders the patient has done', () => {
  for (const status of ['requested', 'awaiting_sample', 'sample_collected', 'skipped', 'no_show', 'cancelled']) {
    assert.equal(isLabOrderPerformed({ status }), false, status)
  }
  assert.equal(isLabOrderPendingResult({ status: 'in_analysis' }), true)
  assert.equal(isLabOrderPendingResult({ status: 'ready_for_review' }), true)
  assert.equal(isLabOrderPendingResult({ status: 'approved' }), false)
  assert.equal(isLabOrderResultFinal({ status: 'approved' }), true)
  assert.equal(isLabOrderResultFinal({ status: 'delivered' }), true)
})

test('approved radiology report text goes into the WhatsApp message', () => {
  const summary = buildLabResultWhatsAppSummary(
    { orderNumber: 'LAB-1011', orderType: 'radiology', tests: [{ testName: 'CT Chest' }], radiologyModality: 'CT' },
    {
      resultType: 'radiology',
      testNames: ['CT Chest'],
      rows: [],
      radiologyModality: 'CT',
      radiologyFindings: 'Both lung fields are clear.',
      radiologyImpression: 'Normal study.',
      radiologyRecommendations: 'Clinical correlation.',
      radiologyAttachments: [{ url: 'https://example.test/img1.png', name: 'a', type: 'image/png', uploadedAt: '' }],
    },
  )
  assert.match(summary, /تقرير الأشعة/)
  assert.match(summary, /Normal study\./)
  assert.match(summary, /Both lung fields are clear\./)
  assert.match(summary, /https:\/\/example\.test\/img1\.png/)

  const job = {
    id: 'lab_result_ready_c1_o1', clinicId: 'c1', clinicSlug: 'demo', clinicName: 'عيادة تجريبية',
    appointmentId: '', patientName: 'مريض تجريبي', patientPhone: '01000000003', jobType: 'lab_result_ready',
    scheduledAt: '', status: 'queued', appointmentDate: '2026-12-20', appointmentTime: '', attempts: 0,
    createdAt: '', updatedAt: '', labOrderId: 'o1', resultSummary: summary,
  }
  const text = buildWpSenderMessage(job)
  assert.match(text, /مريض تجريبي/)
  assert.match(text, /Normal study\./)
  // Without a summary the short notice is unchanged.
  assert.doesNotMatch(buildWpSenderMessage({ ...job, resultSummary: undefined }), /Normal study/)
  // Other message types never carry it.
  assert.doesNotMatch(buildWpSenderMessage({ ...job, jobType: 'queue_alert' }), /Normal study/)
})

test('lab result summary lists filled values with ranges', () => {
  const summary = buildLabResultWhatsAppSummary(
    { orderNumber: 'LAB-2', orderType: 'lab', tests: [{ testName: 'CBC' }] },
    {
      resultType: 'lab',
      testNames: ['CBC'],
      rows: [
        { parameter: 'Hemoglobin', value: '10.1', unit: 'g/dL', referenceRange: '12-16', flag: 'low' },
        { parameter: 'WBC', value: '', unit: '', referenceRange: '' },
      ],
      notes: '',
    },
  )
  assert.match(summary, /Hemoglobin: 10\.1 g\/dL \(12-16\)/)
  assert.doesNotMatch(summary, /WBC/)
})

test('clinic and lab stock are kept apart', async () => {
  const store = createInMemoryErpStore()
  setErpStoreForTesting(store)
  try {
    const clinicGauze = await upsertInventoryItemServer({ clinicId: 'c-inv', name: 'شاش', unit: 'box', stockScope: 'clinic' })
    // Same name in the lab book is a different item, not a duplicate.
    const labGauze = await upsertInventoryItemServer({ clinicId: 'c-inv', name: 'شاش', unit: 'box', stockScope: 'lab' })
    assert.notEqual(clinicGauze.id, labGauze.id)
    assert.equal(labGauze.stockScope, 'lab')
    await assert.rejects(
      () => upsertInventoryItemServer({ clinicId: 'c-inv', name: 'شاش', unit: 'box', stockScope: 'lab' }),
      /DUPLICATE_INVENTORY_ITEM/,
    )

    // A lab purchase by name lands on the lab item and is booked as a lab expense.
    const { purchase, expense } = await createPurchaseServer({
      clinicId: 'c-inv',
      items: [{ itemName: 'شاش', unit: 'box', quantity: 3, unitPrice: 10 }],
      paymentStatus: 'paid',
      paymentMethod: 'cash',
      createdBy: 'doctor@example.test',
      createdByRole: 'doctor',
      stockScope: 'lab',
    })
    assert.equal(purchase.items[0].itemId, labGauze.id)
    assert.equal(purchase.stockScope, 'lab')
    assert.equal(expense?.department, 'lab')
    const labDoc = await store.readDoc(`clinic_inventory_items/${labGauze.id}`)
    const clinicDoc = await store.readDoc(`clinic_inventory_items/${clinicGauze.id}`)
    assert.equal(labDoc.quantity, 3)
    assert.equal(clinicDoc.quantity, 0)
  } finally {
    setErpStoreForTesting(null)
  }

  // Legacy items with no scope: lab-test supplies are lab stock.
  assert.equal(resolveInventoryItemScope({ id: 'i1' }, new Set(['i1'])), 'lab')
  assert.equal(resolveInventoryItemScope({ id: 'i2' }, new Set(['i1'])), 'clinic')
  assert.equal(resolveInventoryItemScope({ id: 'i1', stockScope: 'clinic' }, new Set(['i1'])), 'clinic')
})
