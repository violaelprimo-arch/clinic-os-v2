'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { FlaskConical, ScanLine, FileText, ExternalLink, Clock, Eye, Printer, Download, ImageIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { LatchedModal, ModalHeader, ModalBody, ModalFooter } from '@/components/ui/modal'
import { A4LabReport } from '@/components/clinic/lab/A4LabReport'
import { A4SheetFrame, printSheetElement } from '@/components/clinic/patient/A4SheetFrame'
import { useLanguage } from '@/context/LanguageContext'
import { previousLabValues } from '@/lib/lab-insights'
import { LAB_STATUS_LABELS, type LabOrder, type LabResultRecord } from '@/lib/clinic-erp'

type ReportItem = { order: LabOrder; result: LabResultRecord; isRadiology: boolean }

const LAB_STATUS_EN: Record<string, string> = {
  requested: 'Requested',
  awaiting_sample: 'Awaiting sample',
  sample_collected: 'Sample collected',
  in_analysis: 'In analysis',
  ready_for_review: 'Ready for review',
  approved: 'Result approved',
  delivered: 'Result delivered',
  skipped: 'Skipped',
  no_show: 'No-show',
  cancelled: 'Cancelled',
}

function isRadiologyResult(order: LabOrder, result?: LabResultRecord | null) {
  if (result?.resultType) return result.resultType === 'radiology'
  if (order.orderType === 'radiology') return true
  return Boolean(result?.radiologyFindings || result?.radiologyImpression)
}

/**
 * Lab results and radiology reports of one patient. Each approved result opens
 * as the full report (same sheet the lab prints) so the doctor can read it,
 * print it or save it as PDF.
 */
export function PatientLabResultsSection({
  slug,
  patientPhone,
  patientName,
  clinic,
}: {
  slug: string
  patientPhone: string
  patientName?: string
  clinic?: any
}) {
  const { isRtl, dir } = useLanguage()
  const [orders, setOrders] = useState<LabOrder[]>([])
  const [results, setResults] = useState<LabResultRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [viewing, setViewing] = useState<ReportItem | null>(null)
  const [busy, setBusy] = useState<'print' | 'pdf' | null>(null)
  const sheetRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab?historyOnly=1`, {
          cache: 'no-store',
          credentials: 'same-origin',
        })
        if (!res.ok) {
          setLoading(false)
          return
        }
        const data = await res.json().catch(() => ({}))
        if (cancelled) return
        const normPhone = String(patientPhone || '').replace(/\D/g, '').slice(-9)
        const matchingOrders = (data.orders || []).filter((o: LabOrder) => {
          const oPhone = String(o.patientPhone || '').replace(/\D/g, '').slice(-9)
          if (normPhone && oPhone && normPhone === oPhone) return true
          if (patientName && o.patientName && o.patientName.trim() === patientName.trim()) return true
          return false
        })
        setOrders(matchingOrders)
        setResults(data.results || [])
      } catch {} finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [slug, patientPhone, patientName])

  // Newest result per order (an order can be re-approved after a correction).
  const resultByOrder = useMemo(() => {
    const map = new Map<string, LabResultRecord>()
    for (const r of results) {
      const prev = map.get(r.orderId)
      if (!prev || String(r.issuedAt || '') > String(prev.issuedAt || '')) map.set(r.orderId, r)
    }
    return map
  }, [results])

  if (!loading && orders.length === 0) {
    return null
  }

  const statusLabel = (status: string) => (isRtl ? LAB_STATUS_LABELS[status as keyof typeof LAB_STATUS_LABELS] || status : LAB_STATUS_EN[status] || status)
  const fmtDate = (iso?: string) => {
    if (!iso) return ''
    const d = new Date(iso)
    return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString(isRtl ? 'ar-EG-u-nu-latn' : 'en-GB')
  }

  const runSheetAction = async (kind: 'print' | 'pdf', item: ReportItem) => {
    const el = sheetRef.current
    if (!el || busy) return
    setBusy(kind)
    try {
      if (kind === 'print') {
        await printSheetElement(el)
      } else {
        const { downloadElementAsPdf } = await import('@/lib/pdfGenerator')
        const safeName = String(item.order.patientName || 'patient').replace(/[\\/:*?"<>|]+/g, ' ').trim()
        await downloadElementAsPdf(el, `${item.isRadiology ? 'radiology' : 'lab'}-${item.order.orderNumber || item.order.id}-${safeName}.pdf`, { format: 'a4', orientation: 'portrait' })
      }
    } catch {
      toast.error(isRtl ? 'مقدرناش نجهّز التقرير، حاول تاني' : 'Could not prepare the report, try again')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="yalla-card p-5 border border-border space-y-3" dir={dir}>
      <div className="flex items-center justify-between border-b border-border pb-3">
        <h3 className="text-sm font-black text-foreground flex items-center gap-2">
          <FlaskConical className="w-5 h-5 text-teal-600" />
          <span>{isRtl ? 'التحاليل والأشعة' : 'Lab tests & radiology'}</span>
        </h3>
        <Badge variant="outline" className="text-[0.6875rem] font-mono">
          {isRtl ? `${orders.length} طلب` : `${orders.length} orders`}
        </Badge>
      </div>

      {loading ? (
        <p className="text-xs text-muted-foreground">{isRtl ? 'جاري تحميل سجل التحاليل...' : 'Loading lab history...'}</p>
      ) : (
        <ul className="space-y-2">
          {orders.map((ord) => {
            const resObj = resultByOrder.get(ord.id) || null
            const radiology = isRadiologyResult(ord, resObj)
            const Icon = radiology ? ScanLine : FlaskConical
            const filledRows = (resObj?.rows || []).filter((r) => String(r.value || '').trim())
            const abnormal = filledRows.filter((r) => r.flag && r.flag !== 'normal').length
            const open = () => resObj && setViewing({ order: ord, result: resObj, isRadiology: radiology })
            return (
              <li key={ord.id}>
                <div
                  role={resObj ? 'button' : undefined}
                  tabIndex={resObj ? 0 : undefined}
                  onClick={open}
                  onKeyDown={(e) => {
                    if (resObj && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault()
                      open()
                    }
                  }}
                  className={`flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-muted/20 p-3 text-xs transition-colors ${resObj ? 'cursor-pointer hover:border-[#087CF4]/40 hover:bg-[#087CF4]/5' : ''}`}
                >
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${radiology ? 'bg-indigo-500/10 text-indigo-600' : 'bg-teal-500/10 text-teal-600'}`}>
                    <Icon className="h-4.5 w-4.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[0.8125rem] font-black text-foreground">
                      {(ord.tests || []).map((t) => t.testName).join('، ')}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[0.6875rem] text-muted-foreground">
                      <span className="font-mono">{ord.orderNumber}</span>
                      <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> {ord.orderDate}</span>
                      {resObj && (
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          {radiology
                            ? (resObj.radiologyImpression ? `${isRtl ? 'الخلاصة' : 'Impression'}: ${resObj.radiologyImpression.slice(0, 60)}` : (isRtl ? 'التقرير جاهز' : 'Report ready'))
                            : (isRtl ? `${filledRows.length} نتيجة${abnormal ? ` • ${abnormal} خارج الطبيعي` : ''}` : `${filledRows.length} values${abnormal ? ` • ${abnormal} abnormal` : ''}`)}
                        </span>
                      )}
                    </p>
                  </div>
                  <Badge className="bg-teal-500/15 text-teal-800 dark:text-teal-300 border-teal-500/30">
                    {statusLabel(ord.status)}
                  </Badge>
                  {resObj ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation()
                        open()
                      }}
                      className="h-8 rounded-xl bg-[#087BFF] hover:bg-[#087BFF]/90 text-white text-xs font-bold gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{radiology ? (isRtl ? 'افتح التقرير' : 'Open report') : (isRtl ? 'افتح النتيجة' : 'Open result')}</span>
                    </Button>
                  ) : (
                    <span className="text-[0.6875rem] font-semibold text-muted-foreground">{isRtl ? 'النتيجة لسه' : 'No result yet'}</span>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <LatchedModal value={viewing} onClose={() => setViewing(null)} size="lg" mobile="fullscreen" tone="lab" dir={dir}>
        {(item) => (
          <>
            <ModalHeader
              icon={item.isRadiology ? <ScanLine /> : <FlaskConical />}
              title={(item.order.tests || []).map((t) => t.testName).join(' • ') || (isRtl ? 'نتيجة' : 'Result')}
              description={
                <>
                  <bdi dir="ltr">{item.order.orderNumber || ''}</bdi>
                  {' • '}
                  <bdi dir="ltr">{fmtDate(item.result.issuedAt) || item.order.orderDate}</bdi>
                  {item.result.approvedBy ? ` • ${isRtl ? 'اعتمد' : 'Approved by'} ${item.result.approvedBy}` : ''}
                </>
              }
            />
            <ModalBody className="space-y-3 bg-slate-100 dark:bg-slate-900">
              <A4SheetFrame>
                <div ref={sheetRef}>
                  <A4LabReport
                    clinic={clinic || {}}
                    reportType={item.isRadiology ? 'radiology' : 'lab'}
                    patientName={item.order.patientName}
                    patientCode={item.order.patientCode || item.result.patientCode}
                    orderNumber={item.order.orderNumber}
                    reportTitle={(item.order.tests || []).map((t) => t.testName).join(' • ')}
                    date={item.order.orderDate}
                    approvedBy={item.result.approvedBy}
                    rows={item.result.rows || []}
                    radiologyModality={item.result.radiologyModality || item.order.radiologyModality}
                    radiologyFindings={item.result.radiologyFindings}
                    radiologyImpression={item.result.radiologyImpression}
                    radiologyRecommendations={item.result.radiologyRecommendations}
                    attachments={item.result.radiologyAttachments}
                    notes={item.result.notes}
                    previous={item.isRadiology ? undefined : previousLabValues(item.order, item.result.rows || [], results, orders)}
                    checkToken={item.result.checkToken}
                  />
                </div>
              </A4SheetFrame>
              {(item.result.radiologyAttachments?.length || item.result.pdfUrl) ? (
                <div className="flex flex-wrap gap-2">
                  {(item.result.radiologyAttachments || []).map((att, i) => (
                    <a key={`${att.url}-${i}`} href={att.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground hover:border-[#087CF4]/40">
                      <ImageIcon className="h-3.5 w-3.5 text-indigo-500" />
                      <span className="max-w-[180px] truncate">{att.name || (isRtl ? `صورة ${i + 1}` : `Image ${i + 1}`)}</span>
                      <ExternalLink className="h-3 w-3 text-muted-foreground" />
                    </a>
                  ))}
                  {item.result.pdfUrl && (
                    <a href={item.result.pdfUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-bold text-foreground hover:border-[#087CF4]/40">
                      <FileText className="h-3.5 w-3.5 text-[#087CF4]" />
                      <span>{isRtl ? 'ملف النتيجة الأصلي' : 'Original result file'}</span>
                      <ExternalLink className="h-3 w-3 text-muted-foreground" />
                    </a>
                  )}
                </div>
              ) : null}
            </ModalBody>
            <ModalFooter>
              <Button type="button" variant="outline" disabled={Boolean(busy)} onClick={() => void runSheetAction('pdf', item)} className="h-9 rounded-xl text-xs font-bold gap-1.5">
                <Download className="w-4 h-4" />
                <span>{busy === 'pdf' ? (isRtl ? 'جاري التحميل...' : 'Downloading...') : 'PDF'}</span>
              </Button>
              <Button type="button" data-primary disabled={Boolean(busy)} onClick={() => void runSheetAction('print', item)} className="h-9 rounded-xl bg-[#087BFF] hover:bg-[#087BFF]/90 text-white text-xs font-bold gap-1.5">
                <Printer className="w-4 h-4" />
                <span>{busy === 'print' ? (isRtl ? 'بيجهز...' : 'Preparing...') : (isRtl ? 'طباعة' : 'Print')}</span>
              </Button>
            </ModalFooter>
          </>
        )}
      </LatchedModal>
    </div>
  )
}
