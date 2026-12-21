'use client'

import type { ReactNode } from 'react'
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import { AnimatedNumber } from '@/components/common/AnimatedNumber'
import { percentChange } from '@/lib/financial-reporting'

export type FinanceTone = 'primary' | 'emerald' | 'amber' | 'rose' | 'sky' | 'slate' | 'violet' | 'teal'

const TONE_TEXT: Record<FinanceTone, string> = {
  primary: 'text-primary',
  emerald: 'text-emerald-600 dark:text-emerald-400',
  amber: 'text-amber-600 dark:text-amber-400',
  rose: 'text-rose-600 dark:text-rose-400',
  sky: 'text-sky-600 dark:text-sky-400',
  slate: 'text-slate-700 dark:text-slate-200',
  violet: 'text-violet-600 dark:text-violet-400',
  teal: 'text-teal-600 dark:text-teal-400',
}

const TONE_ICON: Record<FinanceTone, string> = {
  primary: 'bg-primary/10 text-primary',
  emerald: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  amber: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  rose: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
  sky: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
  slate: 'bg-slate-500/10 text-slate-600 dark:text-slate-300',
  violet: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
  teal: 'bg-teal-500/10 text-teal-600 dark:text-teal-400',
}

const TONE_BAR: Record<FinanceTone, string> = {
  primary: 'bg-primary',
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
  sky: 'bg-sky-500',
  slate: 'bg-slate-500',
  violet: 'bg-violet-500',
  teal: 'bg-teal-500',
}

export function formatMoney(value: number, isRtl: boolean): string {
  const n = Number(value) || 0
  return `${n.toLocaleString(isRtl ? 'ar-EG' : 'en-US', { maximumFractionDigits: 2 })} ${isRtl ? 'ج.م' : 'EGP'}`
}

export function formatPercent(value: number, isRtl: boolean): string {
  const n = Number(value) || 0
  return `${n.toLocaleString(isRtl ? 'ar-EG' : 'en-US', { maximumFractionDigits: 1 })}%`
}

export function formatCount(value: number, isRtl: boolean): string {
  return (Number(value) || 0).toLocaleString(isRtl ? 'ar-EG' : 'en-US')
}

/**
 * Change against the previous period. `inverse` flips the colour for numbers
 * where going up is bad (expenses, outstanding dues, refunds).
 */
export function DeltaBadge({
  current,
  previous,
  inverse = false,
  isRtl,
}: {
  current: number
  previous: number | null | undefined
  inverse?: boolean
  isRtl: boolean
}) {
  if (previous === null || previous === undefined) return null
  const pct = percentChange(current, previous)
  const label = isRtl ? 'عن الفترة السابقة' : 'vs previous period'
  if (pct === null) {
    return (
      <span className="inline-flex items-center gap-1 text-[0.625rem] font-bold text-muted-foreground" title={label}>
        <ArrowUpRight className="w-3 h-3" />
        {isRtl ? 'جديد' : 'New'}
      </span>
    )
  }
  if (pct === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-[0.625rem] font-bold text-muted-foreground" title={label}>
        <Minus className="w-3 h-3" />
        {isRtl ? 'بدون تغيير' : 'No change'}
      </span>
    )
  }
  const up = pct > 0
  const good = inverse ? !up : up
  const Icon = up ? ArrowUpRight : ArrowDownRight
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[0.625rem] font-black tabular-nums ${
        good ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
      }`}
      title={label}
    >
      <Icon className="w-3 h-3" />
      <span dir="ltr">{up ? '+' : '−'}{formatPercent(Math.abs(pct), isRtl)}</span>
    </span>
  )
}

export function KpiTile({
  label,
  value,
  previous,
  inverse,
  tone = 'primary',
  icon,
  hint,
  isRtl,
  loading,
  money = true,
  onClick,
}: {
  label: string
  value: number
  previous?: number | null
  inverse?: boolean
  tone?: FinanceTone
  icon?: ReactNode
  hint?: ReactNode
  isRtl: boolean
  loading?: boolean
  money?: boolean
  onClick?: () => void
}) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`group text-start rounded-2xl border border-border bg-card p-4 shadow-xs transition-[transform,box-shadow,border-color] duration-200 ${
        onClick ? 'cursor-pointer hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-sm motion-reduce:hover:translate-y-0' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-[0.6875rem] font-bold text-muted-foreground leading-snug">{label}</p>
        {icon && <span className={`w-8 h-8 shrink-0 rounded-xl flex items-center justify-center ${TONE_ICON[tone]}`}>{icon}</span>}
      </div>
      <div className={`mt-1.5 text-xl sm:text-2xl font-black tabular-nums ${TONE_TEXT[tone]}`}>
        {loading ? (
          <span className="inline-block h-7 w-24 rounded-lg bg-muted/70 animate-pulse align-middle" />
        ) : (
          <>
            <AnimatedNumber value={Number(value) || 0} />
            {money && <span className="text-[0.6875rem] font-bold text-muted-foreground ms-1">{isRtl ? 'ج.م' : 'EGP'}</span>}
          </>
        )}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 min-h-[18px]">
        {!loading && <DeltaBadge current={value} previous={previous} inverse={inverse} isRtl={isRtl} />}
        {hint && <span className="text-[0.625rem] font-semibold text-muted-foreground">{hint}</span>}
      </div>
    </Tag>
  )
}

export function SectionCard({
  title,
  subtitle,
  icon,
  actions,
  children,
  className = '',
}: {
  title: ReactNode
  subtitle?: ReactNode
  icon?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`rounded-2xl border border-border bg-card shadow-xs ${className}`}>
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 pt-4 pb-3 border-b border-border/70">
        <div className="flex items-center gap-2.5 min-w-0">
          {icon && <span className="w-8 h-8 shrink-0 rounded-xl bg-primary/10 text-primary flex items-center justify-center">{icon}</span>}
          <div className="min-w-0">
            <h3 className="text-sm font-black text-foreground leading-snug">{title}</h3>
            {subtitle && <p className="text-[0.6875rem] text-muted-foreground mt-0.5">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  )
}

export interface BarListItem {
  key: string
  label: ReactNode
  value: number
  meta?: ReactNode
  tone?: FinanceTone
}

/** Horizontal bars sized against the largest value; shows the amount and its share. */
export function BarList({
  items,
  isRtl,
  emptyText,
  money = true,
}: {
  items: BarListItem[]
  isRtl: boolean
  emptyText: string
  money?: boolean
}) {
  const total = items.reduce((s, i) => s + Math.max(0, i.value), 0)
  const max = Math.max(1, ...items.map((i) => i.value))
  if (items.length === 0 || total === 0) {
    return <p className="text-xs text-muted-foreground text-center py-6">{emptyText}</p>
  }
  return (
    <ul className="space-y-3">
      {items.map((item) => {
        const share = total > 0 ? Math.round((item.value / total) * 100) : 0
        return (
          <li key={item.key} className="space-y-1">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="font-bold text-foreground truncate">{item.label}</span>
              <span className="shrink-0 font-black tabular-nums text-foreground">
                {money ? formatMoney(item.value, isRtl) : formatCount(item.value, isRtl)}
                <span className="ms-1.5 text-[0.625rem] font-bold text-muted-foreground">{formatPercent(share, isRtl)}</span>
              </span>
            </div>
            <div className="h-2 rounded-full bg-secondary overflow-hidden">
              <div
                className={`h-full rounded-full ${TONE_BAR[item.tone || 'primary']} origin-[inline-start] transition-[width] duration-500 motion-reduce:transition-none`}
                style={{ width: `${Math.max(3, (item.value / max) * 100)}%` }}
              />
            </div>
            {item.meta && <p className="text-[0.625rem] text-muted-foreground">{item.meta}</p>}
          </li>
        )
      })}
    </ul>
  )
}

/** One line of an income / cash-flow statement. */
export function StatementRow({
  label,
  value,
  isRtl,
  sign,
  strong,
  tone,
  note,
}: {
  label: ReactNode
  value: number
  isRtl: boolean
  sign?: '+' | '−'
  strong?: boolean
  tone?: FinanceTone
  note?: ReactNode
}) {
  return (
    <div className={`flex items-start justify-between gap-3 py-2 ${strong ? 'border-t border-border mt-1 pt-3' : ''}`}>
      <div className="min-w-0">
        <p className={`text-xs ${strong ? 'font-black text-foreground' : 'font-semibold text-muted-foreground'}`}>{label}</p>
        {note && <p className="text-[0.625rem] text-muted-foreground mt-0.5">{note}</p>}
      </div>
      <p className={`shrink-0 tabular-nums ${strong ? 'text-base font-black' : 'text-xs font-bold'} ${tone ? TONE_TEXT[tone] : 'text-foreground'}`}>
        {sign && <span className="me-1 text-muted-foreground">{sign}</span>}
        {formatMoney(value, isRtl)}
      </p>
    </div>
  )
}
