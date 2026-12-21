'use client'

import { useMemo } from 'react'
import { CalendarDays } from 'lucide-react'
import type { UnifiedTimelinePoint } from '@/lib/financial-reporting'
import { SectionCard, formatMoney } from './FinanceUi'

const EN_WEEKDAY: Record<string, string> = {
  'السبت': 'Sat', 'الأحد': 'Sun', 'الاثنين': 'Mon', 'الثلاثاء': 'Tue', 'الأربعاء': 'Wed', 'الخميس': 'Thu', 'الجمعة': 'Fri',
}

/** Day-by-day journal: what was earned, collected and spent each day, with a running cash balance. */
export function DailyLedger({ timeline, isRtl }: { timeline: UnifiedTimelinePoint[]; isRtl: boolean }) {
  const ar = (a: string, e: string) => (isRtl ? a : e)
  const rows = useMemo(() => {
    const sorted = [...timeline].sort((a, b) => a.date.localeCompare(b.date))
    const out: Array<UnifiedTimelinePoint & { running: number }> = []
    sorted.reduce((balance, pt) => {
      const running = Number((balance + pt.netCashFlow).toFixed(2))
      out.push({ ...pt, running })
      return running
    }, 0)
    return out.reverse()
  }, [timeline])

  const totals = useMemo(
    () =>
      timeline.reduce(
        (acc, pt) => ({
          count: acc.count + pt.count,
          revenue: acc.revenue + pt.revenue,
          collected: acc.collected + pt.collected,
          refunded: acc.refunded + pt.refunded,
          expenses: acc.expenses + pt.operatingExpenses,
          suppliers: acc.suppliers + pt.purchasePayments,
          net: acc.net + pt.netCashFlow,
        }),
        { count: 0, revenue: 0, collected: 0, refunded: 0, expenses: 0, suppliers: 0, net: 0 },
      ),
    [timeline],
  )

  const best = rows.reduce<(typeof rows)[number] | null>((b, r) => (!b || r.collected > b.collected ? r : b), null)

  return (
    <SectionCard
      title={ar('اليومية — حركة كل يوم', 'Daily journal')}
      subtitle={ar('الإيراد والتحصيل والمصروفات يوم بيوم مع رصيد الخزنة التراكمي', 'Revenue, collections and spending per day with a running cash balance')}
      icon={<CalendarDays className="w-4 h-4" />}
      actions={best && best.collected > 0 ? (
        <span className="text-[0.6875rem] font-bold px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
          {ar('أعلى يوم تحصيل:', 'Best collection day:')} <span dir="ltr" className="font-mono">{best.date}</span> • {formatMoney(best.collected, isRtl)}
        </span>
      ) : undefined}
    >
      {rows.length === 0 ? (
        <p className="text-xs text-muted-foreground text-center py-8">{ar('مفيش حركة مالية في الفترة دي', 'No financial activity in this period')}</p>
      ) : (
        <div className="overflow-x-auto -mx-4 sm:-mx-5">
          <table className="w-full text-xs text-start min-w-[760px]">
            <thead className="bg-secondary/60 text-muted-foreground">
              <tr>
                <th className="p-2.5 ps-4 sm:ps-5 text-start">{ar('اليوم', 'Day')}</th>
                <th className="p-2.5 text-center">{ar('زيارات', 'Visits')}</th>
                <th className="p-2.5 text-start">{ar('الإيراد', 'Revenue')}</th>
                <th className="p-2.5 text-start">{ar('المحصّل', 'Collected')}</th>
                <th className="p-2.5 text-start">{ar('مرتجع', 'Refunds')}</th>
                <th className="p-2.5 text-start">{ar('مصروفات', 'Expenses')}</th>
                <th className="p-2.5 text-start">{ar('موردين', 'Suppliers')}</th>
                <th className="p-2.5 text-start">{ar('صافي اليوم', 'Day net')}</th>
                <th className="p-2.5 pe-4 sm:pe-5 text-start">{ar('الرصيد التراكمي', 'Running balance')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border tabular-nums">
              {rows.map((r) => (
                <tr key={r.key} className="hover:bg-secondary/40 transition-colors">
                  <td className="p-2.5 ps-4 sm:ps-5">
                    <span className="font-bold text-foreground">{isRtl ? r.weekday : EN_WEEKDAY[r.weekday] || r.weekday}</span>
                    <span dir="ltr" className="block font-mono text-[0.625rem] text-muted-foreground">{r.date}</span>
                  </td>
                  <td className="p-2.5 text-center font-bold">{r.count}</td>
                  <td className="p-2.5 font-bold">{formatMoney(r.revenue, isRtl)}</td>
                  <td className="p-2.5 font-bold text-emerald-600">{formatMoney(r.collected, isRtl)}</td>
                  <td className="p-2.5 text-rose-600">{r.refunded ? formatMoney(r.refunded, isRtl) : '—'}</td>
                  <td className="p-2.5 text-rose-600">{r.operatingExpenses ? formatMoney(r.operatingExpenses, isRtl) : '—'}</td>
                  <td className="p-2.5 text-rose-600">{r.purchasePayments ? formatMoney(r.purchasePayments, isRtl) : '—'}</td>
                  <td className={`p-2.5 font-black ${r.netCashFlow >= 0 ? 'text-sky-600' : 'text-rose-600'}`}>{formatMoney(r.netCashFlow, isRtl)}</td>
                  <td className={`p-2.5 pe-4 sm:pe-5 font-black ${r.running >= 0 ? 'text-foreground' : 'text-rose-600'}`}>{formatMoney(r.running, isRtl)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-secondary/40 font-black tabular-nums border-t-2 border-border">
              <tr>
                <td className="p-2.5 ps-4 sm:ps-5">{ar('الإجمالي', 'Total')}</td>
                <td className="p-2.5 text-center">{totals.count}</td>
                <td className="p-2.5">{formatMoney(totals.revenue, isRtl)}</td>
                <td className="p-2.5 text-emerald-600">{formatMoney(totals.collected, isRtl)}</td>
                <td className="p-2.5 text-rose-600">{formatMoney(totals.refunded, isRtl)}</td>
                <td className="p-2.5 text-rose-600">{formatMoney(totals.expenses, isRtl)}</td>
                <td className="p-2.5 text-rose-600">{formatMoney(totals.suppliers, isRtl)}</td>
                <td className={`p-2.5 ${totals.net >= 0 ? 'text-sky-600' : 'text-rose-600'}`}>{formatMoney(totals.net, isRtl)}</td>
                <td className="p-2.5 pe-4 sm:pe-5" />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </SectionCard>
  )
}
