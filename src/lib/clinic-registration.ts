/**
 * What a clinic starts with, so registering one needs only a few fields. The
 * same texts fill any field left empty in the owner's clinic editor.
 */
export const CLINIC_TEXT_DEFAULTS = {
  specialty: 'عيادة تخصصية',
  certificationTitle: 'طبيب مرخص بمزاولة المهنة',
  certificationEntity: 'وزارة الصحة والسكان',
  heroSubtitle: 'رعاية طبية متخصصة ومتابعة دقيقة لكل حالة، بمواعيد منظمة ووقت انتظار أقل.',
  slogan: 'صحتك أولويتنا',
  receiptHeaderNote: 'أهلاً بكم في عيادتنا',
  receiptFooterNote: 'نتمنى لكم الشفاء العاجل',
  reportHeaderNote: 'تقرير صادر من إدارة العيادة',
} as const

/** The clinic's own settings at creation. The doctor changes them later. */
export const NEW_CLINIC_SETTINGS = {
  averageVisitTime: 15,
  maxDailyBookings: 0,
  bookingAvailability: 'all_days',
  allowFutureBookings: true,
  showPrices: true,
  hidePrices: false,
  isCashEnabled: true,
  isWalletEnabled: false,
  isInstapayEnabled: false,
  onlinePaymentEnabled: false,
  assistantPermissions: ['appointments'],
  allowPatientMedicalView: false,
  patientCodeType: 'qr',
}

const NAMES: Record<string, string> = {
  احمد: 'ahmed', محمد: 'mohamed', محمود: 'mahmoud', مصطفي: 'mostafa', علي: 'ali', عمر: 'omar', عمرو: 'amr', خالد: 'khaled',
  حسن: 'hassan', حسين: 'hussein', ابراهيم: 'ibrahim', يوسف: 'youssef', كريم: 'karim', طارق: 'tarek', سامي: 'samy', سمير: 'samir',
  هشام: 'hesham', ايمن: 'ayman', اشرف: 'ashraf', شريف: 'sherif', وليد: 'waleed', ياسر: 'yasser', هاني: 'hany', عادل: 'adel',
  جمال: 'gamal', كمال: 'kamal', صلاح: 'salah', فتحي: 'fathy', سعيد: 'saeed', ماجد: 'maged', مينا: 'mina', جورج: 'george',
  عبدالله: 'abdullah', عبدالرحمن: 'abdelrahman', عبدالعزيز: 'abdelaziz', اسلام: 'islam', سارة: 'sara', ساره: 'sara', نور: 'nour',
  مريم: 'mariam', مني: 'mona', هبة: 'heba', هبه: 'heba', دينا: 'dina', رانيا: 'rania', ياسمين: 'yasmin', فاطمة: 'fatma', اية: 'aya',
  امل: 'amal', ايمان: 'eman', هدي: 'hoda', نهي: 'noha', شيماء: 'shaimaa', السيد: 'elsayed', سيد: 'sayed',
}
const LETTERS: Record<string, string> = {
  ا: 'a', ب: 'b', ت: 't', ث: 'th', ج: 'g', ح: 'h', خ: 'kh', د: 'd', ذ: 'z', ر: 'r', ز: 'z', س: 's', ش: 'sh', ص: 's', ض: 'd',
  ط: 't', ظ: 'z', ع: 'a', غ: 'gh', ف: 'f', ق: 'k', ك: 'k', ل: 'l', م: 'm', ن: 'n', ه: 'h', ة: 'a', و: 'o', ي: 'y', ء: '', ئ: 'e', ؤ: 'o',
}

/** A web address for the clinic from the doctor's name, free among `taken`. */
export function suggestClinicSlug(name: string, taken: Iterable<string> = []): string {
  const words = name
    .replace(/^\s*(أ\.?\s*د\.?|د\.|د\/|دكتورة|دكتور|dr\.?)\s*/i, '')
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/عبد\s+/g, 'عبد')
    .toLowerCase()
    .split(/[^a-z0-9\u0600-\u06FF]+/)
    .map((word) => NAMES[word] || [...word].map((ch) => (/[a-z0-9]/.test(ch) ? ch : LETTERS[ch] ?? '')).join(''))
    .filter(Boolean)
    .slice(0, 3)
  if (words.length === 0) return ''
  const base = `dr-${words.join('-')}`.slice(0, 28).replace(/-+$/, '')
  const used = new Set(taken)
  let slug = base
  for (let n = 2; used.has(slug); n += 1) slug = `${base}-${n}`
  return slug
}

export function randomPassword(length = 10): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%'
  return [...crypto.getRandomValues(new Uint32Array(length))].map((n) => chars[n % chars.length]).join('')
}
