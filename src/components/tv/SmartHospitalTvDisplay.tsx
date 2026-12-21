'use client'

import React from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import {
  Tv,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Clock,
  Stethoscope,
  Sun,
  Moon,
  Settings,
  Megaphone,
  FlaskConical,
  Wifi,
  WifiOff,
  QrCode,
  Sparkles,
  CheckCircle2,
  Users,
} from 'lucide-react'
import Link from 'next/link'
import type { TvConfig } from '@/lib/tv-config'
import { isClinicCurrentlyOpen } from '@/lib/tv-config'
import { isClinicFeatureEnabled } from '@/lib/featurePermissions'
import { doctorDisplayName } from '@/lib/utils'

export interface CinematicCallPayload {
  id: string
  turnNumber: string | number
  patientName?: string
  patientCode?: string | number
  destination: 'clinic' | 'lab'
  serviceName?: string
}

export interface SmartHospitalTvDisplayProps {
  slug: string
  clinic: Record<string, any> | null
  tvConfig: TvConfig
  themeMode: 'dark' | 'light'
  activeBranchName: string
  currentTime: string
  currentDateStr: string
  currentPatient: Record<string, any> | null
  nextWaitingPatients: Array<Record<string, any>>
  totalWaitingCount: number | null
  labQueue: {
    currentLabOrder: any | null
    nextWaitingLabOrders: any[]
    totalWaitingLab: number
    estimatedLabWaitMinutes?: number
  } | null
  wsConnected: boolean
  isAudioEnabled: boolean
  audioBlockedWarning?: boolean
  isFullscreen: boolean
  activeAnnouncement: CinematicCallPayload | null
  previewMode?: boolean
  onToggleAudio?: () => void
  onToggleTheme?: () => void
  onOpenSettings?: () => void
  onToggleFullscreen?: () => void
}

function getDisplayTurn(p: any, fallbackIndex?: number): string {
  if (!p) return fallbackIndex !== undefined ? String(fallbackIndex) : '1'
  const raw =
    p.queue_number ??
    p.queueNumber ??
    p.labQueueNumber ??
    p.orderNumber ??
    p.queue ??
    p.turn
  if (raw === undefined || raw === null || raw === '' || raw === 'undefined' || raw === 'null') {
    return fallbackIndex !== undefined ? String(fallbackIndex) : '1'
  }
  return String(raw)
}

function formatPatientIdentity(
  p: any,
  tvConfig: TvConfig,
  prefix: string,
  turn: string,
): string {
  const mode = tvConfig.displayPrivacyMode || (tvConfig.showPatientName ? 'patient_name' : 'turn_only')
  if (mode === 'patient_name' && p?.patientName) {
    return String(p.patientName)
  }
  if (mode === 'patient_code' && p?.patientCode && p.patientCode !== '••••') {
    return `كود ${p.patientCode}`
  }
  return `${prefix} #${turn}`
}

export function SmartHospitalTvDisplay({
  slug,
  clinic,
  tvConfig,
  themeMode,
  activeBranchName,
  currentTime,
  currentDateStr,
  currentPatient,
  nextWaitingPatients,
  totalWaitingCount,
  labQueue,
  wsConnected,
  isAudioEnabled,
  audioBlockedWarning,
  isFullscreen,
  activeAnnouncement,
  previewMode = false,
  onToggleAudio,
  onToggleTheme,
  onOpenSettings,
  onToggleFullscreen,
}: SmartHospitalTvDisplayProps) {
  const osReducedMotion = useReducedMotion()
  const isReducedMotion = osReducedMotion || tvConfig.motionLevel === 'reduced'
  const isFullMotion = !isReducedMotion && tvConfig.motionLevel === 'full'

  const isDark = themeMode === 'dark'
  const brandPrimary = tvConfig.clinicAccentColor || clinic?.primaryColor || '#087CF4'
  const brandSecondary = clinic?.secondaryColor || '#061A38'
  const labAccent = tvConfig.labAccentColor || '#14B8A6'

  const clinicHasLabFeature = Boolean(
    isClinicFeatureEnabled(clinic, 'dualTvScreen') ||
      isClinicFeatureEnabled(clinic, 'lab') ||
      isClinicFeatureEnabled(clinic, 'labBooking'),
  )
  const labAllowedAndEnabled =
    clinicHasLabFeature &&
    tvConfig.showLabSection !== false &&
    tvConfig.displayMode !== 'clinic_only'

  const effectiveMode: 'dual' | 'clinic_only' | 'lab_only' =
    tvConfig.displayMode === 'lab_only' && clinicHasLabFeature && tvConfig.showLabSection !== false
      ? 'lab_only'
      : labAllowedAndEnabled &&
        (tvConfig.displayMode === 'dual' ||
          tvConfig.displayMode === 'auto' ||
          Boolean(labQueue?.currentLabOrder) ||
          (labQueue?.totalWaitingLab || 0) > 0)
      ? 'dual'
      : 'clinic_only'

  const isClinicOpen = isClinicCurrentlyOpen(clinic)
  const visibleNextLimit = Math.min(10, Math.max(3, tvConfig.nextCount || 5))
  const visibleClinicNext = nextWaitingPatients.slice(0, visibleNextLimit)
  const currentLab = labQueue?.currentLabOrder || null
  const nextWaitingLab = (labQueue?.nextWaitingLabOrders || []).slice(0, visibleNextLimit)
  const clinicWaitingTotal = totalWaitingCount ?? nextWaitingPatients.length
  const labWaitingTotal = labQueue?.totalWaitingLab ?? nextWaitingLab.length

  const defaultTickerText = `أهلاً بكم في ${clinic?.clinicName || 'العيادة الطبية'} • نرجو من السادة المرضى الكرام الالتزام بأرقام الدور الموضحة بالشاشة • نتمنى لكم الشفاء العاجل ودوام الصحة والعافية.`
  const activeTickerText = tvConfig.tickerText?.trim() ? tvConfig.tickerText.trim() : defaultTickerText
  const activeInstructionsText = tvConfig.instructionsText?.trim()
    ? tvConfig.instructionsText.trim()
    : 'يُرجى الالتزام بالهدوء داخل صالة الانتظار وتجهيز كارت الكشف. سيتم إطلاق تنبيه صوتي والنداء التلقائي عند استدعاء كل دور.'

  const marqueeDuration =
    tvConfig.tickerSpeed === 'fast' ? '18s' : tvConfig.tickerSpeed === 'slow' ? '40s' : '28s'
  const marqueeAnimationClass =
    tvConfig.tickerDirection === 'ltr' ? 'animate-marquee-ltr' : 'animate-marquee-rtl'

  const bookingUrl = `https://yalla-clinic.com/clinic/${slug}`
  const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=${encodeURIComponent(bookingUrl)}`

  const isTvEnabled = !clinic || isClinicFeatureEnabled(clinic, 'tvScreen')
  if (clinic && !isTvEnabled && !previewMode) {
    return (
      <div
        className={`min-h-screen w-full flex flex-col items-center justify-center p-6 text-center select-none ${
          isDark ? 'bg-slate-950 text-white' : 'bg-slate-100 text-slate-900'
        }`}
        dir="rtl"
      >
        <div className="max-w-md w-full p-8 rounded-3xl border border-rose-500/20 bg-rose-500/5 backdrop-blur-xl shadow-2xl space-y-5">
          <div className="w-20 h-20 rounded-3xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center mx-auto text-rose-500 shadow-lg">
            <Tv className="w-10 h-10" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-black">شاشة التلفزيون الذكية غير مفعلة</h2>
            <p className="text-xs opacity-75 leading-relaxed">
              تم إيقاف خدمة شاشة الانتظار والنداء الصوتي لهذه العيادة من قبل إدارة المنصة أو باقة الاشتراك الحالية.
            </p>
          </div>
          <Link
            href={`/clinic/${slug}`}
            className="inline-flex items-center justify-center w-full h-11 rounded-2xl bg-primary text-white text-xs font-black shadow-md"
          >
            العودة لصفحة العيادة
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div
      dir="rtl"
      className={`${previewMode ? 'min-h-[680px] rounded-3xl border border-border' : 'min-h-screen'} w-full font-sans overflow-hidden flex flex-col justify-between select-none relative transition-colors duration-300 ${
        isDark ? 'bg-[#040B1A] text-white' : 'bg-slate-100 text-slate-900'
      }`}
    >
      {/* GPU-Friendly Animated Gradient Background & Light Streaks */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div
          className="absolute inset-0 opacity-90"
          style={{
            background: isDark
              ? `radial-gradient(circle at 82% 15%, ${brandPrimary}28 0%, transparent 45%), radial-gradient(circle at 15% 80%, ${labAccent}22 0%, transparent 45%), linear-gradient(135deg, #040B1A 0%, ${brandSecondary} 50%, #030917 100%)`
              : `radial-gradient(circle at 82% 15%, ${brandPrimary}18 0%, transparent 45%), radial-gradient(circle at 15% 80%, ${labAccent}14 0%, transparent 45%), linear-gradient(135deg, #F8FAFC 0%, #EFF6FF 50%, #F0FDFA 100%)`,
          }}
        />
        {!isReducedMotion && (
          <>
            <motion.div
              animate={{ opacity: [0.35, 0.7, 0.35], scale: [1, 1.08, 1] }}
              transition={{ duration: 8, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute -top-32 -right-32 w-[420px] h-[420px] rounded-full blur-[120px] will-change-transform"
              style={{ backgroundColor: `${brandPrimary}30` }}
            />
            {effectiveMode !== 'clinic_only' && (
              <motion.div
                animate={{ opacity: [0.3, 0.65, 0.3], scale: [1, 1.06, 1] }}
                transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut', delay: 1.5 }}
                className="absolute -bottom-32 -left-24 w-[400px] h-[400px] rounded-full blur-[130px] will-change-transform"
                style={{ backgroundColor: `${labAccent}26` }}
              />
            )}
          </>
        )}
        {isFullMotion && (
          <motion.div
            animate={{ x: ['-30%', '130%'] }}
            transition={{ duration: 11, repeat: Infinity, ease: 'linear' }}
            className="absolute top-24 left-0 w-72 h-[2px] opacity-35 will-change-transform"
            style={{
              background: `linear-gradient(90deg, transparent, ${brandPrimary}, transparent)`,
            }}
          />
        )}
      </div>

      {/* TOP HOSPITAL HEADER */}
      <header
        className={`relative z-20 px-6 lg:px-8 py-3.5 border-b backdrop-blur-xl flex flex-wrap items-center justify-between gap-4 shadow-lg ${
          isDark ? 'border-white/10 bg-slate-950/70' : 'border-slate-200/90 bg-white/85'
        }`}
      >
        <div className="flex items-center gap-4 min-w-0">
          <div
            className={`w-14 h-14 rounded-2xl border p-1.5 flex items-center justify-center shadow-md shrink-0 ${
              isDark ? 'bg-white/10 border-white/15' : 'bg-slate-50 border-slate-200'
            }`}
          >
            {clinic?.logoUrl ? (
              <img
                src={clinic.logoUrl}
                alt={clinic.clinicName || 'Clinic Logo'}
                className="w-full h-full object-contain rounded-xl"
              />
            ) : (
              <Stethoscope className="w-8 h-8" style={{ color: brandPrimary }} />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl lg:text-2xl font-black tracking-wide truncate">
                {clinic?.clinicName || 'العيادة الطبية'}
              </h1>
              <span
                className="text-xs font-black px-2.5 py-0.5 rounded-full border"
                style={{
                  backgroundColor: `${brandPrimary}1F`,
                  borderColor: `${brandPrimary}50`,
                  color: isDark ? '#7DD3FC' : brandPrimary,
                }}
              >
                {activeBranchName}
              </span>
              <span
                className={`inline-flex items-center gap-1 text-[0.6875rem] font-black px-2.5 py-0.5 rounded-full border ${
                  isClinicOpen
                    ? isDark
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : isDark
                    ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isClinicOpen ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'
                  }`}
                />
                {isClinicOpen ? 'مفتوحة الآن' : 'خارج مواعيد العمل'}
              </span>
            </div>
            <p className={`text-xs lg:text-sm font-semibold mt-0.5 ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
              {doctorDisplayName(clinic?.doctorName, true) || 'العيادة'} {clinic?.specialty ? `• ${clinic.specialty}` : ''}
            </p>
          </div>
        </div>

        {/* Animated ECG Heartbeat Divider (visible on desktop) */}
        <div className="hidden xl:flex items-center justify-center w-44 h-8 opacity-75">
          <svg viewBox="0 0 180 32" className="w-full h-full overflow-visible">
            <motion.path
              d="M0 16 L45 16 L54 16 L60 6 L68 27 L76 4 L84 22 L90 16 L180 16"
              fill="none"
              stroke={brandPrimary}
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={{ pathLength: 0.2, opacity: 0.5 }}
              animate={
                isReducedMotion
                  ? { pathLength: 1, opacity: 0.7 }
                  : { pathLength: [0, 1, 1], opacity: [0.3, 1, 0.35] }
              }
              transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
            />
          </svg>
        </div>

        {/* Digital Clock, Live Connection & Controls */}
        <div className="flex items-center gap-4 lg:gap-6">
          <div
            className={`hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-[0.6875rem] font-black ${
              wsConnected
                ? isDark
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : isDark
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                : 'bg-amber-50 border-amber-200 text-amber-700'
            }`}
          >
            {wsConnected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5 animate-pulse" />}
            <span>{wsConnected ? 'تحديث لحظي' : 'مزامنة احتياطية'}</span>
          </div>

          <div className="text-center font-mono">
            <div
              className="text-2xl lg:text-3xl font-black tracking-wider"
              style={{ color: isDark ? '#38BDF8' : brandPrimary }}
            >
              {currentTime || '--:--'}
            </div>
            <div className={`text-[0.6875rem] font-bold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              {currentDateStr}
            </div>
          </div>

          {!previewMode && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onToggleAudio}
                className={`p-2.5 rounded-xl border transition-all cursor-pointer ${
                  isAudioEnabled
                    ? isDark
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                      : 'bg-emerald-50 border-emerald-300 text-emerald-700'
                    : isDark
                    ? 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                    : 'bg-slate-100 border-slate-200 text-slate-600'
                }`}
                title={isAudioEnabled ? 'النداء الصوتي مفعل' : 'تفعيل النداء الصوتي'}
              >
                {isAudioEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
              </button>
              <button
                type="button"
                onClick={onToggleTheme}
                className={`p-2.5 rounded-xl border transition-all cursor-pointer ${
                  isDark
                    ? 'bg-white/5 hover:bg-white/10 border-white/10 text-amber-300'
                    : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-amber-600'
                }`}
                title={isDark ? 'الوضع الفاتح' : 'الوضع الداكن'}
              >
                {isDark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                className={`p-2.5 rounded-xl border transition-all cursor-pointer ${
                  isDark
                    ? 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300'
                    : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
                }`}
                title="إعدادات الشاشة والنداء"
              >
                <Settings className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={onToggleFullscreen}
                className={`p-2.5 rounded-xl border transition-all cursor-pointer ${
                  isDark
                    ? 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300'
                    : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
                }`}
                title="ملء الشاشة"
              >
                {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Autoplay / Audio Activation Banner */}
      {!previewMode && (!isAudioEnabled || audioBlockedWarning) && (
        <div
          className={`relative z-20 border-b px-6 py-2 text-center text-xs font-bold flex items-center justify-center gap-3 ${
            isDark ? 'bg-blue-600/30 border-blue-500/30 text-blue-100' : 'bg-blue-50 border-blue-200 text-blue-800'
          }`}
        >
          <Megaphone className="w-4 h-4 text-blue-400 animate-bounce" />
          <span>
            {audioBlockedWarning
              ? 'المتصفح منع التشغيل التلقائي للصوت — اضغط لتفعيل النداء الصوتي الآن'
              : 'انقر لتفعيل النداء الصوتي الآلي والرنين الطبي عند استدعاء كل دور'}
          </span>
          <button
            type="button"
            onClick={onToggleAudio}
            className="px-3 py-1 rounded-xl bg-blue-600 text-white font-black text-xs cursor-pointer hover:bg-blue-700 shadow-xs"
          >
            تفعيل الصوت الآن
          </button>
        </div>
      )}

      {/* MAIN CONTENT STAGE */}
      <main className="relative z-10 flex-1 px-6 lg:px-8 py-5 flex flex-col gap-5 justify-center">
        {effectiveMode === 'dual' ? (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
              {/* CLINIC EXAM HERO CARD */}
              <section
                className={`rounded-3xl border backdrop-blur-xl p-6 lg:p-8 flex flex-col justify-between relative overflow-hidden shadow-2xl ${
                  isDark ? 'bg-slate-900/65 border-white/15' : 'bg-white/90 border-slate-200'
                }`}
              >
                <div
                  className="absolute top-0 inset-x-0 h-1.5"
                  style={{ background: `linear-gradient(90deg, ${brandPrimary}, #22D3EE)` }}
                />
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="w-3.5 h-3.5 rounded-full animate-pulse"
                      style={{ backgroundColor: brandPrimary }}
                    />
                    <span className="text-base lg:text-lg font-black" style={{ color: isDark ? '#7DD3FC' : brandPrimary }}>
                      غرفة الكشف الطبي
                    </span>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-black border ${
                      currentPatient
                        ? isDark
                          ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200'
                          : 'bg-blue-50 border-blue-200 text-blue-700'
                        : isDark
                        ? 'bg-white/5 border-white/10 text-slate-400'
                        : 'bg-slate-100 border-slate-200 text-slate-600'
                    }`}
                  >
                    {currentPatient ? 'مشغولة الآن • كشف جاري' : 'جاهزة لاستدعاء المريض'}
                  </span>
                </div>

                <div className="py-6 flex flex-col items-center justify-center text-center min-h-[210px]">
                  <AnimatePresence mode="wait">
                    {currentPatient ? (
                      <motion.div
                        key={`clinic-${currentPatient.id}-${currentPatient.calledAt || getDisplayTurn(currentPatient)}`}
                        initial={isReducedMotion ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.92 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={isReducedMotion ? { opacity: 0 } : { opacity: 0, y: -20, scale: 0.95 }}
                        transition={{ type: 'spring', stiffness: 220, damping: 22 }}
                        className="flex flex-col items-center gap-3 w-full"
                      >
                        <div className="relative">
                          {!isReducedMotion && (
                            <div
                              className="absolute inset-0 rounded-3xl blur-2xl opacity-40"
                              style={{ backgroundColor: brandPrimary }}
                            />
                          )}
                          <div
                            className="relative px-10 py-4 rounded-3xl border-2 text-7xl lg:text-8xl font-black font-mono tracking-tight"
                            style={{
                              borderColor: `${brandPrimary}70`,
                              background: isDark ? `${brandPrimary}22` : `${brandPrimary}12`,
                              color: isDark ? '#FFFFFF' : brandPrimary,
                            }}
                          >
                            #{getDisplayTurn(currentPatient)}
                          </div>
                        </div>
                        <div className="text-2xl lg:text-3xl font-black mt-1">
                          {formatPatientIdentity(currentPatient, tvConfig, 'مريض دور', getDisplayTurn(currentPatient))}
                        </div>
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          <span className="px-3 py-1 rounded-full text-xs font-black bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                            {currentPatient.serviceName || 'كشف طبي'}
                          </span>
                          {currentPatient.isUrgent && (
                            <span className="px-3 py-1 rounded-full text-xs font-black bg-rose-500/20 text-rose-300 border border-rose-500/40">
                              حالة عاجلة
                            </span>
                          )}
                        </div>
                      </motion.div>
                    ) : (
                      <motion.div
                        key="clinic-empty"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        className="flex flex-col items-center gap-3 opacity-80"
                      >
                        <Stethoscope className="w-12 h-12" style={{ color: brandPrimary }} />
                        <p className="text-lg font-black">بانتظار استدعاء المريض القادم لغرفة الكشف</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <div className={`pt-3 border-t flex items-center justify-between text-xs font-bold ${isDark ? 'border-white/10 text-slate-300' : 'border-slate-200 text-slate-600'}`}>
                  <span>المنتظرون للكشف: {clinicWaitingTotal}</span>
                  <span>{doctorDisplayName(clinic?.doctorName, true) || 'العيادة'}</span>
                </div>
              </section>

              {/* MEDICAL LAB HERO CARD */}
              <section
                className={`rounded-3xl border backdrop-blur-xl p-6 lg:p-8 flex flex-col justify-between relative overflow-hidden shadow-2xl ${
                  isDark ? 'bg-slate-900/65 border-teal-500/30' : 'bg-white/90 border-teal-200'
                }`}
              >
                <div
                  className="absolute top-0 inset-x-0 h-1.5"
                  style={{ background: `linear-gradient(90deg, ${labAccent}, #10B981)` }}
                />
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="w-3.5 h-3.5 rounded-full bg-teal-400 animate-pulse" />
                    <span className={`text-base lg:text-lg font-black ${isDark ? 'text-teal-300' : 'text-teal-700'}`}>
                      معمل التحاليل الطبية
                    </span>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-black border ${
                      currentLab
                        ? isDark
                          ? 'bg-teal-500/15 border-teal-400/40 text-teal-200'
                          : 'bg-teal-50 border-teal-200 text-teal-700'
                        : isDark
                        ? 'bg-white/5 border-white/10 text-slate-400'
                        : 'bg-slate-100 border-slate-200 text-slate-600'
                    }`}
                  >
                    {currentLab ? 'سحب عينة جاري الآن' : 'المعمل جاهز لاستقبال المريض'}
                  </span>
                </div>

                <div className="py-6 flex flex-col items-center justify-center text-center min-h-[210px]">
                  <AnimatePresence mode="wait">
                    {currentLab ? (
                      <motion.div
                        key={`lab-${currentLab.id}-${currentLab.calledAt || currentLab.labQueueNumber}`}
                        initial={isReducedMotion ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.92 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={isReducedMotion ? { opacity: 0 } : { opacity: 0, y: -20, scale: 0.95 }}
                        transition={{ type: 'spring', stiffness: 220, damping: 22 }}
                        className="flex flex-col items-center gap-3 w-full"
                      >
                        <div className="relative">
                          {!isReducedMotion && (
                            <div
                              className="absolute inset-0 rounded-3xl blur-2xl opacity-40"
                              style={{ backgroundColor: labAccent }}
                            />
                          )}
                          <div
                            className={`relative px-10 py-4 rounded-3xl border-2 text-7xl lg:text-8xl font-black font-mono tracking-tight ${
                              isDark
                                ? 'border-teal-400/60 bg-teal-500/20 text-white'
                                : 'border-teal-500/50 bg-teal-50 text-teal-700'
                            }`}
                          >
                            #{currentLab.labQueueNumber || currentLab.orderNumber}
                          </div>
                        </div>
                        <div className="text-2xl lg:text-3xl font-black mt-1">
                          {formatPatientIdentity(
                            currentLab,
                            tvConfig,
                            'دور معمل',
                            String(currentLab.labQueueNumber || currentLab.orderNumber),
                          )}
                        </div>
                        <span className="px-4 py-1.5 rounded-full text-xs font-black bg-[#06B6D4]/20 text-cyan-200 border border-[#06B6D4]/40 shadow-sm">
                          «تفضل بالدخول إلى المعمل»
                        </span>
                      </motion.div>
                    ) : (
                      <motion.div
                        key="lab-empty"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        className="flex flex-col items-center gap-3 opacity-80"
                      >
                        <FlaskConical className="w-12 h-12 text-teal-400" />
                        <p className="text-lg font-black">معمل التحاليل بانتظار الدور التالي</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <div className={`pt-3 border-t flex items-center justify-between gap-2 text-xs font-bold ${isDark ? 'border-white/10 text-slate-300' : 'border-slate-200 text-slate-600'}`}>
                  <span>المنتظرون بالمعمل: {labWaitingTotal}</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {nextWaitingLab.slice(0, 4).map((ord: any) => (
                      <span
                        key={ord.id}
                        className={`px-2 py-0.5 rounded-lg font-mono text-[0.6875rem] font-black border ${
                          isDark
                            ? 'bg-teal-500/15 border-teal-500/30 text-teal-200'
                            : 'bg-teal-50 border-teal-200 text-teal-700'
                        }`}
                      >
                        #{ord.labQueueNumber || ord.orderNumber}
                      </span>
                    ))}
                  </div>
                </div>
              </section>
            </div>

            {/* STAGGERED UPCOMING WAITING STRIP + INSTRUCTIONS / QR */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
              <div
                className={`lg:col-span-8 rounded-3xl border backdrop-blur-xl p-4 lg:p-5 flex flex-col justify-between ${
                  isDark ? 'bg-slate-900/55 border-white/10' : 'bg-white/85 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2 text-sm font-black">
                    <Users className="w-4 h-4" style={{ color: brandPrimary }} />
                    <span>الأدوار القادمة بالكشف</span>
                  </div>
                  <span className="text-xs font-black px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30">
                    {clinicWaitingTotal} بالانتظار
                  </span>
                </div>
                {visibleClinicNext.length === 0 ? (
                  <p className="text-xs opacity-70 py-2">لا يوجد مرضى منتظرون في قائمة الكشف حالياً.</p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
                    {visibleClinicNext.map((p, idx) => {
                      const turn = getDisplayTurn(p, idx + 1)
                      return (
                        <motion.div
                          key={p.id || idx}
                          initial={isReducedMotion ? false : { opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: idx * 0.05 }}
                          className={`rounded-2xl border p-3 text-center ${
                            idx === 0
                              ? isDark
                                ? 'bg-blue-500/20 border-blue-400/40'
                                : 'bg-blue-50 border-blue-300'
                              : isDark
                              ? 'bg-white/5 border-white/10'
                              : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          <div className="text-2xl font-black font-mono">#{turn}</div>
                          <div className="text-[0.6875rem] font-bold truncate mt-0.5 opacity-85">
                            {formatPatientIdentity(p, tvConfig, 'دور', turn)}
                          </div>
                        </motion.div>
                      )
                    })}
                  </div>
                )}
              </div>

              <div
                className={`lg:col-span-4 rounded-3xl border backdrop-blur-xl p-4 lg:p-5 flex items-center justify-between gap-4 ${
                  isDark ? 'bg-slate-900/55 border-white/10' : 'bg-white/85 border-slate-200'
                }`}
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-black" style={{ color: isDark ? '#38BDF8' : brandPrimary }}>
                    <Sparkles className="w-4 h-4" />
                    <span>تعليمات صالة الانتظار</span>
                  </div>
                  <p className="text-xs leading-relaxed opacity-85 line-clamp-3">{activeInstructionsText}</p>
                </div>
                {tvConfig.showBookingQr && (
                  <div className="shrink-0 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm text-center">
                    <img src={qrImageUrl} alt="QR Booking" loading="lazy" decoding="async" className="w-16 h-16 object-contain" />
                    <span className="block text-[0.5625rem] font-black text-slate-700 mt-0.5">احجز وتابع دورك</span>
                  </div>
                )}
              </div>
            </div>
          </>
        ) : (
          /* SINGLE MODE: CLINIC ONLY OR LAB ONLY */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch flex-1">
            {/* HERO CARD (7 cols) */}
            <section
              className={`lg:col-span-7 rounded-3xl border backdrop-blur-xl p-8 flex flex-col justify-between relative overflow-hidden shadow-2xl ${
                isDark ? 'bg-slate-900/70 border-white/15' : 'bg-white/95 border-slate-200'
              }`}
            >
              {(() => {
                const isLabOnly = effectiveMode === 'lab_only'
                const accent = isLabOnly ? labAccent : brandPrimary
                const activeItem = isLabOnly ? currentLab : currentPatient
                const turnNum = activeItem
                  ? isLabOnly
                    ? String(activeItem.labQueueNumber || activeItem.orderNumber)
                    : getDisplayTurn(activeItem)
                  : null
                return (
                  <>
                    <div
                      className="absolute top-0 inset-x-0 h-2"
                      style={{
                        background: isLabOnly
                          ? `linear-gradient(90deg, ${labAccent}, #10B981)`
                          : `linear-gradient(90deg, ${brandPrimary}, #22D3EE)`,
                      }}
                    />
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <span className="w-3.5 h-3.5 rounded-full animate-pulse" style={{ backgroundColor: accent }} />
                        <span className="text-lg font-black" style={{ color: isDark ? '#7DD3FC' : accent }}>
                          {isLabOnly ? 'معمل التحاليل الطبية' : 'غرفة الكشف الطبي'}
                        </span>
                      </div>
                      <span className="px-3.5 py-1 rounded-full text-xs font-black bg-white/10 border border-white/15">
                        {activeItem ? 'الدور الحالي • تفضل بالدخول' : 'الغرفة متاحة'}
                      </span>
                    </div>

                    <div className="py-10 flex flex-col items-center justify-center text-center">
                      <AnimatePresence mode="wait">
                        {activeItem && turnNum ? (
                          <motion.div
                            key={`single-${activeItem.id}-${activeItem.calledAt || turnNum}`}
                            initial={isReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.9, y: 24 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={isReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: -20 }}
                            transition={{ type: 'spring', stiffness: 210, damping: 20 }}
                            className="flex flex-col items-center gap-4"
                          >
                            <div
                              className="px-14 py-6 rounded-3xl border-2 text-8xl lg:text-9xl font-black font-mono shadow-2xl"
                              style={{
                                borderColor: `${accent}80`,
                                background: `${accent}20`,
                                color: isDark ? '#FFFFFF' : accent,
                              }}
                            >
                              #{turnNum}
                            </div>
                            <div className="text-3xl font-black">
                              {formatPatientIdentity(activeItem, tvConfig, isLabOnly ? 'معمل' : 'مريض دور', turnNum)}
                            </div>
                            <span className="px-4 py-1.5 rounded-full text-sm font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                              {isLabOnly ? 'برجاء التوجه إلى معمل التحاليل' : activeItem.serviceName || 'كشف طبي'}
                            </span>
                          </motion.div>
                        ) : (
                          <motion.div
                            key="single-empty"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            className="flex flex-col items-center gap-4 opacity-80"
                          >
                            {isLabOnly ? (
                              <FlaskConical className="w-16 h-16 text-teal-400" />
                            ) : (
                              <Stethoscope className="w-16 h-16" style={{ color: brandPrimary }} />
                            )}
                            <p className="text-2xl font-black">
                              {isLabOnly ? 'معمل التحاليل بانتظار استدعاء المريض القادم' : 'عيادة الطبيب بانتظار استدعاء المريض القادم'}
                            </p>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>

                    <div className={`pt-4 border-t flex items-center justify-between text-xs font-bold ${isDark ? 'border-white/10 text-slate-300' : 'border-slate-200 text-slate-600'}`}>
                      <span>{doctorDisplayName(clinic?.doctorName, true) || 'العيادة'}</span>
                      <span>إجمالي المنتظرين: {isLabOnly ? labWaitingTotal : clinicWaitingTotal}</span>
                    </div>
                  </>
                )
              })()}
            </section>

            {/* SIDE WAITING LIST + INSTRUCTIONS + QR (5 cols) */}
            <aside className="lg:col-span-5 flex flex-col gap-4">
              <div
                className={`flex-1 rounded-3xl border backdrop-blur-xl p-6 flex flex-col justify-between ${
                  isDark ? 'bg-slate-900/65 border-white/10' : 'bg-white/90 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-base font-black flex items-center gap-2">
                    <Clock className="w-4 h-4" style={{ color: brandPrimary }} />
                    <span>الأدوار القادمة بالانتظار</span>
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-amber-500/15 text-amber-400 border border-amber-500/30">
                    {effectiveMode === 'lab_only' ? labWaitingTotal : clinicWaitingTotal} بالانتظار
                  </span>
                </div>
                <div className="space-y-2.5 flex-1">
                  {(effectiveMode === 'lab_only' ? nextWaitingLab : visibleClinicNext).length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center py-8 opacity-65 text-center">
                      <CheckCircle2 className="w-10 h-10 mb-2 text-emerald-400" />
                      <span className="text-sm font-bold">لا يوجد مرضى منتظرون حالياً</span>
                    </div>
                  ) : (
                    (effectiveMode === 'lab_only' ? nextWaitingLab : visibleClinicNext).map((item: any, idx: number) => {
                      const turn = getDisplayTurn(item, idx + 1)
                      return (
                        <motion.div
                          key={item.id || idx}
                          initial={isReducedMotion ? false : { opacity: 0, x: -12 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: idx * 0.05 }}
                          className={`p-3.5 rounded-2xl border flex items-center justify-between ${
                            idx === 0
                              ? isDark
                                ? 'bg-blue-500/15 border-blue-400/40'
                                : 'bg-blue-50 border-blue-200'
                              : isDark
                              ? 'bg-white/5 border-white/10'
                              : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <span className="text-2xl font-black font-mono">#{turn}</span>
                            <span className="text-sm font-bold">
                              {formatPatientIdentity(item, tvConfig, 'دور', turn)}
                            </span>
                          </div>
                          <span className="text-[0.6875rem] font-black px-2.5 py-1 rounded-full bg-white/10">
                            {idx === 0 ? 'التالي مباشرة' : 'بالانتظار'}
                          </span>
                        </motion.div>
                      )
                    })
                  )}
                </div>
              </div>

              <div
                className={`rounded-3xl border backdrop-blur-xl p-5 flex items-center justify-between gap-4 ${
                  isDark ? 'bg-slate-900/65 border-white/10' : 'bg-white/90 border-slate-200'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-black" style={{ color: isDark ? '#38BDF8' : brandPrimary }}>
                    <QrCode className="w-4 h-4" />
                    <span>تعليمات صالة الانتظار</span>
                  </div>
                  <p className="text-xs leading-relaxed opacity-85">{activeInstructionsText}</p>
                </div>
                {tvConfig.showBookingQr && (
                  <div className="shrink-0 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm text-center">
                    <img src={qrImageUrl} alt="QR Booking" loading="lazy" decoding="async" className="w-16 h-16 object-contain" />
                    <span className="block text-[0.5625rem] font-black text-slate-700 mt-0.5">احجز الآن</span>
                  </div>
                )}
              </div>
            </aside>
          </div>
        )}
      </main>

      {/* BOTTOM NEWS TICKER */}
      <footer
        className={`relative z-20 border-t py-3 px-6 flex items-center gap-4 overflow-hidden ${
          isDark ? 'bg-slate-950/85 border-white/10' : 'bg-white/95 border-slate-200'
        }`}
      >
        <div
          className="shrink-0 px-3.5 py-1 rounded-xl text-xs font-black text-white flex items-center gap-1.5 shadow-sm"
          style={{ backgroundColor: brandPrimary }}
        >
          <Megaphone className="w-3.5 h-3.5" />
          <span>تنويه العيادة</span>
        </div>
        <div className="flex-1 overflow-hidden whitespace-nowrap">
          <div
            className={`inline-block text-sm font-bold ${marqueeAnimationClass}`}
            style={{ animationDuration: marqueeDuration }}
          >
            {activeTickerText} &nbsp;&nbsp;&nbsp;•&nbsp;&nbsp;&nbsp; {activeTickerText}
          </div>
        </div>
      </footer>

      {/* CINEMATIC CALL ANNOUNCEMENT OVERLAY */}
      <AnimatePresence>
        {activeAnnouncement && (
          <motion.div
            key={activeAnnouncement.id}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-slate-950/85 backdrop-blur-2xl"
          >
            {(() => {
              const isLabCall = activeAnnouncement.destination === 'lab'
              const callColor = isLabCall ? labAccent : brandPrimary
              return (
                <motion.div
                  initial={isReducedMotion ? { opacity: 0 } : { scale: 0.78, y: 30, opacity: 0 }}
                  animate={{ scale: 1, y: 0, opacity: 1 }}
                  exit={isReducedMotion ? { opacity: 0 } : { scale: 0.9, y: -20, opacity: 0 }}
                  transition={{ type: 'spring', stiffness: 240, damping: 20 }}
                  className="relative max-w-2xl w-full rounded-[2.5rem] border-2 p-10 text-center text-white shadow-2xl overflow-hidden"
                  style={{
                    borderColor: `${callColor}AA`,
                    background: `radial-gradient(circle at top, ${callColor}45 0%, #071329 75%)`,
                  }}
                >
                  {!isReducedMotion && (
                    <motion.div
                      animate={{ scale: [1, 1.5, 1], opacity: [0.45, 0, 0.45] }}
                      transition={{ duration: 2.2, repeat: Infinity }}
                      className="absolute inset-0 m-auto w-72 h-72 rounded-full pointer-events-none"
                      style={{ border: `3px solid ${callColor}` }}
                    />
                  )}

                  <div className="relative z-10 flex flex-col items-center gap-5">
                    <div
                      className="w-20 h-20 rounded-3xl flex items-center justify-center shadow-xl"
                      style={{ backgroundColor: callColor }}
                    >
                      {isLabCall ? (
                        <FlaskConical className="w-10 h-10 text-white animate-bounce" />
                      ) : (
                        <Stethoscope className="w-10 h-10 text-white animate-bounce" />
                      )}
                    </div>

                    <span className="px-5 py-1.5 rounded-full text-sm font-black bg-white/15 border border-white/25 tracking-wide">
                      نداء آلي • تفضل بالدخول الآن
                    </span>

                    <div className="text-8xl sm:text-9xl font-black font-mono tracking-tight drop-shadow-2xl">
                      #{activeAnnouncement.turnNumber}
                    </div>

                    <div className="text-3xl font-black">
                      {formatPatientIdentity(
                        activeAnnouncement,
                        tvConfig,
                        isLabCall ? 'مريض معمل' : 'مريض رقم',
                        String(activeAnnouncement.turnNumber),
                      )}
                    </div>

                    <div
                      className="mt-2 px-8 py-3 rounded-2xl text-xl font-black shadow-lg"
                      style={{ backgroundColor: callColor }}
                    >
                      {isLabCall ? 'الوجهة: معمل التحاليل الطبية' : 'الوجهة: غرفة الكشف الطبي'}
                    </div>
                  </div>
                </motion.div>
              )
            })()}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
