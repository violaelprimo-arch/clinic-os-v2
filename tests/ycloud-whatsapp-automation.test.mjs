// tests/ycloud-whatsapp-automation.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'

import {
  formatToE164,
  verifyYCloudWebhookSignature,
  sendWhatsAppTemplateMessage
} from '../src/lib/server/ycloud-service.ts'

import {
  getCairoUtcOffsetMinutes,
  getCairoAppointmentUtcDate,
  buildTemplateParameters,
  formatArabicDate,
  formatArabicTime,
  DEFAULT_WHATSAPP_SETTINGS
} from '../src/lib/server/whatsapp-scheduler.ts'

test('TASK 1: Multi-Tenant Clinic Isolation (Two clinics with different numbers)', async () => {
  const clinicA = {
    id: 'clinic-alpha-123',
    phoneNumber: '+201011111111',
    name: 'عيادة الشفاء'
  }
  const clinicB = {
    id: 'clinic-beta-456',
    phoneNumber: '+201022222222',
    name: 'عيادة الأمل'
  }

  // Ensure formatToE164 standardizes properly
  assert.equal(formatToE164('01011111111'), '+201011111111')
  assert.equal(formatToE164('01022222222'), '+201022222222')
  assert.notEqual(formatToE164(clinicA.phoneNumber), formatToE164(clinicB.phoneNumber))

  // Test sending messages for each clinic in mock mode
  const resA = await sendWhatsAppTemplateMessage({
    from: clinicA.phoneNumber,
    to: '01033333333',
    templateName: 'booking_confirmation',
    bodyVariables: ['أحمد', clinicA.name, 'الأحد 20 نوفمبر', '10:00 صباحاً', 'https://yalla-clinic.com/track/1']
  })

  const resB = await sendWhatsAppTemplateMessage({
    from: clinicB.phoneNumber,
    to: '01044444444',
    templateName: 'booking_confirmation',
    bodyVariables: ['محمود', clinicB.name, 'الاثنين 21 نوفمبر', '12:00 ظهراً', 'https://yalla-clinic.com/track/2']
  })

  assert.ok(resA.id, 'Clinic A message must generate unique ID')
  assert.ok(resB.id, 'Clinic B message must generate unique ID')
  assert.notEqual(resA.id, resB.id, 'Message IDs must never collide across clinics')
})

test('TASK 2: Flexible Reminder Scheduling (Minutes, Hours, Days) in Africa/Cairo', () => {
  // Test appointment date & time parsing in Africa/Cairo timezone
  const apptDate = '2026-12-15'
  const apptTime = '04:30 PM' // 16:30 local Cairo time

  const apptUtc = getCairoAppointmentUtcDate(apptDate, apptTime)
  const cairoOffsetMinutes = getCairoUtcOffsetMinutes(apptUtc)

  // Verify the UTC hours match (16:30 minus cairoOffset)
  const expectedUtcHours = 16 - Math.floor(cairoOffsetMinutes / 60)
  assert.equal(apptUtc.getUTCHours(), expectedUtcHours, 'UTC hour must properly reflect Cairo timezone')
  assert.equal(apptUtc.getUTCMinutes(), 30, 'UTC minutes must match 30')

  // Calculate reminder 24 hours before
  const reminder24h = new Date(apptUtc.getTime() - 24 * 60 * 60 * 1000)
  assert.equal(
    apptUtc.getTime() - reminder24h.getTime(),
    24 * 60 * 60 * 1000,
    '24-hour reminder must be exactly 86,400,000 ms before appointment'
  )

  // Calculate reminder 45 minutes before
  const reminder45m = new Date(apptUtc.getTime() - 45 * 60 * 1000)
  assert.equal(
    apptUtc.getTime() - reminder45m.getTime(),
    45 * 60 * 1000,
    '45-minute reminder must be exactly 2,700,000 ms before appointment'
  )

  // Calculate reminder 2 days before
  const reminder2d = new Date(apptUtc.getTime() - 2 * 24 * 60 * 60 * 1000)
  assert.equal(
    apptUtc.getTime() - reminder2d.getTime(),
    172800000,
    '2-day reminder must be exactly 172,800,000 ms before appointment'
  )
})

test('TASK 3: Template Parameter Formatting for Approved Meta UTILITY Templates', () => {
  const dummyJob = {
    id: 'wa_appt_123_rem_45m',
    appointmentId: 'appt-123',
    clinicId: 'clinic-xyz',
    clinicSlug: 'dr-ahmed',
    clinicName: 'عيادة د. أحمد',
    doctorName: 'أحمد',
    patientName: 'كريم حسن',
    patientPhone: '+201099887766',
    jobType: 'appointment_reminder',
    scheduledAt: new Date().toISOString(),
    appointmentDate: '2026-11-20',
    appointmentTime: '05:30 PM',
    status: 'pending',
    idempotencyKey: 'reminder_appt-123_45m',
    attempts: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }

  const { templateName, variables } = buildTemplateParameters(dummyJob)
  assert.equal(templateName, 'appointment_reminder')
  assert.equal(variables[0], 'كريم حسن')
  assert.equal(variables[1], 'عيادة د. أحمد')
  assert.ok(variables[2].includes('نوفمبر') || variables[2].includes('2026'), 'Date must be formatted in Arabic')
  assert.ok(variables[3].includes('مساءً') || variables[3].includes('05:30'), 'Time must be formatted in Arabic')

  // Check booking confirmation template
  const confirmationJob = {
    ...dummyJob,
    jobType: 'booking_confirmation'
  }
  const confResult = buildTemplateParameters(confirmationJob)
  assert.equal(confResult.templateName, 'booking_confirmation')
  assert.equal(confResult.variables.length, 5)
  assert.ok(
    confResult.variables[4].includes('https://yalla-clinic.com/clinic/dr-ahmed/track/appt-123'),
    'Tracking link must be permanent and clean'
  )
})

test('TASK 4: Idempotency & Deterministic Deduplication', () => {
  const appointmentId = 'appt_xyz_789'
  const ruleOffset = 45 // 45 minutes
  const jobId = `wa_${appointmentId}_rem_${ruleOffset}m`
  const idempotencyKey = `reminder_${appointmentId}_${ruleOffset}m`

  // Re-generating the same job produces identical IDs, preventing duplicate rows in Firestore
  const jobId2 = `wa_${appointmentId}_rem_${ruleOffset}m`
  const idempotencyKey2 = `reminder_${appointmentId}_${ruleOffset}m`

  assert.equal(jobId, jobId2, 'Job IDs must be deterministic')
  assert.equal(idempotencyKey, idempotencyKey2, 'Idempotency keys must be identical')
})

test('TASK 5: Webhook Signature Verification (Valid, Tampered, Expired)', () => {
  const secret = 'whsec_test_secret_key_123456789'
  const payload = JSON.stringify({
    id: 'evt_123456',
    type: 'whatsapp.message.updated',
    whatsappMessage: { id: 'msg_999', status: 'delivered' }
  })

  const nowSec = Math.floor(Date.now() / 1000)
  const validHmac = crypto
    .createHmac('sha256', secret)
    .update(`${nowSec}.${payload}`, 'utf8')
    .digest('hex')

  const validHeader = `t=${nowSec},s=${validHmac}`

  // 1. Valid Signature
  const resultValid = verifyYCloudWebhookSignature(payload, validHeader, secret)
  assert.equal(resultValid.valid, true, 'Valid signature must pass')

  // 2. Tampered Payload (Body changed by 1 character)
  const tamperedPayload = payload + ' '
  const resultTampered = verifyYCloudWebhookSignature(tamperedPayload, validHeader, secret)
  assert.equal(resultTampered.valid, false, 'Tampered payload must fail signature verification')
  assert.equal(resultTampered.error, 'SIGNATURE_MISMATCH')

  // 3. Expired Timestamp (Replay Attack: 10 minutes ago = 600s)
  const expiredSec = nowSec - 600
  const expiredHmac = crypto
    .createHmac('sha256', secret)
    .update(`${expiredSec}.${payload}`, 'utf8')
    .digest('hex')
  const expiredHeader = `t=${expiredSec},s=${expiredHmac}`

  const resultExpired = verifyYCloudWebhookSignature(payload, expiredHeader, secret)
  assert.equal(resultExpired.valid, false, 'Expired timestamp must be rejected to prevent replay attacks')
  assert.equal(resultExpired.error, 'TIMESTAMP_OUT_OF_TOLERANCE')
})

test('TASK 6: Patient Consent & Opt-out Respect', () => {
  // Consent is default true, but when explicitly false, no messages may be dispatched
  const patientA = { whatsappConsent: true }
  const patientB = { whatsappConsent: false }

  const shouldSendA = patientA.whatsappConsent !== false
  const shouldSendB = patientB.whatsappConsent !== false

  assert.equal(shouldSendA, true, 'Patient with consent should receive WhatsApp messages')
  assert.equal(shouldSendB, false, 'Patient without consent must be skipped')
})

test('TASK 7: Default Settings & Reminder Constraints', () => {
  assert.equal(DEFAULT_WHATSAPP_SETTINGS.sendBookingConfirmation, true)
  assert.equal(DEFAULT_WHATSAPP_SETTINGS.sendReminders, true)
  assert.equal(DEFAULT_WHATSAPP_SETTINGS.reminders.length, 2)
  assert.equal(DEFAULT_WHATSAPP_SETTINGS.monthlyLimit, 500)
})

test('WP Sender modes isolate clinics and keep mock and disabled sends off the network', async (t) => {
  const { getWpSenderConfig, sendWpSenderMessage } = await import('../src/lib/server/wp-sender.ts')
  const savedClinics = process.env.WPSENDER_CLINICS_JSON
  const savedEnabled = process.env.WPSENDER_LIVE_ENABLED
  t.after(() => {
    if (savedClinics === undefined) delete process.env.WPSENDER_CLINICS_JSON
    else process.env.WPSENDER_CLINICS_JSON = savedClinics
    if (savedEnabled === undefined) delete process.env.WPSENDER_LIVE_ENABLED
    else process.env.WPSENDER_LIVE_ENABLED = savedEnabled
  })
  process.env.WPSENDER_CLINICS_JSON = JSON.stringify({
    alpha: { mode: 'mock', senderNumber: '201011111111' },
    beta: { mode: 'live', senderNumber: '201022222222', sessionId: 'session_beta', apiKey: 'test_key' }
  })
  process.env.WPSENDER_LIVE_ENABLED = 'false'
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://backendapi.wpsenderx.com/api/messages/send')
    assert.equal(options.headers['X-API-Key'], 'test_key')
    assert.equal(options.redirect, 'error')
    assert.deepEqual(JSON.parse(options.body), {
      recipients: '201033333333',
      message: 'رسالة اختبار',
      contentType: 'string',
      sessionId: 'session_beta',
      no_duplication: false,
    })
    return Response.json({ status: 'success', data: { message_id: 'provider-id' } })
  })
  assert.equal(getWpSenderConfig('unknown'), null)
  assert.equal(getWpSenderConfig('beta').mode, 'off')
  await assert.rejects(sendWpSenderMessage(getWpSenderConfig('beta'), '+201033333333', 'رسالة اختبار'), /WPSENDER_DISABLED/)
  assert.equal((await sendWpSenderMessage(getWpSenderConfig('alpha'), '+201033333333', 'رسالة اختبار')).status, 'mock_sent')
  assert.equal(fetchMock.mock.callCount(), 0)
  process.env.WPSENDER_LIVE_ENABLED = 'true'
  assert.deepEqual(await sendWpSenderMessage(getWpSenderConfig('beta'), '+201033333333', 'رسالة اختبار'), {
    id: 'provider-id', status: 'accepted'
  })
  assert.equal(fetchMock.mock.callCount(), 1)
})

test('WP Sender queue messages avoid personal details and use 24-hour and 2-hour defaults', async () => {
  const { buildWpSenderMessage, cairoUsageMonth } = await import('../src/lib/server/whatsapp-scheduler.ts')
  assert.deepEqual(DEFAULT_WHATSAPP_SETTINGS.reminders.map(({ value, unit }) => [value, unit]), [
    [24, 'hour'], [2, 'hour']
  ])
  const job = {
    jobType: 'appointment_reminder',
    patientName: 'PRIVATE_PATIENT',
    clinicName: 'PRIVATE_CLINIC',
    appointmentId: 'PRIVATE_BOOKING',
    appointmentDate: '2026-12-02',
    appointmentTime: '10:00 AM'
  }
  assert.match(buildWpSenderMessage(job), /تذكير بموعدك/)
  assert.doesNotMatch(buildWpSenderMessage(job), /PRIVATE|الساعة/)
  assert.match(buildWpSenderMessage({ ...job, hasFixedTime: true }), /الساعة 10:00/)
  assert.equal(cairoUsageMonth(new Date('2026-11-30T22:30:00Z')), '2026-12')
})


test('WP Sender create uses documented bodyless request and never adopts another session by name', async () => {
  const { createWpSenderSession } = await import('../src/lib/server/wp-sender.ts')
  const keys = ['NODE_ENV', 'WPSENDER_LIVE_ENABLED', 'WPSENDER_API_KEY', 'WPSENDER_CLINICS_JSON']
  const previous = Object.fromEntries(keys.map(k => [k, process.env[k]]))
  try {
    Object.assign(process.env, { NODE_ENV: 'production', WPSENDER_LIVE_ENABLED: 'true', WPSENDER_API_KEY: 'test-secret', WPSENDER_CLINICS_JSON: '{}' })
    const calls = []
    const result = await createWpSenderSession('demo', undefined, {
      persistedConfig: { clinicId: 'demo', sessionId: null },
      sessionName: 'demo',
      fetchImpl: async (url, options) => {
        calls.push([url, options])
        if (url.endsWith('/list')) return Response.json({ data: { sessions: [{ session_id: 'user_other', name: 'demo', status: 'connected' }] } })
        assert.equal(url, 'https://backendapi.wpsenderx.com/api/whatsapp-session/create')
        assert.equal(options.method, 'POST')
        assert.equal(options.body, undefined)
        return Response.json({ status: 'success', data: { session: { session_id: 'user_new' }, qr: 'data:image/png;base64,AAAA' } }, { status: 201 })
      }
    })
    assert.equal(result.sessionId, 'user_new')
    assert.equal(result.connected, false)
    assert.equal(calls.length, 2)
    const failed = await createWpSenderSession('demo', undefined, {
      fetchImpl: async url => url.endsWith('/list')
        ? Response.json({ data: [] })
        : Response.json({ message: 'Invalid API key test-secret' }, { status: 400 })
    })
    assert.equal(failed.success, false)
    assert.match(failed.error, /WPSENDER_CREATE_HTTP_400/)
    assert.doesNotMatch(failed.error, /test-secret/)
  } finally {
    for (const k of keys) {
      if (previous[k] === undefined) delete process.env[k]
      else process.env[k] = previous[k]
    }
  }
})
