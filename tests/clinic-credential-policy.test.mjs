import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  normalizeDoctorEmail,
  isCurrentClinicDoctor,
  pickNormalClinicSettings,
} from '../src/lib/clinic-credential-policy.ts'
import { createSessionToken, verifySessionToken } from '../src/lib/auth-crypto.ts'

const clinicId = 'clinic-123'
const slug = 'clinic-example'
const clinic = { slug, doctorEmail: 'doctor@example.com' }
const doctorSession = {
  role: 'doctor', clinicId, slug, email: 'DOCTOR@example.com', issuedAt: 1770000000000,
}

test('Only the doctor of this exact clinic can change credentials', () => {
  assert.equal(isCurrentClinicDoctor(doctorSession, clinic, clinicId, slug), true)
  assert.equal(isCurrentClinicDoctor({ ...doctorSession, role: 'assistant' }, clinic, clinicId, slug), false)
  assert.equal(isCurrentClinicDoctor({ ...doctorSession, role: 'owner' }, clinic, clinicId, slug), false)
  assert.equal(isCurrentClinicDoctor({ ...doctorSession, clinicId: 'other' }, clinic, clinicId, slug), false)
  assert.equal(isCurrentClinicDoctor({ ...doctorSession, slug: 'other' }, clinic, clinicId, slug), false)
  assert.equal(isCurrentClinicDoctor({ ...doctorSession, email: 'other@example.com' }, clinic, clinicId, slug), false)
})

test('Password changes invalidate older doctor sessions', () => {
  assert.equal(isCurrentClinicDoctor(doctorSession, {
    ...clinic, passwordLastChangedAt: new Date(doctorSession.issuedAt + 1000).toISOString(),
  }, clinicId, slug), false)
  assert.equal(isCurrentClinicDoctor(doctorSession, {
    ...clinic, passwordLastChangedAt: new Date(doctorSession.issuedAt - 1000).toISOString(),
  }, clinicId, slug), true)
  assert.equal(isCurrentClinicDoctor(doctorSession, { ...clinic, credentialsVersion: 5 }, clinicId, slug), false)
})

test('Normal settings cannot update credentials, tenant IDs or platform roles', () => {
  assert.deepEqual(pickNormalClinicSettings({
    clinicName: 'Clinic', maxDailyBookings: 5,
    doctorEmail: 'attacker@example.com', doctorPasswordHash: 'forged',
    doctorPassword: 'exposed', mustChangePassword: false,
    clinicId: 'other', platformOwner: true, subscriptionStatus: 'active',
  }), { clinicName: 'Clinic', maxDailyBookings: 5 })
  assert.deepEqual(pickNormalClinicSettings(null), {})
})

test('Owner-hidden fields cannot be saved through doctor settings API', () => {
  const configured = { hiddenSections: ['settings.branding.colors', 'settings.queue'] }
  const changes = pickNormalClinicSettings({
    primaryColor: '#ff0000',
    clinicName: 'Allowed Name',
    weeklySchedule: [],
    maxDailyBookings: 500,
    showPrices: false,
    doctorEmail: 'attacker@example.com',
    isActive: true,
  }, configured)
  assert.deepEqual(changes, { clinicName: 'Allowed Name', showPrices: false })
})

test('Lab accounts and TV settings are permitted unless their sections are hidden', () => {
  const labAccounts = [{ id: 'lab_1', username: 'lab_main', branchId: 'main' }]
  const tvSettings = { displayMode: 'dual' }
  assert.deepEqual(
    pickNormalClinicSettings({ labAccounts, tvSettings }, { hiddenSections: [] }),
    { labAccounts, tvSettings },
  )
  assert.deepEqual(
    pickNormalClinicSettings({ labAccounts, tvSettings }, { hiddenSections: ['settings.staff.permissions', 'tvScreen'] }),
    {},
  )
})

test('Doctor email normalization rejects invalid addresses', () => {
  assert.equal(normalizeDoctorEmail(' Doctor@Example.Com '), 'doctor@example.com')
  assert.equal(normalizeDoctorEmail('not-an-email'), null)
  assert.equal(normalizeDoctorEmail(undefined), null)
})

test('Production clinic sessions must use a non-default secret', async () => {
  const previous = {
    env: process.env.NODE_ENV,
    clinic: process.env.CLINIC_SESSION_SECRET,
    auth: process.env.AUTH_SECRET,
  }
  try {
    process.env.NODE_ENV = 'production'
    delete process.env.CLINIC_SESSION_SECRET
    delete process.env.AUTH_SECRET
    const payload = { role: 'doctor', clinicId, slug, name: 'Doctor' }
    await assert.rejects(createSessionToken(payload), /CLINIC_SESSION_SECRET_REQUIRED/)
    process.env.CLINIC_SESSION_SECRET = 'a-secret-with-more-than-32-characters-for-tests'
    const token = await createSessionToken(payload)
    assert.equal((await verifySessionToken(token)).valid, true)
    process.env.CLINIC_SESSION_SECRET = 'a-second-long-secret-for-rotation-testing'
    assert.equal((await verifySessionToken(token)).valid, false)
  } finally {
    for (const [key, value] of Object.entries({
      NODE_ENV: previous.env,
      CLINIC_SESSION_SECRET: previous.clinic,
      AUTH_SECRET: previous.auth,
    })) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})
