import { resolveAppointmentFinancials } from '@/lib/financial-reporting'

export type ShiftMetrics = {
  cash: number
  instapay: number
  wallet: number
  card: number
  totalCollected: number
  totalDue: number
  refunds: number
  expensesNum: number
  netCashHandover: number
  grossRevenue: number
  totalCount: number
  completedCount: number
  waitingCount: number
  cancelledCount: number
}

/** Cash-drawer totals for one day (and branch) of appointments. */
export function computeShiftMetrics(appointments: Array<Record<string, any>>, pettyExpenses: number): ShiftMetrics {
  const m = {
    cash: 0, instapay: 0, wallet: 0, card: 0, totalCollected: 0, totalDue: 0, refunds: 0,
    completedCount: 0, waitingCount: 0, cancelledCount: 0,
  }
  for (const a of appointments) {
    const fin = resolveAppointmentFinancials(a)
    if (fin.isRefunded) m.refunds += fin.refundAmt
    if (a.status === 'cancelled') {
      m.cancelledCount++
      continue
    }
    if (a.status === 'completed') m.completedCount++
    if (a.status === 'waiting' || a.status === 'in_progress') m.waitingCount++
    m.totalCollected += fin.paidAmt
    m.totalDue += fin.dueAmt
    const method = String(a.paymentMethod || 'cash').toLowerCase()
    if (method === 'instapay') m.instapay += fin.paidAmt
    else if (method === 'wallet' || method === 'vodafone_cash') m.wallet += fin.paidAmt
    else if (method === 'visa' || method === 'card' || method === 'pos') m.card += fin.paidAmt
    else m.cash += fin.paidAmt
  }
  const expensesNum = Math.max(0, Number(pettyExpenses) || 0)
  const round = (v: number) => Math.round(v * 100) / 100
  return {
    cash: round(m.cash),
    instapay: round(m.instapay),
    wallet: round(m.wallet),
    card: round(m.card),
    totalCollected: round(m.totalCollected),
    totalDue: round(m.totalDue),
    refunds: round(m.refunds),
    expensesNum: round(expensesNum),
    netCashHandover: round(Math.max(0, m.cash - expensesNum)),
    grossRevenue: round(m.totalCollected),
    totalCount: appointments.length,
    completedCount: m.completedCount,
    waitingCount: m.waitingCount,
    cancelledCount: m.cancelledCount,
  }
}

const n = (v: number) => Number(v || 0).toLocaleString('en-US')

/** WhatsApp text sent to the doctor's personal number when the drawer is closed. */
export function buildShiftWhatsAppMessage(p: {
  clinicName: string
  branchName: string
  date: string
  time: string
  staffName: string
  metrics: ShiftMetrics
  expenseNotes?: string
  closingNotes?: string
}): string {
  const m = p.metrics
  return [
    '📊 *تقفيل الخزينة وإغلاق اليوم*',
    `🏥 *${p.clinicName || 'العيادة'}*`,
    `🏢 الفرع: ${p.branchName}`,
    `📅 ${p.date} • ${p.time}`,
    `👤 مسؤول الوردية: ${p.staffName}`,
    '──────────────',
    `👥 الكشوفات: ${m.totalCount} • خلصت ${m.completedCount} • منتظرين ${m.waitingCount} • ملغية ${m.cancelledCount}`,
    '──────────────',
    `💵 كاش في الدرج: *${n(m.cash)} ج.م*`,
    `📱 إنستاباي: *${n(m.instapay)} ج.م*`,
    `👛 محافظ إلكترونية: *${n(m.wallet)} ج.م*`,
    `💳 فيزا / POS: *${n(m.card)} ج.م*`,
    `💸 مصروفات ونثريات: *${n(m.expensesNum)} ج.م*`,
    ...(m.refunds > 0 ? [`↩️ مبالغ اترجعت لمرضى: ${n(m.refunds)} ج.م`] : []),
    '──────────────',
    `🟢 *صافي الكاش المطلوب تسليمه: ${n(m.netCashHandover)} ج.م*`,
    `💰 إجمالي دخل اليوم: *${n(m.grossRevenue)} ج.م*`,
    ...(m.totalDue > 0 ? [`⚠️ مبالغ لسه متحصلتش: ${n(m.totalDue)} ج.م`] : []),
    ...(p.expenseNotes ? [`📝 المصروفات: ${p.expenseNotes}`] : []),
    ...(p.closingNotes ? [`📌 ملاحظات: ${p.closingNotes}`] : []),
    '──────────────',
    'الحجز لليوم اتقفل، والحجوزات الجديدة هتروح لليوم اللي بعده. ✓',
  ].join('\n')
}
