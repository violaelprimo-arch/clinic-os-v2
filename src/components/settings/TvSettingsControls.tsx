'use client'

/** Shared building blocks of the waiting-room screen settings. */

import React from 'react'

type Option<T extends string | number> = { value: T; label: string; icon?: React.ReactNode; hint?: string }

export function TvSegmented<T extends string | number>({
  value,
  options,
  onChange,
  name,
  dark = false,
}: {
  value: T
  options: Option<T>[]
  onChange: (v: T) => void
  name: string
  dark?: boolean
}) {
  return (
    <div
      role="radiogroup"
      aria-label={name}
      className={`grid gap-1 rounded-2xl p-1 ${dark ? 'bg-white/5' : 'bg-secondary/70'}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o) => {
        const active = o.value === value
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            title={o.hint}
            className={`motion-press flex min-h-9 items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-center text-[0.6875rem] font-black leading-tight transition-colors ${
              active
                ? 'bg-[#087CF4] text-white shadow-sm shadow-[#087CF4]/30'
                : dark
                ? 'text-slate-300 hover:bg-white/5 hover:text-white'
                : 'text-muted-foreground hover:bg-card hover:text-foreground'
            }`}
          >
            {o.icon}
            <span>{o.label}</span>
          </button>
        )
      })}
    </div>
  )
}

export function TvToggle({
  checked,
  onChange,
  label,
  hint,
  icon,
  dark = false,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  hint?: string
  icon?: React.ReactNode
  dark?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`flex w-full items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-start transition-colors ${
        dark ? 'border-white/10 hover:bg-white/5' : 'border-border hover:bg-secondary/50'
      }`}
    >
      {icon && <span className={`shrink-0 ${checked ? 'text-[#087CF4]' : dark ? 'text-slate-400' : 'text-muted-foreground'}`}>{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-black">{label}</span>
        {hint && <span className={`block text-[0.6875rem] font-semibold ${dark ? 'text-slate-400' : 'text-muted-foreground'}`}>{hint}</span>}
      </span>
      <span
        aria-hidden
        className={`relative h-6 w-10 shrink-0 rounded-full transition-colors duration-200 ${checked ? 'bg-[#087CF4]' : dark ? 'bg-white/15' : 'bg-slate-300 dark:bg-slate-600'}`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 [inset-inline-start:0.125rem] ${
            checked ? 'translate-x-4 rtl:-translate-x-4' : ''
          }`}
        />
      </span>
    </button>
  )
}

export function TvGroup({ title, icon, children, dark, action }: { title: string; icon: React.ReactNode; children: React.ReactNode; dark?: boolean; action?: React.ReactNode }) {
  return (
    <section className={dark ? 'space-y-3 rounded-3xl border border-white/10 bg-white/[0.03] p-4' : 'yc-sec space-y-3 p-4 sm:p-5'}>
      <div className="flex items-center gap-2.5">
        <span className={dark ? 'grid h-8 w-8 place-items-center rounded-xl bg-[#087CF4]/20 text-[#77E7FF] [&_svg]:h-4 [&_svg]:w-4' : 'yc-sec-icon'}>{icon}</span>
        <h3 className="flex-1 text-sm font-black">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

export function TvField({ label, children, dark }: { label: string; children: React.ReactNode; dark?: boolean }) {
  return (
    <div className="space-y-1.5">
      <span className={`block text-[0.6875rem] font-bold ${dark ? 'text-slate-400' : 'text-muted-foreground'}`}>{label}</span>
      {children}
    </div>
  )
}
