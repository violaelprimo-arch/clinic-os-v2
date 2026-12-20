import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { normalizeEgyptianMobile, formatEgyptianMobileLocal } from '../src/lib/referrals/phone.ts'
import {
  DEFAULT_REFERRAL_SETTINGS, normalizeReferralSettings, publicReferralSettings,
} from '../src/lib/referrals/settings.ts'
import { computeSubscriptionBar, toCairoDay } from '../src/lib/subscription-status.ts'
import { REFERRAL_COPY } from '../src/lib/copy/referrals.ts'

test('Egyptian mobiles normalize to 201xxxxxxxxx from every accepted form', () => {
  for (const input of ['01012345678', '+201012345678', '201012345678', '00201012345678',
    '010 1234 5678', '010-1234-5678', '(010) 12345678', '٠١٠١٢٣٤٥٦٧٨', '1012345678']) {
    assert.equal(normalizeEgyptianMobile(input), '201012345678', input)
  }
  assert.equal(normalizeEgyptianMobile('01112345678'), '201112345678')
  assert.equal(normalizeEgyptianMobile('01212345678'), '201212345678')
  assert.equal(normalizeEgyptianMobile('01512345678'), '201512345678')
  assert.equal(formatEgyptianMobileLocal('201512345678'), '01512345678')
})

test('invalid Egyptian mobiles are rejected', () => {
  for (const bad of ['', '0101234567', '010123456789', '01312345678', '01412345678', '0221234567',
    '+2010123456', '+971501234567', 'abc', '0101234567x', null, undefined, {}]) {
    assert.equal(normalizeEgyptianMobile(bad), null, String(bad))
  }
})

test('referral settings default and accept owner overrides', () => {
  const empty = normalizeReferralSettings({})
  assert.ok(empty.ok)
  assert.deepEqual(empty.value, { ...DEFAULT_REFERRAL_SETTINGS })
  assert.equal(DEFAULT_REFERRAL_SETTINGS.inviteeTrialDays, 14)
  assert.equal(DEFAULT_REFERRAL_SETTINGS.minRealPatients, 20)
  const custom = normalizeReferralSettings({ minRealPatients: '30', staleDays: 10, vipPackageId: 'pkg_vip' }, true)
  assert.ok(custom.ok)
  assert.equal(custom.value.minRealPatients, 30)
  assert.equal(custom.value.staleDays, 10)
  assert.equal(custom.value.vipPackageId, 'pkg_vip')
})

test('strict settings reject out-of-range, non-integer and unordered ladders', () => {
  const range = normalizeReferralSettings({ inviteeTrialDays: 500 }, true)
  assert.equal(range.ok, false)
  assert.equal(range.errors[0].key, 'inviteeTrialDays')
  assert.equal(normalizeReferralSettings({ staleDays: 2.5 }, true).ok, false)
  assert.equal(normalizeReferralSettings({ vipPackageId: '../x' }, true).ok, false)
  const ladder = normalizeReferralSettings({ tier2Confirmed: 6 }, true)
  assert.equal(ladder.ok, false)
  assert.ok(ladder.errors.some((e) => e.key === 'ladder'))
  const renew = normalizeReferralSettings({ renewDangerDays: 7 }, true)
  assert.ok(!renew.ok && renew.errors.some((e) => e.key === 'renew'))
  // Lenient read of a broken stored doc falls back to safe defaults.
  const lenient = normalizeReferralSettings({ tier2Confirmed: 9, renewDangerDays: 9, staleDays: -1 })
  assert.ok(lenient.ok)
  assert.equal(lenient.value.tier2Confirmed, 3)
  assert.equal(lenient.value.renewDangerDays, 3)
  assert.equal(lenient.value.staleDays, 7)
  assert.deepEqual(Object.keys(publicReferralSettings(lenient.value)).sort(),
    ['enabled', 'inviteeTrialDays', 'renewDangerDays', 'renewWarningDays', 'slotsPerCycle'])
})

const opts = (now) => ({ now: new Date(now), warningDays: 7, dangerDays: 3 })

test('subscription bar: days left, tones and renew button', () => {
  const clinic = { packageName: 'الاحترافية', activationDate: '2026-12-01', expirationDate: '2026-12-30', isActive: true }
  const ok = computeSubscriptionBar(clinic, opts('2026-12-10T10:00:00Z'))
  assert.equal(ok.daysLeft, 20)
  assert.equal(ok.totalDays, 30)
  assert.equal(ok.tone, 'ok')
  assert.equal(ok.showRenew, false)
  assert.equal(ok.paidPercent, 70)
  assert.equal(computeSubscriptionBar(clinic, opts('2026-12-23T10:00:00Z')).tone, 'warning')
  assert.equal(computeSubscriptionBar(clinic, opts('2026-12-22T10:00:00Z')).tone, 'ok')
  const danger = computeSubscriptionBar(clinic, opts('2026-12-27T10:00:00Z'))
  assert.equal(danger.tone, 'danger')
  assert.equal(danger.showRenew, true)
  // Expiry day itself still counts (valid through the end of the Cairo day).
  const lastDay = computeSubscriptionBar(clinic, opts('2026-12-30T21:00:00Z'))
  assert.equal(lastDay.daysLeft, 0)
  assert.equal(lastDay.tone, 'danger')
  assert.ok(lastDay.paidPercent > 0)
  const expired = computeSubscriptionBar(clinic, opts('2026-12-30T22:30:00Z'))
  assert.equal(expired.tone, 'expired')
  assert.equal(expired.paidPercent, 0)
  assert.equal(computeSubscriptionBar({ ...clinic, isActive: false }, opts('2026-12-10T10:00:00Z')).tone, 'expired')
})

test('subscription bar: bonus days sit at the end and split the bar', () => {
  const clinic = { packageName: 'الأساسية', activationDate: '2026-12-01', expirationDate: '2027-01-13' }
  const s = computeSubscriptionBar(clinic, {
    ...opts('2026-12-10T10:00:00Z'),
    bonusItems: [{ days: 14, labelAr: 'دعوة د. سارة', labelEn: 'Invite: Dr. Sara' }, { days: 0, labelAr: 'x', labelEn: 'x' }],
  })
  assert.equal(s.totalDays, 44)
  assert.equal(s.daysLeft, 34)
  assert.equal(s.remainingBonusDays, 14)
  assert.equal(s.remainingPaidDays, 21)
  assert.equal(s.bonusItems.length, 1)
  assert.ok(s.bonusPercent > 0 && s.paidPercent > 0)
  // Near the end only bonus days remain.
  const late = computeSubscriptionBar(clinic, { ...opts('2027-01-05T10:00:00Z'), bonusItems: [{ days: 14, labelAr: '', labelEn: '' }] })
  assert.equal(late.remainingPaidDays, 0)
  assert.equal(late.remainingBonusDays, 9)
})

test('subscription bar: open-ended, trial, VIP and legacy dates', () => {
  const open = computeSubscriptionBar({ packageName: '' }, { ...opts('2026-12-10T10:00:00Z'), fallbackPackageName: 'الباقة الأساسية' })
  assert.equal(open.tone, 'open')
  assert.equal(open.packageName, 'الباقة الأساسية')
  assert.equal(computeSubscriptionBar({ isTrial: true, expirationDate: '2026-12-15' }, opts('2026-12-10T10:00:00Z')).isTrial, true)
  const vip = computeSubscriptionBar({ expirationDate: '2027-02-01' }, {
    ...opts('2026-12-10T10:00:00Z'), vip: { until: '2027-01-09', originalPackageName: 'الاحترافية' },
  })
  assert.equal(vip.vip.untilDate, '2027-01-09')
  const vipOver = computeSubscriptionBar({ expirationDate: '2027-02-01' }, {
    ...opts('2027-01-10T10:00:00Z'), vip: { until: '2027-01-09', originalPackageName: 'الاحترافية' },
  })
  assert.equal(vipOver.vip, null)
  assert.equal(toCairoDay('20266-12-31'), '2026-12-31')
  assert.equal(toCairoDay('2026-12-31T23:30:00Z'), '2027-01-01')
  assert.equal(toCairoDay('garbage'), null)
})

test('copy file has the same keys in Arabic and English', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) =>
    v && typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`]).sort()
  assert.deepEqual(keys(REFERRAL_COPY.en), keys(REFERRAL_COPY.ar))
  assert.equal(REFERRAL_COPY.ar.subscriptionBar.bonusBadge(14), 'مكافأة +14 يوم')
})

test('subscription bar is mounted for the doctor only', () => {
  const layout = readFileSync(new URL('../src/app/clinic/[slug]/admin/layout.tsx', import.meta.url), 'utf8')
  assert.match(layout, /role === 'doctor' && clinic && \(\s*<SubscriptionBar/)
  assert.match(layout, /role !== 'doctor' && \(\(\) => \{\s*if \(!clinic\?\.expirationDate\)/)
})

test('referral data stays server-only (default-deny rules, owner/staff APIs)', () => {
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8')
  for (const c of ['referral_settings', 'referrals', 'referral_slots', 'rewards', 'user_ui_prefs', 'user_onboarding']) {
    assert.ok(!new RegExp(`match /${c}/`).test(rules), `${c} must not be opened in rules`)
  }
  const ownerApi = readFileSync(new URL('../src/app/api/owner/referral-settings/route.ts', import.meta.url), 'utf8')
  assert.equal((ownerApi.match(/await requireOwner\(request\)/g) || []).length, 2)
  const prefsApi = readFileSync(new URL('../src/app/api/clinic/[slug]/ui-prefs/route.ts', import.meta.url), 'utf8')
  assert.equal((prefsApi.match(/getCurrentClinicStaff\(req, slug\)/g) || []).length, 2)
})
