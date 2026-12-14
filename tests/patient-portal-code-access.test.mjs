// Patient file by 4-digit code: allocation, sign-in guard, signed QR link, WhatsApp details.
// Uses in-memory stores and made-up patients only.
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createInMemoryErpStore,
  setErpStoreForTesting,
  allocateOrGetClinicPatientServer,
  allocatePatientCodeServer,
} from '../src/lib/server/erp-store.ts'
import {
  setPortalStoreForTesting,
  findClinicPatientByCode,
  phonesMatch,
  normalizePortalPhone,
  createPatientFileToken,
  verifyPatientFileToken,
  buildPatientFilePath,
  getPortalLoginGuard,
  recordPortalLoginFailure,
  clearPortalLoginFailures,
  CODE_MAX_FAILURES,
  CODE_LOCK_MS,
  IP_MAX_FAILURES,
} from '../src/lib/server/patient-portal-access.ts'
import { buildWpSenderMessage, buildPortalAccessBlock } from '../src/lib/server/whatsapp-scheduler.ts'

function withStores(initial = {}) {
  const store = createInMemoryErpStore(initial)
  setErpStoreForTesting(store)
  setPortalStoreForTesting(store)
  return store
}
function resetStores() {
  setErpStoreForTesting(null)
  setPortalStoreForTesting(null)
}

test('new patients get a 4-digit code, unique per clinic, reused by phone+name', async () => {
  withStores()
  try {
    const a = await allocateOrGetClinicPatientServer({ clinicId: 'c1', name: 'مريض تجريبي', phone: '01000000001' })
    assert.match(a.patientCode, /^\d{4}$/)
    assert.equal(a.patientCode, '1001')
    const again = await allocateOrGetClinicPatientServer({ clinicId: 'c1', name: 'مريض تجريبي', phone: '01000000001' })
    assert.equal(again.id, a.id)
    assert.equal(again.patientCode, '1001')
    // Same phone, different family member -> own file, own code
    const sibling = await allocateOrGetClinicPatientServer({ clinicId: 'c1', name: 'طفل تجريبي', phone: '01000000001' })
    assert.notEqual(sibling.id, a.id)
    assert.equal(sibling.patientCode, '1002')
    // Another clinic starts its own sequence
    const other = await allocateOrGetClinicPatientServer({ clinicId: 'c2', name: 'مريض تجريبي', phone: '01000000001' })
    assert.equal(other.patientCode, '1001')
  } finally {
    resetStores()
  }
})

test('a code already taken in the clinic is skipped (lost counter lease)', async () => {
  withStores({
    'clinic_patients/existing': { clinicId: 'c1', patientCode: '1001', name: 'قديم', normalizedPhone: '01000000009' },
  })
  try {
    assert.equal(await allocatePatientCodeServer('c1'), '1002')
  } finally {
    resetStores()
  }
})

test('after 9999 the clinic continues with 5-digit codes, never repeating', async () => {
  withStores({
    'clinic_counters/c1_patient_code_4d': { lastValue: 9999 },
    'clinic_counters/c1_patient_code': { lastValue: 10004 },
  })
  try {
    assert.equal(await allocatePatientCodeServer('c1'), '10005')
  } finally {
    resetStores()
  }
})

test('lookup by code stays inside the clinic and ignores archived files', async () => {
  withStores({
    'clinic_patients/p1': { clinicId: 'c1', patientCode: '1234', name: 'أ', phone: '01000000001' },
    'clinic_patients/p2': { clinicId: 'c2', patientCode: '1235', name: 'ب', phone: '01000000002' },
    'clinic_patients/p3': { clinicId: 'c1', patientCode: '1236', name: 'ج', phone: '01000000003', archived: true },
  })
  try {
    assert.equal((await findClinicPatientByCode('c1', '1234'))?.id, 'p1')
    assert.equal(await findClinicPatientByCode('c1', '1235'), null)
    assert.equal(await findClinicPatientByCode('c1', '1236'), null)
    assert.equal(await findClinicPatientByCode('c1', '12a4'), null)
  } finally {
    resetStores()
  }
})

test('mobile number as password accepts common Egyptian formats only for the same number', () => {
  assert.equal(normalizePortalPhone('+20 100 000 0001'), '01000000001')
  assert.ok(phonesMatch('01000000001', '+201000000001'))
  assert.ok(phonesMatch('00201000000001', '1000000001'))
  assert.ok(phonesMatch('٠١٠٠٠٠٠٠٠٠١', '01000000001'))
  assert.ok(!phonesMatch('01000000002', '01000000001'))
  assert.ok(!phonesMatch('', ''))
})

test('QR token is signed, bound to clinic + code, and expires', async () => {
  const now = Date.UTC(2026, 11, 1)
  const token = await createPatientFileToken({ clinicId: 'c1', patientCode: '1234', now })
  assert.ok(token.length < 40, 'token must stay short for a scannable QR')
  assert.deepEqual(await verifyPatientFileToken({ clinicId: 'c1', patientCode: '1234', token, now }), { valid: true })
  assert.equal((await verifyPatientFileToken({ clinicId: 'c1', patientCode: '1235', token, now })).valid, false)
  assert.equal((await verifyPatientFileToken({ clinicId: 'c2', patientCode: '1234', token, now })).valid, false)
  const [exp, sig] = token.split('.')
  const tampered = `${(parseInt(exp, 36) + 86400 * 365).toString(36)}.${sig}`
  assert.equal((await verifyPatientFileToken({ clinicId: 'c1', patientCode: '1234', token: tampered, now })).reason, 'BAD_SIGNATURE')
  assert.equal(
    (await verifyPatientFileToken({ clinicId: 'c1', patientCode: '1234', token, now: now + 31 * 86400_000 })).reason,
    'EXPIRED',
  )
  assert.equal((await verifyPatientFileToken({ clinicId: 'c1', patientCode: '1234', token: '1234', now })).reason, 'MALFORMED')
  assert.equal(buildPatientFilePath('demo', '1234', token), `/clinic/demo/patient/open?c=1234&t=${encodeURIComponent(token)}`)
})

test('wrong mobile numbers lock the code, then unlock after the wait', async () => {
  withStores()
  const base = { clinicId: 'c1', patientCode: '1234', ip: '198.51.100.7' }
  try {
    let now = Date.UTC(2026, 11, 1)
    for (let i = 1; i < CODE_MAX_FAILURES; i++) {
      const r = await recordPortalLoginFailure({ ...base, now })
      assert.equal(r.locked, false)
    }
    const locked = await recordPortalLoginFailure({ ...base, now })
    assert.equal(locked.locked, true)
    assert.equal((await getPortalLoginGuard({ ...base, now: now + 60_000 })).locked, true)
    // Another device cannot bypass the per-code lock
    assert.equal((await getPortalLoginGuard({ ...base, ip: '203.0.113.9', now: now + 60_000 })).locked, true)
    now += CODE_LOCK_MS + 1000
    assert.equal((await getPortalLoginGuard({ ...base, now })).locked, false)
    const afterLock = await recordPortalLoginFailure({ ...base, now })
    assert.equal(afterLock.locked, false, 'counter restarts after a lock expires')
    await clearPortalLoginFailures(base)
  } finally {
    resetStores()
  }
})

test('one device trying many codes is locked by IP', async () => {
  withStores()
  try {
    const now = Date.UTC(2026, 11, 1)
    let last
    for (let i = 0; i < IP_MAX_FAILURES; i++) {
      last = await recordPortalLoginFailure({ clinicId: 'c1', patientCode: String(2000 + i), ip: '198.51.100.8', now })
    }
    assert.equal(last.locked, true)
    assert.equal((await getPortalLoginGuard({ clinicId: 'c1', patientCode: '3000', ip: '198.51.100.8', now })).locked, true)
    assert.equal((await getPortalLoginGuard({ clinicId: 'c1', patientCode: '3000', ip: '198.51.100.99', now })).locked, false)
  } finally {
    resetStores()
  }
})

test('booking confirmation on WhatsApp carries the code and login link, never the number', () => {
  const job = {
    id: 'conf_x', clinicId: 'c1', clinicSlug: 'demo', appointmentId: 'a1',
    patientName: 'مريض تجريبي', patientPhone: '01000000001', jobType: 'booking_confirmation',
    scheduledAt: '', status: 'queued', clinicName: 'عيادة تجريبية', appointmentDate: '2026-12-20',
    appointmentTime: '', attempts: 0, createdAt: '', updatedAt: '', patientCode: '1234',
  }
  const text = buildWpSenderMessage(job)
  assert.match(text, /1234/)
  assert.match(text, /https:\/\/yalla-clinic\.com\/clinic\/demo\/patient\/login\?code=1234/)
  assert.match(text, /كلمة السر: رقم موبايلك/)
  assert.doesNotMatch(text, /01000000001/)
  // Custom clinic template still gets the block appended
  const custom = buildWpSenderMessage(job, { booking_confirmation: 'تم الحجز يا {اسم_المريض}' })
  assert.match(custom, /^تم الحجز يا مريض تجريبي/)
  assert.match(custom, /1234/)
  // Other message types and jobs without a code are untouched
  assert.doesNotMatch(buildWpSenderMessage({ ...job, jobType: 'appointment_reminder' }), /1234/)
  assert.equal(buildPortalAccessBlock({ patientCode: '', clinicSlug: 'demo' }), '')
})
