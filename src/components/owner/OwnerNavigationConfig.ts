import type { LucideIcon } from 'lucide-react'
import {
  LayoutDashboard,
  Building,
  Inbox,
  Wallet,
  Package,
  Globe,
  MessageSquare,
  Settings,
  Megaphone,
  Gift,
  ToggleRight,
} from 'lucide-react'
import type { OwnerTab } from './OwnerNavigationContext'

/**
 * Owner (platform super-admin) navigation. One list drives the desktop
 * sidebar, the icon rail, the mobile drawer and the page title in the top bar.
 *
 * The clinic editor ('add') is not a menu item: it opens from
 * "Clinics > Add clinic" or a clinic row's "Edit", and its title comes from
 * OWNER_EDITOR_PAGE below. The JSON backup lives in Platform settings.
 */
export interface OwnerNavItemConfig {
  id: OwnerTab
  labelAr: string
  labelEn: string
  /** One line under the page title in the top bar. */
  hintAr: string
  hintEn: string
  icon: LucideIcon
  showBadge?: boolean
}

export interface OwnerNavSectionConfig {
  id: string
  titleAr: string
  titleEn: string
  items: OwnerNavItemConfig[]
}

export const OWNER_NAVIGATION_SECTIONS: OwnerNavSectionConfig[] = [
  {
    id: 'overview',
    titleAr: 'نظرة عامة',
    titleEn: 'Overview',
    items: [
      {
        id: 'home',
        labelAr: 'الرئيسية',
        labelEn: 'Home',
        hintAr: 'ملخص المنصة وما يحتاج انتباهك اليوم',
        hintEn: 'Platform summary and what needs your attention today',
        icon: LayoutDashboard,
      },
    ],
  },
  {
    id: 'platform',
    titleAr: 'العيادات والاشتراكات',
    titleEn: 'Clinics & subscriptions',
    items: [
      {
        id: 'clinics',
        labelAr: 'العيادات',
        labelEn: 'Clinics',
        hintAr: 'كل العيادات المسجلة: إضافة، تعديل، إيقاف وروابط سريعة',
        hintEn: 'Every registered clinic: add, edit, pause and quick links',
        icon: Building,
      },
      {
        id: 'clinic-requests',
        labelAr: 'طلبات الانضمام',
        labelEn: 'Join requests',
        hintAr: 'طلبات التجربة المجانية من الأطباء وتحويلها لعيادات',
        hintEn: 'Free-trial requests from doctors, turned into clinics',
        icon: Inbox,
        showBadge: true,
      },
      {
        id: 'doctors',
        labelAr: 'الاشتراكات والتحصيل',
        labelEn: 'Subscriptions & billing',
        hintAr: 'المستحق والمحصل، تسجيل السداد والاشتراكات اللي قربت تخلص',
        hintEn: 'Due and collected amounts, payments and expiring subscriptions',
        icon: Wallet,
      },
      {
        id: 'packages',
        labelAr: 'الباقات',
        labelEn: 'Plans',
        hintAr: 'باقات الاشتراك وأسعارها والمميزات المتاحة في كل باقة',
        hintEn: 'Subscription plans, prices and the features in each plan',
        icon: Package,
      },
      {
        id: 'features',
        labelAr: 'المميزات',
        labelEn: 'Features',
        hintAr: 'إظهار أو إخفاء أي ميزة لكل العيادات أو لعيادة واحدة',
        hintEn: 'Show or hide any feature for every clinic or for one clinic',
        icon: ToggleRight,
      },
    ],
  },
  {
    id: 'marketing',
    titleAr: 'التسويق والتواصل',
    titleEn: 'Marketing & communication',
    items: [
      {
        id: 'landing',
        labelAr: 'الموقع الرئيسي',
        labelEn: 'Public website',
        hintAr: 'محتوى الصفحة الرئيسية، التقييمات والاستفسارات',
        hintEn: 'Landing page content, reviews and inquiries',
        icon: Globe,
      },
      {
        id: 'whatsapp',
        labelAr: 'واتساب العيادات',
        labelEn: 'Clinic WhatsApp',
        hintAr: 'ربط أرقام واتساب العيادات وسياسات الإرسال والسجل',
        hintEn: 'Clinic WhatsApp numbers, sending policy and logs',
        icon: MessageSquare,
      },
      {
        id: 'campaigns',
        labelAr: 'حملات واتساب للأطباء',
        labelEn: 'Doctor campaigns',
        hintAr: 'رسائل تسويقية للأطباء عبر واتساب: المستلمين، الرسالة والإرسال',
        hintEn: 'WhatsApp marketing messages to doctors: recipients, message and sending',
        icon: Megaphone,
      },
      {
        id: 'referrals',
        labelAr: 'دعوات الزمالة',
        labelEn: 'Doctor referrals',
        hintAr: 'الدعوات والمراجعة والتقرير وإعدادات سلّم المكافآت وشريط الاشتراك',
        hintEn: 'Invites, reviews, report, reward ladder and subscription bar settings',
        icon: Gift,
      },
    ],
  },
  {
    id: 'settings',
    titleAr: 'الإعدادات',
    titleEn: 'Settings',
    items: [
      {
        id: 'settings',
        labelAr: 'إعدادات المنصة',
        labelEn: 'Platform settings',
        hintAr: 'مفاتيح الخدمات، أرقام الدعم، تنبيهات الطلبات، الأدوية والنسخ الاحتياطي',
        hintEn: 'Service keys, support numbers, request alerts, medicines and backup',
        icon: Settings,
      },
    ],
  },
]

export const ALL_OWNER_NAV_ITEMS: OwnerNavItemConfig[] = OWNER_NAVIGATION_SECTIONS.flatMap(
  (section) => section.items
)

/** Title of the clinic editor, which is reached from the Clinics page. */
export const OWNER_EDITOR_PAGE = {
  parent: 'clinics' as OwnerTab,
  labelAr: 'محرر العيادة',
  labelEn: 'Clinic editor',
  hintAr: 'كل إعدادات العيادة في أربع خطوات',
  hintEn: 'Every clinic setting in four steps',
}

const LEGACY_TAB_ALIASES: Record<string, OwnerTab> = {
  requests: 'clinic-requests',
  subscriptions: 'doctors',
  billing: 'doctors',
}

/**
 * Reads ?tab= from a URL; unknown values fall back to the home page.
 * On a fresh page load the editor's unsaved form is gone, so `firstLoad`
 * opens the clinics list instead of an empty editor.
 */
export function parseOwnerTab(value: string | null | undefined, firstLoad = false): OwnerTab {
  const v = String(value || '').trim()
  if (!v) return 'home'
  if (v === 'add' || v === 'editor') return firstLoad ? 'clinics' : 'add'
  const alias = LEGACY_TAB_ALIASES[v]
  if (alias) return alias
  return ALL_OWNER_NAV_ITEMS.some((i) => i.id === v) ? (v as OwnerTab) : 'home'
}
