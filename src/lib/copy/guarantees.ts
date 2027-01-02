/**
 * Promises shown on the landing page, /join and /privacy. Each one must stay
 * true in the product: change the feature first, then the sentence.
 */
type GuaranteeId = 'offline' | 'ownership' | 'transfer' | 'training' | 'accounts'
interface Copy { title: string; subtitle: string; link: string; items: Array<{ id: GuaranteeId; title: string; body: string }> }

export const GUARANTEES: Record<'ar' | 'en', Copy> = {
  ar: {
    title: 'قبل ما تسأل: النت والبيانات والسكرتيرة',
    subtitle: 'دي أكتر خمس حاجات بتقلق أي دكتور قبل ما يغير طريقة شغل عيادته.',
    link: 'اقرا سياسة الخصوصية',
    items: [
      { id: 'offline', title: 'النت قطع؟ العيادة شغالة', body: 'سجّل الحجز في العيادة، وحرّك الدور، واكتب الروشتة من غير نت. الشغل بيتحفظ على الجهاز ويترفع لوحده أول ما النت يرجع. حجز المرضى أونلاين ورسايل الواتساب بيستنوا رجوع النت.' },
      { id: 'ownership', title: 'بيانات مرضاك ملكك', body: 'نزّل كل المرضى والزيارات والروشتات في ملف Excel واحد وقت ما تحب، حتى بعد ما الاشتراك يخلص.' },
      { id: 'transfer', title: 'بننقل مرضاك القدام مجانًا', body: 'ابعت ملف Excel فيه الاسم ورقم الهاتف، أو انقله بنفسك من صفحة المرضى. ورقم الملف القديم والملاحظات بييجوا معاه.' },
      { id: 'training', title: 'بندرّب السكرتيرة مجانًا', body: 'حد من فريقنا بيشرح لها الحجز والدور والتحصيل خطوة بخطوة، أونلاين أو في العيادة حسب مكانك.' },
      { id: 'accounts', title: 'الحسابات اختيارية', body: 'مش عايز دخل العيادة على السيستم؟ اطلب نقفل الحسابات خالص. الحجز والدور والملفات والروشتة بيشتغلوا من غيرها.' },
    ],
  },
  en: {
    title: 'Before you ask: internet, data and your receptionist',
    subtitle: 'The five things that worry doctors most before changing how their clinic works.',
    link: 'Read the privacy policy',
    items: [
      { id: 'offline', title: 'Internet down? The clinic keeps working', body: 'Book walk-in patients, move the queue and write prescriptions offline. Work is saved on the device and uploads by itself when the connection returns. Online booking by patients and WhatsApp messages wait for the internet.' },
      { id: 'ownership', title: 'Your patient data is yours', body: 'Download every patient, visit and prescription in one Excel file whenever you like, even after your subscription ends.' },
      { id: 'transfer', title: 'We move your old patients for free', body: 'Send an Excel file with names and phone numbers, or bring it in yourself from the patients page. Old file numbers and notes come along.' },
      { id: 'training', title: 'We train your receptionist for free', body: 'Someone from our team walks them through booking, the queue and payments, online or at your clinic depending on your location.' },
      { id: 'accounts', title: 'Accounting is optional', body: 'Prefer to keep income off the system? Ask us to turn accounts off completely. Booking, the queue, files and prescriptions work without them.' },
    ],
  },
}
