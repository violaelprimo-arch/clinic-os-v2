import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import {
  canNudge, canReplace, countRealPatients, effectiveStatus, isValidToken, meetsConfirmation,
  placeReward, refundRevokesConfirmation, rewardId, rewardsDue, trialDayNumber, whatsappUrl,
} from '../src/lib/referrals/engine.ts'
import { DEFAULT_REFERRAL_SETTINGS as S } from '../src/lib/referrals/settings.ts'
import { applyTourAction, shouldShowTour, MAX_TOUR_SKIPS } from '../src/lib/onboarding/tour-state.ts'
import { allTourStepIds, availableSteps, mainTourFor, pageTourFor, TOURS } from '../src/lib/onboarding/tours.ts'
import { REFERRAL_COPY } from '../src/lib/copy/referrals.ts'

const at = (iso) => new Date(iso)
const ref = (o = {}) => ({ status: 'sent', created_at: '2026-12-01T10:00:00Z', ...o })

test('status transitions: sent/opened go stale after staleDays, trial expires unpaid', () => {
  assert.equal(effectiveStatus(ref(), S, at('2026-12-07T09:00:00Z')), 'sent')
  assert.equal(effectiveStatus(ref(), S, at('2026-12-08T10:00:00Z')), 'stale')
  assert.equal(effectiveStatus(ref({ status: 'opened' }), S, at('2026-12-09T00:00:00Z')), 'stale')
  const trial = ref({ status: 'trial', trial_started_at: '2026-12-02T10:00:00Z', trial_ends_on: '2026-12-15' })
  assert.equal(effectiveStatus(trial, S, at('2026-12-15T20:00:00Z')), 'trial')
  assert.equal(effectiveStatus(trial, S, at('2026-12-16T10:00:00Z')), 'expired')
  assert.equal(effectiveStatus({ ...trial, paid_at: '2026-12-10T10:00:00Z' }, S, at('2026-12-20T10:00:00Z')), 'trial')
  assert.equal(effectiveStatus(ref({ status: 'confirmed' }), S, at('2027-06-01T00:00:00Z')), 'confirmed')
  assert.equal(trialDayNumber(trial, at('2026-12-05T10:00:00Z')), 4)
})

test('replacement only for stale/expired, never trial/confirmed, max per slot', () => {
  assert.equal(canReplace('stale', { replacements_count: 0 }, S), true)
  assert.equal(canReplace('expired', { replacements_count: 1 }, S), true)
  assert.equal(canReplace('expired', { replacements_count: 2 }, S), false)
  for (const st of ['sent', 'opened', 'trial', 'confirmed']) assert.equal(canReplace(st, { replacements_count: 0 }, S), false, st)
})

test('"remind" after nudgeIntervalDays, once per interval, only before signup', () => {
  const r = ref()
  assert.equal(canNudge(r, 'sent', S, at('2026-12-03T09:00:00Z')), false)
  assert.equal(canNudge(r, 'sent', S, at('2026-12-04T10:00:00Z')), true)
  const nudged = { ...r, last_nudge_at: '2026-12-04T10:00:00Z' }
  assert.equal(canNudge(nudged, 'opened', S, at('2026-12-06T10:00:00Z')), false)
  assert.equal(canNudge(nudged, 'stale', S, at('2026-12-07T10:00:00Z')), true)
  assert.equal(canNudge(r, 'trial', S, at('2026-12-20T10:00:00Z')), false)
})

test('confirmation needs real payment AND enough real patients', () => {
  assert.equal(meetsConfirmation({ paidAt: null, realPatients: 50 }, S), false)
  assert.equal(meetsConfirmation({ paidAt: '2026-12-10T00:00:00Z', realPatients: 19 }, S), false)
  assert.equal(meetsConfirmation({ paidAt: '2026-12-10T00:00:00Z', realPatients: 20 }, S), true)
  const appts = [
    { status: 'completed', phone: '010' }, { status: 'completed', phone: '010' }, { status: 'in_progress', phone: '011' },
    { status: 'waiting', phone: '012' }, { status: 'cancelled', phone: '013' }, { status: 'no_show', phone: '014' },
  ]
  assert.equal(countRealPatients(appts), 2)
})

test('refund inside the window takes confirmation back, later refunds do not', () => {
  assert.equal(refundRevokesConfirmation('2026-12-01T10:00:00Z', at('2026-12-14T10:00:00Z'), S), true)
  assert.equal(refundRevokesConfirmation('2026-12-01T10:00:00Z', at('2026-12-16T10:00:00Z'), S), false)
  assert.equal(refundRevokesConfirmation(null, at('2026-12-02T10:00:00Z'), S), false)
})

test('reward ladder 1 / 3 / 5 is cumulative and never granted twice', () => {
  const none = new Set()
  assert.deepEqual(rewardsDue('c1', 1, 0, S, none), [])
  const one = rewardsDue('c1', 1, 1, S, none)
  assert.deepEqual(one.map((r) => [r.tier, r.type, r.value]), [[1, 'days', 14]])
  const three = rewardsDue('c1', 1, 3, S, none)
  assert.deepEqual(three.map((r) => r.type), ['days', 'plan_month'])
  const five = rewardsDue('c1', 1, 5, S, none)
  assert.deepEqual(five.map((r) => r.type), ['days', 'plan_month', 'vip_month', 'new_slots'])
  assert.equal(five.find((r) => r.type === 'new_slots').value, 5)
  // Already granted ids are skipped (idempotent).
  const granted = new Set(five.slice(0, 2).map((r) => r.id))
  assert.deepEqual(rewardsDue('c1', 1, 5, S, granted).map((r) => r.type), ['vip_month', 'new_slots'])
  assert.equal(rewardId('c1', 2, 1, 'days'), 'c1_c2_t1_days')
  // New cycle uses new ids.
  assert.notEqual(rewardsDue('c1', 2, 1, S, granted)[0].id, one[0].id)
})

test('free days are appended after the subscription end', () => {
  const r = placeReward('days', 14, { expirationDate: '2027-01-10' }, 'vip', '2026-12-20')
  assert.deepEqual(r, { expirationDate: '2027-01-24', starts_at: '2027-01-11', ends_at: '2027-01-24' })
  // Expired subscription: days start today.
  const e = placeReward('days', 14, { expirationDate: '2026-12-01' }, 'vip', '2026-12-20')
  assert.equal(e.starts_at, '2026-12-20')
  assert.equal(e.expirationDate, '2027-01-02')
})

test('VIP month starts now; already-VIP clinics get it appended; free days wait for VIP to end', () => {
  const v = placeReward('vip_month', 30, { expirationDate: '2027-03-01', packageId: 'basic' }, 'vip', '2026-12-20')
  assert.equal(v.vipUntil, '2027-01-18')
  assert.equal(v.starts_at, '2026-12-20')
  assert.equal(v.expirationDate, '2027-03-01')
  // Subscription would end inside the VIP month: VIP month carries it.
  const short = placeReward('vip_month', 30, { expirationDate: '2026-12-25', packageId: 'basic' }, 'vip', '2026-12-20')
  assert.equal(short.expirationDate, '2027-01-18')
  // Already VIP subscriber: a free VIP month appended at the end.
  const already = placeReward('vip_month', 30, { expirationDate: '2027-03-01', packageId: 'vip' }, 'vip', '2026-12-20')
  assert.equal(already.vipUntil, undefined)
  assert.equal(already.starts_at, '2027-03-02')
  assert.equal(already.expirationDate, '2027-03-31')
  // Free days during an active reward VIP that outlasts the subscription start after VIP.
  const overlap = placeReward('days', 14, { expirationDate: '2027-01-18', vipUntil: '2027-01-18', packageId: 'vip' }, 'vip', '2026-12-20')
  assert.equal(overlap.starts_at, '2027-01-19')
  const overlap2 = placeReward('days', 14, { expirationDate: '2027-01-05', vipUntil: '2027-01-18', packageId: 'vip' }, 'vip', '2026-12-20')
  assert.equal(overlap2.starts_at, '2027-01-19')
  assert.equal(overlap2.expirationDate, '2027-02-01')
})

test('tokens and WhatsApp links', () => {
  assert.equal(isValidToken('abcDEF123_-abcDEF123_-ab'), true)
  assert.equal(isValidToken('../etc/passwd'), false)
  assert.equal(isValidToken('short'), false)
  assert.equal(whatsappUrl('201012345678', 'د. سارة\nhttps://x/i/t'), 'https://wa.me/201012345678?text=%D8%AF.%20%D8%B3%D8%A7%D8%B1%D8%A9%0Ahttps%3A%2F%2Fx%2Fi%2Ft')
})

test('onboarding: skip (max twice), dont-show, complete, replay', () => {
  assert.equal(MAX_TOUR_SKIPS, 2)
  let r = null
  assert.equal(shouldShowTour(r), true)
  r = applyTourAction(r, 'skip')
  assert.equal(r.skip_count, 1)
  assert.equal(shouldShowTour(r), true)
  r = applyTourAction(r, 'skip')
  assert.equal(shouldShowTour(r), false)
  r = applyTourAction(r, 'reset')
  assert.equal(shouldShowTour(r), true)
  assert.equal(shouldShowTour(applyTourAction(r, 'dismiss')), false)
  assert.equal(shouldShowTour(applyTourAction(r, 'complete')), false)
})

test('onboarding: role tours and steps auto-skip hidden features', () => {
  const owner = mainTourFor('doctor')
  const reception = mainTourFor('assistant')
  assert.equal(owner.key, 'owner-main')
  assert.equal(owner.steps.length, 9)
  assert.equal(reception.key, 'reception-main')
  assert.ok(reception.steps.length < owner.steps.length)
  const allNav = new Set(owner.steps.map((s) => s.navId).filter(Boolean))
  assert.equal(availableSteps(owner, 'doctor', allNav).length, 9)
  const noFinance = new Set([...allNav].filter((id) => id !== 'finance' && id !== 'referrals'))
  const steps = availableSteps(owner, 'doctor', noFinance).map((s) => s.id)
  assert.ok(!steps.includes('owner.finance') && !steps.includes('owner.referrals') && steps.includes('owner.welcome'))
  assert.equal(pageTourFor('doctor', '/doctor').key, 'page-rx')
  assert.equal(pageTourFor('assistant', '/doctor'), undefined)
  // Every step has text in both languages.
  for (const tour of TOURS) for (const s of tour.steps) {
    assert.ok(REFERRAL_COPY.ar.tours.steps[s.id], `ar ${s.id}`)
    assert.ok(REFERRAL_COPY.en.tours.steps[s.id], `en ${s.id}`)
  }
})

test('help texts exist for every HelpTip key used in components', () => {
  const files = ['src/components/clinic/PrescriptionEditor.tsx', 'src/components/clinic/InClinicBookingView.tsx',
    'src/app/clinic/[slug]/admin/settings/page.tsx', 'src/components/settings/AssistantAccountModal.tsx',
    'src/components/clinic/referrals/DoctorReferrals.tsx']
  for (const f of files) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')
    for (const m of src.matchAll(/helpKey="([^"]+)"/g)) {
      for (const lang of ['ar', 'en']) {
        const tip = REFERRAL_COPY[lang].help.texts[m[1]]
        assert.ok(tip && tip.title && tip.body, `${lang} ${m[1]}`)
      }
    }
  }
})

test('help tips: same keys in both languages, examples paired, kept to details that need explaining', () => {
  const ar = REFERRAL_COPY.ar.help.texts
  const en = REFERRAL_COPY.en.help.texts
  assert.deepEqual(Object.keys(ar).sort(), Object.keys(en).sort())
  assert.ok(Object.keys(ar).length <= 8, 'help icons should stay few')
  for (const k of Object.keys(ar)) assert.equal(Boolean(ar[k].example), Boolean(en[k].example), k)
  // Obvious fields (name, phone, price) no longer get a "?".
  for (const k of ['help.booking.phone', 'help.booking.patientName', 'help.services.price', 'help.referrals.phone']) {
    assert.equal(ar[k], undefined, k)
  }
})

test('help "?" sits outside the field, never inside an input', () => {
  const src = readFileSync(new URL('../src/components/clinic/PrescriptionEditor.tsx', import.meta.url), 'utf8')
  const line = src.split('\n').find((l) => l.includes('helpKey="help.prescription.drug"'))
  assert.ok(line && !/absolute/.test(line), 'drug-search tip must not be positioned inside the input')
})

test('server-only guarantees: referral writes and payments go through owner/doctor APIs', () => {
  const doctorApi = readFileSync(new URL('../src/app/api/clinic/[slug]/referrals/route.ts', import.meta.url), 'utf8')
  assert.match(doctorApi, /staff\.user\.role !== 'doctor'/)
  const payApi = readFileSync(new URL('../src/app/api/owner/clinics/[clinicId]/payment/route.ts', import.meta.url), 'utf8')
  assert.match(payApi, /await requireOwner\(request\)/)
  assert.match(payApi, /onInviteePaymentChanged/)
  const owner = readFileSync(new URL('../src/app/owner/OwnerDashboardClient.tsx', import.meta.url), 'utf8')
  assert.ok(!/updateDoc\(doc\(db, 'clinics', paymentModalClinic\.id\), payload\)/.test(owner), 'payment must not be written from the browser')
  const service = readFileSync(new URL('../src/lib/server/referral-service.ts', import.meta.url), 'utf8')
  assert.match(service, /existing && existing\.status !== 'revoked'\) return/, 'reward grant must be idempotent')
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8')
  for (const c of ['referral_profiles', 'referral_events', 'user_onboarding']) assert.ok(!rules.includes(`match /${c}/`))
})

test('every clinic page has a tour behind the top "?", with texts in both languages', async () => {
  const pages = ['', '/doctor', '/prescriptions', '/patients', '/patients/abc123', '/drugs', '/lab', '/inventory',
    '/accounts', '/finance', '/analytics', '/ai-training', '/branches', '/whatsapp', '/settings']
  for (const p of pages) assert.ok(pageTourFor('doctor', p), `doctor ${p}`)
  assert.ok(pageTourFor('doctor', '/referrals'))
  assert.equal(pageTourFor('assistant', '/referrals'), undefined)
  assert.equal(pageTourFor('doctor', '/patients/abc/extra'), undefined)
  for (const id of allTourStepIds()) {
    for (const lang of ['ar', 'en']) assert.ok(REFERRAL_COPY[lang].tours.steps[id]?.body, `${lang} ${id}`)
  }
})

test('settings tour explains every settings tab', async () => {
  const src = readFileSync(new URL('../src/app/clinic/[slug]/admin/settings/page.tsx', import.meta.url), 'utf8')
  const tabIds = [...src.matchAll(/\{ id: '([a-z_]+)', label: t\('tab_/g)].map((m) => m[1])
  assert.ok(tabIds.length >= 8)
  const selectors = pageTourFor('doctor', '/settings').steps.map((s) => s.selector || '')
  for (const id of tabIds) assert.ok(selectors.includes(`[data-tour="settings-tab-${id}"]`), id)
})

test('tour selectors point at elements that exist in the code', () => {
  const tours = readFileSync(new URL('../src/lib/onboarding/tours.ts', import.meta.url), 'utf8')
  const ids = [...tours.matchAll(/data-tour="([a-z0-9-]+)"/g)].map((m) => m[1]).filter((id) => !id.startsWith('settings-tab-'))
  const files = execSync('git ls-files src', { cwd: new URL('..', import.meta.url) }).toString().split('\n').filter((f) => f.endsWith('.tsx'))
  const all = files.map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).join('\n')
  for (const id of ids) assert.ok(all.includes(`data-tour="${id}"`), id)
})
