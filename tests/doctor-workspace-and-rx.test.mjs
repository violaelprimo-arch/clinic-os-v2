import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { executeQueueTransition } from '../src/lib/server/queue-transition.ts'
import {
  computeActiveExamElapsedMs,
  computeEffectiveExamDurationMinutes,
  formatExamElapsedClock,
} from '../src/lib/examTimer.ts'
import {
  buildLabOrderIdempotencyKey,
  buildPrescriptionDraftScope,
} from '../src/lib/prescription-draft.ts'
import {
  hasMeaningfulPrescriptionDraftContent,
  normalizeRadiologyOrders,
} from '../src/lib/prescription-types.ts'
import { generateA4PrescriptionHtml } from '../src/lib/printService.ts'

const root = process.cwd()

test('1. Sidebar Navigation: Reception first, Doctor Workspace second, Expenses removed & redirected', () => {
  const layoutSrc = fs.readFileSync(
    path.join(root, 'src/app/clinic/[slug]/admin/layout.tsx'),
    'utf8',
  )
  const langSrc = fs.readFileSync(
    path.join(root, 'src/context/LanguageContext.tsx'),
    'utf8',
  )
  const expensesRedirectSrc = fs.readFileSync(
    path.join(root, 'src/app/clinic/[slug]/admin/expenses/page.tsx'),
    'utf8',
  )

  assert.ok(langSrc.includes("'nav_queue': 'لوحة الاستقبال'"), 'Arabic nav_queue must be لوحة الاستقبال')
  assert.ok(langSrc.includes("'nav_doctor_workspace': 'لوحة الدكتور'"), 'Arabic nav_doctor_workspace must exist')

  const idxAppointments = layoutSrc.indexOf("id: 'appointments'")
  const idxDoctor = layoutSrc.indexOf("id: 'doctor-workspace'")
  const idxBooking = layoutSrc.indexOf("id: 'in-clinic-booking'")
  assert.ok(idxAppointments > 0 && idxDoctor > idxAppointments && idxBooking > idxDoctor, 'Doctor Workspace must be directly after Reception Desk')
  assert.equal(layoutSrc.includes("id: 'expenses'"), false, 'Expenses item must be removed from Sidebar navItems')
  assert.ok(layoutSrc.includes("item.id === 'doctor-workspace' && role !== 'doctor'"), 'Assistant must not see doctor workspace tab')
  assert.ok(layoutSrc.includes("role === 'assistant' && pathname.includes('/admin/doctor')"), 'Direct navigation by assistant to /admin/doctor must be blocked')
  assert.ok(expensesRedirectSrc.includes('/admin/accounts?tab=expenses'), 'Legacy /admin/expenses must redirect to /admin/accounts?tab=expenses')
})

test('2. Accounts Sub-Tabs: Premium Motion Interactive Cards & Login Default Routing', () => {
  const accountsSrc = fs.readFileSync(
    path.join(root, 'src/app/clinic/[slug]/admin/accounts/AccountsClient.tsx'),
    'utf8',
  )
  const loginRouteSrc = fs.readFileSync(
    path.join(root, 'src/app/api/auth/login/route.ts'),
    'utf8',
  )
  const googleLoginSrc = fs.readFileSync(
    path.join(root, 'src/app/api/auth/google-clinic-login/route.ts'),
    'utf8',
  )

  assert.ok(accountsSrc.includes('motion.button') && accountsSrc.includes('useReducedMotion'), 'Accounts cards should use Framer Motion with reduced-motion support')
  assert.ok(accountsSrc.includes('#086BFA') && accountsSrc.includes('الإيرادات والفواتير والتحصيل') && accountsSrc.includes('المصروفات'), 'Accounts page should render interactive Revenues & Expenses cards')
  assert.ok(loginRouteSrc.includes('/admin/doctor') && loginRouteSrc.includes('role === \'doctor\''), 'Login route should direct doctors to /admin/doctor')
  assert.ok(googleLoginSrc.includes('/admin/doctor'), 'Google clinic login should direct doctor to /admin/doctor')
})

test('3. Queue Pause / Resume Server Timer & No-Overlap Exam Guardrails', async () => {
  const docs = new Map([
    [
      'appointments/appt_1',
      {
        id: 'appt_1',
        clinic_id: 'c1',
        branch_id: 'main',
        date: '2026-12-04',
        queue_number: 1,
        patientName: 'المريض الأول',
        phone: '01000000001',
        status: 'waiting',
      },
    ],
    [
      'appointments/appt_2',
      {
        id: 'appt_2',
        clinic_id: 'c1',
        branch_id: 'main',
        date: '2026-12-04',
        queue_number: 2,
        patientName: 'المريض الثاني',
        phone: '01000000002',
        status: 'waiting',
      },
    ],
  ])
  const clinicDoc = { id: 'c1', slug: 'demo', doctorName: 'أحمد' }

  let mockNow = Date.parse('2026-12-04T10:00:00.000Z')
  const deps = {
    now: () => mockNow,
    getToday: () => '2026-12-04',
    readDocument: async (p) => docs.get(p) || null,
    queryDocumentsByFields: async (col) =>
      col === 'appointments'
        ? Array.from(docs.entries())
            .filter(([k]) => k.startsWith('appointments/'))
            .map(([, v]) => ({ ...v }))
        : [],
    commitDocumentPatches: async (patches) => {
      for (const p of patches) {
        const prev = docs.get(p.path) || {}
        docs.set(p.path, { ...prev, ...p.data })
      }
    },
    sendCalledPatientPush: async () => ({ sent: 0 }),
    alertWaitingPatients: async () => {},
    handleAppointmentCancelled: async () => {},
  }
  const staff = { clinicId: 'c1', user: { role: 'doctor', name: 'د. أحمد' }, clinic: clinicDoc }

  // Start appt_1 at 10:00
  const startRes = await executeQueueTransition(
    { slug: 'demo', staff, appointmentId: 'appt_1', action: 'start', allowOverrideActive: false },
    deps,
  )
  assert.equal(startRes.ok, true)
  assert.equal(docs.get('appointments/appt_1').status, 'in_progress')

  // Guardrail blocks starting appt_2 while appt_1 is in_progress when allowOverrideActive=false
  const overlapStart = await executeQueueTransition(
    { slug: 'demo', staff, appointmentId: 'appt_2', action: 'start', allowOverrideActive: false },
    deps,
  )
  assert.equal(overlapStart.ok, false)
  assert.equal(overlapStart.status, 409)
  assert.equal(overlapStart.error, 'ANOTHER_EXAM_IN_PROGRESS')

  // Advance 2 minutes -> Pause at 10:02
  mockNow += 2 * 60 * 1000
  const pauseRes = await executeQueueTransition(
    { slug: 'demo', staff, appointmentId: 'appt_1', action: 'pause' },
    deps,
  )
  assert.equal(pauseRes.ok, true)
  assert.equal(docs.get('appointments/appt_1').status, 'paused')

  // While paused, advancing 3 minutes should NOT increase active elapsed time
  mockNow += 3 * 60 * 1000
  const elapsedWhilePaused = computeActiveExamElapsedMs(docs.get('appointments/appt_1'), mockNow)
  assert.equal(elapsedWhilePaused, 2 * 60 * 1000)
  assert.equal(formatExamElapsedClock(elapsedWhilePaused), '02:00')

  // Resume at 10:05
  const resumeRes = await executeQueueTransition(
    { slug: 'demo', staff, appointmentId: 'appt_1', action: 'resume' },
    deps,
  )
  assert.equal(resumeRes.ok, true)
  assert.equal(docs.get('appointments/appt_1').status, 'in_progress')
  assert.equal(docs.get('appointments/appt_1').accumulatedPausedMs, 3 * 60 * 1000)

  // Advance 3 more active minutes -> Complete at 10:08 -> Net duration must be 5 mins (8 - 3 paused)
  mockNow += 3 * 60 * 1000
  const completeRes = await executeQueueTransition(
    { slug: 'demo', staff, appointmentId: 'appt_1', action: 'complete' },
    deps,
  )
  assert.equal(completeRes.ok, true)
  const completedDoc = docs.get('appointments/appt_1')
  assert.equal(completedDoc.status, 'completed')
  assert.equal(completedDoc.pausedAt, null)
  assert.equal(completedDoc.durationMinutes, 5)
  assert.equal(
    computeEffectiveExamDurationMinutes(
      { startedAt: '2026-12-04T10:00:00.000Z', accumulatedPausedMs: 3 * 60 * 1000, status: 'in_progress' },
      mockNow,
    ),
    5,
  )
})

test('4. Scoped Prescription Draft Key Isolation & Lab Order Idempotency', () => {
  const s1 = buildPrescriptionDraftScope({
    clinicId: 'c1',
    branchId: 'b_main',
    doctorIdentifier: 'dr1@clinic.com',
    patientPhone: '01011112222',
    appointmentId: 'appt_A',
  })
  const s2 = buildPrescriptionDraftScope({
    clinicId: 'c1',
    branchId: 'b_main',
    doctorIdentifier: 'dr1@clinic.com',
    patientPhone: '01099998888',
    appointmentId: 'appt_B',
  })
  const s3 = buildPrescriptionDraftScope({
    clinicId: 'c1',
    branchId: 'b_branch2',
    doctorIdentifier: 'dr1@clinic.com',
    patientPhone: '01011112222',
    appointmentId: 'appt_A',
  })

  assert.notEqual(s1.scopeKey, s2.scopeKey, 'Different patients must never share a draft key')
  assert.notEqual(s1.docId, s2.docId)
  assert.notEqual(s1.scopeKey, s3.scopeKey, 'Different branches must isolate drafts')

  const k1 = buildLabOrderIdempotencyKey({ clinicId: 'c1', prescriptionId: 'rx_1', appointmentId: 'a_1', testIds: ['t2', 't1'] })
  const k2 = buildLabOrderIdempotencyKey({ clinicId: 'c1', prescriptionId: 'rx_1', appointmentId: 'a_1', testIds: ['t1', 't2'] })
  assert.equal(k1, k2, 'Lab idempotency key must normalize order of selected tests')

  assert.equal(hasMeaningfulPrescriptionDraftContent({ diagnosis: '', drugs: [{ name: '' }], radiologyOrders: [] }), false)
  assert.equal(hasMeaningfulPrescriptionDraftContent({ radiologyOrders: [{ id: '1', name: 'Chest X-Ray' }] }), true)

  const editorSrc = fs.readFileSync(
    path.join(root, 'src/components/clinic/PrescriptionEditor.tsx'),
    'utf8',
  )
  assert.equal(editorSrc.includes('localStorage.setItem(draftStorageKey'), false, 'Sensitive clinical drafts must not persist in plain localStorage')
  assert.ok(editorSrc.includes('/prescriptions/drafts'), 'PrescriptionEditor must sync drafts via authenticated backend API')
})

test('5. Radiology Normalization & Extended Print Output (Chief Complaint, Radiology, Follow-up)', () => {
  const rads = normalizeRadiologyOrders([
    { name: 'Chest X-Ray', region: 'الصدر', instructions: 'PA view', urgency: 'urgent' },
    { name: '   ' },
    null,
  ])
  assert.equal(rads.length, 1)
  assert.equal(rads[0].urgency, 'urgent')

  const html = generateA4PrescriptionHtml({
    clinicName: 'عيادة الشفاء',
    doctorName: 'أحمد حسن',
    patientName: 'محمد علي',
    date: '2026-12-04',
    chiefComplaint: 'سعال مستمر منذ 4 أيام',
    diagnosis: 'التهاب شعبي حاد',
    followUpDate: '2026-12-11',
    radiologyOrders: rads,
    drugs: [{ name: 'Augmentin 1g', dosage: 'قرص كل 12 ساعة', duration: '7 أيام' }],
  })
  assert.ok(html.includes('سعال مستمر منذ 4 أيام'), 'Chief complaint must render in printable prescription HTML')
  assert.ok(html.includes('Chest X-Ray') && html.includes('[عاجل]'), 'Radiology orders & urgency must render in printable prescription HTML')
  assert.ok(html.includes('2026-12-11') && html.includes('موعد المتابعة القادم'), 'Follow-up date must render in printable prescription HTML')

  const minimalHtml = generateA4PrescriptionHtml({
    clinicName: 'عيادة الشفاء',
    doctorName: 'أحمد حسن',
    patientName: 'محمد علي',
    date: '2026-12-04',
    drugs: [{ name: 'Panadol' }],
  })
  assert.equal(minimalHtml.includes('الفحوصات والأشعة المطلوبة:'), false, 'Empty radiology section must remain hidden')
  assert.equal(minimalHtml.includes('موعد المتابعة القادم:'), false, 'Empty follow-up section must remain hidden')
})
