'use client'

import React, { useState, useEffect, useRef } from 'react'
import {
  RotateCw,
  X,
  Clock,
  AlertCircle,
  Search,
  ExternalLink,
  MapPin,
  Calendar,
  Sparkles,
  UserCheck
} from 'lucide-react'
import type { PatientQueueStatusResult } from '@/lib/queueCalculations'
import { ClinicLogo } from '@/components/clinic/ClinicLogo'
import Link from 'next/link'
import { getClinicTrackUrl } from '@/lib/clinicUrls'
import { PhoneInputWithCountry } from '@/components/ui/PhoneInputWithCountry'
import { normalizePhoneDigits } from '@/lib/countryPhoneHelper'
import { useLanguage } from '@/context/LanguageContext'
import { Modal } from '@/components/ui/modal'

export function PatientLiveTurn({
  clinic,
  clinicId: propClinicId,
  slug: propSlug,
  patientPhone: propPhone,
  patientName: propName,
  appointmentId: propApptId,
  onClose
}: {
  clinic?: any
  clinicId?: string
  slug?: string
  patientPhone?: string
  patientName?: string
  appointmentId?: string
  onClose?: () => void
}) {
  const { isRtl, dir, tDynamic } = useLanguage()
  const slug = (propSlug || clinic?.slug || propClinicId || clinic?.id || '').toLowerCase()

  // Fresh search state: Always start empty on fresh search unless explicitly passed as a prop!
  const [activePhone, setActivePhone] = useState<string>(() => {
    return propPhone ? propPhone.trim() : ''
  })

  const [inputPhone, setInputPhone] = useState<string>(() => {
    return propPhone ? propPhone.trim() : ''
  })

  const [activeApptId, setActiveApptId] = useState<string>(propApptId || '')
  const [isManualSearch, setIsManualSearch] = useState<boolean>(!propPhone && !propApptId)
  const [otherDateAppt, setOtherDateAppt] = useState<any>(null)
  const [myAppt, setMyAppt] = useState<any>(null)
  const [refresh, setRefresh] = useState(0)
  const [lookupFailed, setLookupFailed] = useState(false)
  const liveResult: PatientQueueStatusResult | null = myAppt?.queueInfo || null
  const [loading, setLoading] = useState<boolean>(Boolean(propPhone || propApptId))
  const [searchError, setSearchError] = useState<string>('')
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false)

  const inputRef = useRef<HTMLInputElement>(null)

  // 2. React to prop updates from parent
  useEffect(() => {
    if (propPhone) {
      setActivePhone(propPhone)
      setInputPhone(propPhone)
      setIsManualSearch(false)
      setLoading(true)
    }
    if (propApptId) {
      setActiveApptId(propApptId)
      setIsManualSearch(false)
      setLoading(true)
    }
  }, [propPhone, propApptId])

  // Focus input when manual search is active
  useEffect(() => {
    if (isManualSearch || !activePhone) {
      const timer = setTimeout(() => {
        inputRef.current?.focus()
      }, 150)
      return () => clearTimeout(timer)
    }
  }, [isManualSearch, activePhone])

  useEffect(() => {
    if (!activePhone && !activeApptId) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    const search = new URLSearchParams(activeApptId ? { appointmentId: activeApptId } : { phone: activePhone })
    search.set('view', 'live-turn')
    async function update() {
      try {
        const response = await fetch(`/api/clinic/${encodeURIComponent(slug)}/queue?${search}`, {
          cache: 'no-store', signal: controller.signal
        })
        if (!response.ok) throw new Error('Queue unavailable')
        const data = await response.json()
        if (!data.success || !Array.isArray(data.matchingAppointments)) throw new Error('Queue unavailable')
        if (controller.signal.aborted) return
        const matches = data.matchingAppointments.filter((a: any) => a.status !== 'cancelled' && a.status !== 'no_show')
        const current = matches.find((a: any) => a.isToday && a.status !== 'completed') || matches.find((a: any) => a.isToday)
        if (current?.id && !activeApptId) {
          search.delete('phone')
          search.set('appointmentId', current.id)
        }
        setMyAppt(current || null)
        setOtherDateAppt(current ? null : matches.find((a: any) => a.isFuture) || null)
        setLookupFailed(false)
      } catch {
        if (!controller.signal.aborted) setLookupFailed(true)
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
          setIsRefreshing(false)
          timer = setTimeout(update, 15000)
        }
      }
    }
    void update()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [slug, activePhone, activeApptId, refresh])

  const handlePhoneSearch = (e: React.FormEvent) => {
    e.preventDefault()
    const clean = inputPhone.trim()
    if (!/^\d{7,15}$/.test(normalizePhoneDigits(clean).replace(/[^0-9]/g, ''))) {
      setSearchError(isRtl ? 'يرجى إدخال رقم الهاتف' : 'Please enter a valid phone number')
      return
    }
    setSearchError('')
    setLoading(true)
    setIsManualSearch(false)
    setActiveApptId('')
    setActivePhone(clean)
  }

  const handleStartManualSearch = () => {
    setIsManualSearch(true)
    setActivePhone('')
    setInputPhone('')
    setActiveApptId('')
    setMyAppt(null)
    setOtherDateAppt(null)
    setSearchError('')
    setLoading(false)
  }

  const handleRefresh = () => {
    setIsRefreshing(true)
    setRefresh(value => value + 1)
  }

  // Calculate circular gauge offset
  const maxTurn = Math.max(10, (liveResult?.aheadCount || 0) + 3)
  const currentAhead = liveResult?.aheadCount || 0
  const progress = liveResult?.isCurrentTurn
    ? 1
    : liveResult?.status === 'completed'
    ? 1
    : Math.max(0.1, (maxTurn - currentAhead) / maxTurn)
  const dashOffset = (301.59 * (1 - progress)).toFixed(1)

  const patientDisplayName = myAppt?.patientName || propName || (isRtl ? 'المريض' : 'Patient')
  const englishStatusLabel = liveResult?.status === 'completed'
    ? 'Consultation completed'
    : liveResult?.isCurrentTurn
    ? 'Your turn now — please enter'
    : liveResult?.isNextInLine
    ? 'You are next in line'
    : liveResult?.status === 'skipped' || liveResult?.status === 'no_show'
    ? 'Skipped / Deferred'
    : liveResult?.status === 'cancelled'
    ? 'Booking cancelled'
    : 'In the waiting queue'
  const branchLabel = (name?: string) => (name ? tDynamic(name) : (isRtl ? 'الفرع الرئيسي' : 'Main Branch'))

  return (
    <Modal
      open
      onClose={onClose}
      dismissible={!!onClose}
      showClose={false}
      size="xs"
      mobile="fullscreen"
      dir={dir}
      aria-label={isRtl ? 'متابعة الدور لحظيًا' : 'Live turn tracking'}
      className="dark max-w-[420px] border-sky-400/25 bg-gradient-to-b from-[#071529] via-[#091b34] to-[#051020] text-white sm:rounded-[40px]"
    >
      <div className="yc-body space-y-5 !p-6">
        {/* Top Bar */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="relative flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
            </span>
            <span className="text-[11px] font-bold text-sky-300">{isRtl ? 'مباشر ولحظي' : 'Live'}</span>
          </div>

          <div dir="ltr" className="shrink-0">
            <ClinicLogo size="md" variant="dark" />
          </div>

          {onClose ? (
            <button
              onClick={onClose}
              aria-label={isRtl ? 'إغلاق' : 'Close'}
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-300 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <div className="w-9" />
          )}
        </div>

        {/* 1. Search Form: When no phone is set OR user requested manual search */}
        {((!activePhone && !activeApptId) || isManualSearch) ? (
          <div className="py-6 space-y-4 text-center">
            <div className="w-14 h-14 rounded-2xl bg-sky-500/15 border border-sky-400/30 text-sky-400 flex items-center justify-center mx-auto">
              <Search className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-lg font-black text-white">{isRtl ? 'تتبع دورك المباشر في العيادة' : 'Track your live turn at the clinic'}</h3>
              <p className="text-xs text-slate-300 mt-1">
                {isRtl ? 'أدخل رقم الهاتف المسجل بالحجز لعرض ترتيبك في قائمة الانتظار فوراً' : 'Enter the phone number used for your booking to see your place in the queue instantly'}
              </p>
            </div>

            <form onSubmit={handlePhoneSearch} className="space-y-3">
              <PhoneInputWithCountry
                value={inputPhone}
                onChange={(fullNumber) => {
                  setInputPhone(fullNumber)
                  setSearchError('')
                }}
                size="md"
              />
              {searchError && <p className="text-xs font-bold text-rose-400">{searchError}</p>}
              <button
                type="submit"
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#0066dc] to-[#00a8e8] text-white font-extrabold text-sm shadow-lg hover:shadow-xl transition-all cursor-pointer"
              >
                {isRtl ? 'تتبع الدور الآن' : 'Track my turn'}
              </button>
            </form>
          </div>
        ) : loading ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3">
            <RotateCw className="w-8 h-8 animate-spin text-sky-400" />
            <span className="text-xs font-bold text-sky-200">{isRtl ? 'جاري قراءة بيانات الانتظار المباشرة...' : 'Loading live queue data...'}</span>
          </div>
        ) : lookupFailed ? (
          <div role="alert" className="space-y-3 py-6 text-center">
            <p>{isRtl ? 'تعذر الاتصال بمتابعة الدور. جرّب مرة تانية.' : 'Unable to connect to live queue tracking. Please try again.'}</p>
            <button type="button" onClick={handleRefresh}>{isRtl ? 'إعادة المحاولة' : 'Retry'}</button>
            <button type="button" onClick={handleStartManualSearch}>{isRtl ? 'البحث برقم آخر' : 'Search another number'}</button>
          </div>
        ) : !myAppt ? (
          /* 2. No Today Appointment Found */
          otherDateAppt ? (
            /* 2A. Found Appointment on ANOTHER Date */
            <div className="py-5 space-y-4 text-center">
              <div className="w-14 h-14 rounded-2xl bg-sky-500/20 border border-sky-400/40 text-sky-300 flex items-center justify-center mx-auto">
                <Calendar className="w-7 h-7" />
              </div>
              <div>
                <h3 className="text-lg font-black text-white">{isRtl ? 'لديك حجز مؤكد لتاريخ قادم!' : 'You have a confirmed upcoming booking!'}</h3>
                <p className="text-xs text-slate-300 mt-1">
                  {isRtl ? 'عثرنا على حجزك المسجل برقم' : 'We found your booking for'} (<strong dir="ltr">{activePhone}</strong>):
                </p>
              </div>

              {/* Booking preview card */}
              <div className="bg-[#0c213d] rounded-2xl p-4 border border-sky-400/25 space-y-2 text-start">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">{isRtl ? 'اسم المريض:' : 'Patient name:'}</span>
                  <span className="text-sm font-bold text-white">{otherDateAppt.patientName}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">{isRtl ? 'تاريخ الحجز:' : 'Booking date:'}</span>
                  <span className="text-sm font-black text-sky-300 font-mono">{otherDateAppt.date}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">{isRtl ? 'الفرع:' : 'Branch:'}</span>
                  <span className="text-xs font-bold text-slate-200">{branchLabel(otherDateAppt.branchName)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">{isRtl ? 'رقم الدور المعتمد:' : 'Confirmed queue number:'}</span>
                  <span className="text-base font-black text-emerald-400 font-mono">#{otherDateAppt.queue_number || '—'}</span>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-sky-950/60 border border-sky-500/20 text-sky-200 text-xs leading-relaxed text-start">
                💡 <strong className="text-white">{isRtl ? 'ملاحظة هامة:' : 'Important:'}</strong>{' '}
                {isRtl
                  ? `يبدأ تتبع الانتظار اللحظي وحساب دقائق الدخول المتوقعة تلقائياً في يوم موعد الكشف (${otherDateAppt.date}).`
                  : `Live queue tracking and estimated entry time start automatically on the day of your appointment (${otherDateAppt.date}).`}
              </div>

              <div className="pt-2 flex flex-col gap-2">
                <Link
                  href={getClinicTrackUrl(slug, undefined, { appointmentId: otherDateAppt.id })}
                  onClick={onClose}
                  className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#0066dc] to-[#00a8e8] text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow hover:opacity-95 transition-all"
                >
                  <span>{isRtl ? 'عرض تذكرة الحجز الكاملة' : 'View full booking ticket'}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </Link>
                <button
                  type="button"
                  onClick={handleStartManualSearch}
                  className="w-full py-2.5 rounded-2xl bg-white/10 text-slate-200 font-bold text-xs hover:bg-white/15 transition-colors cursor-pointer"
                >
                  {isRtl ? 'البحث برقم هاتف آخر' : 'Search another phone number'}
                </button>
                {onClose && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="w-full py-2 rounded-2xl bg-transparent text-slate-400 font-bold text-xs hover:text-white"
                  >
                    {isRtl ? 'إغلاق' : 'Close'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            /* 2B. Truly No Appointment Found for this Phone */
            <div className="py-6 space-y-4 text-center">
              <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-400/30 text-amber-400 flex items-center justify-center mx-auto">
                <AlertCircle className="w-7 h-7" />
              </div>
              <div>
                <h3 className="text-lg font-black text-white">{isRtl ? 'لا يوجد حجز مسجل لهذا الرقم' : 'No booking found for this number'}</h3>
                <p className="text-xs text-slate-300 mt-1">
                  {isRtl ? 'لم نجد حجزاً نشطاً لرقم الهاتف' : 'We could not find an active booking for'} (<strong dir="ltr">{activePhone}</strong>){isRtl ? ' في هذه العيادة.' : ' at this clinic.'}
                </p>
              </div>
              <div className="pt-2 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleStartManualSearch}
                  className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#0066dc] to-[#00a8e8] text-white font-extrabold text-xs hover:opacity-95 transition-all cursor-pointer"
                >
                  {isRtl ? 'البحث برقم هاتف آخر' : 'Search another phone number'}
                </button>
                {onClose && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="w-full py-2.5 rounded-2xl bg-white/10 text-slate-300 font-bold text-xs hover:bg-white/20 transition-colors"
                  >
                    {isRtl ? 'إغلاق' : 'Close'}
                  </button>
                )}
              </div>
            </div>
          )
        ) : (
          /* 3. Live Queue View When Appointment is Found */
          <div className="space-y-4">
            {/* Patient Header */}
            <div className="flex items-center justify-between bg-white/5 p-3 rounded-2xl border border-white/10">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-full bg-sky-500/20 border-2 border-sky-400 flex items-center justify-center font-black text-sky-300 text-base">
                  {patientDisplayName.charAt(0)}
                </div>
                <div>
                  <div className="text-xs text-sky-300/90 font-medium">{isRtl ? 'أهلاً بك' : 'Welcome'}</div>
                  <div className="text-sm font-black text-white">{patientDisplayName}</div>
                </div>
              </div>
              <div className="text-end text-xs text-slate-300">
                <span className="font-bold block text-sky-400">
                  {branchLabel(myAppt.branchName)}
                </span>
                <span className="text-[10px] text-slate-400 font-mono" dir="ltr">
                  {myAppt.phone}
                </span>
              </div>
            </div>

            {/* Main Queue Card */}
            <div className="bg-[#0c213d]/90 backdrop-blur-xl rounded-[28px] p-5 border border-sky-400/20 shadow-2xl space-y-4">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <button
                  onClick={handleRefresh}
                  title={isRtl ? 'تحديث فوري' : 'Refresh now'}
                  aria-label={isRtl ? 'تحديث فوري' : 'Refresh now'}
                  className="text-slate-400 hover:text-white transition-colors cursor-pointer"
                >
                  <RotateCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-sky-400' : ''}`} />
                </button>
                <span className="font-bold text-sm text-sky-100">
                  {liveResult?.status === 'completed'
                    ? (isRtl ? 'الكشف الطبي منتهي' : 'Consultation completed')
                    : liveResult?.isCurrentTurn
                    ? (isRtl ? 'حان دورك الآن!' : "It's your turn now!")
                    : (isRtl ? 'ترتيبك في قائمة الانتظار' : 'Your place in the queue')}
                </span>
                <span className="w-4" />
              </div>

              {/* Circular Neon Ring Gauge */}
              <div className="relative w-40 h-40 mx-auto flex items-center justify-center">
                <svg className="w-full h-full -rotate-90 transform" viewBox="0 0 120 120">
                  <circle cx="60" cy="60" r="48" stroke="rgba(56, 189, 248, 0.14)" strokeWidth="10" fill="transparent" />
                  <circle
                    cx="60"
                    cy="60"
                    r="48"
                    stroke="#00d4ff"
                    strokeWidth="10"
                    strokeDasharray="301.59"
                    strokeDashoffset={dashOffset}
                    strokeLinecap="round"
                    fill="transparent"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-4xl font-black text-white drop-shadow-[0_0_14px_rgba(56,189,248,0.65)] font-mono">
                    #{myAppt.queue_number}
                  </span>
                  <span className="text-[10px] font-bold text-sky-300 mt-1">{isRtl ? 'تذكرة الحجز' : 'Booking ticket'}</span>
                </div>
              </div>

              {/* Status Pill */}
              <div className="text-center -mt-1">
                <span
                  className={`text-xs font-bold px-4 py-1.5 rounded-full border ${
                    liveResult?.status === 'completed'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
                      : liveResult?.isCurrentTurn
                      ? 'bg-emerald-500/25 text-emerald-300 border-emerald-400/40 animate-pulse'
                      : 'bg-sky-500/15 text-sky-300 border-sky-400/25'
                  }`}
                >
                  {isRtl ? (liveResult?.statusLabel || 'في قائمة الانتظار') : englishStatusLabel}
                </span>
              </div>

              {/* Metrics */}
              {liveResult?.status !== 'completed' && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="bg-[#08172c] rounded-2xl p-3 text-center border border-white/5">
                    <div className="text-base font-black text-white">
                      <span className="text-lg text-sky-400 font-mono">
                        {liveResult?.estimatedWaitMins ?? (currentAhead * 15)}
                      </span>{' '}
                      {isRtl ? 'دقيقة' : 'min'}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{isRtl ? 'الوقت المتوقع' : 'Estimated wait'}</div>
                  </div>
                  <div className="bg-[#08172c] rounded-2xl p-3 text-center border border-white/5">
                    <div className="text-lg font-black text-sky-400 font-mono">
                      {liveResult?.aheadCount ?? 0}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{isRtl ? 'مرضى أمامك' : 'Patients ahead'}</div>
                  </div>
                </div>
              )}

              {/* Currently with Doctor (Only when not completed) */}
              {liveResult?.status !== 'completed' && myAppt?.status !== 'completed' && (
                liveResult?.currentPatientExamining ? (
                  <div className="bg-sky-950/40 border border-sky-500/20 rounded-2xl p-2.5 text-center text-xs text-sky-200">
                    <span>{isRtl ? 'المريض حالياً بغرفة الكشف: ' : 'Now in the consultation room: '}</span>
                    <strong className="text-white font-mono ms-1">
                      {Number(liveResult.currentPatientExamining.queueNumber) === Number(myAppt.queue_number)
                        ? (isRtl ? 'أنت الآن مع الطبيب' : 'You are with the doctor now')
                        : `#${liveResult.currentPatientExamining.queueNumber}`}
                    </strong>
                  </div>
                ) : (
                  <div className="bg-sky-950/40 border border-sky-500/20 rounded-2xl p-2.5 text-center text-xs text-slate-300">
                    <span>{isRtl ? 'المريض حالياً بغرفة الكشف: ' : 'Now in the consultation room: '}</span>
                    <span className="text-sky-300 font-bold ms-1">{isRtl ? 'في انتظار بدء الكشف' : 'Waiting for consultations to start'}</span>
                  </div>
                )
              )}

              {/* Action Buttons */}
              <div className="pt-1 space-y-2">
                <Link
                  href={getClinicTrackUrl(slug, undefined, { appointmentId: myAppt.id })}
                  onClick={onClose}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#0066dc] to-[#00a8e8] text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow hover:opacity-95 transition-all"
                >
                  <span>{isRtl ? 'صفحة المتابعة الكاملة' : 'Full tracking page'}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </Link>
                <button
                  type="button"
                  onClick={handleStartManualSearch}
                  className="w-full py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 font-bold text-[11px] transition-colors cursor-pointer"
                >
                  {isRtl ? 'تبديل المريض / البحث برقم آخر' : 'Switch patient / search another number'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
