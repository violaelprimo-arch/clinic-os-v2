import type {
  ExpenseCategory,
  ExpenseRecord,
  InventoryItem,
  LabOrder,
  PurchaseRecord,
} from './clinic-erp'

export type FinancePeriodPreset =
  | 'today'
  | 'yesterday'
  | 'last_7_days'
  | 'this_month'
  | 'prev_month'
  | 'custom'
  | 'all'

export interface UnifiedFinancialSummary {
  totalRevenue: number
  clinicRevenue: number
  labRevenue: number
  totalCollected: number
  clinicCollected: number
  labCollected: number
  totalRefunded: number
  receivablesDue: number
  clinicDue: number
  labDue: number
  totalDiscounts: number
  operatingExpensesTotal: number
  paidOperatingExpensesTotal: number
  totalPurchasesValue: number
  paidToSuppliersTotal: number
  supplierPayablesDue: number
  totalCashOutflows: number
  netCashFlow: number
  inventoryConsumptionCost: number
  remainingInventoryValue: number
  operatingProfit: number | null
  hasReliableCostRules: boolean
  operatingProfitNote: string
  appointmentsCount: number
  labOrdersCount: number
  activeExpensesCount: number
  purchasesCount: number
}

export interface UnifiedTimelinePoint {
  key: string
  date: string
  day: string
  weekday: string
  revenue: number
  collected: number
  refunded: number
  operatingExpenses: number
  purchasePayments: number
  totalOutflows: number
  netCashFlow: number
  count: number
}

export interface ExpenseCategorySummary {
  category: ExpenseCategory | string
  amount: number
  count: number
  pct: number
}

export interface BranchFinancialComparison {
  branchId: string
  branchName: string
  revenue: number
  collected: number
  refunded: number
  operatingExpenses: number
  purchasePayments: number
  totalOutflows: number
  netCashFlow: number
  count: number
}

export interface LegacyFinancialAudit {
  totalExpensesScanned: number
  missingExpenseDateCount: number
  missingBranchIdCount: number
  unlinkedPurchaseExpensesCount: number
  totalPurchasesScanned: number
  purchasesMissingDateCount: number
}

export type PaymentStatusKey = 'paid' | 'partial' | 'unpaid' | 'pending_verification' | 'refunded'

export interface FinancialInsights {
  /** Visits + lab orders that carry revenue in the period. */
  billableCount: number
  /** Average net revenue per billable visit / order. */
  averageTicket: number
  /** Collected ÷ revenue (0–100). */
  collectionRate: number
  /** Discounts ÷ (revenue + discounts) (0–100). */
  discountRate: number
  /** Visits that received any discount. */
  discountedCount: number
  /** Operating expenses ÷ revenue (0–100). */
  expenseRatio: number
  /** Net cash flow ÷ collected (can be negative). */
  cashMargin: number
  /** Days in the period that recorded revenue or cash movement. */
  activeDays: number
  /** Average daily collected cash over active days. */
  averageDailyCollected: number
}

export interface UnifiedFinancialReport {
  period: { from: string; to: string; branchId: string }
  summary: UnifiedFinancialSummary
  insights: FinancialInsights
  paymentStatus: Record<PaymentStatusKey, { count: number; amount: number }>
  labTests: Array<{ name: string; count: number; total: number }>
  timeline: UnifiedTimelinePoint[]
  weekly: Array<{ key: string; day: string; enDay: string; revenue: number; collected: number; count: number }>
  services: Array<{ name: string; count: number; total: number; pct: number; collected: number; discount: number; average: number }>
  topRevenueSources: Array<{ name: string; source: 'clinic' | 'lab'; count: number; total: number }>
  payments: Array<{ id: string; name: string; amount: number; count: number; pct: number; color: string }>
  expensesByCategory: ExpenseCategorySummary[]
  branchComparison: BranchFinancialComparison[]
  departmentComparison: {
    clinicRevenue: number
    clinicCollected: number
    labRevenue: number
    labCollected: number
    labExpenses: number
    labConsumptionCost: number
  }
  details: {
    expenses: ExpenseRecord[]
    purchases: PurchaseRecord[]
    labOrders: LabOrder[]
  }
  legacyAudit: LegacyFinancialAudit
}

const AR_DAYS_MAP: Record<string, string> = {
  Saturday: 'السبت',
  Sunday: 'الأحد',
  Monday: 'الاثنين',
  Tuesday: 'الثلاثاء',
  Wednesday: 'الأربعاء',
  Thursday: 'الخميس',
  Friday: 'الجمعة',
}

const WEEK_DAY_KEYS = [
  'Saturday',
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
]

export function toCairoYmd(input?: string | Date | number | null): string {
  if (!input) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())
  }
  if (typeof input === 'string') {
    const trimmed = input.trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed
    const d = new Date(trimmed)
    if (!isNaN(d.getTime())) {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d)
    }
    return ''
  }
  const d = new Date(input)
  if (isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d)
}

export function toCairoDateInfo(dateInput?: string | Date | number): {
  dateStr: string
  dayKey: string
  arDay: string
} {
  const dateStr = toCairoYmd(dateInput) || toCairoYmd()
  const [y, m, d] = dateStr.split('-').map(Number)
  const anchor = new Date(Date.UTC(y, m - 1, d, 12, 0, 0))
  const dayKey = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Cairo',
    weekday: 'long',
  }).format(anchor)
  return { dateStr, dayKey, arDay: AR_DAYS_MAP[dayKey] || dayKey }
}

export function getCairoPeriodRange(preset: Exclude<FinancePeriodPreset, 'custom'>): {
  from: string
  to: string
} {
  const today = toCairoYmd()
  if (preset === 'all') return { from: '', to: '' }
  if (preset === 'today') return { from: today, to: today }

  const [y, m, d] = today.split('-').map(Number)
  const anchor = new Date(Date.UTC(y, m - 1, d, 12, 0, 0))

  if (preset === 'yesterday') {
    anchor.setUTCDate(anchor.getUTCDate() - 1)
    const yest = anchor.toISOString().slice(0, 10)
    return { from: yest, to: yest }
  }
  if (preset === 'last_7_days') {
    anchor.setUTCDate(anchor.getUTCDate() - 6)
    return { from: anchor.toISOString().slice(0, 10), to: today }
  }
  if (preset === 'this_month') {
    const first = `${y}-${String(m).padStart(2, '0')}-01`
    return { from: first, to: today }
  }
  // prev_month
  const prevMonthEnd = new Date(Date.UTC(y, m - 1, 0, 12, 0, 0))
  const py = prevMonthEnd.getUTCFullYear()
  const pm = prevMonthEnd.getUTCMonth() + 1
  const pd = prevMonthEnd.getUTCDate()
  return {
    from: `${py}-${String(pm).padStart(2, '0')}-01`,
    to: `${py}-${String(pm).padStart(2, '0')}-${String(pd).padStart(2, '0')}`,
  }
}

/**
 * The period of the same length that ends the day before `from`, used to
 * compare a report with the one before it. Returns null for open ranges.
 */
export function getPreviousPeriodRange(from?: string | null, to?: string | null): { from: string; to: string } | null {
  const f = String(from || '').trim()
  const t = String(to || '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || !/^\d{4}-\d{2}-\d{2}$/.test(t) || t < f) return null
  const toUtc = (ymd: string) => {
    const [y, m, d] = ymd.split('-').map(Number)
    return Date.UTC(y, m - 1, d, 12, 0, 0)
  }
  const dayMs = 86_400_000
  const days = Math.round((toUtc(t) - toUtc(f)) / dayMs) + 1
  const prevTo = new Date(toUtc(f) - dayMs)
  const prevFrom = new Date(toUtc(f) - days * dayMs)
  return { from: prevFrom.toISOString().slice(0, 10), to: prevTo.toISOString().slice(0, 10) }
}

/** Percentage change from `previous` to `current`; null when there is no base to compare with. */
export function percentChange(current: number, previous: number): number | null {
  const c = Number(current) || 0
  const p = Number(previous) || 0
  if (p === 0) return c === 0 ? 0 : null
  return Math.round(((c - p) / Math.abs(p)) * 1000) / 10
}

export function matchesBranchFilter(recordBranchId: string | undefined | null, filterBranchId?: string | null): boolean {
  if (!filterBranchId || filterBranchId === 'all') return true
  const normalized = String(recordBranchId || '').trim()
  if (!normalized) return filterBranchId === 'main'
  return normalized === filterBranchId
}

export function resolveExpenseDateYmd(exp: Partial<ExpenseRecord> & Record<string, any>): string {
  if (exp.expenseDate && /^\d{4}-\d{2}-\d{2}$/.test(String(exp.expenseDate).trim())) {
    return String(exp.expenseDate).trim()
  }
  const fallbackTs = exp.recordedAt || exp.createdAt || exp.paidAt
  return fallbackTs ? toCairoYmd(fallbackTs) : ''
}

export function resolveExpensePaidDateYmd(exp: Partial<ExpenseRecord> & Record<string, any>): string {
  if (exp.paidDate && /^\d{4}-\d{2}-\d{2}$/.test(String(exp.paidDate).trim())) {
    return String(exp.paidDate).trim()
  }
  if (exp.paidAt) {
    const ymd = toCairoYmd(exp.paidAt)
    if (ymd) return ymd
  }
  return resolveExpenseDateYmd(exp)
}

export function resolvePurchaseDateYmd(purchase: Partial<PurchaseRecord> & Record<string, any>): string {
  if (purchase.purchaseDate && /^\d{4}-\d{2}-\d{2}$/.test(String(purchase.purchaseDate).trim())) {
    return String(purchase.purchaseDate).trim()
  }
  return purchase.createdAt ? toCairoYmd(purchase.createdAt) : ''
}

export interface ResolvedAppointmentFinancials {
  grossPrice: number
  discount: number
  netPrice: number
  paidAmt: number
  dueAmt: number
  refundAmt: number
  collectedBeforeRefund: number
  isRefunded: boolean
  isPendingVerification: boolean
  effectivePaymentStatus: 'paid' | 'partial' | 'pending_verification' | 'refunded' | 'unpaid'
  paymentBucket: 'cash' | 'instapay' | 'wallet' | 'card' | 'other'
}

export function resolvePaymentBucket(rawMethod?: string | null): 'cash' | 'instapay' | 'wallet' | 'card' | 'other' {
  const pm = String(rawMethod || 'cash').toLowerCase()
  if (pm.includes('insta')) return 'instapay'
  if (pm.includes('wallet') || pm.includes('vodafone')) return 'wallet'
  if (pm === 'card' || pm === 'visa' || pm.includes('master')) return 'card'
  if (pm.includes('cash')) return 'cash'
  return 'other'
}

/**
 * Authoritative financial evaluator for an appointment record.
 * - Completed exam status NEVER implies payment (`status === 'completed'` does not mark unpaid as paid).
 * - Supports explicit partial payments (`paymentStatus === 'partial'` or explicit `collectedAmount`/`paidAmount`).
 * - Respects discounts, free exams (price 0), and keeps pending_verification transfers out of collected revenue.
 */
export function resolveAppointmentFinancials(item: Record<string, any>): ResolvedAppointmentFinancials {
  // The doctor deleted this revenue entry from the finance report: the visit
  // stays, but it no longer adds to any revenue, collection or due total.
  if (item?.financeRemoved === true) {
    return {
      grossPrice: 0,
      discount: 0,
      netPrice: 0,
      paidAmt: 0,
      dueAmt: 0,
      refundAmt: 0,
      collectedBeforeRefund: 0,
      isRefunded: false,
      isPendingVerification: false,
      effectivePaymentStatus: 'paid',
      paymentBucket: resolvePaymentBucket(item.paymentMethod),
    }
  }
  const discount = Math.max(
    0,
    Number(item.discountTotal ?? item.discountApplied ?? item.discountAmount ?? item.discount?.amount ?? 0) ||
      (item.originalPrice !== undefined && item.netTotal !== undefined
        ? Math.max(0, Number(item.originalPrice) - Number(item.netTotal))
        : 0),
  )

  // grossTotal: consultation + internal services added during the visit
  // (src/lib/appointment-billing.ts), before any discount.
  const grossPrice = Math.max(
    0,
    Number(item.grossTotal ?? item.originalPrice ?? item.servicePrice ?? item.netTotal ?? 0) || 0,
  )

  let netPrice = 0
  if (item.netTotal !== undefined && item.netTotal !== null) {
    netPrice = Math.max(0, Number(item.netTotal) || 0)
  } else if (item.netPrice !== undefined && item.netPrice !== null) {
    netPrice = Math.max(0, Number(item.netPrice) || 0)
  } else if (item.servicePrice !== undefined && item.servicePrice !== null) {
    const sp = Math.max(0, Number(item.servicePrice) || 0)
    // Only subtract discount when originalPrice equals servicePrice (discount not yet subtracted from servicePrice)
    netPrice =
      item.originalPrice !== undefined && Number(item.originalPrice) === sp && discount > 0
        ? Math.max(0, sp - discount)
        : sp
  } else {
    netPrice = Math.max(0, grossPrice - discount)
  }
  netPrice = Number(netPrice.toFixed(2))

  const rawPaymentStatus = String(item.paymentStatus || 'unpaid').toLowerCase()
  const isRefunded = rawPaymentStatus === 'refunded' || item.status === 'refunded'
  const isPendingVerification = !isRefunded && rawPaymentStatus === 'pending_verification'

  const hasExplicitPaid =
    (item.collectedAmount !== undefined && item.collectedAmount !== null) ||
    (item.paidAmount !== undefined && item.paidAmount !== null)
  const explicitPaidRaw = hasExplicitPaid
    ? Number(item.collectedAmount ?? item.paidAmount ?? 0)
    : undefined
  const explicitPaid =
    explicitPaidRaw !== undefined && Number.isFinite(explicitPaidRaw)
      ? Math.min(netPrice, Math.max(0, Number(explicitPaidRaw.toFixed(2))))
      : undefined

  if (isRefunded) {
    const refundAmt = Number(
      Math.max(0, Number(item.refundAmount ?? explicitPaid ?? netPrice) || 0).toFixed(2),
    )
    const collectedBeforeRefund = Number(
      Math.max(refundAmt, Number(explicitPaid ?? refundAmt) || 0).toFixed(2),
    )
    return {
      grossPrice,
      discount,
      netPrice,
      paidAmt: 0,
      dueAmt: 0,
      refundAmt,
      collectedBeforeRefund,
      isRefunded: true,
      isPendingVerification: false,
      effectivePaymentStatus: 'refunded',
      paymentBucket: resolvePaymentBucket(item.paymentMethod),
    }
  }

  let paidAmt = 0
  if (rawPaymentStatus === 'paid') {
    paidAmt = explicitPaid !== undefined ? explicitPaid : netPrice
  } else if (rawPaymentStatus === 'partial') {
    paidAmt = explicitPaid !== undefined ? explicitPaid : 0
  } else {
    // 'unpaid', 'pending', 'pending_verification' -> never counted as collected cash
    paidAmt = 0
  }
  paidAmt = Number(Math.min(netPrice, Math.max(0, paidAmt)).toFixed(2))
  const dueAmt = Number(Math.max(0, netPrice - paidAmt).toFixed(2))

  const effectivePaymentStatus: ResolvedAppointmentFinancials['effectivePaymentStatus'] =
    netPrice === 0
      ? 'paid'
      : isPendingVerification
      ? 'pending_verification'
      : dueAmt === 0 && paidAmt > 0
      ? 'paid'
      : paidAmt > 0
      ? 'partial'
      : 'unpaid'

  return {
    grossPrice,
    discount,
    netPrice,
    paidAmt,
    dueAmt,
    refundAmt: 0,
    collectedBeforeRefund: paidAmt,
    isRefunded: false,
    isPendingVerification,
    effectivePaymentStatus,
    paymentBucket: resolvePaymentBucket(item.paymentMethod),
  }
}

export function buildUnifiedFinancialReport(params: {
  appointments: any[]
  expenses: ExpenseRecord[]
  purchases: PurchaseRecord[]
  inventoryItems?: InventoryItem[]
  labOrders?: LabOrder[]
  branches?: Array<{ id: string; name?: string; isMain?: boolean }>
  fromDate?: string | null
  toDate?: string | null
  branchId?: string | null
}): UnifiedFinancialReport {
  const from = String(params.fromDate || '').trim()
  const to = String(params.toDate || '').trim()
  const branchId = String(params.branchId || 'all').trim() || 'all'
  const branchNameMap = new Map<string, string>()
  branchNameMap.set('main', 'الفرع الرئيسي')
  for (const b of params.branches || []) {
    if (b?.id) branchNameMap.set(b.id, b.name || b.id)
  }

  const inRange = (ymd: string): boolean => {
    if (!ymd) return !from && !to
    if (from && ymd < from) return false
    if (to && ymd > to) return false
    return true
  }

  // Legacy Audit
  const legacyAudit: LegacyFinancialAudit = {
    totalExpensesScanned: params.expenses.length,
    missingExpenseDateCount: params.expenses.filter((e) => !e.expenseDate).length,
    missingBranchIdCount: params.expenses.filter((e) => !e.branchId).length,
    unlinkedPurchaseExpensesCount: params.expenses.filter(
      (e) => e.sourceType === 'purchase' && !e.sourceId,
    ).length,
    totalPurchasesScanned: params.purchases.length,
    purchasesMissingDateCount: params.purchases.filter((p: any) => !p.purchaseDate && !p.createdAt).length,
  }

  // 1. Appointments scoped by branch (keep all non-cancelled so refund events on later dates are never lost)
  // Revenue rows the doctor deleted from the finance report (financeRemoved) stay as visits only.
  const branchScopedAppts = (params.appointments || []).filter((a) =>
    a?.financeRemoved !== true && matchesBranchFilter(a.branch_id || a.branchId, branchId),
  )
  const filteredAppts = branchScopedAppts.filter((a) => {
    const ymd = toCairoYmd(a.date || a.createdAt)
    return inRange(ymd)
  })

  // 2. Active Expenses scoped by branch; separate accrual date vs actual payment date
  const branchActiveExpenses = (params.expenses || []).filter(
    (e) => e.status !== 'cancelled' && matchesBranchFilter(e.branchId, branchId),
  )
  const filteredExpenses = branchActiveExpenses.filter((e) => {
    const expYmd = resolveExpenseDateYmd(e)
    const paidYmd = e.isPaid !== false ? resolveExpensePaidDateYmd(e) : ''
    return inRange(expYmd) || (Boolean(paidYmd) && inRange(paidYmd))
  })

  // 3. Purchases scoped by branch and purchaseDate (exclude cancelled / returned)
  const branchActivePurchases = (params.purchases || []).filter(
    (p) => p.status !== 'cancelled' && p.status !== 'returned' && matchesBranchFilter(p.branchId, branchId),
  )
  const filteredPurchases = branchActivePurchases.filter((p) => {
    const ymd = resolvePurchaseDateYmd(p)
    return inRange(ymd)
  })

  // 4. Lab Orders scoped by branch (keep orderDate matches OR refund/payment events inside period)
  const branchActiveLabOrders = (params.labOrders || []).filter(
    (o) => o.status !== 'cancelled' && matchesBranchFilter(o.branchId, branchId),
  )
  const filteredLabOrders = branchActiveLabOrders.filter((o) => {
    const ymd = toCairoYmd(o.orderDate || o.createdAt)
    return inRange(ymd)
  })

  // Aggregate Clinic Appointments
  let clinicRevenue = 0
  let clinicCollected = 0
  let clinicDue = 0
  let clinicRefunded = 0
  let totalDiscounts = 0

  const servicesMap: Record<string, { count: number; total: number; collected: number; discount: number }> = {}
  const paymentStatus: Record<PaymentStatusKey, { count: number; amount: number }> = {
    paid: { count: 0, amount: 0 },
    partial: { count: 0, amount: 0 },
    unpaid: { count: 0, amount: 0 },
    pending_verification: { count: 0, amount: 0 },
    refunded: { count: 0, amount: 0 },
  }
  let discountedCount = 0
  const paymentMethodsMap: Record<string, { amount: number; count: number }> = {
    cash: { amount: 0, count: 0 },
    instapay: { amount: 0, count: 0 },
    wallet: { amount: 0, count: 0 },
    card: { amount: 0, count: 0 },
    other: { amount: 0, count: 0 },
  }
  const weeklyMap: Record<string, { revenue: number; collected: number; count: number }> = {}
  for (const k of WEEK_DAY_KEYS) weeklyMap[k] = { revenue: 0, collected: 0, count: 0 }

  const timelineMap: Record<string, UnifiedTimelinePoint> = {}
  const branchMap: Record<string, BranchFinancialComparison> = {}

  const ensureTimeline = (ymd: string) => {
    if (!ymd) return null
    if (!timelineMap[ymd]) {
      const info = toCairoDateInfo(ymd)
      timelineMap[ymd] = {
        key: ymd,
        date: ymd,
        day: ymd,
        weekday: info.arDay,
        revenue: 0,
        collected: 0,
        refunded: 0,
        operatingExpenses: 0,
        purchasePayments: 0,
        totalOutflows: 0,
        netCashFlow: 0,
        count: 0,
      }
    }
    return timelineMap[ymd]
  }

  const ensureBranch = (rawBranchId?: string | null) => {
    const bId = String(rawBranchId || '').trim() || 'main'
    if (!branchMap[bId]) {
      branchMap[bId] = {
        branchId: bId,
        branchName: branchNameMap.get(bId) || bId,
        revenue: 0,
        collected: 0,
        refunded: 0,
        operatingExpenses: 0,
        purchasePayments: 0,
        totalOutflows: 0,
        netCashFlow: 0,
        count: 0,
      }
    }
    return branchMap[bId]
  }

  const includedLabOrderIdsFromAppts = new Set<string>()
  for (const item of branchScopedAppts) {
    if (item.status === 'cancelled') continue
    if (Array.isArray(item.includedLabOrderIds)) {
      for (const lid of item.includedLabOrderIds) includedLabOrderIdsFromAppts.add(String(lid))
    }

    const fin = resolveAppointmentFinancials(item)
    const bookingYmd = toCairoYmd(item.date || item.createdAt)
    const bookingInPeriod = inRange(bookingYmd)
    const br = ensureBranch(item.branch_id || item.branchId)

    if (bookingInPeriod) {
      totalDiscounts += fin.discount
      const info = toCairoDateInfo(bookingYmd)
      const tl = ensureTimeline(info.dateStr)

      clinicRevenue += fin.netPrice
      if (tl) {
        tl.revenue += fin.netPrice
        tl.count += 1
      }
      br.revenue += fin.netPrice
      br.count += 1
      if (weeklyMap[info.dayKey]) {
        weeklyMap[info.dayKey].revenue += fin.netPrice
        weeklyMap[info.dayKey].count += 1
      }

      const cashInOnBooking = fin.isRefunded ? fin.collectedBeforeRefund : fin.paidAmt
      if (cashInOnBooking > 0) {
        clinicCollected += cashInOnBooking
        if (tl) tl.collected += cashInOnBooking
        br.collected += cashInOnBooking
        if (weeklyMap[info.dayKey]) weeklyMap[info.dayKey].collected += cashInOnBooking

        paymentMethodsMap[fin.paymentBucket].amount += cashInOnBooking
        paymentMethodsMap[fin.paymentBucket].count += 1
      }

      if (!fin.isRefunded && fin.dueAmt > 0) {
        clinicDue += fin.dueAmt
      }

      const sName = String(item.serviceName || 'كشف طبي').trim()
      if (!servicesMap[sName]) servicesMap[sName] = { count: 0, total: 0, collected: 0, discount: 0 }
      servicesMap[sName].count += 1
      servicesMap[sName].discount += fin.discount
      if (!fin.isRefunded) {
        servicesMap[sName].total += fin.netPrice
        servicesMap[sName].collected += fin.paidAmt
      }
      if (fin.discount > 0) discountedCount += 1

      const ps = paymentStatus[fin.effectivePaymentStatus]
      ps.count += 1
      ps.amount += fin.effectivePaymentStatus === 'refunded'
        ? fin.refundAmt
        : fin.effectivePaymentStatus === 'paid'
        ? fin.paidAmt
        : fin.dueAmt
    }

    // Record refund in the ACTUAL refund date, even if booking happened on an earlier day
    if (fin.isRefunded && fin.refundAmt > 0) {
      const refundYmd = toCairoYmd(item.refundedAt || item.updatedAt || item.date || item.createdAt)
      if (inRange(refundYmd)) {
        clinicRefunded += fin.refundAmt
        const rTl = ensureTimeline(refundYmd)
        if (rTl) rTl.refunded += fin.refundAmt
        br.refunded += fin.refundAmt
      }
    }
  }

  // Aggregate Lab Orders: only skip revenue/collected if explicitly billed inside clinic appointment
  let labRevenue = 0
  let labCollected = 0
  let labDue = 0
  let labRefunded = 0
  let inventoryConsumptionCost = 0
  let missingLabCostRules = false
  const labTestsRevenueMap: Record<string, { count: number; total: number }> = {}

  for (const order of branchActiveLabOrders) {
    const orderYmd = toCairoYmd(order.orderDate || order.createdAt)
    const orderInPeriod = inRange(orderYmd)
    const billedTogether = Boolean(
      order.billedWithAppointment === true ||
        includedLabOrderIdsFromAppts.has(String(order.id)),
    )
    const orderTotal = Math.max(0, Number(order.totalPrice) || 0)
    const orderPaid = Math.max(0, Number(order.paidAmount) || 0)
    const orderDue =
      order.dueAmount !== undefined && order.dueAmount !== null
        ? Math.max(0, Number(order.dueAmount) || 0)
        : Math.max(0, orderTotal - orderPaid)
    const isOrderRefunded = order.paymentStatus === 'refunded'
    const br = ensureBranch(order.branchId)

    if (orderInPeriod) {
      const orderSupplyCost = Number(order.suppliesConsumptionCost) || 0
      inventoryConsumptionCost += orderSupplyCost
      if (
        ['in_analysis', 'ready_for_review', 'approved', 'delivered'].includes(order.status) &&
        order.suppliesConsumed !== true &&
        orderSupplyCost <= 0
      ) {
        missingLabCostRules = true
      }

      if (!billedTogether) {
        const tl = ensureTimeline(orderYmd)
        labRevenue += orderTotal
        br.revenue += orderTotal
        if (tl) {
          tl.revenue += orderTotal
          tl.count += 1
        }

        const hasPaymentHistory = Array.isArray(order.paymentHistory) && order.paymentHistory.length > 0
        if (!hasPaymentHistory) {
          const collectedInOrder = isOrderRefunded
            ? Math.max(0, Number(order.refundAmount ?? orderPaid ?? orderTotal))
            : orderPaid
          if (collectedInOrder > 0) {
            labCollected += collectedInOrder
            br.collected += collectedInOrder
            if (tl) tl.collected += collectedInOrder
          }
        }
        if (!isOrderRefunded) {
          labDue += orderDue
        }
      }

      for (const t of order.tests || []) {
        const tName = String(t.testName || 'تحليل معمل').trim()
        if (!labTestsRevenueMap[tName]) labTestsRevenueMap[tName] = { count: 0, total: 0 }
        labTestsRevenueMap[tName].count += 1
        labTestsRevenueMap[tName].total += Number(t.price) || 0
      }
    }

    // Track split-date lab paymentHistory entries inside the requested period
    if (!billedTogether && Array.isArray(order.paymentHistory) && order.paymentHistory.length > 0) {
      for (const payEntry of order.paymentHistory) {
        const pYmd = toCairoYmd(payEntry.paidDate || payEntry.paidAt)
        if (!inRange(pYmd)) continue
        const pAmt = Math.max(0, Number(payEntry.amount) || 0)
        if (pAmt <= 0) continue
        const pTl = ensureTimeline(pYmd)
        if (payEntry.isRefund) {
          labRefunded += pAmt
          if (pTl) pTl.refunded += pAmt
          br.refunded += pAmt
        } else {
          labCollected += pAmt
          if (pTl) pTl.collected += pAmt
          br.collected += pAmt
        }
      }
    } else if (!billedTogether && isOrderRefunded) {
      const refYmd = toCairoYmd(order.refundedAt || order.updatedAt || order.orderDate || order.createdAt)
      const refAmt = Math.max(0, Number(order.refundAmount ?? orderPaid ?? orderTotal))
      if (refAmt > 0 && inRange(refYmd)) {
        labRefunded += refAmt
        const rTl = ensureTimeline(refYmd)
        if (rTl) rTl.refunded += refAmt
        br.refunded += refAmt
      }
    }
  }

  // Aggregate Operating Expenses (accrued vs paid) & Purchase Payments (strictly NO double-counting!)
  let operatingExpensesTotal = 0
  let paidOperatingExpensesTotal = 0
  let labExpenses = 0
  let linkedPurchaseExpensesTotal = 0
  const expenseCategoriesMap: Record<string, { amount: number; count: number }> = {}
  const activePurchaseExpenseIds = new Set<string>()
  const activePurchaseSourceIds = new Set<string>()

  for (const exp of filteredExpenses) {
    const amt = Math.max(0, Number(exp.amount) || 0)
    const expYmd = resolveExpenseDateYmd(exp)
    const paidYmd = resolveExpensePaidDateYmd(exp)
    const expInPeriod = inRange(expYmd)
    const paidInPeriod = exp.isPaid !== false && inRange(paidYmd)
    const br = ensureBranch(exp.branchId)

    if (exp.sourceType === 'purchase') {
      activePurchaseExpenseIds.add(String(exp.id))
      if (exp.sourceId) activePurchaseSourceIds.add(String(exp.sourceId))
      if (paidInPeriod && amt > 0) {
        linkedPurchaseExpensesTotal += amt
        const tl = ensureTimeline(paidYmd)
        if (tl) tl.purchasePayments += amt
        br.purchasePayments += amt
      }
    } else {
      if (expInPeriod) {
        operatingExpensesTotal += amt
        if (exp.department === 'lab') {
          labExpenses += amt
        }
        const cat = String(exp.category || 'other')
        if (!expenseCategoriesMap[cat]) expenseCategoriesMap[cat] = { amount: 0, count: 0 }
        expenseCategoriesMap[cat].amount += amt
        expenseCategoriesMap[cat].count += 1
      }
      if (paidInPeriod && amt > 0) {
        paidOperatingExpensesTotal += amt
        const tl = ensureTimeline(paidYmd)
        if (tl) tl.operatingExpenses += amt
        br.operatingExpenses += amt
      }
    }

    if (exp.sourceType === 'purchase' && paidInPeriod) {
      const cat = String(exp.category || 'purchases')
      if (!expenseCategoriesMap[cat]) expenseCategoriesMap[cat] = { amount: 0, count: 0 }
      expenseCategoriesMap[cat].amount += amt
      expenseCategoriesMap[cat].count += 1
    }
  }

  // Also include purchase expense IDs from outside date window so legacy purchases with an out-of-window expense are never re-counted
  for (const exp of branchActiveExpenses) {
    if (exp.sourceType === 'purchase') {
      activePurchaseExpenseIds.add(String(exp.id))
      if (exp.sourceId) activePurchaseSourceIds.add(String(exp.sourceId))
    }
  }

  // Aggregate Purchases: use actual paidAmount from purchase records ONLY when no linked expense exists
  let totalPurchasesValue = 0
  let paidFromUnlinkedPurchases = 0
  let supplierPayablesDue = 0

  for (const p of filteredPurchases) {
    const total = Math.max(0, Number(p.totalAmount) || 0)
    const due = Math.max(0, Number(p.dueAmount) || 0)
    totalPurchasesValue += total
    supplierPayablesDue += due
  }

  for (const p of branchActivePurchases) {
    const paid = Math.max(0, Number(p.paidAmount) || 0)
    const hasLinkedExpense = Boolean(
      (p.expenseId && activePurchaseExpenseIds.has(String(p.expenseId))) ||
        activePurchaseSourceIds.has(String(p.id)) ||
        (Array.isArray(p.paymentHistory) &&
          p.paymentHistory.some((h) => h.expenseId && activePurchaseExpenseIds.has(String(h.expenseId)))),
    )
    if (!hasLinkedExpense && paid > 0) {
      const paidYmd = toCairoYmd(p.paidAt || p.purchaseDate || p.createdAt)
      if (inRange(paidYmd)) {
        paidFromUnlinkedPurchases += paid
        const tl = ensureTimeline(paidYmd)
        const br = ensureBranch(p.branchId)
        if (tl) tl.purchasePayments += paid
        br.purchasePayments += paid
      }
    }
  }

  const paidToSuppliersTotal = Number((linkedPurchaseExpensesTotal + paidFromUnlinkedPurchases).toFixed(2))
  const totalCashOutflows = Number((paidOperatingExpensesTotal + paidToSuppliersTotal).toFixed(2))
  const totalRevenue = Number((clinicRevenue + labRevenue).toFixed(2))
  const totalCollected = Number((clinicCollected + labCollected).toFixed(2))
  const totalRefunded = Number((clinicRefunded + labRefunded).toFixed(2))
  const receivablesDue = Number((clinicDue + labDue).toFixed(2))
  const netCashFlow = Number((totalCollected - totalRefunded - totalCashOutflows).toFixed(2))

  // Remaining inventory value (asset on hand, not operating loss)
  const activeInventory = (params.inventoryItems || []).filter((i) => i.status !== 'inactive')
  const remainingInventoryValue = Number(
    activeInventory
      .reduce((sum, i) => sum + Math.max(0, Number(i.quantity || 0)) * Math.max(0, Number(i.lastPurchasePrice || 0)), 0)
      .toFixed(2),
  )
  const hasMissingInventoryUnitCosts = activeInventory.some(
    (i) => Number(i.quantity || 0) > 0 && Number(i.lastPurchasePrice || 0) <= 0,
  )

  const hasReliableCostRules =
    !missingLabCostRules &&
    !hasMissingInventoryUnitCosts &&
    (inventoryConsumptionCost > 0 || filteredLabOrders.length === 0)
  const operatingProfit = hasReliableCostRules
    ? Number((totalRevenue - totalRefunded - operatingExpensesTotal - inventoryConsumptionCost).toFixed(2))
    : null

  // Finalize timeline netCashFlow (exact sum == summary.netCashFlow)
  const timeline = Object.values(timelineMap)
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((pt) => {
      const totalOutflows = Number((pt.operatingExpenses + pt.purchasePayments).toFixed(2))
      return {
        ...pt,
        totalOutflows,
        netCashFlow: Number((pt.collected - pt.refunded - totalOutflows).toFixed(2)),
      }
    })

  // Finalize branch comparison (exact sum == summary.netCashFlow)
  const branchComparison = Object.values(branchMap).map((b) => {
    const totalOutflows = Number((b.operatingExpenses + b.purchasePayments).toFixed(2))
    return {
      ...b,
      totalOutflows,
      netCashFlow: Number((b.collected - b.refunded - totalOutflows).toFixed(2)),
    }
  })

  const totalApptsCount = filteredAppts.filter((a) => a.status !== 'cancelled').length || 1
  const services = Object.entries(servicesMap)
    .map(([name, data]) => ({
      name,
      count: data.count,
      total: Number(data.total.toFixed(2)),
      pct: Math.round((data.count / totalApptsCount) * 100),
      collected: Number(data.collected.toFixed(2)),
      discount: Number(data.discount.toFixed(2)),
      average: data.count > 0 ? Number((data.total / data.count).toFixed(2)) : 0,
    }))
    .sort((a, b) => b.total - a.total)

  const topRevenueSources = [
    ...Object.entries(servicesMap).map(([name, d]) => ({ name, source: 'clinic' as const, count: d.count, total: Number(d.total.toFixed(2)) })),
    ...Object.entries(labTestsRevenueMap).map(([name, d]) => ({ name, source: 'lab' as const, count: d.count, total: Number(d.total.toFixed(2)) })),
  ]
    .sort((a, b) => b.total - a.total)
    .slice(0, 10)

  const totalPaidDenominator = clinicCollected || 1
  const payments = [
    { id: 'cash', name: 'كاش بالعيادة', amount: paymentMethodsMap.cash.amount, count: paymentMethodsMap.cash.count, pct: Math.round((paymentMethodsMap.cash.amount / totalPaidDenominator) * 100), color: 'bg-emerald-500' },
    { id: 'instapay', name: 'إنستاباي (InstaPay)', amount: paymentMethodsMap.instapay.amount, count: paymentMethodsMap.instapay.count, pct: Math.round((paymentMethodsMap.instapay.amount / totalPaidDenominator) * 100), color: 'bg-purple-600' },
    { id: 'wallet', name: 'محافظ إلكترونية', amount: paymentMethodsMap.wallet.amount, count: paymentMethodsMap.wallet.count, pct: Math.round((paymentMethodsMap.wallet.amount / totalPaidDenominator) * 100), color: 'bg-amber-500' },
    { id: 'card', name: 'بطاقة بنكية', amount: paymentMethodsMap.card.amount, count: paymentMethodsMap.card.count, pct: Math.round((paymentMethodsMap.card.amount / totalPaidDenominator) * 100), color: 'bg-blue-600' },
    { id: 'other', name: 'طرق دفع أخرى', amount: paymentMethodsMap.other.amount, count: paymentMethodsMap.other.count, pct: Math.round((paymentMethodsMap.other.amount / totalPaidDenominator) * 100), color: 'bg-slate-500' },
  ].filter((p) => p.amount > 0 || p.count > 0)

  const totalExpCatDenominator = (operatingExpensesTotal + paidToSuppliersTotal) || 1
  const expensesByCategory: ExpenseCategorySummary[] = Object.entries(expenseCategoriesMap)
    .map(([category, d]) => ({
      category,
      amount: Number(d.amount.toFixed(2)),
      count: d.count,
      pct: Math.round((d.amount / totalExpCatDenominator) * 100),
    }))
    .sort((a, b) => b.amount - a.amount)

  const weekly = WEEK_DAY_KEYS.map((k) => ({
    key: k,
    day: AR_DAYS_MAP[k] || k,
    enDay: k,
    revenue: weeklyMap[k].revenue,
    collected: weeklyMap[k].collected,
    count: weeklyMap[k].count,
  }))

  const round1 = (n: number) => Math.round(n * 10) / 10
  const appointmentsCount = filteredAppts.filter((a) => a.status !== 'cancelled').length
  const unbundledLabOrders = filteredLabOrders.filter(
    (o) => !(o.billedWithAppointment === true || includedLabOrderIdsFromAppts.has(String(o.id))),
  ).length
  const billableCount = appointmentsCount + unbundledLabOrders
  const activeDays = timeline.filter((pt) => pt.revenue > 0 || pt.collected > 0 || pt.totalOutflows > 0).length
  const insights: FinancialInsights = {
    billableCount,
    averageTicket: billableCount > 0 ? Number((totalRevenue / billableCount).toFixed(2)) : 0,
    collectionRate: totalRevenue > 0 ? Math.min(100, round1((totalCollected / totalRevenue) * 100)) : 0,
    discountRate: totalRevenue + totalDiscounts > 0 ? round1((totalDiscounts / (totalRevenue + totalDiscounts)) * 100) : 0,
    discountedCount,
    expenseRatio: totalRevenue > 0 ? round1((operatingExpensesTotal / totalRevenue) * 100) : 0,
    cashMargin: totalCollected > 0 ? round1((netCashFlow / totalCollected) * 100) : 0,
    activeDays,
    averageDailyCollected: activeDays > 0 ? Number(((totalCollected - totalRefunded) / activeDays).toFixed(2)) : 0,
  }
  for (const key of Object.keys(paymentStatus) as PaymentStatusKey[]) {
    paymentStatus[key].amount = Number(paymentStatus[key].amount.toFixed(2))
  }
  const labTests = Object.entries(labTestsRevenueMap)
    .map(([name, d]) => ({ name, count: d.count, total: Number(d.total.toFixed(2)) }))
    .sort((a, b) => b.total - a.total)

  return {
    period: { from, to, branchId },
    insights,
    paymentStatus,
    labTests,
    summary: {
      totalRevenue,
      clinicRevenue: Number(clinicRevenue.toFixed(2)),
      labRevenue: Number(labRevenue.toFixed(2)),
      totalCollected,
      clinicCollected: Number(clinicCollected.toFixed(2)),
      labCollected: Number(labCollected.toFixed(2)),
      totalRefunded,
      receivablesDue,
      clinicDue: Number(clinicDue.toFixed(2)),
      labDue: Number(labDue.toFixed(2)),
      totalDiscounts: Number(totalDiscounts.toFixed(2)),
      operatingExpensesTotal: Number(operatingExpensesTotal.toFixed(2)),
      paidOperatingExpensesTotal: Number(paidOperatingExpensesTotal.toFixed(2)),
      totalPurchasesValue: Number(totalPurchasesValue.toFixed(2)),
      paidToSuppliersTotal,
      supplierPayablesDue: Number(supplierPayablesDue.toFixed(2)),
      totalCashOutflows,
      netCashFlow,
      inventoryConsumptionCost: Number(inventoryConsumptionCost.toFixed(2)),
      remainingInventoryValue,
      operatingProfit,
      hasReliableCostRules,
      operatingProfitNote: hasReliableCostRules
        ? 'الربح التشغيلي = الإيرادات المعترف بها − المرتجعات − المصروفات التشغيلية − تكلفة المستلزمات المستهلكة فعليًا.'
        : 'المتاح حاليًا هو صافي الحركة النقدية لأن تكلفة الاستهلاك الفعلي لبعض طلبات المعمل أو المخزون غير مكتملة.',
      appointmentsCount,
      labOrdersCount: filteredLabOrders.length,
      activeExpensesCount: filteredExpenses.filter((e) => e.sourceType !== 'purchase' && inRange(resolveExpenseDateYmd(e))).length,
      purchasesCount: filteredPurchases.length,
    },
    timeline,
    weekly,
    services,
    topRevenueSources,
    payments,
    expensesByCategory,
    branchComparison,
    departmentComparison: {
      clinicRevenue: Number(clinicRevenue.toFixed(2)),
      clinicCollected: Number(clinicCollected.toFixed(2)),
      labRevenue: Number(labRevenue.toFixed(2)),
      labCollected: Number(labCollected.toFixed(2)),
      labExpenses: Number(labExpenses.toFixed(2)),
      labConsumptionCost: Number(inventoryConsumptionCost.toFixed(2)),
    },
    details: {
      expenses: filteredExpenses.filter((e) => e.sourceType !== 'purchase'),
      purchases: filteredPurchases,
      labOrders: filteredLabOrders,
    },
    legacyAudit,
  }
}
