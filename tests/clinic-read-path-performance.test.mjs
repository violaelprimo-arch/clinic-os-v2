import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import { watchClinicProfile } from '../src/lib/clinic-profile-client.ts'

test('clinic polling is shared by subscribers, isolated by loader, and stopped when hidden', async () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const timers = new Map()
  const documentListeners = new Map()
  const windowListeners = new Map()
  let nextTimer = 1
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      setInterval(callback) { const id = nextTimer++; timers.set(id, callback); return id },
      clearInterval(id) { timers.delete(id) },
      addEventListener(name, callback) { windowListeners.set(name, callback) },
      removeEventListener(name) { windowListeners.delete(name) },
    },
  })
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      visibilityState: 'visible',
      addEventListener(name, callback) { documentListeners.set(name, callback) },
      removeEventListener(name) { documentListeners.delete(name) },
    },
  })
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } })
  const flush = () => new Promise(resolve => setImmediate(resolve))
  const restored = []
  const restore = (key, descriptor) => {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else delete globalThis[key]
  }

  try {
    let firstLoaderCalls = 0
    let secondLoaderCalls = 0
    const loadStaff = async slug => { firstLoaderCalls++; return { slug, staff: true } }
    const loadPublic = async slug => { secondLoaderCalls++; return { slug, staff: false } }
    const first = []
    const second = []
    const unsubA = watchClinicProfile('clinic-1', clinic => first.push(clinic), error => { throw error }, loadStaff)
    restored.push(unsubA)
    const unsubB = watchClinicProfile('clinic-1', clinic => second.push(clinic), error => { throw error }, loadStaff)
    restored.push(unsubB)
    const unsubPublic = watchClinicProfile('clinic-1', () => {}, error => { throw error }, loadPublic)
    restored.push(unsubPublic)
    await flush()
    assert.equal(firstLoaderCalls, 1, 'two staff subscribers must share one request')
    assert.equal(secondLoaderCalls, 1, 'public and staff profiles must not share a fetch')
    assert.equal(first.length, 1)
    assert.equal(second.length, 1)
    assert.equal(first[0].staff, true)

    globalThis.document.visibilityState = 'hidden'
    for (const timer of timers.values()) timer()
    await flush()
    assert.equal(firstLoaderCalls, 1, 'background tabs must not poll Firestore')
    globalThis.document.visibilityState = 'visible'
    for (const timer of timers.values()) timer()
    await flush()
    assert.equal(firstLoaderCalls, 2)
    assert.equal(secondLoaderCalls, 2)

    for (const unsub of restored.splice(0)) unsub()
    assert.equal(timers.size, 0, 'last unsubscribe clears intervals')
    assert.equal(windowListeners.size, 0, 'last unsubscribe clears window listeners')
    assert.equal(documentListeners.size, 0, 'last unsubscribe clears page listeners')
  } finally {
    for (const unsub of restored) unsub()
    restore('window', previousWindow)
    restore('document', previousDocument)
    restore('navigator', previousNavigator)
  }
})

test('clinic history uses clinic-scoped query with matching Firestore index', () => {
  const source = fs.readFileSync('src/components/clinic/PrescriptionEditor.tsx', 'utf8')
  const lookup = source.split('// 4. Only read history from the authenticated clinic.')[1]?.split('// Apply Protocol helper')[0]
  assert.ok(lookup?.includes("where('clinic_id', '==', clinicId)"))
  assert.ok(lookup?.includes("where('phone', '==', phone)"))
  assert.ok(lookup?.includes('if (cancelled) return'))
  assert.ok(lookup?.includes('toast.error('), 'medical-history lookup failures must not be silent')

  const indexes = JSON.parse(fs.readFileSync('firestore.indexes.json', 'utf8'))
  assert.ok(indexes.indexes.some(index =>
    index.collectionGroup === 'appointments' &&
    index.queryScope === 'COLLECTION' &&
    index.fields[0]?.fieldPath === 'clinic_id' &&
    index.fields[1]?.fieldPath === 'phone'
  ))
})

test('Cloudflare tracing is sampled and Firestore errors omit sensitive URLs and bodies', () => {
  const config = fs.readFileSync('wrangler.toml', 'utf8')
  const rest = fs.readFileSync('src/lib/server/firebase-rest.ts', 'utf8')
  assert.match(config, /\[observability\.traces\]\nenabled = true\nhead_sampling_rate = 0\.01/)
  assert.match(config, /\[observability\.logs\]\nenabled = true\nhead_sampling_rate = 0\.01/)
  assert.ok(!rest.includes('Request to ${url} failed'))
  assert.ok(!rest.includes('const errorBody = await res.clone().text()'))
  const queueEndpoint = fs.readFileSync('src/app/api/clinic/[slug]/appointments/day/route.ts', 'utf8')
  assert.ok(queueEndpoint.includes("'Server-Timing':"), 'queue responses must expose timings')
  assert.ok(queueEndpoint.includes('authenticationMs.toFixed(1)'))
  assert.ok(queueEndpoint.includes('queueLoadMs.toFixed(1)'))
})
