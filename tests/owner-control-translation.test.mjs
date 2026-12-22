import test from 'node:test'
import assert from 'node:assert/strict'
import { clinicOwnChoices, planClinicPatch, clinicFeatureValue } from '../src/lib/feature-registry.ts'
import { isClinicFeatureEnabled } from '../src/lib/feature-flags.ts'
import { clinicToForm, formToClinicPatch } from '../src/lib/owner-clinic-form.ts'
import { planFormToDoc, planToForm, savingPercent, setPlanFeature } from '../src/lib/owner-plan-form.ts'
import {
  acceptTranslations, autoEnglish, bareDoctorName, clinicContent, pendingTexts, scopeOfLocation,
} from '../src/lib/content-translation.ts'
import { registerTranslations, translateArabicToEnglish } from '../src/lib/arabic-to-english.ts'

const plan = { id: 'p', name: 'باقة', price: 500, maxBranches: 2 }

test('a platform-wide hidden feature is off even when the clinic turned it on', () => {
  const clinic = { featureOverrides: { onlineBooking: true } }
  assert.equal(isClinicFeatureEnabled(clinic, 'onlineBooking'), true)
  assert.equal(isClinicFeatureEnabled({ ...clinic, platformHiddenFeatures: ['onlineBooking'] }, 'onlineBooking'), false)
})

test('a plan change keeps what the owner set for one clinic', () => {
  const clinic = { packageName: 'باقة', featureOverrides: { tvScreen: false } }
  assert.equal(clinicOwnChoices(clinic, plan).tvScreen, false)
  const patch = planClinicPatch(clinic, plan, clinicOwnChoices(clinic, plan))
  assert.equal(clinicFeatureValue({ ...clinic, ...patch }, 'tvScreen'), false)
})

test('saving the clinic editor writes only what changed', () => {
  const clinic = { slug: 'x', clinicName: 'عيادة', doctorName: 'اسم', specialty: 'جلدية', paidAmount: 100, isPaid: false }
  const initial = clinicToForm(clinic, '2026-01-01')
  const patch = formToClinicPatch({ ...initial, specialty: 'أسنان' }, clinic, initial, null)
  assert.equal(patch.specialty, 'أسنان')
  for (const key of ['clinicName', 'paidAmount', 'isPaid', 'services']) assert.ok(!(key in patch), `${key} must stay untouched`)
})

test('plan form keeps prices and feature lines in step', () => {
  const doc = planFormToDoc(planToForm({ ...plan, priceMonthly: 500, price6Months: 2600, priceYearly: 5000, features: ['نقطة'] }))
  assert.deepEqual([doc.price, doc.price6Months, doc.priceYearly], [500, 2600, 5000])
  assert.equal(savingPercent(5000, 500, 12), 17)
  const off = setPlanFeature(planToForm(plan), 'onlineBooking', false)
  assert.equal(planFormToDoc(off).allowOnlineBooking, false)
})

test('only clinic page texts are translated, never patient data', () => {
  const texts = pendingTexts(clinicContent({
    clinicName: 'عيادة الياسمين الحديثة', doctorName: 'د. فلان', services: [{ name: 'جلسة ليزر كربوني' }],
    patients: [{ name: 'مريض سري' }], lastPatientName: 'مريض سري', doctorPhone: '010',
  }))
  assert.ok(texts.includes('عيادة الياسمين الحديثة') && texts.includes('جلسة ليزر كربوني'))
  assert.ok(!texts.some((t) => t.includes('سري')))
  assert.equal(bareDoctorName('د. فلان'), 'فلان')
})

test('answers that are not English or not requested are dropped', () => {
  const ok = acceptTranslations(['نص'], { translations: [{ i: 0, en: 'Text' }, { i: 3, en: 'Other' }, { i: 0, en: 'نص' }] })
  assert.deepEqual(ok, [{ ar: 'نص', en: 'Text' }])
})

test('a registered translation is used at once', () => {
  assert.equal(registerTranslations([{ ar: 'جلسة ليزر كربوني', en: 'Carbon laser session' }]), true)
  assert.equal(translateArabicToEnglish('جلسة ليزر كربوني'), 'Carbon laser session')
  assert.equal(registerTranslations([{ ar: 'جلسة ليزر كربوني', en: 'Carbon laser session' }]), false)
})

test('English that is still the default follows rewritten Arabic; typed English stays', () => {
  const defaults = { titleAr: 'أ', titleEn: 'A', hero: 'ب', english: { hero: 'B' }, items: [{ id: 1, name: 'ج', nameEn: 'C' }] }
  const out = autoEnglish({ titleAr: 'جديد', titleEn: 'A', hero: 'جديد', english: { hero: 'B' }, items: [{ id: 1, name: 'جديد', nameEn: 'Mine' }] }, defaults)
  assert.equal(out.titleEn, 'جديد')
  assert.equal(out.english.hero, 'جديد')
  assert.equal(out.items[0].nameEn, 'Mine')
})

test('the page address picks its own texts only', () => {
  assert.deepEqual(scopeOfLocation('nour.yalla-clinic.com', '/admin'), { kind: 'clinic', slug: 'nour' })
  assert.deepEqual(scopeOfLocation('owner.yalla-clinic.com', '/'), { kind: 'owner' })
  assert.deepEqual(scopeOfLocation('www.yalla-clinic.com', '/'), { kind: 'landing' })
  assert.equal(scopeOfLocation('www.yalla-clinic.com', '/other'), null)
})
