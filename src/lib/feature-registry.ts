/**
 * Every feature the platform owner can show or hide, in one list.
 *
 * It drives the owner's "Features" page, the clinic editor, the plan form, the
 * clinic sidebar and route guards, and the server checks, so a switch means
 * the same thing everywhere. Pure data and functions: no React, no Firestore.
 *
 * Where a clinic's choice is stored:
 * - `featureOverrides.{id}` on the clinic: the owner's choice for that clinic.
 * - `platformHiddenFeatures` on the clinic: ids hidden for every clinic. The
 *   master copy is `platformSettings/main.hiddenFeatures`; it is copied to the
 *   clinics so every existing read path sees it without another lookup.
 * - the older `allow*` / `*Enabled` / `hiddenTabs` fields are written along
 *   with the choice, because plans, rules and older code still read them.
 * - ids that start with `settings.` are parts of the doctor's settings page.
 *   A plan can close them; on the clinic they are kept in `hiddenSections`.
 */
export type FeatureGroupId = 'reception' | 'online' | 'clinical' | 'lab' | 'money' | 'messages' | 'admin' | 'settings'

export interface OwnerFeature {
  id: string
  group: FeatureGroupId
  labelAr: string
  labelEn: string
  hintAr: string
  hintEn: string
  /** Hidden together with this feature. */
  parent?: string
  /** Sidebar items that belong to the feature. */
  tabs?: string[]
  /** Path under /clinic/[slug]/admin that must not open while hidden. */
  adminPath?: string
  /** Older boolean fields on the clinic document. */
  clinicKeys?: string[]
  /** Older boolean field on a plan and on `packagePermissions`. */
  planKey?: string
  /** State when neither the clinic nor its plan says anything. */
  defaultOn: boolean
  /** Only the owner's own switch counts; an older hiddenTabs entry does not. */
  ownChoiceOnly?: boolean
  /** Not part of a subscription plan (a platform choice). */
  notInPlan?: boolean
}

export const FEATURE_GROUPS: { id: FeatureGroupId; labelAr: string; labelEn: string }[] = [
  { id: 'reception', labelAr: 'الاستقبال', labelEn: 'Reception' },
  { id: 'online', labelAr: 'صفحات المرضى', labelEn: 'Patient pages' },
  { id: 'clinical', labelAr: 'الكشف والروشتة', labelEn: 'Visits & prescriptions' },
  { id: 'lab', labelAr: 'المعمل', labelEn: 'Lab' },
  { id: 'money', labelAr: 'الحسابات والمخزون', labelEn: 'Accounts & inventory' },
  { id: 'messages', labelAr: 'الرسائل والذكاء الاصطناعي', labelEn: 'Messages & AI' },
  { id: 'admin', labelAr: 'إدارة العيادة', labelEn: 'Clinic management' },
  { id: 'settings', labelAr: 'أقسام صفحة إعدادات الدكتور', labelEn: "Sections of the doctor's settings page" },
]

const f = (
  group: FeatureGroupId,
  id: string,
  [labelAr, labelEn]: [string, string],
  [hintAr, hintEn]: [string, string],
  rest: Partial<OwnerFeature> = {},
): OwnerFeature => ({ id, group, labelAr, labelEn, hintAr, hintEn, defaultOn: true, ...rest })

const section = (id: string, ar: string, en: string, hintAr: string, hintEn: string): OwnerFeature => {
  const parts = id.split('.')
  return f('settings', id, [ar, en], [hintAr, hintEn], {
    parent: parts.length > 2 ? parts.slice(0, -1).join('.') : 'settings',
  })
}

export const OWNER_FEATURES: OwnerFeature[] = [
  // Reception
  f('reception', 'reception', ['لوحة الاستقبال', 'Reception board'], ['طابور اليوم وإدارة الأدوار', "Today's queue and turn management"], { tabs: ['appointments'] }),
  f('reception', 'inClinicBooking', ['الحجز من داخل العيادة', 'In-clinic booking'], ['زر «حجز جديد» للاستقبال والدكتور', 'The "New booking" button for reception and the doctor'], { tabs: ['in-clinic-booking'], adminPath: 'booking' }),
  f('reception', 'tvScreen', ['شاشة الانتظار والنداء', 'Waiting room screen'], ['شاشة التلفزيون والنداء الصوتي', 'TV screen with voice calling'], { tabs: ['waiting-tv'], clinicKeys: ['allowTvScreen'], planKey: 'allowTvScreen' }),

  // Patient pages
  f('online', 'onlineBooking', ['الحجز أونلاين', 'Online booking'], ['حجز المريض بنفسه من صفحة العيادة', "Patients book from the clinic's page"], { clinicKeys: ['allowOnlineBooking'], planKey: 'allowOnlineBooking' }),
  f('online', 'liveTracking', ['متابعة الدور', 'Live turn tracking'], ['المريض يتابع دوره من موبايله', 'Patients follow their turn on their phone']),
  f('online', 'patientPortal', ['بوابة المريض', 'Patient portal'], ['دخول المريض وملفه وروشتاته', "Patient sign-in, file and prescriptions"]),
  f('online', 'portalVisits', ['سجل الزيارات في البوابة', 'Visit history in the portal'], ['تبويب الزيارات السابقة', 'The past visits tab'], { parent: 'patientPortal' }),
  f('online', 'portalPrescriptions', ['الروشتات في البوابة', 'Prescriptions in the portal'], ['تبويب روشتات المريض', "The patient's prescriptions tab"], { parent: 'patientPortal' }),
  f('online', 'portalInvoices', ['الفواتير في البوابة', 'Invoices in the portal'], ['تبويب فواتير المريض', "The patient's invoices tab"], { parent: 'patientPortal' }),
  f('online', 'portalMedical', ['الملف الطبي في البوابة', 'Medical file in the portal'], ['تبويب بيانات المريض الطبية', "The patient's medical details tab"], { parent: 'patientPortal' }),
  f('online', 'portalMap', ['الخريطة والفروع في البوابة', 'Map & branches in the portal'], ['تبويب مكان العيادة', 'The clinic location tab'], { parent: 'patientPortal' }),
  f('online', 'showPatientCodeInBooking', ['كود المريض في تأكيد الحجز', 'Patient code after booking'], ['يظهر الكود الدائم بجانب رقم الدور', 'Shows the permanent code next to the queue number'], { clinicKeys: ['showPatientCodeInBooking'], planKey: 'showPatientCodeInBooking' }),

  // Visits and prescriptions
  f('clinical', 'doctorWorkspace', ['لوحة الدكتور', 'Doctor workspace'], ['شاشة الكشف الحالي', 'The current visit screen'], { tabs: ['doctor-workspace'], adminPath: 'doctor' }),
  f('clinical', 'patients', ['سجل المرضى', 'Patient records'], ['ملفات المرضى وتاريخ الزيارات', 'Patient files and visit history'], { tabs: ['patients'], adminPath: 'patients' }),
  f('clinical', 'prescriptions', ['الروشتات', 'Prescriptions'], ['كتابة وطباعة وإرسال الروشتة', 'Write, print and send prescriptions'], { tabs: ['prescriptions'], adminPath: 'prescriptions', clinicKeys: ['allowPrescriptions'], planKey: 'allowPrescriptions' }),
  f('clinical', 'customTemplate', ['ورقة روشتة خاصة بالعيادة', 'Custom prescription sheet'], ['الطباعة على تصميم العيادة', "Print on the clinic's own design"], { parent: 'prescriptions', clinicKeys: ['allowCustomTemplate'], planKey: 'allowCustomTemplate' }),
  f('clinical', 'drugs', ['دليل الأدوية والأسعار', 'Drug directory & prices'], ['البحث والأسعار والبدائل', 'Search, prices and alternatives'], { tabs: ['drugs'], adminPath: 'drugs', clinicKeys: ['allowDrugs'], planKey: 'allowDrugs' }),

  // Lab
  f('lab', 'lab', ['نظام المعمل', 'Lab system'], ['التحاليل والعينات والنتائج', 'Tests, samples and results'], { tabs: ['lab'], adminPath: 'lab', clinicKeys: ['labEnabled', 'allowLab'], planKey: 'allowLab', defaultOn: false }),
  f('lab', 'labOrders', ['طلبات التحاليل', 'Lab orders'], ['تبويب الطلبات في المعمل', 'The orders tab of the lab'], { parent: 'lab' }),
  f('lab', 'labSamples', ['العينات ومراحل التنفيذ', 'Samples & workflow'], ['تبويب العينات في المعمل', 'The samples tab of the lab'], { parent: 'lab' }),
  f('lab', 'labResults', ['نتائج التحاليل', 'Lab results'], ['تبويب النتائج في المعمل', 'The results tab of the lab'], { parent: 'lab' }),
  f('lab', 'labCatalog', ['دليل التحاليل والباقات', 'Tests & packages'], ['تبويب التحاليل وأسعارها', 'The tests and prices tab'], { parent: 'lab' }),
  f('lab', 'labPatients', ['سجل مرضى المعمل', 'Lab patients'], ['تبويب مرضى المعمل', 'The lab patients tab'], { parent: 'lab' }),
  f('lab', 'labAccounts', ['حسابات المعمل', 'Lab accounts'], ['تبويب فواتير وحسابات المعمل', 'The lab invoices and accounts tab'], { parent: 'lab' }),
  f('lab', 'labPackages', ['باقات التحاليل', 'Test packages'], ['كذا تحليل بسعر واحد', 'Several tests for one price'], { parent: 'lab' }),
  f('lab', 'labExternal', ['المعامل الخارجية', 'Outside labs'], ['إرسال عينات لمعمل تاني ومتابعة حسابه', 'Send samples to another lab and track what is owed'], { parent: 'lab' }),
  f('lab', 'labRadiology', ['الأشعة والتصوير', 'Radiology & imaging'], ['قسم الأشعة داخل بوابة المعمل', 'The radiology section of the lab portal'], { parent: 'lab' }),
  f('lab', 'labBooking', ['حجز المعمل أونلاين', 'Online lab booking'], ['المريض يختار بين العيادة والمعمل', 'Patients choose between clinic and lab'], { parent: 'lab', clinicKeys: ['labBookingEnabled', 'allowLabBooking'], planKey: 'allowLabBooking', defaultOn: false }),
  f('lab', 'dualTvScreen', ['شاشة نداء مزدوجة', 'Dual calling screen'], ['طابور العيادة والمعمل على شاشة واحدة', 'Clinic and lab queues on one screen'], { parent: 'lab', clinicKeys: ['dualTvEnabled', 'allowDualTv'], planKey: 'allowDualTv', defaultOn: false }),

  // Money
  f('money', 'finance', ['النظام المالي بالكامل', 'All money features'], ['يقفل الحسابات والتقارير والمصروفات', 'Closes accounts, reports and expenses'], { clinicKeys: ['allowFinance'], planKey: 'allowFinance' }),
  f('money', 'accountsPage', ['صفحة الحسابات', 'Accounts page'], ['الإيرادات والمصروفات اليومية', 'Daily revenue and expenses'], { parent: 'finance', tabs: ['accounts'], adminPath: 'accounts' }),
  f('money', 'financeReports', ['التقارير المالية', 'Financial reports'], ['الأرباح والتقارير الشهرية', 'Profit and monthly reports'], { parent: 'finance', tabs: ['finance'], adminPath: 'finance' }),
  f('money', 'expenses', ['المصروفات', 'Expenses'], ['تسجيل مصروفات العيادة', "Record the clinic's expenses"], { parent: 'finance', adminPath: 'expenses', clinicKeys: ['expensesEnabled', 'allowExpenses'], planKey: 'allowExpenses' }),
  f('money', 'onlinePayment', ['الدفع بإنستاباي والمحافظ', 'InstaPay & wallet payments'], ['لما تتقفل، العيادة تقبل كاش فقط', 'When off, the clinic takes cash only']),
  f('money', 'inventory', ['المخزون', 'Inventory'], ['المستلزمات والأرصدة والصلاحية', 'Supplies, balances and expiry dates'], { clinicKeys: ['inventoryEnabled', 'allowInventory'], planKey: 'allowInventory', defaultOn: false }),
  f('money', 'purchases', ['المشتريات والموردين', 'Purchases & suppliers'], ['فواتير الشراء', 'Purchase invoices'], { clinicKeys: ['purchasesEnabled', 'allowPurchases'], planKey: 'allowPurchases', defaultOn: false }),
  f('money', 'analytics', ['التحليلات والإحصائيات', 'Analytics'], ['مؤشرات الأداء وتوزيع المرضى', 'Performance and patient distribution'], { tabs: ['analytics'], adminPath: 'analytics', clinicKeys: ['allowAnalytics'], planKey: 'allowAnalytics' }),

  // Messages and AI
  f('messages', 'whatsapp', ['رسائل واتساب', 'WhatsApp messages'], ['ربط الرقم والرسائل التلقائية', 'Number linking and automatic messages'], { tabs: ['whatsapp'], adminPath: 'whatsapp' }),
  f('messages', 'patientAlerts', ['تنبيهات المرضى', 'Patient alerts'], ['إشعارات اقتراب الدور والمواعيد', 'Turn and appointment notifications'], { clinicKeys: ['allowPatientAlerts'], planKey: 'allowPatientAlerts' }),
  f('messages', 'ai', ['المساعد الذكي', 'AI assistant'], ['الرد على المرضى وصفحة التدريب', 'Patient replies and the training page'], { tabs: ['ai-training'], adminPath: 'ai-training', clinicKeys: ['aiEnabled'], planKey: 'allowAi' }),

  // Clinic management
  f('admin', 'branchPage', ['صفحة الفروع والمواعيد', 'Branches & hours page'], ['الدكتور يظبط منها مواعيد كل فرع', 'Where the doctor sets the hours of each branch'], { tabs: ['branches'], adminPath: 'branches', notInPlan: true, ownChoiceOnly: true }),
  f('admin', 'settings.queue.schedule', ['تعديل مواعيد الفروع', 'Edit branch hours'], ['الدكتور يغيّر أيام وساعات العمل بنفسه', 'The doctor changes working days and hours'], { parent: 'branchPage', notInPlan: true }),
  f('admin', 'branches', ['الفروع المتعددة', 'Multiple branches'], ['أكثر من فرع لنفس العيادة', 'More than one branch per clinic'], { clinicKeys: ['branchesEnabled'], planKey: 'allowBranches' }),
  f('admin', 'branding', ['تعديل هوية العيادة', 'Edit clinic branding'], ['الدكتور يغيّر الشعار والألوان بنفسه', 'The doctor changes the logo and colors'], { clinicKeys: ['allowDoctorEditBranding'], planKey: 'allowBranding' }),
  f('admin', 'patientPrivacyControls', ['إخفاء بيانات المرضى عن المساعدين', 'Hide patient data from assistants'], ['صلاحيات الاسم والتليفون والملف', 'Name, phone and file permissions'], { clinicKeys: ['patientPrivacyControlsEnabled', 'allowPatientPrivacyControls'], planKey: 'allowPatientPrivacyControls' }),
  f('admin', 'referrals', ['دعوات الزمالة', 'Doctor referrals'], ['دعوة زميل والمكافآت', 'Invite a colleague and rewards'], { tabs: ['referrals'], adminPath: 'referrals' }),
  f('admin', 'upgradePlans', ['الباقات والترقية', 'Plans & upgrade'], ['زر الترقية وصفحة الباقات عند الدكتور', "The doctor's upgrade button and plans page"], { tabs: ['packages'], notInPlan: true }),
  f('admin', 'clinicReset', ['بدء العيادة من جديد', 'Clinic fresh start'], ['زر مسح بيانات العيادة عند الدكتور', "The doctor's button that clears clinic data"], { notInPlan: true }),
  f('admin', 'settings', ['صفحة إعدادات الدكتور', "Doctor's settings page"], ['يقفل كل أقسام الإعدادات', 'Closes every settings section'], { tabs: ['settings'], adminPath: 'settings', notInPlan: true }),

  // Sections of the doctor's settings page
  section('settings.security', 'الأمان والحساب', 'Security & account', 'كلمة المرور والبريد', 'Password and email'),
  section('settings.profile', 'الهوية والبيانات', 'Profile & details', 'بيانات الدكتور والتواصل', 'Doctor and contact details'),
  section('settings.profile.doctor', 'بيانات وصورة الدكتور', 'Doctor details & photo', 'الاسم والتخصص والصورة', 'Name, specialty and photo'),
  section('settings.profile.contact', 'التواصل والموقع', 'Contact & location', 'التليفونات والعنوان والخريطة', 'Phones, address and map'),
  section('settings.profile.prices', 'إظهار أسعار الكشف', 'Show visit prices', 'إظهار السعر للمريض', 'Show prices to patients'),
  section('settings.branding', 'هوية العيادة والطباعة', 'Branding & print', 'الشعار والألوان والنصوص', 'Logo, colors and texts'),
  section('settings.branding.logos', 'الشعارات', 'Logos', 'الملون والأحادي', 'Color and monochrome'),
  section('settings.branding.colors', 'ألوان العيادة', 'Clinic colors', 'اللون الأساسي والثانوي', 'Primary and secondary color'),
  section('settings.branding.texts', 'النصوص والعناوين', 'Texts & headings', 'الشعار النصي وملاحظات الإيصال', 'Slogan and receipt notes'),
  section('settings.booking_design', 'تصميم صفحة الحجز', 'Booking page design', 'محرر صفحة المريض', 'The patient page editor'),
  section('settings.queue', 'الحجز والدور', 'Booking & queue', 'السعة وترتيب الدور', 'Capacity and queue order'),
  section('settings.queue.capacity', 'مدة الكشف والحد الأقصى', 'Visit length & capacity', 'مدة الكشف وعدد الحجوزات', 'Visit length and booking limit'),
  section('settings.tv', 'إعدادات شاشة النداء', 'Call screen settings', 'محتوى الشاشة والصوت', 'Screen content and voice'),
  section('settings.services', 'الخدمات والأسعار', 'Services & prices', 'كتالوج الخدمات', 'Service catalog'),
  section('settings.services.catalog', 'تعديل كتالوج الخدمات', 'Edit service catalog', 'إضافة وحذف الخدمات', 'Add and remove services'),
  section('settings.payment', 'طرق الدفع', 'Payment methods', 'الكاش والمحفظة وإنستاباي', 'Cash, wallet and InstaPay'),
  section('settings.payment.methods', 'تعديل طرق الدفع', 'Edit payment methods', 'الأرقام والتفعيل', 'Numbers and switches'),
  section('settings.staff', 'المساعدين والصلاحيات', 'Assistants & permissions', 'حسابات المساعدين', 'Assistant accounts'),
  section('settings.staff.permissions', 'تعديل صلاحيات المساعدين', 'Edit assistant permissions', 'الأقسام المسموحة لكل مساعد', 'Sections each assistant may open'),
  section('settings.patient_privacy', 'خصوصية بيانات المرضى', 'Patient data privacy', 'ما يراه المساعد من بيانات المريض', 'Which patient data assistants see'),
  section('settings.print', 'إعدادات الطباعة', 'Print settings', 'مقاس الورق والهوامش', 'Paper size and margins'),
  section('settings.ai', 'إعدادات الذكاء الاصطناعي', 'AI settings', 'تعليمات المساعد الذكي', 'AI assistant instructions'),
]

const BY_ID = new Map(OWNER_FEATURES.map((x) => [x.id, x]))
const TAB_TO_FEATURE = new Map(OWNER_FEATURES.flatMap((x) => (x.tabs || []).map((t) => [t, x] as const)))

export const getOwnerFeature = (id: string) => BY_ID.get(id)
export const isOwnerFeatureId = (id: unknown): id is string => typeof id === 'string' && BY_ID.has(id)
export const featureOfTab = (tab: string) => TAB_TO_FEATURE.get(tab)
export const featureChildren = (id: string) => OWNER_FEATURES.filter((x) => x.parent === id)
export const isSettingsSection = (id: string) => id.startsWith('settings.')

type Doc = Record<string, any>
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : [])

export function normalizeHiddenFeatures(value: unknown): string[] {
  return [...new Set(list(value).filter(isOwnerFeatureId))]
}

/** The feature and everything it depends on, nearest first. */
export function featureChain(id: string): string[] {
  const out: string[] = []
  for (let cur: string | undefined = id; cur && !out.includes(cur); cur = BY_ID.get(cur)?.parent) out.push(cur)
  return out
}

/** Hidden for every clinic, directly or through a parent. */
export function isHiddenOnPlatform(clinic: Doc | null | undefined, id: string): boolean {
  const hidden = list(clinic?.platformHiddenFeatures)
  return hidden.length > 0 && featureChain(id).some((x) => hidden.includes(x))
}

/** The owner's explicit choice for this clinic; undefined = follow the plan. */
export function clinicOverride(clinic: Doc | null | undefined, id: string): boolean | undefined {
  const map = clinic?.featureOverrides
  return map && typeof map === 'object' && typeof map[id] === 'boolean' ? map[id] : undefined
}

/** A plan's value for a feature. Plans saved before a feature existed use its default. */
export function planFeatureValue(plan: Doc | null | undefined, id: string): boolean {
  const feature = BY_ID.get(id)
  if (!feature) return true
  const map = plan?.featureFlags
  if (map && typeof map === 'object' && typeof map[id] === 'boolean') return map[id]
  if (id === 'branches' && plan?.maxBranches !== undefined && Number(plan.maxBranches) <= 1) return false
  if (feature.planKey && typeof plan?.[feature.planKey] === 'boolean') return plan[feature.planKey]
  return feature.defaultOn
}

/** Whether a plan really gives a feature: it and everything it belongs to are on. */
export function planIncludes(plan: Doc | null | undefined, id: string): boolean {
  return featureChain(id).every((x) => planFeatureValue(plan, x))
}

/** Plan fields for a full set of feature switches (new map + older fields). */
export function planFieldsFor(values: Record<string, boolean>): Doc {
  const out: Doc = { featureFlags: {} }
  for (const feature of OWNER_FEATURES) {
    if (feature.notInPlan || typeof values[feature.id] !== 'boolean') continue
    out.featureFlags[feature.id] = values[feature.id]
    if (feature.planKey) out[feature.planKey] = values[feature.id]
  }
  return out
}

/**
 * Clinic fields to write when the owner sets features on a clinic. Only the
 * listed features change; lists such as hiddenTabs keep their other entries.
 */
export function clinicFeaturePatch(clinic: Doc | null | undefined, changes: Record<string, boolean>): Doc {
  const source = clinic || {}
  const patch: Doc = {}
  const overrides: Record<string, boolean> = { ...(source.featureOverrides || {}) }
  const plan: Doc = { ...(source.packagePermissions || {}) }
  const planFlags: Record<string, boolean> = { ...(plan.featureFlags || {}) }
  let tabs = list(source.hiddenTabs)
  let sections = list(source.hiddenSections)

  for (const [id, on] of Object.entries(changes)) {
    const feature = BY_ID.get(id)
    if (!feature || typeof on !== 'boolean') continue
    if (isSettingsSection(id)) {
      sections = on ? sections.filter((x) => x !== id) : [...sections, id]
      continue
    }
    overrides[id] = on
    // Older code hides by sidebar item or by feature id in hiddenTabs.
    if (!feature.ownChoiceOnly) {
      const sameTab = TAB_TO_FEATURE.get(id)
      const own = [...(!sameTab || sameTab.id === id || sameTab.ownChoiceOnly ? [id] : []), ...(feature.tabs || [])]
      tabs = tabs.filter((x) => !own.includes(x))
      if (!on) tabs.push(...(feature.tabs || []))
    }
    for (const key of feature.clinicKeys || []) patch[key] = on
    if (feature.planKey) plan[feature.planKey] = on
    delete planFlags[id]
    if (id === 'tvScreen') patch.tvLockedByOwner = !on
    if (id === 'ai') patch.aiLockedByOwner = !on
    if (id === 'branches' && on && Number(source.maxBranches || 0) <= 1) {
      patch.maxBranches = 2
      plan.maxBranches = 2
    }
    if (id === 'whatsapp') {
      sections = sections.filter((x) => x !== 'whatsapp')
      const whatsappPolicy = planWhatsAppPolicy(source.whatsappPolicy, on)
      if (whatsappPolicy) patch.whatsappPolicy = whatsappPolicy
    }
  }
  if (plan.featureFlags) plan.featureFlags = planFlags
  return {
    ...patch,
    featureOverrides: overrides,
    packagePermissions: plan,
    hiddenTabs: [...new Set(tabs)],
    hiddenSections: [...new Set(sections)],
  }
}

/**
 * The switch position for a clinic, ignoring parents and platform-wide hiding
 * (those are shown separately in the owner's list).
 */
export function clinicFeatureValue(clinic: Doc | null | undefined, id: string): boolean {
  const feature = BY_ID.get(id)
  if (!feature) return true
  const c = clinic || {}
  if (isSettingsSection(id)) return !list(c.hiddenSections).includes(id)
  const own = clinicOverride(c, id)
  if (own !== undefined) return own
  if (feature.ownChoiceOnly) return feature.defaultOn
  const hiddenTabs = list(c.hiddenTabs)
  if (feature.tabs?.some((tab) => hiddenTabs.includes(tab)) || (id !== 'finance' && hiddenTabs.includes(id))) return false
  if (id === 'ai' && c.aiLockedByOwner === true) return false
  if (id === 'tvScreen' && c.tvLockedByOwner === true) return false
  if (id === 'whatsapp' && (c.whatsappPolicy?.sectionVisible === false || list(c.hiddenSections).includes('whatsapp'))) return false
  const saved = (feature.clinicKeys || []).map((key) => c[key]).filter((v) => typeof v === 'boolean')
  if (!feature.defaultOn) return saved.includes(true) || planFeatureValue(c.packagePermissions, id)
  return !saved.includes(false) && planFeatureValue(c.packagePermissions, id)
}

/** Every switch position for a clinic. */
export function clinicFeatureValues(clinic: Doc | null | undefined): Record<string, boolean> {
  return Object.fromEntries(OWNER_FEATURES.map((x) => [x.id, clinicFeatureValue(clinic, x.id)]))
}

/** Every plan-controlled switch position for a plan. */
export function planFeatureValues(plan: Doc | null | undefined): Record<string, boolean> {
  return Object.fromEntries(OWNER_FEATURES.filter((x) => !x.notInPlan).map((x) => [x.id, planFeatureValue(plan, x.id)]))
}

/**
 * WhatsApp policy when a plan sets the feature. The message sender reads this
 * policy, so a plan without WhatsApp must close it here as well. Opening it
 * also restarts a service that was closed together with the section.
 */
function planWhatsAppPolicy(current: unknown, on: boolean): Doc | null {
  const policy = current && typeof current === 'object' ? (current as Doc) : null
  if (!on) return { ...(policy || {}), sectionVisible: false }
  if (!policy) return null
  if (policy.sectionVisible !== false) return { ...policy, sectionVisible: true }
  const features = policy.features && typeof policy.features === 'object' ? Object.values(policy.features as Doc) : []
  const allOff = features.length > 0 && features.every((x) => x?.enabled === false)
  const out: Doc = { ...policy, sectionVisible: true, serviceEnabled: true }
  if (allOff) delete out.features
  return out
}

/**
 * Clinic fields when a plan is applied. `keep` lists the choices that stay
 * specific to this clinic; everything else follows the plan, including the
 * sections of the doctor's settings page. Platform-only features are kept.
 */
export function planClinicPatch(clinic: Doc | null | undefined, plan: Doc | null | undefined, keep: Record<string, boolean> = {}): Doc {
  const source = clinic || {}
  const values = planFeatureValues(plan)
  const fields: Doc = {}
  const planOwned = new Set<string>()
  const planSections: string[] = []
  for (const feature of OWNER_FEATURES) {
    if (feature.notInPlan) continue
    planOwned.add(feature.id)
    if (isSettingsSection(feature.id)) {
      if (!values[feature.id]) planSections.push(feature.id)
      continue
    }
    for (const tab of feature.tabs || []) planOwned.add(tab)
    for (const key of feature.clinicKeys || []) fields[key] = values[feature.id]
  }
  fields.tvLockedByOwner = !values.tvScreen
  fields.aiLockedByOwner = !values.ai
  const kept: Record<string, boolean> = {}
  for (const [id, on] of Object.entries(source.featureOverrides || {})) {
    if (BY_ID.get(id)?.notInPlan && typeof on === 'boolean') kept[id] = on
  }
  const base: Doc = {
    ...source,
    ...fields,
    maxBranches: Math.max(1, Number(plan?.maxBranches) || 1),
    featureOverrides: kept,
    packagePermissions: { ...planFieldsFor(values), maxBranches: Math.max(1, Number(plan?.maxBranches) || 1) },
    hiddenTabs: list(source.hiddenTabs).filter((x) => !planOwned.has(x)),
    hiddenSections: [...list(source.hiddenSections).filter((x) => x !== 'whatsapp' && !planOwned.has(x)), ...planSections],
  }
  const whatsappPolicy = planWhatsAppPolicy(source.whatsappPolicy, values.whatsapp)
  if (whatsappPolicy) base.whatsappPolicy = whatsappPolicy
  const differs = Object.fromEntries(Object.entries(keep).filter(([id, on]) =>
    BY_ID.has(id) && typeof on === 'boolean' && clinicFeatureValue(base, id) !== on))
  const changed = clinicFeaturePatch(base, differs)
  const out: Doc = { ...fields, maxBranches: base.maxBranches, ...changed }
  if (base.whatsappPolicy && !out.whatsappPolicy) out.whatsappPolicy = base.whatsappPolicy
  return out
}

/** What a clinic has that its current plan does not give (its own choices). */
export function clinicOwnChoices(clinic: Doc | null | undefined, plan: Doc | null | undefined): Record<string, boolean> {
  return Object.fromEntries(OWNER_FEATURES
    .filter((x) => !x.notInPlan)
    .map((x) => [x.id, clinicFeatureValue(clinic, x.id)] as const)
    .filter(([id, on]) => on !== planFeatureValue(plan, id)))
}
