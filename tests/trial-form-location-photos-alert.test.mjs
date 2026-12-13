import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server.js'
import {
  trialSubmissionSchema,
  isGoogleMapsLink,
  isTrialPhotoUrl,
  googleMapsLinkFromCoords,
} from '../src/lib/landing-config.ts'
import {
  resolveTrialAlertRecipients,
  buildTrialAlertMessage,
} from '../src/lib/server/trial-support-alert.ts'
import { matchCoordinatesToEgyptArea, EGYPT_GOVERNORATES } from '../src/data/egyptGeographicData.ts'
import { POST as submitTrial } from '../src/app/api/landing/trials/route.ts'
import { POST as uploadMedia } from '../src/app/api/media/upload/route.ts'

// Fake doctor data only (no real people).
const base = {
  doctorName: 'د. تجربة اختبار',
  clinicName: 'عيادة الاختبار',
  specialty: 'باطنة',
  phone: '01000000001',
  email: 'doctor.test@example.com',
}
const PHOTO =
  'https://firebasestorage.googleapis.com/v0/b/clinic-os-d2d1b.firebasestorage.app/o/media%2Ftrial_requests%2F1b2c_doctor.webp?alt=media&token=abc'

test('Google Maps links: accepts real maps links, rejects other sites', () => {
  assert.equal(isGoogleMapsLink('https://maps.app.goo.gl/AbCdEf123'), true)
  assert.equal(isGoogleMapsLink('https://www.google.com/maps?q=30.05,31.34'), true)
  assert.equal(isGoogleMapsLink('https://maps.google.com/?q=30.05,31.34'), true)
  assert.equal(isGoogleMapsLink('https://www.google.com.eg/maps/place/x'), true)
  assert.equal(isGoogleMapsLink('http://maps.google.com/?q=1,1'), false)
  assert.equal(isGoogleMapsLink('https://evil.example.com/maps'), false)
  assert.equal(isGoogleMapsLink('https://www.google.com/search?q=x'), false)
  assert.equal(googleMapsLinkFromCoords(30.0521234, 31.3423456), 'https://www.google.com/maps?q=30.052123,31.342346')
})

test('trial photos: only our Storage trial folder is accepted', () => {
  assert.equal(isTrialPhotoUrl(PHOTO), true)
  assert.equal(isTrialPhotoUrl('https://example.com/a.jpg'), false)
  assert.equal(
    isTrialPhotoUrl('https://firebasestorage.googleapis.com/v0/b/x/o/clinics%2Fabc%2Flogo.webp?alt=media'),
    false,
  )
})

test('schema keeps location, area ids and photos; rejects bad values', () => {
  const ok = trialSubmissionSchema.safeParse({
    ...base,
    governorate: 'القاهرة',
    governorateId: 'cairo',
    city: 'مدينة نصر',
    areaId: 'cairo_nasr_city',
    mapsLink: 'https://www.google.com/maps?q=30.052,31.342',
    latitude: 30.052,
    longitude: 31.342,
    doctorPhotoUrl: PHOTO,
    branchPhotoUrl: '',
  })
  assert.equal(ok.success, true)
  assert.equal(ok.data.latitude, 30.052)
  assert.equal(ok.data.doctorPhotoUrl, PHOTO)
  assert.equal(ok.data.areaId, 'cairo_nasr_city')

  const bad = trialSubmissionSchema.safeParse({
    ...base,
    mapsLink: 'https://evil.example.com/x',
    latitude: 200,
    doctorPhotoUrl: 'https://example.com/x.jpg',
    governorateId: 'Cairo<script>',
  })
  assert.equal(bad.success, false)
  const paths = bad.error.issues.map((i) => i.path[0])
  for (const key of ['mapsLink', 'latitude', 'doctorPhotoUrl', 'governorateId']) {
    assert.ok(paths.includes(key), `expected an error for ${key}`)
  }
})

test('dropdown data covers all 27 governorates and GPS maps to the right area', () => {
  assert.equal(EGYPT_GOVERNORATES.length, 27)
  for (const g of EGYPT_GOVERNORATES) {
    assert.ok(g.cities.some((c) => c.areas.length > 0), `${g.id} has areas`)
  }
  const match = matchCoordinatesToEgyptArea(30.052, 31.342)
  assert.equal(match?.governorate.id, 'cairo')
  assert.equal(match?.area.id, 'cairo_nasr_city')
})

test('alert recipients: active support numbers, normalized and deduplicated', () => {
  const settings = {
    supportNumbers: [
      { phone: '01551007018', label: 'دعم', isActive: true },
      { phone: '+201551007018', label: 'نفس الرقم', isActive: true },
      { phone: '01000000009', label: 'مخفي', isActive: false },
    ],
  }
  assert.deepEqual(resolveTrialAlertRecipients(settings, ''), ['201551007018'])
  assert.deepEqual(resolveTrialAlertRecipients({}, ''), ['201551007018'])
  assert.deepEqual(resolveTrialAlertRecipients(settings, '01000000002, 01000000003'), ['201000000002', '201000000003'])
})

test('alert message contains the request essentials', () => {
  const text = buildTrialAlertMessage(
    {
      requestId: 'r1',
      requestNumber: 'REQ-2026-11111',
      doctorName: 'د. تجربة اختبار',
      clinicName: 'عيادة الاختبار',
      phone: '201000000001',
      governorate: 'القاهرة',
      city: 'مدينة نصر',
      mapsLink: 'https://www.google.com/maps?q=30.052,31.342',
      doctorPhotoUrl: PHOTO,
    },
    'https://yalla-clinic.com/owner',
  )
  assert.match(text, /طلب تسجيل عيادة جديد/)
  assert.match(text, /REQ-2026-11111/)
  assert.match(text, /الطبيب: د\. تجربة اختبار/)
  assert.ok(!text.includes('د. د.'))
  assert.match(text, /القاهرة - مدينة نصر/)
  assert.match(text, /google\.com\/maps/)
  assert.match(text, /صورة الطبيب/)
  assert.match(text, /yalla-clinic\.com\/owner/)
})

// ---------------------------------------------------------------- API flow
const origin = 'https://clinic.example.test'
const originalFetch = globalThis.fetch
const savedEnv = {}
const records = new Map()
const wpSends = []
let counter = 0

function str(v) { return { stringValue: v } }

before(async () => {
  for (const k of ['OWNER_SESSION_SECRET', 'FIREBASE_PROJECT_ID', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY', 'WPSENDER_LIVE_ENABLED', 'WPSENDER_API_KEY', 'TRIAL_ALERT_WHATSAPP_NUMBERS', 'TRIAL_ALERT_SENDER_CLINIC_ID']) savedEnv[k] = process.env[k]
  process.env.OWNER_SESSION_SECRET = 'local-test-secret-for-owner-session-1234567890'
  process.env.FIREBASE_PROJECT_ID = 'clinic-os-d2d1b'
  process.env.FIREBASE_CLIENT_EMAIL = 'fixture@test-project.iam.gserviceaccount.com'
  process.env.WPSENDER_LIVE_ENABLED = 'true'
  process.env.WPSENDER_API_KEY = 'fixture-wp-key'
  delete process.env.TRIAL_ALERT_WHATSAPP_NUMBERS
  delete process.env.TRIAL_ALERT_SENDER_CLINIC_ID
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )
  const key = await crypto.subtle.exportKey('pkcs8', pair.privateKey)
  process.env.FIREBASE_PRIVATE_KEY = '-----BEGIN PRIVATE KEY-----\n' + Buffer.from(key).toString('base64') + '\n-----END PRIVATE KEY-----'

  records.set('platformSettings/main', {
    trialAlertSenderClinicId: str('platform-clinic'),
    supportNumbers: { arrayValue: { values: [{ mapValue: { fields: { phone: str('01551007018'), label: str('دعم'), isActive: { booleanValue: true } } } }] } },
  })
  records.set('clinic_whatsapp_configs/platform-clinic', {
    sessionId: str('sess-platform-1'),
    senderNumber: str('201000000099'),
  })

  globalThis.fetch = async (url, options = {}) => {
    url = String(url)
    if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'fixture', expires_in: 3600 })
    if (url.includes('wpsenderx.com')) {
      wpSends.push({ url, body: JSON.parse(options.body), headers: options.headers })
      return Response.json({ status: 'success', data: { message_id: 'wp-msg-' + wpSends.length } })
    }
    if (url.startsWith('https://storage.googleapis.com/upload/')) {
      return Response.json({ name: 'ok' })
    }
    const parsed = new URL(url)
    const path = decodeURIComponent(parsed.pathname.split('/documents/')[1] || '')
    if (options.method === 'PATCH') {
      const body = JSON.parse(options.body)
      records.set(path, { ...(records.get(path) || {}), ...body.fields })
      return Response.json({ name: path, fields: records.get(path) })
    }
    if (options.method === 'POST') {
      const docId = parsed.searchParams.get('documentId') || 'gen-' + ++counter
      const full = `${path}/${docId}`
      if (records.has(full)) return Response.json({ error: { message: 'exists' } }, { status: 409 })
      records.set(full, JSON.parse(options.body).fields)
      return Response.json({ name: full, fields: records.get(full) })
    }
    if (records.has(path)) return Response.json({ name: path, fields: records.get(path) })
    return Response.json({ error: { message: 'Not found' } }, { status: 404 })
  }
})

after(() => {
  globalThis.fetch = originalFetch
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})

async function waitFor(check, ms = 2000) {
  const start = Date.now()
  while (Date.now() - start < ms) {
    if (check()) return true
    await new Promise((r) => setTimeout(r, 10))
  }
  return false
}

test('submitting the form saves location + photos and alerts support on WhatsApp', async () => {
  const response = await submitTrial(new NextRequest(origin + '/api/landing/trials', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.7' },
    body: JSON.stringify({
      ...base,
      governorate: 'القاهرة',
      governorateId: 'cairo',
      city: 'مدينة نصر',
      areaId: 'cairo_nasr_city',
      mapsLink: 'https://www.google.com/maps?q=30.052,31.342',
      latitude: 30.052,
      longitude: 31.342,
      doctorPhotoUrl: PHOTO,
    }),
  }))
  assert.equal(response.status, 201)
  const data = await response.json()
  const saved = records.get(`trial_requests/${data.requestId}`)
  assert.equal(saved.mapsLink.stringValue, 'https://www.google.com/maps?q=30.052,31.342')
  assert.equal(saved.doctorPhotoUrl.stringValue, PHOTO)
  assert.equal(saved.areaId.stringValue, 'cairo_nasr_city')

  assert.ok(await waitFor(() => wpSends.length === 1), 'WhatsApp alert sent')
  assert.equal(wpSends[0].body.recipients, '201551007018')
  assert.equal(wpSends[0].body.sessionId, 'sess-platform-1')
  assert.match(wpSends[0].body.message, new RegExp(data.requestNumber))
  assert.ok(await waitFor(() => records.get(`trial_requests/${data.requestId}`)?.supportAlert), 'alert outcome saved')
  const alert = records.get(`trial_requests/${data.requestId}`).supportAlert.mapValue.fields
  assert.equal(alert.status.stringValue, 'sent')
})

test('without a sender clinic the request still succeeds and records not_configured', async () => {
  records.set('platformSettings/main', { supportNumbers: { arrayValue: { values: [] } } })
  const before = wpSends.length
  const response = await submitTrial(new NextRequest(origin + '/api/landing/trials', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json', 'cf-connecting-ip': '198.51.100.8' },
    body: JSON.stringify({ ...base, governorate: 'الجيزة' }),
  }))
  assert.equal(response.status, 201)
  const { requestId } = await response.json()
  assert.ok(await waitFor(() => records.get(`trial_requests/${requestId}`)?.supportAlert))
  const alert = records.get(`trial_requests/${requestId}`).supportAlert.mapValue.fields
  assert.equal(alert.status.stringValue, 'not_configured')
  assert.equal(wpSends.length, before)
})

function uploadReq(slot, ip) {
  const fd = new FormData()
  const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0, 0, 0, 0])
  fd.append('file', new File([webp], 'doctor.webp', { type: 'image/webp' }))
  fd.append('folder', 'trial_requests')
  if (slot) fd.append('slot', slot)
  return new NextRequest(origin + '/api/media/upload', {
    method: 'POST',
    headers: { origin, 'cf-connecting-ip': ip },
    body: fd,
  })
}

test('public trial photo upload: anonymous, public folder only, rate limited', async () => {
  const first = await uploadMedia(uploadReq('doctor', '203.0.113.5'))
  assert.equal(first.status, 200)
  const body = await first.json()
  assert.ok(isTrialPhotoUrl(body.url), body.url)
  assert.match(body.path, /^media\/trial_requests\//)

  const again = await uploadMedia(uploadReq('doctor', '203.0.113.5'))
  assert.equal(again.status, 429)

  const noSlot = await uploadMedia(uploadReq('', '203.0.113.6'))
  assert.equal(noSlot.status, 400)

  const otherFolder = new FormData()
  otherFolder.append('file', new File([new Uint8Array([0xff, 0xd8, 0xff, 0])], 'x.jpg', { type: 'image/jpeg' }))
  otherFolder.append('folder', 'logos')
  const denied = await uploadMedia(new NextRequest(origin + '/api/media/upload', {
    method: 'POST', headers: { origin, 'cf-connecting-ip': '203.0.113.7' }, body: otherFolder,
  }))
  assert.equal(denied.status, 401)
})
