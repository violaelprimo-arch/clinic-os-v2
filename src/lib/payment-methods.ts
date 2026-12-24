import { isClinicFeatureEnabled } from './feature-flags'

/** Whether the clinic may take this payment method. Cash is always allowed. */
export function isPaymentMethodAllowed(clinic: unknown, method: unknown): boolean {
  return !method || method === 'cash' || isClinicFeatureEnabled(clinic, 'onlinePayment')
}

export const CASH_ONLY_ERROR = 'باقة العيادة بتقبل الدفع كاش فقط'
