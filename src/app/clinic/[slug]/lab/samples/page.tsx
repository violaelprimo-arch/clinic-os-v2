'use client'

import React, { use, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlarmClock, ArrowRight, Printer, Send, TestTube2 } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { toast } from 'sonner'
import { getLabDisplayPatientName, isLabOrderAwaitingCheckIn, LAB_STATUS_LABELS, LAB_STATUS_LABELS_EN, normalizeLabPermissions, type LabOrder, type LabResultRecord, type LabTestDefinition } from '@/lib/clinic-erp'
import { BarcodeSvg, generateCodeSvgMarkup } from '@/components/clinic/lab/BarcodeSvg'
import { loadClinicProfile } from '@/lib/clinic-profile-client'
import { printHtmlViaIframe } from '@/lib/printService'
import { LabWorkflowStepper } from '@/components/clinic/lab/YallaLabMotion'
import {
  LabCard, LabEmpty, LabError, LabHeader, LabPill, LabSearch, LabSkeleton, LabStatus, LabTable, LabTabs, LabTurn,
  labButton, labTestNames, openLabBooking, useLabChanged, useLabText,
} from '@/components/clinic/lab/LabKit'
import { LabReferModal, LabReferralStrip } from '@/components/clinic/lab/LabPartners'
import { averageLabTurnaround, formatLabMinutes, labOrderTiming, type LabPartner } from '@/lib/lab-insights'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'
import { useCanViewMoney } from '@/lib/use-can-view-money'
import { labDisplayName, normalizeLabSettings } from '@/lib/lab-settings'
import { fetchLabSnapshot, labMutation, useLabOfflineReload } from '@/lib/offline/lab-offline'
import { isQueuedResponse } from '@/lib/offline/offline-fetch'

const NEXT_STAGE: Record<string, { toStatus: string; ar: string; en: string; navigateToEditor?: boolean } | undefined> = {
  requested: { toStatus: 'sample_collected', ar: 'اسحب العينة', en: 'Take sample' },
  awaiting_sample: { toStatus: 'sample_collected', ar: 'اسحب العينة', en: 'Take sample' },
  sample_collected: { toStatus: 'in_analysis', ar: 'ابدأ التحليل', en: 'Start analysis', navigateToEditor: true },
  in_analysis: { toStatus: 'ready_for_review', ar: 'اكتب النتيجة', en: 'Enter result', navigateToEditor: true },
  ready_for_review: { toStatus: 'approved', ar: 'راجع واعتمد', en: 'Review and approve', navigateToEditor: true },
  approved: { toStatus: 'delivered', ar: 'تم التسليم', en: 'Mark delivered' },
}

const STAGES = [
  { id: 'all', ar: 'الكل', en: 'All', statuses: [] as string[] },
  { id: 'waiting', ar: 'مستني السحب', en: 'To collect', statuses: ['requested', 'awaiting_sample', 'skipped', 'no_show'] },
  { id: 'collected', ar: 'اتسحبت', en: 'Collected', statuses: ['sample_collected'] },
  { id: 'analysis', ar: 'تحت التحليل', en: 'In analysis', statuses: ['in_analysis'] },
  { id: 'review', ar: 'محتاجة اعتماد', en: 'To approve', statuses: ['ready_for_review'] },
  { id: 'late', ar: 'متأخرة', en: 'Late', statuses: [] as string[] },
  { id: 'approved', ar: 'جاهزة للتسليم', en: 'Ready to hand over', statuses: ['approved'] },
  { id: 'delivered', ar: 'اتسلمت', en: 'Delivered', statuses: ['delivered'] },
] as const
type StageId = (typeof STAGES)[number]['id']

export default function LabSamplesWorkflowPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const router = useRouter()
  const { L, isRtl } = useLabText()
  const [failed, setFailed] = useState(false)
  const [stage, setStage] = useState<StageId>('all')
  const canViewMoney = useCanViewMoney(slug)
  const [orders, setOrders] = useState<LabOrder[]>([])
  const [tests, setTests] = useState<LabTestDefinition[]>([])
  const [results, setResults] = useState<LabResultRecord[]>([])
  const [partners, setPartners] = useState<LabPartner[]>([])
  const [referOrder, setReferOrder] = useState<LabOrder | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [clinic, setClinic] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [selectedOrder, setSelectedOrder] = useState<LabOrder | null>(null)
  const [checkedIds, setCheckedIds] = useState<string[]>([])
  const [transitioning, setTransitioning] = useState(false)
  const [labelMode, setLabelMode] = useState<'name_and_code' | 'code_only'>('name_and_code')
  const [stickerSize, setStickerSize] = useState<'thermal80' | 'label50x30'>('thermal80')
  const reduceMotion = useReducedMotion()
  // Rows that were just handed over: they get the strike + slide-down motion once.
  const [justDelivered, setJustDelivered] = useState<string[]>([])

  // The owner's sticker settings are the starting choice on this screen.
  useEffect(() => {
    if (!clinic) return
    const saved = normalizeLabSettings(clinic.labSettings)
    setStickerSize(saved.stickerSize)
    setLabelMode(saved.stickerShowName ? 'name_and_code' : 'code_only')
  }, [clinic?.labSettings?.stickerSize, clinic?.labSettings?.stickerShowName])

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [])

  const loadOrders = async () => {
    try {
      const [res, prof] = await Promise.all([
        fetchLabSnapshot(slug, `/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store' }),
        loadClinicProfile(slug).catch(() => null),
      ])
      if (prof) setClinic(prof)
      const data = await res.json().catch(() => ({}))
      setFailed(!res.ok)
      if (res.ok) {
        // A doctor's request is not a sample until the lab books the patient in.
        const list = ((data.orders || []) as LabOrder[]).filter((o) => !isLabOrderAwaitingCheckIn(o))
        setOrders(list)
        setTests(data.tests || [])
        setResults(data.results || [])
        setPartners(data.partners || [])
        setNow(Date.now())
        if (!selectedOrder && list[0]) setSelectedOrder(list[0])
        else if (selectedOrder) {
          const updated = list.find((o) => o.id === selectedOrder.id)
          if (updated) setSelectedOrder(updated)
        }
      }
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }
  useLabOfflineReload(() => loadOrders())
  useLabChanged(() => loadOrders())

  useEffect(() => {
    void loadOrders()
  }, [slug])

  const timings = useMemo(() => new Map(orders.map((o) => [o.id, labOrderTiming(o, tests, now)])), [orders, tests, now])
  const lateCount = orders.filter((o) => timings.get(o.id)?.late).length
  const averageMinutes = useMemo(() => averageLabTurnaround(orders, results), [orders, results])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const statuses: readonly string[] = STAGES.find((x) => x.id === stage)?.statuses || []
    const inStage = stage === 'late' ? orders.filter((o) => timings.get(o.id)?.late) : statuses.length ? orders.filter((o) => statuses.includes(o.status)) : orders
    const base = q
      ? inStage.filter((o) =>
          `${o.orderNumber || ''} ${o.patientName || ''} ${o.patientCode || ''}`.toLowerCase().includes(q),
        )
      : inStage
    // Handed-over results sink to the bottom; the rest keep the server order (newest first).
    return base
      .map((o, i) => ({ o, i }))
      .sort((a, b) => Number(a.o.status === 'delivered') - Number(b.o.status === 'delivered') || a.i - b.i)
      .map(({ o }) => o)
  }, [orders, query, stage, timings])

  const handleTransition = async (orderId: string, toStatus: string) => {
    setTransitioning(true)
    try {
      const res = await labMutation(slug, { action: 'transition_order', orderId, toStatus })
      if (isQueuedResponse(res)) { await loadOrders(); return }
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return toast.error(data.error || 'تعذر تحديث المرحلة')
      toast.success(L(`الحالة بقت: ${LAB_STATUS_LABELS[toStatus as keyof typeof LAB_STATUS_LABELS] || toStatus}`, `Status is now: ${LAB_STATUS_LABELS_EN[toStatus as keyof typeof LAB_STATUS_LABELS_EN] || toStatus}`))
      if (toStatus === 'delivered') {
        setJustDelivered((prev) => [...prev, orderId])
        // Update the row in place first so it slides down without waiting for the reload.
        setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status: 'delivered' } : o)))
        window.setTimeout(() => void loadOrders(), 900)
        return
      }
      await loadOrders()
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    } finally {
      setTransitioning(false)
    }
  }

  const handleStageAction = async (ord: LabOrder) => {
    const next = NEXT_STAGE[ord.status]
    if (!next) return
    const targetSection = ord.orderType === 'radiology' ? 'radiology' : 'tests'
    if (ord.status === 'sample_collected') {
      await handleTransition(ord.id, 'in_analysis')
      router.push(`/clinic/${slug}/lab/${targetSection}?orderId=${encodeURIComponent(ord.id)}`)
      return
    }
    if (next.navigateToEditor) {
      router.push(`/clinic/${slug}/lab/${targetSection}?orderId=${encodeURIComponent(ord.id)}`)
      return
    }
    await handleTransition(ord.id, next.toStatus)
  }

  const labelOrders = useMemo(() => {
    if (checkedIds.length > 0) return orders.filter((o) => checkedIds.includes(o.id))
    return selectedOrder ? [selectedOrder] : orders.slice(0, 2)
  }, [checkedIds, orders, selectedOrder])

  const stickerItems = useMemo(() => {
    const items: Array<{
      key: string
      order: LabOrder
      testName: string
      sampleType: string
    }> = []
    for (const ord of labelOrders) {
      const tests = Array.isArray(ord.tests) && ord.tests.length > 0 ? ord.tests : []
      if (tests.length === 0) {
        items.push({
          key: ord.id,
          order: ord,
          testName: ord.orderType === 'radiology' ? 'أشعة' : 'تحليل',
          sampleType: ord.orderType === 'radiology' ? 'أشعة' : 'عينة',
        })
      } else {
        tests.forEach((t, idx) => {
          items.push({
            key: `${ord.id}-${t.testId || idx}`,
            order: ord,
            testName: t.testName || 'فحص',
            sampleType: t.sampleType || (ord.orderType === 'radiology' ? 'أشعة' : 'عينة'),
          })
        })
      }
    }
    return items
  }, [labelOrders])

  const handlePrintStickers = async () => {
    if (stickerItems.length === 0) return toast.error('لا توجد ملصقات للطباعة')
    const canShowName = normalizeLabPermissions(clinic?.labPermissions).showPatientName
    const showNameOnSticker = canShowName && labelMode === 'name_and_code'
    const codeMode: 'qr' | 'barcode' = clinic?.patientCodeType === 'barcode' ? 'barcode' : 'qr'
    const isThermal80 = stickerSize === 'thermal80'

    const esc = (s: string) =>
      String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')

    const clinicLabel = esc(labDisplayName(clinic) || 'Yalla Lab')
    const stickersHtml = (
      await Promise.all(
        stickerItems.map(async (item) => {
          const ord = item.order
          const codeVal = ord.patientCode || ord.orderNumber
          const svg = await generateCodeSvgMarkup(
            codeVal,
            codeMode,
            isThermal80 ? (codeMode === 'qr' ? 84 : 76) : codeMode === 'qr' ? 68 : 64,
          )
          return `
            <div class="sticker">
              <div class="hdr">
                <span class="clinic">${clinicLabel}</span>
                <span class="ord">${esc(ord.orderNumber)}</span>
              </div>
              <div class="body">
                <div class="info">
                  <div class="test">${esc(item.testName)}</div>
                  ${showNameOnSticker ? `<div class="name">${esc(ord.patientName)}</div>` : ''}
                  <div class="row">
                    <span class="code">#${esc(codeVal)}</span>
                    <span class="meta">${esc(item.sampleType)} • ${esc(ord.orderDate)}</span>
                  </div>
                </div>
                <div class="code-box">${svg}</div>
              </div>
            </div>
          `
        }),
      )
    ).join('')

    const pageCss = isThermal80
      ? `
  @page { size: 80mm 38mm; margin: 0; }
  html, body { width: 80mm; height: 38mm; margin: 0; padding: 0; background: #ffffff; font-family: 'Cairo', Tahoma, Arial, sans-serif; color: #000000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .sticker {
    width: 74mm;
    height: 34mm;
    margin: 2mm auto;
    border: 1.5px solid #000000;
    border-radius: 2.5mm;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    page-break-after: always;
    break-after: page;
  }
  .sticker:last-child { page-break-after: auto; break-after: auto; }
  .hdr {
    background: #000000;
    color: #ffffff;
    padding: 1mm 2.5mm;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 7.5pt;
    font-weight: 900;
  }
  .ord { font-family: monospace; font-size: 8.5pt; letter-spacing: 0.4px; }
  .clinic { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 44mm; }
  .body {
    flex: 1;
    padding: 1.5mm 2.5mm;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 2mm;
  }
  .test { font-weight: 900; font-size: 9.5pt; color: #000000; line-height: 1.2; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .name { font-weight: 800; font-size: 8.5pt; color: #000000; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 0.6mm; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 1.5mm; margin-top: 0.8mm; }
  .code { font-family: monospace; font-weight: 900; font-size: 9pt; border: 1px solid #000; padding: 0.2mm 1.5mm; border-radius: 1mm; }
  .meta { font-size: 7pt; font-weight: 700; color: #1e293b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .code-box { border: 1px solid #cbd5e1; padding: 0.8mm; border-radius: 1.5mm; }
  .code-box svg { display: block; max-width: 20mm; max-height: 20mm; }
`
      : `
  @page { size: 50mm 30mm; margin: 0; }
  html, body { width: 50mm; height: 30mm; margin: 0; padding: 0; background: #ffffff; font-family: 'Cairo', Tahoma, Arial, sans-serif; color: #000000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .sticker {
    width: 48mm;
    height: 28mm;
    margin: 1mm auto;
    border: 1px solid #000000;
    border-radius: 2mm;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    page-break-after: always;
    break-after: page;
  }
  .sticker:last-child { page-break-after: auto; break-after: auto; }
  .hdr {
    background: #000000;
    color: #ffffff;
    padding: 0.7mm 2mm;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 6.5pt;
    font-weight: 900;
  }
  .ord { font-family: monospace; font-size: 7pt; }
  .clinic { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 26mm; }
  .body {
    flex: 1;
    padding: 1mm 2mm;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1.5mm;
  }
  .test { font-weight: 900; font-size: 7.8pt; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .name { font-weight: 800; font-size: 7.2pt; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 0.3mm; }
  .row { display: flex; flex-direction: column; gap: 0.3mm; margin-top: 0.4mm; }
  .code { font-family: monospace; font-weight: 900; font-size: 7.5pt; }
  .meta { font-size: 6pt; color: #334155; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .code-box svg { display: block; max-width: 16mm; max-height: 16mm; }
`

    const html = `<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
<meta charset="utf-8" />
<title></title>
<style>
  * { box-sizing: border-box; }
  .info { min-width: 0; flex: 1; line-height: 1.25; }
  .code-box { flex-shrink: 0; display: flex; align-items: center; justify-content: center; background: #fff; }
  ${pageCss}
</style>
</head>
<body>${stickersHtml}</body>
</html>`
    printHtmlViaIframe(html)
  }

  const canShowName = normalizeLabPermissions(clinic?.labPermissions).showPatientName
  const nameOf = (o: LabOrder) => getLabDisplayPatientName(o, clinic?.labPermissions)
  const timingPill = (o: LabOrder) => {
    const t = timings.get(o.id)
    if (!t) return null
    const time = formatLabMinutes(t.minutesLeft, isRtl)
    return (
      <LabPill className={t.late ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300' : t.minutesLeft <= 30 ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300' : 'bg-secondary text-muted-foreground'}>
        <AlarmClock className="h-3 w-3" />{t.late ? L(`متأخرة ${time}`, `${time} late`) : L(`فاضل ${time}`, `${time} left`)}
      </LabPill>
    )
  }
  const canRefer = isClinicFeatureEnabled(clinic, 'labExternal')
  const nextOf = selectedOrder ? NEXT_STAGE[selectedOrder.status] : undefined
  const allChecked = filtered.length > 0 && filtered.every((o) => checkedIds.includes(o.id))

  return (
    <div className="space-y-5">
      <LabHeader icon={TestTube2} title={L('العينات ومراحل التنفيذ', 'Samples and progress')} hint={L('تابع كل عينة من السحب لحد ما النتيجة تتسلم.', 'Follow every sample from collection to delivery.')}>
        <button type="button" onClick={() => void handlePrintStickers()} disabled={!stickerItems.length} className={labButton.primary}>
          <Printer className="h-4 w-4" />{L(`طباعة الملصقات (${stickerItems.length})`, `Print labels (${stickerItems.length})`)}
        </button>
      </LabHeader>
      {failed && <LabError blocking={!orders.length} onRetry={() => void loadOrders()} />}

      {selectedOrder && (
        <LabCard>
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <LabTurn order={selectedOrder} active />
              <div className="min-w-0">
                <h2 className="truncate text-base font-black">{nameOf(selectedOrder)}</h2>
                <p className="truncate text-xs text-muted-foreground"><span dir="ltr">{selectedOrder.orderNumber}</span> • {labTestNames(selectedOrder)}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
            {timingPill(selectedOrder)}
            {canRefer && !selectedOrder.referral && ['sample_collected', 'in_analysis', 'ready_for_review'].includes(selectedOrder.status) && (
              <button type="button" onClick={() => setReferOrder(selectedOrder)} className={`${labButton.outline} h-11`}><Send className="h-4 w-4 text-primary rtl:-scale-x-100" />{L('ابعتها لمعمل خارجي', 'Send to outside lab')}</button>
            )}
            {nextOf && (
              <button type="button" disabled={transitioning} onClick={() => void handleStageAction(selectedOrder)} className={`${labButton.primary} h-11 px-5`}>
                {isRtl ? nextOf.ar : nextOf.en}<ArrowRight className="h-4 w-4 rtl:rotate-180" />
              </button>
            )}
            </div>
          </div>
          <LabWorkflowStepper status={selectedOrder.status} history={selectedOrder.transitionHistory} />
          <LabReferralStrip slug={slug} order={selectedOrder} onEdit={() => setReferOrder(selectedOrder)} onDone={loadOrders} />
        </LabCard>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <LabCard bodyClass="">
          <div className="space-y-3 border-b border-border/70 p-4">
            <LabTabs
              label={L('مرحلة العينة', 'Sample stage')}
              value={stage}
              onChange={setStage}
              options={STAGES.map((x) => ({
                id: x.id,
                label: isRtl ? x.ar : x.en,
                count: x.id === 'late' ? lateCount : x.statuses.length ? orders.filter((o) => (x.statuses as readonly string[]).includes(o.status)).length : orders.length,
              }))}
            />
            <LabSearch value={query} onChange={setQuery} placeholder={L('ابحث برقم الطلب أو المريض', 'Search order or patient')} className="sm:w-80" />
            {averageMinutes !== null && <p className="text-xs font-bold text-muted-foreground">{L(`متوسط وقت النتيجة من السحب للاعتماد: ${formatLabMinutes(averageMinutes, true)}`, `Average time from sample to approval: ${formatLabMinutes(averageMinutes, false)}`)}</p>}
          </div>
          {loading ? <LabSkeleton /> : filtered.length === 0 ? (
            <LabEmpty icon={TestTube2} title={L('مفيش عينات هنا', 'No samples here')} hint={stage === 'all' && !query ? L('العينة بتظهر بعد حجز المريض.', 'A sample appears after the patient is booked.') : L('جرّب مرحلة تانية أو غيّر البحث.', 'Try another stage or change the search.')} action={stage === 'all' && !query ? <button type="button" onClick={() => openLabBooking()} className={labButton.primary}>{L('حجز جديد', 'New booking')}</button> : undefined} />
          ) : (
            <>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 px-5 text-xs font-bold text-muted-foreground">
                <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={allChecked} onChange={() => setCheckedIds(allChecked ? [] : filtered.map((o) => o.id))} />
                {checkedIds.length ? L(`${checkedIds.length} متحددين لطباعة الملصقات`, `${checkedIds.length} picked for labels`) : L('حدد الكل لطباعة الملصقات', 'Pick all for labels')}
              </label>
              <LabTable minWidth="42rem" head={[{ label: '' }, { label: L('الطلب', 'Order') }, { label: L('المريض', 'Patient') }, { label: L('العينة', 'Sample') }, { label: L('الحالة', 'Status') }, { label: L('الخطوة الجاية', 'Next step'), align: 'end' }]}>
                <AnimatePresence initial={false}>
                  {filtered.map((ord) => {
                    const checked = checkedIds.includes(ord.id)
                    const next = NEXT_STAGE[ord.status]
                    const delivered = ord.status === 'delivered'
                    const animateStrike = delivered && justDelivered.includes(ord.id) && !reduceMotion
                    return (
                      <motion.tr
                        key={ord.id}
                        layout={reduceMotion ? false : 'position'}
                        transition={{ layout: { type: 'spring', stiffness: 170, damping: 24 }, duration: 0.3 }}
                        initial={false}
                        animate={{ opacity: delivered ? 0.65 : 1 }}
                        onClick={() => setSelectedOrder(ord)}
                        className={`cursor-pointer transition-colors ${selectedOrder?.id === ord.id ? 'bg-primary/[0.07]' : 'hover:bg-secondary/40'}`}
                      >
                        <td className="w-10 py-3 ps-5" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            className="h-4 w-4 cursor-pointer accent-[var(--primary)]"
                            aria-label={L(`تحديد ${ord.orderNumber}`, `Pick ${ord.orderNumber}`)}
                            checked={checked}
                            onChange={() => setCheckedIds((prev) => checked ? prev.filter((id) => id !== ord.id) : [...prev, ord.id])}
                          />
                        </td>
                        <td className={`px-3 py-3 font-mono font-black ${delivered ? 'text-muted-foreground line-through' : 'text-primary'}`}><span dir="ltr">{ord.orderNumber}</span></td>
                        <td className="px-3 py-3 text-sm font-black">
                          <span className="relative inline-block">
                            <span className={delivered ? `text-muted-foreground ${animateStrike ? '' : 'line-through decoration-emerald-600/70 decoration-2'}` : ''}>{nameOf(ord)}</span>
                            {animateStrike && (
                              <motion.span
                                aria-hidden
                                initial={{ scaleX: 0 }}
                                animate={{ scaleX: 1 }}
                                transition={{ duration: 0.45, ease: 'easeOut' }}
                                style={{ originX: isRtl ? 1 : 0 }}
                                className="absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 rounded-full bg-emerald-600/80"
                              />
                            )}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-muted-foreground">{(ord.tests || [])[0]?.sampleType || (ord.orderType === 'radiology' ? L('أشعة', 'Radiology') : L('دم', 'Blood'))}</td>
                        <td className="px-3 py-3"><span className="flex flex-wrap items-center gap-1.5"><LabStatus order={ord} />{timingPill(ord)}{ord.referral && !ord.referral.receivedAt && <LabPill className="bg-primary/10 text-primary">{ord.referral.partnerName}</LabPill>}</span></td>
                        <td className="py-3 pe-5 ps-3 text-end" onClick={(e) => e.stopPropagation()}>
                          {next ? (
                            <button type="button" disabled={transitioning} onClick={() => void handleStageAction(ord)} className={labButton.soft}>{isRtl ? next.ar : next.en}</button>
                          ) : delivered ? <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">{L('خلصت', 'Finished')}</span> : null}
                        </td>
                      </motion.tr>
                    )
                  })}
                </AnimatePresence>
              </LabTable>
            </>
          )}
        </LabCard>

        <LabCard icon={Printer} title={L('ملصقات العينات', 'Sample labels')}>
          <div className="space-y-3">
            <LabTabs label={L('مقاس الملصق', 'Label size')} value={stickerSize} onChange={setStickerSize} options={[{ id: 'thermal80', label: L('حراري 80 مم', 'Thermal 80 mm') }, { id: 'label50x30', label: L('ملصق 50×30', 'Label 50×30') }]} />
            {canShowName ? (
              <LabTabs label={L('بيانات الملصق', 'Label data')} value={labelMode} onChange={setLabelMode} options={[{ id: 'name_and_code', label: L('الاسم والكود', 'Name and code') }, { id: 'code_only', label: L('الكود بس', 'Code only') }]} />
            ) : (
              <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-800 dark:text-amber-200">{L('العيادة مخفية اسم المريض، فالملصق بالكود بس.', 'The clinic hides patient names, so labels show the code only.')}</p>
            )}
            <p className="text-xs text-muted-foreground">{L('حدد أكتر من طلب من الجدول علشان تطبعهم مرة واحدة.', 'Tick several orders in the table to print them together.')}</p>
            <div className="max-h-[28rem] space-y-2 overflow-y-auto">
              {stickerItems.map((item) => {
                const ord = item.order
                const codeVal = ord.patientCode || ord.orderNumber
                return (
                  <div key={item.key} className="flex items-center justify-between gap-2 rounded-2xl border border-dashed border-border bg-white p-3 text-[#0B1E45]">
                    <div className="min-w-0 text-xs">
                      <p className="font-mono text-[0.6875rem] font-black" dir="ltr">{ord.orderNumber}</p>
                      <p className="truncate font-black">{item.testName}</p>
                      {canShowName && labelMode === 'name_and_code' && <p className="truncate text-[0.6875rem] font-bold">{ord.patientName}</p>}
                      <p className="truncate text-[0.625rem] text-slate-600">#{codeVal} • {item.sampleType} • {ord.orderDate}</p>
                    </div>
                    <BarcodeSvg value={codeVal} mode={clinic?.patientCodeType === 'barcode' ? 'barcode' : 'qr'} height={32} showText={false} />
                  </div>
                )
              })}
              {!stickerItems.length && <p className="py-6 text-center text-xs text-muted-foreground">{L('اختار طلب علشان تشوف الملصق.', 'Pick an order to see its label.')}</p>}
            </div>
          </div>
        </LabCard>
      </div>
      <LabReferModal slug={slug} order={referOrder} partners={partners} canViewMoney={canViewMoney} onClose={() => setReferOrder(null)} onDone={loadOrders} />
    </div>
  )
}
