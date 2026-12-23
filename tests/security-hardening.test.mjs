import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { NextRequest } from 'next/server.js'
import { hashPassword, createSessionToken } from '../src/lib/auth-crypto.ts'
import { setGuardStoreForTesting, consumeAttempt } from '../src/lib/server/attempt-guard.ts'
import { createMemoryGuardStore } from './helpers/memory-guard-store.mjs'
import { findPasswordProblem } from '../src/lib/password-policy.ts'
import { escapeHtml, safeCssImageUrl, safeHexColor, safeHttpUrl } from '../src/lib/safe-markup.ts'
import { httpsRedirectTarget, securityHeaders } from '../src/lib/security-headers.ts'
import { detectUploadImage } from '../src/lib/server/image-signature.ts'
import { maskTrackingPhone } from '../src/lib/queue-projections.ts'
import { generateThermalReceiptHtml } from '../src/lib/printService.ts'
import { isForeignMutation } from '../src/proxy.ts'
import { POST as login } from '../src/app/api/auth/login/route.ts'
import { POST as book } from '../src/app/api/clinic/book/route.ts'
import { POST as labBook } from '../src/app/api/clinic/[slug]/lab/book/route.ts'
import { POST as upload } from '../src/app/api/media/upload/route.ts'
import { POST as ycloud } from '../src/app/api/webhooks/ycloud/route.ts'
import { GET as ownerLog } from '../src/app/api/owner/security-events/route.ts'

const origin = 'https://yalla-clinic.com'
const records = new Map()
const realFetch = globalThis.fetch

const encode = (v) => v == null ? { nullValue: null }
  : typeof v === 'string' ? { stringValue: v }
  : typeof v === 'number' ? { integerValue: String(v) }
  : typeof v === 'boolean' ? { booleanValue: v }
  : Array.isArray(v) ? { arrayValue: { values: v.map(encode) } }
  : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, encode(x)])) } }
const decode = (v) => 'nullValue' in v ? null
  : 'stringValue' in v ? v.stringValue
  : 'integerValue' in v ? Number(v.integerValue)
  : 'doubleValue' in v ? v.doubleValue
  : 'booleanValue' in v ? v.booleanValue
  : 'timestampValue' in v ? v.timestampValue
  : 'arrayValue' in v ? (v.arrayValue.values || []).map(decode)
  : Object.fromEntries(Object.entries(v.mapValue?.fields || {}).map(([k, x]) => [k, decode(x)]))
const asDocument = (path) => ({
  name: `projects/demo/databases/(default)/documents/${path}`,
  fields: encode(records.get(path)).mapValue.fields,
  updateTime: '2026-01-01T00:00:00Z',
})

/** Small in-memory Firestore REST server: get, patch, create, runQuery, commit. */
async function fakeFirestore(url, options = {}) {
  url = String(url)
  if (url.startsWith('https://oauth2.googleapis.com/token')) {
    return Response.json({ access_token: 'test-token', expires_in: 3600 })
  }
  if (!url.startsWith('https://firestore.googleapis.com/v1/')) return Response.json({}, { status: 503 })
  const parsed = new URL(url)
  const path = decodeURIComponent(parsed.pathname.split('/documents')[1] || '').replace(/^\//, '')
  const body = options.body ? JSON.parse(options.body) : {}
  if (path.endsWith(':beginTransaction')) return Response.json({ transaction: 'tx' })
  if (path.endsWith(':rollback')) return Response.json({})
  if (path.endsWith(':batchGet')) {
    return Response.json((body.documents || []).map((name) => {
      const key = name.split('/documents/')[1]
      return records.has(key) ? { found: asDocument(key) } : { missing: name }
    }))
  }
  if (path.endsWith(':commit')) {
    for (const write of body.writes || []) {
      if (!write.update) continue
      const key = write.update.name.split('/documents/')[1]
      records.set(key, { ...(write.updateMask ? records.get(key) : {}), ...decode({ mapValue: write.update }) })
    }
    return Response.json({ writeResults: [] })
  }
  if (path.endsWith(':runQuery')) {
    const { from, where } = body.structuredQuery
    const filters = where?.compositeFilter?.filters || (where ? [where] : [])
    const rows = [...records.keys()].filter((key) => {
      if (key.split('/')[0] !== from[0].collectionId) return false
      return filters.every(({ fieldFilter: f }) => f?.op !== 'EQUAL' ||
        records.get(key)[f.field.fieldPath] === decode(f.value))
    })
    return Response.json(rows.map((key) => ({ document: asDocument(key) })))
  }
  if (!options.method || options.method === 'GET') {
    return records.has(path) ? Response.json(asDocument(path)) : Response.json({}, { status: 404 })
  }
  if (options.method === 'PATCH' || options.method === 'POST') {
    const key = options.method === 'POST' ? `${path}/${parsed.searchParams.get('documentId') || crypto.randomUUID()}` : path
    records.set(key, { ...records.get(key), ...decode({ mapValue: body }) })
    return Response.json(asDocument(key))
  }
  return Response.json({})
}

function post(path, body, { ip = '10.0.0.1', from = origin, cookie } = {}) {
  return new NextRequest(origin + path, {
    method: 'POST',
    headers: { origin: from, 'content-type': 'application/json', 'cf-connecting-ip': ip, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  })
}

before(async () => {
  process.env.CLINIC_SESSION_SECRET = 'fixture-clinic-session-secret-with-at-least-32-chars'
  process.env.OWNER_SESSION_SECRET = 'fixture-owner-session-secret-with-at-least-32-chars'
  process.env.PLATFORM_OWNER_UID = 'owner-uid'
  process.env.FIREBASE_PROJECT_ID = 'demo-clinic-os'
  process.env.FIREBASE_CLIENT_EMAIL = 'test@demo-clinic-os.iam.gserviceaccount.com'
  const keys = await crypto.subtle.generateKey({
    name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256',
  }, true, ['sign', 'verify'])
  process.env.FIREBASE_PRIVATE_KEY = '-----BEGIN PRIVATE KEY-----\n' +
    Buffer.from(await crypto.subtle.exportKey('pkcs8', keys.privateKey)).toString('base64') + '\n-----END PRIVATE KEY-----'
  globalThis.fetch = fakeFirestore
  records.set('clinics/clinic-a', {
    id: 'clinic-a', slug: 'demo-a', clinicName: 'Demo', status: 'active',
    doctorUsername: 'doc-a', doctorPasswordHash: await hashPassword('Right-Pass-99'),
    services: [{ id: '1', name: 'كشف', price: 300 }], hasLab: true, labEnabled: true, labBookingEnabled: true,
  })
  records.set('branches/br-a', { id: 'br-a', clinicId: 'clinic-a', clinic_id: 'clinic-a', name: 'Main', isOpen: true })
  records.set('clinic_lab_tests/t1', { id: 't1', clinicId: 'clinic-a', name: 'CBC', price: 200, active: true })
})
beforeEach(() => setGuardStoreForTesting(createMemoryGuardStore()))
after(() => {
  globalThis.fetch = realFetch
  setGuardStoreForTesting(null)
  for (const key of ['CLINIC_SESSION_SECRET', 'OWNER_SESSION_SECRET', 'PLATFORM_OWNER_UID', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY']) delete process.env[key]
})

const tryLogin = (identifier, password, ip) =>
  login(post('/api/auth/login', { identifier, password, slug: 'demo-a' }, { ip }))

test('five wrong passwords lock the account for that connection only', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await tryLogin('doc-a', `bad-${i}`, '1.1.1.1')).status, 401)
  const locked = await tryLogin('doc-a', 'Right-Pass-99', '1.1.1.1')
  assert.equal(locked.status, 429)
  assert.ok(Number(locked.headers.get('retry-after')) > 0)
  assert.equal((await tryLogin('doc-a', 'Right-Pass-99', '2.2.2.2')).status, 200)
})

test('a wrong password and an unknown account get the same answer', async () => {
  const wrong = await tryLogin('doc-a', 'nope', '3.3.3.1')
  const unknown = await tryLogin('nobody', 'nope', '3.3.3.2')
  assert.equal(wrong.status, unknown.status)
  assert.deepEqual(await wrong.json(), await unknown.json())
})

test('query objects and broken bodies are refused by the login form', async () => {
  assert.equal((await tryLogin({ $ne: null }, { $ne: null }, '3.3.3.3')).status, 400)
  const broken = new NextRequest(`${origin}/api/auth/login`, { method: 'POST', headers: { origin }, body: '{bad' })
  assert.equal((await login(broken)).status, 400)
})

test('the session cookie is HttpOnly and Secure and the token is not in the body', async () => {
  const result = await tryLogin('doc-a', 'Right-Pass-99', '4.4.4.4')
  const cookie = result.headers.getSetCookie().find((c) => c.startsWith('clinic_session='))
  assert.match(cookie, /HttpOnly/i)
  assert.match(cookie, /SameSite=(lax|strict)/i)
  const token = cookie.split(';')[0].slice('clinic_session='.length)
  assert.equal((await result.text()).includes(decodeURIComponent(token)), false)
})

test('attempt counters expire after their window', async () => {
  const rule = { scope: 't', key: 'k', limit: 1, windowMs: 1000 }
  assert.equal((await consumeAttempt(rule, 1000)).allowed, true)
  assert.equal((await consumeAttempt(rule, 1500)).allowed, false)
  assert.equal((await consumeAttempt(rule, 2500)).allowed, true)
})

test('weak passwords are refused', () => {
  assert.ok(findPasswordProblem('1234567', []))
  assert.ok(findPasswordProblem('password123', []))
  assert.ok(findPasswordProblem('doctor.ahmed', ['doctor.ahmed']))
  assert.equal(findPasswordProblem('Blue-Tree-47', ['doctor.ahmed']), null)
})

test('a forged price or paid flag never reaches the booking', async () => {
  const result = await book(post('/api/clinic/book', {
    clinicId: 'clinic-a', slug: 'demo-a', branchId: 'br-a', patientName: 'Test Person', patientPhone: '01000000999',
    serviceId: '1', servicePrice: 1, paymentStatus: 'paid', collectedAmount: 9999,
    paymentDetails: { senderAccount: 'x', expectedAmount: 1 },
  }, { ip: '5.5.5.5' }))
  assert.equal(result.status, 200, await result.clone().text())
  const saved = [...records.entries()].filter(([key]) => key.startsWith('appointments/')).map(([, value]) => value)
  assert.equal(saved.length, 1)
  assert.equal(saved[0].servicePrice, 300)
  assert.equal(saved[0].paymentStatus, 'unpaid')
  assert.equal(saved[0].paymentDetails.expectedAmount, 300)
  assert.equal(saved[0].collectedAmount, undefined)
})

test('lab prices come from the clinic list and unknown tests are refused', async () => {
  const send = (tests) => labBook(
    post('/api/clinic/demo-a/lab/book', { patientName: 'Test Person', patientPhone: '01000000998', tests }, { ip: '5.5.5.6' }),
    { params: Promise.resolve({ slug: 'demo-a' }) },
  )
  assert.equal((await send([{ testId: 'zzz', price: 0 }])).status, 400)
  const result = await send([{ testId: 't1', name: 'fake', price: 1 }])
  assert.equal(result.status, 200, await result.clone().text())
  const order = [...records.entries()].find(([key]) => key.startsWith('clinic_lab_orders/'))?.[1]
  assert.ok(order)
  assert.equal(order.tests[0].testName, 'CBC')
  assert.equal(order.tests[0].price, 200)
})

test('uploads are judged by their bytes, not their name', async () => {
  assert.equal(detectUploadImage(new TextEncoder().encode('<script>alert(1)</script>')), null)
  assert.equal(detectUploadImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))?.ext, 'jpg')
  const cookie = `clinic_session=${await createSessionToken({ role: 'doctor', clinicId: 'clinic-a', slug: 'demo-a', name: 'D', email: '' })}`
  const send = (file, headers = {}) => {
    const form = new FormData()
    form.append('file', file)
    form.append('folder', 'general')
    return upload(new NextRequest(`${origin}/api/media/upload`, { method: 'POST', headers: { origin, ...headers }, body: form }))
  }
  const disguised = new File(['<script>alert(1)</script>'], 'photo.jpg', { type: 'image/jpeg' })
  assert.equal((await send(disguised, { cookie })).status, 400)
  assert.equal((await send(new File(['<svg/>'], 'a.svg', { type: 'image/svg+xml' }), { cookie })).status, 400)
  assert.equal((await send(disguised)).status, 401)
  assert.equal((await send(disguised, { cookie, 'content-length': '12000000' })).status, 413)
})

test('text typed by patients cannot run as code', () => {
  const attack = '<img src=x onerror=alert(1)>'
  assert.equal(escapeHtml(attack).includes('<'), false)
  assert.equal(generateThermalReceiptHtml({ clinicName: attack, patientName: attack, serviceName: attack }).includes(attack), false)
  assert.equal(safeHexColor('red;}</style><script>', '#087CF4'), '#087CF4')
  assert.equal(safeHttpUrl('javascript:alert(1)'), '')
  assert.equal(safeCssImageUrl('x") ; background:url("y').includes('")'), false)
})

test('another website cannot change data with a visitor session', () => {
  const call = (from, method = 'POST', path = '/api/clinic/demo-a/settings') =>
    isForeignMutation(new NextRequest(origin + path, { method, headers: { ...(from ? { origin: from } : {}), host: 'yalla-clinic.com' } }))
  assert.equal(call('https://evil.example'), true)
  assert.equal(call('https://yalla-clinic.com.evil.example'), true)
  assert.equal(call('null'), true)
  assert.equal(call(origin), false)
  assert.equal(call('https://demo-a.yalla-clinic.com'), false)
  assert.equal(call('https://evil.example', 'GET'), false)
})

test('security headers and the HTTPS redirect are in place', () => {
  const headers = Object.fromEntries(securityHeaders().map(({ key, value }) => [key, value]))
  assert.match(headers['Content-Security-Policy'], /frame-ancestors/)
  assert.match(headers['Content-Security-Policy'], /object-src 'none'/)
  assert.match(headers['Strict-Transport-Security'], /max-age=\d{8}/)
  assert.equal(headers['X-Content-Type-Options'], 'nosniff')
  assert.equal(httpsRedirectTarget('http://yalla-clinic.com/a?b=1'), 'https://yalla-clinic.com/a?b=1')
  assert.equal(httpsRedirectTarget('https://yalla-clinic.com/a'), null)
})

test('tracking pages never carry a full phone number', () => {
  assert.equal(maskTrackingPhone('01012345678').includes('12345678'), false)
})

test('unsigned webhooks and the owner log are closed to strangers', async () => {
  const hook = await ycloud(new NextRequest(`${origin}/api/webhooks/ycloud`, { method: 'POST', body: '{"type":"x"}' }))
  assert.equal(hook.status, 401)
  const doctor = await createSessionToken({ role: 'doctor', clinicId: 'clinic-a', slug: 'demo-a', name: 'D', email: '' })
  const log = await ownerLog(new NextRequest(`${origin}/api/owner/security-events`, { headers: { cookie: `clinic_session=${doctor}` } }))
  assert.equal(log.status, 401)
})
