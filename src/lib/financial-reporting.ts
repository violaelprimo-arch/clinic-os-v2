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

export interface UnifiedFinancialReport {
  period: { from: string; to: string; branchId: string }
  summary: UnifiedFinancialSummary
  timeline: UnifiedTimelinePoint[]
  weekly: Array<{ key: string; day: string; enDay: string; revenue: number; collected: number; count: number }>
  services: Array<{ name: string; count: number; total: number; pct: number }>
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
  const fallbackTs = exp.paidAt || exp.recordedAt || exp.createdAt
  return fallbackTs ? toCairoYmd(fallbackTs) : ''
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

  // 1. Filter Appointments
  const filteredAppts = (params.appointments || []).filter((a) => {
    if (!matchesBranchFilter(a.branch_id || a.branchId, branchId)) return false
    const ymd = toCairoYmd(a.date || a.createdAt)
    return inRange(ymd)
  })

  // 2. Filter Active Expenses
  const filteredExpenses = (params.expenses || []).filter((e) => {
    if (e.status === 'cancelled') return false
    if (!matchesBranchFilter(e.branchId, branchId)) return false
    const ymd = resolveExpenseDateYmd(e)
    return inRange(ymd)
  })

  // 3. Filter Purchases (exclude cancelled / returned)
  const filteredPurchases = (params.purchases || []).filter((p) => {
    if (p.status === 'cancelled' || p.status === 'returned') return false
    if (!matchesBranchFilter(p.branchId, branchId)) return false
    const ymd = toCairoYmd((p as any).purchaseDate || p.createdAt)
    return inRange(ymd)
  })

  // 4. Filter Lab Orders (exclude cancelled)
  const filteredLabOrders = (params.labOrders || []).filter((o) => {
    if (o.status === 'cancelled') return false
    if (!matchesBranchFilter(o.branchId, branchId)) return false
    const ymd = toCairoYmd(o.orderDate || o.createdAt)
    return inRange(ymd)
  })

  // Aggregate Clinic Appointments
  let clinicRevenue = 0
  let clinicCollected = 0
  let clinicDue = 0
  let clinicRefunded = 0
  let totalDiscounts = 0

  const servicesMap: Record<string, { count: number; total: number }> = {}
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
        operatingExpenses: 0,
        purchasePayments: 0,
        totalOutflows: 0,
        netCashFlow: 0,
        count: 0,
      }
    }
    return branchMap[bId]
  }

  for (const item of filteredAppts) {
    if (item.status === 'cancelled') continue
    const price = Number(item.netTotal ?? item.servicePrice) || 0
    const discount = Number(item.discountApplied) || 0
    totalDiscounts += discount

    const isRefunded = item.paymentStatus === 'refunded' || item.status === 'refunded'
    const isPaid = !isRefunded && (item.paymentStatus === 'paid' || item.status === 'completed')
    const paidAmt = isPaid ? price : Number(item.paidAmount || 0)

    const info = toCairoDateInfo(item.date || item.createdAt)
    const tl = ensureTimeline(info.dateStr)
    const br = ensureBranch(item.branch_id || item.branchId)

    if (isRefunded) {
      clinicRefunded += price
    } else {
      clinicRevenue += price
      if (tl) {
        tl.revenue += price
        tl.count += 1
      }
      br.revenue += price
      br.count += 1
      if (weeklyMap[info.dayKey]) {
        weeklyMap[info.dayKey].revenue += price
        weeklyMap[info.dayKey].count += 1
      }
    }

    if (isPaid && paidAmt > 0) {
      clinicCollected += paidAmt
      if (tl) tl.collected += paidAmt
      br.collected += paidAmt
      if (weeklyMap[info.dayKey]) weeklyMap[info.dayKey].collected += paidAmt

      const pm = String(item.paymentMethod || 'cash').toLowerCase()
      const bucket =
        pm === 'instapay'
          ? 'instapay'
          : pm === 'wallet' || pm === 'vodafone_cash'
          ? 'wallet'
          : pm === 'card' || pm === 'visa'
          ? 'card'
          : pm === 'cash'
          ? 'cash'
          : 'other'
      paymentMethodsMap[bucket].amount += paidAmt
      paymentMethodsMap[bucket].count += 1
    } else if (!isRefunded) {
      clinicDue += Math.max(0, price - paidAmt)
    }

    const sName = String(item.serviceName || 'كشف طبي').trim()
    if (!servicesMap[sName]) servicesMap[sName] = { count: 0, total: 0 }
    servicesMap[sName].count += 1
    if (!isRefunded) servicesMap[sName].total += price
  }

  // Aggregate Lab Orders (skip orders already counted in a linked clinic appointment if billed together)
  const apptIdSet = new Set(filteredAppts.map((a) => String(a.id)))
  let labRevenue = 0
  let labCollected = 0
  let labDue = 0
  let labRefunded = 0
  let inventoryConsumptionCost = 0
  const labTestsRevenueMap: Record<string, { count: number; total: number }> = {}

  for (const order of filteredLabOrders) {
    const linkedAlreadyCounted = Boolean(order.appointmentId && apptIdSet.has(String(order.appointmentId)))
    const orderTotal = Number(order.totalPrice) || 0
    const orderPaid = Number(order.paidAmount) || 0
    const orderDue = Number(order.dueAmount) || 0
    const isOrderRefunded = order.paymentStatus === 'refunded'

    inventoryConsumptionCost += Number(order.suppliesConsumptionCost) || 0

    if (!linkedAlreadyCounted) {
      const ymd = toCairoYmd(order.orderDate || order.createdAt)
      const tl = ensureTimeline(ymd)
      const br = ensureBranch(order.branchId)

      if (isOrderRefunded) {
        labRefunded += orderPaid || orderTotal
      } else {
        labRevenue += orderTotal
        labCollected += orderPaid
        labDue += orderDue
        if (tl) {
          tl.revenue += orderTotal
          tl.collected += orderPaid
          tl.count += 1
        }
        br.revenue += orderTotal
        br.collected += orderPaid
      }
    }

    for (const t of order.tests || []) {
      const tName = String(t.testName || 'تحليل معمل').trim()
      if (!labTestsRevenueMap[tName]) labTestsRevenueMap[tName] = { count: 0, total: 0 }
      labTestsRevenueMap[tName].count += 1
      labTestsRevenueMap[tName].total += Number(t.price) || 0
    }
  }

  // Aggregate Operating Expenses & Purchase Payments (strictly NO double-counting!)
  let operatingExpensesTotal = 0
  let paidOperatingExpensesTotal = 0
  let labExpenses = 0
  let linkedPurchaseExpensesTotal = 0
  const expenseCategoriesMap: Record<string, { amount: number; count: number }> = {}

  for (const exp of filteredExpenses) {
    const amt = Math.max(0, Number(exp.amount) || 0)
    const ymd = resolveExpenseDateYmd(exp)
    const tl = ensureTimeline(ymd)
    const br = ensureBranch(exp.branchId)
    const isPaidExp = (exp as any).isPaid !== false

    if (exp.sourceType === 'purchase') {
      // Tracked separately via purchases or linked purchase expense so never counted twice
      linkedPurchaseExpensesTotal += amt
      if (tl) tl.purchasePayments += amt
      br.purchasePayments += amt
    } else {
      operatingExpensesTotal += amt
      if (isPaidExp) {
        paidOperatingExpensesTotal += amt
        if (tl) tl.operatingExpenses += amt
        br.operatingExpenses += amt
      }
      if (exp.department === 'lab') {
        labExpenses += amt
      }
    }

    const cat = String(exp.category || 'other')
    if (!expenseCategoriesMap[cat]) expenseCategoriesMap[cat] = { amount: 0, count: 0 }
    expenseCategoriesMap[cat].amount += amt
    expenseCategoriesMap[cat].count += 1
  }

  // Aggregate Purchases: use actual paidAmount from purchase records if no linked expense was recorded,
  // or reconcile so purchase payments are NEVER counted twice!
  let totalPurchasesValue = 0
  let paidFromUnlinkedPurchases = 0
  let supplierPayablesDue = 0

  for (const p of filteredPurchases) {
    const total = Math.max(0, Number(p.totalAmount) || 0)
    const paid = Math.max(0, Number(p.paidAmount) || 0)
    const due = Math.max(0, Number(p.dueAmount) || 0)
    totalPurchasesValue += total
    supplierPayablesDue += due

    // If purchase doesn't have an active linked expense in filteredExpenses, count its paidAmount once
    const hasLinkedExpense = Boolean(
      p.expenseId && filteredExpenses.some((e) => e.id === p.expenseId),
    )
    if (!hasLinkedExpense && paid > 0) {
      paidFromUnlinkedPurchases += paid
      const ymd = toCairoYmd((p as any).purchaseDate || p.createdAt)
      const tl = ensureTimeline(ymd)
      const br = ensureBranch(p.branchId)
      if (tl) tl.purchasePayments += paid
      br.purchasePayments += paid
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
  const remainingInventoryValue = Number(
    (params.inventoryItems || [])
      .filter((i) => i.status !== 'inactive')
      .reduce((sum, i) => sum + Math.max(0, Number(i.quantity || 0)) * Math.max(0, Number(i.lastPurchasePrice || 0)), 0)
      .toFixed(2),
  )

  const hasReliableCostRules = inventoryConsumptionCost > 0 || filteredLabOrders.length === 0
  const operatingProfit = hasReliableCostRules
    ? Number((totalRevenue - totalRefunded - operatingExpensesTotal - inventoryConsumptionCost).toFixed(2))
    : null

  // Finalize timeline netCashFlow
  const timeline = Object.values(timelineMap)
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((pt) => {
      const totalOutflows = Number((pt.operatingExpenses + pt.purchasePayments).toFixed(2))
      return {
        ...pt,
        totalOutflows,
        netCashFlow: Number((pt.collected - totalOutflows).toFixed(2)),
      }
    })

  // Finalize branch comparison
  const branchComparison = Object.values(branchMap).map((b) => {
    const totalOutflows = Number((b.operatingExpenses + b.purchasePayments).toFixed(2))
    return {
      ...b,
      totalOutflows,
      netCashFlow: Number((b.collected - totalOutflows).toFixed(2)),
    }
  })

  const totalApptsCount = filteredAppts.filter((a) => a.status !== 'cancelled').length || 1
  const services = Object.entries(servicesMap)
    .map(([name, data]) => ({
      name,
      count: data.count,
      total: Number(data.total.toFixed(2)),
      pct: Math.round((data.count / totalApptsCount) * 100),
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

  return {
    period: { from, to, branchId },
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
        : 'المتاح حاليًا هو صافي الحركة النقدية لأن تكلفة الاستهلاك الفعلي لبعض طلبات المعمل غير مكتملة.',
      appointmentsCount: filteredAppts.filter((a) => a.status !== 'cancelled').length,
      labOrdersCount: filteredLabOrders.length,
      activeExpensesCount: filteredExpenses.length,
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
      expenses: filteredExpenses,
      purchases: filteredPurchases,
      labOrders: filteredLabOrders,
    },
    legacyAudit,
  }
}
