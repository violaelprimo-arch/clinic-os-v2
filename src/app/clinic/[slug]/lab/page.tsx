'use client'

import { useCanViewMoney } from '@/lib/use-can-view-money'
import React, { use, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  Activity, AlarmClock, BarChart3, CalendarClock, CheckCircle2, ClipboardList, FlaskConical, Megaphone, Microscope, Package, RotateCcw,
  SkipForward, Stethoscope, TestTube2, Users, Wallet,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  getLabDisplayPatientName,
  isLabOrderAwaitingCheckIn,
  isLabOrderPerformed,
  isLabOrderWaitingInQueue,
  type LabOrder,
  type LabTestDefinition,
} from '@/lib/clinic-erp'
import { formatLabMinutes, labOrderTiming } from '@/lib/lab-insights'
import { publishClinicQueueSignal } from '@/lib/queueSync'
import { loadClinicProfile } from '@/lib/clinic-profile-client'
import { LabDailyBarChart, LabWorkflowStepper } from '@/components/clinic/lab/YallaLabMotion'
import {
  LabCard, LabEmpty, LabError, LabHeader, LabPill, LabSkeleton, LabStats, LabStatus, LabTabs, LabTurn,
  labButton, labTestNames, openLabBooking, useLabChanged, useLabText, type LabStat,
} from '@/components/clinic/lab/LabKit'
import { fetchLabSnapshot, labMutation, useLabOfflineReload } from '@/lib/offline/lab-offline'
import { isQueuedResponse } from '@/lib/offline/offline-fetch'

/** Usual minutes in the lab room; the ring turns amber after it. */
const ROOM_MINUTES = 10

export default function LabReceptionPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const canViewMoney = useCanViewMoney(slug)
  const [loading, setLoading] = useState(true)
  const { L, egp, money } = useLabText()
  const [failed, setFailed] = useState(false)
  const [orders, setOrders] = useState<LabOrder[]>([])
  const [clinic, setClinic] = useState<any>(null)
  const [summary, setSummary] = useState<any>({})
  const [stockAlertsCount, setStockAlertsCount] = useState(0)
  const [expiryCount, setExpiryCount] = useState(0)
  const [tests, setTests] = useState<LabTestDefinition[]>([])
  const [now, setNow] = useState(() => Date.now())
  const [elapsedSec, setElapsedSec] = useState(0)

  const [ordersFilter, setOrdersFilter] = useState<'auto' | 'today' | 'all'>('auto')
  const [queueBusy, setQueueBusy] = useState(false)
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
        setFailed(false)
        setOrders(data.orders || [])
        setSummary(data.summary || {})
        setTests(data.tests || [])
        setNow(Date.now())
      } else {
        setFailed(true)
      }
      if (invRes && invRes.ok) {
        const inv = await invRes.json().catch(() => ({}))
        const alerts: { type?: string }[] = Array.isArray(inv.alerts) ? inv.alerts : []
        const expiry = alerts.filter((a) => a.type === 'expired' || a.type === 'expiring_soon').length
        setExpiryCount(expiry)
        setStockAlertsCount(alerts.length - expiry)
      }
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }
  useLabOfflineReload(() => loadData())
  useLabChanged(() => loadData())

  useEffect(() => {
    void loadData()
  }, [slug])

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [])
  const lateOrders = useMemo(
    () => orders
      .map((order) => ({ order, timing: labOrderTiming(order, tests, now) }))
      .filter((x) => x.timing?.late)
      .sort((a, b) => a.timing!.minutesLeft - b.timing!.minutesLeft),
    [orders, tests, now],
  )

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
      return [{ label: summary?.todayDate?.slice(5) || '-', total: 0, completed: 0 }]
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
      const doneText = mode === 'complete' ? L('اتسجل إنه خلص', 'Marked as done') : L(`اتخطى رقم ${currentInRoom.labQueueNumber || ''}`, `Skipped ${currentInRoom.labQueueNumber || ''}`)
      toast.success(called ? L(`${doneText}، ودخل رقم ${called.labQueueNumber || ''}`, `${doneText}. Called ${called.labQueueNumber || ''}`) : doneText)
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
          ? L(`اتنادى رقم ${data.order?.labQueueNumber || ''} على الشاشة`, `Called ${data.order?.labQueueNumber || ''} on the screen`)
          : queueAction === 'recall'
          ? L(`اتنادى تاني رقم ${data.order?.labQueueNumber || ''}`, `Called ${data.order?.labQueueNumber || ''} again`)
          : queueAction === 'complete_sample'
          ? 'تم إتمام سحب العينة / الأشعة ودخول الحالة لقسم التنفيذ'
          : 'تم تحديث دور المعمل',
      )
      await loadData()
    } catch {
      toast.error('تعذر تنفيذ إجراء الدور')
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

  const stockAlert = stockAlertsCount > 0
  const next = waitingQueue.find((o) => o.id !== currentInRoom?.id) || null
  const nameOf = (o: LabOrder) => getLabDisplayPatientName(o, clinic?.labPermissions)
  const doneToday = todayOrders.filter((o) => ['approved', 'delivered', 'ready_for_review'].includes(o.status)).length
  const RING = 2 * Math.PI * 52
  const roomBtn = 'motion-press flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.06] text-xs font-bold text-white/90 hover:bg-white/[0.12] disabled:opacity-40'

  const stats: LabStat[] = [
    { label: L('طلبات النهارده', "Today's orders"), value: summary.todayCount || todayOrders.length, tone: 'primary', sub: L(`${doneToday} نتيجتها خلصت`, `${doneToday} with a result`), progress: todayOrders.length ? doneToday / todayOrders.length : 0 },
    { label: L('في الانتظار', 'Waiting'), value: waitingQueue.length, tone: 'amber', sub: next ? L(`الجاي رقم ${next.labQueueNumber}`, `Next is ${next.labQueueNumber}`) : L('مفيش حد مستني', 'Nobody is waiting') },
    { label: L('تحت التحليل', 'In analysis'), value: inAnalysisQueue.length, tone: 'primary', sub: L('مستنية نتيجة', 'Waiting for a result') },
    { label: L('نتائج جاهزة', 'Results ready'), value: summary.readyCount || 0, tone: 'emerald', sub: L(`${summary.completedCount || 0} اتسلمت`, `${summary.completedCount || 0} delivered`) },
    ...(canViewMoney ? [{ label: L('المحصل النهارده', 'Collected today'), value: summary.collectedRevenue || 0, unit: egp, tone: 'ink' as const, sub: L('نقدي وتحويلات', 'Cash and transfers') }] : []),
  ]

  return (
    <div className="space-y-5">
      <LabHeader icon={Microscope} title={L('لوحة المعمل', 'Lab dashboard')} hint={L('الدور اللي جوه، والمستنيين، وكل طلب وصل لفين.', 'Who is inside, who is waiting, and where every order stands.')}>
        {expiryCount > 0 && (
          <Link href={`/clinic/${slug}/lab/inventory`} className={`${labButton.outline} !border-rose-500/40 !text-rose-700 dark:!text-rose-300`}>
            <CalendarClock className="h-4 w-4" />{L(`راجع الصلاحية (${expiryCount})`, `Check expiry (${expiryCount})`)}
          </Link>
        )}
        {stockAlert && (
          <Link href={`/clinic/${slug}/lab/inventory`} className={`${labButton.outline} !border-amber-500/40 !text-amber-700 dark:!text-amber-300`}>
            <Package className="h-4 w-4" />{L(`مخزون ناقص (${stockAlertsCount})`, `Low stock (${stockAlertsCount})`)}
          </Link>
        )}
        <Link href={`/clinic/${slug}/lab/samples`} className={labButton.outline}><TestTube2 className="h-4 w-4 text-primary" />{L('العينات', 'Samples')}</Link>
        <Link href={`/clinic/${slug}/lab/tests`} className={labButton.outline}><FlaskConical className="h-4 w-4 text-primary" />{L('النتائج', 'Results')}</Link>
      </LabHeader>

      {failed && <LabError blocking={!orders.length} onRetry={() => void loadData()} />}

      <LabStats items={stats} />

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_23rem] 2xl:grid-cols-[minmax(0,1fr)_26rem]">
        {/* The room comes first on phones and beside the orders on wide screens. */}
        <aside className="space-y-5 xl:order-2">
          <section aria-label={L('جوه المعمل دلوقتي', 'In the lab now')} className="relative overflow-hidden rounded-[28px] bg-gradient-to-b from-[#0B1E45] to-[#071530] p-5 text-white shadow-xl shadow-[#071530]/25 sm:p-6">
            <div className="pointer-events-none absolute -top-24 end-[-60px] h-64 w-64 rounded-full bg-[#087CF4]/30 blur-3xl" />
            <div className="relative flex items-center justify-between">
              <h2 className="text-sm font-black text-white/90">{L('جوه المعمل دلوقتي', 'In the lab now')}</h2>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-[0.6875rem] font-black text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400 motion-safe:animate-pulse" />{L('لايف', 'Live')}
              </span>
            </div>

            {currentInRoom ? (
              <div key={currentInRoom.id} className="motion-enter relative mt-5 flex items-center gap-4">
                <div className="relative h-28 w-28 shrink-0">
                  <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
                    <circle cx="60" cy="60" r="52" stroke="rgba(255,255,255,0.08)" strokeWidth="9" fill="none" />
                    <circle cx="60" cy="60" r="52" stroke={elapsedSec > ROOM_MINUTES * 60 ? '#F59E0B' : '#02CFF3'} strokeWidth="9" strokeLinecap="round" fill="none" strokeDasharray={RING} strokeDashoffset={RING * (1 - Math.min(1, elapsedSec / (ROOM_MINUTES * 60)))} style={{ transition: 'stroke-dashoffset 1s linear, stroke 300ms ease' }} />
                  </svg>
                  <div className="absolute inset-0 grid place-items-center">
                    <span className="font-mono text-xl font-black tabular-nums" dir="ltr">{formatElapsed(elapsedSec)}</span>
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <span className="font-mono text-sm font-black text-[#02CFF3]">#{currentInRoom.labQueueNumber || '-'}</span>
                  <p className="mt-0.5 truncate text-xl font-black leading-tight">{nameOf(currentInRoom)}</p>
                  <p className="mt-1 line-clamp-2 text-xs font-semibold text-white/60">{labTestNames(currentInRoom)}</p>
                </div>
              </div>
            ) : (
              <div className="motion-enter relative mt-6 flex flex-col items-center py-4 text-center">
                <span className="grid h-14 w-14 place-items-center rounded-2xl bg-white/[0.07]"><TestTube2 className="h-7 w-7 text-white/60" /></span>
                <p className="mt-3 text-sm font-black">{L('غرفة المعمل فاضية', 'The lab room is free')}</p>
                <p className="mt-0.5 text-xs text-white/55">{next ? L('جاهزة تستقبل الدور الجاي', 'Ready for the next patient') : L('مفيش حد في الانتظار', 'Nobody is waiting')}</p>
              </div>
            )}

            <div className="relative mt-5 space-y-2.5">
              {currentInRoom ? (
                <>
                  <button type="button" disabled={queueBusy} onClick={() => void handleFinishAndCallNext('complete')} className="motion-press flex h-14 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-white text-base font-black text-[#071530] shadow-lg shadow-black/20 hover:bg-white/90 disabled:opacity-50">
                    <CheckCircle2 className="h-5 w-5" />
                    {next ? L(`تم، ودخّل رقم ${next.labQueueNumber}`, `Done, call ${next.labQueueNumber}`) : currentInRoom.orderType === 'radiology' ? L('تمت الأشعة', 'Scan done') : L('تم سحب العينة', 'Sample taken')}
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" disabled={queueBusy} onClick={() => handleQueueAction(currentInRoom.id, 'recall')} className={roomBtn}><RotateCcw className="h-4 w-4" />{L('نداء تاني', 'Recall')}</button>
                    <button type="button" disabled={queueBusy} onClick={() => void handleFinishAndCallNext('skip')} className={roomBtn}><SkipForward className="h-4 w-4 rtl:rotate-180" />{L('تخطي', 'Skip')}</button>
                  </div>
                </>
              ) : next ? (
                <button type="button" disabled={queueBusy} onClick={() => handleQueueAction(next.id, 'call')} className="motion-press flex h-14 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#087CF4] to-[#0A6FE6] text-base font-black text-white shadow-lg shadow-[#087CF4]/30 hover:brightness-110 disabled:opacity-50">
                  <Megaphone className="h-5 w-5" />{L(`دخّل رقم ${next.labQueueNumber}`, `Call in ${next.labQueueNumber}`)}
                </button>
              ) : null}
            </div>
          </section>

          <LabCard icon={Users} title={L('الجاي في الدور', 'Up next')} action={<LabPill className="bg-secondary text-foreground">{waitingQueue.length}</LabPill>} bodyClass="p-3">
            {waitingQueue.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">{L('مفيش حد مستني دلوقتي.', 'Nobody is waiting right now.')}</p>
            ) : (
              <ul className="max-h-80 space-y-1.5 overflow-y-auto">
                {waitingQueue.map((o, i) => (
                  <li key={o.id} className="flex items-center gap-3 rounded-2xl p-2 hover:bg-secondary/50">
                    <LabTurn order={o} active={i === 0} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-black">{nameOf(o)}</p>
                      <p className="truncate text-xs text-muted-foreground">{labTestNames(o)}</p>
                    </div>
                    <button type="button" title={L('تخطي', 'Skip')} aria-label={L(`تخطي رقم ${o.labQueueNumber}`, `Skip ${o.labQueueNumber}`)} onClick={() => handleQueueAction(o.id, 'skip')} className="grid h-10 w-9 cursor-pointer place-items-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-foreground"><SkipForward className="h-4 w-4 rtl:rotate-180" /></button>
                    <button type="button" onClick={() => handleQueueAction(o.id, 'call')} className={`${labButton.soft} h-10`}>{L('نداء', 'Call')}</button>
                  </li>
                ))}
              </ul>
            )}
            {skippedQueue.length > 0 && (
              <div className="mt-2 border-t border-border/70 px-2 pt-3">
                <p className="mb-2 text-xs font-black text-muted-foreground">{L('فاتهم الدور', 'Missed their turn')}</p>
                <div className="flex flex-wrap gap-1.5">
                  {skippedQueue.map((o) => (
                    <button key={o.id} type="button" onClick={() => handleQueueAction(o.id, 'requeue')} className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-2.5 text-xs font-bold text-amber-700 hover:bg-amber-500/20 dark:text-amber-300">
                      <RotateCcw className="h-3.5 w-3.5" />{L(`رجّع ${o.labQueueNumber} ${nameOf(o)}`, `Return ${o.labQueueNumber} ${nameOf(o)}`)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </LabCard>
        </aside>

        <div className="min-w-0 space-y-5 xl:order-1">
          {lateOrders.length > 0 && (
            <LabCard icon={AlarmClock} title={L(`نتائج متأخرة عن ميعادها (${lateOrders.length})`, `Results past their time (${lateOrders.length})`)} bodyClass="p-3">
              <ul className="grid max-h-60 gap-2 overflow-y-auto md:grid-cols-2">
                {lateOrders.map(({ order: o, timing }) => (
                  <li key={o.id} className="flex items-center gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/5 p-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-black">{nameOf(o)}</p>
                      <p className="truncate text-xs text-muted-foreground"><b className="text-rose-700 dark:text-rose-300">{L(`متأخرة ${formatLabMinutes(timing!.minutesLeft, true)}`, `${formatLabMinutes(timing!.minutesLeft, false)} late`)}</b> • {labTestNames(o)}{o.referral && !o.referral.receivedAt ? ` • ${o.referral.partnerName}` : ''}</p>
                    </div>
                    <Link href={`/clinic/${slug}/lab/${o.orderType === 'radiology' ? 'radiology' : 'tests'}?orderId=${o.id}`} className={`${labButton.soft} h-10`}>{L('النتيجة', 'Result')}</Link>
                  </li>
                ))}
              </ul>
            </LabCard>
          )}

          {doctorRequests.length > 0 && (
            <LabCard icon={Stethoscope} title={L(`طلبات من الدكتور مستنية حجز (${doctorRequests.length})`, `Doctor's requests waiting for booking (${doctorRequests.length})`)} bodyClass="p-3">
              <ul className="grid max-h-60 gap-2 overflow-y-auto md:grid-cols-2">
                {doctorRequests.map((o) => (
                  <li key={o.id} className="flex items-center gap-3 rounded-2xl border border-border/70 p-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-black">{nameOf(o)}{o.patientCode && <span className="ms-1.5 text-xs font-bold text-muted-foreground">#{o.patientCode}</span>}</p>
                      <p className="truncate text-xs text-muted-foreground">{labTestNames(o)}</p>
                    </div>
                    <button type="button" onClick={() => openLabBooking(o)} className={labButton.primary}>{L('حجز', 'Book')}</button>
                  </li>
                ))}
              </ul>
            </LabCard>
          )}

          <LabCard
            icon={ClipboardList}
            title={L('الطلبات', 'Orders')}
            bodyClass=""
            action={
              <div className="flex flex-wrap items-center gap-2">
                <LabTabs label={L('عرض الطلبات', 'Show orders')} value={effectiveOrdersTab} onChange={setOrdersFilter} options={[{ id: 'today', label: L('النهارده', 'Today'), count: todayOrders.length }, { id: 'all', label: L('الكل', 'All'), count: orders.length }]} />
                <Link href={`/clinic/${slug}/lab/orders`} className="px-2 text-xs font-black text-primary hover:underline">{L('كل التفاصيل', 'Full list')}</Link>
              </div>
            }
          >
            {loading ? <LabSkeleton /> : displayedOrders.length === 0 ? (
              <LabEmpty icon={ClipboardList} title={L('لسه مفيش طلبات', 'No orders yet')} hint={L('أول ما تحجز تحليل أو أشعة هيظهر هنا.', 'A booked test or scan shows up here.')} action={<button type="button" onClick={() => openLabBooking()} className={labButton.primary}>{L('حجز جديد', 'New booking')}</button>} />
            ) : (
              <ul className="divide-y divide-border/60">
                {displayedOrders.slice(0, 12).map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center gap-3 px-4 py-3 transition-colors hover:bg-secondary/30 sm:px-5">
                    <LabTurn order={o} active={o.id === currentInRoom?.id} />
                    <div className="min-w-0 flex-1 basis-48">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-black">
                        <span className="truncate">{nameOf(o)}</span>
                        <LabStatus order={o} />
                      </p>
                      <p className="mt-1 truncate text-xs text-muted-foreground">
                        {o.orderType === 'radiology' ? `${L('أشعة', 'Radiology')} ${o.radiologyModality || ''}: ` : ''}{labTestNames(o)}
                        {effectiveOrdersTab === 'all' && o.orderDate ? ` • ${o.orderDate}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {canViewMoney && <span className="text-xs font-black tabular-nums">{money(o.totalPrice)}</span>}
                      {o.dueAmount > 0 ? (
                        <button type="button" onClick={() => handleCollectPayment(o)} className={`${labButton.outline} !text-emerald-700 dark:!text-emerald-300`}>
                          <Wallet className="h-3.5 w-3.5" />{canViewMoney && o.dueAmount !== o.totalPrice ? L(`تحصيل ${o.dueAmount}`, `Collect ${o.dueAmount}`) : L('تحصيل', 'Collect')}
                        </button>
                      ) : <LabPill className="bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">{L('مدفوع', 'Paid')}</LabPill>}
                      {isLabOrderAwaitingCheckIn(o) ? (
                        <button type="button" onClick={() => openLabBooking(o)} className={labButton.primary}>{L('حجز', 'Book')}</button>
                      ) : isLabOrderPerformed(o) ? (
                        // The result opens only after the lab records that the patient did it.
                        <Link href={`/clinic/${slug}/lab/${o.orderType === 'radiology' ? 'radiology' : 'tests'}?orderId=${o.id}`} className={`${labButton.soft} h-10`}>
                          {o.orderType === 'radiology' ? L('التقرير', 'Report') : L('النتيجة', 'Result')}
                        </Link>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </LabCard>

          <div className="grid gap-5 2xl:grid-cols-2">
            <LabCard icon={Activity} title={L('الطلب وصل لفين', 'Order progress')} action={workflowOrder && <span className="truncate text-xs font-bold text-muted-foreground">{nameOf(workflowOrder)}</span>}>
              <LabWorkflowStepper status={workflowOrder?.status} history={workflowOrder?.transitionHistory} />
            </LabCard>
            <LabCard icon={BarChart3} title={L('آخر 7 أيام شغل', 'Last 7 working days')}>
              <LabDailyBarChart bars={dailyChartBars} />
            </LabCard>
          </div>
        </div>
      </div>
    </div>
  )
}
