/**
 * Visit bill = consultation (after its own discount) + internal services the
 * doctor or reception added during the visit (each with an optional discount)
 * - an optional discount on the whole invoice.
 *
 * Shared by the reception board, the doctor panel and the server so the amount
 * shown, collected and reported is always the same number.
 */

export type InternalServiceDef = {
  id: string
  name: string
  nameEn?: string
  price: number
  isActive?: boolean
}

export type ExtraServiceLine = {
  id: string
  serviceId?: string | null
  name: string
  price: number
  discountAmount: number
  addedBy?: string | null
  addedAt?: string | null
}

export type InvoiceDiscount = {
  type: 'fixed' | 'percentage'
  value: number
  amount: number
}

export type AppointmentBill = {
  consultationGross: number
  consultationDiscount: number
  consultationNet: number
  extras: ExtraServiceLine[]
  extrasGross: number
  extrasDiscount: number
  subtotal: number
  invoiceDiscount: InvoiceDiscount | null
  grossTotal: number
  discountTotal: number
  netTotal: number
}

const money = (value: unknown): number => {
  const n = Number(value)
  return Number.isFinite(n) ? Math.round(Math.max(0, n) * 100) / 100 : 0
}

export function normalizeInternalServices(raw: unknown): InternalServiceDef[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((s: any, i: number) => ({
      id: String(s?.id || `svc_${i + 1}`).slice(0, 64),
      name: String(s?.name || '').trim().slice(0, 120),
      nameEn: s?.nameEn ? String(s.nameEn).trim().slice(0, 120) : undefined,
      price: money(s?.price),
      isActive: s?.isActive !== false,
    }))
    .filter((s) => s.name)
    .slice(0, 100)
}

export function normalizeExtraLines(raw: unknown): ExtraServiceLine[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((l: any, i: number) => {
      const price = money(l?.price)
      return {
        id: String(l?.id || `x_${i + 1}`).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || `x_${i + 1}`,
        serviceId: l?.serviceId ? String(l.serviceId).slice(0, 64) : null,
        name: String(l?.name || '').trim().slice(0, 120),
        price,
        discountAmount: Math.min(price, money(l?.discountAmount)),
        addedBy: l?.addedBy ? String(l.addedBy).slice(0, 40) : null,
        addedAt: l?.addedAt ? String(l.addedAt).slice(0, 40) : null,
      }
    })
    .filter((l) => l.name)
    .slice(0, 50)
}

export function computeInvoiceDiscountAmount(
  discount: { type?: string; value?: unknown } | null | undefined,
  subtotal: number,
): number {
  if (!discount) return 0
  const value = money(discount.value)
  if (!value) return 0
  const amount = discount.type === 'percentage' ? (subtotal * Math.min(100, value)) / 100 : value
  return money(Math.min(subtotal, amount))
}

export function computeAppointmentBill(appt: Record<string, any> | null | undefined): AppointmentBill {
  const a = appt || {}
  const consultationNet = money(a.servicePrice)
  const consultationGross = Math.max(consultationNet, money(a.originalPrice ?? a.servicePrice))
  const consultationDiscount = money(consultationGross - consultationNet)
  const extras = normalizeExtraLines(a.extraServices)
  const extrasGross = money(extras.reduce((s, l) => s + l.price, 0))
  const extrasDiscount = money(extras.reduce((s, l) => s + l.discountAmount, 0))
  const subtotal = money(consultationNet + extrasGross - extrasDiscount)
  const invoiceDiscountAmount = computeInvoiceDiscountAmount(a.invoiceDiscount, subtotal)
  const invoiceDiscount: InvoiceDiscount | null = invoiceDiscountAmount > 0
    ? {
        type: a.invoiceDiscount?.type === 'percentage' ? 'percentage' : 'fixed',
        value: money(a.invoiceDiscount?.value),
        amount: invoiceDiscountAmount,
      }
    : null
  const grossTotal = money(consultationGross + extrasGross)
  const discountTotal = money(consultationDiscount + extrasDiscount + invoiceDiscountAmount)
  return {
    consultationGross,
    consultationDiscount,
    consultationNet,
    extras,
    extrasGross,
    extrasDiscount,
    subtotal,
    invoiceDiscount,
    grossTotal,
    discountTotal,
    netTotal: money(subtotal - invoiceDiscountAmount),
  }
}

/** True when the visit has anything beyond the plain consultation price. */
export function hasExtendedBill(appt: Record<string, any> | null | undefined): boolean {
  return normalizeExtraLines(appt?.extraServices).length > 0 || Boolean(appt?.invoiceDiscount && Number(appt.invoiceDiscount.value) > 0)
}

/** Fields written on the appointment after the bill changed. */
export function billFields(bill: AppointmentBill): Record<string, unknown> {
  return {
    extraServices: bill.extras,
    invoiceDiscount: bill.invoiceDiscount,
    extrasTotal: money(bill.extrasGross - bill.extrasDiscount),
    grossTotal: bill.grossTotal,
    discountTotal: bill.discountTotal,
    netTotal: bill.netTotal,
  }
}
