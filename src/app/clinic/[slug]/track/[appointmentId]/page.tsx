'use client'

import { use, useEffect, useState, useMemo, useRef } from 'react'
import { watchPublicClinicProfile } from '@/lib/clinic-profile-client'
import {
  calculatePatientLivePosition,
  PatientQueueStatusResult,
  formatEstimatedTime
} from '@/lib/queueCalculations'
import { playNotificationSound } from '@/lib/notificationService'
import {
  connectClinicQueueWebSocket,
  mergeQueueWatermark,
  shouldAcceptQueueSnapshot,
  subscribeClinicQueueSignal,
  type QueueWatermark,
} from '@/lib/queueSync'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Activity, Clock, CheckCircle2, Zap, MapPin, Phone,
  Users, Calendar, Sparkles, Navigation, MessageCircle, AlertCircle, Receipt,
  UserCheck, ShieldCheck, FileText, Stethoscope
} from 'lucide-react'
import { ClinicLogo } from '@/components/clinic/ClinicLogo'
import { PatientHeroAura, EcgPulseLine } from '@/components/clinic/patient/YallaPatientMotion'
import { ClinicLoading } from '@/components/clinic/ClinicLoading'
import { formatCairo12Hour } from '@/lib/queue-calculator'
import { InvoiceView } from '@/components/clinic/InvoiceView'
import { NotificationCenter } from '@/components/clinic/NotificationCenter'
import { PatientPushNotificationManager } from '@/components/clinic/PatientPushNotificationManager'
import { ThemeToggle } from '@/components/common/ThemeToggle'
import { LanguageToggle } from '@/components/common/LanguageToggle'
import { useLanguage } from '@/context/LanguageContext'
import { toast } from 'sonner'
import { LatchedModal } from '@/components/ui/modal'
import { AppointmentChangeModal } from '@/components/clinic/reception/AppointmentChangeModal'

export default function TrackPatientPage({ params }: { params: Promise<{ slug: string; appointmentId: string }> }) {
  const resolvedParams = use(params)
  const { slug, appointmentId } = resolvedParams
  const { dir, t, isRtl, tDynamic } = useLanguage()

  const [appointment, setAppointment] = useState<any>(null)
  const [serverQueueInfo, setServerQueueInfo] = useState<PatientQueueStatusResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [clinic, setClinic] = useState<any>(null)
  const [branchData, setBranchData] = useState<any>(null)
  const [showInvoiceModal, setShowInvoiceModal] = useState(false)
  const [changeMode, setChangeMode] = useState<'cancel' | 'reschedule' | null>(null)

  // Tell the clinic, once per booking, that the patient followed the turn.
  useEffect(() => {
    const key = `yc_track_open:${appointmentId}`
    try { if (localStorage.getItem(key)) return } catch { /* private mode */ }
    fetch(`/api/clinic/${encodeURIComponent(slug)}/track-open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      keepalive: true,
      body: JSON.stringify({ appointmentId }),
    }).then((r) => { if (r.ok) localStorage.setItem(key, '1') }).catch(() => {})
  }, [slug, appointmentId])

  useEffect(() => {
    let cancelled = false
    let inFlight = false
    let pendingRefresh = false
    let scheduledTimer: number | null = null
    let bootFallbackTimer: number | null = null
    let currentController: AbortController | null = null
    let trackWatermark: QueueWatermark | null = null
    let pollSeq = 0
    let lastAcceptedSeq = 0
    let hasReceivedSnapshot = false
    let wsConnected = false

    const clearScheduled = () => {
      if (scheduledTimer !== null) {
        window.clearTimeout(scheduledTimer)
        scheduledTimer = null
      }
    }

    let retryingQueue = false

    const scheduleNext = () => {
      clearScheduled()
      if (cancelled || wsConnected) return
      if (document.visibilityState !== 'visible') return
      const delayMs = retryingQueue ? 30000 : 5000
      scheduledTimer = window.setTimeout(() => void refreshQueue(false), delayMs)
    }

    const applyTrackPayload = (data: Record<string, any>, reqSeq: number) => {
      if (cancelled) return
      hasReceivedSnapshot = true
      if (bootFallbackTimer !== null) {
        window.clearTimeout(bootFallbackTimer)
        bootFallbackTimer = null
      }
      const incomingWatermark: QueueWatermark | null = data.queueWatermark || null
      if (
        !shouldAcceptQueueSnapshot(trackWatermark, incomingWatermark, {
          reqSeq,
          lastAcceptedSeq,
        })
      ) {
        return
      }
      lastAcceptedSeq = Math.max(lastAcceptedSeq, reqSeq)
      trackWatermark = mergeQueueWatermark(trackWatermark, incomingWatermark)

      if (data.clinic) setClinic((prev: any) => ({ ...prev, ...data.clinic }))
      const match =
        data.patientAppointment ||
        (Array.isArray(data.matchingAppointments)
          ? data.matchingAppointments.find((a: any) => a.id === appointmentId)
          : null)
      if (match) {
        setAppointment((prev: any) => ({ ...prev, ...match }))
        setServerQueueInfo(data.patientQueueInfo || match.queueInfo || null)
      } else {
        setAppointment(null)
        setServerQueueInfo(null)
      }
      setLoading(false)
    }

    // Firestore rules intentionally deny public appointment reads. Rely on
    // Durable Object WebSocket push for consistent live state with HTTP fallback
    // only when WebSockets cannot connect.
    const refreshQueue = async (immediate = false) => {
      if (cancelled) return
      if (document.visibilityState !== 'visible') return
      if (immediate) clearScheduled()
      if (inFlight) {
        pendingRefresh = true
        return
      }
      inFlight = true
      const reqSeq = ++pollSeq
      const controller = new AbortController()
      currentController = controller
      try {
        const response = await fetch(
          `/api/clinic/${encodeURIComponent(slug)}/queue?appointmentId=${encodeURIComponent(appointmentId)}`,
          { cache: 'no-store', credentials: 'same-origin', signal: controller.signal },
        )
        const data = await response.json().catch(() => ({}))
        if (cancelled) return
        if (!response.ok || !data.success) throw new Error('QUEUE_API_UNAVAILABLE')

        retryingQueue = false
        applyTrackPayload(data, reqSeq)
      } catch (error) {
        retryingQueue = true
        // Keep last-known valid patient turn on intermittent network errors.
        if (!cancelled && !(error instanceof Error && error.name === 'AbortError')) {
          console.warn('[patient-track] Queue refresh failed:', error)
          setLoading(false)
        }
      } finally {
        if (currentController === controller) currentController = null
        inFlight = false
        if (pendingRefresh && !cancelled) {
          pendingRefresh = false
          void refreshQueue(true)
        } else {
          scheduleNext()
        }
      }
    }

    const wsHandle = connectClinicQueueWebSocket({
      slug,
      role: 'patient',
      appointmentId,
      onSnapshot: (payload) => {
        if (cancelled) return
        const reqSeq = ++pollSeq
        applyTrackPayload(payload, reqSeq)
      },
      onConnectionChange: (connected) => {
        if (cancelled) return
        wsConnected = connected
        if (connected) {
          clearScheduled()
        } else if (document.visibilityState === 'visible') {
          scheduleNext()
        }
      },
    })

    bootFallbackTimer = window.setTimeout(() => {
      bootFallbackTimer = null
      if (!cancelled && !hasReceivedSnapshot && !wsHandle.isConnected()) {
        void refreshQueue(true)
      }
    }, 1200)

    const onSignal = () => {
      if (!wsHandle.isConnected()) void refreshQueue(true)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        if (!wsHandle.isConnected()) void refreshQueue(true)
      } else {
        clearScheduled()
      }
    }
    const unsubscribeSignal = subscribeClinicQueueSignal(slug, onSignal)
    window.addEventListener('focus', onSignal)
    document.addEventListener('visibilitychange', onVisibilityChange)

    const stopClinic = watchPublicClinicProfile(slug, data => setClinic(data))
    return () => {
      cancelled = true
      if (bootFallbackTimer !== null) {
        window.clearTimeout(bootFallbackTimer)
        bootFallbackTimer = null
      }
      clearScheduled()
      wsHandle.close()
      currentController?.abort()
      unsubscribeSignal()
      window.removeEventListener('focus', onSignal)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      stopClinic()
    }
  }, [slug, appointmentId])

  useEffect(() => {
    if (!appointment?.branch_id) return
    let cancelled = false
    const loadBranch = async () => {
      try {
        const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/branches`, {
          cache: 'no-store',
        })
        const data = await res.json().catch(() => ({}))
        if (cancelled || !res.ok || !Array.isArray(data.branches)) return
        const branch = data.branches.find((b: any) => b.id === appointment.branch_id)
        if (branch) setBranchData(branch)
      } catch (error) {
        if (!cancelled) console.warn('[patient-track] Branch lookup failed:', error)
      }
    }
    void loadBranch()
    return () => { cancelled = true }
  }, [slug, appointment?.branch_id])

  // Compute live queue position using unified clinical schedule & queue engine
  const liveQueue: PatientQueueStatusResult = useMemo(() => {
    if (serverQueueInfo) return serverQueueInfo
    return calculatePatientLivePosition({
      targetAppointmentId: appointmentId,
      targetAppointment: appointment,
      allTodayAppointments: [],
      clinic,
      branch: branchData,
      isRtl
    })
  }, [appointmentId, appointment, serverQueueInfo, clinic, branchData, isRtl])

  const previousExaminingRef = useRef<string | null>(null)
  const lastReadyAlertRef = useRef<string | null>(null)

  // Visual and audio alerts are derived from real queue transitions, not every
  // API refresh. Persistent notifications are reconciled by the authenticated
  // /api/notifications endpoint when the account owner is signed in.
  useEffect(() => {
    if (!appointment || !appointment.clinic_id) return
    const examiningNumber = liveQueue.currentPatientExamining?.queueNumber
    const examiningKey = examiningNumber == null ? null : String(examiningNumber)
    if (previousExaminingRef.current !== null && examiningKey !== null &&
        previousExaminingRef.current !== examiningKey &&
        appointment.status === 'waiting') {
      playNotificationSound('chime')
      toast.info(isRtl
        ? `🔔 دخل الآن المريض رقم #${examiningKey} لغرفة الكشف. متبقي أمامك ${liveQueue.aheadCount} مرضى.`
        : `🔔 Patient #${examiningKey} entered the examination room. ${liveQueue.aheadCount} ahead.`)
    }
    previousExaminingRef.current = examiningKey

    const ready = liveQueue.isCurrentTurn ||
      appointment.status === 'in_progress' ||
      appointment.status === 'examining' ||
      appointment.status === 'sample_collected'
    const isLab = appointment.bookingType === 'lab'
    const readyKey = `${appointmentId}:${appointment.calledAt || appointment.startedAt || 'ready'}`
    if (ready && lastReadyAlertRef.current !== readyKey) {
      lastReadyAlertRef.current = readyKey
      playNotificationSound('turn_ready')
      toast.success(
        isLab
          ? isRtl
            ? 'حان دورك الآن! برجاء التوجه إلى معمل التحاليل.'
            : 'It is your turn. Please proceed to the Medical Lab.'
          : isRtl
            ? 'حان دورك الآن! تفضل بالدخول إلى غرفة الكشف.'
            : 'It is your turn. Please enter the examination room.',
      )
    }
  }, [appointmentId, appointment?.status, appointment?.calledAt,
      appointment?.startedAt, liveQueue.aheadCount, liveQueue.isCurrentTurn,
      liveQueue.currentPatientExamining?.queueNumber, isRtl])

  if (loading) {
    return <ClinicLoading fullScreen size="lg" label={t('syncing_queue', 'جاري مزامنة الدور المباشر...')} />
  }

  if (!appointment) {
    return (
      <div className="min-h-dvh bg-[#F4FAFF] dark:bg-background flex items-center justify-center p-4 text-foreground" dir={dir}>
        <div className="motion-enter w-full max-w-sm rounded-3xl border border-slate-200/80 bg-card p-8 text-center shadow-[0_24px_60px_-28px_rgba(6,26,56,0.4)] dark:border-white/10">
          <span className="mx-auto grid size-16 place-items-center rounded-2xl bg-rose-500/10 text-rose-600">
            <AlertCircle className="size-8" />
          </span>
          <h2 className="mt-5 text-xl font-black text-foreground">{t('booking_not_found', 'لم يتم العثور على تذكرة الحجز')}</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {isRtl ? 'ممكن يكون الرابط ناقص أو الحجز اتلغى. تقدر تدوّر على دورك برقم موبايلك.' : 'The link may be incomplete or the booking was cancelled. You can look up your turn with your phone number.'}
          </p>
          <div className="mt-6 grid gap-2.5">
            <a href={`/clinic/${slug}/track`} className="motion-press flex h-12 items-center justify-center rounded-xl bg-[#087CF4] text-sm font-black text-white hover:bg-[#0769D1]">
              {isRtl ? 'دوّر على دوري برقم الموبايل' : 'Find my turn by phone'}
            </a>
            <a href={`/clinic/${slug}`} className="flex h-11 items-center justify-center rounded-xl text-sm font-bold text-muted-foreground hover:bg-muted">
              {t('back_to_clinic', 'العودة لرئيسية العيادة')}
            </a>
          </div>
        </div>
      </div>
    )
  }

  const nowCairo = new Date()
  const todayCairoStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(nowCairo)
  const apptDateStr = appointment.date || todayCairoStr
  const isFuture = apptDateStr > todayCairoStr
  const isPast = apptDateStr < todayCairoStr

  const isLabTicket = appointment.bookingType === 'lab'
  const isCompleted =
    liveQueue.status === 'completed' ||
    appointment.status === 'completed' ||
    (isLabTicket && ['in_analysis', 'ready_for_review', 'approved', 'delivered'].includes(appointment.status))
  const isExaminingNow =
    !isFuture && !isPast && !isCompleted &&
    (appointment.status === 'in_progress' ||
      appointment.status === 'sample_collected' ||
      (liveQueue.currentPatientExamining?.queueNumber &&
        Number(liveQueue.currentPatientExamining.queueNumber) === Number(appointment.queue_number)))
  const isCurrentTurn = !isFuture && !isPast && !isExaminingNow && !isCompleted && liveQueue.isCurrentTurn
  const isNextInLine = !isFuture && !isPast && !isExaminingNow && !isCompleted && liveQueue.isNextInLine
  const isSkippedOrNoShow = liveQueue.status === 'skipped' || liveQueue.status === 'no_show'
  const isCancelled = liveQueue.status === 'cancelled'

  const avgVisitMins = liveQueue.averageVisitMins || branchData?.slotDuration || branchData?.averageVisitTime || Number(clinic?.averageVisitTime) || 15
  const estimatedDurationText = liveQueue.formattedWaitTime
  const expectedClockTime = liveQueue.estimatedEntranceTime12H

  return (
    <div className="min-h-screen relative overflow-hidden bg-[#F1F7FC] dark:bg-[#050d1a] flex flex-col items-center justify-center p-4 font-sans text-foreground transition-colors" dir={dir}>
      <PatientHeroAura />

      {/* Top Floating Controls */}
      <div className="relative z-10 w-full max-w-md flex justify-end gap-2 mb-3">
        <LanguageToggle />
        <ThemeToggle />
      </div>

      {/* Container Card */}
      <div className={`relative z-10 w-full max-w-md bg-card/95 backdrop-blur-md border shadow-2xl rounded-3xl p-6 sm:p-8 space-y-6 text-card-foreground ${isCurrentTurn || isExaminingNow ? 'border-[#0D9488] ring-4 ring-[#0D9488]/20' : 'border-border'}`}>
        
        {/* Brand Top Header */}
        <div className="relative text-center space-y-2 border-b border-border pb-5">
          {appointment.phone && (
            <div className={`absolute ${isRtl ? 'left-0' : 'right-0'} top-0`}>
              <NotificationCenter
                recipientTarget={appointment.phone}
                clinicId={appointment.clinic_id}
                slug={slug}
                appointmentId={appointmentId}
                patientAheadCount={liveQueue.aheadCount}
                patientTurnReady={liveQueue.isCurrentTurn || appointment.status === 'in_progress' || appointment.status === 'examining'}
                patientStatus={appointment.status}
                recipientLabel={appointment.patientName}
                recipientType="patient"
              />
            </div>
          )}
          <ClinicLogo size="md" variant="auto" />
          <div className="flex items-center justify-center gap-2 pt-1">
            <span className={`px-3 py-1 rounded-full text-[0.6875rem] font-black inline-flex items-center gap-1.5 ${
              isLabTicket ? 'bg-[#0D9488]/15 text-[#0D9488]' : 'bg-[#087BFF]/15 text-[#087BFF]'
            }`}>
              <Navigation className="w-3 h-3" />
              <span>{isLabTicket ? 'الوجهة: غرفة المعمل' : 'الوجهة: غرفة الكشف'}</span>
            </span>
          </div>
          <div className="flex justify-center opacity-70">
            <EcgPulseLine height={20} color={isLabTicket ? '#0D9488' : '#087BFF'} />
          </div>
          <div className="pt-1">
            <h1 className="text-lg font-black text-foreground">
              {clinic?.clinicName || t('clinic', 'العيادة')}
            </h1>
            <p className="text-xs text-muted-foreground">
              {t('welcome', 'مرحباً')} {appointment.patientName} • {t('live_queue_screen', 'شاشة متابعة الدور المباشرة')}
            </p>
            {appointment.branchName && (
              <span className="inline-block mt-1 text-[0.6875rem] font-bold text-primary bg-primary/10 px-2.5 py-0.5 rounded-full border border-primary/20">
                {t('branch', 'فرع')} {appointment.branchName}
              </span>
            )}
          </div>
        </div>

        {/* Live Status Content Rendering */}
        {isCompleted ? (
          <div className="p-6 rounded-3xl bg-emerald-500/10 border-2 border-emerald-500/30 text-center space-y-3">
            <CheckCircle2 className="w-16 h-16 text-emerald-600 dark:text-emerald-400 mx-auto" />
            <h3 className="text-2xl font-black text-emerald-700 dark:text-emerald-400">{t('exam_completed_success', 'تم الكشف الطبي بنجاح!')}</h3>
            <p className="text-xs text-muted-foreground font-medium">
              {t('wishing_good_health', 'نتمنى لك دوام الصحة والعافية ونتشرف دائماً بخدمتك.')}
            </p>
            <div className="pt-1">
              <span className="px-3.5 py-1.5 rounded-full bg-emerald-600 text-white text-xs font-black font-mono">
                تذكرة رقم #{appointment.queue_number}
              </span>
            </div>
          </div>
        ) : isFuture ? (
          <div className="p-6 rounded-3xl bg-blue-500/10 border-2 border-blue-500/30 text-center space-y-4">
            <Calendar className="w-14 h-14 text-blue-600 dark:text-blue-400 mx-auto" />
            <div className="space-y-1">
              <span className="text-xs font-bold text-blue-600 dark:text-blue-400">
                {isRtl ? 'حجز مستقبلي مؤكد' : 'Upcoming Confirmed Booking'}
              </span>
              <h3 className="text-xl font-black text-foreground">
                {appointment.date}
              </h3>
              <p className="text-xs text-muted-foreground font-medium">
                {appointment.branchName || 'الفرع الرئيسي'} • {appointment.serviceName || 'كشف'}
              </p>
            </div>

            {/* Static Ticket Number */}
            <div className="p-4 rounded-2xl bg-card border border-border shadow-xs space-y-1">
              <span className="text-[0.6875rem] font-bold text-muted-foreground block">
                {t('ticket_number', 'رقم تذكرة الحجز')}
              </span>
              <div className="text-4xl font-black text-primary font-mono">
                #{appointment.queue_number}
              </div>
            </div>

            {/* Schedule-anchored estimate */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-3 rounded-xl bg-card border border-border">
                <span className="text-[0.6875rem] text-muted-foreground block font-bold">
                  {t('effective_position', 'ترتيب الدخول لذلك اليوم')}
                </span>
                <span className="text-base font-black text-foreground font-mono">
                  #{liveQueue.effectivePosition}
                </span>
              </div>
              <div className="p-3 rounded-xl bg-card border border-border">
                <span className="text-[0.6875rem] text-muted-foreground block font-bold">
                  {t('patients_ahead_count', 'المرضى أمامك')}
                </span>
                <span className="text-base font-black text-primary font-mono">
                  {liveQueue.aheadCount}
                </span>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-primary/10 border border-primary/20 space-y-1 text-center">
              <span className="text-[0.6875rem] text-muted-foreground font-bold block">
                {t('expected_clock_time', 'الساعة المتوقعة للدخول (تقديري):')}
              </span>
              <span className="text-lg font-black text-primary font-mono block">
                {liveQueue.estimatedEntranceTime12H}
              </span>
              <span className="text-[0.6875rem] text-muted-foreground block">
                {liveQueue.formattedWaitTime}
              </span>
            </div>

            <p className="text-[0.6875rem] text-muted-foreground leading-relaxed">
              {isRtl
                ? 'حجزك مسجل ومعتمد بالعيادة. يبدأ استقبال المرضى وفق جدول عمل العيادة في تاريخ الموعد.'
                : 'Your appointment is confirmed. Reception starts according to clinic schedule on the appointment date.'}
            </p>
          </div>
        ) : isPast ? (
          <div className="p-6 rounded-3xl bg-muted/40 border border-border text-center space-y-3">
            <Clock className="w-12 h-12 text-muted-foreground mx-auto" />
            <h3 className="text-lg font-black text-foreground">
              {isRtl ? `حجز سابق منتهي (${appointment.date})` : `Past Appointment (${appointment.date})`}
            </h3>
            <p className="text-xs text-muted-foreground">
              {isRtl ? 'هذا الحجز مسجل بتاريخ سابق في العيادة.' : 'This appointment was scheduled for a past date.'}
            </p>
          </div>
        ) : isExaminingNow ? (
          <div className={`p-6 rounded-3xl text-center space-y-3 animate-pulse shadow-xl border-2 ${
            isLabTicket
              ? 'bg-teal-500/15 border-teal-500 shadow-teal-500/20'
              : 'bg-sky-500/15 border-sky-500 shadow-sky-500/20'
          }`}>
            <div className={`w-16 h-16 rounded-full text-white flex items-center justify-center mx-auto shadow-lg ${
              isLabTicket ? 'bg-teal-600' : 'bg-sky-600'
            }`}>
              <Stethoscope className="w-8 h-8 animate-bounce" />
            </div>
            <h3 className={`text-2xl font-black ${
              isLabTicket ? 'text-teal-600 dark:text-teal-400' : 'text-sky-600 dark:text-sky-400'
            }`}>
              {isLabTicket ? 'دورك الآن في معمل التحاليل!' : 'جاري الكشف الطبي الآن...'}
            </h3>
            <p className="text-xs text-foreground font-bold">
              {isLabTicket
                ? 'يرجى التوجه فوراً إلى معمل التحاليل لسحب العينة.'
                : 'أنت الآن داخل غرفة الكشف الطبي لمقابلة الطبيب. نتمنى لك الشفاء العاجل.'}
            </p>
            <div className="pt-2">
              <span className={`px-4 py-1.5 rounded-full text-xs font-black font-mono ${
                isLabTicket
                  ? 'bg-teal-600/20 text-teal-700 dark:text-teal-300'
                  : 'bg-sky-600/20 text-sky-700 dark:text-sky-300'
              }`}>
                {isLabTicket
                  ? `دور المعمل #${appointment.queue_number} • ${appointment.orderNumber || ''}`
                  : `تذكرة رقم #${appointment.queue_number} • مع الطبيب حالياً`}
              </span>
            </div>
          </div>
        ) : isCancelled ? (
          <div className="p-6 rounded-3xl bg-rose-500/10 border border-rose-500/20 text-center space-y-2">
            <AlertCircle className="w-12 h-12 text-rose-600 dark:text-rose-400 mx-auto" />
            <h3 className="text-lg font-black text-rose-700 dark:text-rose-400">{t('booking_cancelled', 'تم إلغاء هذا الحجز')}</h3>
            <p className="text-xs text-muted-foreground">{t('booking_cancelled_desc', 'يرجى التواصل مع العيادة إذا كنت بحاجة لإعادة الحجز.')}</p>
            {appointment.refundStatus === 'pending' && Number(appointment.refundDueAmount) > 0 && (
              <p className="text-xs font-black text-amber-700 dark:text-amber-300">
                {isRtl
                  ? `الاستقبال وصله طلب استرداد ${Number(appointment.refundDueAmount)} ج.م وهيتواصل معاك.`
                  : `Reception received a refund request for ${Number(appointment.refundDueAmount)} EGP and will contact you.`}
              </p>
            )}
            {appointment.refundStatus === 'done' && (
              <p className="text-xs font-black text-emerald-700 dark:text-emerald-300">{isRtl ? 'فلوسك اترجعتلك ✓' : 'Your money was refunded ✓'}</p>
            )}
          </div>
        ) : isSkippedOrNoShow ? (
          <div className="p-6 rounded-3xl bg-amber-500/10 border border-amber-500/20 text-center space-y-2">
            <Clock className="w-12 h-12 text-amber-600 dark:text-amber-400 mx-auto" />
            <h3 className="text-lg font-black text-amber-700 dark:text-amber-400">{t('turn_skipped', 'تم تخطي الموعد')}</h3>
            <p className="text-xs text-muted-foreground font-medium">
              {t('skipped_desc', 'نظراً لعدم الحضور عند استدعاء الدور، يرجى مراجعة موظف الاستقبال لإعادة ترتيب دخولك.')}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {(() => {
              const ahead = Math.max(0, Number(liveQueue.aheadCount) || 0)
              const progress = isCurrentTurn ? 1 : Math.max(0.08, 1 - ahead / 10)
              const R = 92
              const C = 2 * Math.PI * R
              const headline = isCurrentTurn
                ? (isRtl ? 'دورك دلوقتي! اتفضل ادخل' : "It's your turn — please go in")
                : ahead <= 2
                ? (isRtl ? 'جهّز نفسك، قرّبت' : 'Get ready, almost there')
                : (isRtl ? 'استريح، هنبلغك أول ما تقرّب' : "Relax — we'll alert you when you're close")
              const branchName = branchData?.name || appointment.branchName || ''
              return (
                <div className={`relative overflow-hidden rounded-[28px] bg-gradient-to-b from-[#0B1E45] to-[#06132E] px-5 pb-5 pt-4 text-white shadow-xl shadow-[#06132E]/30 ${isCurrentTurn ? 'ring-2 ring-[#02CFF3]' : ''}`}>
                  <div className="pointer-events-none absolute left-1/2 top-24 h-56 w-56 -translate-x-1/2 rounded-full bg-[#087CF4]/30 blur-3xl" />
                  <div className="relative flex items-center justify-between">
                    <span className="truncate text-xs font-bold text-white/70">{clinic?.clinicName || clinic?.name || ''}</span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400/10 px-2.5 py-1 text-[0.6875rem] font-black text-emerald-300">
                      <span className="relative flex h-2 w-2">
                        <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 motion-safe:animate-ping" />
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                      </span>
                      {isRtl ? 'لايف' : 'Live'}
                    </span>
                  </div>

                  <p className="relative mt-4 text-center text-xs font-bold text-white/60">{isRtl ? 'دورك' : 'Your number'}</p>
                  <div className="relative mx-auto mt-2 h-52 w-52">
                    <svg viewBox="0 0 200 200" className="h-full w-full -rotate-90">
                      <circle cx="100" cy="100" r={R} stroke="rgba(255,255,255,0.08)" strokeWidth="12" fill="none" />
                      <circle
                        cx="100" cy="100" r={R}
                        stroke="#02CFF3" strokeWidth="12" strokeLinecap="round" fill="none"
                        strokeDasharray={C}
                        strokeDashoffset={C * (1 - progress)}
                        style={{ transition: 'stroke-dashoffset 900ms cubic-bezier(0.16,1,0.3,1)' }}
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span key={appointment.queue_number} className="motion-pop font-mono text-6xl font-black tabular-nums">{appointment.queue_number}</span>
                      <span className="mt-1 text-xs font-bold text-white/60">
                        {isCurrentTurn
                          ? (isRtl ? 'اتفضل ادخل' : 'Go in now')
                          : ahead === 0
                          ? (isRtl ? 'إنت التالي' : "You're next")
                          : isRtl ? `قدامك ${ahead} بس` : `${ahead} ahead of you`}
                      </span>
                    </div>
                  </div>

                  <h2 className="relative mt-3 text-center text-2xl font-black">{headline}</h2>
                  {!isCurrentTurn && (
                    <p className="relative mt-1 text-center text-sm font-semibold text-white/60">
                      {isRtl ? 'دخولك المتوقع خلال ' : 'Expected in '}
                      <span className="font-black text-[#02CFF3]">{estimatedDurationText}</span>
                      {expectedClockTime ? (isRtl ? ` • الساعة ${expectedClockTime}` : ` • around ${expectedClockTime}`) : ''}
                    </p>
                  )}

                  <div className="relative mt-5 grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-white/[0.05] p-3.5 text-start">
                    <div>
                      <span className="block text-[0.6875rem] font-bold text-white/50">{isRtl ? 'جوه دلوقتي' : 'Inside now'}</span>
                      <span className="block font-mono text-xl font-black">
                        {liveQueue.currentPatientExamining?.queueNumber ? `#${liveQueue.currentPatientExamining.queueNumber}` : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[0.6875rem] font-bold text-white/50">{isRtl ? 'متوسط الكشف' : 'Avg. visit'}</span>
                      <span className="block font-mono text-xl font-black">{avgVisitMins}<span className="text-xs text-white/50"> {isRtl ? 'د' : 'min'}</span></span>
                    </div>
                    <div className="min-w-0">
                      <span className="block text-[0.6875rem] font-bold text-white/50">{isRtl ? 'الفرع' : 'Branch'}</span>
                      <span className="block truncate text-sm font-black leading-7">{branchName ? tDynamic(branchName) : '—'}</span>
                    </div>
                  </div>

                  {!liveQueue.isEstimateConfirmed && (
                    <p className="relative mt-3 rounded-xl bg-amber-400/10 p-2.5 text-center text-[0.6875rem] font-bold text-amber-200">
                      {t('estimate_unconfirmed', 'موعد غير مؤكد — العيادة متوقفة مؤقتاً أو جلسة الكشف لم تبدأ بعد')}
                    </p>
                  )}

                  <p className="relative mt-3 flex items-center gap-2 rounded-2xl border border-emerald-400/20 bg-emerald-400/10 p-3 text-xs font-bold text-emerald-200">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    {isRtl ? 'الصفحة دي بتتحدث لوحدها، وهننبهك لما يفضل قدامك مريض واحد' : "This page updates live, and we'll alert you when one patient is left ahead"}
                  </p>
                </div>
              )
            })()}
          </div>
        )}

        {/* Real Web Push Notification Activation */}
        <PatientPushNotificationManager
          clinicId={appointment.clinic_id}
          clinicSlug={slug}
          appointmentId={appointmentId}
          patientPhone={appointment.phone}
        />

        {/* Modal for Electronic PDF Invoice */}
        <LatchedModal value={showInvoiceModal} onClose={() => setShowInvoiceModal(false)} size="lg" mobile="fullscreen" className="p-6 overflow-y-auto">{(showInvoiceModal) => (<>
              <InvoiceView
                slug={slug}
                invoice={{
                  invoiceNumber: appointment.invoiceNumber || `INV-${appointmentId.slice(0, 8)}`,
                  queueNumber: appointment.queue_number,
                  clinicName: clinic?.clinicName || (isRtl ? 'العيادة' : 'Clinic'),
                  doctorName: clinic?.doctorName,
                  branchName: appointment.branchName,
                  clinicAddress: clinic?.clinicAddress,
                  clinicPhone: clinic?.clinicPhone,
                  patientName: appointment.patientName,
                  patientPhone: appointment.phone,
                  date: appointment.date,
                  cairoTime: formatCairo12Hour(new Date(appointment.createdAt || Date.now())),
                  serviceName: appointment.serviceName || t('consultation_type_exam', 'كشف'),
                  servicePrice: appointment.servicePrice || 0,
                  discount: appointment.discountApplied || 0,
                  netTotal: appointment.servicePrice || 0,
                  paymentMethod: appointment.paymentMethod || 'cash',
                  paymentStatus: appointment.paymentStatus || 'pending',
                  transferNumber: appointment.transferNumber,
                  appointmentId
                }}
                isPatientView={true}
                onClose={() => setShowInvoiceModal(false)}
              />
            </>)}</LatchedModal>

        {/* Action CTAs */}
        <div className="space-y-2.5 pt-2 border-t border-border">
          {(isCompleted || (appointment.drugs && appointment.drugs.length > 0)) && (
            <a href={`/clinic/${slug}/prescription/${appointmentId}`} className="block w-full">
              <Button
                className="w-full h-11 text-xs font-bold bg-primary hover:bg-primary-hover text-white rounded-xl shadow-xs flex items-center justify-center gap-2"
              >
                <FileText className={`w-4 h-4 ${isRtl ? 'ml-1.5' : 'mr-1.5'}`} />
                {t('view_rx_pdf', 'عرض وتحميل الروشتة الطبية الرسمية PDF')}
              </Button>
            </a>
          )}

          <Button
            variant="outline"
            onClick={() => setShowInvoiceModal(true)}
            className="w-full h-11 text-xs font-bold border-border text-foreground hover:bg-secondary rounded-xl flex items-center justify-center gap-2"
          >
            <Receipt className="w-4 h-4 text-primary" />
            {t('view_invoice_pdf', 'عرض وتحميل الفاتورة الإلكترونية PDF')}
          </Button>

          {!isLabTicket && ['waiting', 'skipped', 'no_show'].includes(String(appointment.status || 'waiting')) && (
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                onClick={() => setChangeMode('reschedule')}
                className="h-11 text-xs font-bold border-primary/30 text-primary hover:bg-primary/10 rounded-xl"
              >
                <Calendar className="w-4 h-4" />
                {isRtl ? 'تعديل الميعاد' : 'Change day'}
              </Button>
              <Button
                variant="outline"
                onClick={() => setChangeMode('cancel')}
                className="h-11 text-xs font-bold border-rose-500/30 text-rose-600 hover:bg-rose-500/10 dark:text-rose-400 rounded-xl"
              >
                <AlertCircle className="w-4 h-4" />
                {isRtl ? 'إلغاء الكشف' : 'Cancel visit'}
              </Button>
            </div>
          )}

          {clinic?.mapsLink && (
            <a href={clinic.mapsLink} target="_blank" rel="noreferrer" className="block w-full">
              <Button className="w-full h-12 text-xs font-black bg-primary hover:bg-primary-hover text-white rounded-xl shadow-md">
                <Navigation className={`w-4 h-4 ${isRtl ? 'ml-1.5' : 'mr-1.5'}`} />
                {t('open_clinic_maps', 'فتح موقع العيادة عبر خرائط جوجل')}
              </Button>
            </a>
          )}

          {clinic?.clinicPhone && (
            <a
              href={`https://wa.me/${clinic.clinicPhone.replace(/[^0-9]/g, '').replace(/^0/, '20')}`}
              target="_blank"
              rel="noreferrer"
              className="block w-full"
            >
              <Button variant="outline" className="w-full h-11 text-xs font-bold border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 rounded-xl">
                <MessageCircle className={`w-4 h-4 ${isRtl ? 'ml-1.5' : 'mr-1.5'} text-emerald-500`} />
                {t('contact_clinic_whatsapp', 'التواصل مع العيادة عبر واتساب')}
              </Button>
            </a>
          )}
          
          <a href={`/clinic/${slug}/patient`} className="block w-full">
            <Button variant="outline" className="w-full h-11 text-xs font-bold border-sky-400/40 text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40 rounded-xl flex items-center justify-center gap-1.5">
              <UserCheck className="w-4 h-4" />
              <span>{t('patient_portal_my_records', 'بوابة المريض (مواعيدي وروشتاتي)')}</span>
            </Button>
          </a>

          <a href={`/clinic/${slug}`} className="block w-full">
            <Button variant="ghost" className="w-full h-11 text-xs font-bold text-muted-foreground hover:text-foreground hover:bg-secondary rounded-xl">
              {t('exit_back_to_home', 'خروج والعودة للرئيسية')}
            </Button>
          </a>
        </div>

        <AppointmentChangeModal
          open={Boolean(changeMode)}
          mode={changeMode || 'cancel'}
          onClose={() => setChangeMode(null)}
          slug={slug}
          appointment={appointment ? { ...appointment, id: appointmentId } : null}
          actor="patient"
          isRtl={isRtl}
          dir={dir}
          onDone={({ mode, date, queueNumber, refundDueAmount }) => {
            setAppointment((prev: any) =>
              prev
                ? mode === 'cancel'
                  ? { ...prev, status: 'cancelled', refundStatus: refundDueAmount ? 'pending' : prev.refundStatus, refundDueAmount: refundDueAmount || prev.refundDueAmount }
                  : { ...prev, date: date || prev.date, queue_number: queueNumber || prev.queue_number, status: 'waiting' }
                : prev,
            )
          }}
        />

        {/* Standardized Copyright Footer */}
        <div className="text-center text-[0.6875rem] text-muted-foreground border-t border-border pt-4">
          {t('copyright_text', 'جميع الحقوق محفوظة YallaCodeX 2026')}
        </div>

      </div>
    </div>
  )
}
