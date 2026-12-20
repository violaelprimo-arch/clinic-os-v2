/**
 * End-to-end referral flow against the Firestore emulator (fake clinics only).
 * Run: npm run test:referrals:emulator
 */
import assert from 'node:assert/strict'
import { test, before } from 'node:test'

// Test-only shim: the Firestore emulator never answers a document GET that
// carries `?transaction=` (production does). Send those reads as the
// equivalent batchGet call so the real transaction code can run here.
const realFetch = globalThis.fetch
globalThis.fetch = async (input, init = {}) => {
  const url = String(input)
  const m = url.match(/^(http:\/\/(?:127\.0\.0\.1|localhost):\d+\/v1\/(projects\/[^/]+\/databases\/[^/]+)\/documents)\/([^?]+)\?transaction=([^&]+)$/)
  if (!m || (init.method && init.method !== 'GET')) return realFetch(input, init)
  const [, base, db, docPath, tx] = m
  const res = await realFetch(`${base}:batchGet`, {
    ...init, method: 'POST',
    headers: { ...(init.headers || {}), 'Content-Type': 'application/json' },
    body: JSON.stringify({ documents: [`${db}/documents/${decodeURIComponent(docPath)}`], transaction: decodeURIComponent(tx) }),
  })
  const rows = await res.json()
  const found = Array.isArray(rows) ? rows.find((r) => r.found) : null
  return found ? new Response(JSON.stringify(found.found), { status: 200 }) : new Response('{}', { status: 404 })
}
const {
  createInvite, getPublicInvite, linkClinicFromTrialRequest, onInviteePaymentChanged, evaluateInviter,
  replaceInvite, nudgeInvite, revertExpiredVip, subscriptionBonusForClinic, ownerReviewReferral,
} = await import('../src/lib/server/referral-service.ts')
const { readDocument, writeDocument, queryDocumentsByField } = await import('../src/lib/server/firebase-rest.ts')
const { DEFAULT_REFERRAL_SETTINGS } = await import('../src/lib/referrals/settings.ts')
const { cairoDate, addDays } = await import('../src/lib/subscription-status.ts')

const today = cairoDate(new Date())
const inviterId = `inv_${Date.now()}`
const inviter = { slug: `${inviterId}-s`, clinicName: 'عيادة تجريبية', doctorName: 'د. تجربة', doctorPhone: '01099990001',
  doctorEmail: 'inviter@example.test', packageId: 'pkg_basic', packageName: 'الأساسية', expirationDate: addDays(today, 20), maxBranches: 1 }

async function seedPatients(clinicId, n) {
  for (let i = 0; i < n; i++) {
    await writeDocument(`appointments/${clinicId}_a${i}`, { clinic_id: clinicId, phone: `0100000${String(i).padStart(4, '0')}`, status: 'completed', date: today })
  }
}

async function inviteAndConvert(slotNo, phone, { patients = 20, ip = 'ipX', device = 'devX' } = {}) {
  const inv = await createInvite({ clinicId: inviterId, clinic: inviter, slotNo, name: `زميل ${slotNo}`, phone, ipHash: 'ipInviter', deviceId: 'devInviter' })
  const opened = await getPublicInvite(inv.token, true)
  assert.equal(opened.valid, true)
  const reqId = `req_${inv.token}`
  await writeDocument(`trial_requests/${reqId}`, { phone, email: `c${slotNo}@example.test`, referralToken: inv.token, referralIpHash: ip, referralDeviceId: device })
  const clinicId = `cl_${inv.token}`
  await writeDocument(`clinics/${clinicId}`, { slug: clinicId, doctorPhone: phone, isPaid: true })
  const link = await linkClinicFromTrialRequest(reqId, clinicId)
  await seedPatients(clinicId, patients)
  return { token: inv.token, clinicId, link }
}

before(async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'needs the Firestore emulator')
  await writeDocument(`clinics/${inviterId}`, inviter)
  await writeDocument('packages/pkg_vip', { name: 'VIP', price: 1200, maxBranches: 5, allowBranches: true, allowAi: true })
  await writeDocument('referral_settings/main', { ...DEFAULT_REFERRAL_SETTINGS, vipPackageId: 'pkg_vip' })
})

test('validation: bad phone, own phone, duplicate active invite', async () => {
  await assert.rejects(createInvite({ clinicId: inviterId, clinic: inviter, slotNo: 1, name: 'س', phone: '0101', ipHash: '', deviceId: '' }), /INVALID_|اكتب|رقم/)
  await assert.rejects(createInvite({ clinicId: inviterId, clinic: inviter, slotNo: 1, name: 'نفسي', phone: '+201099990001', ipHash: '', deviceId: '' }), (e) => e.code === 'SELF_INVITE')
})

test('full ladder: trial 14 days, confirm on payment + 20 patients, rewards once', async () => {
  const a = await inviteAndConvert(1, '01011110001')
  assert.equal(a.link.linked, true)
  const clinicA = await readDocument(`clinics/${a.clinicId}`)
  assert.equal(clinicA.isTrial, true)
  assert.equal(clinicA.isPaid, false)
  assert.equal(clinicA.expirationDate, addDays(today, DEFAULT_REFERRAL_SETTINGS.inviteeTrialDays - 1))
  assert.equal((await readDocument(`referrals/${a.token}`)).status, 'trial')
  // Duplicate invite to the same phone by another doctor is refused.
  await assert.rejects(createInvite({ clinicId: 'other_clinic', clinic: { doctorPhone: '01000000000' }, slotNo: 1, name: 'x y', phone: '01011110001', ipHash: '', deviceId: '' }), (e) => e.code === 'ALREADY_INVITED')
  // No confirmation before payment.
  await evaluateInviter(inviterId)
  assert.equal((await readDocument(`referrals/${a.token}`)).status, 'trial')
  await onInviteePaymentChanged(a.clinicId, true)
  assert.equal((await readDocument(`referrals/${a.token}`)).status, 'confirmed')
  const after1 = await readDocument(`clinics/${inviterId}`)
  assert.equal(after1.expirationDate, addDays(inviter.expirationDate, 14))
  // Idempotent: evaluating again grants nothing new.
  await evaluateInviter(inviterId)
  await onInviteePaymentChanged(a.clinicId, true)
  assert.equal((await readDocument(`clinics/${inviterId}`)).expirationDate, addDays(inviter.expirationDate, 14))
  const bonus = await subscriptionBonusForClinic(inviterId, after1)
  assert.equal(bonus.bonusItems.length, 1)
  assert.match(bonus.bonusItems[0].labelAr, /زميل 1/)

  const b = await inviteAndConvert(2, '01011110002')
  const c = await inviteAndConvert(3, '01011110003')
  await onInviteePaymentChanged(b.clinicId, true)
  await onInviteePaymentChanged(c.clinicId, true)
  assert.equal((await readDocument(`clinics/${inviterId}`)).expirationDate, addDays(inviter.expirationDate, 14 + 30))

  const d = await inviteAndConvert(4, '01011110004')
  const e = await inviteAndConvert(5, '01011110005')
  await onInviteePaymentChanged(d.clinicId, true)
  await onInviteePaymentChanged(e.clinicId, true)
  const vipClinic = await readDocument(`clinics/${inviterId}`)
  assert.equal(vipClinic.packageId, 'pkg_vip')
  assert.equal(vipClinic.rewardVip.until, addDays(today, 29))
  assert.equal(vipClinic.rewardVip.original.packageId, 'pkg_basic')
  assert.equal(vipClinic.referralFounder, true)
  const profile = await readDocument(`referral_profiles/${inviterId}`)
  assert.equal(profile.current_cycle, 2)
  assert.equal(profile.founder, true)
  const rewards = await queryDocumentsByField('rewards', 'clinic_id', inviterId, 50)
  assert.deepEqual(rewards.map((r) => r.type).sort(), ['days', 'new_slots', 'plan_month', 'vip_month'])

  // VIP month ends -> back to the original plan.
  await writeDocument(`clinics/${inviterId}`, { rewardVip: { ...vipClinic.rewardVip, until: addDays(today, -1) } }, true)
  assert.equal(await revertExpiredVip(inviterId), true)
  const back = await readDocument(`clinics/${inviterId}`)
  assert.equal(back.packageId, 'pkg_basic')
  assert.equal(back.rewardVip, null)
})

test('refund within 14 days un-confirms; replacement rules; nudge interval', async () => {
  // Cycle 2 now; slot 1.
  const r = await inviteAndConvert(1, '01011110011', { patients: 25 })
  await onInviteePaymentChanged(r.clinicId, true)
  assert.equal((await readDocument(`referrals/${r.token}`)).status, 'confirmed')
  const before = (await readDocument(`clinics/${inviterId}`)).expirationDate
  await onInviteePaymentChanged(r.clinicId, false)
  const ref = await readDocument(`referrals/${r.token}`)
  assert.equal(ref.status, 'trial')
  assert.equal(ref.paid_at, null)
  const revoked = (await queryDocumentsByField('rewards', 'clinic_id', inviterId, 50)).find((x) => x.cycle_no === 2 && x.tier === 1)
  assert.equal(revoked.status, 'revoked')
  assert.equal((await readDocument(`clinics/${inviterId}`)).expirationDate, addDays(before, -14))

  // Replace is refused while sent (not stale), allowed once stale, max 2 per slot.
  const s = await createInvite({ clinicId: inviterId, clinic: inviter, slotNo: 2, name: 'متأخر', phone: '01011110021', ipHash: '', deviceId: '' })
  await assert.rejects(replaceInvite(inviterId, 2), (e) => e.code === 'CANNOT_REPLACE')
  await assert.rejects(nudgeInvite(inviterId, s.token), (e) => e.code === 'NUDGE_TOO_SOON')
  const old = new Date(Date.now() - 8 * 86_400_000).toISOString()
  await writeDocument(`referrals/${s.token}`, { created_at: old }, true)
  await nudgeInvite(inviterId, s.token)
  await assert.rejects(nudgeInvite(inviterId, s.token), (e) => e.code === 'NUDGE_TOO_SOON')
  await replaceInvite(inviterId, 2)
  assert.equal((await readDocument(`referrals/${s.token}`)).status, 'revoked')
  const closed = await getPublicInvite(s.token, true)
  assert.equal(closed.valid, false)
  for (const phone of ['01011110022']) {
    const t = await createInvite({ clinicId: inviterId, clinic: inviter, slotNo: 2, name: 'تاني', phone, ipHash: '', deviceId: '' })
    await writeDocument(`referrals/${t.token}`, { created_at: old }, true)
    await replaceInvite(inviterId, 2)
  }
  const t3 = await createInvite({ clinicId: inviterId, clinic: inviter, slotNo: 2, name: 'تالت', phone: '01011110023', ipHash: '', deviceId: '' })
  await writeDocument(`referrals/${t3.token}`, { created_at: old }, true)
  await assert.rejects(replaceInvite(inviterId, 2), (e) => e.code === 'CANNOT_REPLACE')
})

test('anti-abuse: self-invite by email is not linked; same device is flagged until approved', async () => {
  const inv = await createInvite({ clinicId: inviterId, clinic: inviter, slotNo: 3, name: 'نفسي', phone: '01011110031', ipHash: 'ipInviter', deviceId: 'devInviter' })
  await writeDocument('trial_requests/req_self', { phone: '01011110031', email: 'inviter@example.test', referralToken: inv.token })
  await writeDocument('clinics/cl_self', { slug: 'cl_self', doctorPhone: '01011110031' })
  const self = await linkClinicFromTrialRequest('req_self', 'cl_self')
  assert.equal(self.linked, false)
  assert.equal(self.reason, 'self_invite')

  const f = await inviteAndConvert(4, '01011110041', { ip: 'ipInviter', device: 'devInviter' })
  assert.equal(f.link.flagged, true)
  await onInviteePaymentChanged(f.clinicId, true)
  const flagged = await readDocument(`referrals/${f.token}`)
  assert.equal(flagged.status, 'confirmed')
  assert.equal(flagged.review_status, 'pending')
  const cycle2Before = (await queryDocumentsByField('rewards', 'clinic_id', inviterId, 50)).filter((x) => x.cycle_no === 2 && x.status === 'applied')
  assert.equal(cycle2Before.length, 0, 'no reward before owner approval')
  await ownerReviewReferral(f.token, true, 'owner@example.test')
  const cycle2After = (await queryDocumentsByField('rewards', 'clinic_id', inviterId, 50)).filter((x) => x.cycle_no === 2 && x.status === 'applied')
  assert.equal(cycle2After.length, 1)
})
