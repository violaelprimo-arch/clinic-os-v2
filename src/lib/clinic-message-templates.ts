export type WhatsAppTemplateKey =
  | 'booking_confirmation'
  | 'appointment_reminder'
  | 'appointment_rescheduled'
  | 'appointment_cancelled'
  | 'payment_confirmed'
  | 'lab_result_ready'
  | 'queue_alert'
  | 'prescription'
  | 'invoice'
  | 'prescription_ready'
  | 'invoice_ready'
  | 'follow_up_reminder'
  | 'post_visit_review'

export const PRIMARY_TEMPLATE_KEYS: WhatsAppTemplateKey[] = [
  'booking_confirmation',
  'appointment_reminder',
  'appointment_rescheduled',
  'appointment_cancelled',
  'payment_confirmed',
  'lab_result_ready',
  'queue_alert',
  'prescription',
  'invoice',
  'follow_up_reminder',
  'post_visit_review',
]

export const WHATSAPP_TEMPLATE_KEYS: WhatsAppTemplateKey[] = [
  'booking_confirmation',
  'appointment_reminder',
  'appointment_rescheduled',
  'appointment_cancelled',
  'payment_confirmed',
  'lab_result_ready',
  'queue_alert',
  'prescription',
  'invoice',
  'prescription_ready',
  'invoice_ready',
  'follow_up_reminder',
  'post_visit_review',
]

export const MAX_TEMPLATE_LENGTH = 1000
export const MIN_TEMPLATE_LENGTH = 5

export interface TemplateVariableDef {
  token: string
  key:
    | 'patientName'
    | 'clinicName'
    | 'when'
    | 'doctorName'
    | 'branchName'
    | 'link'
    | 'date'
    | 'time'
    | 'paymentAmount'
    | 'paymentMethod'
    | 'queueNumber'
    | 'documentUrl'
    | 'trackingUrl'
    | 'portalUrl'
  labelAr: string
  descriptionAr: string
  labelEn?: string
  descriptionEn?: string
  sampleValue: string
  docOnly?: boolean
}

export const TEMPLATE_VARIABLE_DEFS: TemplateVariableDef[] = [
  { token: '{رابط_متابعة_الدور}', key: 'trackingUrl', labelAr: 'رابط متابعة الدور', descriptionAr: 'رابط متابعة الحجز الفعلي', sampleValue: 'https://yalla-clinic.com/clinic/clinic-demo/track/sample' },
  { token: '{رابط_بوابة_المريض}', key: 'portalUrl', labelAr: 'رابط بوابة المريض', descriptionAr: 'بوابة المريض للعيادة الفعلية', sampleValue: 'https://yalla-clinic.com/clinic/clinic-demo/patient' },
  { token: '{المبلغ}', key: 'paymentAmount', labelAr: 'المبلغ المدفوع', descriptionAr: 'المبلغ المسجل بالحسابات', sampleValue: '250' },
  { token: '{طريقة_الدفع}', key: 'paymentMethod', labelAr: 'طريقة الدفع', descriptionAr: 'طريقة الدفع المسجلة', sampleValue: 'نقدي' },
  {
    token: '{اسم_المريض}',
    key: 'patientName',
    labelAr: 'اسم المريض',
    descriptionAr: 'يُستبدل تلقائيًا باسم المريض المسجل بالحجز',
    labelEn: 'Patient name',
    descriptionEn: 'Replaced automatically with the patient name on the booking',
    sampleValue: 'أحمد محمود',
  },
  {
    token: '{اسم_الدكتور}',
    key: 'doctorName',
    labelAr: 'اسم الدكتور',
    descriptionAr: 'اسم الطبيب المعالج بالعيادة',
    labelEn: 'Doctor name',
    descriptionEn: 'The treating doctor at the clinic',
    sampleValue: 'د. كريم عبد الله',
  },
  {
    token: '{اسم_العيادة}',
    key: 'clinicName',
    labelAr: 'اسم العيادة',
    descriptionAr: 'اسم العيادة كما يظهر للمرضى',
    labelEn: 'Clinic name',
    descriptionEn: 'The clinic name as shown to patients',
    sampleValue: 'عيادة النور التخصصية',
  },
  {
    token: '{اسم_الفرع}',
    key: 'branchName',
    labelAr: 'اسم الفرع',
    descriptionAr: 'الفرع المحجوز به الموعد',
    labelEn: 'Branch name',
    descriptionEn: 'The branch where the appointment is booked',
    sampleValue: 'فرع مدينة نصر',
  },
  {
    token: '{التاريخ}',
    key: 'date',
    labelAr: 'التاريخ',
    descriptionAr: 'تاريخ موعد الكشف',
    labelEn: 'Date',
    descriptionEn: 'Appointment date',
    sampleValue: 'الأحد 3 مايو 2026',
  },
  {
    token: '{الوقت}',
    key: 'time',
    labelAr: 'الوقت',
    descriptionAr: 'وقت موعد الكشف',
    labelEn: 'Time',
    descriptionEn: 'Appointment time',
    sampleValue: '07:30 م',
  },
  {
    token: '{رقم_الحجز}',
    key: 'queueNumber',
    labelAr: 'رقم الحجز / الدور',
    descriptionAr: 'رقم الحجز أو الدور في الطابور',
    labelEn: 'Booking / queue number',
    descriptionEn: 'Booking or queue number',
    sampleValue: 'A-14',
  },
  {
    token: '{رابط_المستند}',
    key: 'documentUrl',
    labelAr: 'رابط المستند',
    descriptionAr: 'رابط الروشتة أو الفاتورة الآمن (خاص بالروشتة والفاتورة فقط)',
    labelEn: 'Document link',
    descriptionEn: 'Secure prescription or invoice link (documents only)',
    sampleValue: 'https://yalla-clinic.com/track/sample',
    docOnly: true,
  },
  // Legacy aliases
  {
    token: '{الموعد}',
    key: 'when',
    labelAr: 'الموعد (تاريخ ووقت)',
    descriptionAr: 'تاريخ ووقت الكشف معًا',
    labelEn: 'Appointment (date & time)',
    descriptionEn: 'Appointment date and time together',
    sampleValue: 'الأحد 3 مايو، الساعة 07:30 م',
  },
  {
    token: '{الرابط}',
    key: 'link',
    labelAr: 'الرابط',
    descriptionAr: 'رابط الروشتة أو الفاتورة أو الحجز أو تقييم جوجل حسب نوع الرسالة',
    labelEn: 'Link',
    descriptionEn: 'Prescription, invoice, booking or Google review link, depending on the message',
    sampleValue: 'https://yalla-clinic.com/track/sample',
    docOnly: true,
  },
]

export const ALLOWED_TEMPLATE_TOKENS = new Set(TEMPLATE_VARIABLE_DEFS.map((v) => v.token))

export const TEMPLATE_ALLOWED_TOKENS_PER_KEY: Record<string, string[]> = {
  booking_confirmation: ['{رابط_متابعة_الدور}', '{رابط_بوابة_المريض}', '{اسم_المريض}', '{اسم_الدكتور}', '{اسم_العيادة}', '{اسم_الفرع}', '{التاريخ}', '{الوقت}', '{رقم_الحجز}'],
  appointment_reminder: ['{رابط_متابعة_الدور}', '{رابط_بوابة_المريض}', '{اسم_المريض}', '{اسم_الدكتور}', '{اسم_العيادة}', '{اسم_الفرع}', '{التاريخ}', '{الوقت}', '{رقم_الحجز}'],
  appointment_rescheduled: ['{رابط_متابعة_الدور}', '{رابط_بوابة_المريض}', '{اسم_المريض}', '{اسم_الدكتور}', '{اسم_العيادة}', '{اسم_الفرع}', '{التاريخ}', '{الوقت}', '{رقم_الحجز}'],
  appointment_cancelled: ['{اسم_المريض}', '{اسم_الدكتور}', '{اسم_العيادة}', '{اسم_الفرع}', '{التاريخ}', '{الوقت}', '{رقم_الحجز}'],
  payment_confirmed: ['{اسم_المريض}', '{اسم_العيادة}', '{المبلغ}', '{طريقة_الدفع}'],
  lab_result_ready: ['{اسم_المريض}', '{اسم_العيادة}'],
  queue_alert: ['{رابط_متابعة_الدور}', '{رابط_بوابة_المريض}', '{رابط_المستند}', '{اسم_المريض}', '{اسم_الدكتور}', '{اسم_العيادة}', '{اسم_الفرع}', '{التاريخ}', '{الوقت}', '{رقم_الحجز}'],
  prescription: ['{اسم_المريض}', '{اسم_الدكتور}', '{اسم_العيادة}', '{اسم_الفرع}', '{رابط_المستند}'],
  invoice: ['{اسم_المريض}', '{اسم_الدكتور}', '{اسم_العيادة}', '{اسم_الفرع}', '{رابط_المستند}'],
  prescription_ready: ['{اسم_المريض}', '{اسم_الدكتور}', '{اسم_العيادة}', '{اسم_الفرع}', '{رابط_المستند}'],
  invoice_ready: ['{اسم_المريض}', '{اسم_الدكتور}', '{اسم_العيادة}', '{اسم_الفرع}', '{رابط_المستند}'],
  follow_up_reminder: ['{اسم_المريض}', '{اسم_الدكتور}', '{اسم_العيادة}', '{اسم_الفرع}', '{التاريخ}', '{الرابط}'],
  post_visit_review: ['{اسم_المريض}', '{اسم_الدكتور}', '{اسم_العيادة}', '{اسم_الفرع}', '{الرابط}'],
}

export interface TemplateCatalogItem {
  key: WhatsAppTemplateKey
  titleAr: string
  subtitleAr: string
  categoryAr: string
  recommendedVars: string[]
  requiresWhen?: boolean
  requiresLink?: boolean
  privacyNoteAr?: string
  titleEn?: string
  subtitleEn?: string
  categoryEn?: string
  privacyNoteEn?: string
}

export const TEMPLATE_CATALOG: Record<WhatsAppTemplateKey, TemplateCatalogItem> = {
  booking_confirmation: {
    key: 'booking_confirmation',
    titleAr: 'تأكيد الحجز',
    subtitleAr: 'يُرسل تلقائيًا فور تسجيل حجز جديد بعد التأكد من عدم تكراره.',
    categoryAr: 'الحجوزات',
    titleEn: 'Booking Confirmation',
    subtitleEn: 'Sent automatically when a new, non-duplicate booking is registered.',
    categoryEn: 'Bookings',
    recommendedVars: ['{اسم_المريض}', '{اسم_العيادة}', '{اسم_الدكتور}', '{اسم_الفرع}', '{التاريخ}', '{الوقت}'],
    requiresWhen: true,
  },
  appointment_reminder: {
    key: 'appointment_reminder',
    titleAr: 'تذكير بالموعد',
    subtitleAr: 'يُرسل قبل موعد الكشف حسب أوقات التذكير المضبوطة للعيادة.',
    categoryAr: 'الحجوزات',
    titleEn: 'Appointment Reminder',
    subtitleEn: 'Sent before the visit according to the clinic reminder times.',
    categoryEn: 'Bookings',
    privacyNoteEn: 'Reminders never include a diagnosis or medical details, to protect patient privacy.',
    recommendedVars: ['{اسم_المريض}', '{اسم_العيادة}', '{اسم_الدكتور}', '{اسم_الفرع}', '{التاريخ}', '{الوقت}'],
    requiresWhen: true,
    privacyNoteAr: 'لا يحتوي التذكير على أي تشخيص أو تفاصيل طبية حفاظًا على خصوصية المريض.',
  },
  appointment_rescheduled: {
    key: 'appointment_rescheduled',
    titleAr: 'تعديل الموعد',
    subtitleAr: 'يُرسل عند تغيير يوم أو وقت الحجز بعد إلغاء التذكيرات القديمة.',
    categoryAr: 'الحجوزات',
    titleEn: 'Appointment Rescheduled',
    subtitleEn: 'Sent when the booking day or time changes, after cancelling old reminders.',
    categoryEn: 'Bookings',
    recommendedVars: ['{اسم_المريض}', '{اسم_العيادة}', '{اسم_الدكتور}', '{اسم_الفرع}', '{التاريخ}', '{الوقت}'],
    requiresWhen: true,
  },
  appointment_cancelled: {
    key: 'appointment_cancelled',
    titleAr: 'إلغاء الحجز',
    subtitleAr: 'يُرسل عند إلغاء الموعد وإيقاف أي تذكيرات لاحقة لنفس الحجز.',
    categoryAr: 'الحجوزات',
    titleEn: 'Booking Cancelled',
    subtitleEn: 'Sent when an appointment is cancelled and its pending reminders are stopped.',
    categoryEn: 'Bookings',
    recommendedVars: ['{اسم_المريض}', '{اسم_العيادة}', '{التاريخ}', '{الوقت}'],
    requiresWhen: true,
  },
  payment_confirmed: { key: 'payment_confirmed', titleAr: 'تأكيد الدفع', subtitleAr: 'يُرسل بعد تأكيد استلام الدفع مرة واحدة.', categoryAr: 'المالية والفواتير', recommendedVars: ['{اسم_المريض}', '{اسم_العيادة}', '{المبلغ}', '{طريقة_الدفع}'] },
  lab_result_ready: { key: 'lab_result_ready', titleAr: 'جاهزية نتائج المعمل والأشعة', subtitleAr: 'يُرسل عند اعتماد النتيجة دون تفاصيل طبية.', categoryAr: 'المستندات الطبية', recommendedVars: ['{اسم_المريض}', '{اسم_العيادة}'] },
  queue_alert: {
    key: 'queue_alert',
    titleAr: 'اقتراب الدور في الطابور',
    subtitleAr: 'يُرسل لتنبيه المريض باقتراب دوره للدخول إلى غرفة الكشف.',
    categoryAr: 'الطابور والانتظار',
    titleEn: 'Queue Turn Approaching',
    subtitleEn: 'Alerts the patient that their turn to enter the exam room is close.',
    categoryEn: 'Queue & Waiting',
    recommendedVars: ['{اسم_المريض}', '{اسم_العيادة}', '{اسم_الدكتور}', '{رقم_الحجز}'],
  },
  prescription: {
    key: 'prescription',
    titleAr: 'الروشتة الطبية',
    subtitleAr: 'رسالة مشاركة رابط الروشتة الآمن بدون كشف أسماء الأدوية أو التشخيص داخل واتساب.',
    categoryAr: 'المستندات الطبية',
    titleEn: 'Prescription',
    subtitleEn: 'Shares the secure prescription link without revealing medicines or diagnosis in WhatsApp.',
    categoryEn: 'Medical Documents',
    privacyNoteEn: 'To protect patient confidentiality, only the secure prescription link is sent, without medicines or diagnosis.',
    recommendedVars: ['{اسم_المريض}', '{اسم_العيادة}', '{اسم_الدكتور}', '{رابط_المستند}'],
    requiresLink: true,
    privacyNoteAr: 'حفاظًا على سرية المريض، يُرسل رابط الروشتة الآمن فقط بدون ذكر الأدوية أو التشخيص.',
  },
  invoice: {
    key: 'invoice',
    titleAr: 'الفاتورة والإيصال',
    subtitleAr: 'رسالة إرسال الفاتورة الرسمية ورابط التحميل للمريض.',
    categoryAr: 'المالية والفواتير',
    titleEn: 'Invoice & Receipt',
    subtitleEn: 'Sends the official invoice and its download link to the patient.',
    categoryEn: 'Finance & Invoices',
    recommendedVars: ['{اسم_المريض}', '{اسم_العيادة}', '{اسم_الفرع}', '{رابط_المستند}'],
    requiresLink: true,
  },
  prescription_ready: {
    key: 'prescription_ready',
    titleAr: 'الروشتة الطبية',
    subtitleAr: 'رسالة مشاركة رابط الروشتة الآمن بدون كشف أسماء الأدوية أو التشخيص داخل واتساب.',
    categoryAr: 'المستندات الطبية',
    titleEn: 'Prescription',
    subtitleEn: 'Shares the secure prescription link without revealing medicines or diagnosis in WhatsApp.',
    categoryEn: 'Medical Documents',
    privacyNoteEn: 'To protect patient confidentiality, only the secure prescription link is sent, without medicines or diagnosis.',
    recommendedVars: ['{اسم_المريض}', '{اسم_العيادة}', '{اسم_الدكتور}', '{رابط_المستند}'],
    requiresLink: true,
    privacyNoteAr: 'حفاظًا على سرية المريض، يُرسل رابط الروشتة الآمن فقط بدون ذكر الأدوية أو التشخيص.',
  },
  invoice_ready: {
    key: 'invoice_ready',
    titleAr: 'الفاتورة والإيصال',
    subtitleAr: 'رسالة إرسال الفاتورة الرسمية ورابط التحميل للمريض.',
    categoryAr: 'المالية والفواتير',
    titleEn: 'Invoice & Receipt',
    subtitleEn: 'Sends the official invoice and its download link to the patient.',
    categoryEn: 'Finance & Invoices',
    recommendedVars: ['{اسم_المريض}', '{اسم_العيادة}', '{اسم_الفرع}', '{رابط_المستند}'],
    requiresLink: true,
  },
  follow_up_reminder: {
    key: 'follow_up_reminder',
    titleAr: 'تذكير بميعاد المتابعة',
    subtitleAr: 'يُرسل قبل ميعاد المتابعة اللي الدكتور حدده في الروشتة بيوم، ومعاه رابط الحجز.',
    categoryAr: 'بعد الزيارة',
    titleEn: 'Follow-up Reminder',
    subtitleEn: 'Sent one day before the follow-up date set in the prescription, with the booking link.',
    categoryEn: 'After the visit',
    privacyNoteAr: 'لا يحتوي التذكير على أي تشخيص أو تفاصيل طبية.',
    privacyNoteEn: 'The reminder never includes a diagnosis or medical details.',
    recommendedVars: ['{اسم_المريض}', '{اسم_الدكتور}', '{اسم_العيادة}', '{التاريخ}', '{الرابط}'],
  },
  post_visit_review: {
    key: 'post_visit_review',
    titleAr: 'شكر بعد الزيارة وتقييم جوجل',
    subtitleAr: 'يُرسل بعد انتهاء الكشف بساعتين تقريبًا ومعاه رابط تقييم العيادة على جوجل.',
    categoryAr: 'بعد الزيارة',
    titleEn: 'Thank-you & Google Review',
    subtitleEn: 'Sent about two hours after the visit ends, with the clinic’s Google review link.',
    categoryEn: 'After the visit',
    recommendedVars: ['{اسم_المريض}', '{اسم_العيادة}', '{الرابط}'],
    requiresLink: true,
  },
}

export const messageDefaults: Record<WhatsAppTemplateKey, string> = {
  booking_confirmation:
    'أهلًا *{اسم_المريض}* 👋\nتم تأكيد حجزك في *{اسم_العيادة}*.\n• الطبيب: {اسم_الدكتور}\n• الفرع: {اسم_الفرع}\n• الموعد: {الموعد}\n\nنتشرف بزيارتكم، ونتمنى لكم دوام الصحة.',
  appointment_reminder:
    'مرحبًا *{اسم_المريض}* ⏰\nنذكّرك بموعدك القادم في *{اسم_العيادة}*.\n• الطبيب: {اسم_الدكتور}\n• الفرع: {اسم_الفرع}\n• الموعد: {الموعد}\n\nيسعدنا استقبالكم في الموعد المحدد.',
  appointment_rescheduled:
    'أهلًا *{اسم_المريض}* 📅\nتم تعديل موعد زيارتك في *{اسم_العيادة}*.\n• الطبيب: {اسم_الدكتور}\n• الفرع: {اسم_الفرع}\n• الموعد الجديد: {الموعد}\n\nنتطلع لخدمتكم بكل سرور.',
  appointment_cancelled:
    'مرحبًا *{اسم_المريض}*\nنود إعلامك بأنه تم إلغاء موعدك في *{اسم_العيادة}* ({الموعد}).\nفي حال رغبتك بحجز موعد جديد في أي وقت، يسعدنا تواصلك معنا.',
  payment_confirmed: 'أهلًا *{اسم_المريض}* ✅\nتم تأكيد استلام دفعتك في *{اسم_العيادة}*.\nالمبلغ: {المبلغ} ج.م\nطريقة الدفع: {طريقة_الدفع}\nشكرًا لثقتك بنا.',
  lab_result_ready: 'مرحبًا *{اسم_المريض}*، نتائج الفحوصات الخاصة بك أصبحت جاهزة. يمكنك الاطلاع عليها بأمان من خلال بوابة المريض في *{اسم_العيادة}*. نتمنى لك دوام الصحة.',
  queue_alert:
    'أهلًا *{اسم_المريض}* 👋\nنود إعلامك باقتراب دورك في *{اسم_العيادة}* ({اسم_الدكتور}).\nرقم حجزك: {رقم_الحجز}.\nيرجى الاستعداد للدور القادم.\nمتابعة الدور: {رابط_المستند}',
  prescription:
    'مرحبًا *{اسم_المريض}* 📄\nتم إصدار روشتتك الطبية من *{اسم_العيادة}* ({اسم_الدكتور}).\nيمكنك عرض الروشتة وتحميلها أو طباعتها من الرابط التالي:\n{رابط_المستند}\n\nنتمنى لك الشفاء العاجل ودوام العافية.',
  invoice:
    'مرحبًا *{اسم_المريض}* 🧾\nتم إصدار فاتورتك الرسمية من *{اسم_العيادة}* ({اسم_الفرع}).\nيمكنك الاطلاع على الفاتورة وتحميلها من الرابط التالي:\n{رابط_المستند}\n\nشكرًا لثقتكم بنا.',
  prescription_ready:
    'مرحبًا *{اسم_المريض}* 📄\nتم إصدار روشتتك الطبية من *{اسم_العيادة}* ({اسم_الدكتور}).\nيمكنك عرض الروشتة وتحميلها أو طباعتها من الرابط التالي:\n{رابط_المستند}\n\nنتمنى لك الشفاء العاجل ودوام العافية.',
  invoice_ready:
    'مرحبًا *{اسم_المريض}* 🧾\nتم إصدار فاتورتك الرسمية من *{اسم_العيادة}* ({اسم_الفرع}).\nيمكنك الاطلاع على الفاتورة وتحميلها من الرابط التالي:\n{رابط_المستند}\n\nشكرًا لثقتكم بنا.',
  follow_up_reminder:
    'أهلًا *{اسم_المريض}* 👋\nبنفكرك إن ميعاد المتابعة مع {اسم_الدكتور} في *{اسم_العيادة}* يوم {التاريخ}.\nتقدر تحجز دورك من هنا:\n{الرابط}\n\nنتمنى لك دوام الصحة.',
  post_visit_review:
    'شكرًا لزيارتك *{اسم_العيادة}* يا *{اسم_المريض}* 🙏\nرأيك يهمنا جدًا ويساعد غيرك يختار صح.\nممكن تقيّمنا على جوجل من هنا:\n{الرابط}\n\nنتمنى لك الشفاء العاجل.',
}

export interface WhatsAppTemplateAuditEntry {
  updatedAt?: string
  updatedBy?: string
  updatedByRole?: string
  mode?: 'custom' | 'default'
}

export interface WhatsAppMessageRenderContext {
  patientName?: string | null
  clinicName?: string | null
  when?: string | null
  date?: string | null
  time?: string | null
  doctorName?: string | null
  branchName?: string | null
  link?: string | null
  documentUrl?: string | null
  trackingUrl?: string | null
  portalUrl?: string | null
  paymentAmount?: string | null
  paymentMethod?: string | null
  queueNumber?: string | null
  appointmentId?: string | null
}

export interface TemplateValidationIssue {
  valid: boolean
  unknownTokens: string[]
  missingRequiredValues: string[]
  lengthError?: string
}

export const TEMPLATE_SAMPLE_CONTEXT: Required<WhatsAppMessageRenderContext> = {
  patientName: 'أحمد محمود',
  clinicName: 'عيادة النور التخصصية',
  when: 'الأحد 3 مايو، الساعة 07:30 م',
  date: 'الأحد 3 مايو 2026',
  time: '07:30 م',
  doctorName: 'د. كريم عبد الله',
  branchName: 'فرع مدينة نصر',
  link: 'https://yalla-clinic.com/clinic/clinic-demo/prescription/sample',
  documentUrl: 'https://yalla-clinic.com/clinic/clinic-demo/prescription/sample',
  trackingUrl: 'https://yalla-clinic.com/clinic/clinic-demo/track/sample',
  portalUrl: 'https://yalla-clinic.com/clinic/clinic-demo/patient',
  paymentAmount: '250',
  paymentMethod: 'نقدي',
  queueNumber: 'A-14',
  appointmentId: 'apt-demo-101',
}

const PLACEHOLDER_REGEX = /\{[^}\r\n]{1,40}\}/g

export function normalizeTemplateText(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
}

export function extractTemplateTokens(template: string): string[] {
  const matches = String(template || '').match(PLACEHOLDER_REGEX)
  if (!matches) return []
  return Array.from(new Set(matches))
}

export function validateTemplateText(template: string): TemplateValidationIssue {
  const clean = normalizeTemplateText(template)
  if (clean.length < MIN_TEMPLATE_LENGTH) {
    return {
      valid: false,
      unknownTokens: [],
      missingRequiredValues: [],
      lengthError: 'نص الرسالة قصير جدًا (الحد الأدنى 5 أحرف).',
    }
  }
  if (clean.length > MAX_TEMPLATE_LENGTH) {
    return {
      valid: false,
      unknownTokens: [],
      missingRequiredValues: [],
      lengthError: `نص الرسالة طويل جدًا (الحد الأقصى ${MAX_TEMPLATE_LENGTH} حرف).`,
    }
  }
  const tokens = extractTemplateTokens(clean)
  const unknownTokens = tokens.filter((t) => !ALLOWED_TEMPLATE_TOKENS.has(t))
  return {
    valid: unknownTokens.length === 0,
    unknownTokens,
    missingRequiredValues: [],
  }
}

function buildContextMap(ctx: WhatsAppMessageRenderContext): Record<string, string> {
  const doctorRaw = String(ctx.doctorName || '').trim()
  const doctorDisplay = doctorRaw
    ? doctorRaw.startsWith('د.') || doctorRaw.toLowerCase().startsWith('dr.')
      ? doctorRaw
      : `د. ${doctorRaw}`
    : ''
  const docUrl = String(ctx.documentUrl || ctx.link || '').trim()
  const dateVal = String(ctx.date || '').trim()
  const timeVal = String(ctx.time || '').trim()
  const whenVal = String(ctx.when || (dateVal && timeVal ? `${dateVal}، الساعة ${timeVal}` : dateVal || timeVal || '')).trim()
  const queueVal = String(ctx.queueNumber || ctx.appointmentId || '').trim()

  return {
    '{اسم_المريض}': String(ctx.patientName || '').trim(),
    '{اسم_العيادة}': String(ctx.clinicName || '').trim(),
    '{اسم_الدكتور}': doctorDisplay,
    '{اسم_الفرع}': String(ctx.branchName || '').trim(),
    '{التاريخ}': dateVal || (whenVal.includes('الساعة') ? whenVal.split('الساعة')[0].replace(/[،,-]\s*$/, '').trim() : whenVal),
    '{الوقت}': timeVal || (whenVal.includes('الساعة') ? whenVal.split('الساعة')[1]?.trim() || '' : ''),
    '{الموعد}': whenVal,
    '{المبلغ}': String(ctx.paymentAmount ?? '').trim(),
    '{طريقة_الدفع}': String(ctx.paymentMethod ?? '').trim(),
    '{رقم_الحجز}': queueVal,
    '{رابط_متابعة_الدور}': String(ctx.trackingUrl || '').trim(),
    '{رابط_بوابة_المريض}': String(ctx.portalUrl || '').trim(),
    '{رابط_المستند}': docUrl,
    '{الرابط}': docUrl,
  }
}

/**
 * Check whether every placeholder used in the template has an actual value in context.
 */
export function inspectTemplateContextReadiness(
  template: string,
  ctx: WhatsAppMessageRenderContext,
  templateKey?: WhatsAppTemplateKey,
): { ready: boolean; missingVariables: string[] } {
  const map = buildContextMap(ctx)
  const tokens = extractTemplateTokens(template)
  const missingVariables: string[] = []
  for (const token of tokens) {
    if (!ALLOWED_TEMPLATE_TOKENS.has(token)) continue
    if (!map[token]) {
      missingVariables.push(token)
    }
  }
  if (templateKey === 'prescription' || templateKey === 'invoice') {
    if (!map['{الرابط}'] && tokens.includes('{الرابط}')) {
      if (!missingVariables.includes('{الرابط}')) missingVariables.push('{الرابط}')
    }
  }
  return {
    ready: missingVariables.length === 0,
    missingVariables,
  }
}

/**
 * Cleanly remove empty lines or parenthesized empty placeholders so a sent WhatsApp
 * message never shows raw `{اسم_الفرع}` or awkward `• الفرع: ` lines.
 */
function sanitizeRenderedLines(text: string): string {
  const lines = text.split('\n')
  const kept: string[] = []
  for (const line of lines) {
    // Drop optional metadata bullet lines if their value became empty after substitution
    if (/^[•\-*]\s*[^:]+:\s*$/.test(line.trim())) continue
    const cleanedLine = line
      .replace(/\(\s*\)/g, '')
      .replace(/\s{2,}/g, ' ')
      .trimEnd()
    kept.push(cleanedLine)
  }
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

export function renderClinicMessage(
  template: string,
  patientOrCtx: string | WhatsAppMessageRenderContext,
  clinic?: string,
  when?: string,
  extra?: Pick<WhatsAppMessageRenderContext, 'doctorName' | 'branchName' | 'link'>,
): string {
  const ctx: WhatsAppMessageRenderContext =
    typeof patientOrCtx === 'object' && patientOrCtx !== null
      ? patientOrCtx
      : {
          patientName: patientOrCtx,
          clinicName: clinic,
          when,
          doctorName: extra?.doctorName,
          branchName: extra?.branchName,
          link: extra?.link,
        }

  const map = buildContextMap(ctx)
  let output = normalizeTemplateText(template)
  for (const [token, val] of Object.entries(map)) {
    output = output.replaceAll(token, val)
  }
  // Remove any stray unknown placeholders defensively rather than leaking raw `{foo}`
  output = output.replace(PLACEHOLDER_REGEX, '')
  return sanitizeRenderedLines(output)
}

export function resolveSampleContextForKey(key: WhatsAppTemplateKey): Required<WhatsAppMessageRenderContext> {
  if (key === 'invoice') {
    return {
      ...TEMPLATE_SAMPLE_CONTEXT,
      link: 'https://yalla-clinic.com/clinic/clinic-demo/invoice/inv-2026-041',
    }
  }
  if (key === 'prescription') {
    return {
      ...TEMPLATE_SAMPLE_CONTEXT,
      link: 'https://yalla-clinic.com/clinic/clinic-demo/prescription/rx-2026-041',
    }
  }
  if (key === 'follow_up_reminder') {
    return {
      ...TEMPLATE_SAMPLE_CONTEXT,
      date: 'الأحد 10 مايو 2026',
      link: 'https://yalla-clinic.com/clinic/clinic-demo',
      documentUrl: 'https://yalla-clinic.com/clinic/clinic-demo',
    }
  }
  if (key === 'post_visit_review') {
    return {
      ...TEMPLATE_SAMPLE_CONTEXT,
      link: 'https://g.page/r/clinic-demo/review',
      documentUrl: 'https://g.page/r/clinic-demo/review',
    }
  }
  return { ...TEMPLATE_SAMPLE_CONTEXT }
}

export interface WhatsAppPreviewSegment {
  type: 'text' | 'bold' | 'link'
  value: string
}

/**
 * Parse a single line into plain text, WhatsApp *bold* spans, and https links for safe JSX rendering.
 */
export function parseWhatsAppPreviewLine(line: string): WhatsAppPreviewSegment[] {
  if (!line) return []
  const segments: WhatsAppPreviewSegment[] = []
  const pattern = /(\*[^*\r\n]+\*|https?:\/\/[^\s]+)/g
  let lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', value: line.slice(lastIndex, match.index) })
    }
    const token = match[0]
    if (token.startsWith('*') && token.endsWith('*') && token.length >= 3) {
      segments.push({ type: 'bold', value: token.slice(1, -1) })
    } else if (token.startsWith('http://') || token.startsWith('https://')) {
      segments.push({ type: 'link', value: token })
    } else {
      segments.push({ type: 'text', value: token })
    }
    lastIndex = match.index + token.length
  }
  if (lastIndex < line.length) {
    segments.push({ type: 'text', value: line.slice(lastIndex) })
  }
  return segments
}
