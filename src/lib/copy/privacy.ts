/** Describes how the product works today. Have a lawyer review it before changing promises. */
interface PrivacyCopy { title: string; intro: string; updated: string; home: string; cta: string; sections: Array<{ title: string; points: string[] }> }

export const PRIVACY: Record<'ar' | 'en', PrivacyCopy> = {
  ar: {
    title: 'الخصوصية وملكية البيانات',
    intro: 'بيانات المرضى ملك العيادة. يلا كلينيك بيحفظها ويشغّل بيها الخدمة للعيادة، ومابيبيعهاش ومابيستخدمهاش في إعلانات.',
    updated: 'آخر تحديث: يناير 2027',
    home: 'الصفحة الرئيسية',
    cta: 'جرّب مجانًا',
    sections: [
      { title: 'بنسجل إيه', points: ['بيانات العيادة: اسم الدكتور والعيادة والهاتف والإيميل والعنوان.', 'بيانات المريض اللي العيادة أو المريض بيكتبها: الاسم والهاتف والسن والزيارات والروشتات والتحاليل.', 'وقت فتح المريض لصفحة متابعة الدور، عشان العيادة تعرف كام مريض استخدمها.'] },
      { title: 'مين بيشوف بيانات المرضى', points: ['كل عيادة بتشوف بياناتها بس.', 'الدكتور بيحدد المساعد يشوف إيه: الهاتف، الملف الطبي، الحسابات.', 'المريض بيفتح ملفه هو بس، بالكود ورقم الموبايل.', 'إدارة يلا كلينيك عندها صلاحية فنية على النظام لتشغيله وحل المشاكل.'] },
      { title: 'محفوظة فين ومين بيساعدنا', points: ['البيانات محفوظة على خدمات Google Firebase، والموقع شغال على Cloudflare.', 'رسايل الواتساب بتتبعت عن طريق خدمة WP Sender، وفيها اسم المريض ورقمه وتفاصيل الرسالة.', 'لو العيادة شغّلت المساعد الذكي، رسايل المريض ليه بتتبعت لشركة OpenAI عشان ترد.', 'صفحة طلب التجربة بس فيها أداة قياس إعلانات من Meta، ومابنبعتلهاش بيانات الفورم.'] },
      { title: 'تنزل بياناتك أو تمسحها إزاي', points: ['من صفحة المرضى، الدكتور بينزل كل المرضى والزيارات والروشتات في ملف Excel، حتى بعد ما الاشتراك يخلص.', 'الدكتور يقدر يمسح مريض واحد أو كل المرضى بنفسه، والمسح نهائي.', 'لو عايز تقفل حساب العيادة وتمسح بياناتها، كلمنا على رقم الدعم.'] },
      { title: 'لو إنت مريض', points: ['بياناتك الطبية عند عيادتك. كلّم العيادة لو عايز تعدلها أو تمسحها.'] },
    ],
  },
  en: {
    title: 'Privacy and data ownership',
    intro: 'Patient data belongs to the clinic. Yalla Clinic stores it to run the service for that clinic. We do not sell it or use it for advertising.',
    updated: 'Last updated: January 2027',
    home: 'Home page',
    cta: 'Start a free trial',
    sections: [
      { title: 'What we record', points: ['Clinic details: doctor and clinic name, phone, email and address.', 'Patient details entered by the clinic or the patient: name, phone, age, visits, prescriptions and lab results.', 'When a patient opens the live-turn page, so the clinic knows how many patients used it.'] },
      { title: 'Who can see patient data', points: ['Each clinic sees only its own data.', 'The doctor decides what each assistant can see: phone numbers, medical files, accounts.', 'Patients open only their own file, with their code and mobile number.', 'Yalla Clinic administrators have technical access to run the system and fix problems.'] },
      { title: 'Where it is kept and who helps us', points: ['Data is stored on Google Firebase, and the site runs on Cloudflare.', 'WhatsApp messages are sent through WP Sender and contain the patient name, number and message details.', 'If the clinic turns on the smart assistant, patient messages to it are sent to OpenAI to write the reply.', 'Only the trial request page has a Meta ad measurement tool. We do not send it what you type in the form.'] },
      { title: 'How to download or delete your data', points: ['From the patients page, the doctor downloads every patient, visit and prescription in an Excel file, even after the subscription ends.', 'The doctor can delete one patient or all patients. Deletion is permanent.', 'To close the clinic account and delete its data, contact support.'] },
      { title: 'If you are a patient', points: ['Your medical data is held by your clinic. Contact the clinic to correct or delete it.'] },
    ],
  },
}
