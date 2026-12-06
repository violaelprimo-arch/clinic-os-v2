const ARABIC_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/

export function containsArabic(text: string): boolean {
  return ARABIC_CHAR_RE.test(text)
}

const ARABIC_INDIC_DIGITS: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '،': ',',
  '؟': '?',
  '؛': ';',
}

const RAW_PHRASES: Array<[string, string]> = [
  ['إعدادات شاشة النداء', 'Display & Call Settings'],
  ['شاشة الانتظار (TV)', 'Waiting Room TV'],
  ['شاشة الانتظار', 'Waiting Room TV'],
  ['معمل التحاليل الطبية', 'Medical Lab'],
  ['معمل التحاليل', 'Medical Lab'],
  ['غرفة الكشف الطبي', 'Examination Room'],
  ['غرفة الكشف', 'Examination Room'],
  ['لوحة الاستقبال', 'Reception Desk'],
  ['لوحة الدكتور', 'Doctor Workspace'],
  ['الحجز داخل العيادة', 'In-Clinic Booking'],
  ['سجل المرضى', 'Patients Registry'],
  ['الروشتات الطبية', 'Prescriptions'],
  ['دليل الأدوية', 'Drug Directory'],
  ['المخزون والمشتريات', 'Inventory & Purchases'],
  ['التقارير المالية', 'Financial Reports'],
  ['التحليلات والإحصائيات', 'Analytics & Stats'],
  ['المساعد الذكي', 'AI Assistant'],
  ['إدارة الفروع', 'Branches Management'],
  ['رسائل واتساب', 'WhatsApp Messages'],
  ['الباقات والاشتراك', 'Packages & Subscription'],
  ['الإعدادات المتقدمة', 'Advanced Settings'],
  ['الأمان والحساب', 'Security & Account'],
  ['الهوية والبيانات', 'Profile & Identity'],
  ['هوية العيادة والطباعة', 'Branding & Print'],
  ['تصميم صفحة الحجز', 'Booking Page Design'],
  ['المواعيد والدور', 'Schedule & Queue'],
  ['الخدمات والأسعار', 'Services & Prices'],
  ['طرق الدفع', 'Payment Methods'],
  ['المساعدين والصلاحيات', 'Assistants & Permissions'],
  ['تحديث لحظي', 'Live Sync'],
  ['مزامنة احتياطية', 'Backup Sync'],
  ['مفتوحة الآن', 'Open Now'],
  ['خارج مواعيد العمل', 'Closed / After Hours'],
  ['خارج ساعات العمل', 'After Hours'],
  ['دخول المريض التالي', 'Call Next Patient'],
  ['استدعاء التالي', 'Call Next'],
  ['إعادة النداء', 'Recall'],
  ['إنهاء سحب العينة', 'Complete Sample Collection'],
  ['تعليمات صالة الانتظار', 'Waiting Hall Instructions'],
  ['تنويه العيادة', 'Clinic Notice'],
  ['احجز وتابع دورك', 'Book & Track Turn'],
  ['تواصل مع الدعم الفني', 'Contact Support'],
  ['تسجيل الخروج', 'Sign Out'],
  ['تسجيل الدخول', 'Sign In'],
  ['المظهر واللغة', 'Theme & Lang'],
  ['جميع الحقوق محفوظة', 'All Rights Reserved'],
  ['حجوزات اليوم', "Today's Bookings"],
  ['في الانتظار', 'Waiting'],
  ['تم الكشف', 'Completed'],
  ['الدور الحالي', 'Current Turn'],
  ['حالات مستعجلة', 'Urgent Cases'],
  ['متوسط مدة الكشف', 'Avg. Visit Duration'],
  ['أولوية قصوى / إعادة', 'Priority / Requeue'],
  ['طابور العيادة المباشر', 'Live Clinic Queue'],
  ['قائمة الانتظار', 'Waiting List'],
  ['لا توجد حالات منتظرة حالياً', 'No waiting patients right now'],
  ['غرفة الكشف جاهزة لاستقبال المريض التالي', 'Examination room is ready for the next patient'],
  ['بانتظار استدعاء المريض القادم لغرفة الكشف', 'Waiting to call the next patient to the exam room'],
  ['معمل التحاليل بانتظار الدور التالي', 'Medical Lab is waiting for the next turn'],
  ['الأدوار القادمة بالكشف', 'Upcoming Exam Turns'],
  ['الأدوار القادمة بالانتظار', 'Upcoming Waiting Turns'],
  ['بالانتظار', 'Waiting'],
  ['جاهزة لاستدعاء المريض', 'Ready for Next Patient'],
  ['المعمل جاهز لاستقبال المريض', 'Lab Ready for Next Patient'],
  ['المنتظرون للكشف', 'Exam Waiting'],
  ['المنتظرون بالمعمل', 'Lab Waiting'],
  ['الفرع الرئيسي', 'Main Branch'],
  ['جميع الفروع', 'All Branches'],
  ['طبيب معتمد', 'Certified Doctor'],
  ['مساعد العيادة', 'Clinic Assistant'],
  ['عيادة يلا كلينيك التجريبية', 'Yalla Clinic Demo'],
  ['يلا كلينيك', 'Yalla Clinic'],
  ['عيادة', 'Clinic'],
  ['التجريبية', 'Demo'],
  ['استشاري الطب المتخصص وعلاج الحالات المتقدمة', 'Senior Consultant Physician'],
  ['استشاري', 'Consultant'],
  ['أهلاً', 'Welcome'],
  ['أحمد السعيد', 'Ahmed El-Saeed'],
  ['سارة ابراهيم', 'Sara Ibrahim'],
  ['كشف طبي', 'Medical Consultation'],
  ['كشف عادي', 'Regular Consultation'],
  ['استشارة', 'Follow-up'],
  ['المعمل', 'Lab'],
  ['الحسابات', 'Accounts'],
  ['الإعدادات', 'Settings'],
  ['مباشر', 'Live'],
  ['استقبال', 'Reception'],
  ['د.', 'Dr.'],
  ['ج.م', 'EGP'],
  ['دقيقة', 'min'],
  ['ثانية', 'sec'],
  ['ساعة', 'hr'],
  ['يوم', 'day'],
  ['السبت', 'Saturday'],
  ['الأحد', 'Sunday'],
  ['الاثنين', 'Monday'],
  ['الإثنين', 'Monday'],
  ['الثلاثاء', 'Tuesday'],
  ['الأربعاء', 'Wednesday'],
  ['الخميس', 'Thursday'],
  ['الجمعة', 'Friday'],
  ['يناير', 'January'],
  ['فبراير', 'February'],
  ['مارس', 'March'],
  ['أبريل', 'April'],
  ['مايو', 'May'],
  ['يونيو', 'June'],
  ['يوليو', 'July'],
  ['أغسطس', 'August'],
  ['سبتمبر', 'September'],
  ['أكتوبر', 'October'],
  ['نوفمبر', 'November'],
  ['ديسمبر', 'December'],
  ['ص', 'AM'],
  ['م', 'PM'],
]

const PHRASE_MAP: Array<[string, string]> = [...RAW_PHRASES].sort((a, b) => b[0].length - a[0].length)

const CHAR_MAP: Record<string, string> = {
  'ا': 'a', 'أ': 'a', 'إ': 'e', 'آ': 'aa', 'ب': 'b', 'ت': 't', 'ث': 'th',
  'ج': 'g', 'ح': 'h', 'خ': 'kh', 'د': 'd', 'ذ': 'dh', 'ر': 'r', 'ز': 'z',
  'س': 's', 'ش': 'sh', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'z', 'ع': 'a',
  'غ': 'gh', 'ف': 'f', 'ق': 'q', 'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n',
  'ه': 'h', 'ة': 'a', 'و': 'w', 'ؤ': 'o', 'ي': 'y', 'ى': 'a', 'ئ': 'e',
  'ء': '', 'لا': 'la',
  // Diacritics
  '\u064B': '', '\u064C': '', '\u064D': '', '\u064E': '', '\u064F': '',
  '\u0650': '', '\u0651': '', '\u0652': '', '\u0640': '',
}

export function translateArabicToEnglish(input: string): string {
  if (!input || !containsArabic(input)) return input
  let out = input

  // 1. Convert Arabic-Indic digits & punctuation first
  out = out.replace(/[٠-٩،؟؛]/g, (ch) => ARABIC_INDIC_DIGITS[ch] ?? ch)

  // 2. Replace known Arabic phrases/words (longest first)
  for (const [ar, en] of PHRASE_MAP) {
    if (out.includes(ar)) {
      out = out.split(ar).join(en)
    }
  }

  if (!containsArabic(out)) return out

  // 3. Phonetic transliteration for any remaining Arabic proper nouns / words
  let result = ''
  for (let i = 0; i < out.length; i++) {
    const ch = out[i]
    if (CHAR_MAP[ch] !== undefined) {
      result += CHAR_MAP[ch]
    } else if (ARABIC_CHAR_RE.test(ch)) {
      // Strip any obscure Arabic unicode symbol cleanly
      result += ''
    } else {
      result += ch
    }
  }

  return result.replace(/\s{2,}/g, ' ').trim()
}
