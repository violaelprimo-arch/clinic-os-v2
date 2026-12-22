'use client'

import { useCanViewMoney } from '@/lib/use-can-view-money'
import React, { use, useEffect, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import { useSearchParams } from 'next/navigation'
import { CheckCircle2, Image as ImageIcon, Plus, Printer, Save, ScanLine, Send, Trash2, Upload } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'
import { RADIOLOGY_REPORT_TEMPLATES } from '@/lib/lab-templates'
import { BarcodeSvg } from '@/components/clinic/lab/BarcodeSvg'
import {
  LabCard, LabEmpty, LabError, LabHeader, LabPill, labButton, labSelect, labTestNames, labTextarea, useLabChanged, useLabText, LabStatus, LabSearch
} from '@/components/clinic/lab/LabKit'
import { LabReportPanel } from '@/components/clinic/lab/LabReportPanel'
import type { A4LabReportProps } from '@/components/clinic/lab/A4LabReport'
import { loadClinicProfile } from '@/lib/clinic-profile-client'
import { normalizeLabSettings } from '@/lib/lab-settings'
import {
  getLabDisplayPatientName,
  isLabOrderPendingResult,
  isLabOrderPerformed,
  isLabOrderResultFinal,
  type LabOrder,
  type LabResultRecord,
  type LabTestDefinition,
  type RadiologyAttachment,
} from '@/lib/clinic-erp'
import { fetchLabSnapshot, labMutation, useLabOfflineReload } from '@/lib/offline/lab-offline'
import { isQueuedResponse } from '@/lib/offline/offline-fetch'
import { LabResultQueueList, type LabResultListTab } from '@/components/clinic/lab/LabResultQueueList'
import { sendLabResultOnWhatsApp } from '@/components/clinic/lab/send-lab-result'

export default function LabRadiologyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const { L, isRtl, money } = useLabText()
  const [failed, setFailed] = useState(false)
  const canViewMoney = useCanViewMoney(slug)
  const searchParams = useSearchParams()
  const queryOrderId = searchParams.get('orderId') || ''

  const [orders, setOrders] = useState<LabOrder[]>([])
  const [results, setResults] = useState<LabResultRecord[]>([])
  const [tests, setTests] = useState<LabTestDefinition[]>([])
  const [selectedOrderId, setSelectedOrderId] = useState<string>('')
  const [modality, setModality] = useState('X-Ray')
  const [printCheck, setPrintCheck] = useState<{ orderId: string; token: string } | null>(null)
  const [findings, setFindings] = useState('')
  const [impression, setImpression] = useState('')
  const [recommendations, setRecommendations] = useState('')
  const [attachments, setAttachments] = useState<RadiologyAttachment[]>([])
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [sendingWa, setSendingWa] = useState(false)
  const [clinic, setClinic] = useState<any>(null)
  const [radSearch, setRadSearch] = useState('')
  const [quickPatientName, setQuickPatientName] = useState('')
  const [quickPatientPhone, setQuickPatientPhone] = useState('')
  const [quickStudyId, setQuickStudyId] = useState(RADIOLOGY_REPORT_TEMPLATES[0].id)
  const [creatingQuick, setCreatingQuick] = useState(false)
  const [listTab, setListTab] = useState<LabResultListTab>('pending')

  const radiologyCatalog = useMemo(() => {
    const q = radSearch.trim().toLowerCase()
    return tests.filter((t) => {
      if (t.category !== 'radiology' || t.isActive === false) return false
      if (!q) return true
      return (
        t.name.toLowerCase().includes(q) ||
        (t.code && t.code.toLowerCase().includes(q)) ||
        (t.modality && t.modality.toLowerCase().includes(q))
      )
    })
  }, [tests, radSearch])

  const handleQuickCreateRadiology = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!quickPatientName.trim()) return toast.error('يرجى إدخال اسم المريض')
    const catalogMatch = quickStudyId.startsWith('clinic_rad:')
      ? radiologyCatalog.find((t) => t.id === quickStudyId.slice('clinic_rad:'.length))
      : null
    const tpl = RADIOLOGY_REPORT_TEMPLATES.find((t) => t.id === quickStudyId) || RADIOLOGY_REPORT_TEMPLATES[0]
    const studyModality = catalogMatch?.modality || tpl.modality
    const studyName = catalogMatch?.name || tpl.name
    const studyPrice = catalogMatch ? Number(catalogMatch.price || 0) : 250
    const studyCode = catalogMatch?.code || studyModality.toUpperCase()
    setCreatingQuick(true)
    try {
      const res = await labMutation(slug, {
          action: 'create_order',
          patientName: quickPatientName.trim(),
          patientPhone: quickPatientPhone.trim(),
          orderType: 'radiology',
          radiologyModality: studyModality,
          tests: [
            {
              testId: catalogMatch?.id || tpl.id,
              testName: studyName,
              testCode: studyCode,
              price: studyPrice,
              sampleType: catalogMatch?.sampleType || studyModality,
            },
          ],
          paymentStatus: 'unpaid',
        })
      if (isQueuedResponse(res)) {
        await loadData()
        return
      }
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return toast.error(data.error || 'تعذر إنشاء طلب الأشعة')
      // Written straight from the scan room: the study is done, so the report opens now.
      if (data.order?.id) {
        await labMutation(slug, { action: 'queue_action', orderId: data.order.id, queueAction: 'complete_sample' }).catch(() => null)
      }
      toast.success('تم إنشاء طلب الأشعة وفتح التقرير')
      setQuickPatientName('')
      setQuickPatientPhone('')
      await loadData()
      setListTab('pending')
      if (data.order?.id) setSelectedOrderId(data.order.id)
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    } finally {
      setCreatingQuick(false)
    }
  }

  const loadData = async (): Promise<LabOrder[]> => {
    try {
      const [res, clinicProfile] = await Promise.all([
        fetchLabSnapshot(slug, `/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store' }),
        loadClinicProfile(slug).catch(() => null),
      ])
      if (clinicProfile) {
        setClinic(clinicProfile)
      }
      const data = await res.json().catch(() => ({}))
      setFailed(!res.ok)
      if (res.ok) {
        const radOrders = ((data.orders || []) as LabOrder[]).filter((o) => o.orderType === 'radiology')
        setOrders(radOrders)
        setResults((data.results || []) as LabResultRecord[])
        setTests((data.tests || []) as LabTestDefinition[])
        const linked = queryOrderId ? radOrders.find((o) => o.id === queryOrderId) : null
        if (linked && isLabOrderPerformed(linked)) {
          setSelectedOrderId(linked.id)
          setListTab(isLabOrderResultFinal(linked) ? 'final' : 'pending')
        } else if (!selectedOrderId) {
          const firstPending = radOrders.find((o) => isLabOrderPendingResult(o))
          if (firstPending) setSelectedOrderId(firstPending.id)
        }
        return radOrders
      }
    } catch {
      setFailed(true)
    }
    return []
  }
  useLabOfflineReload(() => loadData())
  useLabChanged(() => loadData())

  useEffect(() => {
    void loadData()
  }, [slug, queryOrderId])

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId && isLabOrderPerformed(o)) || null,
    [orders, selectedOrderId],
  )
  const existingResult = useMemo(
    () => results.find((r) => r.orderId === selectedOrderId) || null,
    [results, selectedOrderId],
  )
  const activeReceptionPatient = useMemo(
    () => orders.find((o) => o.status === 'sample_collected') || null,
    [orders],
  )

  useEffect(() => {
    if (!selectedOrder) return
    if (existingResult) {
      setModality(existingResult.radiologyModality || selectedOrder.radiologyModality || 'X-Ray')
      setFindings(existingResult.radiologyFindings || '')
      setImpression(existingResult.radiologyImpression || '')
      setRecommendations(existingResult.radiologyRecommendations || '')
      setAttachments(existingResult.radiologyAttachments || [])
      return
    }
    setModality(selectedOrder.radiologyModality || 'X-Ray')
    const tpl =
      RADIOLOGY_REPORT_TEMPLATES.find((t) => t.modality === selectedOrder.radiologyModality) ||
      RADIOLOGY_REPORT_TEMPLATES[0]
    setFindings(tpl.defaultFindings)
    setImpression(tpl.defaultImpression)
    setRecommendations(tpl.defaultRecommendations)
    setAttachments([])
  }, [selectedOrderId, existingResult?.id])

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    if (!files.length) return
    setUploading(true)
    try {
      for (const file of files) {
        const fd = new FormData()
        fd.append('file', file)
        fd.append('folder', 'radiology')
        const res = await fetch('/api/media/upload', { method: 'POST', body: fd })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data.url) {
          toast.error(data.error || `تعذر رفع الملف ${file.name}`)
        } else {
          setAttachments((prev) => [
            ...prev,
            { url: data.url, name: file.name, type: file.type, uploadedAt: new Date().toISOString() },
          ])
          toast.success(`تم رفع ${file.name} بنجاح`)
        }
      }
    } finally {
      setUploading(false)
      e.target.value = ''
    }
  }

  const printSoon = () => {
    window.setTimeout(() => window.print(), 250)
  }

  const handleSave = async (approve: boolean, print = false) => {
    if (!selectedOrder) return toast.error('اختر مريضاً أولاً')
    const savedOrderId = selectedOrder.id
    const wasFinal = isLabOrderResultFinal(selectedOrder)
    setSaving(true)
    try {
      const body = {
        action: 'save_result',
        orderId: savedOrderId,
        resultId: existingResult?.id,
        resultType: 'radiology',
        radiologyModality: modality,
        radiologyFindings: findings,
        radiologyImpression: impression,
        radiologyRecommendations: recommendations,
        radiologyAttachments: attachments,
        notes: impression,
        approve,
      }
      let res = await labMutation(slug, body)
      let approvedNow = approve
      if (!isQueuedResponse(res) && res.status === 403 && approve && print) {
        res = await labMutation(slug, { ...body, approve: false })
        approvedNow = false
      }
      if (!isQueuedResponse(res)) {
        const data = await res.json().catch(() => ({}))
        if (!res.ok) return toast.error(data.error || 'تعذر حفظ تقرير الأشعة')
        // The verification code exists only after approval: show it before printing.
        if (print && data.checkToken) flushSync(() => setPrintCheck({ orderId: savedOrderId, token: data.checkToken }))
      }
      if (print) window.print()
      if (approvedNow && wasFinal) {
        toast.success('تم حفظ التعديل على التقرير المعتمد')
        await loadData()
      } else if (approvedNow) {
        toast.success(
          selectedOrder.patientPhone && normalizeLabSettings(clinic?.labSettings).autoSendResults
            ? 'تم اعتماد التقرير ونقله لـ"جاهزة للطباعة"، وهيتبعت للمريض واتساب تلقائي'
            : 'تم اعتماد التقرير ونقله لقائمة "جاهزة للطباعة"',
        )
        const fresh = await loadData()
        const next = fresh.find((o) => o.id !== savedOrderId && isLabOrderPendingResult(o))
        setListTab('pending')
        setSelectedOrderId(next?.id || '')
      } else {
        toast.success(print ? 'اتحفظت المسودة واتبعتت للطباعة' : 'تم حفظ مسودة تقرير الأشعة')
        await loadData()
      }
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    } finally {
      setSaving(false)
    }
  }

  const handleCompleteScan = async (order: LabOrder) => {
    const res = await labMutation(slug, { action: 'queue_action', orderId: order.id, queueAction: 'complete_sample' })
    if (!isQueuedResponse(res)) {
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return toast.error(data.error || 'تعذر تسجيل إتمام الأشعة')
    }
    toast.success('تم تسجيل إن المريض عمل الأشعة، اكتب التقرير')
    await loadData()
    setListTab('pending')
    setSelectedOrderId(order.id)
  }

  const handleSendWhatsApp = async () => {
    if (!selectedOrder) return
    setSendingWa(true)
    const imageLinks = attachments.map((a, i) => `صورة ${i + 1}: ${a.url}`).join('\n')
    const message = `تقرير الأشعة (${modality}) - ${selectedOrder.patientName}\nرقم الطلب: ${selectedOrder.orderNumber}\nالنتيجة / الخلاصة:\n${impression}\n${imageLinks}`
    try {
      await sendLabResultOnWhatsApp({ slug, order: selectedOrder, fallbackMessage: message })
    } finally {
      setSendingWa(false)
    }
  }

  const nameOf = (o: LabOrder) => getLabDisplayPatientName(o, clinic?.labPermissions)
  const report: A4LabReportProps | null = selectedOrder && {
    clinic,
    reportType: 'radiology',
    patientName: nameOf(selectedOrder),
    patientCode: selectedOrder.patientCode,
    orderNumber: selectedOrder.orderNumber,
    reportTitle: labTestNames(selectedOrder, ' • '),
    date: selectedOrder.orderDate,
    approvedBy: existingResult?.approvedBy,
    checkToken: existingResult?.checkToken || (printCheck?.orderId === selectedOrder.id ? printCheck.token : undefined),
    radiologyModality: modality,
    radiologyFindings: findings,
    radiologyImpression: impression,
    radiologyRecommendations: recommendations,
    attachments,
  }
  const studies = [
    ...radiologyCatalog.map((t) => ({ id: `clinic_rad:${t.id}`, name: t.name, hint: [t.modality || t.sampleType, canViewMoney && money(t.price)].filter(Boolean).join(' • ') })),
    ...RADIOLOGY_REPORT_TEMPLATES
      .filter((t) => `${t.name} ${t.modality}`.toLowerCase().includes(radSearch.trim().toLowerCase()))
      .map((t) => ({ id: t.id, name: t.name, hint: t.modality })),
  ]

  return (
    <div className="space-y-5">
      <LabHeader icon={ScanLine} title={L('الأشعة والتصوير', 'Radiology and imaging')} hint={L('اكتب التقرير، ارفع الصور، واطبع أو ابعت للمريض.', 'Write the report, upload images, then print or send.')}>
        {selectedOrder && <button type="button" onClick={() => setSelectedOrderId('')} className={labButton.primary}><Plus className="h-4 w-4" />{L('تقرير أشعة مباشر', 'Walk-in report')}</button>}
      </LabHeader>
      {failed && <div className="print:hidden"><LabError onRetry={() => void loadData()} /></div>}
      {activeReceptionPatient && (
        <div className="flex flex-col justify-between gap-3 rounded-[28px] bg-gradient-to-b from-[#0B1E45] to-[#071530] p-4 text-white shadow-lg print:hidden sm:flex-row sm:items-center sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white/10 font-black tabular-nums text-[#02CFF3]">{activeReceptionPatient.labQueueNumber || '-'}</span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-white/60">{L('جوه غرفة الأشعة دلوقتي', 'In the scan room now')}</p>
              <p className="truncate text-sm font-black">{nameOf(activeReceptionPatient)} • {labTestNames(activeReceptionPatient)}</p>
            </div>
          </div>
          <button type="button" onClick={() => void handleCompleteScan(activeReceptionPatient)} className="motion-press h-11 shrink-0 cursor-pointer rounded-2xl bg-white px-5 text-sm font-black text-[#071530] hover:bg-white/90">{L('تمت الأشعة، اكتب التقرير', 'Scan done, write report')}</button>
        </div>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[17rem_minmax(0,1fr)] print:hidden 2xl:grid-cols-[18rem_minmax(0,1fr)_27rem]">
        <LabCard bodyClass="p-3" className="">
          <LabResultQueueList
            kind="radiology"
            orders={orders}
            selectedOrderId={selectedOrderId}
            onSelect={setSelectedOrderId}
            tab={listTab}
            onTabChange={setListTab}
            displayName={nameOf}
            onPrint={(id) => {
              setSelectedOrderId(id)
              printSoon()
            }}
          />
        </LabCard>

        <LabCard bodyClass="space-y-5 p-4 sm:p-5">
          {!selectedOrder ? (
            <form onSubmit={handleQuickCreateRadiology} className="space-y-4">
              <div>
                <h2 className="text-base font-black">{L('تقرير أشعة جديد على طول', 'New walk-in report')}</h2>
                <p className="mt-1 text-xs text-muted-foreground">{L('للمريض اللي اتعمله الأشعة من غير حجز. أو اختار مريض من القايمة.', 'For a patient scanned without a booking. Or pick a patient from the list.')}</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="rad-name" className="text-xs font-bold">{L('اسم المريض', 'Patient name')}</Label>
                  <Input id="rad-name" required value={quickPatientName} onChange={(e) => setQuickPatientName(e.target.value)} className="h-11 text-sm" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rad-phone" className="text-xs font-bold">{L('التليفون (اختياري)', 'Phone (optional)')}</Label>
                  <Input id="rad-phone" value={quickPatientPhone} onChange={(e) => setQuickPatientPhone(e.target.value)} inputMode="tel" className="h-11 text-sm" dir="ltr" />
                </div>
              </div>
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold">{L('نوع الأشعة', 'Study')}</p>
                  <LabSearch value={radSearch} onChange={setRadSearch} placeholder={L('ابحث عن أشعة', 'Find a study')} />
                </div>
                <div role="radiogroup" aria-label={L('نوع الأشعة', 'Study')} className="grid max-h-80 gap-2 overflow-y-auto sm:grid-cols-2">
                  {studies.map((st) => {
                    const on = quickStudyId === st.id
                    return (
                      <button key={st.id} type="button" role="radio" aria-checked={on} onClick={() => setQuickStudyId(st.id)} className={`flex min-h-12 cursor-pointer items-center gap-2.5 rounded-2xl border px-3 py-2 text-start transition-colors ${on ? 'border-primary bg-primary/10' : 'border-border hover:bg-secondary/60'}`}>
                        <CheckCircle2 className={`h-4 w-4 shrink-0 ${on ? 'text-primary' : 'text-border'}`} />
                        <span className="min-w-0"><span className="block truncate text-xs font-black">{st.name}</span><span className="block truncate text-[0.6875rem] text-muted-foreground">{st.hint}</span></span>
                      </button>
                    )
                  })}
                </div>
              </div>
              <button type="submit" disabled={creatingQuick} className={`${labButton.primary} h-11 w-full sm:w-auto sm:px-6`}>{creatingQuick ? L('جاري الفتح...', 'Opening...') : L('ابدأ كتابة التقرير', 'Start the report')}</button>
            </form>
          ) : (
            <>
              <div className="flex items-start justify-between gap-4 border-b border-border/70 pb-4">
                <div className="min-w-0">
                  <h2 className="flex flex-wrap items-center gap-2 text-lg font-black">
                    {nameOf(selectedOrder)}
                    <LabStatus order={selectedOrder} />
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground"><span dir="ltr">{selectedOrder.orderNumber}</span> • {selectedOrder.orderDate}{selectedOrder.patientCode ? ` • #${selectedOrder.patientCode}` : ''}</p>
                  <p className="mt-1 text-xs font-bold text-primary">{labTestNames(selectedOrder)}</p>
                </div>
                <BarcodeSvg value={selectedOrder.patientCode || selectedOrder.orderNumber} mode={clinic?.patientCodeType === 'barcode' ? 'barcode' : 'qr'} height={36} />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="rad-template" className="text-xs font-bold">{L('قالب جاهز', 'Ready template')}</Label>
                  <select
                    id="rad-template"
                    value=""
                    onChange={(e) => {
                      const tpl = RADIOLOGY_REPORT_TEMPLATES.find((t) => t.id === e.target.value)
                      if (!tpl) return
                      setModality(tpl.modality)
                      setFindings(tpl.defaultFindings)
                      setImpression(tpl.defaultImpression)
                      setRecommendations(tpl.defaultRecommendations)
                    }}
                    className={`${labSelect} w-full`}
                  >
                    <option value="">{L('اختار قالب يملى التقرير', 'Pick a template to fill the report')}</option>
                    {RADIOLOGY_REPORT_TEMPLATES.map((tpl) => <option key={tpl.id} value={tpl.id}>{tpl.name}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rad-modality" className="text-xs font-bold">{L('نوع الجهاز', 'Modality')}</Label>
                  <Input id="rad-modality" value={modality} onChange={(e) => setModality(e.target.value)} className="h-10 text-xs font-bold" />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rad-findings" className="text-xs font-bold">{L('المشاهدات بالتفصيل', 'Findings')}</Label>
                <textarea id="rad-findings" rows={7} value={findings} onChange={(e) => setFindings(e.target.value)} dir="auto" className={labTextarea} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rad-impression" className="text-xs font-bold">{L('الخلاصة', 'Impression')}</Label>
                <textarea id="rad-impression" rows={3} value={impression} onChange={(e) => setImpression(e.target.value)} dir="auto" className={`${labTextarea} font-bold`} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rad-recommendations" className="text-xs font-bold">{L('التوصيات', 'Recommendations')}</Label>
                <Input id="rad-recommendations" value={recommendations} onChange={(e) => setRecommendations(e.target.value)} dir="auto" className="h-11 text-sm" />
              </div>

              <div className="space-y-3 border-t border-border/70 pt-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-2 text-xs font-black"><ImageIcon className="h-4 w-4 text-primary" />{L(`صور الأشعة (${attachments.length})`, `Images (${attachments.length})`)}</p>
                  <label className={`${labButton.soft} h-10 focus-within:ring-2 focus-within:ring-primary/40`}>
                    <Upload className="h-4 w-4" />{uploading ? L('جاري الرفع...', 'Uploading...') : L('رفع صور', 'Upload images')}
                    <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={uploading} onChange={handleUploadFiles} className="sr-only" />
                  </label>
                </div>
                {attachments.length > 0 && (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {attachments.map((att, idx) => (
                      <div key={att.url} className="relative overflow-hidden rounded-2xl border border-border bg-black">
                        <a href={att.url} target="_blank" rel="noopener noreferrer"><img src={att.url} alt={att.name} className="h-36 w-full object-cover" /></a>
                        <button type="button" aria-label={L('حذف الصورة', 'Delete image')} onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))} className="absolute end-2 top-2 grid h-9 w-9 cursor-pointer place-items-center rounded-xl bg-black/65 text-white hover:bg-rose-600"><Trash2 className="h-4 w-4" /></button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-4">
                <button type="button" disabled={saving} onClick={() => void handleSave(true)} className={`${labButton.primary} h-11 px-5`}>
                  <CheckCircle2 className="h-4 w-4" />{saving ? L('جاري الحفظ...', 'Saving...') : isLabOrderResultFinal(selectedOrder) ? L('حفظ التعديل', 'Save changes') : L('حفظ واعتماد', 'Save and approve')}
                </button>
                <button type="button" disabled={saving} onClick={() => void handleSave(true, true)} className={`${labButton.dark} h-11`}><Printer className="h-4 w-4" />{L('حفظ وطباعة', 'Save and print')}</button>
                <button type="button" disabled={saving} onClick={() => void handleSave(false)} className={`${labButton.outline} h-11`}><Save className="h-4 w-4" />{L('حفظ مسودة', 'Save draft')}</button>
                <button type="button" disabled={sendingWa} onClick={handleSendWhatsApp} className={`${labButton.whatsapp} h-11 sm:ms-auto`}><Send className="h-4 w-4" />{sendingWa ? L('جاري الإرسال...', 'Sending...') : L('إرسال واتساب', 'Send on WhatsApp')}</button>
              </div>
            </>
          )}
        </LabCard>

        <div className="min-w-0 lg:col-span-2 2xl:col-span-1">
          <LabReportPanel report={report} emptyText={L('اختار طلب أشعة علشان تشوف التقرير', 'Pick an order to see the report')} />
        </div>
      </div>
    </div>
  )
}
