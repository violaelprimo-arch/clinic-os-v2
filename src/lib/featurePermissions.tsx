'use client'

import React from 'react'
import {
  Lock,
  Receipt,
  Pill,
  FileText,
  Sparkles,
  Palette,
  Bell,
  Bot,
  Building2,
  Calendar,
  ShieldAlert,
  ArrowRight,
  MessageSquare,
  Crown,
  Tv,
  BarChart3,
  Package,
  FlaskConical,
  Wallet,
  EyeOff,
  Hash
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/context/LanguageContext'
import { type CoreFeatureKey, type FeatureKey, isClinicFeatureEnabled } from '@/lib/feature-flags'
import { clinicOverride, featureChain, getOwnerFeature, isHiddenOnPlatform } from '@/lib/feature-registry'
export type { FeatureKey }
export { isClinicFeatureEnabled }

export interface FeatureMetadata {
  key: FeatureKey
  label: string
  shortLabel: string
  description: string
  labelEn?: string
  shortLabelEn?: string
  descriptionEn?: string
  category: 'clinical' | 'management' | 'marketing'
  icon: any
}

export const SYSTEM_FEATURES: Record<CoreFeatureKey, FeatureMetadata> = {
  finance: {
    key: 'finance',
    label: 'الحسابات والتقارير المالية والأرباح',
    shortLabel: 'الحسابات والمالية',
    description: 'تسجيل وحساب الإيرادات والمصروفات اليومية والشهرية، تقارير الأرباح، وتصدير إكسيل المالي.',
    labelEn: 'Accounts, Financial Reports & Profits',
    shortLabelEn: 'Accounts & Finance',
    descriptionEn: 'Record daily and monthly revenue and expenses, profit reports and Excel financial export.',
    category: 'management',
    icon: Receipt
  },
  expenses: {
    key: 'expenses',
    label: 'نظام تسجيل وإدارة المصروفات',
    shortLabel: 'المصروفات',
    description: 'تسجيل المصروفات التشغيلية للعيادة والمعمل وربطها بالتقارير المالية وصافي التدفق النقدي.',
    labelEn: 'Expense Recording & Management',
    shortLabelEn: 'Expenses',
    descriptionEn: 'Record clinic and lab operating expenses and link them to financial reports and net cash flow.',
    category: 'management',
    icon: Wallet
  },
  inventory: {
    key: 'inventory',
    label: 'نظام مخزون العيادة والمستلزمات',
    shortLabel: 'المخزون',
    description: 'متابعة أرصدة المستلزمات الطبية، التنبيهات، الصلاحية، والاستهلاك المعملي.',
    labelEn: 'Clinic Inventory & Supplies',
    shortLabelEn: 'Inventory',
    descriptionEn: 'Track medical supply balances, alerts, expiry dates and lab consumption.',
    category: 'management',
    icon: Package
  },
  purchases: {
    key: 'purchases',
    label: 'نظام المشتريات والموردين',
    shortLabel: 'المشتريات',
    description: 'تسجيل فواتير الشراء مع الإكمال التلقائي الذكي وربطها بالمخزون والمصروفات.',
    labelEn: 'Purchasing & Suppliers',
    shortLabelEn: 'Purchasing',
    descriptionEn: 'Record purchase invoices with smart autocomplete, linked to inventory and expenses.',
    category: 'management',
    icon: Package
  },
  lab: {
    key: 'lab',
    label: 'نظام المعمل الطبي والتحاليل',
    shortLabel: 'المعمل الطبي',
    description: 'إدارة التحاليل، الطلبات، العينات، النتائج، والتقارير المعملية والربط بالروشتة.',
    labelEn: 'Medical Lab & Tests',
    shortLabelEn: 'Medical Lab',
    descriptionEn: 'Manage tests, orders, samples, results and lab reports, linked to prescriptions.',
    category: 'clinical',
    icon: FlaskConical
  },
  labBooking: {
    key: 'labBooking',
    label: 'تفعيل حجز المعمل للمريض أونلاين',
    shortLabel: 'حجز المعمل',
    description: 'إتاحة اختيار حجز تحليل معمل للمريض مع طابور مستقل عن طابور الكشف.',
    labelEn: 'Online Lab Booking for Patients',
    shortLabelEn: 'Lab Booking',
    descriptionEn: 'Let patients book a lab test with a queue separate from the consultation queue.',
    category: 'marketing',
    icon: FlaskConical
  },
  dualTvScreen: {
    key: 'dualTvScreen',
    label: 'شاشة النداء المزدوجة (العيادة + المعمل)',
    shortLabel: 'شاشة نداء مزدوجة',
    description: 'عرض شاشة انتظار مزدوجة بتصميم أزرق للعيادة وأخضر للمعمل مع نداء صوتي متسلسل.',
    labelEn: 'Dual Calling Screen (Clinic + Lab)',
    shortLabelEn: 'Dual Calling Screen',
    descriptionEn: 'Show a dual waiting screen, blue for the clinic and green for the lab, with sequential voice calls.',
    category: 'management',
    icon: Tv
  },
  patientPrivacyControls: {
    key: 'patientPrivacyControls',
    label: 'صلاحيات إخفاء بيانات المرضى للمساعدين',
    shortLabel: 'خصوصية المرضى',
    description: 'التحكم في إخفاء الاسم والهاتف والسجل الطبي عن المساعدين وحصره على المصرح لهم.',
    labelEn: 'Hide Patient Data from Assistants',
    shortLabelEn: 'Patient Privacy',
    descriptionEn: 'Control hiding of patient name, phone and medical record from assistants, limited to authorized staff.',
    category: 'management',
    icon: EyeOff
  },
  showPatientCodeInBooking: {
    key: 'showPatientCodeInBooking',
    label: 'إظهار كود المريض الدائم في تأكيد الحجز',
    shortLabel: 'كود المريض',
    description: 'عرض الكود الرقمي الدائم للمريض بجانب رقم الدور عند إتمام الحجز.',
    labelEn: 'Show Permanent Patient Code in Booking Confirmation',
    shortLabelEn: 'Patient Code',
    descriptionEn: 'Show the patient\'s permanent numeric code next to the queue number when booking is completed.',
    category: 'marketing',
    icon: Hash
  },
  drugs: {
    key: 'drugs',
    label: 'دليل وأسعار الأدوية والبدائل',
    shortLabel: 'دليل الأدوية',
    description: 'قاعدة بيانات الأدوية المصرية والأسعار المحدثة دورياً مع البحث التلقائي والبدائل الطبية.',
    labelEn: 'Drug Directory, Prices & Alternatives',
    shortLabelEn: 'Drug Directory',
    descriptionEn: 'Egyptian drug database with regularly updated prices, instant search and medical alternatives.',
    category: 'clinical',
    icon: Pill
  },
  prescriptions: {
    key: 'prescriptions',
    label: 'الروشتات الطبية الذكية وإرسالها',
    shortLabel: 'الروشتات الطبية',
    description: 'تحرير وطباعة الروشتات الإلكترونية وتصديرها PDF ومشاركتها مع المريض مباشرة.',
    labelEn: 'Smart Medical Prescriptions & Sharing',
    shortLabelEn: 'Prescriptions',
    descriptionEn: 'Write and print e-prescriptions, export them as PDF and share them directly with the patient.',
    category: 'clinical',
    icon: FileText
  },
  customTemplate: {
    key: 'customTemplate',
    label: 'قالب وتصميم روشتة مخصص (Custom A4)',
    shortLabel: 'تصميم روشتة مخصص',
    description: 'رفع واستخدام تصميم روشتة مخصص خاص بالعيادة للطباعة فوقه بدلاً من القالب الافتراضي.',
    labelEn: 'Custom Prescription Design (Custom A4)',
    shortLabelEn: 'Custom Prescription Design',
    descriptionEn: 'Upload and use a clinic-specific prescription design to print on instead of the default template.',
    category: 'clinical',
    icon: Sparkles
  },
  branding: {
    key: 'branding',
    label: 'سماح الطبيب بتعديل هوية العيادة والشعار',
    shortLabel: 'تعديل هوية العيادة',
    description: 'تمكين الطبيب من تعديل شعار العيادة والألوان الأساسية والثانوية والمطبوعات بنفسه.',
    labelEn: 'Allow Doctor to Edit Clinic Branding & Logo',
    shortLabelEn: 'Edit Clinic Branding',
    descriptionEn: 'Let the doctor edit the clinic logo, primary and secondary colors, and printouts.',
    category: 'management',
    icon: Palette
  },
  patientAlerts: {
    key: 'patientAlerts',
    label: 'تنبيهات المرضى التلقائية ورسائل واتساب',
    shortLabel: 'تنبيهات المرضى',
    description: 'إرسال إشعارات وتنبيهات مواعيد الكشف وتتبع الدور تلقائياً للمرضى على هواتفهم.',
    labelEn: 'Automatic Patient Alerts & WhatsApp Messages',
    shortLabelEn: 'Patient Alerts',
    descriptionEn: 'Automatically send appointment notifications and queue tracking alerts to patients\' phones.',
    category: 'marketing',
    icon: Bell
  },
  ai: {
    key: 'ai',
    label: 'المساعد الذكي للعيادة (AI Chatbot)',
    shortLabel: 'الذكاء الاصطناعي',
    description: 'تفعيل الشات بوت الذكي وتدريبه للرد على أسئلة المرضى ومساعدتهم في الحجز التلقائي.',
    labelEn: 'Clinic AI Assistant (AI Chatbot)',
    shortLabelEn: 'Artificial Intelligence',
    descriptionEn: 'Enable and train the smart chatbot to answer patient questions and help them book automatically.',
    category: 'marketing',
    icon: Bot
  },
  branches: {
    key: 'branches',
    label: 'نظام إدارة الفروع والمراكز المتعددة',
    shortLabel: 'الفروع المتعددة',
    description: 'إمكانية إضافة أكثر من فرع طبي لنفس العيادة وتوزيع الحجوزات والسكرتارية عليها.',
    labelEn: 'Multi-Branch & Center Management',
    shortLabelEn: 'Multiple Branches',
    descriptionEn: 'Add more than one branch to the same clinic and distribute bookings and reception staff across them.',
    category: 'management',
    icon: Building2
  },
  onlineBooking: {
    key: 'onlineBooking',
    label: 'بوابة الحجز الذاتي للمرضى وتتبع الدور',
    shortLabel: 'الحجز وتتبع الدور',
    description: 'صفحة خاصة للمرضى لحجز المواعيد إلكترونياً ومتابعة رقم الدور بدقة دون انتظار.',
    labelEn: 'Patient Self-Booking Portal & Queue Tracking',
    shortLabelEn: 'Booking & Queue Tracking',
    descriptionEn: 'A dedicated page for patients to book online and follow their queue number accurately without waiting.',
    category: 'marketing',
    icon: Calendar
  },
  tvScreen: {
    key: 'tvScreen',
    label: 'شاشة التلفزيون الذكية والنداء الصوتي (Smart TV)',
    shortLabel: 'شاشة التلفزيون والنداء',
    description: 'تشغيل شاشة العيادة الذكية للانتظار مع النداء الصوتي للمرضى والشريط الإخباري المتحرك.',
    labelEn: 'Smart TV Screen & Voice Calling',
    shortLabelEn: 'TV Screen & Calling',
    descriptionEn: 'Run the clinic\'s smart waiting screen with patient voice calls and a scrolling news ticker.',
    category: 'management',
    icon: Tv
  },
  analytics: {
    key: 'analytics',
    label: 'التحليلات والإحصائيات وتوزيع المرضى الجغرافي',
    shortLabel: 'التحليلات والإحصائيات',
    description: 'مؤشرات الأداء، الرسوم البيانية، توزيع المرضى الجغرافي، وإحصائيات الزيارات.',
    labelEn: 'Analytics, Statistics & Patient Geography',
    shortLabelEn: 'Analytics & Statistics',
    descriptionEn: 'KPIs, charts, geographic patient distribution and visit statistics.',
    category: 'management',
    icon: BarChart3
  }
}

function registryMetadata(id: string): Partial<FeatureMetadata> {
  const x = getOwnerFeature(id)
  return x
    ? { label: x.labelAr, labelEn: x.labelEn, description: x.hintAr, descriptionEn: x.hintEn, icon: Lock }
    : { icon: Lock }
}

/**
 * Locked feature screen presented whenever doctor visits a disabled section directly.
 */
export function LockedFeatureScreen({
  featureKey,
  clinic,
  onRequestUpgrade
}: {
  featureKey: FeatureKey
  clinic: any
  onRequestUpgrade?: () => void
}) {
  const { isRtl, dir, tDynamic } = useLanguage()
  const meta: Partial<FeatureMetadata> = (SYSTEM_FEATURES as Record<string, FeatureMetadata>)[featureKey] || registryMetadata(featureKey)
  const feat = {
    label: (isRtl ? meta.label : meta.labelEn || meta.label) || (isRtl ? 'هذه الميزة' : 'This feature'),
    description: (isRtl ? meta.description : meta.descriptionEn || meta.description) || (isRtl ? 'تم تقييد الوصول لهذه الميزة من قبل إدارة المنصة.' : 'Access to this feature has been restricted by the platform administration.'),
    icon: meta.icon,
  }

  // Hidden by the platform owner: say so plainly, with no upgrade offer.
  const hiddenByOwner = isHiddenOnPlatform(clinic, featureKey) ||
    featureChain(featureKey).some((id) => clinicOverride(clinic, id) === false)
  if (hiddenByOwner) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center p-4" dir={dir}>
        <div className="w-full max-w-md space-y-3 rounded-3xl border border-border bg-card p-8 text-center shadow-sm">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-muted text-muted-foreground"><EyeOff className="size-6" /></span>
          <h2 className="text-lg font-black text-foreground">{isRtl ? 'الصفحة دي مش متاحة' : 'This page is not available'}</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {isRtl ? `«${feat.label}» مقفولة من إدارة المنصة. بياناتك محفوظة وترجع زي ما هي لو اتفتحت.` : `“${feat.label}” is turned off by the platform. Your data is kept and comes back if it is turned on again.`}
          </p>
        </div>
      </div>
    )
  }

  const Icon = feat.icon || Lock
  const packageName = clinic?.packageName ? tDynamic(clinic.packageName) : (isRtl ? 'الباقة الحالية' : 'Current plan')

  return (
    <div className="min-h-[70vh] flex items-center justify-center p-4 sm:p-6" dir={dir}>
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-3xl p-6 sm:p-9 text-center shadow-lg relative overflow-hidden space-y-6">
        {/* Decorative Top Accent */}
        <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-amber-500 via-rose-500 to-amber-500"></div>

        {/* Locked Icon Badge */}
        <div className="w-20 h-20 rounded-3xl bg-amber-50 border-2 border-amber-200 flex items-center justify-center mx-auto text-amber-600 shadow-md relative">
          <Icon className="w-10 h-10" />
          <div className="absolute -bottom-1 -right-1 w-7 h-7 bg-rose-500 rounded-full flex items-center justify-center text-white border-2 border-white shadow-xs">
            <Lock className="w-3.5 h-3.5" />
          </div>
        </div>

        {/* Main Content */}
        <div className="space-y-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-rose-50 text-rose-700 border border-rose-200">
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>{isRtl ? 'ميزة مقفولة ومقيدة في باقتك' : 'This feature is locked in your plan'}</span>
          </span>

          <h2 className="text-xl sm:text-2xl font-black text-[#182230]">
            {isRtl ? `قسم ${feat.label} غير متاح حالياً` : `${feat.label} is currently unavailable`}
          </h2>

          <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
            {isRtl ? 'هذه الميزة غير مفعلة في خطة اشتراك عيادتك الحالية' : "This feature is not included in your clinic's current plan"}{' '}
            <strong className="text-slate-800 font-black">({packageName})</strong>. {isRtl ? 'تم إغلاق هذا القسم بواسطة إدارة المنصة.' : 'This section was closed by the platform administration.'}
          </p>
        </div>

        {/* Feature Value Box */}
        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-start space-y-2">
          <span className="text-xs font-black text-slate-700 block">{isRtl ? 'ماذا تقدم هذه الميزة للعيادة؟' : 'What does this feature offer the clinic?'}</span>
          <p className="text-xs text-slate-600 leading-relaxed font-medium">
            {feat.description}
          </p>
        </div>

        {/* Action Buttons */}
        <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
          {onRequestUpgrade && (
            <Button
              onClick={onRequestUpgrade}
              className="w-full sm:w-auto h-11 px-6 bg-[#15B8A6] hover:bg-[#0D9488] text-white text-xs font-black rounded-xl shadow-md flex items-center justify-center gap-2 cursor-pointer transition-all hover:scale-105"
            >
              <Crown className="w-4 h-4 text-amber-200" />
              <span>{isRtl ? 'ترقية الباقة وفتح الميزة فوراً' : 'Upgrade plan & unlock now'}</span>
            </Button>
          )}

          <a
            href={`/clinic/${clinic?.slug || 'demo'}/admin`}
            className="w-full sm:w-auto h-11 px-6 border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-bold rounded-xl flex items-center justify-center gap-2 transition-colors"
          >
            <ArrowRight className="w-4 h-4 ltr:rotate-180" />
            <span>{isRtl ? 'العودة إلى لوحة اليوم' : "Back to today's dashboard"}</span>
          </a>
        </div>

        {/* Footer Support Info */}
        <p className="text-[0.6875rem] text-slate-400">
          {isRtl ? 'هل تعتقد أن هذا خطأ؟ تواصل مع إدارة المنصة لتفعيل الميزة أو ضبط صلاحيات حسابك.' : 'Think this is a mistake? Contact the platform administration to enable the feature or adjust your account permissions.'}
        </p>
      </div>
    </div>
  )
}
