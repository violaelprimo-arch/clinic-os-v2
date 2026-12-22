'use client'

/**
 * Shared look of the lab portal: the same header, cards, tabs, tables and
 * colors as the clinic's own screens (reception, finance), in one place.
 * Colors come from the clinic theme (`--primary`), never from lab-only hexes.
 */

import React from 'react'
import { AlertCircle, Search } from 'lucide-react'
import { AnimatedNumber } from '@/components/common/AnimatedNumber'
import { useLanguage } from '@/context/LanguageContext'
import { LAB_STATUS_LABELS, LAB_STATUS_LABELS_EN, isLabOrderAwaitingCheckIn, type LabOrder } from '@/lib/clinic-erp'

/** Fired after an order is created from the shared booking window. */
export const LAB_CHANGED_EVENT = 'yalla:lab-changed'
/** Opens the booking window from any lab screen; detail = a doctor's request to book. */
export const LAB_BOOKING_EVENT = 'yalla:open-lab-booking'

export const openLabBooking = (request?: LabOrder) =>
  window.dispatchEvent(new CustomEvent(LAB_BOOKING_EVENT, { detail: request || null }))

export function useLabText() {
  const { isRtl, dir, language } = useLanguage()
  return {
    isRtl,
    dir,
    language,
    L: (ar: string, en: string) => (isRtl ? ar : en),
    egp: isRtl ? 'ج.م' : 'EGP',
    money: (v: unknown) => `${(Math.round((Number(v) || 0) * 100) / 100).toLocaleString('en-US')} ${isRtl ? 'ج.م' : 'EGP'}`,
  }
}

/** Reloads a screen when an order is booked from the shared window. */
export function useLabChanged(reload: () => unknown) {
  const ref = React.useRef(reload)
  React.useEffect(() => { ref.current = reload })
  React.useEffect(() => {
    const run = () => void ref.current()
    window.addEventListener(LAB_CHANGED_EVENT, run)
    return () => window.removeEventListener(LAB_CHANGED_EVENT, run)
  }, [])
}

export const labButton = {
  primary: 'motion-press inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl bg-primary px-4 text-xs font-black text-primary-foreground shadow-sm shadow-primary/25 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50',
  outline: 'motion-press inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl border border-border bg-card px-3.5 text-xs font-bold text-foreground hover:border-primary/40 hover:bg-secondary/60 disabled:cursor-not-allowed disabled:opacity-50',
  soft: 'motion-press inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-primary/25 bg-primary/10 px-3 text-xs font-black text-primary hover:bg-primary/20 disabled:cursor-not-allowed disabled:opacity-50',
  dark: 'motion-press inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl bg-[#0B1E45] px-4 text-xs font-black text-white hover:bg-[#0B1E45]/90 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:text-[#0B1E45]',
  whatsapp: 'motion-press inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl border border-emerald-600/25 bg-emerald-500/10 px-3.5 text-xs font-black text-emerald-700 hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-50 dark:text-emerald-300',
}

export const labSelect = 'h-10 cursor-pointer rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20'
export const labTextarea = 'w-full rounded-2xl border border-border bg-background p-3 text-sm leading-relaxed text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20'

export function LabHeader({ title, hint, icon: Icon, children }: {
  title: string
  hint?: string
  icon: React.ComponentType<{ className?: string }>
  children?: React.ReactNode
}) {
  return (
    <div className="flex flex-col justify-between gap-3 print:hidden lg:flex-row lg:items-center">
      <div className="min-w-0">
        <h1 className="flex items-center gap-2.5 text-xl font-black text-foreground sm:text-2xl">
          <Icon className="h-6 w-6 shrink-0 text-primary" />
          <span>{title}</span>
        </h1>
        {hint && <p className="mt-1 text-xs text-muted-foreground sm:text-sm">{hint}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}

export function LabCard({ title, icon: Icon, action, className = '', bodyClass = 'p-4 sm:p-5', children }: {
  title?: React.ReactNode
  icon?: React.ComponentType<{ className?: string }>
  action?: React.ReactNode
  className?: string
  bodyClass?: string
  children: React.ReactNode
}) {
  return (
    <section className={`min-w-0 rounded-[28px] border border-border/70 bg-card shadow-sm ${className}`}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-3.5 sm:px-5">
          <h2 className="flex min-w-0 items-center gap-2.5 text-sm font-black text-foreground sm:text-base">
            {Icon && <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Icon className="h-4 w-4" /></span>}
            <span className="min-w-0">{title}</span>
          </h2>
          {action}
        </div>
      )}
      <div className={bodyClass}>{children}</div>
    </section>
  )
}

export interface LabStat {
  label: string
  value: number
  unit?: string
  sub?: string
  tone?: 'primary' | 'amber' | 'emerald' | 'rose' | 'ink'
  progress?: number
}

const STAT_TONE = {
  primary: ['bg-primary', 'text-primary'],
  amber: ['bg-amber-500', 'text-amber-600 dark:text-amber-400'],
  emerald: ['bg-emerald-500', 'text-emerald-600 dark:text-emerald-400'],
  rose: ['bg-rose-500', 'text-rose-600 dark:text-rose-400'],
  ink: ['bg-foreground', 'text-foreground'],
} as const

export function LabStats({ items }: { items: LabStat[] }) {
  const cols = items.length >= 5 ? 'lg:grid-cols-5' : items.length === 4 ? 'xl:grid-cols-4' : 'sm:grid-cols-3'
  return (
    <div className={`motion-stagger grid grid-cols-2 gap-3 print:hidden sm:gap-4 ${cols}`}>
      {items.map((s) => {
        const [dot, value] = STAT_TONE[s.tone || 'ink']
        return (
          <div key={s.label} className="motion-lift min-w-0 rounded-3xl max-sm:last:odd:col-span-2 border border-border/70 bg-card p-4 shadow-sm sm:p-5">
            <div className="flex items-center gap-2">
              <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
              <p className="truncate text-xs font-bold text-muted-foreground sm:text-sm">{s.label}</p>
            </div>
            <p className={`mt-1.5 flex flex-wrap items-baseline gap-x-1.5 text-2xl font-black tabular-nums sm:text-3xl ${value}`}>
              <AnimatedNumber value={s.value} />
              {s.unit && <span className="text-sm font-bold text-muted-foreground">{s.unit}</span>}
            </p>
            {s.sub && <p className="mt-1 truncate text-xs font-semibold text-muted-foreground">{s.sub}</p>}
            {s.progress !== undefined && (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
                <div className={`h-full rounded-full transition-[width] duration-500 ${dot}`} style={{ width: `${Math.round(Math.min(1, Math.max(0, s.progress)) * 100)}%` }} />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function LabTabs<T extends string>({ value, onChange, options, label }: {
  value: T
  onChange: (id: T) => void
  options: { id: T; label: string; count?: number }[]
  label: string
}) {
  return (
    <div role="tablist" aria-label={label} className="no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl border border-border/60 bg-background/60 p-1">
      {options.map((o) => {
        const on = o.id === value
        return (
          <button
            key={o.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.id)}
            className={`flex min-h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-black transition-colors ${on
              ? 'bg-[#0B1E45] text-white shadow-sm dark:bg-white dark:text-[#0B1E45]'
              : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'}`}
          >
            <span>{o.label}</span>
            {o.count !== undefined && (
              <span className={`rounded-full px-1.5 text-[0.625rem] tabular-nums ${on ? 'bg-white/20 dark:bg-[#0B1E45]/15' : 'bg-secondary'}`}>{o.count}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}

export function LabSearch({ value, onChange, placeholder, className = '' }: {
  value: string
  onChange: (v: string) => void
  placeholder: string
  className?: string
}) {
  return (
    <div className={`relative w-full sm:w-72 ${className}`}>
      <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-10 w-full rounded-2xl border border-border/80 bg-background/80 pe-3 ps-9 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
      />
    </div>
  )
}

/** Table frame: head row, then the rows given as children. On phones each row becomes a card, so no action is off screen. */
export function LabTable({ head, children, minWidth = '40rem' }: {
  head: { label: string; align?: 'center' | 'end' }[]
  children: React.ReactNode
  minWidth?: string
}) {
  return (
    <div className="overflow-x-auto">
      <table
        className="w-full text-start text-xs max-sm:block sm:min-w-[var(--lab-table)] max-sm:[&_tbody]:block max-sm:[&_td:last-child]:ms-auto max-sm:[&_td]:!w-auto max-sm:[&_td]:!p-0 max-sm:[&_tr]:flex max-sm:[&_tr]:flex-wrap max-sm:[&_tr]:items-center max-sm:[&_tr]:gap-x-3 max-sm:[&_tr]:gap-y-2 max-sm:[&_tr]:px-4 max-sm:[&_tr]:py-3.5"
        style={{ '--lab-table': minWidth } as React.CSSProperties}
      >
        <thead className="max-sm:hidden">
          <tr className="border-b border-border/70 bg-secondary/40 text-muted-foreground">
            {head.map((h, i) => (
              <th key={i} className={`whitespace-nowrap px-3 py-3 font-black first:ps-5 last:pe-5 ${h.align === 'center' ? 'text-center' : h.align === 'end' ? 'text-end' : 'text-start'}`}>{h.label}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">{children}</tbody>
      </table>
    </div>
  )
}

export function LabEmpty({ icon: Icon, title, hint, action }: {
  icon: React.ComponentType<{ className?: string }>
  title: string
  hint?: string
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary"><Icon className="h-7 w-7" /></span>
      <p className="mt-1 text-sm font-black text-foreground">{title}</p>
      {hint && <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">{hint}</p>}
      {action && <div className="pt-2">{action}</div>}
    </div>
  )
}

export function LabSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2.5 p-4 sm:p-5" aria-busy="true">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="h-14 rounded-2xl bg-secondary/70 motion-safe:animate-pulse" />)}
    </div>
  )
}

/** `blocking` hides what comes after it: with nothing loaded, zeros and "no orders yet" would be wrong. */
export function LabError({ onRetry, blocking = false }: { onRetry: () => void; blocking?: boolean }) {
  const { L } = useLabText()
  return (
    <div role="alert" className={`flex flex-wrap items-center gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200 ${blocking ? '[&~*]:hidden' : ''}`}>
      <AlertCircle className="h-5 w-5 shrink-0" />
      <span className="flex-1">{L('البيانات ما حملتش. اتأكد من النت وجرّب تاني.', 'The data did not load. Check your connection and try again.')}</span>
      <button type="button" onClick={onRetry} className="cursor-pointer rounded-xl border border-current px-3 py-1.5 text-xs font-black">{L('إعادة المحاولة', 'Try again')}</button>
    </div>
  )
}

const STATUS_TONE: Record<string, string> = {
  requested: 'bg-amber-500/12 text-amber-700 dark:text-amber-300',
  awaiting_sample: 'bg-amber-500/12 text-amber-700 dark:text-amber-300',
  sample_collected: 'bg-primary/12 text-primary',
  in_analysis: 'bg-primary/12 text-primary',
  ready_for_review: 'bg-violet-500/12 text-violet-700 dark:text-violet-300',
  approved: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  delivered: 'bg-secondary text-muted-foreground',
  skipped: 'bg-rose-500/12 text-rose-700 dark:text-rose-300',
  no_show: 'bg-rose-500/12 text-rose-700 dark:text-rose-300',
  cancelled: 'bg-rose-500/12 text-rose-700 dark:text-rose-300',
}

export function LabPill({ className = '', children }: { className?: string; children: React.ReactNode }) {
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[0.6875rem] font-black leading-none transition-colors duration-300 ${className}`}>{children}</span>
}

export function LabStatus({ order }: { order: Pick<LabOrder, 'status'> & Partial<LabOrder> }) {
  const { isRtl, L } = useLabText()
  if (isLabOrderAwaitingCheckIn(order as LabOrder)) {
    return <LabPill className="bg-violet-500/12 text-violet-700 dark:text-violet-300">{L('طلب دكتور لسه ما اتحجزش', "Doctor's request, not booked")}</LabPill>
  }
  const labels: Record<string, string> = isRtl ? LAB_STATUS_LABELS : LAB_STATUS_LABELS_EN
  return <LabPill className={STATUS_TONE[order.status] || STATUS_TONE.requested}>{labels[order.status] || order.status}</LabPill>
}

/** Turn number badge, same shape as the reception queue. */
export function LabTurn({ order, active = false }: { order: Partial<LabOrder>; active?: boolean }) {
  return (
    <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-base font-black tabular-nums ${active ? 'bg-primary text-primary-foreground shadow-md shadow-primary/30' : 'bg-primary/10 text-primary'}`}>
      {order.labQueueNumber || '-'}
    </span>
  )
}

export const labTestNames = (order: Partial<LabOrder>, sep = '، ') => (order.tests || []).map((t) => t.testName).join(sep)
