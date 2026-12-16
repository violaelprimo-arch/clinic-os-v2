/**
 * Pure helpers for editing / removing financial entries from the finance
 * report (revenue rows come from appointments).
 */

export const FINANCE_PAYMENT_METHODS = ['cash', 'instapay', 'wallet', 'card', 'bank_transfer', 'other'] as const

export interface RevenueEditInput {
  netPrice: number
  paidAmount: number
  paymentMethod?: string
}

/**
 * Field patch for an appointment whose revenue the doctor corrects.
 * The edited amounts become the source of truth: the old discount is folded
 * into the new net price so resolveAppointmentFinancials reads it back as is.
 */
export function buildRevenueEditPatch(
  current: Record<string, any>,
  input: RevenueEditInput,
  actor: string,
  nowIso: string,
): Record<string, any> {
  const net = Number(input.netPrice)
  const paid = Number(input.paidAmount)
  if (!Number.isFinite(net) || net < 0 || net > 10_000_000) throw new Error('INVALID_AMOUNT')
  if (!Number.isFinite(paid) || paid < 0 || paid > net) throw new Error('INVALID_PAID_AMOUNT')
  const netPrice = Number(net.toFixed(2))
  const paidAmount = Number(paid.toFixed(2))
  const paymentStatus = netPrice === 0 || paidAmount >= netPrice ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid'
  const method = input.paymentMethod && (FINANCE_PAYMENT_METHODS as readonly string[]).includes(input.paymentMethod)
    ? input.paymentMethod
    : current.paymentMethod || 'cash'

  const history = Array.isArray(current.financeEditHistory) ? current.financeEditHistory.slice(-19) : []
  history.push({
    editedAt: nowIso,
    editedBy: actor,
    before: {
      netTotal: current.netTotal ?? current.servicePrice ?? null,
      paidAmount: current.collectedAmount ?? current.paidAmount ?? null,
      paymentStatus: current.paymentStatus ?? null,
      paymentMethod: current.paymentMethod ?? null,
    },
  })

  return {
    originalPrice: netPrice,
    servicePrice: netPrice,
    netTotal: netPrice,
    discount: null,
    discountAmount: 0,
    discountApplied: 0,
    paidAmount,
    collectedAmount: paidAmount,
    paymentStatus,
    paymentMethod: method,
    financeEditHistory: history,
    updatedAt: nowIso,
  }
}

/** Revenue rows the doctor removed stay as visits but leave every financial total. */
export function isFinanceRemoved(item: Record<string, any> | null | undefined): boolean {
  return Boolean(item && item.financeRemoved === true)
}
