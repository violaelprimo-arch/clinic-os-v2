// tests/whatsapp-post-visit.test.mjs
// Follow-up reminder (from the prescription) + post-visit Google review request.
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createInMemoryWhatsAppStore,
  setWhatsAppQueueStoreForTesting,
  scheduleFollowUpReminder,
  schedulePostVisitReview,
  cancelPendingAppointmentJobs,
  nextFriendlyCairoSendTime,
  buildWpSenderMessage,
} from '../src/lib/server/whatsapp-scheduler.ts'
import { resolveEffectiveWhatsAppPolicy, isSafeReviewUrl } from '../src/lib/whatsapp-policy.ts'
import { renderClinicMessage, messageDefaults } from '../src/lib/clinic-message-templates.ts'

const CLINIC = 'clinic-pv'
// 2026-03-10 09:00Z = 11:00 Cairo (UTC+2)
const NOW = Date.parse('2026-03-10T09:00:00Z')

function makeStore(settings = {}, extraDocs = {}) {
  const store = createInMemoryWhatsAppStore({
    [`clinics/${CLINIC}`]: { id: CLINIC, clinicName: 'عيادة التجربة', doctorName: 'سارة', whatsappAutomationEnabled: true },
    [`clinic_whatsapp_configs/${CLINIC}`]: {
      clinicId: CLINIC,
      enabled: true,
      connected: true,
      settings: { sendBookingConfirmation: true, sendAppointmentReminder: true, ...settings },
    },
    'appointments/a1': {
      id: 'a1',
      clinic_id: CLINIC,
      patientName: 'مريض تجريبي',
      phone: '01000000000',
      status: 'completed',
      date: '2026-03-10',
      whatsappConsent: true,
      followUpDate: '2026-03-20',
    },
    ...extraDocs,
  })
  setWhatsAppQueueStoreForTesting(store)
  return store
}

function job(store, id) {
  return store.docs.get(`whatsapp_jobs/${id}`)?.data
}

test('post-visit features are off unless the clinic opts in', () => {
  const policy = resolveEffectiveWhatsAppPolicy({ waConfig: { enabled: true, settings: {} } })
  assert.equal(policy.features.follow_up_reminder.autoSend, false)
  assert.equal(policy.features.post_visit_review.autoSend, false)
  const on = resolveEffectiveWhatsAppPolicy({
    waConfig: { enabled: true, settings: { sendFollowUpReminder: true, sendReviewRequest: true, googleReviewUrl: 'https://g.page/r/x/review' } },
  })
  assert.equal(on.features.follow_up_reminder.autoSend, true)
  assert.equal(on.features.post_visit_review.autoSend, true)
  const noUrl = resolveEffectiveWhatsAppPolicy({ waConfig: { enabled: true, settings: { sendReviewRequest: true } } })
  assert.equal(noUrl.features.post_visit_review.autoSend, false)
})

test('review url must be https', () => {
  assert.equal(isSafeReviewUrl('https://g.page/r/abc/review'), true)
  assert.equal(isSafeReviewUrl('http://g.page/r/abc/review'), false)
  assert.equal(isSafeReviewUrl('javascript:alert(1)'), false)
  assert.equal(isSafeReviewUrl(''), false)
})

test('follow-up reminder is queued the day before at 10 AM Cairo with the booking link', async () => {
  const store = makeStore({ sendFollowUpReminder: true })
  const res = await scheduleFollowUpReminder({
    clinicId: CLINIC, clinicSlug: 'demo', origin: 'https://yalla-clinic.com', appointmentId: 'a1', followUpDate: '2026-03-20', now: NOW,
  })
  assert.equal(res.scheduled, true)
  const j = job(store, 'fu_a1')
  assert.equal(j.jobType, 'follow_up_reminder')
  assert.equal(j.scheduledAt, '2026-03-19T08:00:00.000Z')
  assert.equal(j.documentUrl, 'https://yalla-clinic.com/clinic/demo')
  const text = buildWpSenderMessage(j, {})
  assert.match(text, /ميعاد المتابعة/)
  assert.match(text, /https:\/\/yalla-clinic\.com\/clinic\/demo/)
})

test('changing or clearing the follow-up date reschedules or cancels the reminder', async () => {
  const store = makeStore({ sendFollowUpReminder: true })
  const base = { clinicId: CLINIC, clinicSlug: 'demo', origin: 'https://yalla-clinic.com', appointmentId: 'a1', now: NOW }
  await scheduleFollowUpReminder({ ...base, followUpDate: '2026-03-20' })
  await scheduleFollowUpReminder({ ...base, followUpDate: '2026-03-25', appointment: { ...store.docs.get('appointments/a1').data, followUpDate: '2026-03-25' } })
  assert.equal(job(store, 'fu_a1').appointmentDate, '2026-03-25')
  assert.equal(job(store, 'fu_a1').status, 'queued')
  await scheduleFollowUpReminder({ ...base, followUpDate: '' })
  assert.equal(job(store, 'fu_a1').status, 'cancelled')
})

test('follow-up reminder is skipped when the clinic has not opted in or there is no consent', async () => {
  let store = makeStore({})
  let res = await scheduleFollowUpReminder({ clinicId: CLINIC, clinicSlug: 'demo', origin: 'https://x.com', appointmentId: 'a1', followUpDate: '2026-03-20', now: NOW })
  assert.equal(res.scheduled, false)
  assert.equal(job(store, 'fu_a1'), undefined)

  store = makeStore({ sendFollowUpReminder: true })
  res = await scheduleFollowUpReminder({
    clinicId: CLINIC, clinicSlug: 'demo', origin: 'https://x.com', appointmentId: 'a1', followUpDate: '2026-03-20', now: NOW,
    appointment: { ...store.docs.get('appointments/a1').data, whatsappConsentPreferences: { reminders: false } },
  })
  assert.equal(res.reason, 'NO_CONSENT')
})

test('finishing the visit does not cancel the follow-up reminder', async () => {
  const store = makeStore({ sendFollowUpReminder: true })
  await scheduleFollowUpReminder({ clinicId: CLINIC, clinicSlug: 'demo', origin: 'https://x.com', appointmentId: 'a1', followUpDate: '2026-03-20', now: NOW })
  await cancelPendingAppointmentJobs('a1', 'TRANSITION_COMPLETE', undefined, { store })
  assert.equal(job(store, 'fu_a1').status, 'queued')
  await cancelPendingAppointmentJobs('a1', 'APPOINTMENT_CANCELLED', undefined, { store, includePostVisit: true })
  assert.equal(job(store, 'fu_a1').status, 'cancelled')
})

test('review request: once per visit, once per phone per 90 days, friendly hours only', async () => {
  const store = makeStore(
    { sendReviewRequest: true, googleReviewUrl: 'https://g.page/r/demo/review' },
    {
      'appointments/a2': { id: 'a2', clinic_id: CLINIC, patientName: 'مريض تجريبي', phone: '01000000000', status: 'completed', whatsappConsent: true },
      'appointments/a3': { id: 'a3', clinic_id: CLINIC, patientName: 'مريض آخر', phone: '01111111111', status: 'waiting', whatsappConsent: true },
    },
  )
  const res = await schedulePostVisitReview({ clinicId: CLINIC, clinicSlug: 'demo', appointmentIds: ['a1', 'a2', 'a3'], now: NOW })
  assert.equal(res.scheduled, 1) // a2 is the same phone, a3 is not completed
  const j = job(store, 'rv_a1')
  assert.equal(j.scheduledAt, '2026-03-10T11:00:00.000Z') // +2h = 13:00 Cairo
  assert.match(renderClinicMessage(messageDefaults.post_visit_review, { patientName: 'x', clinicName: 'y', link: j.documentUrl }), /g\.page\/r\/demo\/review/)
  const again = await schedulePostVisitReview({ clinicId: CLINIC, appointmentIds: ['a1'], now: NOW })
  assert.equal(again.scheduled, 0)
})

test('review request does nothing without opt-in', async () => {
  const store = makeStore({ googleReviewUrl: 'https://g.page/r/demo/review' })
  const res = await schedulePostVisitReview({ clinicId: CLINIC, appointmentIds: ['a1'], now: NOW })
  assert.equal(res.scheduled, 0)
  assert.equal(job(store, 'rv_a1'), undefined)
})

test('late-night sends move to 10 AM Cairo', () => {
  // 21:30 Cairo -> next day 10:00 Cairo (08:00Z)
  assert.equal(new Date(nextFriendlyCairoSendTime(Date.parse('2026-03-10T19:30:00Z'))).toISOString(), '2026-03-11T08:00:00.000Z')
  // 06:00 Cairo -> same day 10:00
  assert.equal(new Date(nextFriendlyCairoSendTime(Date.parse('2026-03-10T04:00:00Z'))).toISOString(), '2026-03-10T08:00:00.000Z')
})
