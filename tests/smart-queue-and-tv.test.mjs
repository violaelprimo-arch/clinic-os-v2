import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildTvQueuePayload,
  buildLabQueueProjection,
  calculateLabLivePosition,
  sanitizeLabOrderForTracking,
} from '../src/lib/queue-projections.ts'
import {
  createInMemoryErpStore,
  setErpStoreForTesting,
  createLabOrderServer,
  executeLabQueueActionServer,
} from '../src/lib/server/erp-store.ts'
import {
  DEFAULT_TV_CONFIG,
  mergeTvConfig,
} from '../src/lib/tv-config.ts'
import { isClinicFeatureEnabled } from '../src/lib/feature-flags.ts'
import { computeQueueWatermark, shouldAcceptQueueSnapshot } from '../src/lib/queueSync.ts'
import {
  checkEdgeRateLimit,
  getCircuitState,
  resetCircuitForTesting,
  resetEdgeRateLimitsForTesting,
  withCircuitBreaker,
} from '../src/lib/server/edge-resilience.ts'
import { containsArabic, translateArabicToEnglish } from '../src/lib/arabic-to-english.ts'

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())

test('1. buildTvQueuePayload includes both tvQueue and labQueue with privacy redaction', () => {
  const clinic = {
    id: 'clinic_1',
    clinicName: 'عيادة النور',
    labEnabled: true,
    dualTvEnabled: true,
    tvSettings: { displayPrivacyMode: 'turn_only', showPatientName: false },
    patientPrivacy: { showPatientName: false, showPatientCode: false },
  }
  const appts = [
    { id: 'a1', clinic_id: 'clinic_1', date: today, queue_number: 1, patientName: 'أحمد', status: 'in_progress', calledAt: '2026-12-06T10:00:00Z' },
    { id: 'a2', clinic_id: 'clinic_1', date: today, queue_number: 2, patientName: 'سارة', status: 'waiting' },
  ]
  const labOrders = [
    { id: 'l1', clinicId: 'clinic_1', orderDate: today, labQueueNumber: 1, orderNumber: 'LAB-1001', patientName: 'خالد', patientCode: '10001', status: 'sample_collected', branchId: 'main' },
    { id: 'l2', clinicId: 'clinic_1', orderDate: today, labQueueNumber: 2, orderNumber: 'LAB-1002', patientName: 'منى', patientCode: '10002', status: 'requested', branchId: 'main' },
  ]

  const payload = buildTvQueuePayload({
    clinicId: 'clinic_1',
    clinic,
    date: today,
    appointments: appts,
    labOrders,
    serverTime: '2026-12-06T10:05:00Z',
    labRevision: 3,
  })

  assert.equal(payload.tvQueue.currentPatient?.queueNumber, 1)
  assert.equal(payload.tvQueue.currentPatient?.patientName, 'مريض #1')
  assert.equal(payload.labQueue?.currentLabOrder?.labQueueNumber, 1)
  assert.equal(payload.labQueue?.currentLabOrder?.patientName, 'معمل #1')
  assert.equal(payload.labQueue?.currentLabOrder?.patientCode, '••••')
  assert.equal(payload.labQueue?.totalWaitingLab, 1)
  assert.equal(payload.labRevision, 3)

  // Partial payload without labOrders omits labQueue instead of wiping it to null
  const partial = buildTvQueuePayload({
    clinicId: 'clinic_1',
    clinic,
    date: today,
    appointments: appts,
    serverTime: '2026-12-06T10:05:00Z',
  })
  assert.equal('labQueue' in partial, false)
})

test('2. buildLabQueueProjection separates sample_collected (in room) from in_analysis', () => {
  const clinic = { id: 'c1', labEnabled: true, tvSettings: { displayPrivacyMode: 'patient_name', showPatientName: true } }
  const proj = buildLabQueueProjection({
    clinic,
    date: today,
    branchId: 'main',
    labOrders: [
      { id: 'l1', clinicId: 'c1', orderDate: today, labQueueNumber: 1, patientName: 'مريض 1', status: 'in_analysis', branchId: 'main' },
      { id: 'l2', clinicId: 'c1', orderDate: today, labQueueNumber: 2, patientName: 'مريض 2', status: 'sample_collected', branchId: 'main' },
      { id: 'l3', clinicId: 'c1', orderDate: today, labQueueNumber: 3, patientName: 'مريض 3', status: 'requested', branchId: 'main' },
      { id: 'l4', clinicId: 'c1', orderDate: today, labQueueNumber: 4, patientName: 'مريض 4', status: 'skipped', branchId: 'main' },
    ],
  })

  assert.equal(proj.currentLabOrder?.id, 'l2')
  assert.equal(proj.nextWaitingLabOrders.length, 1)
  assert.equal(proj.nextWaitingLabOrders[0].id, 'l3')
  assert.equal(proj.totalWaitingLab, 1)
})

test('3. executeLabQueueActionServer enforces single-room occupancy, complete_sample, skip, no_show, requeue', async () => {
  const store = createInMemoryErpStore()
  setErpStoreForTesting(store)
  try {
    const o1 = await createLabOrderServer({
      clinicId: 'clinic_test',
      branchId: 'main',
      patientName: 'المريض الأول',
      patientPhone: '01011111111',
      tests: [{ testId: 't1', testName: 'CBC', testCode: 'CBC', price: 100 }],
      requestedBy: 'reception',
      orderDate: today,
      assignLabQueue: true,
    })
    const o2 = await createLabOrderServer({
      clinicId: 'clinic_test',
      branchId: 'main',
      patientName: 'المريض الثاني',
      patientPhone: '01022222222',
      tests: [{ testId: 't1', testName: 'CBC', testCode: 'CBC', price: 100 }],
      requestedBy: 'reception',
      orderDate: today,
      assignLabQueue: true,
    })
    assert.equal(o1.labQueueNumber, 1)
    assert.equal(o2.labQueueNumber, 2)

    // First patient enters lab
    const r1 = await executeLabQueueActionServer({
      clinicId: 'clinic_test',
      orderId: o1.id,
      action: 'call',
      actor: 'lab_staff',
      actorRole: 'assistant',
    })
    assert.equal(r1.blockedReason, undefined)
    assert.equal(r1.order.status, 'sample_collected')

    // Second patient blocked while room occupied
    const r2Blocked = await executeLabQueueActionServer({
      clinicId: 'clinic_test',
      orderId: o2.id,
      action: 'call',
      actor: 'lab_staff',
      actorRole: 'assistant',
    })
    assert.ok(r2Blocked.blockedReason)

    // Complete sample collection -> frees room (status becomes in_analysis)
    const r1Done = await executeLabQueueActionServer({
      clinicId: 'clinic_test',
      orderId: o1.id,
      action: 'complete_sample',
      actor: 'lab_staff',
      actorRole: 'assistant',
    })
    assert.equal(r1Done.order.status, 'in_analysis')

    // Now second patient can enter
    const r2Enter = await executeLabQueueActionServer({
      clinicId: 'clinic_test',
      orderId: o2.id,
      action: 'call',
      actor: 'lab_staff',
      actorRole: 'assistant',
    })
    assert.equal(r2Enter.blockedReason, undefined)
    assert.equal(r2Enter.order.status, 'sample_collected')

    // Skip & Requeue
    const r2Skip = await executeLabQueueActionServer({
      clinicId: 'clinic_test',
      orderId: o2.id,
      action: 'skip',
      actor: 'lab_staff',
      actorRole: 'assistant',
    })
    assert.equal(r2Skip.order.status, 'skipped')

    const r2Requeue = await executeLabQueueActionServer({
      clinicId: 'clinic_test',
      orderId: o2.id,
      action: 'requeue',
      actor: 'lab_staff',
      actorRole: 'assistant',
    })
    assert.equal(r2Requeue.order.status, 'awaiting_sample')
    assert.equal(r2Requeue.order.labQueueNumber, 2)
  } finally {
    setErpStoreForTesting(null)
  }
})

test('3b. lab queue actions never touch the exam (doctor) queue', async () => {
  const examAppt = {
    clinicId: 'clinic_test', clinic_id: 'clinic_test', branchId: 'main', branch_id: 'main',
    date: today, status: 'waiting', queue_number: 3, queueNumber: 3, patientName: 'مريض كشف',
  }
  const inProgress = { ...examAppt, status: 'in_progress', queue_number: 1, queueNumber: 1 }
  const store = createInMemoryErpStore({
    'appointments/appt_exam_waiting': examAppt,
    'appointments/appt_exam_current': inProgress,
  })
  setErpStoreForTesting(store)
  try {
    const before = JSON.stringify([...store.docs.entries()].filter(([k]) => k.startsWith('appointments/')))
    const order = await createLabOrderServer({
      clinicId: 'clinic_test',
      branchId: 'main',
      appointmentId: 'appt_exam_waiting',
      patientName: 'مريض كشف',
      patientPhone: '01033333333',
      tests: [{ testId: 't1', testName: 'CBC', testCode: 'CBC', price: 100 }],
      requestedBy: 'doctor',
      orderDate: today,
      assignLabQueue: true,
    })
    for (const action of ['call', 'recall', 'complete_sample']) {
      const r = await executeLabQueueActionServer({ clinicId: 'clinic_test', orderId: order.id, action, actor: 'lab_staff', actorRole: 'lab' })
      assert.equal(r.blockedReason, undefined, action)
    }
    const after = JSON.stringify([...store.docs.entries()].filter(([k]) => k.startsWith('appointments/')))
    assert.equal(after, before, 'exam appointments must stay unchanged by lab calls')
  } finally {
    setErpStoreForTesting(null)
  }
})

test('4. calculateLabLivePosition and sanitizeLabOrderForTracking resolve lab ticket tracking', () => {
  const o1 = { id: 'l1', clinicId: 'c1', orderDate: today, labQueueNumber: 1, orderNumber: 'LAB-1001', patientName: 'أ', status: 'sample_collected', branchId: 'main' }
  const o2 = { id: 'l2', clinicId: 'c1', orderDate: today, labQueueNumber: 2, orderNumber: 'LAB-1002', patientName: 'ب', status: 'requested', branchId: 'main', tests: [{ testName: 'CBC' }] }

  const pos1 = calculateLabLivePosition({ targetOrder: o1, allTodayLabOrders: [o1, o2], todayStr: today })
  assert.equal(pos1?.isCurrentTurn, true)

  const pos2 = calculateLabLivePosition({ targetOrder: o2, allTodayLabOrders: [o1, o2], todayStr: today })
  assert.equal(pos2?.aheadCount, 1)
  assert.equal(pos2?.isNextInLine, true)

  const ticket = sanitizeLabOrderForTracking(o2, pos2, today)
  assert.equal(ticket.bookingType, 'lab')
  assert.equal(ticket.destination, 'معمل التحاليل')
  assert.equal(ticket.labQueueNumber, 2)
})

test('5. mergeTvConfig, owner lab gating, and monotonic watermark protection', () => {
  const merged = mergeTvConfig(DEFAULT_TV_CONFIG, {
    displayMode: 'dual',
    displayPrivacyMode: 'patient_code',
    motionLevel: 'balanced',
    callOverlayDurationSec: 8,
    voiceVolume: 0.8,
    voiceRepeatCount: 2,
  })
  assert.equal(merged.displayMode, 'dual')
  assert.equal(merged.displayPrivacyMode, 'patient_code')
  assert.equal(merged.callOverlayDurationSec, 8)
  assert.equal(merged.voiceRepeatCount, 2)

  assert.equal(isClinicFeatureEnabled({ id: 'c1', labEnabled: false }, 'lab'), false)
  assert.equal(isClinicFeatureEnabled({ id: 'c1', labEnabled: false, dualTvEnabled: true }, 'dualTvScreen'), false)

  const newer = computeQueueWatermark([{ updatedAt: '2026-12-06T12:00:00Z' }], '2026-12-06T12:00:01Z')
  const older = computeQueueWatermark([{ updatedAt: '2026-12-06T11:55:00Z' }], '2026-12-06T11:55:01Z')
  assert.equal(shouldAcceptQueueSnapshot(newer, older, { reqSeq: 2, lastAcceptedSeq: 1 }), false)
})

test('6. Edge rate limiter and circuit breaker protect public APIs', async () => {
  resetEdgeRateLimitsForTesting()
  for (let i = 0; i < 3; i++) {
    const res = checkEdgeRateLimit({ key: 'ip:test', limit: 3, windowMs: 60_000, nowMs: 1000 })
    assert.equal(res.allowed, true)
  }
  const blocked = checkEdgeRateLimit({ key: 'ip:test', limit: 3, windowMs: 60_000, nowMs: 1000 })
  assert.equal(blocked.allowed, false)
  assert.equal(blocked.remaining, 0)

  resetCircuitForTesting('test_svc')
  for (let i = 0; i < 2; i++) {
    await assert.rejects(
      () => withCircuitBreaker({ service: 'test_svc', failureThreshold: 2, cooldownMs: 5000 }, async () => {
        throw new Error('DOWN')
      }),
      /DOWN/,
    )
  }
  assert.equal(getCircuitState('test_svc'), 'open')
  await assert.rejects(
    () => withCircuitBreaker({ service: 'test_svc', failureThreshold: 2, cooldownMs: 5000 }, async () => 'ok'),
    /CIRCUIT_OPEN:test_svc/,
  )
})

test('7. translateArabicToEnglish leaves zero Arabic characters in English mode', () => {
  const samples = [
    'لوحة الاستقبال • الفرع الرئيسي',
    'د. أحمد السعيد • 150 ج.م',
    'إعدادات شاشة النداء',
    'معمل التحاليل الطبية - دور #١٢',
  ]
  for (const s of samples) {
    const en = translateArabicToEnglish(s)
    assert.equal(containsArabic(en), false, `Expected no Arabic chars in: ${en}`)
    assert.ok(en.length > 0)
  }
})
