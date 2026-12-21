'use client'

import React from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import {
  Activity,
  Building2,
  Calendar,
  Clock,
  Focus,
  Minimize2,
  Sparkles,
  Stethoscope,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/context/LanguageContext'
import { Badge } from '@/components/ui/badge'
import { doctorDisplayName } from '@/lib/utils'

export interface DoctorHeroBannerProps {
  clinicName: string
  doctorName: string
  specialty?: string
  branchLabel: string
  cairoDateLabel: string
  cairoTimeLabel: string
  isClinicOpen: boolean
  isPausedReception?: boolean
  focusMode: boolean
  onToggleFocusMode: () => void
  animationsPaused: boolean
  onToggleAnimations: () => void
  dir?: 'rtl' | 'ltr'
}

export function DoctorHeroBanner({
  clinicName,
  doctorName,
  specialty,
  branchLabel,
  cairoDateLabel,
  cairoTimeLabel,
  isClinicOpen,
  isPausedReception,
  focusMode,
  onToggleFocusMode,
  animationsPaused,
  onToggleAnimations,
}: DoctorHeroBannerProps) {
  const { isRtl } = useLanguage()
  const systemReduced = useReducedMotion()
  const reduceMotion = Boolean(systemReduced || animationsPaused)

  if (focusMode) {
    return null
  }

  return (
    <motion.section
      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="relative overflow-hidden rounded-3xl border border-[#086BFA]/20 bg-gradient-to-br from-[#102B50] via-[#0B3C7A] to-[#086BFA] text-white p-5 sm:p-6 shadow-[0_20px_48px_-20px_rgba(8,107,250,0.45)]"
    >
      {/* Ambient Medical Glass Rings */}
      <div className="pointer-events-none absolute -top-16 -end-12 w-56 h-56 rounded-full bg-[#00A8EF]/20 blur-2xl" />
      <div className="pointer-events-none absolute -bottom-20 -start-10 w-64 h-64 rounded-full bg-[#009C72]/15 blur-2xl" />

      <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        {/* Doctor & Clinic Identity */}
        <div className="space-y-2.5 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="bg-white/15 hover:bg-white/20 text-white border-white/20 text-[0.6875rem] font-bold backdrop-blur-xs gap-1.5">
              <Stethoscope className="w-3.5 h-3.5 text-[#7DD3FC]" />
              <span>{isRtl ? 'مساحة عمل الطبيب الذكية' : 'Smart doctor\'s workspace'}</span>
            </Badge>
            <Badge
              className={`text-[0.6875rem] font-bold border ${
                isPausedReception
                  ? 'bg-amber-400/20 text-amber-100 border-amber-300/40'
                  : isClinicOpen
                  ? 'bg-emerald-400/20 text-emerald-100 border-emerald-300/40'
                  : 'bg-white/10 text-white/80 border-white/20'
              }`}
            >
              <span
                className={`inline-block w-2 h-2 rounded-full me-1.5 ${
                  isPausedReception
                    ? 'bg-amber-300'
                    : isClinicOpen
                    ? 'bg-emerald-300'
                    : 'bg-slate-300'
                }`}
              />
              {isPausedReception
                ? (isRtl ? 'استقبال الحجز متوقف مؤقتاً' : 'Booking intake is paused')
                : isClinicOpen
                ? (isRtl ? 'العيادة مفتوحة الآن' : 'The clinic is open now')
                : (isRtl ? 'خارج ساعات العمل' : 'Outside working hours')}
            </Badge>
            <Badge className="bg-white/10 text-white/95 border-white/15 text-[0.6875rem] font-bold gap-1">
              <Building2 className="w-3 h-3 text-[#7DD3FC]" />
              <span>{branchLabel}</span>
            </Badge>
          </div>

          <div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white">
              {isRtl ? 'أهلاً' : 'Welcome,'} {doctorDisplayName(doctorName, isRtl)} — {clinicName}
            </h1>
            <p className="text-xs sm:text-sm text-sky-100/85 mt-1 leading-relaxed">
              {specialty ? `${specialty} • ` : ''}
              {isRtl ? 'إدارة الكشف الطبي، التوقيت الفعلي للجلسة، الروشتة الذكية، التحاليل والأشعة من شاشة موحدة عالية السرعة.' : 'Manage consultations, live session timing, smart prescriptions, labs, and imaging from one fast screen.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-0.5 text-xs text-sky-100/90">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/10 border border-white/15 font-bold">
              <Calendar className="w-3.5 h-3.5 text-[#7DD3FC]" />
              <span>{cairoDateLabel}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/10 border border-white/15 font-mono font-bold" dir="ltr">
              <Clock className="w-3.5 h-3.5 text-[#7DD3FC]" />
              <span>{cairoTimeLabel}</span>
            </span>

            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onToggleAnimations}
              className="h-7 px-2.5 text-[0.6875rem] font-bold text-white/90 hover:text-white hover:bg-white/15 rounded-xl cursor-pointer"
            >
              <Sparkles className="w-3 h-3 me-1" />
              <span>{animationsPaused ? (isRtl ? 'تشغيل المؤثرات' : 'Enable animations') : (isRtl ? 'إيقاف الحركة' : 'Pause animations')}</span>
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={onToggleFocusMode}
              className="h-7 px-3 text-[0.6875rem] font-black bg-white text-[#102B50] hover:bg-sky-50 rounded-xl shadow-xs cursor-pointer gap-1.5"
            >
              {focusMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Focus className="w-3.5 h-3.5" />}
              <span>{isRtl ? 'وضع التركيز (Focus Mode)' : 'Focus mode'}</span>
            </Button>
          </div>
        </div>

        {/* 3D-Style Lightweight SVG Medical Visual Cluster */}
        <div className="hidden md:flex items-center gap-3 shrink-0 select-none" aria-hidden="true">
          <motion.div
            animate={reduceMotion ? undefined : { y: [0, -5, 0] }}
            transition={{ duration: 4.2, repeat: Infinity, ease: 'easeInOut' }}
            className="relative w-32 h-28 rounded-2xl bg-gradient-to-br from-white/18 to-white/5 border border-white/25 backdrop-blur-md p-3 flex flex-col justify-between shadow-lg"
          >
            <div className="flex items-center justify-between">
              <span className="text-[0.625rem] font-black tracking-widest uppercase text-sky-200">ECG LIVE</span>
              <Activity className="w-4 h-4 text-[#00E0A4]" />
            </div>
            <svg viewBox="0 0 120 34" className="w-full h-9 overflow-visible">
              <defs>
                <linearGradient id="yallaEcgGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#7DD3FC" />
                  <stop offset="55%" stopColor="#38BDF8" />
                  <stop offset="100%" stopColor="#34D399" />
                </linearGradient>
              </defs>
              <motion.path
                d="M 0 18 L 22 18 L 28 11 L 34 25 L 42 5 L 50 30 L 57 18 L 76 18 L 82 13 L 88 22 L 94 18 L 120 18"
                fill="none"
                stroke="url(#yallaEcgGrad)"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={reduceMotion ? undefined : { pathLength: 0.25, opacity: 0.7 }}
                animate={reduceMotion ? undefined : { pathLength: [0.3, 1, 0.3], opacity: [0.7, 1, 0.7] }}
                transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
              />
            </svg>
            <span className="text-[0.625rem] font-bold text-white/80">{isRtl ? 'نظم الفحص السريري' : 'Clinical exam workflow'}</span>
          </motion.div>

          <motion.div
            animate={reduceMotion ? undefined : { y: [0, 5, 0] }}
            transition={{ duration: 4.8, repeat: Infinity, ease: 'easeInOut', delay: 0.4 }}
            className="w-24 h-28 rounded-2xl bg-gradient-to-br from-[#00A8EF]/35 to-[#009C72]/25 border border-white/25 backdrop-blur-md p-3 flex flex-col items-center justify-center gap-2 shadow-lg"
          >
            <div className="w-11 h-11 rounded-2xl bg-white/20 border border-white/30 flex items-center justify-center shadow-inner">
              <span className="font-serif font-black text-2xl text-white">℞</span>
            </div>
            <span className="text-[0.625rem] font-black text-white/95 text-center leading-tight">
              {isRtl ? 'روشتة ذكية' : 'Smart prescription'}
              <br />
              A4 / A5
            </span>
          </motion.div>
        </div>
      </div>
    </motion.section>
  )
}
