import { getOwnerFeature, planFeatureValue, planFeatureValues, planFieldsFor } from './feature-registry'

type Doc = Record<string, any>

/** The plan form exactly as typed; numbers stay text until saved. */
export interface PlanForm {
  name: string
  subtitle: string
  logoUrl: string
  icon: string
  color: string
  monthly: string
  sixMonths: string
  yearly: string
  originalPrice: string
  discountBadge: string
  aiLimit: string
  maxBranches: string
  badge: string
  popular: boolean
  features: string[]
  flags: Record<string, boolean>
}

export const autoSixMonths = (monthly: number) => Math.round(monthly * 6 * 0.9)
export const autoYearly = (monthly: number) => Math.round(monthly * 10)

/** Prices of a plan for the three billing periods. */
export function planPrices(plan: Doc) {
  const monthly = Number(plan.priceMonthly || plan.price) || 0
  return {
    monthly,
    sixMonths: Number(plan.price6Months) || autoSixMonths(monthly),
    yearly: Number(plan.priceYearly) || autoYearly(monthly),
  }
}

/** Real saving against paying monthly, as a whole percent. */
export const savingPercent = (price: number, monthly: number, months: number) =>
  monthly > 0 ? Math.max(0, Math.round((1 - price / (monthly * months)) * 100)) : 0

export function planToForm(plan: Doc | null): PlanForm {
  if (!plan) {
    return {
      name: '', subtitle: '', logoUrl: '', icon: 'crown', color: '#087CF4', monthly: '450', sixMonths: '2430', yearly: '4320',
      originalPrice: '', discountBadge: '', aiLimit: '100', maxBranches: '1', badge: '', popular: false,
      features: [
        'روشتات ذكية غير محدودة (A4 / A5)',
        'تصدير PDF وصور عالية الدقة للروشتة',
        'بوابة الحجز الذاتي للمرضى وتتبع الدور',
        'إشعارات وتنبيهات تلقائية قبل الكشف',
      ],
      flags: { ...planFeatureValues(null), customTemplate: false },
    }
  }
  const prices = planPrices(plan)
  return {
    name: plan.name || '',
    subtitle: plan.subtitle || '',
    logoUrl: plan.logoUrl || '',
    icon: plan.icon || 'crown',
    color: plan.color || '#087CF4',
    monthly: String(prices.monthly),
    sixMonths: String(prices.sixMonths),
    yearly: String(prices.yearly),
    originalPrice: plan.originalPrice ? String(plan.originalPrice) : '',
    discountBadge: plan.discountBadge || '',
    aiLimit: String(plan.aiResponsesLimit || 100),
    maxBranches: String(plan.maxBranches || 1),
    badge: plan.badge || '',
    popular: Boolean(plan.isPopular || plan.isRecommended),
    features: Array.isArray(plan.features) ? plan.features.filter((f: unknown) => typeof f === 'string' && f.trim()) : [],
    flags: { ...planFeatureValues(plan), customTemplate: planFeatureValue(plan, 'customTemplate') && plan.allowCustomTemplate !== undefined },
  }
}

/** Turning a feature on or off also adds or removes its line in the plan's list. */
export function setPlanFeature(form: PlanForm, id: string, on: boolean): PlanForm {
  const flags = { ...form.flags, [id]: on }
  const title = getOwnerFeature(id)?.labelAr
  if (!title) return { ...form, flags }
  const rest = form.features.filter((f) => f.trim() !== title)
  return { ...form, flags, features: on ? (rest.length === form.features.length ? [...rest, title] : form.features) : rest }
}

export function planFormToDoc(form: PlanForm): Doc {
  const monthly = Number(form.monthly) || 0
  return {
    name: form.name.trim(),
    subtitle: form.subtitle.trim(),
    logoUrl: form.logoUrl.trim(),
    icon: form.icon || 'crown',
    color: form.color || '#087CF4',
    price: monthly,
    priceMonthly: monthly,
    price6Months: Number(form.sixMonths) || autoSixMonths(monthly),
    priceYearly: Number(form.yearly) || autoYearly(monthly),
    originalPrice: Number(form.originalPrice) || 0,
    discountBadge: form.discountBadge.trim(),
    category: 'monthly',
    period: 'شهري',
    aiResponsesLimit: Number(form.aiLimit) || 100,
    maxBranches: Math.max(1, Number(form.maxBranches) || 1),
    badge: form.badge.trim(),
    isPopular: form.popular,
    isRecommended: form.popular,
    ...planFieldsFor(form.flags),
    features: form.features.map((f) => f.trim()).filter(Boolean),
  }
}
