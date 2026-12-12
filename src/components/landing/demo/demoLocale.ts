// English display text for the landing-page demo sample data.
// The demo state keeps the Arabic source values; English is applied only when rendering in LTR mode.

const DEMO_EN: Record<string, string> = {
  'عيادة د. سارة الأحمدي': 'Dr. Sara El-Ahmady Clinic',
  'د. سارة الأحمدي': 'Dr. Sara El-Ahmady',
  'استشاري طب وجراحة العيون والليزك وزراعة العدسات': 'Consultant ophthalmologist, LASIK and lens implant surgeon',
  'شارع الثورة، مصر الجديدة، القاهرة (بجوار محطة الأهرام)': 'El-Thawra St., Heliopolis, Cairo (next to Al-Ahram station)',
  'كشف عيون عادي وتحديد مقاس نظارة': 'Standard eye exam & glasses prescription',
  'كشف عيون عادي': 'Standard eye exam',
  'فحص حدة الإبصار وقاع العين وقياس ضغط العين والعدسات': 'Visual acuity, fundus exam, eye pressure and lens measurement',
  'فحص قاع عين وكشف كونسلتو': 'Fundus exam & consultation',
  'فحص قاع عين': 'Fundus exam',
  'فحص ميكروسكوبي دقيق للشبكية والعصب البصري': 'Detailed microscopic exam of the retina and optic nerve',
  'فحص ليزك وتصحيح إبصار': 'LASIK assessment & vision correction',
  'طبوجرافيا القرنية وتحديد أحدث تقنية مناسبة للعين': 'Corneal topography and choosing the most suitable technique',
  'استشارة ومتابعة بعد العملية': 'Post-operative consultation & follow-up',
  'متابعة استقرار النظر وضبط العلاجات الدوائية': 'Monitoring vision stability and adjusting medication',
  'استشارة فحص ليزك': 'LASIK assessment consultation',
  'كشف ومتابعة طبية': 'Medical visit & follow-up',
  '10 دقائق': '10 min',
  '15 دقيقة': '15 min',
  '25 دقيقة': '25 min',
  '30 دقيقة': '30 min',
  'أحمد محمود إبراهيم': 'Ahmed Mahmoud Ibrahim',
  'مريم مصطفى كمال': 'Mariam Mostafa Kamal',
  'عصام عبد الله علي': 'Essam Abdallah Ali',
  'هدى سعيد حسنين': 'Hoda Saeed Hassanein',
  'لا توجد حساسية دوائية معروفة': 'No known drug allergies',
  'لا توجد': 'None',
  'حساسية من مركبات البنسلين': 'Penicillin allergy',
  'حساسية السلفا': 'Sulfa allergy',
  'إجهاد بصري رقمي مزمن وجفاف العين': 'Chronic digital eye strain and dry eye',
  'جفاف قرنية موسمي': 'Seasonal corneal dryness',
  'ضغط عين مرتفع (مستقر تحت العلاج)': 'High eye pressure (stable on treatment)',
  'صداع نصفي متكرر': 'Recurrent migraine',
  'قصر نظر خفيف مع استجماتيزم وجفاف القرنية': 'Mild myopia with astigmatism and corneal dryness',
  'تم وصف نظارة للقراءة وقطرات ترطيب، استجابة جيدة': 'Reading glasses and lubricating drops prescribed; good response',
  'سمك القرنية مناسب لإجراء الفيمتو ليزك': 'Corneal thickness is suitable for Femto-LASIK',
  'تم تحديد موعد الإجراء والتأكد من استقرار المقاسات': 'Procedure scheduled and measurements confirmed stable',
  'متابعة دورية للشبكية وضغط العين': 'Routine retina and eye pressure follow-up',
  'ضغط العين 15 مم زئبق، الحالة مستقرة': 'Eye pressure 15 mmHg; condition stable',
  'قصر نظر خفيف (-1.5) مع إجهاد بصري وجفاف': 'Mild myopia (-1.5) with eye strain and dryness',
  'تم فحص قاع العين ووصف قطرات الترطيب ونظارة الحماية': 'Fundus examined; lubricating drops and protective glasses prescribed',
  'جفاف القرنية المزمن وإجهاد بصري رقمي': 'Chronic corneal dryness and digital eye strain',
  'تجنب شاشات الهاتف في الظلام، واستخدام قطرة الترطيب بانتظام': 'Avoid phone screens in the dark and use the lubricating drops regularly',
  'نقطة واحدة في كل عين 3 مرات يومياً': 'One drop in each eye 3 times daily',
  'نقطة واحدة مرتين يومياً': 'One drop twice daily',
  'شهر كامل': 'One month',
  '5 أيام فقط': '5 days only',
  'قطرة ترطيب خالية من المواد الحافظة': 'Preservative-free lubricating drops',
  'مضاد للالتهاب والتهيج السطحي': 'For inflammation and surface irritation',
  'كريم عبد الفتاح': 'Karim Abdel-Fattah',
  'أرغب في فحص نظر شامل ومراجعة مقاس النظارة': 'I would like a full eye exam and a check of my glasses prescription',
  'حجز مباشر من الملف الطبي': 'Booked directly from the medical record',
  'نقطة 3 مرات يومياً': 'One drop 3 times daily',
  'شهر': '1 month',
  'ترطيب عميق': 'Deep lubrication',
  'نقطة مرتين يومياً': 'One drop twice daily',
  '7 أيام': '7 days',
  'مضاد حيوي وكورتيزون': 'Antibiotic & corticosteroid',
  'نقطة عند اللزوم': 'One drop as needed',
  'مستمر': 'Ongoing',
  'بديل دموع': 'Artificial tears',
  '5 أيام': '5 days',
  'مسكن ومضاد التهاب': 'Pain relief & anti-inflammatory',
  'نقطة واحدة صباحاً': 'One drop every morning',
  'أسبوعين': '2 weeks',
  'حساسية العين': 'Eye allergy',
  'قرص بعد الأكل مرتين': 'One tablet twice daily after meals',
  '3 أيام': '3 days',
  'مسكن للألم': 'Pain reliever',
  'قرص كل 12 ساعة': 'One tablet every 12 hours',
  'مضاد حيوي واسع المجال': 'Broad-spectrum antibiotic',
  'قرصين عند اللزوم': 'Two tablets as needed',
  'عند الحاجة': 'As needed',
  'مسكن وخافض للحرارة': 'Pain reliever & fever reducer',
  'التهاب الملتحمة التحسسي الموسمي': 'Seasonal allergic conjunctivitis',
  'فحص قاع عين طبيعي ومقاس نظارة جديد': 'Normal fundus exam and new glasses prescription',
  'متابعة بعد عملية الفيمتو ليزك واستقرار القرنية': 'Follow-up after Femto-LASIK and corneal stability',
  'ارتفاع ضغط العين ومتابعة العصب البصري': 'Raised eye pressure and optic nerve follow-up',
  'جفاف القرنية المزمن وإجهاد بصري ناتج عن الشاشات': 'Chronic corneal dryness and screen-related eye strain',
  'استخدام قطرات الترطيب بانتظام، وأخذ فترات راحة كل 20 دقيقة أمام شاشة الحاسوب.': 'Use lubricating drops regularly and take a break every 20 minutes at the computer.',
  'لمدة شهر': 'For one month',
  'خالية من المواد الحافظة': 'Preservative-free',
  'لتهدئة تهيج العين والسطح الخارجي': 'Soothes eye and surface irritation',
  'نقطة واحدة 3 مرات يومياً': 'One drop 3 times daily',
  'أسبوع': '1 week',
}

function localizeString(value: string): string {
  const exact = DEMO_EN[value]
  if (exact) return exact
  const time = value.match(/^(\d{1,2}:\d{2})\s*(م|ص)$/)
  if (time) return `${time[1]} ${time[2] === 'م' ? 'PM' : 'AM'}`
  return value
}

/** Returns a deep copy of demo data with known Arabic sample values shown in English. */
export function localizeDemo<T>(value: T): T {
  if (typeof value === 'string') return localizeString(value) as T
  if (Array.isArray(value)) return value.map((item) => localizeDemo(item)) as T
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = typeof item === 'function' ? item : localizeDemo(item)
    }
    return out as T
  }
  return value
}
