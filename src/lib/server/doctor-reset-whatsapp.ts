import 'server-only'
import { readDocument } from '@/lib/server/firebase-rest'
import { sendWpSenderMessage } from '@/lib/server/wp-sender'
import { sendFromPlatformNumber } from '@/lib/server/platform-whatsapp'

export function doctorResetOtpMessage(otp: string): string {
  return `رمز استعادة كلمة المرور لحسابك في Yalla Clinic: *${otp}*\nصالح لمدة 10 دقائق ولمرة واحدة. متشاركوش مع أي حد.\nلو مطلبتش تغيير كلمة المرور تجاهل الرسالة دي.`
}

/**
 * Send a doctor's password-reset code on WhatsApp.
 * 1. From the platform owner's number (linked in the owner panel).
 * 2. Otherwise from the doctor's own clinic number, if it is linked.
 * Returns true when WP Sender accepted the message.
 */
export async function sendDoctorResetOtpWhatsApp(params: {
  clinicId: string
  phone: string
  otp: string
  deps?: {
    sendPlatform?: typeof sendFromPlatformNumber
    sendClinic?: typeof sendWpSenderMessage
    read?: (path: string) => Promise<Record<string, any> | null>
  }
}): Promise<boolean> {
  if (!/^\d{6}$/.test(params.otp)) return false
  const message = doctorResetOtpMessage(params.otp)
  const window = Math.floor(Date.now() / 60_000)
  const sendPlatform = params.deps?.sendPlatform || sendFromPlatformNumber
  const sendClinic = params.deps?.sendClinic || sendWpSenderMessage
  const read = params.deps?.read || ((p: string) => readDocument(p) as Promise<Record<string, any> | null>)

  const fromPlatform = await sendPlatform({
    phone: params.phone,
    message,
    idempotencyKey: `doctor_reset_${params.clinicId}_${window}`,
  }).catch(() => null)
  if (fromPlatform?.ok) return true

  const cfg = await read(`clinic_whatsapp_configs/${params.clinicId}`).catch(() => null)
  if (!cfg?.sessionId) return false
  const fromClinic = await sendClinic({
    clinicId: params.clinicId,
    phone: params.phone,
    message,
    idempotencyKey: `doctor_reset_clinic_${params.clinicId}_${window}`,
    persistedSessionStatus: typeof cfg.sessionStatus === 'string' ? cfg.sessionStatus : undefined,
    persistedConfig: {
      clinicId: params.clinicId,
      sessionId: typeof cfg.sessionId === 'string' ? cfg.sessionId : null,
      senderNumber: typeof cfg.senderNumber === 'string' ? cfg.senderNumber : null,
    },
  }).catch(() => null)
  return Boolean(fromClinic?.ok)
}
