/**
 * The WhatsApp welcome message the owner sends a doctor right after creating
 * the clinic. Client-safe: shared by the owner panel and the server.
 */
import { formatCampaignDate, spinCampaignText, stripDoctorTitle } from '@/lib/doctor-campaigns'

export const WELCOME_MAX_LENGTH = 2000

/** Opens the review form of the platform home page. */
export const REVIEW_LINK = 'https://yalla-clinic.com/?review=1#testimonials'

export const WELCOME_VARIABLES = [
  { token: '{doctor_name}', labelAr: 'اسم الطبيب', labelEn: 'Doctor name' },
  { token: '{clinic_name}', labelAr: 'اسم العيادة', labelEn: 'Clinic name' },
  { token: '{specialty}', labelAr: 'التخصص', labelEn: 'Specialty' },
  { token: '{package}', labelAr: 'الباقة', labelEn: 'Plan' },
  { token: '{expiry_date}', labelAr: 'نهاية الاشتراك', labelEn: 'Subscription end date' },
  { token: '{booking_link}', labelAr: 'لينك حجز المريض', labelEn: 'Patient booking link' },
  { token: '{dashboard_link}', labelAr: 'لينك لوحة الطبيب', labelEn: 'Doctor dashboard link' },
  { token: '{username}', labelAr: 'اسم المستخدم', labelEn: 'Username' },
  { token: '{password}', labelAr: 'كلمة المرور', labelEn: 'Password' },
  { token: '{review_link}', labelAr: 'لينك تسجيل الرأي', labelEn: 'Review link' },
] as const

export const DEFAULT_WELCOME_TEMPLATE = `أهلاً بحضرتك د. {doctor_name} 👋
نورت Yalla Clinic، وسعداء إن {clinic_name} بقت معانا.

*لينك حجز المرضى*
{booking_link}

*لوحة الطبيب*
{dashboard_link}
اسم المستخدم: {username}
كلمة المرور: {password}

بيانات الدخول دي خاصة بحضرتك، ياريت تغيّر كلمة المرور بعد أول دخول.

مستنيين رأي حضرتك عن السيستم على اللينك ده:
{review_link}`

export interface WelcomeDetails {
  doctorName: string
  clinicName: string
  specialty: string
  packageName: string
  expirationDate: string
  slug: string
  username: string
  password: string
}

export function renderWelcomeMessage(template: string, d: WelcomeDetails): string {
  const site = `https://${d.slug}.yalla-clinic.com`
  const values: Record<string, string> = {
    '{doctor_name}': stripDoctorTitle(d.doctorName),
    '{clinic_name}': d.clinicName,
    '{specialty}': d.specialty,
    '{package}': d.packageName,
    '{expiry_date}': formatCampaignDate(d.expirationDate),
    '{booking_link}': site,
    '{dashboard_link}': `${site}/admin`,
    '{username}': d.username,
    '{password}': d.password,
    '{review_link}': REVIEW_LINK,
  }
  // One pass, so a password that happens to look like a variable is sent as it is.
  return spinCampaignText(template, d.slug)
    .replace(/\{[a-z_]+\}/g, (token) => values[token] ?? token)
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function unknownWelcomeTokens(template: string): string[] {
  const known = new Set<string>(WELCOME_VARIABLES.map((v) => v.token))
  return [...new Set((template.match(/\{[a-z_]+\}/gi) || []).filter((t) => !known.has(t)))]
}
