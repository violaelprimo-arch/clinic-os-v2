import {
  OWNER_FEATURES, clinicFeaturePatch, isSettingsSection, planFeatureValue, planFeatureValues, planFieldsFor,
} from './feature-registry'
import { isClinicFeatureEnabled } from './feature-flags'

type Doc = Record<string, any>

/** Closed in the basic plan; the professional plan opens them. */
const PROFESSIONAL = [
  'tvScreen', 'customTemplate', 'branding', 'branches', 'whatsapp', 'patientAlerts', 'analytics', 'inventory', 'purchases',
  'onlinePayment', 'patientPrivacyControls', 'settings.payment', 'settings.branding', 'settings.booking_design', 'settings.tv',
  'settings.patient_privacy',
]
/** Only in the complete plan. */
const COMPLETE = ['lab', 'labBooking', 'dualTvScreen', 'ai', 'settings.ai']

interface PlanRelease { monthly: number; closed: string[]; doc: Doc }

const plan = (monthly: number, before: number, sixMonths: number, yearly: number, maxBranches: number, closed: string[], extra: Doc): PlanRelease => {
  const values = Object.fromEntries(Object.keys(planFeatureValues(null)).map((id) => [id, !closed.includes(id)]))
  return {
    monthly,
    closed,
    doc: {
      price: monthly, priceMonthly: monthly, price6Months: sixMonths, priceYearly: yearly, originalPrice: before,
      discountBadge: 'لفترة محدودة', category: 'monthly', period: 'شهري', maxBranches, ...planFieldsFor(values), ...extra,
    },
  }
}

/** The three plans the owner approved on 24 December 2026, found by their monthly price. */
export const DECEMBER_PLANS: PlanRelease[] = [
  plan(600, 800, 3300, 6000, 1, [...PROFESSIONAL, ...COMPLETE], {
    aiResponsesLimit: 100,
    features: [
      'فرع واحد',
      'صفحة للعيادة وحجز أونلاين',
      'متابعة الدور من موبايل المريض',
      'بوابة المريض بكود خاص',
      'ملفات المرضى والروشتة',
      'دليل الأدوية بالأسعار والبدائل',
      'الحسابات والمصروفات والتقارير المالية',
      'تسجيل الدفع كاش',
    ],
  }),
  plan(800, 1000, 4400, 8000, 3, COMPLETE, {
    aiResponsesLimit: 100,
    features: [
      'كل مميزات الباقة الأساسية',
      'حتى 3 فروع لفترة محدودة',
      'تصميم روشتة مخصص',
      'هوية خاصة بالعيادة',
      'رسائل واتساب تلقائية للمرضى',
      'شاشة انتظار ونداء للمرضى',
      'تحليلات وإحصائيات ومخزون',
      'الدفع بإنستاباي والمحافظ الإلكترونية',
      'دعم فني 24/7',
    ],
  }),
  plan(1200, 1500, 6600, 12000, 5, [], {
    aiResponsesLimit: 500,
    features: [
      'كل مميزات الباقة الاحترافية',
      'حتى 5 فروع',
      'نظام معمل داخلي كامل',
      'الأشعة والمعامل الخارجية',
      'حجز المعمل أونلاين',
      'شاشة نداء مشتركة للعيادة والمعمل',
      'مساعد ذكي يرد على المرضى (500 رد شهرياً)',
    ],
  }),
]

/**
 * Keeps a clinic exactly as it is when its plan changes: whatever the new plan
 * would turn on or off is written as the clinic's own choice. The owner moves
 * the clinic to the new plan when they decide to.
 */
export function freezeClinic(clinic: Doc, before: Doc, after: Doc): Doc | null {
  const own: Record<string, boolean> = {}
  const enabled = (id: string) => isClinicFeatureEnabled(clinic, id, before) &&
    !(id === 'whatsapp' && clinic.whatsappPolicy?.sectionVisible === false)
  for (const { id, parent, notInPlan } of OWNER_FEATURES) {
    // Settings sections are read from the clinic itself, never from the plan.
    // Parts of a closed feature stay as they are, so opening it later opens them.
    if (notInPlan || isSettingsSection(id) || (parent && !enabled(parent))) continue
    if (enabled(id) !== planFeatureValue(after, id)) own[id] = enabled(id)
  }
  if (!Object.keys(own).length) return null
  const patch = clinicFeaturePatch(clinic, own)
  // Keeping several branches open must not raise the clinic's own limit.
  if (patch.maxBranches !== undefined) {
    const { maxBranches: _raised, ...rest } = patch
    return { ...rest, packagePermissions: { ...patch.packagePermissions, maxBranches: Number(clinic.maxBranches) || 1 } }
  }
  return patch
}
