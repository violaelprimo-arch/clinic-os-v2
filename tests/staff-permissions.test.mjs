import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveStaffAccess, findAssistantAccountByKey, canProfileViewFinancials } from '../src/lib/staff-permissions.ts'
import { normalizeAssistantAccounts } from '../src/lib/server/assistant-credentials.ts'
import { pickNormalClinicSettings } from '../src/lib/clinic-credential-policy.ts'
import { redactPatientForStaff } from '../src/lib/clinic-erp.ts'

const clinic = {
  assistantPermissions: ['appointments', 'accounts'],
  patientPrivacy: { showPatientName: false },
  assistants: [
    { id: 'a1', username: 'rec1', branchId: 'b1' },
    { id: 'a2', username: 'rec2', branchId: 'b1', permissions: ['appointments'], patientPrivacy: { showPatientPhone: false } },
  ],
  labPermissions: { modules: ['orders', 'tests'] },
}

test('assistant without own permissions follows clinic defaults', () => {
  const access = resolveStaffAccess(clinic, 'assistant', clinic.assistants[0])
  assert.deepEqual(access.sections, ['appointments', 'accounts'])
  assert.equal(access.canViewFinancials, true)
  assert.equal(access.privacy.showPatientName, false)
})

test('per-assistant permissions override defaults and hide money without accounts', () => {
  const access = resolveStaffAccess(clinic, 'assistant', clinic.assistants[1])
  assert.deepEqual(access.sections, ['appointments'])
  assert.equal(access.canViewFinancials, false)
  assert.equal(access.privacy.showPatientName, true)
  assert.equal(access.privacy.showPatientPhone, false)
})

test('lab accounts see money only with the accounts or finance module', () => {
  assert.equal(resolveStaffAccess(clinic, 'lab').canViewFinancials, false)
  assert.equal(resolveStaffAccess({ labPermissions: { modules: ['accounts'] } }, 'lab').canViewFinancials, true)
  assert.equal(resolveStaffAccess(clinic, 'doctor').canViewFinancials, true)
})

test('profile flag: restricted roles must opt in explicitly', () => {
  assert.equal(canProfileViewFinancials({ staffRole: 'assistant' }), false)
  assert.equal(canProfileViewFinancials({ staffRole: 'assistant', canViewFinancials: true }), true)
  assert.equal(canProfileViewFinancials({ staffRole: 'doctor' }), true)
})

test('socket account lookup by key', () => {
  assert.equal(findAssistantAccountByKey(clinic, 'a2')?.username, 'rec2')
  assert.equal(findAssistantAccountByKey(clinic, 'doctor'), null)
})

test('patient privacy settings are now accepted by the settings save', () => {
  const picked = pickNormalClinicSettings({ patientPrivacy: { showPatientName: false } }, {})
  assert.deepEqual(picked.patientPrivacy, { showPatientName: false })
})

test('assistant accounts keep sanitized per-account permissions; unknown sections dropped', async () => {
  const { accounts, credentialsChanged } = await normalizeAssistantAccounts(
    [{ id: 'a1', username: 'rec1', branchId: 'b1', permissions: ['appointments', 'evil'], patientPrivacy: { showPatientPhone: false } }],
    [{ id: 'a1', username: 'rec1', branchId: 'b1', passwordHash: 'h' }],
  )
  assert.deepEqual(accounts[0].permissions, ['appointments'])
  assert.equal(accounts[0].patientPrivacy.showPatientPhone, false)
  assert.equal(credentialsChanged, false)
})

test('redaction uses queue_number for hidden names', () => {
  const r = redactPatientForStaff({ patientName: 'X', queue_number: 4, phone: '010' }, 'assistant',
    resolveStaffAccess({ patientPrivacy: { showPatientName: false, showPatientPhone: false } }, 'assistant').privacy)
  assert.equal(r.patientName, 'مريض #4')
  assert.equal(r.phoneHidden, true)
})
