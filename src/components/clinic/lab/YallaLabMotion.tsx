'use client'

import React from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Check } from 'lucide-react'
import { useLanguage } from '@/context/LanguageContext'

export function EcgPulseLine({
  className = '',
  color = '#06B6D4',
  height = 36,
}: {
  className?: string
  color?: string
  height?: number
}) {
  const reduced = useReducedMotion()

  return (
    <svg
      viewBox="0 0 280 48"
      height={height}
      className={`overflow-visible ${className}`}
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="yallaLabEcgGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#087BFF" stopOpacity="0.2" />
          <stop offset="45%" stopColor={color} stopOpacity="0.95" />
          <stop offset="100%" stopColor="#0D9488" stopOpacity="0.25" />
        </linearGradient>
      </defs>
      <path
        d="M0 24 L52 24 L62 24 L70 14 L78 34 L86 6 L96 42 L106 18 L114 24 L165 24 L175 16 L183 32 L191 8 L201 40 L210 20 L218 24 L280 24"
        stroke="url(#yallaLabEcgGrad)"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.3"
      />
      <motion.path
        d="M0 24 L52 24 L62 24 L70 14 L78 34 L86 6 L96 42 L106 18 L114 24 L165 24 L175 16 L183 32 L191 8 L201 40 L210 20 L218 24 L280 24"
        stroke={color}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={reduced ? undefined : { pathLength: 0.15, pathOffset: 0 }}
        animate={reduced ? undefined : { pathLength: [0.18, 0.35, 0.18], pathOffset: [0, 0.85] }}
        transition={{ duration: 2.8, repeat: Infinity, ease: 'linear' }}
      />
    </svg>
  )
}

export function AnimatedProgressRing({
  value,
  max = 100,
  size = 56,
  strokeWidth = 5,
  color = '#0D9488',
  label,
}: {
  value: number
  max?: number
  size?: number
  strokeWidth?: number
  color?: string
  label?: string
}) {
  const reduced = useReducedMotion()
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0
  const offset = circumference * (1 - ratio)

  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className="text-slate-200 dark:text-slate-800"
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: reduced ? offset : circumference }}
          animate={{ strokeDashoffset: offset }}
          transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
        />
      </svg>
      {label !== undefined && (
        <span className="absolute text-[0.625rem] font-black font-mono text-foreground">{label}</span>
      )}
    </div>
  )
}

export const LAB_WORKFLOW_STAGES = [
  { key: 'requested', ar: 'الاستقبال', en: 'Reception' },
  { key: 'sample_collected', ar: 'سحب العينة', en: 'Sample' },
  { key: 'in_analysis', ar: 'التحليل', en: 'Analysis' },
  { key: 'ready_for_review', ar: 'المراجعة', en: 'Review' },
  { key: 'approved', ar: 'الاعتماد', en: 'Approved' },
  { key: 'delivered', ar: 'التسليم', en: 'Delivered' },
] as const

export function getLabStageIndex(status?: string): number {
  if (status === 'delivered') return 5
  if (status === 'approved') return 4
  if (status === 'ready_for_review') return 3
  if (status === 'in_analysis') return 2
  if (status === 'sample_collected') return 1
  return 0
}

const stageTime = (at?: string) => {
  const d = at ? new Date(at) : null
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' })
    : ''
}

/** Where an order is now, from reception to delivery. */
export function LabWorkflowStepper({
  status,
  history = [],
}: {
  status?: string
  history?: Array<{ toStatus: string; at: string }>
}) {
  const { isRtl } = useLanguage()
  const activeIdx = getLabStageIndex(status)
  return (
    <div className="no-scrollbar w-full overflow-x-auto pb-1">
      <ol className="flex min-w-[26rem] items-start">
        {LAB_WORKFLOW_STAGES.map((stage, idx) => {
          const done = idx < activeIdx
          const current = idx === activeIdx
          return (
            <li key={stage.key} aria-current={current ? 'step' : undefined} className="relative flex flex-1 flex-col items-center text-center">
              {idx > 0 && (
                <span className="absolute top-4 h-0.5 w-full overflow-hidden rounded-full bg-border ltr:right-1/2 rtl:left-1/2">
                  <span className={`block h-full bg-primary transition-[width] duration-500 ${idx <= activeIdx ? 'w-full' : 'w-0'}`} />
                </span>
              )}
              <span
                className={`relative z-10 grid h-8 w-8 place-items-center rounded-full border-2 text-[0.6875rem] font-black transition-all duration-300 ${
                  done
                    ? 'border-primary bg-primary text-primary-foreground'
                    : current
                      ? 'scale-110 border-primary bg-card text-primary shadow-md shadow-primary/25'
                      : 'border-border bg-card text-muted-foreground'
                }`}
              >
                {done ? <Check className="h-4 w-4" /> : idx + 1}
              </span>
              <span className={`mt-1.5 whitespace-nowrap text-[0.6875rem] font-bold ${current ? 'text-primary' : done ? 'text-foreground' : 'text-muted-foreground'}`}>
                {isRtl ? stage.ar : stage.en}
              </span>
              <span className="h-4 text-[0.625rem] tabular-nums text-muted-foreground">
                {stageTime(history.find((h) => h.toStatus === stage.key)?.at)}
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** Orders per day: full bar = all orders, filled part = finished ones. */
export function LabDailyBarChart({ bars }: { bars: Array<{ label: string; total: number; completed: number }> }) {
  const { isRtl } = useLanguage()
  const reduced = useReducedMotion()
  const maxVal = Math.max(1, ...bars.map((b) => b.total))
  return (
    <div className="space-y-3">
      <div className="flex h-40 items-end justify-around gap-2 pt-2">
        {bars.map((b, idx) => (
          <div
            key={b.label}
            className="flex h-full min-w-0 max-w-16 flex-1 flex-col items-center justify-end gap-1.5"
            title={isRtl ? `${b.label}: ${b.completed} خلصت من ${b.total}` : `${b.label}: ${b.completed} of ${b.total} finished`}
          >
            <span className="text-[0.6875rem] font-black tabular-nums text-foreground">{b.total}</span>
            <div className="flex min-h-0 w-full max-w-9 flex-1 items-end">
              <motion.div
                initial={reduced ? false : { height: 0 }}
                animate={{ height: `${b.total ? Math.max(8, Math.round((b.total / maxVal) * 100)) : 2}%` }}
                transition={{ duration: 0.5, delay: reduced ? 0 : idx * 0.04, ease: [0.22, 1, 0.36, 1] }}
                className="relative w-full overflow-hidden rounded-t-lg bg-primary/20"
              >
                <div className="absolute inset-x-0 bottom-0 bg-primary" style={{ height: `${b.total ? Math.round((b.completed / b.total) * 100) : 0}%` }} />
              </motion.div>
            </div>
            <span className="text-[0.625rem] tabular-nums text-muted-foreground" dir="ltr">{b.label}</span>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-center gap-4 text-[0.6875rem] font-bold text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-primary" />{isRtl ? 'نتيجتها خلصت' : 'Result finished'}</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-primary/20" />{isRtl ? 'كل الطلبات' : 'All orders'}</span>
      </div>
    </div>
  )
}
