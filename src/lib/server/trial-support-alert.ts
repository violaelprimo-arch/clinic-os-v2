import 'server-only'
import { readDocument } from '@/lib/server/firebase-rest'
import { normalizeWpPhone, sendWpSenderMessage } from '@/lib/server/wp-sender'

/**
 * WhatsApp alert to the platform support number(s) when a doctor submits the
 * public free-trial / clinic registration form.
 *
 * Sender: the WP Sender session of the clinic chosen by the platform owner in
 * Owner settings (platformSettings/main.trialAlertSenderClinicId), or the
 * TRIAL_ALERT_SENDER_CLINIC_ID variable. WP Sender sessions belong to clinics,
 * so a platform alert needs one linked clinic number to send from.
 *
 * Recipients: TRIAL_ALERT_WHATSAPP_NUMBERS (comma separated) when set,
 * otherwise the active support numbers saved in Owner settings, otherwise the
 * default platform support line.
 */

export interface TrialAlertRequest {
  requestId: string
  requestNumber: string
  doctorName: string
  clinicName: string
  specialty?: string
  phone: string
  email?: string
  governorate?: string
  city?: string
  address?: string
  mapsLink?: string
  expectedPatientsPerDay?: string
  wantsTraining?: boolean
  wantsDataTransfer?: boolean
  doctorPhotoUrl?: string
  branchPhotoUrl?: string
}

export type TrialAlertStatus = 'sent' | 'partial' | 'failed' | 'not_configured' | 'no_recipients'

export interface TrialAlertOutcome {
  status: TrialAlertStatus
  recipients: number
  delivered: number
  error?: string
}

const MAX_RECIPIENTS = 3
/** Same default platform support line used by the owner panel and upgrade modal. */
const DEFAULT_SUPPORT_NUMBER = '01551007018'

export function resolveTrialAlertRecipients(
  settings: Record<string, any> | null | undefined,
  envList = process.env.TRIAL_ALERT_WHATSAPP_NUMBERS || '',
): string[] {
  const fromEnv = envList
    .split(',')
    .map((n) => n.trim())
    .filter(Boolean)
  const fromSettings = Array.isArray(settings?.supportNumbers)
    ? settings!.supportNumbers
        .filter((n: any) => n && n.isActive !== false && typeof n.phone === 'string')
        .map((n: any) => String(n.phone))
    : []
  const source = fromEnv.length ? fromEnv : fromSettings.length ? fromSettings : [DEFAULT_SUPPORT_NUMBER]
  const unique = new Set<string>()
  for (const raw of source) {
    const phone = normalizeWpPhone(raw)
    if (phone.length >= 10 && phone.length <= 15) unique.add(phone)
    if (unique.size >= MAX_RECIPIENTS) break
  }
  return [...unique]
}

export function buildTrialAlertMessage(req: TrialAlertRequest, ownerPanelUrl: string): string {
  const location = [req.governorate, req.city].filter(Boolean).join(' - ')
  const details = [
    `رقم الطلب: ${req.requestNumber}`,
    `الطبيب: د. ${req.doctorName.replace(/^د\.?\s*/, '')}`,
    `العيادة: ${req.clinicName}`,
    req.specialty ? `التخصص: ${req.specialty}` : '',
    `موبايل/واتساب: ${req.phone}`,
    req.email ? `البريد: ${req.email}` : '',
    location ? `المحافظة والمنطقة: ${location}` : '',
    req.address ? `العنوان: ${req.address}` : '',
    req.mapsLink ? `اللوكيشن: ${req.mapsLink}` : '',
    req.expectedPatientsPerDay ? `الكشوفات المتوقعة يومياً: ${req.expectedPatientsPerDay}` : '',
    req.wantsTraining || req.wantsDataTransfer
      ? `محتاج: ${[req.wantsTraining ? 'تدريب السكرتيرة' : '', req.wantsDataTransfer ? 'نقل المرضى القدام' : ''].filter(Boolean).join(' + ')}`
      : '',
    req.doctorPhotoUrl || req.branchPhotoUrl
      ? `الصور المرفوعة: ${[req.doctorPhotoUrl ? 'صورة الطبيب' : '', req.branchPhotoUrl ? 'صورة الفرع' : ''].filter(Boolean).join(' + ')}`
      : '',
  ].filter(Boolean)
  return [
    '🔔 *طلب تسجيل عيادة جديد على Yalla Clinic*',
    details.join('\n'),
    `راجع الطلب من لوحة المالك: ${ownerPanelUrl}`,
  ].join('\n\n')
}

export async function sendTrialSupportAlert(
  req: TrialAlertRequest,
  ownerPanelUrl: string,
): Promise<TrialAlertOutcome> {
  const settings = await readDocument('platformSettings/main').catch(() => null)
  const recipients = resolveTrialAlertRecipients(settings)
  if (!recipients.length) {
    return { status: 'no_recipients', recipients: 0, delivered: 0 }
  }

  const senderClinicId = String(
    settings?.trialAlertSenderClinicId || process.env.TRIAL_ALERT_SENDER_CLINIC_ID || '',
  ).trim()
  if (!senderClinicId || !/^[A-Za-z0-9_-]{1,128}$/.test(senderClinicId)) {
    return { status: 'not_configured', recipients: recipients.length, delivered: 0 }
  }

  const waConfig = await readDocument(`clinic_whatsapp_configs/${senderClinicId}`).catch(() => null)
  const message = buildTrialAlertMessage(req, ownerPanelUrl)

  let delivered = 0
  let lastError = ''
  for (const phone of recipients) {
    const result = await sendWpSenderMessage({
      clinicId: senderClinicId,
      phone,
      message,
      idempotencyKey: `trial_alert_${req.requestId}_${phone}`,
      persistedSessionStatus:
        typeof waConfig?.sessionStatus === 'string' ? waConfig.sessionStatus : undefined,
      persistedConfig: waConfig
        ? {
            clinicId: senderClinicId,
            sessionId: typeof waConfig.sessionId === 'string' ? waConfig.sessionId : undefined,
            senderNumber: typeof waConfig.senderNumber === 'string' ? waConfig.senderNumber : undefined,
          }
        : { clinicId: senderClinicId, sessionId: null, senderNumber: null },
    }).catch((err: unknown) => ({
      ok: false as const,
      error: err instanceof Error ? err.message : 'WPSENDER_FAILED',
    }))
    if (result.ok) delivered += 1
    else lastError = String(result.error || 'WPSENDER_FAILED').slice(0, 120)
  }

  return {
    status: delivered === recipients.length ? 'sent' : delivered > 0 ? 'partial' : 'failed',
    recipients: recipients.length,
    delivered,
    ...(lastError ? { error: lastError } : {}),
  }
}
