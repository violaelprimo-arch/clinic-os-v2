'use client'

import { formatPhoneForDisplay } from '@/lib/countryPhoneHelper'
import { useState, useEffect, useMemo, useRef } from 'react'
import { ReceptionLivePanel, patientRecordHref, prescriptionHref } from '@/components/clinic/ReceptionLivePanel'
import { ActionMenu } from '@/components/common/ActionMenu'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import {
  Calendar, Users, Clock, CheckCircle2, DollarSign,
  Play, MessageCircle, ArrowLeft, ArrowRight, UserCheck,
  UserX, SkipForward, FileSignature, Phone, Filter,
  Sparkles, AlertCircle, ChevronDown, ChevronUp, RefreshCw, ArrowUpDown, X, RotateCcw,
  Printer, Download, Tag, Check, Eye, Building2, Percent, FileSpreadsheet,
  ExternalLink, Copy, Search, Tv, Ticket, UserPlus,
  GripVertical, ArrowUp, ArrowDown, ClipboardList, CalendarClock, CalendarX2, Receipt, Undo2,
} from 'lucide-react'
import Link from 'next/link'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { sortQueue } from '@/lib/queueCalculations'
import { ThermalReceiptModal } from '@/components/clinic/ThermalReceiptModal'
import { ShiftClosingModal } from '@/components/clinic/ShiftClosingModal'
import { ExaminationTicketModal } from '@/components/clinic/ExaminationTicketModal'
import { ThermalReceiptData, generateExaminationTicketHtml, printHtmlViaIframe } from '@/lib/printService'
import { openManualWhatsAppChat, formatQueueAlertWhatsAppMessage, formatPaymentConfirmationWhatsAppMessage } from '@/lib/whatsappShare'
import { exportAppointmentsToExcel } from '@/lib/excelExport'
import { canProfileViewFinancials } from '@/lib/staff-permissions'
import { normalizePatientPrivacySettings, redactPatientForStaff } from '@/lib/clinic-erp'
import { isClinicFeatureEnabled } from '@/lib/featurePermissions'
import { useClinicWhatsAppPolicy } from '@/lib/useClinicWhatsAppPolicy'
import { useLanguage } from '@/context/LanguageContext'
import { resolveEffectiveDailyLimit, isAppointmentActive } from '@/lib/bookingCapacity'
import {
  computeQueueWatermark,
  connectClinicQueueWebSocket,
  mergeQueueWatermark,
  publishClinicQueueSignal,
  shouldAcceptQueueSnapshot,
  subscribeClinicQueueSignal,
  type QueueWatermark,
} from '@/lib/queueSync'
import { isQueuedResponse, offlineMutation } from '@/lib/offline/offline-fetch'
import { serverMessage } from '@/lib/utils'
import { PaymentCheckRequests } from '@/components/clinic/PaymentCheckRequests'
import { isPaymentCheckPending } from '@/lib/payment-gate'
import { AnimatedNumber } from '@/components/common/AnimatedNumber'
import { LatchedModal, ModalHeader } from '@/components/ui/modal'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { AppointmentChangeModal } from '@/components/clinic/reception/AppointmentChangeModal'
import { AppointmentBillingModal } from '@/components/clinic/reception/AppointmentBillingModal'
import { DayControlBar } from '@/components/clinic/reception/DayControlBar'
import { resolveAppointmentFinancials } from '@/lib/financial-reporting'
import { hasExtendedBill } from '@/lib/appointment-billing'

const QUEUE_ACTION_LABELS: Record<'start' | 'complete' | 'recall' | 'skip' | 'requeue' | 'no_show', { ar: string; en: string }> = {
  start: { ar: 'دخول', en: 'Call in' },
  complete: { ar: 'إنهاء كشف', en: 'Finish visit for' },
  recall: { ar: 'إعادة نداء', en: 'Recall' },
  skip: { ar: 'تخطي', en: 'Skip' },
  requeue: { ar: 'إرجاع للدور', en: 'Back to queue:' },
  no_show: { ar: 'لم يحضر', en: 'No-show:' },
}

export function AdminDashboard({ clinic }: { clinic: any }) {
  const { t, tDynamic, language, dir, isRtl } = useLanguage()
  const { policy: waPolicy } = useClinicWhatsAppPolicy(clinic?.slug || null)
  const isFinanceEnabled = useMemo(() => isClinicFeatureEnabled(clinic, 'finance'), [clinic])
  // Accounts without the "accounts"/"finance" permission never see an amount.
  const canViewMoney = useMemo(() => canProfileViewFinancials(clinic), [clinic])
  const isPrescriptionsEnabled = useMemo(() => isClinicFeatureEnabled(clinic, 'prescriptions'), [clinic])
  const isPatientAlertsEnabled = useMemo(() => isClinicFeatureEnabled(clinic, 'patientAlerts'), [clinic])
  const isTvEnabled = useMemo(() => isClinicFeatureEnabled(clinic, 'tvScreen'), [clinic])

  const showManualQueueWhatsApp = Boolean(
    waPolicy.sectionVisible &&
    waPolicy.serviceEnabled &&
    waPolicy.features.appointment_reminder?.visible &&
    waPolicy.features.appointment_reminder?.enabled &&
    !waPolicy.features.appointment_reminder?.autoSend,
  )
  const showRescheduleAction = Boolean(
    waPolicy.sectionVisible &&
    waPolicy.serviceEnabled &&
    waPolicy.features.reschedule_cancel?.visible &&
    waPolicy.features.reschedule_cancel?.enabled,
  )

  const [rawAppointments, setRawAppointments] = useState<any[]>([])
  // Status shown immediately after a queue button is pressed, until the
  // server confirms (then cleared) or rejects (then cleared = reverted).
  const [optimisticStatus, setOptimisticStatus] = useState<Record<string, string>>({})
  // The server already redacts assistant data; redacting again here also
  // covers records that come back from a mutation response or offline cache.
  const assistantPrivacy = useMemo(
    () => clinic?.staffRole === 'assistant' ? normalizePatientPrivacySettings(clinic?.patientPrivacy) : null,
    [clinic],
  )
  const displayAppointments = useMemo(() => {
    const ids = Object.keys(optimisticStatus)
    const source = assistantPrivacy
      ? rawAppointments.map((appt) => redactPatientForStaff(appt, 'assistant', assistantPrivacy))
      : rawAppointments
    if (ids.length === 0) return source
    return source.map((appt) =>
      optimisticStatus[appt.id] ? { ...appt, status: optimisticStatus[appt.id] } : appt,
    )
  }, [rawAppointments, optimisticStatus, assistantPrivacy])
  const [isLoading, setIsLoading] = useState(true)
  const [queueLoadError, setQueueLoadError] = useState<string | null>(null)
  const [isProcessing, setIsProcessing] = useState(false)
  const [serviceFilter, setServiceFilter] = useState('ALL')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedBranchId, setSelectedBranchId] = useState<string>('all')

  // Edit Turn State
  const [editingPatient, setEditingPatient] = useState<any | null>(null)
  const [editQueueNumber, setEditQueueNumber] = useState<string>('')
  const [editServiceName, setEditServiceName] = useState<string>('')
  const [editDate, setEditDate] = useState<string>('')
  const [editTime, setEditTime] = useState<string>('')
  const [isUpdatingQueue, setIsUpdatingQueue] = useState(false)

  // Discount Modal State
  const [discountModalAppt, setDiscountModalAppt] = useState<any | null>(null)
  const [discountType, setDiscountType] = useState<'fixed' | 'percentage'>('fixed')
  const [discountValue, setDiscountValue] = useState<string>('')
  const [isSavingDiscount, setIsSavingDiscount] = useState(false)

  // Chief complaint (patient options menu -> doctor's case summary)
  const [complaintModalAppt, setComplaintModalAppt] = useState<any | null>(null)
  const [complaintText, setComplaintText] = useState('')
  const [isSavingComplaint, setIsSavingComplaint] = useState(false)

  // Thermal Receipt Modal State
  const [selectedReceiptAppt, setSelectedReceiptAppt] = useState<any | null>(null)
  const [selectedTicketAppt, setSelectedTicketAppt] = useState<any | null>(null)
  const [isShiftClosingOpen, setIsShiftClosingOpen] = useState(false)
  // Cancel / reschedule, visit invoice (internal services + discounts), day closing
  const [changeRequest, setChangeRequest] = useState<{ mode: 'cancel' | 'reschedule'; appt: any } | null>(null)
  const [billingAppt, setBillingAppt] = useState<any | null>(null)
  const [dayControlRefresh, setDayControlRefresh] = useState(0)

  // Direct 1-Click Examination Ticket Thermal Print (80mm)
  const handleDirectPrintTicket = (appt: any) => {
    const ticketData = {
      clinicName: clinic?.clinicName || 'العيادة الطبية',
      branchName: appt.branchName || clinic?.branchName,
      logoUrl: clinic?.logoUrl,
      queueNumber: appt.queue_number || appt.turnNumber || '1',
      effectivePosition: appt.queue_number || '1',
      patientName: appt.patientName || 'المريض',
      patientPhone: appt.phone || '',
      serviceName: appt.serviceName || appt.service || 'كشف طبي',
      isUrgent: appt.isUrgent || false,
      date: appt.date || new Date().toISOString().split('T')[0],
      time: appt.time || '',
      paymentStatus: appt.paymentStatus || 'pending',
      appointmentId: appt.id
    }
    const html = generateExaminationTicketHtml(ticketData)
    printHtmlViaIframe(html, '80mm')
    toast.success(isRtl
      ? `تم إرسال تيكت الدور (#${ticketData.queueNumber} - ${ticketData.patientName}) للطابعة الحرارية 🖨️`
      : `Queue ticket (#${ticketData.queueNumber} - ${ticketData.patientName}) sent to the thermal printer 🖨️`)
  }

  // Image Preview Modal for Receipt Proof
  const [previewProofUrl, setPreviewProofUrl] = useState<string | null>(null)

  // Mobile expandable card
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null)

  // Listen to Branch Switcher events and read initial localStorage
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedBranch = localStorage.getItem('clinic_selected_branch') || 'all'
      setSelectedBranchId(savedBranch)

      const handleBranchChanged = (e: any) => {
        const bId = e.detail?.branchId || 'all'
        setSelectedBranchId(bId)
      }

      window.addEventListener('clinic_branch_changed', handleBranchChanged)
      return () => {
        window.removeEventListener('clinic_branch_changed', handleBranchChanged)
      }
    }
  }, [])

  // Today in Cairo Timezone (Africa/Cairo)
  const getCairoTodayDate = () => {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())
    } catch (e) {
      const d = new Date()
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }
  }

  const [selectedDashboardDate, setSelectedDashboardDate] = useState<string>(getCairoTodayDate())
  const refreshDayQueueRef = useRef<(() => Promise<void>) | null>(null)
  const transitionLockRef = useRef(false)
  const syncWatermarkRef = useRef<QueueWatermark | null>(null)
  const pollSeqRef = useRef(0)
  const lastAcceptedSeqRef = useRef(0)

  const applyAppointmentsWithWatermark = (
    nextAppointments: any[],
    incomingWatermark?: QueueWatermark | null,
    isMutation = false,
    reqSeq?: number,
  ) => {
    const resolvedWatermark =
      incomingWatermark ||
      computeQueueWatermark(
        nextAppointments,
        Date.now(),
        isMutation ? Date.now() : null,
      )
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
    syncWatermarkRef.current = mergeQueueWatermark(
      syncWatermarkRef.current,
      resolvedWatermark,
      { isMutation },
    )
    setRawAppointments(nextAppointments)
    return true
  }

  const patchLocalAppointment = (
    appointmentId: string,
    patch: Record<string, any>,
    nowIso: string = new Date().toISOString(),
  ) => {
    const patchWithTime = { ...patch, updatedAt: nowIso }
    setRawAppointments((prev) => {
      const next = prev.map((item) =>
        item.id === appointmentId ? { ...item, ...patchWithTime } : item,
      )
      const watermark = computeQueueWatermark(next, nowIso, nowIso)
      syncWatermarkRef.current = mergeQueueWatermark(
        syncWatermarkRef.current,
        watermark,
        { isMutation: true },
      )
      if (clinic?.slug) publishClinicQueueSignal(clinic.slug, watermark)
      return next
    })
  }

  // Durable Object WebSocket room delivers instant multi-device snapshots and updates.
  // HTTP polling stays dormant while the WebSocket is open and only activates as a
  // fallback if WebSockets cannot connect.
  useEffect(() => {
    if (!clinic?.id || !clinic?.slug) return
    let active = true
    let inFlight = false
    let pendingRefresh = false
    let scheduledTimer: number | null = null
    let bootFallbackTimer: number | null = null
    let currentController: AbortController | null = null
    let hasReceivedSnapshot = false
    let wsConnected = false
    syncWatermarkRef.current = null
    lastAcceptedSeqRef.current = 0
    pollSeqRef.current += 1
    setIsLoading(true)
    setQueueLoadError(null)

    const clearScheduled = () => {
      if (scheduledTimer !== null) {
        window.clearTimeout(scheduledTimer)
        scheduledTimer = null
      }
    }

    let retryingQueue = false

    const scheduleNext = () => {
      clearScheduled()
      if (!active || wsConnected) return
      if (document.visibilityState !== 'visible') return
      const delayMs = retryingQueue ? 30000 : 5000
      scheduledTimer = window.setTimeout(() => void refresh(false), delayMs)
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
      applyAppointmentsWithWatermark(
        appointments,
        incomingWatermark || null,
        false,
        reqSeq,
      )
      setQueueLoadError(null)
      setIsLoading(false)
    }

    const refresh = async (immediate = false) => {
      if (!active) return
      if (document.visibilityState !== 'visible') return
      if (immediate) clearScheduled()
      if (inFlight) {
        pendingRefresh = true
        return
      }
      inFlight = true
      const reqSeq = ++pollSeqRef.current
      const controller = new AbortController()
      currentController = controller
      try {
        const response = await fetch(
          `/api/clinic/${encodeURIComponent(clinic.slug)}/appointments/day?date=${encodeURIComponent(selectedDashboardDate)}`,
          { cache: 'no-store', credentials: 'same-origin', signal: controller.signal },
        )
        const data = await response.json().catch(() => ({}))
        if (!response.ok || data.success !== true ||
            !Array.isArray(data.appointments)) {
          throw new Error(data.error || 'CLINIC_DAY_QUEUE_UNAVAILABLE')
        }
        retryingQueue = false
        if (!active) return
        applyIncomingSnapshot(
          data.appointments,
          data.queueWatermark || null,
          reqSeq,
        )
      } catch (err) {
        retryingQueue = true
        if (!active || (err instanceof Error && err.name === 'AbortError')) return
        console.warn('[clinic-dashboard] Queue refresh failed:',
          err instanceof Error ? err.message : 'UNKNOWN')
        setQueueLoadError((isRtl ? 'تعذر تحميل حجوزات هذا اليوم من Firebase. نحتفظ بآخر بيانات سليمة إلى أن يعود الاتصال.' : 'Unable to load today\'s bookings. The last valid data is kept until the connection is restored.'))
        setIsLoading(false)
      } finally {
        if (currentController === controller) currentController = null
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
      date: selectedDashboardDate,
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
        if (connected) {
          clearScheduled()
        } else if (document.visibilityState === 'visible') {
          scheduleNext()
        }
      },
      onAuthRevoked: () => {
        if (!active) return
        wsConnected = false
        setQueueLoadError((isRtl ? 'انتهت صلاحية جلسة العمل أو تم تغيير بيانات الدخول. يرجى تسجيل الدخول مجدداً.' : 'Your session has expired or the login credentials changed. Please sign in again.'))
      },
    })

    // Only run HTTP fallback on boot if WebSocket did not deliver the initial snapshot promptly.
    bootFallbackTimer = window.setTimeout(() => {
      bootFallbackTimer = null
      if (active && !hasReceivedSnapshot && !wsHandle.isConnected()) {
        void refresh(true)
      }
    }, 1200)

    const onImmediateSignal = () => {
      if (!wsHandle.isConnected()) {
        void refresh(true)
      }
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        if (!wsHandle.isConnected()) void refresh(true)
      } else {
        clearScheduled()
      }
    }
    const unsubscribeSignal = subscribeClinicQueueSignal(clinic.slug, onImmediateSignal)
    window.addEventListener('focus', onImmediateSignal)
    window.addEventListener('clinic_payment_confirmed', onImmediateSignal)
    document.addEventListener('visibilitychange', onVisibilityChange)

    refreshDayQueueRef.current = () => {
      if (wsHandle.isConnected()) {
        wsHandle.requestResync()
        return Promise.resolve()
      }
      return refresh(true)
    }
    return () => {
      active = false
      if (refreshDayQueueRef.current) {
        refreshDayQueueRef.current = null
      }
      if (bootFallbackTimer !== null) {
        window.clearTimeout(bootFallbackTimer)
        bootFallbackTimer = null
      }
      clearScheduled()
      wsHandle.close()
      currentController?.abort()
      unsubscribeSignal()
      window.removeEventListener('focus', onImmediateSignal)
      window.removeEventListener('clinic_payment_confirmed', onImmediateSignal)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [clinic?.id, clinic?.slug, selectedDashboardDate])

  const [branches, setBranches] = useState<any[]>([])

  // Read the same real, owner-registered branch list as the clinic header
  // and booking API. Never rely on a legacy "main" placeholder or a stale
  // browser-only Firestore snapshot that may exclude clinic_id-only records.
  useEffect(() => {
    if (!clinic?.id || !clinic?.slug) return
    let cancelled = false
    const load = async () => {
      try {
        const response = await fetch(
          `/api/clinic/${encodeURIComponent(clinic.slug)}/branches`,
          { credentials: 'same-origin', cache: 'no-store' },
        )
        const data = await response.json().catch(() => ({}))
        if (!response.ok || !Array.isArray(data.branches)) {
          throw new Error(data.error || 'BRANCH_CATALOG_UNAVAILABLE')
        }
        if (cancelled) return
        const registered = data.branches.filter((b: any) => b && !b.isArchived)
        setBranches(registered)
        // Normalize a stale persisted branch without side effects inside a
        // React state updater. The layout also receives the same event.
        const previous = localStorage.getItem('clinic_selected_branch') || 'all'
        if (previous !== 'all' &&
            !registered.some((branch: any) => branch.id === previous)) {
          const next = (previous === 'main'
            ? registered.find((branch: any) => branch.isMain)?.id : null) || 'all'
          localStorage.setItem('clinic_selected_branch', next)
          setSelectedBranchId(next)
          window.dispatchEvent(new CustomEvent('clinic_branch_changed', {
            detail: { branchId: next },
          }))
        }
      } catch (error) {
        if (!cancelled) {
          console.warn('[clinic-dashboard] Registered branches unavailable:',
            error instanceof Error ? error.message : 'UNKNOWN')
          setQueueLoadError((isRtl ? 'تعذر تحميل قائمة الفروع. لن نعرض فروعًا افتراضية غير مسجلة.' : 'Unable to load branches. Unregistered default branches will not be shown.'))
        }
      }
    }
    void load()
    return () => { cancelled = true }
  }, [clinic?.id, clinic?.slug])

  // Filter by selected branch
  const branchFilteredAppointments = useMemo(() => {
    if (!selectedBranchId || selectedBranchId === 'all') {
      return displayAppointments
    }
    const currentBranchObj = branches.find(b => b.id === selectedBranchId)
    const isMainBranchSelected = selectedBranchId === 'main' || currentBranchObj?.isMain

    return displayAppointments.filter(appt => {
      const apptBranch = appt.branch_id || appt.branchId
      if (apptBranch) {
        return apptBranch === selectedBranchId
      }
      return isMainBranchSelected
    })
  }, [displayAppointments, selectedBranchId, branches])

  // Intelligent Queue Sorting adhering to clinic settings
  const bookings = useMemo(() => {
    const data = branchFilteredAppointments
    const completed = data
      .filter((d: any) => d.status === 'completed' || d.status === 'cancelled')
      .sort((a: any, b: any) => (a.queue_number || 0) - (b.queue_number || 0))
    const inProgress = data.filter((d: any) => d.status === 'in_progress' || d.status === 'paused')
    const skipped = data.filter((d: any) => d.status === 'skipped' || d.status === 'no_show')
    const orderedWaiting = sortQueue(data, clinic)
    return [...inProgress, ...orderedWaiting, ...skipped, ...completed]
  }, [branchFilteredAppointments, clinic])

  const skippedPatients = useMemo(() => {
    return branchFilteredAppointments.filter((b: any) => b.status === 'skipped' || b.status === 'no_show')
  }, [branchFilteredAppointments])

  // Categorize bookings
  const currentPatient = useMemo(() => {
    return bookings.find(b => b.status === 'in_progress') || null
  }, [bookings])

  const waitingPatients = useMemo(() => {
    return bookings.filter(b => b.status === 'waiting' || !b.status)
  }, [bookings])

  const nextPatient = useMemo(() => {
    return waitingPatients.length > 0 ? waitingPatients[0] : null
  }, [waitingPatients])

  const completedPatients = useMemo(() => {
    return bookings.filter(b => b.status === 'completed')
  }, [bookings])

  // Pending verification transfers (InstaPay / Wallet)
  const pendingPayments = useMemo(() => {
    return bookings.filter(b => 
      b.paymentStatus === 'pending_verification' || 
      (b.paymentMethod && b.paymentMethod !== 'cash' && b.paymentStatus !== 'paid')
    )
  }, [bookings])

  // Active daily bookings count (excluding cancelled)
  const activeBookingsCount = useMemo(() => {
    return branchFilteredAppointments.filter((d: any) => isAppointmentActive(d.status)).length
  }, [branchFilteredAppointments])

  // Resolve daily limit based on selected branch or clinic settings (unified resolution)
  const effectiveMaxDailyBookings = useMemo(() => {
    const selectedBranch = selectedBranchId && selectedBranchId !== 'all'
      ? branches.find(b => b.id === selectedBranchId)
      : undefined
    return resolveEffectiveDailyLimit(clinic, selectedBranch, branches.length > 1)
  }, [selectedBranchId, branches, clinic])

  const isCapacityFull = effectiveMaxDailyBookings > 0 && activeBookingsCount >= effectiveMaxDailyBookings

  const [statusTabFilter, setStatusTabFilter] = useState<'all' | 'waiting' | 'completed' | 'skipped' | 'cancelled'>('all')

  // ---- Drag-to-reorder for the waiting line ----
  const reorderableWaiting = useMemo(
    () => waitingPatients.filter((p: any) => !p.priorityNext),
    [waitingPatients],
  )
  const canReorderQueue =
    (statusTabFilter === 'all' || statusTabFilter === 'waiting') &&
    !searchQuery.trim() &&
    serviceFilter === 'ALL' &&
    reorderableWaiting.length > 1
  const [dragId, setDragId] = useState<string | null>(null)
  const [dragOverId, setDragOverId] = useState<string | null>(null)
  const [isReordering, setIsReordering] = useState(false)

  const commitQueueOrder = async (orderedIds: string[]) => {
    if (isReordering) return
    const nowIso = new Date().toISOString()
    // Optimistic: apply the manual order locally right away (ticket numbers never change)
    orderedIds.forEach((id, i) => patchLocalAppointment(id, { queueRank: i, queueRankedAt: nowIso }, nowIso))
    setIsReordering(true)
    try {
      const res = await offlineMutation(`/api/clinic/${encodeURIComponent(clinic.slug)}/appointments/reorder`, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderedIds }),
      }, { kind: 'queue-reorder', labelAr: 'تغيير ترتيب الدور', labelEn: 'Queue order change' })
      const data = await res.json().catch(() => ({}))
      if (isQueuedResponse(res)) {
        toast.info(isRtl ? 'اتغيّر الترتيب على الجهاز وهيترفع أول ما النت يرجع' : 'Order changed on this device; it will upload when the internet is back')
        return
      }
      if (!res.ok || !data.success) throw new Error(data.error || 'REORDER_FAILED')
      toast.success(isRtl ? 'اتغيّر ترتيب الدور' : 'Queue order updated')
    } catch {
      toast.error(isRtl ? 'تعذر تغيير الترتيب، رجّعنا الترتيب القديم' : 'Could not reorder; the previous order was restored')
      await refreshDayQueueRef.current?.()
    } finally {
      setIsReordering(false)
    }
  }

  const moveWaitingPatient = (id: string, target: string | number) => {
    const ids = reorderableWaiting.map((p: any) => p.id as string)
    const from = ids.indexOf(id)
    if (from < 0) return
    const to = typeof target === 'number' ? from + target : ids.indexOf(target)
    if (to < 0 || to >= ids.length || to === from) return
    const next = [...ids]
    next.splice(from, 1)
    next.splice(to, 0, id)
    void commitQueueOrder(next)
  }

  // Minute clock so "longest wait" keeps counting without re-fetching
  const [kpiClock, setKpiClock] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setKpiClock(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [])

  // Secondary numbers shown under each KPI card
  const kpiExtras = useMemo(() => {
    const nowMs = kpiClock
    const active = bookings.filter((b: any) => b.status !== 'cancelled')
    const inClinic = active.filter((b: any) => b.source === 'in_clinic').length
    const longestWait = waitingPatients.reduce((max: number, b: any) => {
      const since = Date.parse(String(b.arrivedAt || b.createdAt || ''))
      if (!Number.isFinite(since)) return max
      return Math.max(max, Math.round((nowMs - since) / 60000))
    }, 0)
    const unpaid = active
      .filter((b: any) => b.paymentStatus !== 'paid' && b.status !== 'completed')
      .reduce((sum: number, b: any) => sum + (Number(b.servicePrice) || 0), 0)
    return {
      online: active.length - inClinic,
      inClinic,
      longestWait: Math.max(0, Math.min(longestWait, 24 * 60)),
      priority: waitingPatients.filter((b: any) => b.priorityNext).length,
      unpaid,
    }
  }, [bookings, waitingPatients, kpiClock])

  // Dynamic Average Visit Duration: strictly isolated per branch
  const dynamicAverageVisitTime = useMemo(() => {
    const completedWithDuration = branchFilteredAppointments.filter(
      (a: any) => a.status === 'completed' && a.durationMinutes && a.durationMinutes > 0
    )
    if (completedWithDuration.length > 0) {
      const sum = completedWithDuration.reduce((acc: number, curr: any) => acc + Number(curr.durationMinutes), 0)
      return Math.round(sum / completedWithDuration.length)
    }

    const currentBranchObj = branches.find(b => b.id === selectedBranchId)
    if (currentBranchObj) {
      return Number(currentBranchObj.slotDuration || currentBranchObj.averageVisitTime) || 15
    }

    return Number(clinic?.averageVisitTime) || 15
  }, [branchFilteredAppointments, selectedBranchId, branches, clinic?.averageVisitTime])

  // Threshold alerts are emitted by server-side queue transitions,
  // not by a client effect that attempts forbidden Firestore writes.

  // Patients the doctor tried to call in before they paid.
  const paymentCheckRequests = useMemo(
    () =>
      bookings
        .filter(
          (b: any) =>
            isPaymentCheckPending(b) &&
            b.paymentStatus !== 'paid' &&
            ['waiting', 'skipped', 'no_show'].includes(String(b.status || 'waiting')),
        )
        .sort((a: any, b: any) => String(a.paymentCheck?.requestedAt || '').localeCompare(String(b.paymentCheck?.requestedAt || ''))),
    [bookings],
  )

  // Calculate totals
  const totalRevenue = useMemo(() => {
    return bookings.reduce((sum, b) => sum + (Number(b.servicePrice) || 0), 0)
  }, [bookings])

  // Table status filter tabs

  // Filtered queue for table
  const filteredBookings = useMemo(() => {
    return bookings.filter(b => {
      const matchesService = serviceFilter === 'ALL' || b.serviceId === serviceFilter || b.serviceName === serviceFilter
      const qNumStr = String(b.queue_number || '')
      const matchesSearch = !searchQuery ||
        (b.patientName && b.patientName.includes(searchQuery)) ||
        (b.phone && b.phone.includes(searchQuery)) ||
        qNumStr.includes(searchQuery)

      const matchesStatus =
        statusTabFilter === 'all'
          ? true
          : statusTabFilter === 'waiting'
          ? (b.status === 'waiting' || !b.status)
          : statusTabFilter === 'completed'
          ? b.status === 'completed'
          : statusTabFilter === 'skipped'
          ? (b.status === 'skipped' || b.status === 'no_show')
          : statusTabFilter === 'cancelled'
          ? b.status === 'cancelled'
          : true

      return matchesService && matchesSearch && matchesStatus
    })
  }, [bookings, serviceFilter, searchQuery, statusTabFilter])

  // Actions
  const handleOpenEditTurn = (patient: any) => {
    setEditingPatient(patient)
    setEditQueueNumber(String(patient.queue_number || ''))
    setEditServiceName(patient.serviceName || 'كشف عادي')
    setEditDate(String(patient.date || ''))
    setEditTime(String(patient.whatsappReminderTime || ''))
  }

  const handleSaveEditTurn = async () => {
    if (!editingPatient || isUpdatingQueue) return
    setIsUpdatingQueue(true)
    const effectiveSlug = clinic?.slug || 'demo'
    try {
      const dateChanged = Boolean(editDate && editDate !== String(editingPatient.date || ''))
      const timeChanged = Boolean(editTime && editTime !== String(editingPatient.whatsappReminderTime || ''))

      if (dateChanged || timeChanged) {
        const resRsch = await offlineMutation(`/api/clinic/${encodeURIComponent(effectiveSlug)}/appointments/manage`, {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'reschedule',
            appointmentId: editingPatient.id,
            newDate: editDate || editingPatient.date,
            newTime: editTime || undefined,
          }),
        }, {
          kind: 'reschedule',
          labelAr: `تغيير ميعاد ${editingPatient.patientName || ''}`.trim(),
          labelEn: `Reschedule ${editingPatient.patientName || ''}`.trim(),
        })
        const rschData = await resRsch.json().catch(() => ({}))
        if (!resRsch.ok || !rschData.success) throw new Error(rschData.error || 'RESCHEDULE_FAILED')
        patchLocalAppointment(editingPatient.id, rschData.appointment || { date: editDate }, rschData.serverTime || new Date().toISOString())
        if (dateChanged) {
          // Moved to another day with a new ticket from that day: nothing else to save here.
          toast.success(isRtl
            ? `اتنقل ${editingPatient.patientName} ليوم ${editDate}${rschData.appointment?.queue_number ? ` بدور #${rschData.appointment.queue_number}` : ''}`
            : `${editingPatient.patientName} moved to ${editDate}${rschData.appointment?.queue_number ? `, turn #${rschData.appointment.queue_number}` : ''}`)
          setEditingPatient(null)
          return
        }
      }

      const isUrgent = editServiceName.includes('مستعجل') || editServiceName.includes('طوارئ')
      const queueNum = Number(editQueueNumber) || editingPatient.queue_number
      const nextServiceName = editServiceName || editingPatient.serviceName
      const res = await offlineMutation(`/api/clinic/${encodeURIComponent(effectiveSlug)}/appointments/manage`, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'edit_turn',
          appointmentId: editingPatient.id,
          queueNumber: queueNum,
          serviceName: nextServiceName,
          isUrgent,
        }),
      }, {
        kind: 'edit-turn',
        labelAr: `تعديل دور ${editingPatient.patientName || ''}`.trim(),
        labelEn: `Edit turn for ${editingPatient.patientName || ''}`.trim(),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) throw new Error(data.error || 'EDIT_TURN_FAILED')
      const nowIso = data.serverTime || new Date().toISOString()
      patchLocalAppointment(
        editingPatient.id,
        data.appointment || { queue_number: queueNum, serviceName: nextServiceName, isUrgent },
        nowIso,
      )
      toast.success(
        dateChanged || timeChanged
          ? (isRtl ? `تم تعديل موعد ودور المريض ${editingPatient.patientName} بنجاح` : `Appointment and queue updated for ${editingPatient.patientName}`)
          : (isRtl ? `تم تعديل دور المريض ${editingPatient.patientName} بنجاح` : `Queue updated for ${editingPatient.patientName}`),
      )
      setEditingPatient(null)
    } catch (err) {
      toast.error((isRtl ? 'حدث خطأ أثناء تعديل الموعد أو الدور.' : 'Something went wrong while updating the appointment or queue.'))
    } finally {
      setIsUpdatingQueue(false)
    }
  }

  // Payment Confirmation Handler (No queue impact!)
  const handleConfirmPayment = async (patient: any) => {
    if (!patient || transitionLockRef.current || isProcessing) return
    transitionLockRef.current = true
    setIsProcessing(true)
    const effectiveSlug = clinic?.slug || 'demo'
    try {
      const res = await offlineMutation(`/api/clinic/${encodeURIComponent(effectiveSlug)}/payments/confirm`, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentId: patient.id })
      }, {
        kind: 'payment',
        labelAr: `تأكيد دفع ${patient.patientName || ''}`.trim(),
        labelEn: `Payment for ${patient.patientName || ''}`.trim(),
      })
      const data = await res.json().catch(() => ({}))
      if (isQueuedResponse(res)) {
        patchLocalAppointment(patient.id, { paymentStatus: 'paid' })
        toast.success(isRtl ? `اتسجل دفع ${patient.patientName} على الجهاز وهيترفع أول ما النت يرجع` : `Payment for ${patient.patientName} saved on this device; it will upload when the internet is back`)
        return
      }
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'PAYMENT_CONFIRM_FAILED')
      }

      if (data.appointment) {
        patchLocalAppointment(
          patient.id,
          data.appointment,
          data.serverTime || new Date().toISOString(),
        )
      } else {
        await refreshDayQueueRef.current?.()
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('clinic_payment_confirmed', { detail: { appointmentId: patient.id } }))
      }
      toast.success(isRtl ? `تم تأكيد استلام الدفع للمريض ${patient.patientName} بنجاح` : `Payment confirmed for ${patient.patientName}`)
    } catch (err) {
      toast.error(err instanceof Error && err.message !== 'PAYMENT_CONFIRM_FAILED'
        ? err.message
        : (isRtl ? 'حدث خطأ أثناء تأكيد الدفع.' : 'Something went wrong while confirming the payment.'))
    } finally {
      transitionLockRef.current = false
      setIsProcessing(false)
    }
  }

  // Payment Rejection Handler
  const handleRejectPayment = async (patient: any) => {
    if (!patient || transitionLockRef.current || isProcessing) return
    const confirmed = (await confirmDialog({ title: isRtl ? `هل أنت متأكد من رفض التحويل للمريض ${patient.patientName}؟` : `Reject the transfer for ${patient.patientName}?`, tone: 'danger', confirmLabel: isRtl ? 'أيوه، كمّل' : 'Yes, continue' }))
    if (!confirmed) return

    transitionLockRef.current = true
    setIsProcessing(true)
    const effectiveSlug = clinic?.slug || 'demo'
    try {
      const res = await offlineMutation(`/api/clinic/${encodeURIComponent(effectiveSlug)}/appointments/manage`, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reject_payment',
          appointmentId: patient.id,
        }),
      }, {
        kind: 'payment-reject',
        labelAr: `رفض دفع ${patient.patientName || ''}`.trim(),
        labelEn: `Payment rejection for ${patient.patientName || ''}`.trim(),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) throw new Error(data.error || 'REJECT_PAYMENT_FAILED')
      const nowIso = data.serverTime || new Date().toISOString()
      patchLocalAppointment(
        patient.id,
        data.appointment || { paymentStatus: 'unpaid', paymentRejectedAt: nowIso },
        nowIso,
      )
      toast.warning(isRtl ? `تم تسجيل رفض الدفع للمريض ${patient.patientName}` : `Payment rejection recorded for ${patient.patientName}`)
    } catch (err) {
      toast.error((isRtl ? 'حدث خطأ أثناء رفض الدفع.' : 'Something went wrong while rejecting the payment.'))
    } finally {
      transitionLockRef.current = false
      setIsProcessing(false)
    }
  }

  // Discount Handlers
  const handleOpenDiscountModal = (appt: any) => {
    setDiscountModalAppt(appt)
    if (appt.discount?.type) {
      setDiscountType(appt.discount.type)
      setDiscountValue(String(appt.discount.value || ''))
    } else {
      setDiscountType('fixed')
      setDiscountValue('')
    }
  }

  const handleSaveDiscount = async () => {
    if (!discountModalAppt || isSavingDiscount) return
    setIsSavingDiscount(true)
    const effectiveSlug = clinic?.slug || 'demo'
    try {
      const val = Number(discountValue) || 0
      const res = await offlineMutation(`/api/clinic/${encodeURIComponent(effectiveSlug)}/appointments/manage`, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'discount',
          appointmentId: discountModalAppt.id,
          discountType,
          discountValue: val,
        }),
      }, {
        kind: 'discount',
        labelAr: `خصم ${discountModalAppt.patientName || ''}`.trim(),
        labelEn: `Discount for ${discountModalAppt.patientName || ''}`.trim(),
      })
      const data = await res.json().catch(() => ({}))
      if (isQueuedResponse(res)) {
        patchLocalAppointment(discountModalAppt.id, { discount: { type: discountType, value: val } })
        toast.success(isRtl ? 'الخصم اتحفظ على الجهاز، والسعر الجديد هيتحسب أول ما النت يرجع' : 'Discount saved on this device; the new price is calculated when the internet is back')
        setDiscountModalAppt(null)
        return
      }
      if (!res.ok || !data.success || !data.appointment) {
        throw new Error(data.error || 'DISCOUNT_FAILED')
      }
      const nowIso = data.serverTime || new Date().toISOString()
      patchLocalAppointment(discountModalAppt.id, data.appointment, nowIso)

      toast.success(isRtl ? `تم تطبيق الخصم بنجاح! السعر الجديد: ${data.appointment.servicePrice} ج.م` : `Discount applied! New price: ${data.appointment.servicePrice} EGP`)
      setDiscountModalAppt(null)
    } catch (err) {
      toast.error((isRtl ? 'حدث خطأ أثناء حفظ الخصم.' : 'Something went wrong while saving the discount.'))
    } finally {
      setIsSavingDiscount(false)
    }
  }

  const handleOpenComplaintModal = (appt: any) => {
    setComplaintModalAppt(appt)
    setComplaintText(String(appt?.chiefComplaint || ''))
  }

  const handleSaveComplaint = async () => {
    if (!complaintModalAppt || isSavingComplaint) return
    setIsSavingComplaint(true)
    try {
      const res = await offlineMutation(`/api/clinic/${encodeURIComponent(clinic?.slug || '')}/appointments/manage`, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'set_complaint',
          appointmentId: complaintModalAppt.id,
          chiefComplaint: complaintText,
        }),
      }, {
        kind: 'complaint',
        labelAr: `شكوى ${complaintModalAppt.patientName || ''}`.trim(),
        labelEn: `Complaint for ${complaintModalAppt.patientName || ''}`.trim(),
      })
      const data = await res.json().catch(() => ({}))
      if (isQueuedResponse(res)) {
        patchLocalAppointment(complaintModalAppt.id, { chiefComplaint: complaintText })
        toast.success(isRtl ? 'الشكوى اتحفظت على الجهاز وهتترفع أول ما النت يرجع' : 'Complaint saved on this device; it will upload when the internet is back')
        setComplaintModalAppt(null)
        return
      }
      if (!res.ok || !data.success || !data.appointment) {
        throw new Error(data.error || 'COMPLAINT_FAILED')
      }
      patchLocalAppointment(complaintModalAppt.id, data.appointment, data.serverTime || new Date().toISOString())
      toast.success(
        complaintText.trim()
          ? (isRtl ? 'تم حفظ الشكوى وهتظهر للدكتور في ملخص الحالة' : 'Complaint saved; the doctor will see it in the case summary')
          : (isRtl ? 'تم مسح الشكوى' : 'Complaint cleared'),
      )
      setComplaintModalAppt(null)
    } catch (err: any) {
      toast.error(serverMessage(err?.message, isRtl) || (isRtl ? 'تعذر حفظ الشكوى' : 'Could not save the complaint'))
    } finally {
      setIsSavingComplaint(false)
    }
  }

  /** Queue transitions and phone notifications now share one trusted backend.
   * The browser can no longer mutate protected appointments or create alerts
   * directly with the Firebase client SDK. */
  const runQueueTransition = async (
    appointmentId: string,
    action: 'start' | 'complete' | 'recall' | 'skip' | 'requeue' | 'no_show',
  ) => {
    const slug = String(clinic?.slug || '')
    const optimisticNext: Partial<Record<typeof action, string>> = {
      start: 'in_progress',
      complete: 'completed',
      skip: 'skipped',
      requeue: 'waiting',
      no_show: 'no_show',
    }
    const nextStatus = optimisticNext[action]
    // Starting a patient completes whoever is inside on the server too.
    const alsoCompleted = action === 'start'
      ? rawAppointments
          .filter((a: any) => a.id !== appointmentId && a.status === 'in_progress')
          .map((a: any) => a.id as string)
      : []
    if (nextStatus) {
      setOptimisticStatus((prev) => {
        const next = { ...prev, [appointmentId]: nextStatus }
        for (const id of alsoCompleted) next[id] = 'completed'
        return next
      })
    }
    const clearOptimistic = () => {
      if (!nextStatus) return
      setOptimisticStatus((prev) => {
        const ids = [appointmentId, ...alsoCompleted]
        if (!ids.some((id) => id in prev)) return prev
        const next = { ...prev }
        for (const id of ids) delete next[id]
        return next
      })
    }
    try {
      const patientName = String(displayAppointments.find((a: any) => a.id === appointmentId)?.patientName || '')
      const response = await offlineMutation(
        `/api/clinic/${encodeURIComponent(slug)}/appointments/transition`,
        {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ appointmentId, action }),
        },
        {
          kind: `queue-${action}`,
          labelAr: `${QUEUE_ACTION_LABELS[action].ar} ${patientName}`.trim(),
          labelEn: `${QUEUE_ACTION_LABELS[action].en} ${patientName}`.trim(),
        },
      )
      const data = await response.json().catch(() => ({}))
      if (isQueuedResponse(response)) {
        // Keep the new status on screen until the server confirms it.
        const nowIso = new Date().toISOString()
        if (nextStatus) {
          patchLocalAppointment(appointmentId, { status: nextStatus }, nowIso)
          for (const id of alsoCompleted) patchLocalAppointment(id, { status: 'completed' }, nowIso)
        }
        toast.info(isRtl ? 'مفيش إنترنت: الحركة اتسجلت على الجهاز، وشاشة الانتظار هتتحدث أول ما النت يرجع' : 'Offline: saved on this device; the waiting-room screen updates when the internet is back', { id: 'yc-offline-queue' })
        return data
      }
      if (!response.ok || !data.success) {
        throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر تحديث حالة الدور' : 'Unable to update the queue status'))
      }

      if (Array.isArray(data.appointments)) {
        const serverTs = data.serverTime || new Date().toISOString()
        const nextWatermark: QueueWatermark =
          data.queueWatermark ||
          computeQueueWatermark(data.appointments, serverTs, serverTs)
        applyAppointmentsWithWatermark(data.appointments, nextWatermark, true)
        publishClinicQueueSignal(slug, nextWatermark)
      } else {
        await refreshDayQueueRef.current?.()
      }
      return data
    } finally {
      clearOptimistic()
    }
  }

  const handleStartExam = async (patient: any) => {
    if (!patient || transitionLockRef.current || isProcessing) return
    if (patient.paymentStatus !== 'paid' && patient.status !== 'completed') {
      const confirmed = (await confirmDialog({ title: isRtl
          ? (canViewMoney ? `⚠️ لم يتم تأكيد الدفع (${patient.servicePrice || 0} ج.م). هل استلمت المبلغ وتريد إدخال المريض؟` : '⚠️ لم يتم تأكيد الدفع. هل استلمت المبلغ وتريد إدخال المريض؟')
          : (canViewMoney ? `⚠️ Payment (${patient.servicePrice || 0} EGP) is not confirmed. Have you received it and want to call the patient in?` : '⚠️ Payment is not confirmed. Have you received it and want to call the patient in?'), tone: 'warning', confirmLabel: isRtl ? 'تأكيد' : 'Confirm' }))
      if (!confirmed) return
    }
    if (transitionLockRef.current) return
    transitionLockRef.current = true
    setIsProcessing(true)
    try {
      await runQueueTransition(patient.id, 'start')
      toast.success(isRtl ? `بدأ كشف المريض: ${patient.patientName}` : `Consultation started: ${patient.patientName}`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : (isRtl ? 'تعذر إدخال المريض' : 'Unable to call the patient in'))
    } finally {
      transitionLockRef.current = false
      setIsProcessing(false)
    }
  }

  const handleCompleteExam = async (patientId: string, patientName: string) => {
    if (transitionLockRef.current || isProcessing) return
    transitionLockRef.current = true
    setIsProcessing(true)
    try {
      await runQueueTransition(patientId, 'complete')
      toast.success(isRtl ? `تم إنهاء كشف: ${patientName}` : `Consultation finished: ${patientName}`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : (isRtl ? 'تعذر إنهاء الكشف' : 'Unable to finish the consultation'))
    } finally {
      transitionLockRef.current = false
      setIsProcessing(false)
    }
  }

  const handleRecallPatient = async (patient: any) => {
    if (!patient || transitionLockRef.current || isProcessing) return
    transitionLockRef.current = true
    setIsProcessing(true)
    try {
      await runQueueTransition(patient.id, 'recall')
      toast.success(isRtl ? `تمت إعادة النداء على المريض #${patient.queue_number}` : `Patient #${patient.queue_number} recalled`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : (isRtl ? 'تعذر إعادة النداء' : 'Unable to recall the patient'))
    } finally {
      transitionLockRef.current = false
      setIsProcessing(false)
    }
  }

  const handleSkipPatient = async (patient: any) => {
    if (!patient || transitionLockRef.current || isProcessing) return
    transitionLockRef.current = true
    setIsProcessing(true)
    try {
      const result = await runQueueTransition(patient.id, 'skip')
      toast.info(result.calledId
        ? (isRtl ? `تم تخطي المريض #${patient.queue_number} واستدعاء التالي` : `Patient #${patient.queue_number} skipped; next patient called`)
        : (isRtl ? `تم تخطي المريض #${patient.queue_number}. لا يوجد مريض آخر في الانتظار.` : `Patient #${patient.queue_number} skipped. No one else is waiting.`))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : (isRtl ? 'تعذر تخطي المريض' : 'Unable to skip the patient'))
    } finally {
      transitionLockRef.current = false
      setIsProcessing(false)
    }
  }

  const handleRequeueSkippedPatient = async (patient: any) => {
    if (!patient || transitionLockRef.current || isProcessing) return
    transitionLockRef.current = true
    setIsProcessing(true)
    try {
      await runQueueTransition(patient.id, 'requeue')
      if (statusTabFilter === 'skipped') setStatusTabFilter('all')
      toast.success(isRtl ? `عاد المريض #${patient.queue_number} لقائمة الانتظار` : `Patient #${patient.queue_number} returned to the queue`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : (isRtl ? 'تعذر إعادة المريض للانتظار' : 'Unable to return the patient to the queue'))
    } finally {
      transitionLockRef.current = false
      setIsProcessing(false)
    }
  }

  const handleNoShow = async (patientId: string) => {
    if (transitionLockRef.current || isProcessing) return
    transitionLockRef.current = true
    setIsProcessing(true)
    try {
      await runQueueTransition(patientId, 'no_show')
      toast.warning((isRtl ? 'تم تسجيل المريض: لم يحضر' : 'Patient marked as no-show'))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : (isRtl ? 'تعذر تسجيل الغياب' : 'Unable to record the no-show'))
    } finally {
      transitionLockRef.current = false
      setIsProcessing(false)
    }
  }

  const postManage = async (payload: Record<string, unknown>, labelAr: string, labelEn: string) => {
    const res = await offlineMutation(`/api/clinic/${encodeURIComponent(clinic.slug)}/appointments/manage`, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }, { kind: String(payload.action || 'manage'), labelAr, labelEn })
    if (isQueuedResponse(res)) return { queued: true as const, data: null }
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data?.success) throw new Error(String(data?.error || 'MANAGE_FAILED'))
    return { queued: false as const, data }
  }

  /** "حضر" marks the patient as here; "لم يحضر" moves the turn back 3 places. */
  const handleAttendance = async (patient: any, attendance: 'present' | 'absent') => {
    if (transitionLockRef.current || isProcessing) return
    transitionLockRef.current = true
    setIsProcessing(true)
    const nowIso = new Date().toISOString()
    if (attendance === 'present') patchLocalAppointment(patient.id, { attendance: 'present', arrivedAt: nowIso }, nowIso)
    try {
      const { queued, data } = await postManage(
        { action: 'set_attendance', appointmentId: patient.id, attendance },
        `${attendance === 'present' ? 'حضور' : 'تأجيل دور'} ${patient.patientName || ''}`.trim(),
        `${attendance === 'present' ? 'Arrived' : 'Postpone'} ${patient.patientName || ''}`.trim(),
      )
      if (queued) {
        toast.info(isRtl ? 'اتسجل على الجهاز وهيترفع أول ما النت يرجع' : 'Saved on this device; it will upload when the internet is back')
        return
      }
      const serverTime = data.serverTime || nowIso
      for (const appt of (Array.isArray(data.appointments) ? data.appointments : [data.appointment]).filter(Boolean)) {
        patchLocalAppointment(appt.id, appt, serverTime)
      }
      publishClinicQueueSignal(clinic.slug)
      if (attendance === 'present') {
        toast.success(isRtl ? `${patient.patientName} حاضر` : `${patient.patientName} is here`)
      } else {
        const moved = Number(data.movedBy || 0)
        toast.warning(
          moved > 0
            ? (isRtl ? `${patient.patientName} لم يحضر، دوره اتأجل ${moved} ${moved === 1 ? 'دور' : 'أدوار'}` : `${patient.patientName} not here; turn moved back ${moved}`)
            : (isRtl ? `${patient.patientName} لم يحضر، وهو آخر واحد في الدور` : `${patient.patientName} not here; already last in line`),
        )
      }
    } catch {
      toast.error(isRtl ? 'معرفناش نسجل الحضور. جرّب تاني.' : 'Could not record attendance. Please try again.')
      await refreshDayQueueRef.current?.()
    } finally {
      transitionLockRef.current = false
      setIsProcessing(false)
    }
  }

  const handleCollectRefund = async (patient: any) => {
    const amount = Number(patient.refundDueAmount || 0)
    const ok = await confirmDialog({
      title: isRtl ? 'رجّعت الفلوس للمريض؟' : 'Refunded the patient?',
      description: !canViewMoney
        ? isRtl
          ? `سجّل إنك رجّعت المبلغ المدفوع لـ ${patient.patientName}. المبلغ هيتشال من إيراد اليوم.`
          : `Record that you returned the paid amount to ${patient.patientName}. It is removed from today's revenue.`
        : isRtl
        ? `سجّل إنك رجّعت ${amount} ج.م لـ ${patient.patientName}. المبلغ هيتشال من إيراد اليوم.`
        : `Record that you returned ${amount} EGP to ${patient.patientName}. It is removed from today's revenue.`,
      confirmLabel: isRtl ? 'أيوه، رجّعتها' : 'Yes, refunded',
      tone: 'warning',
    })
    if (!ok) return
    try {
      const { queued, data } = await postManage(
        { action: 'collect_refund', appointmentId: patient.id },
        `استرداد ${patient.patientName || ''}`.trim(),
        `Refund ${patient.patientName || ''}`.trim(),
      )
      if (!queued && data?.appointment) patchLocalAppointment(patient.id, data.appointment, data.serverTime)
      toast.success(isRtl ? 'الاسترداد اتسجل' : 'Refund recorded')
    } catch {
      toast.error(isRtl ? 'معرفناش نسجل الاسترداد' : 'Could not record the refund')
    }
  }

  const handleManualWhatsApp = (patient: any) => {
    if (!patient?.phone || patient.phoneHidden) return toast.error((isRtl ? 'لا يوجد رقم هاتف للمريض' : 'This patient has no phone number'))
    const msg = formatQueueAlertWhatsAppMessage({
      clinicName: clinic?.clinicName || 'عيادتنا',
      patientName: patient.patientName,
      queueNumber: patient.queue_number,
      peopleAhead: 1
    })
    openManualWhatsAppChat({
      phone: patient.phone,
      message: msg
    })
  }

  const handleManualWhatsAppPayment = (patient: any) => {
    if (!patient?.phone || patient.phoneHidden) return toast.error((isRtl ? 'لا يوجد رقم هاتف للمريض' : 'This patient has no phone number'))
    const msg = formatPaymentConfirmationWhatsAppMessage({
      clinicName: clinic?.clinicName || 'عيادتنا',
      patientName: patient.patientName,
      amount: patient.servicePrice || 0,
      receiptNumber: patient.queue_number || patient.id.slice(-5)
    })
    openManualWhatsAppChat({
      phone: patient.phone,
      message: msg
    })
  }

  const handleExportExcel = async () => {
    if (filteredBookings.length === 0) {
      return toast.info((isRtl ? 'لا توجد حجوزات لتصديرها' : 'There are no bookings to export'))
    }
    await exportAppointmentsToExcel(filteredBookings, clinic?.clinicName || 'العيادة', undefined, { includeMoney: canViewMoney })
    toast.success((isRtl ? 'تم تصدير ملف الإكسيل بنجاح' : 'Excel file exported successfully'))
  }

  // Build ThermalReceiptData for preview and printing
  const thermalReceiptData: ThermalReceiptData | null = useMemo(() => {
    if (!selectedReceiptAppt) return null
    const origPrice = Number(selectedReceiptAppt.originalPrice || selectedReceiptAppt.servicePrice) || 0
    const netPrice = Number(selectedReceiptAppt.servicePrice) || origPrice
    const discountAmt = selectedReceiptAppt.discount?.amount || (origPrice - netPrice) || 0

    return {
      clinicName: clinic?.clinicName || 'عيادتنا',
      branchName: selectedReceiptAppt.branchName || (clinic?.branches?.find((b: any) => b.id === selectedReceiptAppt.branch_id)?.name) || 'الفرع الرئيسي',
      clinicAddress: clinic?.address || '',
      clinicPhone: clinic?.clinicPhone || clinic?.doctorPhone || '',
      logoUrl: clinic?.logoUrl || '',
      invoiceNumber: `INV-${new Date().getFullYear()}-${String(selectedReceiptAppt.queue_number || selectedReceiptAppt.id.slice(-4)).padStart(4, '0')}`,
      queueNumber: selectedReceiptAppt.queue_number,
      date: selectedReceiptAppt.date || new Date().toISOString().split('T')[0],
      time: selectedReceiptAppt.createdAt ? new Date(selectedReceiptAppt.createdAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }) : '',
      patientName: selectedReceiptAppt.patientName,
      patientPhone: selectedReceiptAppt.phone,
      serviceName: selectedReceiptAppt.serviceName || 'كشف طبي',
      originalPrice: origPrice,
      discountAmount: discountAmt,
      netPrice: netPrice,
      paymentMethod: selectedReceiptAppt.paymentMethod || 'cash',
      paymentStatus: selectedReceiptAppt.paymentStatus || 'unpaid',
      transferNumber: selectedReceiptAppt.transferNumber,
      confirmedBy: selectedReceiptAppt.paymentConfirmedBy,
      confirmedAt: selectedReceiptAppt.paymentConfirmedAt
    }
  }, [selectedReceiptAppt, clinic])

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'in_progress':
        return <Badge className="bg-primary text-primary-foreground font-bold px-3 py-1">{t('in_progress', 'بالداخل')}</Badge>
      case 'waiting':
        return <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30 font-bold px-3 py-1">{t('waiting', 'في الانتظار')}</Badge>
      case 'completed':
        return <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 font-bold px-3 py-1">{t('completed', 'تم الكشف')}</Badge>
      case 'skipped':
      case 'no_show':
        return <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30 font-bold px-3 py-1">{t('skipped', 'متخطي / لم يحضر')}</Badge>
      default:
        return <Badge variant="outline">{tDynamic(status)}</Badge>
    }
  }

  return (
    <div className="p-4 md:p-6 2xl:p-8 space-y-5 max-w-[1600px] mx-auto" dir={dir}>
      
      {/* Clinic-wide booking toggle removed: doctor manages open/closed per branch.
          Platform Owner remains responsible for subscription suspension. */}

      {/* Date Filter & Dynamic Consultation Average Duration Bar */}
      <div data-tour="home-day" className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
            <Calendar className="w-4 h-4 text-primary" />
            {t('date', 'حجوزات تاريخ')}:
          </span>
          <button
            type="button"
            onClick={() => setSelectedDashboardDate(getCairoTodayDate())}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              selectedDashboardDate === getCairoTodayDate()
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'bg-card text-foreground border border-border hover:bg-secondary'
            }`}
          >
            {t('today', 'اليوم (الحالي)')}
          </button>
          <input
            type="date"
            value={selectedDashboardDate}
            onChange={(e) => {
              if (e.target.value) setSelectedDashboardDate(e.target.value)
            }}
            className="h-8.5 px-3 text-xs font-bold font-mono rounded-xl bg-card border border-border text-foreground"
          />
          {selectedDashboardDate !== getCairoTodayDate() && (
            <span className="text-[0.6875rem] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-2 py-0.5 rounded-md">
              {t('viewing_date', 'تستعرض تاريخ')}: {selectedDashboardDate}
            </span>
          )}
        </div>

        {/* "إغلاق الحجز اليوم" + cash drawer shortcut */}
        <DayControlBar
          slug={clinic.slug}
          branchId={selectedBranchId}
          date={selectedDashboardDate}
          isRtl={isRtl}
          refreshKey={dayControlRefresh}
          showShiftButton={isFinanceEnabled && canViewMoney}
          onOpenShiftClosing={() => setIsShiftClosingOpen(true)}
        />

        {/* Dynamic Daily Booking Capacity Indicator */}
        {effectiveMaxDailyBookings > 0 && (
          <div className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl border shadow-2xs self-start md:self-auto ${
            isCapacityFull
              ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
              : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
          }`}>
            <Users className="w-4 h-4 shrink-0" />
            <div className="flex items-center gap-2">
              <span className="text-[0.6875rem] font-bold">{isRtl ? 'الحجوزات اليوم:' : 'Today\'s bookings:'}</span>
              <span className="text-xs font-black font-mono px-2 py-0.5 rounded-md bg-white/70 dark:bg-black/40 border border-current/20">
                {activeBookingsCount} / {effectiveMaxDailyBookings}
              </span>
              <span className={`text-[0.625rem] font-black px-2 py-0.5 rounded-md ${
                isCapacityFull ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white'
              }`}>
                {isRtl ? 'الحالة:' : 'Status:'} {isCapacityFull ? (isRtl ? 'مكتمل' : 'Full') : (isRtl ? 'متاح' : 'Available')}
              </span>
            </div>
          </div>
        )}

        {/* Dynamic Average Consultation Duration Banner */}
        <div className="flex items-center gap-2.5 px-3.5 py-1.5 bg-card border border-border rounded-xl shadow-2xs self-start md:self-auto">
          <Clock className="w-4 h-4 text-primary shrink-0" />
          <div className="text-start">
            <div className="flex items-center gap-1.5">
              <span className="text-[0.6875rem] font-bold text-muted-foreground">{t('average_exam_time', 'متوسط وقت الكشف التقديري')}:</span>
              <span className="text-xs font-black text-primary font-mono bg-primary/10 px-2 py-0.5 rounded-md border border-primary/20">
                ~ {dynamicAverageVisitTime} {t('min', 'دقيقة')}
              </span>
            </div>
            <p className="text-[0.59375rem] text-muted-foreground font-medium">
              {t('avg_calculated_desc', 'محسوب تلقائياً وتراكمياً من الكشوفات المكتملة')}
            </p>
          </div>
        </div>
      </div>

      {queueLoadError && (
        <div role="alert" className="flex items-start gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <span>{queueLoadError}</span>
        </div>
      )}

      {/* TOP STATS CARDS */}
      <div data-tour="home-stats" className={`motion-stagger grid grid-cols-2 ${isFinanceEnabled ? 'xl:grid-cols-4' : 'xl:grid-cols-3'} gap-3 sm:gap-4`}>
        {[
          {
            key: 'bookings',
            dot: 'bg-primary',
            label: t('today_bookings', 'إجمالي الحجوزات'),
            value: bookings.length,
            valueClass: 'text-foreground',
            sub: isRtl
              ? `${kpiExtras.online} أونلاين • ${kpiExtras.inClinic} من العيادة`
              : `${kpiExtras.online} online • ${kpiExtras.inClinic} walk-in`,
            chip: effectiveMaxDailyBookings > 0 ? `${activeBookingsCount}/${effectiveMaxDailyBookings}` : null,
            chipClass: isCapacityFull ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400' : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
          },
          {
            key: 'waiting',
            dot: 'bg-amber-500',
            label: t('waiting_patients', 'في الانتظار'),
            value: waitingPatients.length,
            valueClass: 'text-amber-500',
            sub: waitingPatients.length > 0
              ? (isRtl ? `أطول انتظار ${kpiExtras.longestWait} دقيقة` : `Longest wait ${kpiExtras.longestWait} min`)
              : (isRtl ? 'مفيش حد مستني' : 'Nobody waiting'),
            chip: kpiExtras.priority > 0 ? (isRtl ? `${kpiExtras.priority} عاجل` : `${kpiExtras.priority} priority`) : null,
            chipClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
          },
          {
            key: 'completed',
            dot: 'bg-emerald-500',
            label: t('completed_patients', 'تم الكشف'),
            value: completedPatients.length,
            valueClass: 'text-emerald-600 dark:text-emerald-400',
            sub: isRtl ? `متوسط الكشف ${dynamicAverageVisitTime} د` : `Avg. visit ${dynamicAverageVisitTime} min`,
            progress: bookings.length ? completedPatients.length / bookings.length : 0,
          },
          ...(isFinanceEnabled && canViewMoney ? [{
            key: 'revenue',
            dot: 'bg-foreground',
            label: t('total_revenue', 'إجمالي الإيرادات'),
            value: totalRevenue,
            unit: t('currency_egp', 'ج.م'),
            valueClass: 'text-foreground',
            sub: kpiExtras.unpaid > 0
              ? (isRtl ? `${kpiExtras.unpaid.toLocaleString('en-US')} ج.م مستني تحصيل` : `${kpiExtras.unpaid.toLocaleString('en-US')} EGP awaiting payment`)
              : (isRtl ? 'كله متحصّل' : 'All collected'),
          }] : []),
        ].map((card: any) => (
          <div key={card.key} className="motion-lift rounded-3xl border border-border/70 bg-card p-4 shadow-sm sm:p-5">
            <div className="flex items-center gap-2">
              <span className={`h-2 w-2 rounded-full ${card.dot}`} />
              <p className="text-xs font-bold text-muted-foreground sm:text-sm">{card.label}</p>
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className={`text-3xl font-black tracking-tight tabular-nums sm:text-[2.6rem] sm:leading-none ${card.valueClass}`}><AnimatedNumber value={Number(card.value) || 0} /></span>
              {card.unit && <span className="text-sm font-bold text-muted-foreground">{card.unit}</span>}
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <p className="truncate text-[0.6875rem] font-semibold text-muted-foreground sm:text-xs">{card.sub}</p>
              {card.chip && (
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[0.625rem] font-black sm:text-[0.6875rem] ${card.chipClass}`}>{card.chip}</span>
              )}
            </div>
            {typeof card.progress === 'number' && (
              <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-secondary">
                <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-700" style={{ width: `${Math.round(card.progress * 100)}%` }} />
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Doctor asked "did this patient pay?" */}
      <PaymentCheckRequests
        slug={clinic.slug}
        requests={paymentCheckRequests}
        cashOnly={!isClinicFeatureEnabled(clinic, 'onlinePayment')}
        isRtl={isRtl}
        currencyLabel={t('egp', 'ج.م')}
        onPatched={(id, patch, serverTime) => patchLocalAppointment(id, patch, serverTime || new Date().toISOString())}
      />

      {/* LIVE PANEL + QUEUE TABLE */}
      <div data-tour="home-live" className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[360px_minmax(0,1fr)] 2xl:grid-cols-[400px_minmax(0,1fr)]">
        <div className="xl:sticky xl:top-20">
          <ReceptionLivePanel
            currentPatient={currentPatient}
            upcoming={waitingPatients.slice(0, 3)}
            isProcessing={isProcessing}
            isRtl={isRtl}
            averageMinutes={dynamicAverageVisitTime}
            showWhatsApp={Boolean(showManualQueueWhatsApp)}
            rxEnabled={isPrescriptionsEnabled}
            slug={clinic.slug}
            tDynamic={tDynamic}
            onStart={handleStartExam}
            onComplete={(p) => handleCompleteExam(p.id, p.patientName)}
            onRecall={handleRecallPatient}
            onSkip={handleSkipPatient}
            onWhatsApp={handleManualWhatsApp}
          />
        </div>

      {/* =========================================================================
          3. BOTTOM DATA TABLE: Full Width Glass Container with Pill Filter Tabs
         ========================================================================= */}
      <div className="motion-enter min-w-0 overflow-visible rounded-[28px] border border-border/70 bg-card shadow-sm">
        
        {/* Table Top Header Strip with Search & Pill Tabs */}
        <div data-tour="home-queue-tools" className="flex flex-col items-stretch justify-between gap-3 rounded-t-[28px] border-b border-border/70 p-4 2xl:flex-row 2xl:items-center">
          
          {/* Search Box on start */}
          <div className="relative w-full lg:w-72">
            <Search className={`w-4 h-4 absolute ${isRtl ? 'right-3' : 'left-3'} top-1/2 -translate-y-1/2 text-muted-foreground`} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('search_in_queue', 'بحث برقم الدور، الاسم أو الهاتف...')}
              className={`w-full h-10 ${isRtl ? 'pr-9 pl-3' : 'pl-9 pr-3'} rounded-2xl bg-background/80 border border-border/80 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all`}
            />
          </div>

          {/* Pill-shaped Filter Tabs in middle */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar p-1 rounded-2xl bg-background/60 border border-border/60">
            {[
              { id: 'all', label: t('all_cases', 'جميع الحالات'), count: bookings.length },
              { id: 'waiting', label: t('waiting_tab', 'في الانتظار'), count: waitingPatients.length },
              { id: 'completed', label: t('completed_tab', 'تم الكشف'), count: completedPatients.length },
              { id: 'skipped', label: t('skipped_tab', 'متخطي / لم يحضر'), count: skippedPatients.length },
              { id: 'cancelled', label: t('cancelled_tab', 'ملغي'), count: bookings.filter((b: any) => b.status === 'cancelled').length },
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusTabFilter(tab.id as any)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer whitespace-nowrap ${
                  statusTabFilter === tab.id
                    ? 'bg-[#0B1E45] text-white shadow-sm dark:bg-white dark:text-[#0B1E45]'
                    : 'text-muted-foreground hover:text-foreground hover:bg-secondary/60'
                }`}
              >
                <span>{tab.label}</span>
                <span className={`text-[0.625rem] px-1.5 py-0.2 rounded-full font-mono ${
                  statusTabFilter === tab.id ? 'bg-white/20 text-current' : 'bg-secondary text-muted-foreground'
                }`}>
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          {/* Toolbar on end: Service Filter + Excel Export */}
          <div className="flex items-center gap-2 self-end lg:self-auto flex-wrap">
            <ActionMenu
              label={isRtl ? 'أدوات الاستقبال' : 'Reception tools'}
              triggerLabel={isRtl ? 'أدوات' : 'Tools'}
              items={[
                { key: 'walkin', label: isRtl ? 'حجز جديد' : 'New booking', icon: <UserPlus />, tone: 'primary', onSelect: () => window.dispatchEvent(new CustomEvent('yalla:open-staff-booking')) },
                { key: 'shift', label: isRtl ? 'تقفيل الخزينة والوردية' : 'Close cash & shift', icon: <DollarSign />, tone: 'warning', hidden: !isFinanceEnabled || !canViewMoney, onSelect: () => setIsShiftClosingOpen(true) },
                isTvEnabled
                  ? { key: 'tv', label: isRtl ? 'شاشة الانتظار (TV)' : 'Waiting room TV', icon: <Tv />, href: `/clinic/${clinic.slug}/tv`, target: '_blank' }
                  : { key: 'tv', label: isRtl ? 'شاشة الانتظار (مش مفعلة)' : 'Waiting room TV (not enabled)', icon: <Tv />, onSelect: () => toast.info((isRtl ? 'خدمة شاشة التلفزيون غير مفعلة في باقة العيادة الحالية أو مغلقة من قبل الإدارة.' : 'The TV screen is not included in the clinic\'s current plan or has been disabled by the administrator.')) },
              ]}
            />
            <Button
              size="sm"
              variant="outline"
              onClick={handleExportExcel}
              className="h-10 px-3 text-xs font-bold border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 rounded-2xl flex items-center gap-1.5"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>{t('export_excel', 'تصدير Excel')}</span>
            </Button>

            <div className="relative">
              <select
                value={serviceFilter}
                onChange={(e) => setServiceFilter(e.target.value)}
                className={`h-10 ${isRtl ? 'pr-8 pl-3' : 'pl-8 pr-3'} rounded-2xl bg-background/80 border border-border/80 text-xs font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary cursor-pointer appearance-none`}
              >
                <option value="ALL">{t('all_services', 'كل الخدمات')}</option>
                {clinic?.services?.map((s: any) => (
                  <option key={s.id} value={s.id}>{tDynamic(s.name)}</option>
                ))}
                {!clinic?.services?.length && (
                  <>
                    <option value="كشف عادي">{t('regular_exam', 'كشف عادي')}</option>
                    <option value="استشارة">{t('consultation', 'استشارة')}</option>
                    <option value="كشف مستعجل">{t('urgent_exam', 'كشف مستعجل')}</option>
                  </>
                )}
              </select>
              <Filter className={`w-3.5 h-3.5 absolute ${isRtl ? 'right-2.5' : 'left-2.5'} top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none`} />
            </div>
          </div>

        </div>

        {/* Patients List Table */}
        <div className="p-0">
              {isLoading ? (
                <div className="py-16 text-center text-muted-foreground">
                  <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
                  {t('loading', 'جاري التحميل...')}
                </div>
              ) : filteredBookings.length === 0 ? (
                <div className="py-20 px-4 text-center space-y-4">
                  <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-primary/15 to-primary/5 border border-primary/25 text-primary flex items-center justify-center mx-auto shadow-md shadow-primary/10">
                    <Calendar className="w-9 h-9 text-primary" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="font-black text-lg text-foreground tracking-tight">{t('no_bookings_today', 'لا توجد حجوزات مسجلة اليوم')}</h4>
                    <p className="text-xs text-muted-foreground max-w-md mx-auto leading-relaxed">
                      {t('no_bookings_desc', 'يمكن للمرضى حجز المواعيد عبر رابط العيادة المباشر، أو يمكنك إضافة موعد يدوي.')}
                    </p>
                  </div>
                  <Link href={`/clinic/${clinic.slug}`} target="_blank">
                    <Button className="yalla-gradient-btn text-white h-10 px-6 font-black text-xs rounded-xl shadow-md cursor-pointer active:scale-95 transition-all mt-2">
                      <ExternalLink className={`w-3.5 h-3.5 ${isRtl ? 'ml-1.5' : 'mr-1.5'}`} />
                      {t('open_booking_page', 'فتح صفحة الحجز')}
                    </Button>
                  </Link>
                </div>
              ) : (
                <div className="divide-y divide-border/70">
                  <div className="hidden sm:grid grid-cols-[72px_minmax(0,1.6fr)_minmax(0,0.9fr)_72px_minmax(0,0.9fr)_auto] gap-3 bg-secondary/30 px-4 py-2.5 text-[0.6875rem] font-black text-muted-foreground">
                    <span>{isRtl ? 'الدور' : 'No.'}</span>
                    <span>{isRtl ? 'المريض' : 'Patient'}</span>
                    <span>{isRtl ? 'الخدمة' : 'Service'}</span>
                    <span>{isRtl ? 'الوقت' : 'Time'}</span>
                    <span>{isRtl ? 'الدفع' : 'Payment'}</span>
                    <span className="sr-only">{isRtl ? 'إجراءات' : 'Actions'}</span>
                  </div>
                  {filteredBookings.map((b) => {
                    const isCurrent = b.status === 'in_progress'
                    const isExpanded = expandedCardId === b.id
                    const isDraggable = canReorderQueue && !isReordering && b.status === 'waiting' && !b.priorityNext
                    const waitIndex = isDraggable ? reorderableWaiting.findIndex((p: any) => p.id === b.id) : -1

                    return (
                      <div
                        key={b.id}
                        className={`transition-colors duration-150 ${
                          isCurrent
                            ? 'bg-primary/[0.06] dark:bg-primary/10'
                            : b.status === 'waiting' && b.priorityNext
                            ? 'bg-amber-500/[0.06]'
                            : b.status === 'completed' || b.status === 'cancelled'
                            ? 'bg-card opacity-60'
                            : 'bg-card hover:bg-secondary/40'
                        }`}
                      >
                        {/* ================= MOBILE PATIENT CARD (Screen < 640px) ================= */}
                        <div className="block sm:hidden p-4 space-y-3">
                          {/* Card Top: Queue # + Name + Status */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div
                                className={`w-10 h-10 rounded-xl flex flex-col items-center justify-center shrink-0 font-black shadow-xs ${
                                  isCurrent
                                    ? 'bg-primary text-white ring-2 ring-primary/20'
                                    : b.status === 'completed'
                                    ? 'bg-muted text-muted-foreground'
                                    : 'bg-secondary text-foreground border border-border'
                                }`}
                              >
                                <span className="text-[0.5625rem] font-bold opacity-80 leading-none">#</span>
                                <span className="text-sm leading-tight font-black">{b.queue_number || '--'}</span>
                              </div>
                              <div className="min-w-0">
                                <Link
                                  href={`/clinic/${clinic.slug}/admin/patients/${encodeURIComponent(b.patientId || b.phone || b.id)}`}
                                  className="font-bold text-sm text-foreground hover:text-primary hover:underline transition-colors block truncate"
                                  title={(isRtl ? 'فتح ملف المريض المتكامل' : 'Open the patient\'s full record')}
                                >
                                  {b.patientName}
                                </Link>
                                <div className="flex items-center gap-1.5 mt-0.5">
                                  <span className="text-[0.625rem] font-semibold px-2 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/20">
                                    {tDynamic(b.serviceName) || t('consultation', 'كشف')}
                                  </span>
                                  {canViewMoney && b.servicePrice !== undefined && (
                                    <span className="text-[0.625rem] font-bold text-muted-foreground">
                                      {b.servicePrice} {t('egp', 'ج.م')}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                            <div className="shrink-0">{getStatusBadge(b.status)}</div>
                          </div>

                          {b.chiefComplaint && (
                            <button
                              type="button"
                              onClick={() => handleOpenComplaintModal(b)}
                              className="flex w-full items-start gap-1.5 rounded-lg bg-primary/5 px-2.5 py-1.5 text-start text-[0.6875rem] font-bold text-foreground/80"
                            >
                              <ClipboardList className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                              <span className="line-clamp-2">{b.chiefComplaint}</span>
                            </button>
                          )}

                          {/* Card Info Row: Phone + Time + Payment Badge */}
                          <div className="flex items-center justify-between text-xs text-muted-foreground pt-1 border-t border-border flex-wrap gap-1">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-foreground/80" dir="ltr">{formatPhoneForDisplay(b.phone)}</span>
                              {b.createdAt && (
                                <span className="text-[0.625rem] text-muted-foreground">
                                  {new Date(b.createdAt).toLocaleTimeString(language === 'ar' ? 'ar-EG' : 'en-US', { hour: '2-digit', minute: '2-digit' })}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5">
                              {b.paymentStatus === 'paid' ? (
                                <span className="text-[0.625rem] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                                  {t('paid', 'مدفوع ✓')}
                                </span>
                              ) : (
                                <span className="text-[0.625rem] font-bold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                                  {t('unpaid', 'غير مدفوع')}
                                </span>
                              )}
                              {canViewMoney && b.discount && (
                                <span className="text-[0.625rem] font-bold px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                                  {t('discount_label', 'خصم')} {b.discount.amount || b.discount.value} {b.discount.type === 'percentage' ? '%' : t('egp', 'ج.م')}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Card Primary Actions Bar */}
                          <div className="flex items-center gap-2 pt-1">
                            {/* Requeue Skipped Patient Button */}
                            {(b.status === 'skipped' || b.status === 'no_show') && (
                              <Button
                                size="sm"
                                className="flex-1 h-9 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white rounded-xl shadow-xs flex items-center justify-center gap-1.5"
                                onClick={() => handleRequeueSkippedPatient(b)}
                                disabled={isProcessing}
                                title={(isRtl ? 'عند حضور المريض، اضغط هنا ليكون دوره هو القادم مباشرة بعد المريض الحالي' : 'When the patient arrives, click here to make them next after the current patient')}
                              >
                                <RotateCcw className={`w-3.5 h-3.5 ${isRtl ? 'ml-1' : 'mr-1'}`} />
                                <span>{t('requeue_next', 'إرجاع للدور القادم')}</span>
                              </Button>
                            )}

                            {/* Primary Button */}
                            {b.status === 'waiting' && (
                              <div className="flex items-center gap-1.5 flex-1">
                                <Button
                                  size="sm"
                                  className="flex-1 h-9 text-xs font-bold bg-primary hover:bg-primary-hover text-white rounded-xl shadow-xs"
                                  onClick={() => handleStartExam(b)}
                                  disabled={isProcessing}
                                >
                                  <Play className={`w-3.5 h-3.5 ${isRtl ? 'ml-1.5' : 'mr-1.5'}`} />
                                  {t('patient_entry', 'دخول المريض')}
                                </Button>
                                {b.attendance !== 'present' && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-9 px-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10 rounded-xl"
                                    onClick={() => handleAttendance(b, 'present')}
                                    disabled={isProcessing}
                                    title={isRtl ? 'المريض وصل العيادة' : 'Patient has arrived'}
                                  >
                                    <UserCheck className="w-3.5 h-3.5" />
                                    <span className="ms-1">{isRtl ? 'حضر' : 'Here'}</span>
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-9 px-2.5 text-xs font-bold text-rose-600 dark:text-rose-400 border-rose-500/30 hover:bg-rose-500/10 rounded-xl"
                                  onClick={() => handleAttendance(b, 'absent')}
                                  disabled={isProcessing}
                                  title={isRtl ? 'لم يحضر: دوره يتأجل 3 أدوار' : 'Not here: move the turn back 3 places'}
                                >
                                  <UserX className="w-3.5 h-3.5" />
                                  <span className="ms-1">{isRtl ? 'لم يحضر' : 'Absent'}</span>
                                </Button>
                              </div>
                            )}

                            {isCurrent && (
                              <div className="flex items-center gap-1.5 flex-1">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-9 px-2.5 text-xs font-bold text-sky-600 dark:text-sky-400 border-sky-500/30 hover:bg-sky-500/10 rounded-xl"
                                  onClick={() => handleRecallPatient(b)}
                                  disabled={isProcessing}
                                  title={(isRtl ? 'إعادة نداء المريض' : 'Recall patient')}
                                >
                                  <RotateCcw className={`w-3.5 h-3.5 ${isRtl ? 'ml-1' : 'mr-1'}`} />
                                  <span>{t('recall', 'إعادة النداء')}</span>
                                </Button>
                                <Button
                                  size="sm"
                                  className="flex-1 h-9 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-xs"
                                  onClick={() => handleCompleteExam(b.id, b.patientName)}
                                  disabled={isProcessing}
                                >
                                  <CheckCircle2 className={`w-3.5 h-3.5 ${isRtl ? 'ml-1.5' : 'mr-1.5'}`} />
                                  {t('end_exam', 'إنهاء الكشف')}
                                </Button>
                              </div>
                            )}

                            {/* Quick Confirm Payment */}
                            {b.paymentStatus !== 'paid' && b.status !== 'completed' && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleConfirmPayment(b)}
                                className="h-9 px-3 text-xs font-bold text-amber-600 dark:text-amber-400 border-amber-500/30 hover:bg-amber-500/10 rounded-xl"
                                disabled={isProcessing}
                              >
                                <DollarSign className={`w-3.5 h-3.5 ${isRtl ? 'ml-1' : 'mr-1'}`} />
                                {t('confirm_payment', 'تأكيد الدفع')}
                              </Button>
                            )}

                            {/* Expand / Collapse Secondary Details */}
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setExpandedCardId(isExpanded ? null : b.id)}
                              className={`h-9 px-2.5 rounded-xl border-border text-foreground transition-colors ${
                                isExpanded ? 'bg-secondary text-primary' : 'hover:bg-secondary'
                              }`}
                              title={t('more_options', 'المزيد من الخيارات')}
                            >
                              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            </Button>
                          </div>

                          {/* Expandable Section for Secondary Actions */}
                          {isExpanded && (
                            <div className="p-3 bg-secondary/60 rounded-xl border border-border space-y-2 animate-in fade-in slide-in-from-top-1 duration-150">
                              <p className="text-[0.625rem] font-bold text-muted-foreground">{t('additional_actions', 'إجراءات إضافية:')}</p>
                              <div className="grid grid-cols-2 gap-2">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="col-span-2 h-8 text-xs font-bold text-foreground border-border hover:bg-card rounded-lg justify-start"
                                  onClick={() => handleOpenComplaintModal(b)}
                                >
                                  <ClipboardList className={`w-3.5 h-3.5 ${isRtl ? 'ml-1.5' : 'mr-1.5'} text-primary`} />
                                  {b.chiefComplaint ? (isRtl ? 'تعديل الشكوى المرضية' : 'Edit complaint') : (isRtl ? 'إضافة شكوى مرضية' : 'Add complaint')}
                                </Button>
                                {canViewMoney && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-8 text-xs font-bold text-foreground border-border hover:bg-card rounded-lg justify-start"
                                  onClick={() => handleOpenDiscountModal(b)}
                                >
                                  <Percent className={`w-3.5 h-3.5 ${isRtl ? 'ml-1.5' : 'mr-1.5'} text-primary`} />
                                  {t('apply_discount', 'تطبيق خصم')}
                                </Button>
                                )}

                                {canViewMoney && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-8 text-xs font-bold text-foreground border-border hover:bg-card rounded-lg justify-start"
                                  onClick={() => setSelectedReceiptAppt(b)}
                                >
                                  <Printer className={`w-3.5 h-3.5 ${isRtl ? 'ml-1.5' : 'mr-1.5'} text-primary`} />
                                  {t('thermal_receipt', 'إيصال حراري')}
                                </Button>
                                )}

                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-8 text-xs font-bold text-foreground border-border hover:bg-card rounded-lg justify-start"
                                  onClick={() => setSelectedTicketAppt(b)}
                                >
                                  <Ticket className={`w-3.5 h-3.5 ${isRtl ? 'ml-1.5' : 'mr-1.5'} text-blue-500`} />
                                  <span>{isRtl ? 'تيكت الدور 🎫' : 'Queue Ticket 🎫'}</span>
                                </Button>

                                {showManualQueueWhatsApp && b.phone && !b.phoneHidden && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-8 text-xs font-bold text-emerald-600 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10 rounded-lg justify-start"
                                    onClick={() => handleManualWhatsApp(b)}
                                  >
                                    <MessageCircle className={`w-3.5 h-3.5 ${isRtl ? 'ml-1.5' : 'mr-1.5'} text-emerald-500`} />
                                    {t('whatsapp_alert', 'تنبيه واتساب')}
                                  </Button>
                                )}

                                {b.status === 'waiting' && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-8 text-xs font-bold text-primary border-primary/30 hover:bg-primary/10 rounded-lg justify-start"
                                    onClick={() => handleOpenEditTurn(b)}
                                  >
                                    <ArrowUpDown className={`w-3.5 h-3.5 ${isRtl ? 'ml-1.5' : 'mr-1.5'} text-primary`} />
                                    {t('edit_turn_action', 'تعديل الدور')}
                                  </Button>
                                )}

                                {isPrescriptionsEnabled && (
                                  <Link
                                    href={`/clinic/${clinic.slug}/admin/prescriptions?appointmentId=${b.id}&patientName=${encodeURIComponent(b.patientName)}&patientPhone=${encodeURIComponent(b.phone)}&age=${encodeURIComponent(b.age || b.dob || '')}`}
                                    className="col-span-2"
                                  >
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="w-full h-8 text-xs font-bold text-primary border-primary/30 hover:bg-primary/10 rounded-lg justify-center"
                                    >
                                      <FileSignature className={`w-3.5 h-3.5 ${isRtl ? 'ml-1.5' : 'mr-1.5'}`} />
                                      {t('write_rx', 'كتابة روشتة طبية')}
                                    </Button>
                                  </Link>
                                )}
                              </div>
                            </div>
                          )}
                        </div>

                        {/* ================= DESKTOP PATIENT ROW (Screen >= 640px) ================= */}
                        <div
                          draggable={isDraggable}
                          onDragStart={(e) => {
                            if (!isDraggable) return
                            setDragId(b.id)
                            e.dataTransfer.effectAllowed = 'move'
                            e.dataTransfer.setData('text/plain', b.id)
                          }}
                          onDragOver={(e) => {
                            if (!dragId || !isDraggable || dragId === b.id) return
                            e.preventDefault()
                            if (dragOverId !== b.id) setDragOverId(b.id)
                          }}
                          onDragLeave={() => { if (dragOverId === b.id) setDragOverId(null) }}
                          onDrop={(e) => {
                            e.preventDefault()
                            const source = dragId
                            setDragId(null)
                            setDragOverId(null)
                            if (source && source !== b.id && isDraggable) moveWaitingPatient(source, b.id)
                          }}
                          onDragEnd={() => { setDragId(null); setDragOverId(null) }}
                          className={`hidden sm:grid grid-cols-[72px_minmax(0,1.6fr)_minmax(0,0.9fr)_72px_minmax(0,0.9fr)_auto] items-center gap-3 px-4 py-3 transition-[box-shadow,opacity] ${
                            dragId === b.id ? 'opacity-40' : ''
                          } ${dragOverId === b.id ? 'shadow-[inset_0_3px_0_0_#087CF4]' : ''}`}
                        >
                          {/* Queue number (+ drag handle) */}
                          <div className="flex items-center gap-1">
                          <span
                            aria-hidden="true"
                            title={isDraggable ? (isRtl ? 'اسحب لتغيير الترتيب' : 'Drag to reorder') : undefined}
                            className={`flex h-8 w-4 items-center justify-center ${isDraggable ? 'cursor-grab text-muted-foreground/60 hover:text-foreground active:cursor-grabbing' : 'invisible'}`}
                          >
                            <GripVertical className="h-4 w-4" />
                          </span>
                          <div
                            className={`flex h-11 w-11 items-center justify-center rounded-xl font-mono text-lg font-black ${
                              isCurrent
                                ? 'bg-primary text-white shadow-md shadow-primary/30'
                                : b.priorityNext && b.status === 'waiting'
                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                : b.status === 'completed'
                                ? 'bg-muted text-muted-foreground'
                                : 'bg-primary/10 text-primary'
                            }`}
                          >
                            {b.queue_number || '--'}
                          </div>
                          </div>

                          {/* Patient */}
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-black text-primary">
                              {String(b.patientName || '?').trim().charAt(0)}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <Link
                                  href={patientRecordHref(clinic.slug, b)}
                                  className="truncate text-sm font-black text-foreground hover:text-primary hover:underline"
                                  title={(isRtl ? 'فتح ملف المريض المتكامل' : 'Open the patient\'s full record')}
                                >
                                  {b.patientName}
                                </Link>
                                {b.status === 'waiting' && b.priorityNext && (
                                  <span className="shrink-0 rounded-full bg-rose-500/10 px-2 py-0.5 text-[0.625rem] font-black text-rose-600 dark:text-rose-400">
                                    {isRtl ? 'عاجل' : 'Priority'}
                                  </span>
                                )}
                                {b.status === 'waiting' && b.attendance === 'present' && (
                                  <span className="motion-pop shrink-0 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[0.625rem] font-black text-emerald-600 dark:text-emerald-400">
                                    {isRtl ? 'حاضر' : 'Here'}
                                  </span>
                                )}
                                {b.status === 'waiting' && b.attendance === 'absent' && (
                                  <span className="shrink-0 rounded-full bg-amber-500/10 px-2 py-0.5 text-[0.625rem] font-black text-amber-700 dark:text-amber-400" title={isRtl ? 'لم يحضر ودوره اتأجل' : 'Was not here; turn postponed'}>
                                    {isRtl ? `اتأجل${Number(b.postponedCount) > 1 ? ` ×${b.postponedCount}` : ''}` : `Postponed${Number(b.postponedCount) > 1 ? ` ×${b.postponedCount}` : ''}`}
                                  </span>
                                )}
                                {canViewMoney && b.discount && (
                                  <span className="shrink-0 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[0.625rem] font-black text-emerald-600 dark:text-emerald-400">
                                    {t('discount_label', 'خصم:')} {b.discount.amount || b.discount.value}{b.discount.type === 'percentage' ? '%' : ''}
                                  </span>
                                )}
                              </div>
                              <p className="truncate font-mono text-xs text-muted-foreground" dir="ltr">{formatPhoneForDisplay(b.phone)}</p>
                              {b.chiefComplaint && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenComplaintModal(b)}
                                  className="mt-0.5 flex max-w-full items-center gap-1 truncate text-start text-[0.6875rem] font-bold text-primary/90 hover:underline"
                                  title={b.chiefComplaint}
                                >
                                  <ClipboardList className="h-3 w-3 shrink-0" />
                                  <span className="truncate">{b.chiefComplaint}</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Service */}
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-foreground">{tDynamic(b.serviceName) || t('consultation', 'كشف')}</p>
                            {canViewMoney && b.servicePrice !== undefined && (
                              <p className="text-[0.6875rem] font-semibold text-muted-foreground">
                                {hasExtendedBill(b) ? resolveAppointmentFinancials(b).netPrice : b.servicePrice} {t('egp', 'ج.م')}
                                {Array.isArray(b.extraServices) && b.extraServices.length > 0 && (
                                  <span className="ms-1 text-primary">+{b.extraServices.length} {isRtl ? 'خدمة' : 'svc'}</span>
                                )}
                              </p>
                            )}
                          </div>

                          {/* Time */}
                          <div className="font-mono text-sm font-bold text-foreground/80 tabular-nums">
                            {b.createdAt ? new Date(b.createdAt).toLocaleTimeString(language === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', { hour: '2-digit', minute: '2-digit' }) : '--'}
                          </div>

                          {/* Payment / status */}
                          <div className="flex min-w-0 flex-col items-start gap-1">
                            {b.paymentStatus === 'partial' && b.status !== 'cancelled' ? (
                              <span className="rounded-full bg-amber-500/10 px-3 py-1 text-[0.6875rem] font-black text-amber-700 dark:text-amber-400">
                                {canViewMoney
                                  ? (isRtl ? `باقي ${resolveAppointmentFinancials(b).dueAmt} ج.م وهو خارج` : `${resolveAppointmentFinancials(b).dueAmt} EGP due on exit`)
                                  : (isRtl ? 'عليه باقي وهو خارج' : 'Balance due on exit')}
                              </span>
                            ) : b.status === 'cancelled' && b.refundStatus === 'pending' ? (
                              <span className="rounded-full bg-rose-500/10 px-3 py-1 text-[0.6875rem] font-black text-rose-600 dark:text-rose-400">
                                {canViewMoney
                                  ? (isRtl ? `ملغي • يسترد ${Number(b.refundDueAmount || 0)} ج.م` : `Cancelled • refund ${Number(b.refundDueAmount || 0)} EGP`)
                                  : (isRtl ? 'ملغي • له استرداد' : 'Cancelled • refund due')}
                              </span>
                            ) : b.status === 'waiting' || b.status === 'in_progress' ? (
                              <span className={`rounded-full px-3 py-1 text-[0.6875rem] font-black ${
                                b.paymentStatus === 'paid'
                                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                  : Number(b.servicePrice) === 0
                                  ? 'bg-secondary text-muted-foreground'
                                  : 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                              }`}>
                                {b.paymentStatus === 'paid'
                                  ? (isRtl ? 'مدفوع' : 'Paid')
                                  : Number(b.servicePrice) === 0
                                  ? (isRtl ? 'مجاني' : 'Free')
                                  : (isRtl ? 'لم يُدفع' : 'Unpaid')}
                              </span>
                            ) : (
                              getStatusBadge(b.status)
                            )}
                            {b.paymentMethod && b.paymentMethod !== 'cash' && b.paymentStatus !== 'paid' && (
                              <span className="max-w-full truncate rounded-md bg-sky-500/10 px-2 py-0.5 font-mono text-[0.625rem] font-bold text-sky-700 dark:text-sky-300">
                                {b.paymentMethod === 'instapay' ? 'InstaPay' : tDynamic('محفظة')}: {b.transferNumber || t('waiting_confirmation', 'بانتظار التأكيد')}
                              </span>
                            )}
                          </div>

                          {/* Actions */}
                          <div className="flex items-center justify-end gap-1.5">
                            {isCurrent && (
                              <span className="inline-flex h-9 items-center rounded-xl bg-primary px-3.5 text-xs font-black text-white shadow-sm shadow-primary/30">
                                {isRtl ? 'جوه الكشف' : 'In the room'}
                              </span>
                            )}
                            {b.status === 'cancelled' && b.refundStatus === 'pending' && (
                              <button
                                type="button"
                                onClick={() => handleCollectRefund(b)}
                                className="motion-press inline-flex h-9 items-center gap-1 rounded-xl bg-rose-600 px-3 text-xs font-black text-white hover:bg-rose-700"
                              >
                                <Undo2 className="h-3.5 w-3.5" /> {isRtl ? 'رجّع الفلوس' : 'Refund'}
                              </button>
                            )}
                            {b.status === 'waiting' && b.attendance !== 'present' && (
                              <div className="inline-flex h-9 overflow-hidden rounded-xl border border-border bg-card" role="group" aria-label={isRtl ? 'الحضور' : 'Attendance'}>
                                <button
                                  type="button"
                                  onClick={() => handleAttendance(b, 'present')}
                                  disabled={isProcessing}
                                  className="motion-press inline-flex items-center gap-1 px-2.5 text-xs font-black text-emerald-700 hover:bg-emerald-500/10 disabled:opacity-40 dark:text-emerald-400"
                                  title={isRtl ? 'المريض وصل العيادة' : 'Patient has arrived'}
                                >
                                  <UserCheck className="h-3.5 w-3.5" /> {isRtl ? 'حضر' : 'Here'}
                                </button>
                                <span className="w-px bg-border" />
                                <button
                                  type="button"
                                  onClick={() => handleAttendance(b, 'absent')}
                                  disabled={isProcessing}
                                  className="motion-press inline-flex items-center gap-1 px-2.5 text-xs font-black text-rose-600 hover:bg-rose-500/10 disabled:opacity-40 dark:text-rose-400"
                                  title={isRtl ? 'لم يحضر: دوره يتأجل 3 أدوار' : 'Not here: move the turn back 3 places'}
                                >
                                  <UserX className="h-3.5 w-3.5" /> {isRtl ? 'لم يحضر' : 'Absent'}
                                </button>
                              </div>
                            )}
                            {((b.paymentStatus !== 'paid' && b.status !== 'completed' && b.status !== 'cancelled' && Number(b.servicePrice) !== 0) ||
                              (b.paymentStatus === 'partial' && b.status === 'completed')) && (
                              <button
                                type="button"
                                onClick={() => handleConfirmPayment(b)}
                                disabled={isProcessing}
                                className="motion-press h-9 rounded-xl border border-border bg-card px-3 text-xs font-black text-foreground hover:bg-secondary disabled:opacity-40"
                                title={t('confirm_payment', 'تأكيد الدفع')}
                              >
                                {isRtl ? 'تحصيل' : 'Collect'}
                              </button>
                            )}
                            {b.status === 'waiting' && (
                              <button
                                type="button"
                                onClick={() => handleStartExam(b)}
                                disabled={isProcessing}
                                className="motion-press h-9 rounded-xl border border-primary/30 bg-primary/5 px-3.5 text-xs font-black text-primary hover:bg-primary hover:text-white disabled:opacity-40"
                              >
                                {isRtl ? 'دخّل' : 'Call in'}
                              </button>
                            )}
                            {(b.status === 'skipped' || b.status === 'no_show') && (
                              <button
                                type="button"
                                onClick={() => handleRequeueSkippedPatient(b)}
                                disabled={isProcessing}
                                className="motion-press h-9 rounded-xl bg-amber-500 px-3 text-xs font-black text-white hover:bg-amber-600 disabled:opacity-40"
                                title={(isRtl ? 'عند حضور المريض، اضغط هنا ليكون دوره هو القادم مباشرة بعد المريض الحالي' : 'When the patient arrives, click here to make them next after the current patient')}
                              >
                                {isRtl ? 'رجّعه للدور' : 'Back to queue'}
                              </button>
                            )}
                            <ActionMenu
                              label={isRtl ? 'إجراءات أكتر' : 'More actions'}
                              items={[
                                { key: 'record', label: isRtl ? 'ملف المريض' : 'Patient record', icon: <UserCheck />, href: patientRecordHref(clinic.slug, b) },
                                { key: 'complaint', label: b.chiefComplaint ? (isRtl ? 'تعديل الشكوى المرضية' : 'Edit complaint') : (isRtl ? 'إضافة شكوى مرضية' : 'Add complaint'), icon: <ClipboardList />, tone: 'primary', hidden: b.status === 'completed' || b.status === 'cancelled', onSelect: () => handleOpenComplaintModal(b) },
                                { key: 'recall', label: isRtl ? 'نداء تاني' : 'Recall', icon: <RotateCcw />, tone: 'primary', hidden: !isCurrent, disabled: isProcessing, onSelect: () => handleRecallPatient(b) },
                                { key: 'skip', label: isRtl ? 'تخطي' : 'Skip', icon: <SkipForward />, tone: 'warning', hidden: !isCurrent, disabled: isProcessing, onSelect: () => handleSkipPatient(b) },
                                { key: 'finish', label: isRtl ? 'إنهاء الكشف' : 'Finish consultation', icon: <CheckCircle2 />, tone: 'success', hidden: !isCurrent, disabled: isProcessing, onSelect: () => handleCompleteExam(b.id, b.patientName) },
                                { key: 'wa', label: t('send_whatsapp_alert', 'إرسال تنبيه عبر واتساب'), icon: <MessageCircle />, tone: 'success', hidden: !(showManualQueueWhatsApp && b.status === 'waiting' && b.phone && !b.phoneHidden), onSelect: () => handleManualWhatsApp(b) },
                                { key: 'up', label: isRtl ? 'قدّمه دور' : 'Move up one', icon: <ArrowUp />, hidden: !isDraggable || waitIndex <= 0, onSelect: () => moveWaitingPatient(b.id, -1) },
                                { key: 'down', label: isRtl ? 'أخّره دور' : 'Move down one', icon: <ArrowDown />, hidden: !isDraggable || waitIndex < 0 || waitIndex >= reorderableWaiting.length - 1, onSelect: () => moveWaitingPatient(b.id, 1) },
                                { key: 'edit', label: t('edit_turn_tooltip', 'تعديل الدور وترتيب المريض'), icon: <ArrowUpDown />, hidden: b.status !== 'waiting', onSelect: () => handleOpenEditTurn(b) },
                                { key: 'billing', label: isRtl ? 'الفاتورة والخدمات الداخلية' : 'Invoice & internal services', icon: <Receipt />, tone: 'primary', hidden: !canViewMoney || b.status === 'cancelled', onSelect: () => setBillingAppt(b) },
                                { key: 'discount', label: t('apply_discount', 'تطبيق خصم أو تعديل السعر'), icon: <Percent />, hidden: !canViewMoney, onSelect: () => handleOpenDiscountModal(b) },
                                { key: 'move', label: isRtl ? 'تغيير ميعاد الكشف' : 'Change visit day', icon: <CalendarClock />, hidden: !['waiting', 'skipped', 'no_show'].includes(String(b.status || 'waiting')), onSelect: () => setChangeRequest({ mode: 'reschedule', appt: b }) },
                                { key: 'receipt', label: t('print_thermal_receipt', 'طباعة إيصال حراري (80mm)'), icon: <Printer />, hidden: !canViewMoney, onSelect: () => setSelectedReceiptAppt(b) },
                                { key: 'ticket', label: isRtl ? 'طباعة تيكت الدور (80mm)' : 'Print queue ticket (80mm)', icon: <Ticket />, onSelect: () => handleDirectPrintTicket(b) },
                                { key: 'rx', label: t('write_rx', 'كتابة روشتة'), icon: <FileSignature />, hidden: !isPrescriptionsEnabled, href: prescriptionHref(clinic.slug, b) },
                                { key: 'noshow', label: isRtl ? 'غايب نهائي (لم يحضر)' : 'Mark as no-show', icon: <UserX />, tone: 'danger', hidden: b.status !== 'waiting', disabled: isProcessing, onSelect: () => handleNoShow(b.id) },
                                { key: 'cancel', label: isRtl ? 'إلغاء الكشف' : 'Cancel visit', icon: <CalendarX2 />, tone: 'danger', hidden: !['waiting', 'skipped', 'no_show'].includes(String(b.status || 'waiting')), onSelect: () => setChangeRequest({ mode: 'cancel', appt: b }) },
                              ]}
                            />
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>

      </div>

      <AppointmentChangeModal
        open={Boolean(changeRequest)}
        mode={changeRequest?.mode || 'cancel'}
        onClose={() => setChangeRequest(null)}
        slug={clinic.slug}
        appointment={changeRequest?.appt || null}
        actor="staff"
        hideMoney={!canViewMoney}
        isRtl={isRtl}
        dir={dir}
        onDone={({ appointment }) => {
          if (appointment?.id) patchLocalAppointment(appointment.id, appointment)
          publishClinicQueueSignal(clinic.slug)
          void refreshDayQueueRef.current?.()
        }}
      />
      <AppointmentBillingModal
        open={Boolean(billingAppt)}
        onClose={() => setBillingAppt(null)}
        slug={clinic.slug}
        clinic={clinic}
        appointment={billingAppt}
        isRtl={isRtl}
        dir={dir}
        onSaved={(appointment) => {
          if (appointment?.id) patchLocalAppointment(appointment.id, appointment)
        }}
      />

      {/* Edit Turn Modal */}
      <LatchedModal value={editingPatient} onClose={() => setEditingPatient(null)} size="sm" mobile="sheet" dir={dir}>{(editingPatient) => (<><ModalHeader
              icon={<ArrowUpDown />}
              title={t('edit_turn_title', isRtl ? 'تعديل دور المريض' : 'Edit patient turn')}
              description={`${editingPatient.patientName} (${t('turn_num', isRtl ? 'دور' : 'Turn')} #${editingPatient.queue_number})`}
            />
            <div className="yc-body space-y-5">
            <div className="space-y-4">
              <div className="bg-rose-500/10 border border-rose-500/20 rounded-xl p-3 flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-rose-600 dark:text-rose-400">{t('urgent_priority', 'أولوية عاجلة فورية')}</p>
                  <p className="text-[0.6875rem] text-muted-foreground">{t('urgent_desc', 'تحويل الحالة لمستعجل ليدخل المريض التالي فوراً')}</p>
                </div>
                <Button
                  size="sm"
                  type="button"
                  onClick={() => setEditServiceName('كشف مستعجل')}
                  className="bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-lg h-8 px-3"
                >
                  {t('set_urgent', 'تقديم كمستعجل')}
                </Button>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground">{t('queue_num_label', 'رقم الدور (Queue Number)')}</label>
                <input
                  type="number"
                  value={editQueueNumber}
                  onChange={(e) => setEditQueueNumber(e.target.value)}
                  className={`w-full h-11 px-3.5 rounded-xl bg-background border border-input text-foreground font-mono font-black text-base focus:outline-none focus:ring-2 focus:ring-primary ${isRtl ? 'text-right' : 'text-left'}`}
                  dir="ltr"
                />
                <p className="text-[0.6875rem] text-muted-foreground">{t('edit_turn_hint', 'يمكنك تعديل رقم الدور ليأخذ المريض الترتيب المطلوب يدوياً.')}</p>
              </div>

              {showRescheduleAction && (
                <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-border/70">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-foreground">{isRtl ? 'تاريخ الموعد' : 'Appointment date'}</label>
                    <input
                      type="date"
                      value={editDate}
                      onChange={(e) => setEditDate(e.target.value)}
                      className="w-full h-10 px-2.5 rounded-xl bg-background border border-input text-foreground font-mono text-xs"
                      dir="ltr"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-foreground">{isRtl ? 'ساعة الموعد (اختياري)' : 'Appointment time (optional)'}</label>
                    <input
                      type="time"
                      value={editTime}
                      onChange={(e) => setEditTime(e.target.value)}
                      className="w-full h-10 px-2.5 rounded-xl bg-background border border-input text-foreground font-mono text-xs"
                      dir="ltr"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground">{t('exam_type_label', 'نوع الكشف والخدمة')}</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'normal', name: 'كشف عادي' },
                    { id: 'urgent', name: 'كشف مستعجل' },
                    { id: 'consult', name: 'استشارة' },
                  ].map(svc => {
                    const isSelected = editServiceName.includes(svc.name)
                    return (
                      <button
                        key={svc.id}
                        type="button"
                        onClick={() => setEditServiceName(svc.name)}
                        className={`py-2 px-2 text-xs font-bold rounded-xl border transition-all ${
                          isSelected
                            ? 'bg-primary text-white border-primary shadow-sm'
                            : 'bg-secondary text-foreground border-border hover:bg-secondary/80'
                        }`}
                      >
                        {tDynamic(svc.name)}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-border">
              <Button
                type="button"
                onClick={handleSaveEditTurn}
                disabled={isUpdatingQueue}
                className="flex-1 bg-primary hover:bg-primary-hover text-white font-bold h-11 rounded-xl"
              >
                {isUpdatingQueue ? t('saving', 'جاري الحفظ...') : t('save_edit_turn', 'حفظ تعديل الدور')}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingPatient(null)}
                disabled={isUpdatingQueue}
                className="h-11 rounded-xl text-foreground font-bold border-border hover:bg-secondary"
              >
                {t('cancel', 'إلغاء')}
              </Button>
            </div>
          </div></>)}</LatchedModal>

      {/* Chief Complaint Modal */}
      <LatchedModal
        value={complaintModalAppt}
        onClose={() => setComplaintModalAppt(null)}
        size="sm"
        mobile="sheet"
        dir={dir}
        dirty={complaintText.trim() !== String(complaintModalAppt?.chiefComplaint || '').trim()}
      >{(appt) => (<><ModalHeader
              icon={<ClipboardList />}
              title={appt.chiefComplaint ? (isRtl ? 'تعديل الشكوى المرضية' : 'Edit complaint') : (isRtl ? 'إضافة شكوى مرضية' : 'Add complaint')}
              description={`#${appt.queue_number || '--'} · ${appt.patientName}`}
            />
            <div className="yc-body space-y-2">
              <label htmlFor="reception-complaint" className="text-xs font-bold text-foreground">
                {isRtl ? 'المريض بيشتكي من إيه؟' : 'What is the patient complaining of?'}
              </label>
              <textarea
                id="reception-complaint"
                autoFocus
                rows={4}
                maxLength={500}
                value={complaintText}
                onChange={(e) => setComplaintText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault()
                    void handleSaveComplaint()
                  }
                }}
                placeholder={isRtl ? 'مثال: ألم في البطن من 3 أيام مع ترجيع' : 'e.g. Abdominal pain for 3 days with vomiting'}
                className="w-full resize-none rounded-xl border border-input bg-background p-3 text-sm font-semibold leading-relaxed text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              />
              <div className="flex items-center justify-between text-[0.6875rem] font-semibold text-muted-foreground">
                <span>{isRtl ? 'هتظهر للدكتور في ملخص الحالة لما المريض يدخل.' : 'The doctor sees it in the case summary when the patient goes in.'}</span>
                <span className="tabular-nums" dir="ltr">{complaintText.length}/500</span>
              </div>
            </div>
            <div className="yc-footer">
              <Button
                type="button"
                variant="outline"
                onClick={() => setComplaintModalAppt(null)}
                className="h-11 rounded-xl font-bold"
              >
                {t('cancel', 'إلغاء')}
              </Button>
              <Button
                type="button"
                data-primary
                onClick={() => void handleSaveComplaint()}
                disabled={isSavingComplaint}
                className="h-11 rounded-xl bg-primary px-6 font-bold text-white hover:bg-primary-hover"
              >
                {isSavingComplaint ? t('saving', 'جاري الحفظ...') : (isRtl ? 'حفظ الشكوى' : 'Save complaint')}
              </Button>
            </div></>)}</LatchedModal>

      {/* Discount Modal */}
      <LatchedModal value={discountModalAppt} onClose={() => setDiscountModalAppt(null)} size="sm" mobile="sheet" dir={dir}>{(discountModalAppt) => (<><ModalHeader
              icon={<Percent />}
              title={t('apply_discount', isRtl ? 'تطبيق خصم' : 'Apply discount')}
              description={discountModalAppt.patientName}
            />
            <div className="yc-body space-y-5">
            <div className="space-y-4">
              <div className="bg-secondary p-3 rounded-xl flex justify-between items-center text-xs">
                <span className="font-semibold text-muted-foreground">{t('original_price', 'السعر الأصلي:')}</span>
                <span className="font-black text-foreground text-sm">
                  {discountModalAppt.originalPrice || discountModalAppt.servicePrice} {t('egp', 'ج.م')}
                </span>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground">{t('discount_type', 'نوع الخصم')}</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDiscountType('fixed')}
                    className={`py-2 text-xs font-bold rounded-xl border transition-all ${
                      discountType === 'fixed'
                        ? 'bg-primary text-white border-primary'
                        : 'bg-card text-foreground border-border hover:bg-secondary'
                    }`}
                  >
                    {t('fixed_amount', 'مبلغ ثابت (ج.م)')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiscountType('percentage')}
                    className={`py-2 text-xs font-bold rounded-xl border transition-all ${
                      discountType === 'percentage'
                        ? 'bg-primary text-white border-primary'
                        : 'bg-card text-foreground border-border hover:bg-secondary'
                    }`}
                  >
                    {t('percentage', 'نسبة مئوية (%)')}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground">
                  {t('discount_val', 'قيمة الخصم')} {discountType === 'percentage' ? '(%)' : `(${t('egp', 'ج.م')})`}
                </label>
                <input
                  type="number"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  placeholder={discountType === 'percentage' ? '15' : '50'}
                  className={`w-full h-11 px-3.5 rounded-xl bg-background border border-input text-foreground font-mono font-black text-base focus:outline-none focus:ring-2 focus:ring-primary ${isRtl ? 'text-right' : 'text-left'}`}
                  dir="ltr"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-border">
              <Button
                type="button"
                onClick={handleSaveDiscount}
                disabled={isSavingDiscount}
                className="flex-1 bg-primary hover:bg-primary-hover text-white font-bold h-11 rounded-xl"
              >
                {isSavingDiscount ? t('saving', 'جاري الحفظ...') : t('confirm_discount', 'تأكيد الخصم')}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDiscountModalAppt(null)}
                className="h-11 rounded-xl text-foreground font-bold border-border hover:bg-secondary"
              >
                {t('cancel', 'إلغاء')}
              </Button>
            </div>
          </div></>)}</LatchedModal>

      {/* Proof Image Preview Modal */}
      <LatchedModal value={previewProofUrl} onClose={() => setPreviewProofUrl(null)} size="lg" mobile="sheet" dir={dir}>{(previewProofUrl) => (<>
            <ModalHeader
              title={t('receipt_proof', isRtl ? 'إشعار التحويل المرفق' : 'Attached transfer receipt')}
            />
            <div className="yc-body flex items-center justify-center bg-secondary/50 !pt-4">
              <img
                src={previewProofUrl}
                alt="Receipt proof"
                className="max-h-[60vh] max-w-full rounded-xl object-contain border border-border"
              />
            </div>
            <div className={`p-3 bg-card border-t border-border ${isRtl ? 'text-left' : 'text-right'}`}>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setPreviewProofUrl(null)}
                className="text-xs font-bold rounded-xl border-border"
              >
                {t('close', 'إغلاق')}
              </Button>
            </div>
          </>)}</LatchedModal>

      {/* 80mm Thermal Receipt Modal */}
      {selectedReceiptAppt && thermalReceiptData && (
        <ThermalReceiptModal
          data={thermalReceiptData}
          isOpen={true}
          clinicSlug={clinic?.slug}
          appointmentId={selectedReceiptAppt.id}
          onClose={() => setSelectedReceiptAppt(null)}
        />
      )}

      {/* 80mm Turn Ticket Modal */}
      {selectedTicketAppt && (
        <ExaminationTicketModal
          isOpen={true}
          onClose={() => setSelectedTicketAppt(null)}
          appointment={selectedTicketAppt}
          clinic={clinic}
        />
      )}

      {/* Daily Shift Closing & Cash Reconciliation Modal */}
      {isShiftClosingOpen && (
        <ShiftClosingModal
          isOpen={true}
          onClose={() => setIsShiftClosingOpen(false)}
          clinic={clinic}
          appointments={branchFilteredAppointments.length > 0 ? branchFilteredAppointments : rawAppointments}
          selectedBranchId={selectedBranchId}
          branches={branches}
          selectedDate={selectedDashboardDate}
          onShiftClosed={() => setDayControlRefresh((n) => n + 1)}
        />
      )}

    </div>
  )
}
