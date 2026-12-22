/**
 * Lab rules that are shared by the API and the screens: critical results,
 * comparison with the previous result, turnaround time, single-price packages
 * and samples sent to an outside lab. Pure functions: no React, no Firestore.
 */
import type { LabOrder, LabResultRecord, LabResultRow, LabTestDefinition } from '@/lib/clinic-erp'

/* ------------------------------ Critical results ------------------------------ */

/** Filled rows that are far outside the normal range. */
export function criticalLabRows(rows: LabResultRow[] | null | undefined): LabResultRow[] {
  return (Array.isArray(rows) ? rows : []).filter(
    (r) => r && String(r.value ?? '').trim() !== '' && (r.critical === true || r.flag === 'critical'),
  )
}

/* ------------------------------ Previous result ------------------------------- */

export interface PreviousLabValue {
  value: string
  unit: string
  /** YYYY-MM-DD */
  date: string
  /** Direction from the previous value to the current one; null when not comparable. */
  trend: 'up' | 'down' | 'same' | null
}

export const labParameterKey = (name: unknown) => String(name ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
const unitKey = (unit: unknown) => String(unit ?? '').trim().toLowerCase().replace(/\s+/g, '')
const number = (value: unknown) => {
  const raw = String(value ?? '').replace(/,/g, '').trim()
  return /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : null
}

/**
 * The patient's last approved value for each parameter before this order.
 * Values in a different unit are left out: comparing them would mislead.
 */
export function previousLabValues(
  order: Pick<LabOrder, 'id' | 'patientId' | 'createdAt'> | null | undefined,
  rows: LabResultRow[],
  results: LabResultRecord[],
  orders: Pick<LabOrder, 'id' | 'patientId' | 'orderDate' | 'createdAt'>[],
): Record<string, PreviousLabValue> {
  const out: Record<string, PreviousLabValue> = {}
  if (!order?.patientId) return out
  const orderById = new Map(orders.map((o) => [o.id, o]))
  const past = results
    .filter((r) => r.approvedAt && r.orderId !== order.id && r.patientId === order.patientId && r.resultType !== 'radiology')
    .map((r) => ({ r, past: orderById.get(r.orderId) }))
    .filter((x) => x.past && String(x.past.createdAt || '') < String(order.createdAt || ''))
    .sort((a, b) => String(b.past!.createdAt).localeCompare(String(a.past!.createdAt)))
  for (const row of rows) {
    const key = labParameterKey(row.parameter)
    if (!key || out[key]) continue
    for (const { r, past: old } of past) {
      const match = (r.rows || []).find((x) => labParameterKey(x.parameter) === key && String(x.value ?? '').trim())
      if (!match) continue
      if (unitKey(match.unit) !== unitKey(row.unit)) break
      const before = number(match.value)
      const now = number(row.value)
      out[key] = {
        value: String(match.value).trim(),
        unit: match.unit || '',
        date: old!.orderDate || String(r.approvedAt).slice(0, 10),
        trend: before === null || now === null ? null : now > before ? 'up' : now < before ? 'down' : 'same',
      }
      break
    }
  }
  return out
}

/* ------------------------------ Turnaround time ------------------------------- */

/** "4 ساعات", "يومين", "24-48 hours" to minutes; 0 when it can't be read. */
export function parseLabDuration(value: unknown): number {
  const raw = String(value ?? '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .toLowerCase()
    .trim()
  if (!raw) return 0
  const nums = (raw.match(/\d+(?:\.\d+)?/g) || []).map(Number)
  const amount = nums.length ? Math.max(...nums) : null
  const units: [RegExp, RegExp, number][] = [
    [/دقيق|دقائق|دقايق|min/, /دقيقتين|دقيقتان/, 1],
    [/ساع|hour|hr/, /ساعتين|ساعتان/, 60],
    [/يوم|أيام|ايام|day/, /يومين|يومان/, 1440],
    [/أسبوع|اسبوع|أسابيع|اسابيع|week/, /أسبوعين|اسبوعين|أسبوعان/, 10080],
  ]
  for (const [any, dual, minutes] of units) {
    if (!any.test(raw)) continue
    const count = amount ?? (dual.test(raw) ? 2 : 1)
    return Math.round((count + (/نص|half/.test(raw) ? 0.5 : 0)) * minutes)
  }
  // A bare number was always meant as hours in the catalog.
  return amount ? Math.round(amount * 60) : 0
}

export interface LabTiming {
  dueAt: number
  /** Minutes until it is due; negative when late. */
  minutesLeft: number
  late: boolean
}

function sampleTime(order: LabOrder): number {
  const collected = (order.transitionHistory || []).find((h) => h.toStatus === 'sample_collected' || h.toStatus === 'in_analysis')
  return Date.parse(order.sampleCompletedAt || collected?.at || '')
}

/** When a performed order's result is due: sample time plus its slowest test. Null when nothing is due. */
export function labOrderTiming(
  order: LabOrder,
  tests: Pick<LabTestDefinition, 'id' | 'expectedDuration'>[],
  now: number = Date.now(),
): LabTiming | null {
  if (order.status !== 'in_analysis' && order.status !== 'ready_for_review') return null
  const start = sampleTime(order)
  if (!Number.isFinite(start)) return null
  const minutes = Math.max(
    0,
    ...(order.tests || []).map((t) => parseLabDuration(tests.find((x) => x.id === t.testId)?.expectedDuration)),
  )
  if (!minutes) return null
  const dueAt = start + minutes * 60_000
  const minutesLeft = Math.round((dueAt - now) / 60_000)
  return { dueAt, minutesLeft, late: minutesLeft < 0 }
}

/** Average minutes from sample to first approval; null with no finished orders. */
export function averageLabTurnaround(orders: LabOrder[], results: LabResultRecord[]): number | null {
  const byOrder = new Map(orders.map((o) => [o.id, o]))
  const spans = results.flatMap((r) => {
    const order = byOrder.get(r.orderId)
    const done = Date.parse(r.firstApprovedAt || r.approvedAt || '')
    const start = order ? sampleTime(order) : NaN
    return Number.isFinite(done) && Number.isFinite(start) && done > start ? [(done - start) / 60_000] : []
  })
  return spans.length ? Math.round(spans.reduce((a, b) => a + b, 0) / spans.length) : null
}

export function formatLabMinutes(minutes: number, isRtl: boolean): string {
  const m = Math.abs(Math.round(minutes))
  if (m < 60) return isRtl ? `${m} دقيقة` : `${m} min`
  if (m < 1440) {
    const h = Math.round((m / 60) * 10) / 10
    return isRtl ? `${h} ساعة` : `${h} h`
  }
  const d = Math.round((m / 1440) * 10) / 10
  return isRtl ? `${d} يوم` : `${d} d`
}

/* ------------------------------ Test packages --------------------------------- */

export const isLabPackage = (t: Pick<LabTestDefinition, 'packageTestIds'> | null | undefined) =>
  Boolean(t && Array.isArray(t.packageTestIds) && t.packageTestIds.length)

/** Splits an amount over weights to the piastre; the last share takes the rounding. */
export function splitAmount(total: number, weights: number[]): number[] {
  const cents = Math.round(Math.max(0, total) * 100)
  const sum = weights.reduce((a, b) => a + Math.max(0, b), 0)
  let left = cents
  return weights.map((w, i) => {
    const share = i === weights.length - 1
      ? left
      : Math.min(left, Math.floor(sum > 0 ? (cents * Math.max(0, w)) / sum : cents / weights.length))
    left -= share
    return share / 100
  })
}

type OrderTest = LabOrder['tests'][number]

/**
 * Replaces a booked package with its tests, so samples, supplies and results
 * work per test. The tests' prices add up to exactly the package price.
 */
export function expandLabPackage(item: OrderTest, pack: LabTestDefinition, components: LabTestDefinition[]): OrderTest[] {
  if (!components.length) return [item]
  const price = Math.max(0, Number(item.price) || 0)
  const discount = Math.min(price, Math.max(0, Number(item.discountAmount) || 0))
  const prices = splitAmount(price, components.map((c) => Number(c.price) || 0))
  const discounts = splitAmount(discount, prices)
  return components.map((c, i) => ({
    testId: c.id,
    testName: c.name,
    testCode: c.code,
    price: prices[i],
    ...(discounts[i] > 0 ? { discountAmount: discounts[i] } : {}),
    sampleType: c.sampleType,
    ...(c.prepInstructions ? { prepInstructions: c.prepInstructions } : {}),
    packageId: pack.id,
    packageName: pack.name,
  }))
}

/* ------------------------------ Outside labs ---------------------------------- */

export interface LabPartner {
  id: string
  clinicId: string
  name: string
  phone?: string
  isActive?: boolean
}

/** What the lab owes each outside lab for samples that were not settled yet. */
export function labPartnerBalances(orders: LabOrder[], partners: LabPartner[]) {
  const names = new Map(partners.map((p) => [p.id, p]))
  for (const o of orders) {
    const r = o.referral
    if (r && !names.has(r.partnerId)) names.set(r.partnerId, { id: r.partnerId, clinicId: o.clinicId, name: r.partnerName })
  }
  return Array.from(names.values()).map((partner) => {
    const mine = orders.filter((o) => o.referral?.partnerId === partner.id && o.status !== 'cancelled')
    const unpaid = mine.filter((o) => !o.referral!.paidAt)
    return {
      partner,
      orders: mine,
      unpaid,
      waiting: mine.filter((o) => !o.referral!.receivedAt).length,
      due: Math.round(unpaid.reduce((s, o) => s + (Number(o.referral!.cost) || 0), 0) * 100) / 100,
      paid: Math.round(mine.reduce((s, o) => s + (o.referral!.paidAt ? Number(o.referral!.cost) || 0 : 0), 0) * 100) / 100,
    }
  })
}
