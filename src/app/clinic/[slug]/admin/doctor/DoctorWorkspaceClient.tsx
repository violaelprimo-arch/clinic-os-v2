'use client'

import { AppointmentBillingModal } from '@/components/clinic/reception/AppointmentBillingModal'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import {
  AlertTriangle,
  ArrowRightCircle,
  CheckCircle2,
  Keyboard,
  Maximize2,
  Minimize2,
  Users,
  Hourglass,
} from 'lucide-react'
import { toast } from 'sonner'
import { isPaymentCheckPending } from '@/lib/payment-gate'
import { useLanguage } from '@/context/LanguageContext'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { PageSkeleton } from '@/components/common/PageSkeleton'
import { watchClinicProfile } from '@/lib/clinic-profile-client'
import { useClinicProfile } from '@/context/ClinicProfileContext'
import { extractDayShifts, getCairoDateString, getCairoNow, isAppointmentActive, isDayReceptionEnded } from '@/lib/bookingCapacity'
import { sortQueue } from '@/lib/queueCalculations'
import {
  computeQueueWatermark,
  connectClinicQueueWebSocket,
  mergeQueueWatermark,
  publishClinicQueueSignal,
  shouldAcceptQueueSnapshot,
  subscribeClinicQueueSignal,
  type QueueWatermark,
} from '@/lib/queueSync'
import type { QueueTransitionAction } from '@/lib/server/queue-transition'
import { isQueuedResponse, offlineMutation } from '@/lib/offline/offline-fetch'
import type { DoctorStatsSummary } from '@/components/clinic/doctor/DoctorStatsGrid'
import { EMPTY_CASE_HISTORY, type CaseHistory } from '@/lib/doctor-case-history'
import { CurrentPatientDeck } from '@/components/clinic/doctor/CurrentPatientDeck'
import { CollapsibleQueueSidebar } from '@/components/clinic/doctor/CollapsibleQueueSidebar'
import {
  WORKSPACE_TABS,
  WorkspaceClinicalTabs,
  type WorkspaceTabKey,
} from '@/components/clinic/doctor/WorkspaceClinicalTabs'
import { serverMessage } from '@/lib/utils'

const OFFLINE_TRANSITION_STATUS: Partial<Record<QueueTransitionAction, string>> = {
  start: 'in_progress',
  resume: 'in_progress',
  pause: 'paused',
  complete: 'completed',
  skip: 'skipped',
  requeue: 'waiting',
  no_show: 'no_show',
}

export default function DoctorWorkspaceClient({ slug }: { slug: string }) {
  const { isRtl, dir, tDynamic } = useLanguage()
  const [billingAppt, setBillingAppt] = useState<any | null>(null)
  // Read inside the long-lived queue subscription without resubscribing on language change.
  const isRtlRef = useRef(isRtl)
  useEffect(() => {
    isRtlRef.current = isRtl
  }, [isRtl])
  const systemReduced = useReducedMotion()
  const sharedClinic = useClinicProfile()?.clinic
  const [standaloneClinic, setStandaloneClinic] = useState<any>(null)
  const clinic = sharedClinic || standaloneClinic
  const [branches, setBranches] = useState<any[]>([])
  const [rawAppointments, setRawAppointments] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [queueError, setQueueError] = useState<string | null>(null)
  const [selectedBranchId, setSelectedBranchId] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('clinic_selected_branch') || 'all'
    }
    return 'all'
  })

  const [activeTab, setActiveTab] = useState<WorkspaceTabKey>('prescription')
  const [selectedAppointmentId, setSelectedAppointmentId] = useState<string | null>(null)
  // What the prescription currently says about allergies / chronic diseases, so the case
  // summary never says "none" while the editor below shows a recorded allergy.
  const [rxFlags, setRxFlags] = useState({ allergies: '', chronicDiseases: '' })
  const [caseHistory, setCaseHistory] = useState<CaseHistory>(EMPTY_CASE_HISTORY)
  const [lastVisitDate, setLastVisitDate] = useState<string | null>(null)
  const [focusMode, setFocusMode] = useState(false)
  // The live queue is hidden by default to keep the workspace calm; the doctor
  // opens it with the "Show queue" button and the choice is remembered.
  const [queueCollapsed, setQueueCollapsedState] = useState(true)
  const queuePrefRef = React.useRef(true)
  useEffect(() => {
    try {
      if (localStorage.getItem('yc_doctor_queue') === 'shown') {
        queuePrefRef.current = false
        setQueueCollapsedState(false)
      }
    } catch {}
  }, [])
  const setQueueCollapsed = useCallback((value: boolean | ((prev: boolean) => boolean), remember = true) => {
    setQueueCollapsedState((prev) => {
      const next = typeof value === 'function' ? value(prev) : value
      if (remember) {
        queuePrefRef.current = next
        try { localStorage.setItem('yc_doctor_queue', next ? 'hidden' : 'shown') } catch {}
      }
      return next
    })
  }, [])
  const [animationsPaused, setAnimationsPaused] = useState(false)
  const [showShortcutsModal, setShowShortcutsModal] = useState(false)
  const [isBusyQueue, setIsBusyQueue] = useState(false)
  const [hasUnsavedDraftChanges, setHasUnsavedDraftChanges] = useState(false)

  // Guardrail Confirmation Modal state when switching away from active exam / dirty form
  const [pendingActionGuard, setPendingActionGuard] = useState<{
    title: string
    message: string
    targetAppointment?: any | null
    targetTransition?: { appointmentId: string; action: QueueTransitionAction }
  } | null>(null)

  const syncWatermarkRef = useRef<QueueWatermark | null>(null)
  const pollSeqRef = useRef(0)
  const lastAcceptedSeqRef = useRef(0)
  const todayCairo = useMemo(() => getCairoDateString(), [])

  // Live clock string for Hero Banner (updates every 30s)
  const [clockTick, setClockTick] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setClockTick(new Date()), 30000)
    return () => window.clearInterval(timer)
  }, [])

  // A nested admin page must reuse the verified layout's clinic profile.
  // Only standalone rendering needs its own profile listener.
  useEffect(() => {
    if (sharedClinic?.id || !slug) return
    return watchClinicProfile(slug, (data) => setStandaloneClinic(data), () => {})
  }, [slug, sharedClinic?.id])

  useEffect(() => {
    if (!clinic?.slug) return
    let cancelled = false
    fetch(`/api/clinic/${encodeURIComponent(clinic.slug)}/branches`, {
      cache: 'no-store',
      credentials: 'same-origin',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && Array.isArray(data?.branches)) {
          setBranches(data.branches.filter((b: any) => b && !b.isArchived))
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [clinic?.slug])

  // Sync branch changes from AdminLayout topbar selector
  useEffect(() => {
    if (typeof window === 'undefined') return
    const handleBranchChange = (e: Event) => {
      const next = (e as CustomEvent).detail?.branchId || 'all'
      setSelectedBranchId(next)
    }
    window.addEventListener('clinic_branch_changed', handleBranchChange)
    return () => window.removeEventListener('clinic_branch_changed', handleBranchChange)
  }, [])

  const applyAppointmentsWithWatermark = useCallback(
    (
      nextAppointments: any[],
      incomingWatermark?: QueueWatermark | null,
      isMutation = false,
      reqSeq?: number,
    ) => {
      const resolvedWatermark =
        incomingWatermark ||
        computeQueueWatermark(nextAppointments, Date.now(), isMutation ? Date.now() : null)
      if (
        !shouldAcceptQueueSnapshot(syncWatermarkRef.current, resolvedWatermark, {
          isMutation,
          reqSeq,
          lastAcceptedSeq: lastAcceptedSeqRef.current,
        })
      ) {
        return false
      }
      if (reqSeq !== undefined) {
        lastAcceptedSeqRef.current = Math.max(lastAcceptedSeqRef.current, reqSeq)
      }
      syncWatermarkRef.current = mergeQueueWatermark(syncWatermarkRef.current, resolvedWatermark, {
        isMutation,
      })
      setRawAppointments(nextAppointments)
      return true
    },
    [],
  )

  // Real-time Durable Object WebSocket + HTTP fallback (matching Reception Desk sync contract)
  useEffect(() => {
    if (!clinic?.id || !clinic?.slug) return
    let active = true
    let inFlight = false
    let pendingRefresh = false
    let scheduledTimer: number | null = null
    let bootFallbackTimer: number | null = null
    let hasReceivedSnapshot = false
    let wsConnected = false
    syncWatermarkRef.current = null
    lastAcceptedSeqRef.current = 0
    pollSeqRef.current += 1

    const clearScheduled = () => {
      if (scheduledTimer !== null) {
        window.clearTimeout(scheduledTimer)
        scheduledTimer = null
      }
    }

    const scheduleNext = () => {
      clearScheduled()
      if (!active || wsConnected || document.visibilityState !== 'visible') return
      scheduledTimer = window.setTimeout(() => void refresh(false), 6000)
    }

    const applyIncomingSnapshot = (
      appointments: any[],
      incomingWatermark?: QueueWatermark | null,
      reqSeq?: number,
    ) => {
      hasReceivedSnapshot = true
      if (bootFallbackTimer !== null) {
        window.clearTimeout(bootFallbackTimer)
        bootFallbackTimer = null
      }
      applyAppointmentsWithWatermark(appointments, incomingWatermark || null, false, reqSeq)
      setQueueError(null)
      setLoading(false)
    }

    const refresh = async (immediate = false) => {
      if (!active || document.visibilityState !== 'visible') return
      if (immediate) clearScheduled()
      if (inFlight) {
        pendingRefresh = true
        return
      }
      inFlight = true
      const reqSeq = ++pollSeqRef.current
      try {
        const res = await fetch(
          `/api/clinic/${encodeURIComponent(clinic.slug)}/appointments/day?date=${encodeURIComponent(todayCairo)}`,
          { cache: 'no-store', credentials: 'same-origin' },
        )
        const data = await res.json().catch(() => ({}))
        if (!res.ok || data.success !== true || !Array.isArray(data.appointments)) {
          throw new Error(data.error || 'QUEUE_UNAVAILABLE')
        }
        if (active) {
          applyIncomingSnapshot(data.appointments, data.queueWatermark || null, reqSeq)
        }
      } catch {
        if (active) {
          setQueueError((isRtlRef.current ? 'تعذر مزامنة الطابور مؤقتاً — نحاول استعادة الاتصال تلقائياً.' : 'Queue sync is temporarily unavailable — reconnecting automatically.'))
          setLoading(false)
        }
      } finally {
        inFlight = false
        if (pendingRefresh && active) {
          pendingRefresh = false
          void refresh(true)
        } else {
          scheduleNext()
        }
      }
    }

    const wsHandle = connectClinicQueueWebSocket({
      slug: clinic.slug,
      role: 'staff',
      date: todayCairo,
      onSnapshot: (payload) => {
        if (!active || !Array.isArray(payload.appointments)) return
        const reqSeq = ++pollSeqRef.current
        applyIncomingSnapshot(
          payload.appointments,
          (payload.queueWatermark as QueueWatermark | null) || null,
          reqSeq,
        )
      },
      onConnectionChange: (connected) => {
        if (!active) return
        wsConnected = connected
        if (connected) clearScheduled()
        else if (document.visibilityState === 'visible') scheduleNext()
      },
      onAuthRevoked: () => {
        if (active) {
          wsConnected = false
          setQueueError((isRtlRef.current ? 'انتهت جلسة العمل — يرجى إعادة تسجيل الدخول.' : 'Your session has ended — please sign in again.'))
        }
      },
    })

    bootFallbackTimer = window.setTimeout(() => {
      bootFallbackTimer = null
      if (active && !hasReceivedSnapshot && !wsHandle.isConnected()) {
        void refresh(true)
      }
    }, 1000)

    const onSignal = () => {
      if (!wsHandle.isConnected()) void refresh(true)
    }
    const unsubSignal = subscribeClinicQueueSignal(clinic.slug, onSignal)

    return () => {
      active = false
      clearScheduled()
      if (bootFallbackTimer !== null) window.clearTimeout(bootFallbackTimer)
      unsubSignal()
      wsHandle.close()
    }
  }, [clinic?.id, clinic?.slug, todayCairo, applyAppointmentsWithWatermark])

  // Filter today's appointments by selected branch
  const branchFilteredAppointments = useMemo(() => {
    if (!selectedBranchId || selectedBranchId === 'all') return rawAppointments
    const branchObj = branches.find((b) => b.id === selectedBranchId)
    const isMainSelected = selectedBranchId === 'main' || branchObj?.isMain
    return rawAppointments.filter((appt) => {
      const apptBranch = appt.branch_id || appt.branchId
      if (apptBranch) return apptBranch === selectedBranchId
      return isMainSelected
    })
  }, [rawAppointments, selectedBranchId, branches])

  // Categorize live queue cleanly matching Unified Sort Engine
  const activeInProgressPatients = useMemo(
    () => branchFilteredAppointments.filter((a) => a.status === 'in_progress' || a.status === 'examining'),
    [branchFilteredAppointments],
  )
  const pausedPatients = useMemo(
    () => branchFilteredAppointments.filter((a) => a.status === 'paused'),
    [branchFilteredAppointments],
  )
  const activeAndPausedPatients = useMemo(
    () => [...activeInProgressPatients, ...pausedPatients],
    [activeInProgressPatients, pausedPatients],
  )
  const waitingPatients = useMemo(
    () => sortQueue(branchFilteredAppointments, clinic),
    [branchFilteredAppointments, clinic],
  )
  const skippedPatients = useMemo(
    () => branchFilteredAppointments.filter((a) => a.status === 'skipped' || a.status === 'no_show'),
    [branchFilteredAppointments],
  )
  const completedPatients = useMemo(
    () =>
      branchFilteredAppointments
        .filter((a) => a.status === 'completed')
        .sort((a, b) => (a.queue_number || 0) - (b.queue_number || 0)),
    [branchFilteredAppointments],
  )
  const nextWaitingPatient = waitingPatients[0] || null

  // Resolve currently viewed/selected patient in Doctor Workspace:
  // explicit selection -> in_progress -> paused -> next waiting -> null
  const currentPatient = useMemo(() => {
    if (selectedAppointmentId) {
      const explicit = branchFilteredAppointments.find((a) => a.id === selectedAppointmentId)
      if (explicit) return explicit
    }
    return activeInProgressPatients[0] || pausedPatients[0] || nextWaitingPatient || null
  }, [selectedAppointmentId, branchFilteredAppointments, activeInProgressPatients, pausedPatients, nextWaitingPatient])

  const statsSummary: DoctorStatsSummary = useMemo(() => {
    const activeDayBookings = branchFilteredAppointments.filter((a) => isAppointmentActive(a.status))
    const durations = completedPatients
      .map((a) => Number(a.durationMinutes))
      .filter((n) => Number.isFinite(n) && n > 0)
    const avg = durations.length > 0 ? Math.round(durations.reduce((s, n) => s + n, 0) / durations.length) : null
    const urgentCount = activeDayBookings.filter((a) => Boolean(a.isUrgent)).length
    const priorityNextCount = activeDayBookings.filter((a) => Boolean(a.priorityNext)).length
    return {
      todayTotal: activeDayBookings.length,
      waitingCount: waitingPatients.length,
      completedCount: completedPatients.length,
      currentTurnNumber: activeInProgressPatients[0]?.queue_number || pausedPatients[0]?.queue_number || null,
      urgentCount,
      priorityNextCount,
      averageExamMinutes: avg,
    }
  }, [branchFilteredAppointments, waitingPatients.length, completedPatients, activeInProgressPatients, pausedPatients])

  // Real Cairo open/closed schedule status
  const scheduleStatus = useMemo(() => {
    const branchObj =
      branches.find((b) => b.id === selectedBranchId) ||
      branches.find((b) => b.isMain) ||
      null
    const cairoNow = getCairoNow(clockTick)
    const scheduleObj = (branchObj?.workingHours || clinic?.workingHours) as any
    const daySched = scheduleObj?.[cairoNow.dayKey]
    const shifts = extractDayShifts(daySched)
    const isOpen = shifts.length > 0 && !isDayReceptionEnded(shifts, cairoNow.totalMinutes)
    const dateLabel = new Intl.DateTimeFormat(isRtl ? 'ar-EG' : 'en-US', {
      timeZone: 'Africa/Cairo',
      weekday: 'long',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(clockTick)
    const timeLabel = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Africa/Cairo',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(clockTick)

    return {
      branchLabel:
        selectedBranchId === 'all'
          ? (isRtl ? 'جميع الفروع' : 'All branches')
          : branchObj?.name ? tDynamic(branchObj.name) : (isRtl ? 'الفرع الرئيسي' : 'Main Branch'),
      dateLabel,
      timeLabel,
      isOpen,
      isPausedReception: Boolean(branchObj?.bookingPaused ?? clinic?.bookingPaused),
    }
  }, [branches, selectedBranchId, clinic, clockTick, isRtl, tDynamic])

  const executeTransitionDirect = useCallback(
    async (
      appointmentId: string,
      action: QueueTransitionAction,
      allowOverrideActive = false,
    ): Promise<boolean> => {
      const targetSlug = clinic?.slug
      if (!targetSlug) return false
      setIsBusyQueue(true)
      try {
        const patientName = String(rawAppointments.find((a: any) => a.id === appointmentId)?.patientName || '')
        const res = await offlineMutation(`/api/clinic/${encodeURIComponent(targetSlug)}/appointments/transition`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            appointmentId,
            action,
            allowOverrideActive,
          }),
        }, {
          kind: `queue-${action}`,
          labelAr: `${action === 'start' || action === 'resume' ? 'دخول' : action === 'complete' ? 'إنهاء كشف' : 'تحديث دور'} ${patientName}`.trim(),
          labelEn: `${action === 'start' || action === 'resume' ? 'Call in' : action === 'complete' ? 'Finish visit for' : 'Queue update for'} ${patientName}`.trim(),
        })
        const data = await res.json().catch(() => ({}))
        if (isQueuedResponse(res)) {
          // Offline: show the new state now; the server applies it on upload.
          const nextStatus = OFFLINE_TRANSITION_STATUS[action]
          if (nextStatus) {
            const nowIso = new Date().toISOString()
            setRawAppointments((prev) => prev.map((item) => {
              if (item.id === appointmentId) return { ...item, status: nextStatus, updatedAt: nowIso }
              if (action === 'start' && item.status === 'in_progress') return { ...item, status: 'completed', updatedAt: nowIso }
              return item
            }))
          }
          if (action === 'start' || action === 'resume') setSelectedAppointmentId(appointmentId)
          else if (action === 'complete') setHasUnsavedDraftChanges(false)
          toast.info(isRtl ? 'مفيش إنترنت: الحركة اتسجلت على الجهاز، وشاشة الانتظار هتتحدث أول ما النت يرجع' : 'Offline: saved on this device; the waiting-room screen updates when the internet is back', { id: 'yc-offline-queue' })
          return true
        }
        if (!res.ok) {
          if (data.error === 'ANOTHER_EXAM_IN_PROGRESS') {
            toast.warning((isRtl ? 'يوجد كشف آخر نشط حالياً — أنهِ الكشف الحالي أو أوقفه مؤقتاً أولاً' : 'Another consultation is active — finish or pause it first'))
          } else {
            toast.error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر تنفيذ العملية على الطابور' : 'Unable to perform the queue action'))
          }
          return false
        }
        if (Array.isArray(data.appointments)) {
          applyAppointmentsWithWatermark(data.appointments, data.queueWatermark || null, true)
          publishClinicQueueSignal(targetSlug, data.queueWatermark || undefined)
        }
        if (data.paymentCheckRequestedId) {
          // Unpaid patient: reception is asked first, nobody was called in.
          const asked = rawAppointments.find((a: any) => a.id === data.paymentCheckRequestedId)
          toast.info(
            isRtl
              ? `${asked?.patientName ? `«${asked.patientName}» ` : 'المريض '}لسه مدفعش. بعتنا للاستقبال يتأكد، ولو دفع هيدخل على طول، ولو مدفعش هيتخطّى دوره.`
              : `${asked?.patientName ? `"${asked.patientName}"` : 'This patient'} has not paid yet. Reception was asked to check: if paid they come in, if not their turn is skipped.`,
            { id: `pay-check-${data.paymentCheckRequestedId}`, duration: 7000 },
          )
          return false
        }
        if (action === 'start' || action === 'resume') {
          setSelectedAppointmentId(appointmentId)
        } else if (action === 'complete') {
          setHasUnsavedDraftChanges(false)
        }
        return true
      } catch {
        toast.error((isRtl ? 'حدث خطأ في الاتصال بالخادم' : 'Server connection error'))
        return false
      } finally {
        setIsBusyQueue(false)
      }
    },
    [clinic, applyAppointmentsWithWatermark, isRtl, rawAppointments],
  )

  // Patients the doctor tried to call in while unpaid: reception is checking.
  const pendingPaymentChecks = useMemo(
    () =>
      branchFilteredAppointments.filter(
        (a: any) =>
          isPaymentCheckPending(a) &&
          a.paymentStatus !== 'paid' &&
          ['waiting', 'skipped', 'no_show'].includes(String(a.status || 'waiting')),
      ),
    [branchFilteredAppointments],
  )
  // Tell the doctor when reception answers.
  const paymentCheckSeenRef = useRef<Map<string, string>>(new Map())
  useEffect(() => {
    const seen = paymentCheckSeenRef.current
    for (const a of rawAppointments as any[]) {
      const status = String(a?.paymentCheck?.status || '')
      if (!status) continue
      const key = `${status}:${a.paymentCheck?.answeredAt || a.paymentCheck?.requestedAt || ''}`
      const before = seen.get(a.id)
      seen.set(a.id, key)
      if (!before || before === key || !before.startsWith('pending:')) continue
      if (status === 'paid') {
        toast.success(isRtl ? `الاستقبال أكد إن «${a.patientName}» دفع` : `Reception confirmed "${a.patientName}" paid`, { id: `pay-ans-${a.id}` })
      } else if (status === 'unpaid') {
        toast.warning(isRtl ? `«${a.patientName}» مدفعش، فاتخطّى دوره` : `"${a.patientName}" has not paid; their turn was skipped`, { id: `pay-ans-${a.id}` })
      }
    }
  }, [rawAppointments, isRtl])

  // Whatever is written for the current visit (Rx, vitals, alerts, follow-up)
  // is saved to the patient file before the visit is finished.
  const finishSaverRef = useRef<(() => Promise<boolean>) | null>(null)
  const registerFinishSaver = useCallback((saver: (() => Promise<boolean>) | null) => {
    finishSaverRef.current = saver
  }, [])
  const saveVisitBeforeFinish = useCallback(async (appointmentId: string): Promise<boolean> => {
    if (!finishSaverRef.current || appointmentId !== currentPatient?.id) return true
    try {
      const ok = await finishSaverRef.current()
      if (!ok) {
        toast.error(isRtl ? 'مقدرناش نحفظ بيانات الكشف، راجعها الأول وبعدين أنهِ الكشف' : 'Could not save this visit. Check it, then finish the visit.')
      }
      return ok
    } catch {
      toast.error(isRtl ? 'مقدرناش نحفظ بيانات الكشف، راجعها الأول وبعدين أنهِ الكشف' : 'Could not save this visit. Check it, then finish the visit.')
      return false
    }
  }, [currentPatient?.id, isRtl])

  const handleTransitionWithGuard = useCallback(
    async (appointmentId: string, action: QueueTransitionAction) => {
      const anotherActive = activeInProgressPatients.find((a) => a.id !== appointmentId)
      if ((action === 'start' || action === 'resume') && anotherActive) {
        setPendingActionGuard({
          title: (isRtl ? 'يوجد كشف نشط حالياً' : 'A consultation is in progress'),
          message: isRtl
            ? `المريض الحالي «${anotherActive.patientName}» لا يزال قيد الكشف. هل تريد إنهاء كشفه والانتقال لهذا المريض؟`
            : `The current patient "${anotherActive.patientName}" is still in consultation. Finish it and switch to this patient?`,
          targetTransition: { appointmentId, action },
        })
        return
      }
      if (action === 'complete' && !(await saveVisitBeforeFinish(appointmentId))) return
      await executeTransitionDirect(appointmentId, action, false)
    },
    [activeInProgressPatients, executeTransitionDirect, isRtl, saveVisitBeforeFinish],
  )

  const handleCallNext = useCallback(async () => {
    if (!nextWaitingPatient) {
      toast.info((isRtl ? 'لا يوجد مرضى في قائمة الانتظار حالياً' : 'No patients are waiting right now'))
      return
    }
    if (activeInProgressPatients.length > 0) {
      const curr = activeInProgressPatients[0]
      setPendingActionGuard({
        title: (isRtl ? 'إنهاء الكشف الحالي ومناداة التالي' : 'Finish the current consultation and call the next patient'),
        message: isRtl
          ? `المريض «${curr.patientName}» لا يزال في حالة كشف. هل تريد إنهاء كشفه ومناداة «${nextWaitingPatient.patientName}»؟`
          : `"${curr.patientName}" is still in consultation. Finish it and call "${nextWaitingPatient.patientName}"?`,
        targetTransition: { appointmentId: nextWaitingPatient.id, action: 'start' },
      })
      return
    }
    const ok = await executeTransitionDirect(nextWaitingPatient.id, 'start', false)
    if (ok) toast.success(isRtl ? `تم دخول المريض #${nextWaitingPatient.queue_number} — ${nextWaitingPatient.patientName}` : `Patient #${nextWaitingPatient.queue_number} — ${nextWaitingPatient.patientName} called in`)
  }, [nextWaitingPatient, activeInProgressPatients, executeTransitionDirect, isRtl])

  const handleCompleteAndCallNext = useCallback(async () => {
    const activeTarget = activeAndPausedPatients.find((a) => a.id === currentPatient?.id) || currentPatient
    if (!activeTarget) return
    if (!(await saveVisitBeforeFinish(activeTarget.id))) return
    const completed = await executeTransitionDirect(activeTarget.id, 'complete', false)
    if (!completed) return
    if (nextWaitingPatient && nextWaitingPatient.id !== activeTarget.id) {
      const started = await executeTransitionDirect(nextWaitingPatient.id, 'start', true)
      if (started) {
        toast.success(isRtl ? `تم إنهاء الكشف ودخول #${nextWaitingPatient.queue_number} — ${nextWaitingPatient.patientName}` : `Consultation finished; #${nextWaitingPatient.queue_number} — ${nextWaitingPatient.patientName} called in`)
      } else {
        // Next patient could not come in (e.g. waiting for reception to confirm payment).
        setSelectedAppointmentId(null)
      }
    } else {
      setSelectedAppointmentId(null)
      toast.success((isRtl ? 'تم إنهاء الكشف بنجاح' : 'Consultation finished'))
    }
  }, [activeAndPausedPatients, currentPatient, nextWaitingPatient, executeTransitionDirect, isRtl, saveVisitBeforeFinish])

  const handleSelectPatientWithGuard = useCallback(
    (appt: any) => {
      if (!appt || appt.id === currentPatient?.id) return
      if (hasUnsavedDraftChanges) {
        setPendingActionGuard({
          title: (isRtl ? 'توجد تعديلات روشتة غير محفوظة' : 'There are unsaved prescription changes'),
          message: isRtl
            ? `يتم حفظ المسودة تلقائياً لملف «${currentPatient?.patientName || 'المريض'}»، لكن يمكنك الانتقال لعرض ملف «${appt.patientName}» الآن.`
            : `The draft is saved automatically for "${currentPatient?.patientName || 'the patient'}", and you can switch to "${appt.patientName}" now.`,
          targetAppointment: appt,
        })
        return
      }
      setSelectedAppointmentId(appt.id)
    },
    [currentPatient, hasUnsavedDraftChanges, isRtl],
  )

  const handleToggleFocusMode = () => {
    setFocusMode((prev) => {
      const next = !prev
      // Focus = the patient and the prescription only.
      if (next) setActiveTab('prescription')
      // Focus mode hides the queue; leaving it restores the doctor's choice.
      setQueueCollapsed(next ? true : queuePrefRef.current, false)
      return next
    })
  }

  // Focus mode hides the app chrome (sidebar, top bar, mobile nav) too; Esc leaves it.
  useEffect(() => {
    const root = document.documentElement
    if (!focusMode) {
      root.removeAttribute('data-yc-focus')
      return
    }
    root.setAttribute('data-yc-focus', '')
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (document.querySelector('[role="dialog"], .yc-rx-preview-full')) return
      setFocusMode(false)
      setQueueCollapsed(queuePrefRef.current, false)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      root.removeAttribute('data-yc-focus')
      window.removeEventListener('keydown', onKey)
    }
  }, [focusMode])

  // Safe Opt-In Keyboard Shortcuts (never triggers inside form inputs & never auto-saves Rx)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return
      const target = e.target as HTMLElement | null
      const tag = target?.tagName?.toUpperCase() || ''
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return
      }
      const key = e.key.toLowerCase()
      if (key >= '1' && key <= '7') {
        const tab = WORKSPACE_TABS[Number(key) - 1]
        if (tab) {
          e.preventDefault()
          setActiveTab(tab.key)
        }
      } else if (key === 'f') {
        e.preventDefault()
        handleToggleFocusMode()
      } else if (key === 'n') {
        e.preventDefault()
        void handleCallNext()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleCallNext])

  if (loading && !clinic) {
    return <PageSkeleton variant="detail" />
  }

  return (
    <div className="yc-dx-page mx-auto max-w-[1600px] space-y-4 p-3 sm:p-5 lg:p-6" dir={dir}>
      {/* Compact Focus Mode Bar OR Full Medical Hero Banner */}
      {focusMode ? (
        <div data-tour="dw-hero" className="yc-rx-bar motion-enter justify-between !top-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Badge className="bg-[#086BFA] text-white font-black text-[0.6875rem]">{isRtl ? 'وضع التركيز' : 'Focus mode'}</Badge>
            <span className="text-xs sm:text-sm font-black text-foreground truncate">
              {currentPatient
                ? `#${currentPatient.queue_number} — ${currentPatient.patientName}`
                : (isRtl ? 'لا يوجد مريض محدد' : 'No patient selected')}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {currentPatient && ['in_progress', 'examining', 'paused'].includes(String(currentPatient.status || '')) && (
              <Button
                type="button"
                size="sm"
                disabled={isBusyQueue}
                onClick={() => void handleCompleteAndCallNext()}
                className="h-8 text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl cursor-pointer gap-1"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{isRtl ? 'إنهاء ودخول التالي' : 'Finish & call next'}</span>
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleToggleFocusMode}
              className="h-8 text-xs font-bold rounded-xl cursor-pointer gap-1"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              <span>{isRtl ? 'خروج' : 'Exit'}</span>
            </Button>
          </div>
        </div>
      ) : null}

      {/* Live-queue problems are the only thing shown above the patient */}
      {!focusMode && queueError && (
        <Badge variant="destructive" className="text-[0.6875rem] font-bold gap-1">
          <AlertTriangle className="w-3 h-3" />
          <span>{queueError}</span>
        </Badge>
      )}

      {pendingPaymentChecks.length > 0 && (
        <div className="motion-enter flex flex-wrap items-center gap-2 rounded-2xl border border-amber-300/70 bg-amber-50 px-4 py-2.5 text-xs font-bold text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200" role="status">
          <Hourglass className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{isRtl ? 'مستنيين الاستقبال يأكد الدفع:' : 'Waiting for reception to confirm payment:'}</span>
          {pendingPaymentChecks.map((a: any) => (
            <span key={a.id} className="rounded-full bg-white/80 px-2.5 py-0.5 font-black dark:bg-black/20">
              #{a.queue_number} {a.patientName}
            </span>
          ))}
        </div>
      )}

      {/* Current Active / Next Patient Deck (focus mode shows the slim bar instead) */}
      {!focusMode && <CurrentPatientDeck
        slug={slug}
        patient={currentPatient}
        nextWaitingPatient={nextWaitingPatient}
        lastVisitDate={lastVisitDate}
        hasOtherInProgress={Boolean(
          currentPatient &&
            activeInProgressPatients.some((a) => a.id !== currentPatient.id),
        )}
        isBusy={isBusyQueue}
        onTransition={handleTransitionWithGuard}
        onCallNext={handleCallNext}
        onCompleteAndCallNext={handleCompleteAndCallNext}
        onOpenClinicalTab={(tab) => setActiveTab(tab)}
        onOpenBilling={currentPatient ? () => setBillingAppt(currentPatient) : undefined}
        fallbackAllergies={rxFlags.allergies}
        fallbackChronic={rxFlags.chronicDiseases}
        caseHistory={caseHistory}
        averageExamMinutes={statsSummary.averageExamMinutes}
        clinicNotice={
          scheduleStatus.isPausedReception
            ? (isRtl ? 'الحجز متوقف مؤقتاً' : 'Booking paused')
            : !scheduleStatus.isOpen
            ? (isRtl ? 'خارج ساعات العمل' : 'Outside working hours')
            : null
        }
        waitingSince={waitingPatients.map((a) => a.arrivedAt || a.checkedInAt || a.createdAt || null)}
      />}

      <AppointmentBillingModal
        open={Boolean(billingAppt)}
        onClose={() => setBillingAppt(null)}
        slug={slug}
        clinic={clinic}
        appointment={billingAppt}
        isRtl={isRtl}
        dir={dir}
      />

      {/* Main Split Workspace: Clinical Tabs + Collapsible Real-Time Queue */}
      <div data-tour="dw-workspace" className={`grid gap-4 items-start ${queueCollapsed ? 'lg:grid-cols-1' : 'lg:grid-cols-12'}`}>
        <div className={queueCollapsed ? 'lg:col-span-1' : 'lg:col-span-9 order-2 lg:order-1 min-w-0'}>
          <WorkspaceClinicalTabs
            slug={slug}
            clinic={clinic}
            selectedPatient={currentPatient}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            focusMode={focusMode}
            isBusyQueue={isBusyQueue}
            onDirtyChange={setHasUnsavedDraftChanges}
            onSavedSuccess={({ prescriptionId, appointmentId: savedApptId }) => {
              if (savedApptId) {
                setRawAppointments((prev) =>
                  prev.map((a) =>
                    a.id === savedApptId
                      ? { ...a, prescription_id: prescriptionId, prescriptionStatus: 'approved' }
                      : a,
                  ),
                )
              }
            }}
            onSaveAndComplete={async () => {
              if (!currentPatient) return
              if (!(await saveVisitBeforeFinish(currentPatient.id))) return
              await executeTransitionDirect(currentPatient.id, 'complete', false)
            }}
            onRegisterFinishSaver={registerFinishSaver}
            onSaveAndCallNext={handleCompleteAndCallNext}
            onPatientClinicalPatch={(apptId, patch) => {
              setRawAppointments((prev) =>
                prev.map((a) => (a.id === apptId ? { ...a, ...patch } : a)),
              )
            }}
            onHistoryLastVisitLoaded={setLastVisitDate}
            onRxFlagsChange={setRxFlags}
            onCaseHistory={setCaseHistory}
            tabsEnd={
              <>
                <button
                  type="button"
                  onClick={() => setQueueCollapsed((c) => !c)}
                  aria-pressed={!queueCollapsed}
                  className="yc-dx-tool motion-press"
                  title={isRtl ? 'الطابور' : 'Queue'}
                >
                  <Users className="text-[#087CF4]" />
                  <span className="hidden xl:inline">{isRtl ? 'الطابور' : 'Queue'}</span>
                  <span className="yc-dx-tab-count">{waitingPatients.length}</span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleFocusMode}
                  className="yc-dx-tool motion-press"
                  title={isRtl ? 'وضع التركيز (Alt+F)' : 'Focus mode (Alt+F)'}
                  aria-label={isRtl ? 'وضع التركيز' : 'Focus mode'}
                >
                  <Maximize2 className="text-[#087CF4]" />
                  <span className="hidden xl:inline">{isRtl ? 'تركيز' : 'Focus'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowShortcutsModal(true)}
                  className="yc-dx-tool motion-press !px-2.5 hidden md:inline-flex"
                  title={isRtl ? 'اختصارات لوحة المفاتيح' : 'Keyboard shortcuts'}
                  aria-label={isRtl ? 'اختصارات لوحة المفاتيح' : 'Keyboard shortcuts'}
                >
                  <Keyboard className="text-muted-foreground" />
                </button>
              </>
            }
          />
        </div>

        {!queueCollapsed && (
        <div id="doctor-live-queue" className="motion-pop lg:col-span-3 order-1 lg:order-2">
          <CollapsibleQueueSidebar
            collapsed={queueCollapsed}
            onToggleCollapse={() => setQueueCollapsed((c) => !c)}
            waitingPatients={waitingPatients}
            activeAndPausedPatients={activeAndPausedPatients}
            skippedPatients={skippedPatients}
            completedPatients={completedPatients}
            selectedAppointmentId={currentPatient?.id || null}
            onSelectAppointment={handleSelectPatientWithGuard}
            onTransition={handleTransitionWithGuard}
            isBusy={isBusyQueue}
            stats={statsSummary}
          />
        </div>
        )}
      </div>

      {/* Unsaved / Active Exam Guardrail Confirmation Modal */}
      <Dialog open={Boolean(pendingActionGuard)} onOpenChange={() => setPendingActionGuard(null)}>
        <DialogContent className="sm:max-w-md bg-card border border-border" dir={dir}>
          <DialogHeader>
            <DialogTitle className="text-base font-black flex items-center gap-2 text-amber-600">
              <AlertTriangle className="w-5 h-5" />
              <span>{pendingActionGuard?.title}</span>
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
            {pendingActionGuard?.message}
          </p>
          <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-border">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPendingActionGuard(null)}
              className="rounded-xl text-xs font-bold cursor-pointer"
            >
              {isRtl ? 'إلغاء' : 'Cancel'}
            </Button>
            {pendingActionGuard?.targetAppointment ? (
              <Button
                type="button"
                onClick={() => {
                  const target = pendingActionGuard.targetAppointment
                  setPendingActionGuard(null)
                  if (target) setSelectedAppointmentId(target.id)
                }}
                className="rounded-xl text-xs font-black bg-[#086BFA] hover:bg-[#087CF4] text-white cursor-pointer"
              >
                {isRtl ? 'متابعة الانتقال للمريض' : 'Continue to patient'}
              </Button>
            ) : pendingActionGuard?.targetTransition ? (
              <Button
                type="button"
                disabled={isBusyQueue}
                onClick={async () => {
                  const trans = pendingActionGuard.targetTransition
                  setPendingActionGuard(null)
                  if (trans) {
                    // The active visit gets finished by this switch: save it first.
                    const active = activeInProgressPatients.find((a) => a.id !== trans.appointmentId)
                    if (active && !(await saveVisitBeforeFinish(active.id))) return
                    await executeTransitionDirect(trans.appointmentId, trans.action, true)
                  }
                }}
                className="rounded-xl text-xs font-black yalla-gradient-btn text-white cursor-pointer gap-1.5"
              >
                <ArrowRightCircle className="w-4 h-4" />
                <span>{isRtl ? 'إنهاء النشط والانتقال' : 'Finish active & switch'}</span>
              </Button>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>

      {/* Keyboard Shortcuts Reference Modal */}
      <Dialog open={showShortcutsModal} onOpenChange={setShowShortcutsModal}>
        <DialogContent className="sm:max-w-md bg-card border border-border" dir={dir}>
          <DialogHeader>
            <DialogTitle className="text-base font-black flex items-center gap-2">
              <Keyboard className="w-5 h-5 text-[#086BFA]" />
              <span>{isRtl ? 'اختصارات لوحة المفاتيح الآمنة' : 'Safe keyboard shortcuts'}</span>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2 text-xs">
            {[
              { keys: 'Alt + 1..7', desc: (isRtl ? 'التنقل الفوري بين تبويبات مساحة العمل السبعة' : 'Jump between the seven workspace tabs') },
              { keys: 'Alt + F', desc: (isRtl ? 'تفعيل أو إغلاق وضع التركيز (Focus Mode)' : 'Toggle focus mode') },
              { keys: 'Alt + N', desc: (isRtl ? 'مناداة ودخول المريض التالي في الطابور' : 'Call in the next patient in the queue') },
            ].map((item) => (
              <div key={item.keys} className="flex items-center justify-between p-2.5 rounded-xl bg-secondary/40 border border-border">
                <span className="font-bold text-foreground">{item.desc}</span>
                <kbd className="px-2 py-1 rounded-lg bg-background border border-border font-mono font-black text-[0.6875rem]" dir="ltr">
                  {item.keys}
                </kbd>
              </div>
            ))}
            <p className="text-[0.6875rem] text-muted-foreground pt-1">
              {isRtl ? 'يتم تعطيل الاختصارات تلقائياً أثناء الكتابة داخل الحقول الطبية ولا تقوم أبداً باعتماد أو إرسال روشتة تلقائياً.' : 'Shortcuts are disabled while typing in medical fields and never approve or send a prescription automatically.'}
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
