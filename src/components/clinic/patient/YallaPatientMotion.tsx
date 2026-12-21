'use client'

import React from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { EcgPulseLine, AnimatedProgressRing } from '@/components/clinic/lab/YallaLabMotion'

export { EcgPulseLine, AnimatedProgressRing }

export function PatientHeroAura({ className = '' }: { className?: string }) {
  const reduced = useReducedMotion()
  return (
    <div className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`} aria-hidden="true">
      <motion.div
        animate={reduced ? undefined : { scale: [1, 1.08, 1], opacity: [0.35, 0.55, 0.35] }}
        transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute -top-24 -right-24 w-96 h-96 rounded-full bg-gradient-to-br from-[#087BFF]/25 via-[#06B6D4]/20 to-transparent blur-3xl"
      />
      <motion.div
        animate={reduced ? undefined : { scale: [1, 1.12, 1], opacity: [0.25, 0.45, 0.25] }}
        transition={{ duration: 11, repeat: Infinity, ease: 'easeInOut', delay: 1.5 }}
        className="absolute -bottom-24 -left-24 w-96 h-96 rounded-full bg-gradient-to-tr from-[#0D9488]/25 via-[#087BFF]/15 to-transparent blur-3xl"
      />
    </div>
  )
}

export function FloatingMedicalBadge3D({
  children,
  delay = 0,
  className = '',
}: {
  children: React.ReactNode
  delay?: number
  className?: string
}) {
  const reduced = useReducedMotion()
  return (
    <motion.div
      animate={reduced ? undefined : { y: [0, -7, 0] }}
      transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut', delay }}
      className={className}
    >
      {children}
    </motion.div>
  )
}

export function PatientAnimatedStepPanel({
  stepKey,
  children,
}: {
  stepKey: string | number
  children: React.ReactNode
}) {
  const reduced = useReducedMotion()
  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={stepKey}
        initial={reduced ? undefined : { opacity: 0, y: 10 }}
        animate={reduced ? undefined : { opacity: 1, y: 0 }}
        exit={reduced ? undefined : { opacity: 0, y: -8 }}
        transition={{ duration: 0.22, ease: 'easeOut' }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  )
}

export function PatientSuccessCheckmark({ size = 64 }: { size?: number }) {
  const reduced = useReducedMotion()
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <motion.div
        initial={reduced ? undefined : { scale: 0.6, opacity: 0 }}
        animate={reduced ? undefined : { scale: [0.85, 1.15, 1], opacity: [0.6, 0.25, 0] }}
        transition={{ duration: 1.4, repeat: Infinity, ease: 'easeOut' }}
        className="absolute inset-0 rounded-full bg-emerald-500/30"
      />
      <motion.div
        initial={reduced ? undefined : { scale: 0.5, opacity: 0 }}
        animate={reduced ? undefined : { scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 320, damping: 20 }}
        className="w-full h-full rounded-full bg-gradient-to-br from-emerald-500 to-[#0D9488] text-white flex items-center justify-center shadow-lg shadow-emerald-500/25"
      >
        <svg viewBox="0 0 24 24" className="w-1/2 h-1/2" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <motion.path
            d="M5 13l4 4L19 7"
            initial={reduced ? undefined : { pathLength: 0 }}
            animate={reduced ? undefined : { pathLength: 1 }}
            transition={{ duration: 0.45, delay: 0.15, ease: 'easeOut' }}
          />
        </svg>
      </motion.div>
    </div>
  )
}

export function MedicalTimelineNode({
  accent = 'blue',
  dateLabel,
  title,
  subtitle,
  badge,
  children,
}: {
  accent?: 'blue' | 'teal' | 'amber' | 'rose'
  dateLabel: string
  title: string
  subtitle?: string
  badge?: React.ReactNode
  children?: React.ReactNode
}) {
  const dotColor =
    accent === 'teal'
      ? 'bg-[#0D9488] ring-[#0D9488]/20'
      : accent === 'amber'
        ? 'bg-amber-500 ring-amber-500/20'
        : accent === 'rose'
          ? 'bg-rose-500 ring-rose-500/20'
          : 'bg-[#087BFF] ring-[#087BFF]/20'

  return (
    <div className="relative pr-6 pb-5 last:pb-0 border-r-2 border-slate-200 dark:border-slate-800 mr-2">
      <span className={`absolute -right-[7px] top-1.5 w-3 h-3 rounded-full ring-4 ${dotColor}`} />
      <div className="rounded-2xl border border-border bg-card/90 p-3.5 shadow-2xs space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-[0.625rem] font-mono font-bold text-muted-foreground block">{dateLabel}</span>
            <h4 className="text-sm font-black text-foreground">{title}</h4>
            {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
          </div>
          {badge}
        </div>
        {children}
      </div>
    </div>
  )
}

export function MedicalHeroIllustration3D({ className = '' }: { className?: string }) {
  const reduced = useReducedMotion()
  return (
    <div className={`relative select-none ${className}`} aria-hidden="true">
      <motion.svg
        viewBox="0 0 260 220"
        className="w-full max-w-[260px] h-auto drop-shadow-2xl"
        fill="none"
        animate={reduced ? undefined : { y: [0, -6, 0] }}
        transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut' }}
      >
        <defs>
          <linearGradient id="clipGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#E0F2FE" />
            <stop offset="100%" stopColor="#93C5FD" />
          </linearGradient>
          <linearGradient id="tubeGrad1" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#06B6D4" />
            <stop offset="100%" stopColor="#087BFF" />
          </linearGradient>
          <linearGradient id="tubeGrad2" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2DD4BF" />
            <stop offset="100%" stopColor="#0D9488" />
          </linearGradient>
        </defs>

        {/* Glass Medical Clipboard */}
        <rect x="64" y="24" width="124" height="164" rx="22" fill="url(#clipGrad)" opacity="0.95" />
        <rect x="72" y="34" width="108" height="146" rx="16" fill="#FFFFFF" opacity="0.92" />
        <rect x="104" y="14" width="44" height="20" rx="10" fill="#087BFF" />
        <circle cx="126" cy="24" r="4" fill="#FFFFFF" />

        {/* Medical Cross */}
        <rect x="118" y="50" width="16" height="40" rx="4" fill="#0D9488" />
        <rect x="106" y="62" width="40" height="16" rx="4" fill="#0D9488" />

        {/* Checklist Lines */}
        <circle cx="94" cy="112" r="7" fill="#0D9488" opacity="0.2" />
        <path d="M90 112l3 3 5-5" stroke="#0D9488" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="108" y="108" width="54" height="7" rx="3.5" fill="#CBD5E1" />

        <circle cx="94" cy="136" r="7" fill="#087BFF" opacity="0.2" />
        <path d="M90 136l3 3 5-5" stroke="#087BFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="108" y="132" width="46" height="7" rx="3.5" fill="#CBD5E1" />

        <circle cx="94" cy="160" r="7" fill="#06B6D4" opacity="0.2" />
        <rect x="108" y="156" width="38" height="7" rx="3.5" fill="#E2E8F0" />

        {/* Floating Lab Tubes */}
        <motion.g
          animate={reduced ? undefined : { y: [0, 5, 0] }}
          transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut', delay: 0.5 }}
        >
          <rect x="196" y="96" width="16" height="72" rx="8" fill="#E2E8F0" opacity="0.85" />
          <rect x="198" y="120" width="12" height="46" rx="6" fill="url(#tubeGrad1)" />
          <rect x="194" y="90" width="20" height="8" rx="3" fill="#082544" />

          <rect x="220" y="110" width="16" height="62" rx="8" fill="#E2E8F0" opacity="0.85" />
          <rect x="222" y="130" width="12" height="40" rx="6" fill="url(#tubeGrad2)" />
          <rect x="218" y="104" width="20" height="8" rx="3" fill="#0D9488" />
        </motion.g>

        {/* Floating Stethoscope Ring */}
        <motion.g
          animate={reduced ? undefined : { rotate: [-2, 2, -2] }}
          transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
        >
          <path d="M36 90 C36 140, 68 158, 92 146" stroke="#082544" strokeWidth="5" strokeLinecap="round" fill="none" />
          <circle cx="36" cy="84" r="10" fill="#087BFF" stroke="#FFFFFF" strokeWidth="3" />
          <circle cx="96" cy="145" r="7" fill="#06B6D4" stroke="#FFFFFF" strokeWidth="2.5" />
        </motion.g>
      </motion.svg>
    </div>
  )
}
