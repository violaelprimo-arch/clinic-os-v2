'use client'

import React from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { AnimatedNumber } from '@/components/common/AnimatedNumber'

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

export type LabTone = 'blue' | 'teal' | 'cyan' | 'amber' | 'rose' | 'emerald'

const TONE_MAP: Record<LabTone, { card: string; icon: string; val: string }> = {
  blue: {
    card: 'bg-[#F1F7FC] dark:bg-[#087BFF]/10 border-[#087BFF]/20',
    icon: 'bg-[#087BFF]/15 text-[#087BFF]',
    val: 'text-[#082544] dark:text-white',
  },
  teal: {
    card: 'bg-[#ECFDF9] dark:bg-[#0D9488]/10 border-[#0D9488]/20',
    icon: 'bg-[#0D9488]/15 text-[#0D9488]',
    val: 'text-[#0D9488] dark:text-teal-300',
  },
  cyan: {
    card: 'bg-[#ECFEFF] dark:bg-[#06B6D4]/10 border-[#06B6D4]/20',
    icon: 'bg-[#06B6D4]/15 text-[#06B6D4]',
    val: 'text-[#0891B2] dark:text-cyan-300',
  },
  amber: {
    card: 'bg-amber-50/80 dark:bg-amber-500/10 border-amber-500/25',
    icon: 'bg-amber-500/15 text-amber-600',
    val: 'text-amber-700 dark:text-amber-300',
  },
  rose: {
    card: 'bg-rose-50/80 dark:bg-rose-500/10 border-rose-500/25',
    icon: 'bg-rose-500/15 text-rose-600',
    val: 'text-rose-700 dark:text-rose-300',
  },
  emerald: {
    card: 'bg-emerald-50/80 dark:bg-emerald-500/10 border-emerald-500/25',
    icon: 'bg-emerald-500/15 text-emerald-600',
    val: 'text-emerald-700 dark:text-emerald-300',
  },
}

export function LabKpiCard({
  label,
  value,
  suffix = '',
  icon: Icon,
  tone = 'blue',
  delay = 0,
}: {
  label: string
  value: number
  suffix?: string
  icon: React.ComponentType<{ className?: string }>
  tone?: LabTone
  delay?: number
}) {
  const t = TONE_MAP[tone]
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay, ease: [0.22, 1, 0.36, 1] }}
      whileHover={{ y: -3, transition: { duration: 0.18 } }}
      className={`rounded-2xl border p-4 flex items-center justify-between gap-3 shadow-2xs transition-shadow hover:shadow-md ${t.card}`}
    >
      <div className="min-w-0">
        <span className="text-[0.6875rem] font-bold text-slate-600 dark:text-slate-300 block truncate">
          {label}
        </span>
        <div className={`text-xl sm:text-2xl font-black font-mono mt-1 ${t.val}`}>
          <AnimatedNumber value={value} suffix={suffix} />
        </div>
      </div>
      <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${t.icon}`}>
        <Icon className="w-5 h-5" />
      </div>
    </motion.div>
  )
}

export const LAB_WORKFLOW_STAGES = [
  { key: 'requested', label: 'الاستقبال' },
  { key: 'sample_collected', label: 'سحب العينة' },
  { key: 'in_analysis', label: 'التحليل' },
  { key: 'ready_for_review', label: 'المراجعة' },
  { key: 'approved', label: 'اعتماد النتيجة' },
  { key: 'delivered', label: 'التسليم' },
] as const

export function getLabStageIndex(status?: string): number {
  if (status === 'delivered') return 5
  if (status === 'approved') return 4
  if (status === 'ready_for_review') return 3
  if (status === 'in_analysis') return 2
  if (status === 'sample_collected') return 1
  return 0
}

export function LabWorkflowStepper({
  status,
  history = [],
}: {
  status?: string
  history?: Array<{ toStatus: string; at: string }>
}) {
  const activeIdx = getLabStageIndex(status)

  return (
    <div className="w-full overflow-x-auto pb-1">
      <div className="flex items-center justify-between min-w-[460px] gap-1 relative">
        {LAB_WORKFLOW_STAGES.map((stage, idx) => {
          const done = idx < activeIdx
          const current = idx === activeIdx
          const ts = history.find((h) => h.toStatus === stage.key)?.at
          const timeLabel = ts ? ts.slice(11, 16) : ''

          return (
            <div key={stage.key} className="flex-1 flex flex-col items-center text-center relative">
              {idx > 0 && (
                <div
                  className={`absolute top-4 -right-1/2 w-full h-0.5 -z-0 ${
                    idx <= activeIdx ? 'bg-[#0D9488]' : 'bg-slate-200 dark:bg-slate-700'
                  }`}
                />
              )}
              <motion.div
                initial={{ scale: 0.85 }}
                animate={{ scale: current ? 1.08 : 1 }}
                transition={{ duration: 0.3 }}
                className={`relative z-10 w-8 h-8 rounded-full flex items-center justify-center text-[0.6875rem] font-black border-2 transition-colors ${
                  done
                    ? 'bg-[#0D9488] border-[#0D9488] text-white'
                    : current
                    ? 'bg-[#087BFF] border-[#087BFF] text-white shadow-md shadow-[#087BFF]/35'
                    : 'bg-card border-slate-200 dark:border-slate-700 text-muted-foreground'
                }`}
              >
                {done ? '✓' : idx + 1}
                {current && (
                  <span className="absolute inset-0 rounded-full border-2 border-[#087BFF] animate-ping opacity-35" />
                )}
              </motion.div>
              <span
                className={`text-[0.625rem] font-bold mt-1.5 whitespace-nowrap ${
                  current
                    ? 'text-[#087BFF]'
                    : done
                    ? 'text-[#0D9488]'
                    : 'text-muted-foreground'
                }`}
              >
                {stage.label}
              </span>
              <span className="text-[0.5625rem] font-mono text-muted-foreground h-3">
                {timeLabel || (current ? 'الآن' : '—')}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function LabDailyBarChart({
  bars,
}: {
  bars: Array<{ label: string; total: number; completed: number }>
}) {
  const maxVal = Math.max(1, ...bars.map((b) => b.total))

  return (
    <div className="space-y-3">
      <div className="flex items-end justify-between gap-2 h-36 pt-4 px-1">
        {bars.map((b, idx) => {
          const totalPct = Math.round((b.total / maxVal) * 100)
          const compPct = b.total > 0 ? Math.round((b.completed / b.total) * 100) : 0
          return (
            <div key={b.label} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end group">
              <span className="text-[0.625rem] font-mono font-bold text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity">
                {b.total}
              </span>
              <div className="w-full max-w-[32px] h-full flex items-end justify-center">
                <motion.div
                  initial={{ height: 0 }}
                  animate={{ height: `${Math.max(8, totalPct)}%` }}
                  transition={{ duration: 0.6, delay: idx * 0.05, ease: [0.22, 1, 0.36, 1] }}
                  className="w-full rounded-t-xl bg-[#06B6D4]/25 border border-[#06B6D4]/30 relative overflow-hidden"
                >
                  <motion.div
                    initial={{ height: 0 }}
                    animate={{ height: `${compPct}%` }}
                    transition={{ duration: 0.7, delay: idx * 0.05 + 0.15 }}
                    className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-[#087BFF] to-[#0D9488] rounded-t-lg"
                  />
                </motion.div>
              </div>
              <span className="text-[0.625rem] font-mono text-muted-foreground">{b.label}</span>
            </div>
          )
        })}
      </div>
      <div className="flex items-center justify-center gap-4 text-[0.625rem] font-bold text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-gradient-to-t from-[#087BFF] to-[#0D9488]" />
          تحاليل مكتملة
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#06B6D4]/35 border border-[#06B6D4]/40" />
          إجمالي الطلبات
        </span>
      </div>
    </div>
  )
}
