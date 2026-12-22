'use client'

import { useState, type ReactNode } from 'react'
import { ChevronDown, type LucideIcon } from 'lucide-react'
import { Switch } from '@/components/ui/switch'

export const ownerControl = 'h-10 rounded-xl text-sm'
export const ownerSelect = 'h-10 w-full cursor-pointer rounded-xl border border-slate-200 bg-white px-3 text-sm text-[#061A38] dark:border-white/10 dark:bg-[#07162D] dark:text-white'

/** White card used on every owner page. `collapsible` keeps long pages short. */
export function OwnerSection({ title, hint, icon: Icon, action, collapsible = false, defaultOpen = true, summary, children }: {
  title: string
  hint?: string
  icon?: LucideIcon
  action?: ReactNode
  collapsible?: boolean
  defaultOpen?: boolean
  /** Shown at the end of the header while the section is closed. */
  summary?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen || !collapsible)
  const heading = (
    <>
      {Icon && (
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#087CF4]/10 text-[#087CF4]">
          <Icon className="size-[1.125rem]" />
        </span>
      )}
      <span className="min-w-0 flex-1 text-start">
        <span className="block text-base font-black text-[#061A38] dark:text-white">{title}</span>
        {hint && <span className="mt-0.5 block text-xs leading-5 text-slate-500 dark:text-slate-400">{hint}</span>}
      </span>
    </>
  )
  return (
    <section className="rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-card">
      {collapsible ? (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full cursor-pointer items-center gap-3 p-4 sm:px-5">
          {heading}
          {!open && summary && <span className="hidden max-w-48 truncate text-xs font-medium text-slate-500 sm:block">{summary}</span>}
          <ChevronDown className={`size-4 shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      ) : (
        <div className="flex flex-wrap items-center gap-3 p-4 sm:px-5">{heading}{action}</div>
      )}
      {/* Kept mounted so what was typed in a closed section is never lost. */}
      <div hidden={!open} className="space-y-4 border-t border-slate-100 p-4 dark:border-white/5 sm:p-5">{children}</div>
    </section>
  )
}

export function OwnerField({ label, hint, className = '', children }: { label: string; hint?: string; className?: string; children: ReactNode }) {
  return (
    <div className={`min-w-0 space-y-1.5 ${className}`} role="group" aria-label={label}>
      <span className="block text-sm font-bold text-slate-700 dark:text-slate-200">{label}</span>
      {children}
      {hint && <span className="block text-xs leading-5 text-slate-500 dark:text-slate-400">{hint}</span>}
    </div>
  )
}

export function OwnerToggle({ label, hint, checked, onChange, disabled }: {
  label: string
  hint?: string
  checked: boolean
  onChange: (on: boolean) => void
  disabled?: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-white/10">
      <span className="min-w-0">
        <span className="block text-sm font-bold text-[#061A38] dark:text-white">{label}</span>
        {hint && <span className="block text-xs text-slate-500 dark:text-slate-400">{hint}</span>}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label={label} />
    </div>
  )
}

/** Two or three exclusive choices side by side. */
export function OwnerSegmented<T extends string>({ value, options, onChange, label }: {
  value: T
  options: { id: T; label: string }[]
  onChange: (id: T) => void
  label: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-xl bg-slate-100 p-1 dark:bg-white/5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={`min-h-9 flex-1 cursor-pointer rounded-lg px-3 text-sm font-bold transition-colors ${value === o.id ? 'bg-white text-[#0769D1] shadow-sm dark:bg-[#087CF4] dark:text-white' : 'text-slate-600 hover:text-[#061A38] dark:text-slate-300'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
