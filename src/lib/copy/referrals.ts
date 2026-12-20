/**
 * All UI text for the referral program ("دعوات الزمالة"), the subscription
 * bar, the onboarding tours and contextual help lives in this one file.
 * Arabic is simple, respectful Egyptian Arabic; English mirrors it.
 * Edit wording here, not in the components.
 */
import type { ReferralSettings } from '@/lib/referrals/settings'

type Lang = 'ar' | 'en'

const AR = {
  subscriptionBar: {
    region: 'حالة الاشتراك',
    trial: 'تجربة مجانية',
    defaultPackage: 'الباقة الأساسية',
    openEnded: 'اشتراك مفتوح',
    endsOn: (date: string) => `ينتهي ${date}`,
    daysLeft: (n: number) => (n === 1 ? 'باقي يوم واحد' : n === 2 ? 'باقي يومين' : n <= 10 ? `باقي ${n} أيام` : `باقي ${n} يوم`),
    endsToday: 'بينتهي النهارده',
    expired: 'الاشتراك خلص',
    suspended: 'الحساب موقوف',
    renew: 'جدد الآن',
    collapse: 'تصغير شريط الاشتراك',
    expand: 'إظهار تفاصيل الاشتراك',
    paidPart: (n: number) => `${n} يوم مدفوعة`,
    bonusBadge: (n: number) => `مكافأة +${n} يوم`,
    bonusTitle: 'أيام المكافأة',
    bonusItem: (days: number, label: string) => `${days} يوم: ${label}`,
    vipBadge: 'VIP مكافأة',
    vipBack: (date: string, pkg: string) => `بترجع لـ${pkg} يوم ${date}`,
    renewMessage: (clinic: string) => `أهلًا، عايز أجدد اشتراك يالا كلينك لعيادة ${clinic}.`,
  },
  ownerSettings: {
    title: 'دعوات الزمالة',
    intro: 'كل أرقام برنامج دعوات الزمالة وشريط الاشتراك بتتظبط من هنا، والتغيير بيطبق على كل العيادات.',
    enabled: 'تفعيل دعوات الزمالة',
    enabledHint: 'لو اتقفلت، تبويب الدعوات وصفحة الدعوة مش هيظهروا للدكاترة.',
    groups: {
      invites: 'الدعوات',
      confirm: 'تأكيد الدعوة',
      ladder: 'سلّم المكافآت',
      bar: 'شريط الاشتراك',
    },
    fields: {
      enabled: 'مفعّل',
      inviteeTrialDays: 'أيام التجربة للمدعو',
      slotsPerCycle: 'عدد خانات الدعوة في الدورة',
      staleDays: 'أيام قبل ما الدعوة تبقى "غير متفاعل"',
      maxReplacementsPerSlot: 'أقصى عدد استبدالات للخانة',
      nudgeIntervalDays: 'أقل مدة بين تذكيرين "فكّره" (أيام)',
      maxInvitesPerDay: 'أقصى دعوات للعيادة في اليوم',
      minRealPatients: 'أقل عدد مرضى حقيقيين للتأكيد',
      refundWindowDays: 'مدة الاسترداد اللي بتلغي التأكيد (أيام)',
      sameDeviceWindowDays: 'مراجعة التسجيل من نفس الجهاز خلال (أيام)',
      tier1Confirmed: 'المستوى الأول: عدد الدعوات المؤكدة',
      tier1Days: 'المستوى الأول: أيام مجانية',
      tier2Confirmed: 'المستوى التاني: عدد الدعوات المؤكدة',
      tier2Days: 'المستوى التاني: أيام على باقته الحالية',
      tier3Confirmed: 'المستوى التالت: عدد الدعوات المؤكدة',
      tier3VipDays: 'المستوى التالت: أيام VIP',
      vipPackageId: 'باقة الـVIP',
      renewWarningDays: 'التحذير البرتقالي قبل الانتهاء بـ(أيام)',
      renewDangerDays: 'التحذير الأحمر في آخر (أيام)',
    } as Record<keyof ReferralSettings, string>,
    vipNone: 'لسه ما اتحددتش',
    realPatientHint: 'المريض الحقيقي هو اللي ليه زيارة واحدة على الأقل حضرها فعلًا.',
    ladderHint: 'المستوى التالت بيدّي كمان دورة دعوات جديدة بنفس عدد الخانات.',
    trialHint: 'مدة التجربة العادية بتتظبط من إعدادات الموقع الرئيسي.',
    save: 'حفظ الإعدادات',
    saved: 'الإعدادات اتحفظت',
    reset: 'رجّع القيم الافتراضية',
    loadError: 'مش قادرين نحمّل إعدادات الدعوات دلوقتي.',
    errors: {
      invalid: 'فيه قيمة مش صحيحة',
      range: 'فيه قيمة برّه الحدود المسموحة',
      ladder: 'لازم المستويات تكون بالترتيب (الأول أقل من التاني أقل من التالت)، والتالت ما يزيدش عن عدد الخانات.',
      renew: 'لازم أيام التحذير الأحمر تكون أقل من أيام التحذير البرتقالي.',
    },
  },
}

const EN: typeof AR = {
  subscriptionBar: {
    region: 'Subscription status',
    trial: 'Free trial',
    defaultPackage: 'Basic plan',
    openEnded: 'Open-ended subscription',
    endsOn: (date) => `Ends ${date}`,
    daysLeft: (n) => (n === 1 ? '1 day left' : `${n} days left`),
    endsToday: 'Ends today',
    expired: 'Subscription expired',
    suspended: 'Account suspended',
    renew: 'Renew now',
    collapse: 'Collapse subscription bar',
    expand: 'Show subscription details',
    paidPart: (n) => `${n} paid days`,
    bonusBadge: (n) => `Bonus +${n} days`,
    bonusTitle: 'Bonus days',
    bonusItem: (days, label) => `${days} days: ${label}`,
    vipBadge: 'Bonus VIP',
    vipBack: (date, pkg) => `Back to ${pkg} on ${date}`,
    renewMessage: (clinic) => `Hello, I'd like to renew the Yalla Clinic subscription for ${clinic}.`,
  },
  ownerSettings: {
    title: 'Doctor referrals',
    intro: 'All referral program and subscription bar numbers are set here and apply to every clinic.',
    enabled: 'Enable doctor referrals',
    enabledHint: 'When off, doctors do not see the referrals tab or invite page.',
    groups: {
      invites: 'Invites',
      confirm: 'Confirming an invite',
      ladder: 'Reward ladder',
      bar: 'Subscription bar',
    },
    fields: {
      enabled: 'Enabled',
      inviteeTrialDays: 'Invitee trial days',
      slotsPerCycle: 'Invite slots per cycle',
      staleDays: 'Days before an invite is "inactive"',
      maxReplacementsPerSlot: 'Max replacements per slot',
      nudgeIntervalDays: 'Min days between reminders',
      maxInvitesPerDay: 'Max invites per clinic per day',
      minRealPatients: 'Min real patients to confirm',
      refundWindowDays: 'Refund window that un-confirms (days)',
      sameDeviceWindowDays: 'Review same-device signups within (days)',
      tier1Confirmed: 'Level 1: confirmed invites',
      tier1Days: 'Level 1: free days',
      tier2Confirmed: 'Level 2: confirmed invites',
      tier2Days: 'Level 2: days on current plan',
      tier3Confirmed: 'Level 3: confirmed invites',
      tier3VipDays: 'Level 3: VIP days',
      vipPackageId: 'VIP package',
      renewWarningDays: 'Orange warning before expiry (days)',
      renewDangerDays: 'Red warning in the last (days)',
    } as Record<keyof ReferralSettings, string>,
    vipNone: 'Not chosen yet',
    realPatientHint: 'A real patient has at least one visit they actually attended.',
    ladderHint: 'Level 3 also grants a new cycle with the same number of slots.',
    trialHint: 'The normal trial length is set in the public website settings.',
    save: 'Save settings',
    saved: 'Settings saved',
    reset: 'Restore defaults',
    loadError: 'Could not load referral settings right now.',
    errors: {
      invalid: 'A value is not valid',
      range: 'A value is outside the allowed range',
      ladder: 'Levels must be in order (1 < 2 < 3) and level 3 cannot exceed the slot count.',
      renew: 'Red warning days must be fewer than orange warning days.',
    },
  },
}

export const REFERRAL_COPY: Record<Lang, typeof AR> = { ar: AR, en: EN }

export function referralCopy(lang: string | null | undefined) {
  return REFERRAL_COPY[lang === 'en' ? 'en' : 'ar']
}
