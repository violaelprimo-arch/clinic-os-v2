/**
 * Doctor-side payment gate.
 *
 * The doctor cannot call in a patient whose visit fee is not collected. The
 * call instead asks reception "did this patient pay?" (appointment.paymentCheck).
 * Reception answers paid (payment is recorded, the patient goes in if the room
 * is free) or not paid (the patient is skipped).
 */
export type PaymentCheckStatus = 'pending' | 'paid' | 'unpaid'

export interface PaymentCheck {
  status: PaymentCheckStatus
  requestedAt: string
  requestedBy: string
  answeredAt?: string | null
  answeredBy?: string | null
}

export function appointmentFee(appt: Record<string, any> | null | undefined): number {
  if (!appt) return 0
  const raw = appt.servicePrice ?? appt.price ?? appt.amount ?? 0
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** True when the visit has a fee and reception has not recorded it as paid. */
export function needsPaymentCheck(appt: Record<string, any> | null | undefined): boolean {
  if (!appt) return false
  if (String(appt.paymentStatus || '') === 'paid') return false
  return appointmentFee(appt) > 0
}

export function isPaymentCheckPending(appt: Record<string, any> | null | undefined): boolean {
  return Boolean(appt && appt.paymentCheck && appt.paymentCheck.status === 'pending')
}

export function buildPendingPaymentCheck(nowIso: string, requestedBy: string): PaymentCheck {
  return { status: 'pending', requestedAt: nowIso, requestedBy: requestedBy || 'doctor', answeredAt: null, answeredBy: null }
}

export function answerPaymentCheck(
  previous: Partial<PaymentCheck> | null | undefined,
  answer: 'paid' | 'unpaid',
  nowIso: string,
  answeredBy: string,
): PaymentCheck {
  return {
    status: answer,
    requestedAt: String(previous?.requestedAt || nowIso),
    requestedBy: String(previous?.requestedBy || 'doctor'),
    answeredAt: nowIso,
    answeredBy: answeredBy || 'reception',
  }
}
