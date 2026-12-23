import 'server-only'
import { readDocument } from '@/lib/server/firebase-rest'
import { sendWpSenderMessage } from '@/lib/server/wp-sender'

export function generateSixDigitCode(): string {
  const random = crypto.getRandomValues(new Uint32Array(1))[0]
  return String(100000 + (random % 900000))
}

/**
 * Sends a one-time code to a patient on WhatsApp, always from the clinic's own
 * number (the platform number is for doctors only). Returns false when the
 * clinic has no connected number or the message was refused.
 */
export async function sendPatientCodeOnWhatsApp(params: {
  clinicId: string
  phone: string
  message: string
  idempotencyKey: string
}): Promise<boolean> {
  const { clinicId, phone, message, idempotencyKey } = params
  const waConfig = await readDocument(`clinic_whatsapp_configs/${clinicId}`).catch(() => null)
  const delivery = await sendWpSenderMessage({
    clinicId,
    phone,
    message,
    idempotencyKey,
    persistedSessionStatus: typeof waConfig?.sessionStatus === 'string' ? waConfig.sessionStatus : undefined,
    persistedConfig: waConfig
      ? {
          clinicId,
          sessionId: typeof waConfig.sessionId === 'string' ? waConfig.sessionId : undefined,
          senderNumber: typeof waConfig.senderNumber === 'string' ? waConfig.senderNumber : undefined,
        }
      : undefined,
  }).catch(() => ({ ok: false }))
  return delivery.ok
}
