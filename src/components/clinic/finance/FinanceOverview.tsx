'use client'

import {
  Banknote, Wallet, TrendingUp, Clock3, Receipt, Scale, Percent, Users,
  CalendarDays, FlaskConical, Tag, PiggyBank, CreditCard, Layers,
} from 'lucide-react'
import type {
  FinancialInsights,
  UnifiedFinancialReport,
  UnifiedFinancialSummary,
} from '@/lib/financial-reporting'
import { BarList, KpiTile, SectionCard, StatementRow, formatCount, formatMoney, formatPercent, type FinanceTone } from './FinanceUi'

export interface FinancePreviousPeriod {
  period: { from: string; to: string }
  summary: UnifiedFinancialSummary
  insights: FinancialInsights
}

export type FinanceTabId = 'overview' | 'revenues' | 'daily' | 'expenses' | 'purchases' | 'lab' | 'branches'

const PAYMENT_LABELS: Record<string, { ar: string; en: string; tone: FinanceTone }> = {
  cash: { ar: 'كاش', en: 'Cash', tone: 'emerald' },
  instapay: { ar: 'إنستاباي', en: 'InstaPay', tone: 'violet' },
  wallet: { ar: 'محفظة إلكترونية', en: 'E-wallet', tone: 'amber' },
  card: { ar: 'بطاقة بنكية', en: 'Bank card', tone: 'sky' },
  other: { ar: 'طرق أخرى', en: 'Other methods', tone: 'slate' },
}

export function FinanceOverview({
  report,
  previous,
  loading,
  isRtl,
  labEnabled,
  tDynamic,
  expenseCategoryLabel,
  onOpenTab,
  chart,
}: {
  report: UnifiedFinancialReport | null
  previous: FinancePreviousPeriod | null
  loading: boolean
  isRtl: boolean
  labEnabled: boolean
  tDynamic: (s: string) => string
  expenseCategoryLabel: (category: string) => string
  onOpenTab: (tab: FinanceTabId) => void
  chart?: React.ReactNode
}) {
  const s = report?.summary
  const ins = report?.insights
  const p = previous?.summary
  const pi = previous?.insights
  const showSkeleton = loading && !report
  const ar = (a: string, e: string) => (isRtl ? a : e)
  const netCollected = (s?.totalCollected || 0) - (s?.totalRefunded || 0)
  const prevNetCollected = p ? p.totalCollected - p.totalRefunded : null
  const netRevenue = (s?.totalRevenue || 0) - (s?.totalRefunded || 0)

  return (
    <div className="space-y-5">
      {previous && (
        <p className="text-[0.6875rem] text-muted-foreground">
          {ar('النسب بتقارن الفترة دي بالفترة اللي قبلها بنفس عدد الأيام', 'Changes compare this period with the one before it of the same length')}
          {' '}(<span dir="ltr" className="font-mono">{previous.period.from} → {previous.period.to}</span>)
        </p>
      )}

      {/* Headline KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <KpiTile
          label={ar('إجمالي الإيرادات', 'Total revenue')}
          value={s?.totalRevenue || 0}
          previous={p?.totalRevenue}
          tone="primary"
          icon={<TrendingUp className="w-4 h-4" />}
          hint={labEnabled && s ? ar(`معمل ${formatMoney(s.labRevenue, true)}`, `Lab ${formatMoney(s.labRevenue, false)}`) : undefined}
          isRtl={isRtl}
          loading={showSkeleton}
          onClick={() => onOpenTab('revenues')}
        />
        <KpiTile
          label={ar('صافي المحصّل', 'Net collected')}
          value={netCollected}
          previous={prevNetCollected}
          tone="emerald"
          icon={<Banknote className="w-4 h-4" />}
          hint={s && s.totalRefunded > 0 ? ar(`بعد مرتجع ${formatMoney(s.totalRefunded, true)}`, `After ${formatMoney(s.totalRefunded, false)} refunds`) : undefined}
          isRtl={isRtl}
          loading={showSkeleton}
          onClick={() => onOpenTab('daily')}
        />
        <KpiTile
          label={ar('مستحقات لسه متحصلتش', 'Outstanding dues')}
          value={s?.receivablesDue || 0}
          previous={p?.receivablesDue}
          inverse
          tone="amber"
          icon={<Clock3 className="w-4 h-4" />}
          isRtl={isRtl}
          loading={showSkeleton}
          onClick={() => onOpenTab('revenues')}
        />
        <KpiTile
          label={ar('المصروفات المدفوعة', 'Paid expenses')}
          value={s?.totalCashOutflows || 0}
          previous={p?.totalCashOutflows}
          inverse
          tone="rose"
          icon={<Receipt className="w-4 h-4" />}
          hint={s && s.paidToSuppliersTotal > 0 ? ar(`منها موردين ${formatMoney(s.paidToSuppliersTotal, true)}`, `Suppliers ${formatMoney(s.paidToSuppliersTotal, false)}`) : undefined}
          isRtl={isRtl}
          loading={showSkeleton}
          onClick={() => onOpenTab('expenses')}
        />
        <KpiTile
          label={ar('صافي الخزنة (الكاش الفعلي)', 'Net cash flow')}
          value={s?.netCashFlow || 0}
          previous={p?.netCashFlow}
          tone={(s?.netCashFlow || 0) >= 0 ? 'sky' : 'rose'}
          icon={<Wallet className="w-4 h-4" />}
          isRtl={isRtl}
          loading={showSkeleton}
          onClick={() => onOpenTab('daily')}
        />
        <KpiTile
          label={ar('الربح التشغيلي', 'Operating profit')}
          value={s?.operatingProfit ?? netRevenue - (s?.operatingExpensesTotal || 0)}
          previous={p ? (p.operatingProfit ?? p.totalRevenue - p.totalRefunded - p.operatingExpensesTotal) : null}
          tone="violet"
          icon={<PiggyBank className="w-4 h-4" />}
          hint={s && s.operatingProfit === null ? ar('تقديري: تكلفة المستلزمات ناقصة', 'Estimate: supply costs missing') : undefined}
          isRtl={isRtl}
          loading={showSkeleton}
        />
      </div>

      {/* Ratios */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <RatioTile icon={<Percent className="w-3.5 h-3.5" />} label={ar('نسبة التحصيل', 'Collection rate')} value={formatPercent(ins?.collectionRate ?? 0, isRtl)} prev={pi ? formatPercent(pi.collectionRate, isRtl) : null} isRtl={isRtl} />
        <RatioTile icon={<Users className="w-3.5 h-3.5" />} label={ar('عدد الكشوفات والطلبات', 'Visits & orders')} value={formatCount(ins?.billableCount || 0, isRtl)} prev={pi ? formatCount(pi.billableCount, isRtl) : null} isRtl={isRtl} />
        <RatioTile icon={<Scale className="w-3.5 h-3.5" />} label={ar('متوسط قيمة الزيارة', 'Average ticket')} value={formatMoney(ins?.averageTicket || 0, isRtl)} prev={pi ? formatMoney(pi.averageTicket, isRtl) : null} isRtl={isRtl} />
        <RatioTile icon={<CalendarDays className="w-3.5 h-3.5" />} label={ar('متوسط التحصيل اليومي', 'Average daily collection')} value={formatMoney(ins?.averageDailyCollected || 0, isRtl)} prev={pi ? formatMoney(pi.averageDailyCollected, isRtl) : null} isRtl={isRtl} note={ins ? ar(`${formatCount(ins.activeDays, true)} يوم شغل`, `${ins.activeDays} active days`) : undefined} />
        <RatioTile icon={<Tag className="w-3.5 h-3.5" />} label={ar('الخصومات', 'Discounts')} value={formatMoney(s?.totalDiscounts || 0, isRtl)} prev={p ? formatMoney(p.totalDiscounts, isRtl) : null} isRtl={isRtl} note={ins ? ar(`${formatCount(ins.discountedCount, true)} زيارة • ${formatPercent(ins.discountRate, true)} من الإيراد`, `${ins.discountedCount} visits • ${formatPercent(ins.discountRate, false)} of revenue`) : undefined} />
        <RatioTile icon={<Layers className="w-3.5 h-3.5" />} label={ar('المصروفات من الإيراد', 'Expenses to revenue')} value={formatPercent(ins?.expenseRatio ?? 0, isRtl)} prev={pi ? formatPercent(pi.expenseRatio, isRtl) : null} isRtl={isRtl} />
      </div>

      {chart}

      {/* Statements */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SectionCard
          title={ar('قائمة الدخل', 'Income statement')}
          subtitle={ar('الإيراد المستحق عن الفترة مهما اتحصل ولا لأ', 'Revenue earned in the period, collected or not')}
          icon={<TrendingUp className="w-4 h-4" />}
        >
          {s ? (
            <div className="divide-y divide-border/60">
              <StatementRow label={ar('إيرادات الكشوفات والخدمات', 'Visits & services revenue')} value={s.clinicRevenue} isRtl={isRtl} sign="+" note={s.totalDiscounts > 0 ? ar(`بعد خصومات ${formatMoney(s.totalDiscounts, true)}`, `After ${formatMoney(s.totalDiscounts, false)} discounts`) : undefined} />
              {labEnabled && <StatementRow label={ar('إيرادات المعمل', 'Lab revenue')} value={s.labRevenue} isRtl={isRtl} sign="+" />}
              <StatementRow label={ar('المرتجعات للمرضى', 'Patient refunds')} value={s.totalRefunded} isRtl={isRtl} sign="−" />
              <StatementRow label={ar('صافي الإيراد', 'Net revenue')} value={netRevenue} isRtl={isRtl} strong tone="primary" />
              <StatementRow label={ar('المصروفات التشغيلية', 'Operating expenses')} value={s.operatingExpensesTotal} isRtl={isRtl} sign="−" />
              {s.inventoryConsumptionCost > 0 && <StatementRow label={ar('تكلفة المستلزمات المستهلكة', 'Supplies consumed')} value={s.inventoryConsumptionCost} isRtl={isRtl} sign="−" />}
              <StatementRow
                label={ar('الربح التشغيلي', 'Operating profit')}
                value={s.operatingProfit ?? netRevenue - s.operatingExpensesTotal}
                isRtl={isRtl}
                strong
                tone={(s.operatingProfit ?? netRevenue - s.operatingExpensesTotal) >= 0 ? 'emerald' : 'rose'}
                note={s.operatingProfit === null
                  ? ar('رقم تقديري لأن تكلفة استهلاك بعض المستلزمات مش متسجلة', 'Estimated: consumption cost of some supplies is not recorded')
                  : undefined}
              />
            </div>
          ) : <StatementSkeleton />}
        </SectionCard>

        <SectionCard
          title={ar('حركة الخزنة', 'Cash flow')}
          subtitle={ar('الفلوس اللي دخلت وخرجت فعلاً في الفترة', 'Money that actually came in and went out')}
          icon={<Wallet className="w-4 h-4" />}
        >
          {s ? (
            <div className="divide-y divide-border/60">
              <StatementRow label={ar('محصّل من الكشوفات', 'Collected from visits')} value={s.clinicCollected} isRtl={isRtl} sign="+" />
              {labEnabled && <StatementRow label={ar('محصّل من المعمل', 'Collected by the lab')} value={s.labCollected} isRtl={isRtl} sign="+" />}
              <StatementRow label={ar('مرتجعات مدفوعة', 'Refunds paid')} value={s.totalRefunded} isRtl={isRtl} sign="−" />
              <StatementRow label={ar('مصروفات مدفوعة', 'Expenses paid')} value={s.paidOperatingExpensesTotal} isRtl={isRtl} sign="−" />
              <StatementRow label={ar('مدفوع للموردين', 'Paid to suppliers')} value={s.paidToSuppliersTotal} isRtl={isRtl} sign="−" />
              <StatementRow label={ar('صافي الخزنة', 'Net cash')} value={s.netCashFlow} isRtl={isRtl} strong tone={s.netCashFlow >= 0 ? 'sky' : 'rose'} />
              <div className="grid grid-cols-2 gap-2 pt-3">
                <MiniStat label={ar('مستحق على المرضى', 'Owed by patients')} value={formatMoney(s.receivablesDue, isRtl)} tone="text-amber-600" />
                <MiniStat label={ar('مستحق للموردين', 'Owed to suppliers')} value={formatMoney(s.supplierPayablesDue, isRtl)} tone="text-rose-600" />
              </div>
            </div>
          ) : <StatementSkeleton />}
        </SectionCard>
      </div>

      {/* Breakdowns */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <SectionCard title={ar('طرق الدفع', 'Payment methods')} subtitle={ar('المحصّل من الكشوفات حسب الطريقة', 'Visit collections by method')} icon={<CreditCard className="w-4 h-4" />}>
          <BarList
            isRtl={isRtl}
            emptyText={ar('مفيش تحصيل في الفترة دي', 'No collections in this period')}
            items={(report?.payments || []).map((pm) => {
              const meta = PAYMENT_LABELS[pm.id] || PAYMENT_LABELS.other
              return {
                key: pm.id,
                label: isRtl ? meta.ar : meta.en,
                value: pm.amount,
                tone: meta.tone,
                meta: ar(`${pm.count} عملية`, `${pm.count} payments`),
              }
            })}
          />
        </SectionCard>

        <SectionCard
          title={ar('أعلى مصادر الإيراد', 'Top revenue sources')}
          subtitle={ar('الخدمات والتحاليل الأعلى دخلاً', 'Highest earning services and tests')}
          icon={<TrendingUp className="w-4 h-4" />}
        >
          <BarList
            isRtl={isRtl}
            emptyText={ar('مفيش إيرادات في الفترة دي', 'No revenue in this period')}
            items={(report?.topRevenueSources || []).slice(0, 6).map((src) => ({
              key: `${src.source}-${src.name}`,
              label: (
                <span className="inline-flex items-center gap-1.5">
                  {src.source === 'lab' && <FlaskConical className="w-3 h-3 text-teal-600" />}
                  {tDynamic(src.name)}
                </span>
              ),
              value: src.total,
              tone: src.source === 'lab' ? 'teal' : 'primary',
              meta: ar(`${src.count} مرة`, `${src.count} times`),
            }))}
          />
        </SectionCard>

        <SectionCard
          title={ar('المصروفات حسب البند', 'Expenses by category')}
          subtitle={ar('اضغط للتفاصيل والتعديل', 'Open for details and edits')}
          icon={<Receipt className="w-4 h-4" />}
          actions={
            <button type="button" onClick={() => onOpenTab('expenses')} className="text-[0.6875rem] font-bold text-primary hover:underline cursor-pointer">
              {ar('فتح المصروفات', 'Open expenses')}
            </button>
          }
        >
          <BarList
            isRtl={isRtl}
            emptyText={ar('مفيش مصروفات في الفترة دي', 'No expenses in this period')}
            items={(report?.expensesByCategory || []).slice(0, 6).map((c) => ({
              key: String(c.category),
              label: expenseCategoryLabel(String(c.category)),
              value: c.amount,
              tone: 'rose',
              meta: ar(`${c.count} بند`, `${c.count} entries`),
            }))}
          />
        </SectionCard>
      </div>
    </div>
  )
}

function RatioTile({ icon, label, value, prev, note, isRtl }: { icon: React.ReactNode; label: string; value: string; prev: string | null; note?: string; isRtl: boolean }) {
  return (
    <div className="rounded-2xl border border-border/80 bg-secondary/30 px-3.5 py-3">
      <p className="flex items-center gap-1.5 text-[0.6875rem] font-bold text-muted-foreground">
        <span className="text-primary">{icon}</span>
        {label}
      </p>
      <p className="mt-1 text-base font-black text-foreground tabular-nums">{value}</p>
      <p className="text-[0.625rem] text-muted-foreground mt-0.5 truncate">
        {note || (prev !== null ? `${isRtl ? 'الفترة السابقة:' : 'Previous:'} ${prev}` : '\u00a0')}
      </p>
    </div>
  )
}

function MiniStat({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="rounded-xl bg-secondary/50 px-3 py-2">
      <p className="text-[0.625rem] font-bold text-muted-foreground">{label}</p>
      <p className={`text-sm font-black tabular-nums ${tone}`}>{value}</p>
    </div>
  )
}

function StatementSkeleton() {
  return (
    <div className="space-y-3">
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="flex justify-between">
          <span className="h-3.5 w-32 rounded bg-muted/70 animate-pulse" />
          <span className="h-3.5 w-20 rounded bg-muted/70 animate-pulse" />
        </div>
      ))}
    </div>
  )
}
