import test from 'node:test'
import assert from 'node:assert/strict'
import { clinicFeatureValue, clinicOwnChoices, planClinicPatch, planIncludes } from '../src/lib/feature-registry.ts'
import { isClinicFeatureEnabled } from '../src/lib/feature-flags.ts'
import { isOwnerSectionVisible } from '../src/lib/clinicAccessPolicy.ts'
import { resolveEffectiveWhatsAppPolicy, getNewClinicDefaultWhatsAppPolicy } from '../src/lib/whatsapp-policy.ts'
import { DECEMBER_PLANS, freezeClinic } from '../src/lib/plans-december.ts'
import { planDiscount, planPrices, planFormToDoc, planToForm, savingPercent } from '../src/lib/owner-plan-form.ts'
import { applyPlanToForm, clinicToForm, formToClinicPatch } from '../src/lib/owner-clinic-form.ts'
import { aiQuota, aiUsageMonth } from '../src/lib/ai-quota.ts'
import { isPaymentMethodAllowed } from '../src/lib/payment-methods.ts'

const [basic, pro, complete] = DECEMBER_PLANS.map((p, i) => ({ id: `p${i}`, name: ['أ', 'ب', 'ج'][i], ...p.doc }))
const on = (plan, clinic = {}) => ({ ...clinic, ...planClinicPatch(clinic, plan) })

test('the three plans carry the approved prices and the crossed-out price', () => {
  assert.deepEqual([basic, pro, complete].map(planPrices), [
    { monthly: 600, sixMonths: 3300, yearly: 6000 },
    { monthly: 800, sixMonths: 4400, yearly: 8000 },
    { monthly: 1200, sixMonths: 6600, yearly: 12000 },
  ])
  assert.deepEqual([basic, pro, complete].map((p) => planDiscount(p)), [
    { before: 800, percent: 25 }, { before: 1000, percent: 20 }, { before: 1500, percent: 20 },
  ])
  assert.deepEqual(planDiscount(basic, 'sixMonths'), { before: 4800, percent: 31 })
  assert.equal(savingPercent(3300, 600, 6), 8)
  assert.equal(planDiscount({ price: 600, originalPrice: 600 }), null)
  assert.equal(planDiscount({ price: 600 }), null)
})

test('each plan opens and closes the approved features for its clinic', () => {
  const [a, b, c] = [on(basic), on(pro), on(complete)]
  for (const id of ['onlineBooking', 'patientPortal', 'prescriptions', 'drugs', 'financeReports', 'expenses', 'accountsPage']) {
    assert.ok(isClinicFeatureEnabled(a, id), id)
  }
  for (const id of ['tvScreen', 'customTemplate', 'whatsapp', 'analytics', 'inventory', 'onlinePayment', 'branches', 'branding']) {
    assert.equal(isClinicFeatureEnabled(a, id), false, id)
    assert.equal(isClinicFeatureEnabled(b, id), true, id)
  }
  for (const id of ['lab', 'labOrders', 'labRadiology', 'labBooking', 'dualTvScreen', 'ai']) {
    assert.equal(isClinicFeatureEnabled(b, id), false, id)
    assert.equal(isClinicFeatureEnabled(c, id), true, id)
  }
  assert.deepEqual([a, b, c].map((x) => x.maxBranches), [1, 3, 5])
})

test('a plan controls the sections of the doctor settings page', () => {
  const a = on(basic, { hiddenSections: ['settings.staff'] })
  assert.equal(isOwnerSectionVisible(a, 'settings.payment.methods'), false)
  assert.equal(isOwnerSectionVisible(a, 'settings.staff'), true)
  assert.equal(isOwnerSectionVisible(on(pro, a), 'settings.payment.methods'), true)
  assert.equal(isOwnerSectionVisible(on(pro, a), 'settings.ai'), false)
  assert.equal(planIncludes(basic, 'settings.payment.methods'), false)
})

test('WhatsApp really stops and starts with the plan', () => {
  const policy = (clinic) => resolveEffectiveWhatsAppPolicy({ clinic, waConfig: { enabled: true, settings: {} } })
  const a = on(basic)
  assert.equal(policy(a).serviceEnabled, false)
  assert.equal(policy(on(pro, a)).features.booking_confirmation.autoSend, true)
  const fresh = { whatsappPolicy: getNewClinicDefaultWhatsAppPolicy() }
  assert.equal(policy(on(pro, fresh)).features.booking_confirmation.autoSend, true)
  // A single message type the owner closed stays closed.
  const own = { whatsappPolicy: { sectionVisible: true, features: { queue_alert: { visible: true, enabled: false, mode: 'disabled' } } } }
  assert.equal(policy(on(pro, own)).features.queue_alert.enabled, false)
})

test('the basic plan takes cash only', () => {
  assert.equal(isPaymentMethodAllowed(on(basic), 'instapay'), false)
  assert.equal(isPaymentMethodAllowed(on(basic), 'cash'), true)
  assert.equal(isPaymentMethodAllowed(on(pro), 'wallet'), true)
  assert.equal(isPaymentMethodAllowed({}, 'instapay'), true)
})

test('AI replies start again each month and a trial gets 50', () => {
  const now = new Date('2026-12-24T10:00:00Z')
  assert.equal(aiUsageMonth(now), '2026-12')
  assert.deepEqual(aiQuota({ aiResponsesLimit: 500, aiResponsesCount: 500, aiResponsesMonth: '2026-11' }, now), { used: 0, limit: 500 })
  assert.deepEqual(aiQuota({ aiResponsesLimit: 500, aiResponsesCount: 7, aiResponsesMonth: '2026-12', isTrial: true }, now), { used: 7, limit: 50 })
})

test('choosing a plan in the editor writes all of it, and extras stay possible', () => {
  const clinic = { slug: 'x', packageName: 'قديمة', hiddenTabs: [], isPaid: true }
  const initial = clinicToForm(clinic, '2026-01-01')
  const form = applyPlanToForm(initial, basic)
  const saved = { ...clinic, ...formToClinicPatch(form, clinic, initial, basic) }
  assert.equal(saved.packageId, 'p0')
  assert.deepEqual(clinicOwnChoices(saved, basic), {})
  const extra = { ...clinic, ...formToClinicPatch({ ...form, features: { ...form.features, tvScreen: true } }, clinic, initial, basic) }
  assert.equal(isClinicFeatureEnabled(extra, 'tvScreen'), true)
  assert.deepEqual(clinicOwnChoices(extra, basic), { tvScreen: true })
})

test('releasing the plans changes nothing for clinics already on them', () => {
  const old = { id: 'p0', name: 'أ', price: 600, maxBranches: 1, allowAi: false, allowBranches: false, allowTvScreen: true }
  const clinic = { ...on(old), id: 'c', packageName: 'أ', maxBranches: 1 }
  const ids = Object.keys(planToForm(old).flags).filter((id) => !id.startsWith('settings.'))
  const before = Object.fromEntries(ids.map((id) => [id, isClinicFeatureEnabled(clinic, id, old)]))
  for (const next of [basic, pro, complete]) {
    const kept = { ...clinic, ...(freezeClinic(clinic, old, { ...old, ...next }) || {}) }
    assert.deepEqual(Object.fromEntries(ids.map((id) => [id, isClinicFeatureEnabled(kept, id, { ...old, ...next })])), before)
    assert.equal(kept.maxBranches, 1)
  }
  const hiddenWhatsApp = { ...clinic, whatsappPolicy: { sectionVisible: false } }
  const kept = { ...hiddenWhatsApp, ...freezeClinic(hiddenWhatsApp, old, { ...old, ...pro }) }
  assert.equal(resolveEffectiveWhatsAppPolicy({ clinic: kept }).sectionVisible, false)
})

test('editing a plan keeps its discount and settings choices', () => {
  const doc = planFormToDoc(planToForm(basic))
  assert.equal(doc.originalPrice, 800)
  assert.equal(doc.featureFlags['settings.payment'], false)
  assert.equal(clinicFeatureValue(on(doc), 'settings.payment'), false)
})
