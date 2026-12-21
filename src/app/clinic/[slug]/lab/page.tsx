'use client'

import { useCanViewMoney } from '@/lib/use-can-view-money'
import React, { use, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  FlaskConical,
  ScanLine,
  Megaphone,
  SkipForward,
  Plus,
  Search,
  CheckCircle2,
  Clock,
  Wallet,
  RotateCcw,
  UserX,
  ArrowRight,
  Microscope,
  Users,
  Activity,
  Package,
  ClipboardList,
  TestTube2,
  Sparkles,
  Stethoscope,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import {
  getLabDisplayPatientName,
  isLabOrderAwaitingCheckIn,
  isLabOrderPerformed,
  isLabOrderWaitingInQueue,
  LAB_STATUS_LABELS,
  type LabOrder,
  type LabTestDefinition,
} from '@/lib/clinic-erp'
import { publishClinicQueueSignal } from '@/lib/queueSync'
import { loadClinicProfile } from '@/lib/clinic-profile-client'
import {
  EcgPulseLine,
  LabDailyBarChart,
  LabKpiCard,
  LabWorkflowStepper,
} from '@/components/clinic/lab/YallaLabMotion'
import { motion, AnimatePresence } from 'framer-motion'
import { fetchLabSnapshot, labMutation, useLabOfflineReload } from '@/lib/offline/lab-offline'
import { isQueuedResponse } from '@/lib/offline/offline-fetch'
import { Modal, ModalBody, ModalHeader } from '@/components/ui/modal'

export default function LabReceptionPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const canViewMoney = useCanViewMoney(slug)
  const [loading, setLoading] = useState(true)
  const [tests, setTests] = useState<LabTestDefinition[]>([])
  const [orders, setOrders] = useState<LabOrder[]>([])
  const [clinic, setClinic] = useState<any>(null)
  const [summary, setSummary] = useState<any>({})
  const [stockAlertsCount, setStockAlertsCount] = useState(0)
  const [elapsedSec, setElapsedSec] = useState(0)

  // Quick Registration State
  const [orderType, setOrderType] = useState<'lab' | 'radiology'>('lab')
  const [patientQuery, setPatientQuery] = useState('')
  const [patientMatches, setPatientMatches] = useState<any[]>([])
  const [selectedPatient, setSelectedPatient] = useState<any | null>(null)
  const [manualName, setManualName] = useState('')
  const [manualPhone, setManualPhone] = useState('')
  const [selectedTestIds, setSelectedTestIds] = useState<string[]>([])
  const [customStudyName, setCustomStudyName] = useState('')
  const [customStudyPrice, setCustomStudyPrice] = useState('200')
  const [radiologyModality, setRadiologyModality] = useState('X-Ray')
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'unpaid'>('unpaid')
  const [creating, setCreating] = useState(false)
  const [ordersFilter, setOrdersFilter] = useState<'auto' | 'today' | 'all'>('auto')
  const [catalogQuery, setCatalogQuery] = useState('')
  const [assignQueue, setAssignQueue] = useState(true)
  // Doctor-request tests the nurse is booking now (default: all of them).
  const [checkedRxItems, setCheckedRxItems] = useState<Record<string, boolean>>({})
  const [queueBusy, setQueueBusy] = useState(false)
  // New lab/radiology booking opens in a step-by-step window.
  const [labBookingOpen, setLabBookingOpen] = useState(false)
  const [labStep, setLabStep] = useState<1 | 2>(1)
  const [testDiscounts, setTestDiscounts] = useState<Record<string, string>>({})
  const [invDiscountType, setInvDiscountType] = useState<'fixed' | 'percentage'>('fixed')
  const [invDiscountValue, setInvDiscountValue] = useState('')

  const loadData = async () => {
    try {
      const [res, invRes, prof] = await Promise.all([
        fetchLabSnapshot(slug, `/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store' }),
        fetch(`/api/clinic/${encodeURIComponent(slug)}/inventory?scope=lab`, { cache: 'no-store' }).catch(() => null),
        loadClinicProfile(slug).catch(() => null),
      ])
      if (prof) setClinic(prof)
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        setTests(data.tests || [])
        setOrders(data.orders || [])
        setSummary(data.summary || {})
      } else {
        toast.error(data.error || 'تعذر تحميل بيانات استقبال المعمل')
      }
      if (invRes && invRes.ok) {
        const inv = await invRes.json().catch(() => ({}))
        setStockAlertsCount(Array.isArray(inv.alerts) ? inv.alerts.length : 0)
      }
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    } finally {
      setLoading(false)
    }
  }
  useLabOfflineReload(() => loadData())

  useEffect(() => {
    void loadData()
  }, [slug])

  useEffect(() => {
    const q = patientQuery.trim()
    if (q.length < 2) {
      setPatientMatches([])
      return
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/patients/search?q=${encodeURIComponent(q)}`)
        if (res.ok) {
          const data = await res.json()
          setPatientMatches(data.patients || [])
        }
      } catch {}
    }, 250)
    return () => clearTimeout(timer)
  }, [patientQuery, slug])

  const todayOrders = useMemo(() => {
    const today = summary?.todayDate
    return today ? orders.filter((o) => o.orderDate === today) : orders
  }, [orders, summary?.todayDate])

  const effectiveOrdersTab =
    ordersFilter === 'auto' ? (todayOrders.length > 0 ? 'today' : 'all') : ordersFilter
  const displayedOrders = effectiveOrdersTab === 'today' ? todayOrders : orders

  const currentInRoom = useMemo(
    () => todayOrders.find((o) => o.status === 'sample_collected') || null,
    [todayOrders],
  )
  const waitingQueue = useMemo(
    () =>
      todayOrders
        .filter((o) => isLabOrderWaitingInQueue(o))
        .sort((a, b) => Number(a.labQueueNumber || 9999) - Number(b.labQueueNumber || 9999)),
    [todayOrders],
  )
  // Doctor requests from prescriptions that the lab has not booked yet (any day).
  const doctorRequests = useMemo(() => orders.filter((o) => isLabOrderAwaitingCheckIn(o)), [orders])
  const selectedPatientRequests = useMemo(() => {
    if (!selectedPatient) return [] as LabOrder[]
    return doctorRequests.filter(
      (o) =>
        (selectedPatient.id && o.patientId === selectedPatient.id) ||
        (selectedPatient.patientCode && o.patientCode === selectedPatient.patientCode) ||
        (selectedPatient.phone && o.patientPhone && o.patientPhone === selectedPatient.phone),
    )
  }, [doctorRequests, selectedPatient])
  const isRxItemChecked = (orderId: string, idx: number) => checkedRxItems[`${orderId}:${idx}`] !== false
  const skippedQueue = useMemo(
    () => todayOrders.filter((o) => o.status === 'skipped' || o.status === 'no_show'),
    [todayOrders],
  )
  const inAnalysisQueue = useMemo(
    () => todayOrders.filter((o) => o.status === 'in_analysis'),
    [todayOrders],
  )

  useEffect(() => {
    if (!currentInRoom) {
      setElapsedSec(0)
      return
    }
    const startMs = Date.parse(currentInRoom.calledAt || currentInRoom.updatedAt || currentInRoom.createdAt || '')
    const tick = () => {
      if (Number.isFinite(startMs)) {
        setElapsedSec(Math.max(0, Math.floor((Date.now() - startMs) / 1000)))
      } else {
        setElapsedSec((s) => s + 1)
      }
    }
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [currentInRoom?.id, currentInRoom?.calledAt])

  const formatElapsed = (sec: number) => {
    const m = Math.floor(sec / 60)
    const s = sec % 60
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }

  const filteredCatalog = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase()
    return tests.filter((t) => {
      if ((t.category || 'lab') !== orderType || t.isActive === false) return false
      if (!q) return true
      return (
        t.name.toLowerCase().includes(q) ||
        (t.code && t.code.toLowerCase().includes(q)) ||
        (t.sampleType && t.sampleType.toLowerCase().includes(q))
      )
    })
  }, [tests, orderType, catalogQuery])

  const dailyChartBars = useMemo(() => {
    const map = new Map<string, { label: string; total: number; completed: number }>()
    for (const o of orders) {
      const dateStr = o.orderDate || (o.createdAt ? o.createdAt.slice(0, 10) : '')
      if (!dateStr) continue
      const label = dateStr.slice(5)
      const entry = map.get(dateStr) || { label, total: 0, completed: 0 }
      entry.total += 1
      if (o.status === 'approved' || o.status === 'delivered' || o.status === 'ready_for_review') {
        entry.completed += 1
      }
      map.set(dateStr, entry)
    }
    const sorted = Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-7)
      .map(([, v]) => v)
    if (sorted.length === 0) {
      return [{ label: summary?.todayDate?.slice(5) || 'اليوم', total: 0, completed: 0 }]
    }
    return sorted
  }, [orders, summary?.todayDate])

  const workflowOrder = currentInRoom || todayOrders[0] || orders[0] || null

  const runQueueAction = async (
    orderId: string,
    queueAction: 'call' | 'recall' | 'skip' | 'no_show' | 'requeue' | 'complete_sample',
  ): Promise<{ ok: boolean; queued?: boolean; data?: any }> => {
    const res = await labMutation(slug, { action: 'queue_action', orderId, queueAction })
    if (isQueuedResponse(res)) return { ok: true, queued: true }
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(data.error || 'تعذر تنفيذ إجراء الدور')
      return { ok: false, data }
    }
    return { ok: true, data }
  }

  /**
   * One tap for the lab room: finish the current patient (sample drawn / scan
   * done) or skip them, then call the next one in line.
   */
  const handleFinishAndCallNext = async (mode: 'complete' | 'skip') => {
    if (!currentInRoom || queueBusy) return
    setQueueBusy(true)
    try {
      const first = await runQueueAction(currentInRoom.id, mode === 'complete' ? 'complete_sample' : 'skip')
      if (!first.ok) return
      const next = waitingQueue.find((o) => o.id !== currentInRoom.id)
      let called: any = null
      if (next && !first.queued) {
        const second = await runQueueAction(next.id, 'call')
        if (second.ok) called = second.data?.order || next
      }
      publishClinicQueueSignal(slug)
      const doneText = mode === 'complete' ? 'تم إتمام السحب' : `تم تخطي الدور #${currentInRoom.labQueueNumber || ''}`
      toast.success(called ? `${doneText} واستدعاء الدور #${called.labQueueNumber || ''}` : doneText)
      await loadData()
    } catch {
      toast.error('تعذر تنفيذ إجراء الدور')
    } finally {
      setQueueBusy(false)
    }
  }

  const handleQueueAction = async (
    orderId: string,
    queueAction: 'call' | 'recall' | 'skip' | 'no_show' | 'requeue' | 'complete_sample',
  ) => {
    try {
      const res = await labMutation(slug, { action: 'queue_action', orderId, queueAction })
      if (isQueuedResponse(res)) { await loadData(); return }
      const data = await res.json()
      if (!res.ok) return toast.error(data.error || 'تعذر تنفيذ إجراء الدور')
      publishClinicQueueSignal(slug)
      toast.success(
        queueAction === 'call'
          ? `تم نداء الدور #${data.order?.labQueueNumber || ''} على شاشة الانتظار`
          : queueAction === 'recall'
          ? `تمت إعادة النداء للدور #${data.order?.labQueueNumber || ''}`
          : queueAction === 'complete_sample'
          ? 'تم إتمام سحب العينة / الأشعة ودخول الحالة لقسم التنفيذ'
          : 'تم تحديث دور المعمل',
      )
      await loadData()
    } catch {
      toast.error('تعذر تنفيذ إجراء الدور')
    }
  }

  const goLabStep2 = () => {
    if (!selectedPatient && !manualName.trim()) {
      toast.error('اختار المريض أو اكتب اسمه')
      return
    }
    setLabStep(2)
  }

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault()
    const patientName = selectedPatient?.name || manualName.trim()
    const patientPhone = selectedPatient?.phone || manualPhone.trim()
    if (!patientName) return toast.error('يرجى إدخال اسم المريض أو اختياره')

    const selectedDefs = tests.filter((t) => selectedTestIds.includes(t.id))
    const labItems = selectedDefs
      .filter((t) => (t.category || 'lab') !== 'radiology')
      .map((t) => ({
        testId: t.id,
        testName: t.name,
        testCode: t.code,
        price: t.price,
        discountAmount: Math.min(Number(t.price) || 0, Math.max(0, Number(testDiscounts[t.id]) || 0)),
        sampleType: t.sampleType,
      }))
    const radItems = selectedDefs
      .filter((t) => t.category === 'radiology')
      .map((t) => ({
        testId: t.id,
        testName: t.name,
        testCode: t.code,
        price: t.price,
        discountAmount: Math.min(Number(t.price) || 0, Math.max(0, Number(testDiscounts[t.id]) || 0)),
        sampleType: t.modality || t.sampleType || 'أشعة',
      }))

    if (customStudyName.trim()) {
      const customObj = {
        testId: `custom_${Date.now()}`,
        testName: customStudyName.trim(),
        testCode: orderType === 'radiology' ? radiologyModality.toUpperCase() : 'LAB',
        price: Number(customStudyPrice) || 0,
        discountAmount: 0,
        sampleType: orderType === 'radiology' ? radiologyModality : 'دم',
      }
      if (orderType === 'radiology') radItems.push(customObj)
      else labItems.push(customObj)
    }

    const checkIns = selectedPatientRequests
      .map((o) => ({
        order: o,
        indexes: (o.tests || []).map((_, i) => i).filter((i) => isRxItemChecked(o.id, i)),
      }))
      .filter((c) => c.indexes.length > 0)

    if (!labItems.length && !radItems.length && !checkIns.length) {
      return toast.error('اختر تحليلاً أو فحص أشعة واحداً على الأقل')
    }

    setCreating(true)
    try {
      const groups: Array<{ type: 'lab' | 'radiology'; items: typeof labItems }> = []
      if (labItems.length) groups.push({ type: 'lab', items: labItems })
      if (radItems.length) groups.push({ type: 'radiology', items: radItems })

      let lastQueueNum: any = ''
      // The doctor's requests are booked as they are (no duplicate order).
      for (const c of checkIns) {
        const res = await labMutation(slug, {
          action: 'check_in_order',
          orderId: c.order.id,
          patientName,
          testIndexes: c.indexes,
          paymentStatus,
          paymentMethod: 'cash',
        })
        if (isQueuedResponse(res)) continue
        const data = await res.json().catch(() => ({}))
        if (!res.ok) return toast.error(data.error || 'تعذر حجز طلب الدكتور')
        if (data.order?.labQueueNumber) lastQueueNum = data.order.labQueueNumber
      }
      // A fixed invoice discount is shared between the lab and radiology orders by their value.
      const netOf = (items: typeof labItems) => items.reduce((s, t) => s + Math.max(0, (Number(t.price) || 0) - (Number(t.discountAmount) || 0)), 0)
      const allNet = groups.reduce((s, g) => s + netOf(g.items), 0)
      const invValue = Math.max(0, Number(invDiscountValue) || 0)
      for (const grp of groups) {
        const groupNet = netOf(grp.items)
        const invoiceDiscount = invValue > 0
          ? invDiscountType === 'percentage'
            ? { type: 'percentage' as const, value: Math.min(100, invValue) }
            : { type: 'fixed' as const, value: allNet > 0 ? Math.round((invValue * groupNet / allNet) * 100) / 100 : 0 }
          : null
        const total = Math.max(0, groupNet - (invoiceDiscount
          ? invoiceDiscount.type === 'percentage' ? groupNet * invoiceDiscount.value / 100 : invoiceDiscount.value
          : 0))
        const res = await labMutation(slug, {
            action: 'create_order',
            patientId: selectedPatient?.id,
            patientName,
            patientPhone,
            orderType: grp.type,
            radiologyModality: grp.type === 'radiology' ? radiologyModality : undefined,
            tests: grp.items,
            invoiceDiscount,
            paymentStatus,
            paidAmount: paymentStatus === 'paid' ? total : 0,
            assignLabQueue: assignQueue,
            idempotencyKey: `lab_portal_${slug}_${grp.type}_${Date.now()}`,
          })
        if (isQueuedResponse(res)) continue
        const data = await res.json()
        if (!res.ok) return toast.error(data.error || 'تعذر تسجيل الطلب')
        if (data.order?.labQueueNumber) lastQueueNum = data.order.labQueueNumber
      }

      publishClinicQueueSignal(slug)
      toast.success(
        lastQueueNum
          ? `تم الحجز وإصدار دور رقم #${lastQueueNum}`
          : 'تم تسجيل الطلب بنجاح بدون حجز دور انتظار',
      )
      setCheckedRxItems({})
      setSelectedPatient(null)
      setPatientQuery('')
      setManualName('')
      setManualPhone('')
      setSelectedTestIds([])
      setCustomStudyName('')
      setTestDiscounts({})
      setInvDiscountValue('')
      setLabStep(1)
      setLabBookingOpen(false)
      await loadData()
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    } finally {
      setCreating(false)
    }
  }

  /** Opens the booking form for the patient of a doctor's request. */
  const selectPatientFromRequest = (ord: LabOrder) => {
    setSelectedPatient({
      id: ord.patientId,
      name: ord.patientName,
      phone: ord.patientPhone,
      patientCode: ord.patientCode,
    })
    setPatientQuery(ord.patientName || ord.patientCode || '')
    setPatientMatches([])
    setOrderType(ord.orderType === 'radiology' ? 'radiology' : 'lab')
    setLabStep(1)
    setLabBookingOpen(true)
    if (typeof document !== 'undefined') {
      document.getElementById('lab-new-booking')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  const handleCollectPayment = async (order: LabOrder) => {
    try {
      const res = await labMutation(slug, { action: 'collect_payment', orderId: order.id, amount: order.dueAmount, paymentMethod: 'cash' })
      if (isQueuedResponse(res)) { await loadData(); return }
      const data = await res.json()
      if (!res.ok) return toast.error(data.error || 'تعذر تحصيل المبلغ')
      toast.success('تم التحصيل بنجاح')
      await loadData()
    } catch {
      toast.error('تعذر التحصيل')
    }
  }

  return (
    <div className="space-y-6">
      {/* Welcome & Quick Shortcuts Header */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="rounded-3xl bg-white dark:bg-card border border-[#087BFF]/15 p-4 sm:p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4"
      >
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#087CF4] text-white flex items-center justify-center shadow-md shadow-[#087BFF]/25 shrink-0">
            <Microscope className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-black text-[#082544] dark:text-white">
                لوحة المعمل وإدارة الدور
              </h1>
              <span className="inline-flex items-center gap-1.5 text-[0.625rem] font-black px-2.5 py-0.5 rounded-full bg-[#0D9488]/10 text-[#0D9488] border border-[#0D9488]/25">
                <span className="w-1.5 h-1.5 rounded-full bg-[#0D9488] animate-ping" />
                متصل لحظياً
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              إدارة دخول المرضى، نداء الشاشة المزدوجة، تتبع مراحل العينات، وإصدار النتائج بتصميم Yalla Lab.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            onClick={() => { setLabStep(1); setLabBookingOpen(true) }}
            className="motion-press rounded-xl bg-[#087BFF] hover:bg-[#087BFF]/90 text-white text-xs font-black gap-1.5 shadow-md shadow-[#087BFF]/25 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>حجز جديد (تحليل / أشعة)</span>
          </Button>
          <Link href={`/clinic/${slug}/lab/orders`}>
            <Button size="sm" variant="outline" className="rounded-xl text-xs font-bold gap-1.5 border-[#087BFF]/30 text-[#087BFF] hover:bg-[#087BFF]/10 cursor-pointer">
              <ClipboardList className="w-3.5 h-3.5" />
              <span>طلبات التحاليل</span>
            </Button>
          </Link>
          <Link href={`/clinic/${slug}/lab/samples`}>
            <Button size="sm" variant="outline" className="rounded-xl text-xs font-bold gap-1.5 border-[#0D9488]/30 text-[#0D9488] hover:bg-[#0D9488]/10 cursor-pointer">
              <TestTube2 className="w-3.5 h-3.5" />
              <span>مراحل العينات</span>
            </Button>
          </Link>
          <Link href={`/clinic/${slug}/lab/tests`}>
            <Button size="sm" variant="outline" className="rounded-xl text-xs font-bold gap-1.5 cursor-pointer">
              <FlaskConical className="w-3.5 h-3.5" />
              <span>النتائج</span>
            </Button>
          </Link>
          {stockAlertsCount > 0 && (
            <Link href={`/clinic/${slug}/lab/inventory`}>
              <Button size="sm" variant="outline" className="rounded-xl text-xs font-bold gap-1.5 border-amber-500/40 text-amber-700 bg-amber-500/10 cursor-pointer">
                <Package className="w-3.5 h-3.5" />
                <span>تنبيهات المخزون ({stockAlertsCount})</span>
              </Button>
            </Link>
          )}
        </div>
      </motion.section>

      {/* KPI Cards Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <LabKpiCard label="طلبات اليوم" value={summary.todayCount || 0} icon={ClipboardList} tone="blue" delay={0.02} />
        <LabKpiCard label="في الانتظار" value={waitingQueue.length} icon={Users} tone="amber" delay={0.06} />
        <LabKpiCard label="قيد التحليل" value={inAnalysisQueue.length} icon={Microscope} tone="cyan" delay={0.1} />
        <LabKpiCard label="نتائج جاهزة" value={summary.readyCount || 0} icon={CheckCircle2} tone="teal" delay={0.14} />
        <LabKpiCard label="تم تسليمها" value={summary.completedCount || 0} icon={Sparkles} tone="emerald" delay={0.18} />
        {canViewMoney && <LabKpiCard label="المحصل اليوم" value={summary.collectedRevenue || 0} suffix=" ج.م" icon={Wallet} tone="teal" delay={0.22} />}
      </div>

      {/* Main Split: Active Lab Queue Card + Workflow Stepper */}
      <div className="grid lg:grid-cols-12 gap-5 items-stretch">
        {/* Dark Navy Active Queue Hero Card */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="lg:col-span-6 rounded-3xl bg-gradient-to-br from-[#082544] via-[#0B3359] to-[#0D5968] text-white p-5 sm:p-6 shadow-xl relative overflow-hidden flex flex-col justify-between gap-4"
        >
          {/* Ambient ECG Pulse Line */}
          <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 opacity-40 flex justify-center">
            <EcgPulseLine className="w-full max-w-md" color="#06B6D4" height={54} />
          </div>

          <div className="relative z-10 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#06B6D4] animate-pulse" />
              <h2 className="text-sm font-black">طابور المعمل الحالي</h2>
            </div>
            {currentInRoom && (
              <span className="inline-flex items-center gap-1.5 text-[0.6875rem] font-mono font-bold px-2.5 py-1 rounded-full bg-white/10 text-cyan-200 border border-white/15">
                <Clock className="w-3 h-3" />
                {formatElapsed(elapsedSec)}
              </span>
            )}
          </div>

          <div className="relative z-10 grid sm:grid-cols-12 gap-4 items-center">
            {/* Glowing Current Turn Box */}
            <div className="sm:col-span-8 rounded-2xl border border-[#06B6D4]/40 bg-white/5 backdrop-blur-xs p-4 text-center shadow-inner">
              <span className="text-[0.6875rem] font-bold text-cyan-200 block">الدور الحالي داخل غرفة المعمل</span>
              <AnimatePresence mode="wait">
                <motion.div
                  key={currentInRoom ? currentInRoom.id : 'idle'}
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  transition={{ duration: 0.25 }}
                  className="mt-1"
                >
                  {currentInRoom ? (
                    <>
                      <div className="text-3xl sm:text-4xl font-black font-mono tracking-wider text-white drop-shadow-[0_0_16px_rgba(6,182,212,0.7)]">
                        L-{String(currentInRoom.labQueueNumber || 1).padStart(3, '0')}
                      </div>
                      <p className="text-sm font-bold text-cyan-100 mt-1 truncate">
                        {getLabDisplayPatientName(currentInRoom, clinic?.labPermissions)}
                        {currentInRoom.patientCode ? ` • #${currentInRoom.patientCode}` : ''}
                      </p>
                      <p className="text-[0.6875rem] text-slate-300 truncate mt-0.5">
                        {(currentInRoom.tests || []).map((t) => t.testName).join('، ')}
                      </p>
                    </>
                  ) : (
                    <div className="py-3 text-sm font-bold text-cyan-100/80">
                      الغرفة جاهزة لاستدعاء الدور التالي
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Next Turn Box */}
            <div className="sm:col-span-4 rounded-2xl border border-white/15 bg-white/5 p-3.5 text-center">
              <span className="text-[0.625rem] font-bold text-slate-300 block">التالي</span>
              <div className="text-xl font-black font-mono text-[#06B6D4] mt-1">
                {waitingQueue[0] ? `L-${String(waitingQueue[0].labQueueNumber || 1).padStart(3, '0')}` : '—'}
              </div>
              <p className="text-[0.625rem] text-slate-300 truncate mt-0.5">
                {waitingQueue[0] ? getLabDisplayPatientName(waitingQueue[0], clinic?.labPermissions) : 'لا يوجد منتظرون'}
              </p>
            </div>
          </div>

          {/* Primary Queue Action Buttons */}
          <div className="relative z-10 flex flex-wrap items-center gap-2 pt-1">
            {currentInRoom ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  disabled={queueBusy}
                  onClick={() => void handleFinishAndCallNext('complete')}
                  className="flex-1 min-w-[170px] h-10 rounded-xl bg-gradient-to-l from-[#087BFF] to-[#06B6D4] hover:opacity-95 text-white font-black text-xs gap-1.5 shadow-lg shadow-[#087BFF]/30 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {waitingQueue.length
                      ? `إتمام السحب واستدعاء التالي (#${waitingQueue[0].labQueueNumber})`
                      : 'إتمام السحب'}
                  </span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={queueBusy}
                  onClick={() => void handleFinishAndCallNext('skip')}
                  className="h-10 rounded-xl bg-amber-500/90 hover:bg-amber-500 text-white font-bold text-xs gap-1.5 cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  <span>{waitingQueue.length ? 'تخطي واستدعاء التالي' : 'تخطي'}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={queueBusy}
                  onClick={() => handleQueueAction(currentInRoom.id, 'recall')}
                  className="h-10 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs gap-1.5 cursor-pointer"
                >
                  <Megaphone className="w-3.5 h-3.5" />
                  <span>إعادة النداء</span>
                </Button>
              </>
            ) : (
              <Button
                type="button"
                size="sm"
                disabled={!waitingQueue.length || queueBusy}
                onClick={() => waitingQueue[0] && handleQueueAction(waitingQueue[0].id, 'call')}
                className="flex-1 min-w-[130px] h-10 rounded-xl bg-gradient-to-l from-[#087BFF] to-[#06B6D4] hover:opacity-95 text-white font-black text-xs gap-1.5 shadow-lg shadow-[#087BFF]/30 cursor-pointer"
              >
                <SkipForward className="w-4 h-4" />
                <span>{waitingQueue.length ? `استدعاء التالي (#${waitingQueue[0].labQueueNumber})` : 'لا يوجد منتظرون'}</span>
              </Button>
            )}
          </div>
        </motion.div>

        {/* Workflow Stepper + Waiting Queue Card */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.08 }}
          className="lg:col-span-6 rounded-3xl bg-white dark:bg-card border border-border p-5 shadow-xs flex flex-col justify-between gap-4"
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-black text-[#082544] dark:text-white flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#087BFF]" />
                <span>سير العمل للطلب الحالي</span>
              </h3>
              {workflowOrder && (
                <span className="text-[0.6875rem] font-mono font-bold text-muted-foreground">
                  {workflowOrder.orderNumber} • {getLabDisplayPatientName(workflowOrder, clinic?.labPermissions)}
                </span>
              )}
            </div>
            <LabWorkflowStepper
              status={workflowOrder?.status}
              history={workflowOrder?.transitionHistory}
            />
          </div>

          {/* Waiting Queue List */}
          <div className="border-t border-border pt-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-foreground">القادمون في طابور المعمل</span>
              <Badge variant="outline" className="text-[0.625rem] font-bold">
                {waitingQueue.length} بالانتظار
              </Badge>
            </div>
            {waitingQueue.length === 0 ? (
              <p className="text-xs text-muted-foreground py-3 text-center">لا يوجد مرضى في الانتظار حالياً.</p>
            ) : (
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {waitingQueue.map((ord) => (
                  <div
                    key={ord.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-border bg-[#F1F7FC]/60 dark:bg-muted/30 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-bold truncate block">
                        <span className="font-mono text-[#087BFF] ml-1.5">#{ord.labQueueNumber}</span>
                        {getLabDisplayPatientName(ord, clinic?.labPermissions)}
                      </span>
                      <span className="text-[0.625rem] text-muted-foreground truncate block">
                        {(ord.tests || []).map((t) => t.testName).join('، ')}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleQueueAction(ord.id, 'skip')}
                        className="h-7 px-2 text-[0.625rem] font-bold rounded-lg border-amber-500/30 text-amber-700 cursor-pointer"
                      >
                        تخطي
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleQueueAction(ord.id, 'call')}
                        className="h-7 px-2.5 text-[0.6875rem] font-bold rounded-lg bg-[#087BFF] hover:bg-[#087BFF]/90 text-white cursor-pointer"
                      >
                        نداء
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {skippedQueue.length > 0 && (
              <div className="pt-1 flex flex-wrap gap-1.5">
                {skippedQueue.map((ord) => (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => handleQueueAction(ord.id, 'requeue')}
                    className="inline-flex items-center gap-1 text-[0.625rem] font-bold px-2 py-1 rounded-lg bg-amber-500/10 text-amber-700 border border-amber-500/25 hover:bg-amber-500/20 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>إعادة #{ord.labQueueNumber} {getLabDisplayPatientName(ord, clinic?.labPermissions)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </motion.div>
      </div>

      {/* Analytics Chart + Quick Order Registration */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Daily Performance Chart + Latest Orders Table */}
        <div className="lg:col-span-12 space-y-5">
          <div className="rounded-3xl bg-white dark:bg-card border border-border p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-[#082544] dark:text-white">الأداء اليومي للتحاليل والطلبات</h3>
              <span className="text-[0.6875rem] font-bold text-muted-foreground">آخر 7 أيام مسجلة</span>
            </div>
            <LabDailyBarChart bars={dailyChartBars} />
          </div>

          <div className="rounded-3xl bg-white dark:bg-card border border-border p-5 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-black text-[#082544] dark:text-white">
                  {effectiveOrdersTab === 'today' ? `طلبات اليوم (${todayOrders.length})` : `كل الطلبات (${orders.length})`}
                </h3>
                <div className="flex items-center gap-1 bg-muted p-0.5 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setOrdersFilter('today')}
                    className={`px-2.5 py-1 rounded-lg text-[0.6875rem] font-bold transition cursor-pointer ${
                      effectiveOrdersTab === 'today'
                        ? 'bg-[#087BFF] text-white shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    اليوم ({todayOrders.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrdersFilter('all')}
                    className={`px-2.5 py-1 rounded-lg text-[0.6875rem] font-bold transition cursor-pointer ${
                      effectiveOrdersTab === 'all'
                        ? 'bg-[#087BFF] text-white shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    الكل ({orders.length})
                  </button>
                </div>
              </div>
              <Link href={`/clinic/${slug}/lab/orders`} className="text-xs font-bold text-[#087BFF] hover:underline">
                عرض كل الطلبات ←
              </Link>
            </div>

            {loading ? (
              <p className="text-xs text-muted-foreground py-8 text-center">جاري التحميل...</p>
            ) : displayedOrders.length === 0 ? (
              <p className="text-xs text-muted-foreground py-8 text-center">لا توجد طلبات مسجلة بعد.</p>
            ) : (
              <div className="space-y-2 max-h-[420px] overflow-y-auto">
                <AnimatePresence mode="popLayout">
                  {displayedOrders.slice(0, 12).map((ord) => (
                    <motion.div
                      layout
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.96 }}
                      key={ord.id}
                      className="p-3 rounded-2xl border border-border bg-[#F1F7FC]/40 dark:bg-muted/20 hover:border-[#087BFF]/40 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-black text-[#087BFF] text-xs">
                            #{ord.labQueueNumber || '-'}
                          </span>
                          <span className="font-bold text-xs text-foreground">{getLabDisplayPatientName(ord, clinic?.labPermissions)}</span>
                          <Badge variant="outline" className="text-[0.625rem]">
                            {ord.orderType === 'radiology' ? `أشعة ${ord.radiologyModality || ''}` : 'تحاليل'}
                          </Badge>
                          {isLabOrderAwaitingCheckIn(ord) ? (
                            <Badge className="bg-[#7C3AED]/15 text-[#6D28D9] dark:text-[#C4B5FD] border-0 text-[0.625rem] gap-1">
                              <Stethoscope className="w-3 h-3" />
                              طلب دكتور • لسه ماتحجزش
                            </Badge>
                          ) : (
                            <Badge className="bg-[#0D9488]/15 text-[#0D9488] border-0 text-[0.625rem]">
                              {LAB_STATUS_LABELS[ord.status] || ord.status}
                            </Badge>
                          )}
                          {effectiveOrdersTab === 'all' && ord.orderDate && (
                            <span className="text-[0.625rem] font-mono text-muted-foreground">{ord.orderDate}</span>
                          )}
                        </div>
                        <p className="text-[0.6875rem] text-muted-foreground mt-0.5 truncate">
                          {(ord.tests || []).map((t) => t.testName).join('، ')}
                          {canViewMoney
                            ? <> • الإجمالي: {ord.totalPrice} ج.م{ord.dueAmount > 0 ? ` (متبقي ${ord.dueAmount} ج.م)` : ' (مدفوع)'}</>
                            : (ord.dueAmount > 0 ? ' • غير مدفوع' : ' • مدفوع')}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {ord.dueAmount > 0 && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleCollectPayment(ord)}
                            className="h-8 text-[0.6875rem] font-bold rounded-xl border-emerald-500/40 text-emerald-700 gap-1 cursor-pointer"
                          >
                            <Wallet className="w-3 h-3" />
                            <span>تحصيل</span>
                          </Button>
                        )}
                        {isLabOrderAwaitingCheckIn(ord) ? (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => selectPatientFromRequest(ord)}
                            className="h-8 text-[0.6875rem] font-bold rounded-xl bg-[#7C3AED] hover:bg-[#7C3AED]/90 text-white gap-1 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>حجز</span>
                          </Button>
                        ) : isLabOrderPerformed(ord) ? (
                          // The result / report opens only after the lab records that the patient did it.
                          <Link href={`/clinic/${slug}/lab/${ord.orderType === 'radiology' ? 'radiology' : 'tests'}?orderId=${ord.id}`}>
                            <Button type="button" size="sm" className="h-8 text-[0.6875rem] font-bold rounded-xl bg-[#087BFF] hover:bg-[#087BFF]/90 text-white cursor-pointer">
                              {ord.orderType === 'radiology' ? 'تقرير الأشعة' : 'نتائج التحليل'}
                            </Button>
                          </Link>
                        ) : null}
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            )}
          </div>
        </div>

        {/* New Order Registration Card */}
        <Modal open={labBookingOpen} onClose={() => setLabBookingOpen(false)} size="md" mobile="fullscreen" tone="lab" dir="rtl">
        <ModalHeader icon={<Plus />} title="حجز جديد (تحليل / أشعة)" description="اختار المريض، بعدين التحاليل أو الأشعة والخصم والدفع" />
        <ModalBody>
        <form id="lab-new-booking" onSubmit={(e) => { if (labStep === 1) { e.preventDefault(); goLabStep2() } else { void handleCreateOrder(e) } }} className="space-y-4">
          <ol className="flex items-center gap-2" aria-label="خطوات الحجز">
            {[{ id: 1, label: 'المريض' }, { id: 2, label: 'الفحوصات والدفع' }].map((st, i) => (
              <li key={st.id} className="flex flex-1 items-center gap-2">
                <button
                  type="button"
                  onClick={() => st.id < labStep && setLabStep(1)}
                  className="flex items-center gap-2"
                  aria-current={labStep === st.id ? 'step' : undefined}
                >
                  <span className={`flex h-8 w-8 items-center justify-center rounded-xl text-xs font-black transition-all ${
                    labStep === st.id ? 'bg-[#087BFF] text-white shadow-md shadow-[#087BFF]/30 scale-105' : st.id < labStep ? 'bg-[#0D9488] text-white' : 'bg-muted text-muted-foreground'
                  }`}>
                    {st.id < labStep ? <CheckCircle2 className="h-4 w-4" /> : st.id}
                  </span>
                  <span className={`text-xs font-black ${labStep === st.id ? 'text-foreground' : 'text-muted-foreground'}`}>{st.label}</span>
                </button>
                {i === 0 && <span className={`h-0.5 flex-1 rounded-full ${labStep > 1 ? 'bg-[#0D9488]' : 'bg-border'}`} />}
              </li>
            ))}
          </ol>
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-muted-foreground">نوع الحجز</span>
            <div className="flex items-center gap-1 bg-muted p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setOrderType('lab')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  orderType === 'lab' ? 'bg-[#087BFF] text-white' : 'text-muted-foreground'
                }`}
              >
                تحاليل
              </button>
              <button
                type="button"
                onClick={() => setOrderType('radiology')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  orderType === 'radiology' ? 'bg-[#0D9488] text-white' : 'text-muted-foreground'
                }`}
              >
                أشعة
              </button>
            </div>
          </div>

          <div className={labStep === 1 ? 'space-y-4 motion-enter' : 'hidden'}>
          <div className="space-y-1.5 relative">
            <Label className="text-[0.6875rem] font-bold">بحث عن مريض (بالاسم / الهاتف / الكود / QR)</Label>
            <div className="relative">
              <Search className="w-4 h-4 text-muted-foreground absolute right-3 top-2.5" />
              <Input
                value={patientQuery}
                onChange={(e) => {
                  setPatientQuery(e.target.value)
                  if (selectedPatient) setSelectedPatient(null)
                }}
                placeholder="ابحث أو امسح QR كود المريض..."
                className="pr-9 h-9 text-xs"
              />
            </div>
            {patientMatches.length > 0 && !selectedPatient && (
              <div className="absolute z-20 inset-x-0 top-16 bg-card border border-border rounded-xl shadow-xl max-h-44 overflow-y-auto divide-y divide-border">
                {patientMatches.map((p, idx) => (
                  <button
                    key={p.id || idx}
                    type="button"
                    onClick={() => {
                      setSelectedPatient(p)
                      setPatientQuery(p.name)
                      setPatientMatches([])
                    }}
                    className="w-full text-right px-3 py-2 text-xs hover:bg-muted flex items-center justify-between cursor-pointer"
                  >
                    <span className="font-bold">{p.name}</span>
                    <span className="text-[0.6875rem] text-muted-foreground font-mono">
                      {p.patientCode ? `#${p.patientCode} • ` : ''}
                      {p.phone}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {!selectedPatient && doctorRequests.length > 0 && (
            <div className="rounded-2xl border border-[#7C3AED]/25 bg-[#7C3AED]/5 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[0.6875rem] font-black text-[#6D28D9] dark:text-[#C4B5FD] flex items-center gap-1.5">
                  <Stethoscope className="w-3.5 h-3.5" />
                  طلبات من الدكتور مستنية حجز ({doctorRequests.length})
                </span>
                <span className="text-[0.625rem] text-muted-foreground">ابحث بكود المريض أو اختار من هنا</span>
              </div>
              <div className="space-y-1 max-h-32 overflow-y-auto">
                {doctorRequests.slice(0, 20).map((req) => (
                  <button
                    key={req.id}
                    type="button"
                    onClick={() => selectPatientFromRequest(req)}
                    className="w-full text-right rounded-xl bg-background border border-border hover:border-[#7C3AED]/50 px-2.5 py-1.5 text-[0.6875rem] flex items-center justify-between gap-2 cursor-pointer transition"
                  >
                    <span className="font-bold truncate">
                      {getLabDisplayPatientName(req, clinic?.labPermissions)}
                      {req.patientCode ? <span className="font-mono text-muted-foreground"> • #{req.patientCode}</span> : null}
                    </span>
                    <span className="text-[0.625rem] text-muted-foreground truncate max-w-[45%]">
                      {(req.tests || []).map((t) => t.testName).join('، ')}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {selectedPatient && selectedPatientRequests.length > 0 && (
            <div className="rounded-2xl border border-[#7C3AED]/30 bg-[#7C3AED]/5 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[0.6875rem] font-black text-[#6D28D9] dark:text-[#C4B5FD] flex items-center gap-1.5">
                  <Stethoscope className="w-3.5 h-3.5" />
                  اللي طلبه الدكتور للمريض ({selectedPatientRequests.length})
                </span>
                <span className="text-[0.625rem] text-muted-foreground">شيل علامة أي تحليل مش هيتعمل النهارده</span>
              </div>
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {selectedPatientRequests.map((rxOrd) => (
                  <div key={rxOrd.id} className="rounded-xl bg-background border border-border p-2 space-y-1 text-xs">
                    <div className="flex items-center justify-between text-[0.625rem] text-muted-foreground font-mono">
                      <span>{rxOrd.orderNumber} • {rxOrd.orderDate}</span>
                      <span>{rxOrd.orderType === 'radiology' ? 'أشعة' : 'تحاليل'}</span>
                    </div>
                    {(rxOrd.tests || []).map((t, ti) => {
                      const key = `${rxOrd.id}:${ti}`
                      const checked = isRxItemChecked(rxOrd.id, ti)
                      return (
                        <div key={key} className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-1.5 cursor-pointer font-bold text-[0.6875rem]">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setCheckedRxItems((prev) => ({ ...prev, [key]: e.target.checked }))
                              }
                            />
                            <span className={checked ? '' : 'line-through text-muted-foreground'}>{t.testName}</span>
                          </label>
                          {canViewMoney && <span className="text-[0.625rem] font-mono text-[#0D9488]">{t.price} ج.م</span>}
                        </div>
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}

          {!selectedPatient && (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-[0.6875rem] font-bold">اسم المريض</Label>
                <Input value={manualName} onChange={(e) => setManualName(e.target.value)} placeholder="الاسم بالكامل" className="h-9 text-xs" />
              </div>
              <div className="space-y-1">
                <Label className="text-[0.6875rem] font-bold">رقم الهاتف</Label>
                <Input value={manualPhone} onChange={(e) => setManualPhone(e.target.value)} placeholder="010..." className="h-9 text-xs font-mono" dir="ltr" />
              </div>
            </div>
          )}

          <div className="flex justify-end pt-1">
            <Button type="button" onClick={goLabStep2} className="rounded-xl bg-[#087BFF] hover:bg-[#087BFF]/90 text-white text-xs font-black px-6 cursor-pointer">
              التالي
            </Button>
          </div>
          </div>

          <div className={labStep === 2 ? 'space-y-4 motion-enter' : 'hidden'}>
          {orderType === 'radiology' && (
            <div className="space-y-1">
              <Label className="text-[0.6875rem] font-bold">نوع الأشعة (Modality)</Label>
              <select
                value={radiologyModality}
                onChange={(e) => setRadiologyModality(e.target.value)}
                className="w-full h-9 rounded-xl border border-border bg-background px-3 text-xs font-bold"
              >
                <option value="X-Ray">أشعة عادية (X-Ray)</option>
                <option value="Ultrasound">سونار / موجات صوتية (Ultrasound)</option>
                <option value="Doppler">دوبلر ملون (Doppler)</option>
                <option value="CT">أشعة مقطعية (CT)</option>
                <option value="MRI">رنين مغناطيسي (MRI)</option>
                <option value="Echo">إيكو على القلب (Echo)</option>
                <option value="Panorama">بانوراما أسنان (Panorama)</option>
              </select>
            </div>
          )}

          {/* Registered Catalog Tests + Search */}
          {tests.some((t) => (t.category || 'lab') === orderType && t.isActive !== false) && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-[0.6875rem] font-bold">
                  {orderType === 'radiology' ? 'اختر من قائمة الأشعة المسجلة' : 'اختر من قائمة التحاليل المسجلة'}
                </Label>
                <span className="text-[0.625rem] text-muted-foreground font-mono">({filteredCatalog.length})</span>
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute right-2.5 top-2.5" />
                <Input
                  value={catalogQuery}
                  onChange={(e) => setCatalogQuery(e.target.value)}
                  placeholder={orderType === 'radiology' ? 'ابحث في الأشعة المسجلة...' : 'ابحث في التحاليل المسجلة...'}
                  className="h-8 pr-8 text-[0.6875rem]"
                />
              </div>
              <div className="grid grid-cols-1 gap-1.5 max-h-36 overflow-y-auto">
                {filteredCatalog.length === 0 ? (
                  <p className="text-[0.6875rem] text-muted-foreground text-center py-3">لا توجد نتائج مطابقة للبحث.</p>
                ) : (
                  filteredCatalog.map((t) => {
                    const active = selectedTestIds.includes(t.id)
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() =>
                          setSelectedTestIds((prev) =>
                            prev.includes(t.id) ? prev.filter((id) => id !== t.id) : [...prev, t.id],
                          )
                        }
                        className={`px-3 py-2 rounded-xl border text-xs flex items-center justify-between transition cursor-pointer ${
                          active ? 'border-[#087BFF] bg-[#087BFF]/10 font-bold shadow-xs' : 'border-border hover:bg-muted/50'
                        }`}
                      >
                        <span>{t.name}</span>
                        {canViewMoney && <span className="font-mono text-[#0D9488]">{t.price} ج.م</span>}
                      </button>
                    )
                  })
                )}
              </div>
            </div>
          )}

          {/* Quick Custom Test/Study */}
          <div className="grid grid-cols-3 gap-2">
            <div className={`${canViewMoney ? 'col-span-2' : 'col-span-3'} space-y-1`}>
              <Label className="text-[0.6875rem] font-bold">
                {orderType === 'radiology' ? 'أو اكتب اسم فحص الأشعة' : 'أو اكتب اسم التحليل مباشرة'}
              </Label>
              <Input
                value={customStudyName}
                onChange={(e) => setCustomStudyName(e.target.value)}
                placeholder={orderType === 'radiology' ? 'مثال: أشعة على الصدر' : 'مثال: صورة دم كاملة CBC'}
                className="h-9 text-xs"
              />
            </div>
            {canViewMoney && (
            <div className="space-y-1">
              <Label className="text-[0.6875rem] font-bold">السعر (ج.م)</Label>
              <Input
                type="number"
                value={customStudyPrice}
                onChange={(e) => setCustomStudyPrice(e.target.value)}
                className="h-9 text-xs font-mono"
              />
            </div>
            )}
          </div>

          {selectedTestIds.length > 0 && (
            <div className="rounded-xl bg-[#F1F7FC] dark:bg-muted/40 border border-[#087BFF]/25 px-3 py-2 flex items-center justify-between text-[0.6875rem]">
              <span className="font-bold text-[#082544] dark:text-white">
                المختار للحجز سوياً: {tests.filter((t) => selectedTestIds.includes(t.id) && (t.category || 'lab') !== 'radiology').length} تحاليل +{' '}
                {tests.filter((t) => selectedTestIds.includes(t.id) && t.category === 'radiology').length} أشعة
              </span>
              <button
                type="button"
                onClick={() => setSelectedTestIds([])}
                className="text-rose-600 font-bold hover:underline cursor-pointer"
              >
                مسح الكل
              </button>
            </div>
          )}

          {/* Discounts: per test and on the whole invoice */}
          {selectedTestIds.length > 0 && (
            <div className="rounded-2xl border border-border p-3 space-y-2">
              <p className="text-[0.6875rem] font-black text-[#082544] dark:text-white">الفاتورة والخصومات</p>
              <div className="divide-y divide-border">
                {tests.filter((t) => selectedTestIds.includes(t.id)).map((t) => {
                  const disc = Math.min(Number(t.price) || 0, Math.max(0, Number(testDiscounts[t.id]) || 0))
                  return (
                    <div key={t.id} className="flex items-center gap-2 py-1.5 text-xs">
                      <span className="min-w-0 flex-1 truncate font-bold">{t.name}</span>
                      <span className="font-mono text-muted-foreground">{t.price}</span>
                      <label className="flex items-center gap-1 text-[0.625rem] font-bold text-muted-foreground">
                        خصم
                        <Input
                          type="number"
                          min={0}
                          value={testDiscounts[t.id] || ''}
                          onChange={(e) => setTestDiscounts((prev) => ({ ...prev, [t.id]: e.target.value }))}
                          className="h-7 w-16 px-1.5 text-[0.6875rem] font-mono"
                        />
                      </label>
                      <span className="w-14 text-end font-mono font-black text-[#0D9488]">{Math.max(0, (Number(t.price) || 0) - disc)}</span>
                    </div>
                  )
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
                <span className="text-[0.6875rem] font-bold text-emerald-700 dark:text-emerald-300">خصم على الفاتورة كلها</span>
                <div className="ms-auto flex items-center gap-1.5">
                  <div className="flex rounded-lg bg-muted p-0.5">
                    {(['fixed', 'percentage'] as const).map((tp) => (
                      <button key={tp} type="button" onClick={() => setInvDiscountType(tp)} className={`h-7 rounded-md px-2 text-[0.6875rem] font-black ${invDiscountType === tp ? 'bg-emerald-600 text-white' : 'text-muted-foreground'}`}>
                        {tp === 'fixed' ? 'ج.م' : '%'}
                      </button>
                    ))}
                  </div>
                  <Input type="number" min={0} value={invDiscountValue} onChange={(e) => setInvDiscountValue(e.target.value)} className="h-8 w-20 text-xs font-mono" placeholder="0" />
                </div>
              </div>
              {(() => {
                const sel = tests.filter((t) => selectedTestIds.includes(t.id))
                const gross = sel.reduce((a, t) => a + (Number(t.price) || 0), 0) + (customStudyName.trim() ? Number(customStudyPrice) || 0 : 0)
                const afterItems = Math.max(0, gross - sel.reduce((a, t) => a + Math.min(Number(t.price) || 0, Math.max(0, Number(testDiscounts[t.id]) || 0)), 0))
                const inv = Math.max(0, Number(invDiscountValue) || 0)
                const net = Math.max(0, afterItems - (invDiscountType === 'percentage' ? afterItems * Math.min(100, inv) / 100 : Math.min(afterItems, inv)))
                return (
                  <div className="flex items-center justify-between rounded-xl bg-[#082544] px-3 py-2 text-white">
                    <span className="text-[0.6875rem] font-bold text-white/70">{gross !== net ? `قبل الخصم ${gross} ج.م` : 'الإجمالي'}</span>
                    <span className="font-mono text-sm font-black">{Math.round(net * 100) / 100} ج.م</span>
                  </div>
                )
              })()}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="flex items-center gap-1.5 cursor-pointer font-bold">
                <input type="radio" checked={paymentStatus === 'paid'} onChange={() => setPaymentStatus('paid')} />
                <span>مدفوع</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer font-bold">
                <input type="radio" checked={paymentStatus === 'unpaid'} onChange={() => setPaymentStatus('unpaid')} />
                <span>آجل / عند الاستلام</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer font-bold text-[#087BFF]">
                <input type="checkbox" checked={assignQueue} onChange={(e) => setAssignQueue(e.target.checked)} />
                <span>إصدار دور انتظار</span>
              </label>
            </div>
            <Button type="submit" disabled={creating} className="rounded-xl bg-[#087BFF] hover:bg-[#087BFF]/90 text-white text-xs font-bold px-5 cursor-pointer shadow-sm">
              {creating
                ? 'جاري التسجيل...'
                : selectedPatientRequests.length > 0 || assignQueue
                ? 'حجز وإصدار دور'
                : 'حفظ الطلب بدون دور'}
            </Button>
          </div>
          </div>
        </form>
        </ModalBody>
        </Modal>
      </div>
    </div>
  )
}
