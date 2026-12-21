'use client'

import React, { use, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  TestTube2,
  Search,
  CheckCircle2,
  Clock,
  Printer,
  AlertTriangle,
  ArrowLeft,
} from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { getLabDisplayPatientName, isLabOrderAwaitingCheckIn, LAB_STATUS_LABELS, normalizeLabPermissions, type LabOrder } from '@/lib/clinic-erp'
import { BarcodeSvg, generateCodeSvgMarkup } from '@/components/clinic/lab/BarcodeSvg'
import { loadClinicProfile } from '@/lib/clinic-profile-client'
import { printHtmlViaIframe } from '@/lib/printService'
import { LabWorkflowStepper } from '@/components/clinic/lab/YallaLabMotion'
import { fetchLabSnapshot, labMutation, useLabOfflineReload } from '@/lib/offline/lab-offline'
import { isQueuedResponse } from '@/lib/offline/offline-fetch'

const NEXT_STAGE: Record<string, { toStatus: string; label: string; navigateToEditor?: boolean } | undefined> = {
  requested: { toStatus: 'sample_collected', label: 'تسجيل سحب العينة' },
  awaiting_sample: { toStatus: 'sample_collected', label: 'تسجيل سحب العينة' },
  sample_collected: { toStatus: 'in_analysis', label: 'بدء التحليل / الفحص', navigateToEditor: true },
  in_analysis: { toStatus: 'ready_for_review', label: 'كتابة النتيجة للمراجعة', navigateToEditor: true },
  ready_for_review: { toStatus: 'approved', label: 'مراجعة واعتماد النتيجة', navigateToEditor: true },
  approved: { toStatus: 'delivered', label: 'تسليم النتيجة' },
}

export default function LabSamplesWorkflowPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const router = useRouter()
  const [orders, setOrders] = useState<LabOrder[]>([])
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

  const loadOrders = async () => {
    setLoading(true)
    try {
      const [res, prof] = await Promise.all([
        fetchLabSnapshot(slug, `/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store' }),
        loadClinicProfile(slug).catch(() => null),
      ])
      if (prof) setClinic(prof)
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        // A doctor's request is not a sample until the lab books the patient in.
        const list = ((data.orders || []) as LabOrder[]).filter((o) => !isLabOrderAwaitingCheckIn(o))
        setOrders(list)
        if (!selectedOrder && list[0]) setSelectedOrder(list[0])
        else if (selectedOrder) {
          const updated = list.find((o) => o.id === selectedOrder.id)
          if (updated) setSelectedOrder(updated)
        }
      }
    } catch {
      toast.error('تعذر تحميل بيانات العينات')
    } finally {
      setLoading(false)
    }
  }
  useLabOfflineReload(() => loadOrders())

  useEffect(() => {
    void loadOrders()
  }, [slug])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const base = q
      ? orders.filter((o) =>
          `${o.orderNumber || ''} ${o.patientName || ''} ${o.patientCode || ''}`.toLowerCase().includes(q),
        )
      : orders
    // Handed-over results sink to the bottom; the rest keep the server order (newest first).
    return base
      .map((o, i) => ({ o, i }))
      .sort((a, b) => Number(a.o.status === 'delivered') - Number(b.o.status === 'delivered') || a.i - b.i)
      .map(({ o }) => o)
  }, [orders, query])

  const handleTransition = async (orderId: string, toStatus: string) => {
    setTransitioning(true)
    try {
      const res = await labMutation(slug, { action: 'transition_order', orderId, toStatus })
      if (isQueuedResponse(res)) { await loadOrders(); return }
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return toast.error(data.error || 'تعذر تحديث المرحلة')
      toast.success(`تم تحديث الحالة إلى: ${LAB_STATUS_LABELS[toStatus as keyof typeof LAB_STATUS_LABELS] || toStatus}`)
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

    const clinicLabel = esc(clinic?.clinicName || 'Yalla Lab')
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

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-xl font-black text-[#082544] dark:text-white flex items-center gap-2">
            <TestTube2 className="w-5 h-5 text-[#0D9488]" />
            <span>العينات ومراحل التنفيذ</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            تتبع مراحل كل عينة من الاستقبال وحتى التسليم مع معاينة ملصقات QR القابلة للطباعة.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void handlePrintStickers()}
          className="rounded-xl text-xs font-bold gap-1.5 border-[#087BFF]/30 text-[#087BFF] cursor-pointer"
        >
          <Printer className="w-3.5 h-3.5" />
          <span>طباعة ملصقات QR ({stickerItems.length})</span>
        </Button>
      </div>

      {/* Selected Sample Interactive Workflow Timeline */}
      {selectedOrder && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-3xl bg-white dark:bg-card border border-[#0D9488]/25 p-5 shadow-xs space-y-4 print:hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[0.6875rem] font-black text-[#0D9488] block">مراحل تنفيذ العينة المحددة</span>
              <h2 className="text-base font-black">
                {selectedOrder.orderNumber} — {getLabDisplayPatientName(selectedOrder, clinic?.labPermissions)}
              </h2>
            </div>
            {NEXT_STAGE[selectedOrder.status] && (
              <Button
                type="button"
                size="sm"
                disabled={transitioning}
                onClick={() => void handleStageAction(selectedOrder)}
                className="rounded-xl bg-[#0D9488] hover:bg-[#0D9488]/90 text-white text-xs font-bold gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{NEXT_STAGE[selectedOrder.status]!.label}</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>
          <LabWorkflowStepper status={selectedOrder.status} history={selectedOrder.transitionHistory} />
        </motion.div>
      )}

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Samples Table */}
        <div className="lg:col-span-8 rounded-3xl bg-white dark:bg-card border border-border p-4 space-y-3 shadow-xs print:hidden">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-black">قائمة العينات ({filtered.length})</h3>
            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute right-3 top-2.5" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="بحث برقم الطلب أو المريض..."
                className="pr-8 h-8 text-xs"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F1F7FC] dark:bg-muted/40 border-b border-border">
                <tr>
                  <th className="py-2.5 px-2 w-8" />
                  <th className="py-2.5 px-2 text-right font-black">رقم الطلب</th>
                  <th className="py-2.5 px-2 text-right font-black">المريض</th>
                  <th className="py-2.5 px-2 text-center font-black">نوع العينة</th>
                  <th className="py-2.5 px-2 text-center font-black">الحالة</th>
                  <th className="py-2.5 px-2 text-center font-black">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {loading && orders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-muted-foreground">
                      جاري تحميل العينات...
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-muted-foreground">
                      لا توجد عينات مطابقة.
                    </td>
                  </tr>
                ) : (
                  <AnimatePresence initial={false}>
                  {filtered.map((ord) => {
                    const needsReview = ord.status === 'ready_for_review'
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
                        animate={{ opacity: delivered ? 0.6 : 1 }}
                        onClick={() => setSelectedOrder(ord)}
                        className={`cursor-pointer transition-colors ${
                          selectedOrder?.id === ord.id ? 'bg-[#0D9488]/10' : delivered ? 'bg-muted/20' : 'hover:bg-muted/30'
                        }`}
                      >
                        <td className="py-2.5 px-2" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setCheckedIds((prev) =>
                                checked ? prev.filter((id) => id !== ord.id) : [...prev, ord.id],
                              )
                            }
                          />
                        </td>
                        <td className={`py-2.5 px-2 font-mono font-black ${delivered ? 'text-muted-foreground line-through decoration-2' : 'text-[#087BFF]'}`}>
                          {ord.orderNumber}
                        </td>
                        <td className="py-2.5 px-2 font-bold">
                          <span className="relative inline-block">
                            <span className={delivered && !animateStrike ? 'line-through decoration-2 decoration-emerald-600/70 text-muted-foreground' : delivered ? 'text-muted-foreground' : ''}>
                              {getLabDisplayPatientName(ord, clinic?.labPermissions)}
                            </span>
                            {animateStrike && (
                              <motion.span
                                aria-hidden
                                initial={{ scaleX: 0 }}
                                animate={{ scaleX: 1 }}
                                transition={{ duration: 0.45, ease: 'easeOut' }}
                                style={{ originX: 1 }}
                                className="absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 rounded-full bg-emerald-600/80"
                              />
                            )}
                          </span>
                        </td>
                        <td className={`py-2.5 px-2 text-center text-muted-foreground ${delivered ? 'line-through' : ''}`}>
                          {(ord.tests || [])[0]?.sampleType || (ord.orderType === 'radiology' ? 'أشعة' : 'دم')}
                        </td>
                        <td className="py-2.5 px-2 text-center">
                          <Badge
                            className={`border-0 text-[0.625rem] ${
                              needsReview
                                ? 'bg-amber-500/15 text-amber-700'
                                : delivered
                                ? 'bg-emerald-500/15 text-emerald-700'
                                : 'bg-[#0D9488]/15 text-[#0D9488]'
                            }`}
                          >
                            {needsReview && <AlertTriangle className="w-3 h-3 ml-1 inline" />}
                            {LAB_STATUS_LABELS[ord.status] || ord.status}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-2 text-center" onClick={(e) => e.stopPropagation()}>
                          {next ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={transitioning}
                              onClick={() => void handleStageAction(ord)}
                              className="h-7 px-2.5 rounded-lg text-[0.625rem] font-bold cursor-pointer"
                            >
                              {next.label}
                            </Button>
                          ) : (
                            <span className="text-[0.625rem] text-emerald-600 font-bold">مكتمل ✓</span>
                          )}
                        </td>
                      </motion.tr>
                    )
                  })}
                  </AnimatePresence>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* QR / Barcode Sticker Labels Preview & Print Panel */}
        <div className="lg:col-span-4 rounded-3xl bg-white dark:bg-card border border-border p-4 space-y-3 shadow-xs print:border-0 print:p-0 print:shadow-none print:bg-white">
          <style>{`
            @media print {
              @page {
                size: 50mm 30mm;
                margin: 1mm;
              }
              .yalla-lab-sticker {
                width: 48mm !important;
                height: 28mm !important;
                page-break-after: always;
                break-after: page;
                border: none !important;
                padding: 1.5mm !important;
                margin: 0 !important;
                background: #ffffff !important;
              }
            }
          `}</style>
          <div className="space-y-2 print:hidden">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black">ملصقات العينات</h3>
              <span className="text-[0.6875rem] text-muted-foreground">{stickerItems.length} ملصق</span>
            </div>
            <div className="flex gap-1 bg-muted p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setStickerSize('thermal80')}
                className={`flex-1 py-1 rounded-lg text-[0.625rem] font-bold cursor-pointer transition ${
                  stickerSize === 'thermal80' ? 'bg-[#0D9488] text-white' : 'text-muted-foreground'
                }`}
              >
                حراري 80mm (XP-80C)
              </button>
              <button
                type="button"
                onClick={() => setStickerSize('label50x30')}
                className={`flex-1 py-1 rounded-lg text-[0.625rem] font-bold cursor-pointer transition ${
                  stickerSize === 'label50x30' ? 'bg-[#0D9488] text-white' : 'text-muted-foreground'
                }`}
              >
                رول ملصقات 50×30mm
              </button>
            </div>
            {normalizeLabPermissions(clinic?.labPermissions).showPatientName ? (
              <div className="flex gap-1 bg-muted p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setLabelMode('name_and_code')}
                  className={`flex-1 py-1 rounded-lg text-[0.625rem] font-bold cursor-pointer transition ${
                    labelMode === 'name_and_code' ? 'bg-[#087BFF] text-white' : 'text-muted-foreground'
                  }`}
                >
                  الاسم + الكود
                </button>
                <button
                  type="button"
                  onClick={() => setLabelMode('code_only')}
                  className={`flex-1 py-1 rounded-lg text-[0.625rem] font-bold cursor-pointer transition ${
                    labelMode === 'code_only' ? 'bg-[#087BFF] text-white' : 'text-muted-foreground'
                  }`}
                >
                  الكود فقط
                </button>
              </div>
            ) : (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-2.5 py-1.5 text-[0.625rem] font-bold text-amber-800 dark:text-amber-200">
                الطباعة بالكود فقط (إخفاء اسم المريض مفعّل من العيادة)
              </div>
            )}
          </div>
          <div className="space-y-3 print:space-y-0">
            {stickerItems.map((item) => {
              const ord = item.order
              const codeVal = ord.patientCode || ord.orderNumber
              const codeMode = clinic?.patientCodeType === 'barcode' ? 'barcode' : 'qr'
              const showNameOnSticker =
                normalizeLabPermissions(clinic?.labPermissions).showPatientName && labelMode === 'name_and_code'
              return (
                <div
                  key={item.key}
                  className="yalla-lab-sticker rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-3 flex items-center justify-between gap-2 bg-[#F1F7FC]/60 dark:bg-muted/20"
                >
                  <div className="min-w-0 space-y-0.5 text-xs">
                    <p className="font-mono font-black text-[#087BFF] text-[0.6875rem]">{ord.orderNumber}</p>
                    <p className="font-black text-foreground truncate text-[0.6875rem]">{item.testName}</p>
                    {showNameOnSticker && (
                      <p className="font-bold text-muted-foreground truncate text-[0.625rem]">{ord.patientName}</p>
                    )}
                    <p className="text-[0.625rem] font-mono font-black text-slate-700 dark:text-slate-300">
                      #{codeVal}
                    </p>
                    <p className="text-[0.5625rem] text-muted-foreground truncate">
                      {item.sampleType} • {ord.orderDate}
                    </p>
                  </div>
                  <BarcodeSvg value={codeVal} mode={codeMode} height={32} showText={false} />
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
