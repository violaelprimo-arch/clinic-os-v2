import 'server-only'
import { createDocument, readDocument } from '@/lib/server/firebase-rest'
import { consumeAttempt, hashIdentifier } from '@/lib/server/attempt-guard'
import { scheduleBackgroundTask } from '@/lib/server/background-task'
import { getClientIp } from '@/lib/server/edge-resilience'
import { sendPlatformEmail } from '@/lib/server/reset-email'
import { sendFromPlatformNumber } from '@/lib/server/platform-whatsapp'
import { resolveTrialAlertRecipients } from '@/lib/server/trial-support-alert'
import { OWNER_EMAIL } from '@/lib/owner-session'

/**
 * Suspicious-activity log (`security_events`, server-only collection).
 *
 * Never put passwords, codes, tokens, phone numbers, patient names or raw
 * identifiers in an event. The caller's IP is stored as a hash: enough to see
 * that two events came from the same place.
 */
export type SecurityEventType =
  | 'LOGIN_FAILED'
  | 'LOGIN_LOCKED'
  | 'OTP_LOCKED'
  | 'PATIENT_LOOKUP_LOCKED'
  | 'PASSWORD_CHANGED'
  | 'PERMISSIONS_CHANGED'
  | 'UPLOAD_REJECTED'
  | 'WEBHOOK_REJECTED'
  | 'SERVER_ERROR'

/** Repetitions inside one hour (platform wide) that trigger an owner alert. */
const ALERT_THRESHOLDS: Record<SecurityEventType, number> = {
  LOGIN_FAILED: 40,
  LOGIN_LOCKED: 3,
  OTP_LOCKED: 5,
  PATIENT_LOOKUP_LOCKED: 5,
  PASSWORD_CHANGED: 15,
  PERMISSIONS_CHANGED: 20,
  UPLOAD_REJECTED: 15,
  WEBHOOK_REJECTED: 20,
  SERVER_ERROR: 15,
}

const EVENT_LABELS: Record<SecurityEventType, string> = {
  LOGIN_FAILED: 'محاولات دخول غلط',
  LOGIN_LOCKED: 'قفل دخول مؤقت بعد محاولات كتير',
  OTP_LOCKED: 'محاولات كتير على أكواد التحقق',
  PATIENT_LOOKUP_LOCKED: 'محاولات كتير على أكواد المرضى',
  PASSWORD_CHANGED: 'تغيير كلمات سر',
  PERMISSIONS_CHANGED: 'تغيير صلاحيات',
  UPLOAD_REJECTED: 'رفع ملفات ممنوعة',
  WEBHOOK_REJECTED: 'طلبات Webhook بدون توقيع صحيح',
  SERVER_ERROR: 'أخطاء متكررة في السيرفر',
}

export interface SecurityEventInput {
  type: SecurityEventType
  request?: Request
  clinicId?: string
  /** Where it happened, e.g. "auth/login". */
  route: string
  /** Short fixed codes only. */
  reason?: string
  actorRole?: string
}

async function sendOwnerAlert(type: SecurityEventType, count: number) {
  const text = [
    'تنبيه أمان من Yalla Clinic',
    `${EVENT_LABELS[type]}: ${count} مرة أو أكتر خلال ساعة.`,
    'التفاصيل في لوحة المالك، إعدادات المنصة، سجل الأمان.',
  ].join('\n')
  const settings = await readDocument('platformSettings/main').catch(() => null)
  const bucket = Math.floor(Date.now() / 3_600_000)
  await Promise.allSettled([
    sendPlatformEmail(OWNER_EMAIL, 'تنبيه أمان: Yalla Clinic', text),
    ...resolveTrialAlertRecipients(settings).map((phone) =>
      sendFromPlatformNumber({ phone, message: text, idempotencyKey: `security_${type}_${bucket}_${phone}` })),
  ])
}

async function saveEvent(input: SecurityEventInput) {
  const ip = input.request ? getClientIp(input.request) : 'unknown'
  await createDocument('security_events', {
    type: input.type,
    route: input.route.slice(0, 120),
    reason: (input.reason || '').slice(0, 80),
    clinicId: (input.clinicId || '').slice(0, 128),
    actorRole: (input.actorRole || '').slice(0, 20),
    ipHash: ip === 'unknown' ? '' : (await hashIdentifier(ip)).slice(0, 12),
    createdAt: new Date().toISOString(),
  })
  const threshold = ALERT_THRESHOLDS[input.type]
  const seen = await consumeAttempt({
    scope: 'alert', key: input.type, limit: threshold - 1, windowMs: 3_600_000,
  })
  if (seen.justLocked) await sendOwnerAlert(input.type, threshold)
}

/** Fire and forget: logging must never slow down or break a request. */
export function recordSecurityEvent(input: SecurityEventInput): void {
  scheduleBackgroundTask(() => saveEvent(input), `security:${input.type}`)
}
