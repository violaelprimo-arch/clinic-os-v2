import test from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server.js'
import { createSessionToken } from '../src/lib/auth-crypto.ts'
import {
  idempotencyDocPath,
  readIdempotencyKey,
  shouldRememberStatus,
  withIdempotency,
} from '../src/lib/server/idempotency.ts'
import { CLIENT_PRESCRIPTION_ID, newClientPrescriptionId } from '../src/lib/offline/client-ids.ts'
import { isNetworkError, newIdempotencyKey, slugFromApiUrl } from '../src/lib/offline/outbox.ts'

function memoryStore() {
  const docs = new Map()
  return {
    docs,
    read: async (path) => docs.get(path) ?? null,
    write: async (path, data) => { docs.set(path, data) },
  }
}

async function staffRequest({ slug = 'demo', clinicId = 'clinic_a', key, body = { a: 1 } } = {}) {
  const token = await createSessionToken({ role: 'assistant', clinicId, slug })
  const headers = { 'content-type': 'application/json', cookie: `clinic_session=${token}` }
  if (key) headers['x-idempotency-key'] = key
  return new NextRequest(`https://yalla-clinic.com/api/clinic/${slug}/in-clinic-booking`, {
    method: 'POST', headers, body: JSON.stringify(body),
  })
}

const ctx = (slug = 'demo') => ({ params: Promise.resolve({ slug }) })

test('a replayed offline request with the same key runs the handler once', async () => {
  const store = memoryStore()
  let runs = 0
  const handler = async () => {
    runs += 1
    return Response.json({ success: true, appointment: { queueNumber: 7 } })
  }
  const route = withIdempotency('in-clinic-booking:POST', handler, store)
  const key = newIdempotencyKey()

  const first = await route(await staffRequest({ key }), ctx())
  const replay = await route(await staffRequest({ key }), ctx())

  assert.equal(runs, 1)
  assert.equal(first.status, 200)
  assert.equal(replay.status, 200)
  assert.equal(replay.headers.get('x-idempotent-replay'), '1')
  assert.deepEqual(await replay.json(), { success: true, appointment: { queueNumber: 7 } })
})

test('requests without a key, or with a new key, are not deduplicated', async () => {
  const store = memoryStore()
  let runs = 0
  const route = withIdempotency('x:POST', async () => { runs += 1; return Response.json({ ok: runs }) }, store)
  await route(await staffRequest(), ctx())
  await route(await staffRequest(), ctx())
  await route(await staffRequest({ key: newIdempotencyKey() }), ctx())
  await route(await staffRequest({ key: newIdempotencyKey() }), ctx())
  assert.equal(runs, 4)
  assert.equal(store.docs.size, 2)
})

test('stored answers are scoped per clinic: another clinic never gets them', async () => {
  const store = memoryStore()
  const key = newIdempotencyKey()
  const route = withIdempotency('x:POST', async (req) => Response.json({ from: req.headers.get('cookie')?.length }), store)
  await route(await staffRequest({ key, clinicId: 'clinic_a', slug: 'demo' }), ctx('demo'))
  const other = await route(await staffRequest({ key, clinicId: 'clinic_b', slug: 'other' }), ctx('other'))
  assert.equal(other.headers.get('x-idempotent-replay'), null)
  assert.notEqual(idempotencyDocPath('clinic_a', 'x:POST', key), idempotencyDocPath('clinic_b', 'x:POST', key))
})

test('no session: the handler answers itself (401) and nothing is stored', async () => {
  const store = memoryStore()
  const route = withIdempotency('x:POST', async () => Response.json({ error: 'STAFF_SESSION_REQUIRED' }, { status: 401 }), store)
  const req = new NextRequest('https://yalla-clinic.com/api/clinic/demo/x', {
    method: 'POST', headers: { 'x-idempotency-key': newIdempotencyKey() }, body: '{}',
  })
  const res = await route(req, ctx())
  assert.equal(res.status, 401)
  assert.equal(store.docs.size, 0)
})

test('server errors and auth failures are not remembered, so the device retries them', async () => {
  assert.equal(shouldRememberStatus(200), true)
  assert.equal(shouldRememberStatus(409), true)
  assert.equal(shouldRememberStatus(400), true)
  for (const status of [401, 403, 408, 429, 500, 503]) assert.equal(shouldRememberStatus(status), false)

  const store = memoryStore()
  let runs = 0
  const route = withIdempotency('x:POST', async () => {
    runs += 1
    return runs === 1 ? Response.json({ error: 'busy' }, { status: 503 }) : Response.json({ success: true })
  }, store)
  const key = newIdempotencyKey()
  assert.equal((await route(await staffRequest({ key }), ctx())).status, 503)
  assert.equal((await route(await staffRequest({ key }), ctx())).status, 200)
  assert.equal(runs, 2)
})

test('idempotency keys are validated', () => {
  const req = (value) => new Request('https://x/', { headers: value ? { 'x-idempotency-key': value } : {} })
  assert.equal(readIdempotencyKey(req('short')), null)
  assert.equal(readIdempotencyKey(req('bad key with spaces 123456')), null)
  assert.equal(readIdempotencyKey(req(undefined)), null)
  const key = newIdempotencyKey()
  assert.equal(readIdempotencyKey(req(key)), key)
})

test('device-made prescription ids match the pattern the API accepts', () => {
  for (let i = 0; i < 50; i += 1) {
    const id = newClientPrescriptionId()
    assert.match(id, CLIENT_PRESCRIPTION_ID)
    assert.match(id, /^[A-Za-z0-9_-]{1,128}$/)
  }
  assert.equal(CLIENT_PRESCRIPTION_ID.test('rx_1700000000000_abc123'), false)
  assert.equal(CLIENT_PRESCRIPTION_ID.test('../prescriptions/x'), false)
})

test('outbox helpers: slug from URL and network-error detection', () => {
  assert.equal(slugFromApiUrl('/api/clinic/dr-ahmed/in-clinic-booking'), 'dr-ahmed')
  assert.equal(slugFromApiUrl('/api/clinic/%D8%AF/queue?x=1'), 'د')
  assert.equal(slugFromApiUrl('/api/other'), '')
  assert.equal(isNetworkError(new TypeError('Failed to fetch')), true)
  const abort = new Error('aborted'); abort.name = 'AbortError'
  assert.equal(isNetworkError(abort), false)
  assert.equal(isNetworkError(new Error('HTTP 500')), false)
})

test('lab: waiting offline changes are laid over the last lab data in order', async () => {
  const { overlayLabSnapshot } = await import('../src/lib/offline/lab-offline.ts')
  const entry = (n, body) => ({ id: `k${n}`, createdAt: n, slug: 'demo', kind: `lab:${body.action}`, status: 'pending', body: JSON.stringify(body), url: '/api/clinic/demo/lab', method: 'POST', headers: {}, labelAr: '', labelEn: '', attempts: 0 })
  const data = {
    orders: [
      { id: 'o1', status: 'awaiting_sample', labQueueNumber: 1, tests: [{ testName: 'CBC', price: 150 }], dueAmount: 150, paidAmount: 0 },
      { id: 'o2', status: 'awaiting_sample', labQueueNumber: 2, tests: [], dueAmount: 0, paidAmount: 0 },
    ],
    results: [],
  }
  const out = overlayLabSnapshot(data, [
    entry(1, { action: 'queue_action', orderId: 'o1', queueAction: 'call' }),
    entry(2, { action: 'queue_action', orderId: 'o1', queueAction: 'complete_sample' }),
    entry(3, { action: 'save_result', orderId: 'o1', resultType: 'lab', rows: [{ parameter: 'Hb', value: '13' }], approve: true }),
    entry(4, { action: 'collect_payment', orderId: 'o1', amount: 150 }),
    entry(5, { action: 'create_order', patientName: 'جديد', orderType: 'radiology', tests: [{ testName: 'X-Ray', price: 200 }], paymentStatus: 'unpaid' }),
    { ...entry(6, { action: 'queue_action', orderId: 'o2', queueAction: 'call' }), slug: 'other-clinic' },
  ], 'demo')
  const o1 = out.orders.find((o) => o.id === 'o1')
  assert.equal(o1.status, 'approved')
  assert.equal(o1.paymentStatus, 'paid')
  assert.equal(o1.pendingSync, true)
  assert.equal(out.results[0].orderId, 'o1')
  assert.deepEqual(out.results[0].rows, [{ parameter: 'Hb', value: '13' }])
  assert.equal(out.orders.find((o) => o.id === 'o2').status, 'awaiting_sample', 'another clinic\'s change is ignored')
  const created = out.orders[0]
  assert.match(created.id, /^offline_/)
  assert.equal(created.totalAmount, 200)
  assert.equal(data.orders[0].status, 'awaiting_sample', 'input is not mutated')
})
