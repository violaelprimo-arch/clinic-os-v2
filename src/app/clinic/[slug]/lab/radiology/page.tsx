'use client'

import { useCanViewMoney } from '@/lib/use-can-view-money'
import React, { use, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import {
  ScanLine,
  Upload,
  Printer,
  Send,
  Save,
  CheckCircle2,
  Trash2,
  Sparkles,
  Image as ImageIcon,
  Eye,
  X,
  Plus,
  Search,
} from 'lucide-react'
import { motion } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { RADIOLOGY_REPORT_TEMPLATES } from '@/lib/lab-templates'
import { BarcodeSvg } from '@/components/clinic/lab/BarcodeSvg'
import { A4LabReport, ReportDesignControls, type LabReportDesignStyle } from '@/components/clinic/lab/A4LabReport'
import { loadClinicProfile } from '@/lib/clinic-profile-client'
import { MotionStagger, MotionStaggerItem } from '@/components/common/MotionShell'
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
  const canViewMoney = useCanViewMoney(slug)
  const searchParams = useSearchParams()
  const queryOrderId = searchParams.get('orderId') || ''

  const [orders, setOrders] = useState<LabOrder[]>([])
  const [results, setResults] = useState<LabResultRecord[]>([])
  const [tests, setTests] = useState<LabTestDefinition[]>([])
  const [selectedOrderId, setSelectedOrderId] = useState<string>('')
  const [modality, setModality] = useState('X-Ray')
  const [findings, setFindings] = useState('')
  const [impression, setImpression] = useState('')
  const [recommendations, setRecommendations] = useState('')
  const [attachments, setAttachments] = useState<RadiologyAttachment[]>([])
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [sendingWa, setSendingWa] = useState(false)
  const [clinic, setClinic] = useState<any>(null)
  const [showDesignPreview, setShowDesignPreview] = useState(false)
  const [reportTemplateMode, setReportTemplateMode] = useState<'standard' | 'custom'>('standard')
  const [reportDesignStyle, setReportDesignStyle] = useState<LabReportDesignStyle>('classic')
  const [reportAccentColor, setReportAccentColor] = useState<string>('')
  const [reportPageSize, setReportPageSize] = useState<'a4' | 'a5'>('a4')
  const [showHeaderFooter, setShowHeaderFooter] = useState(true)
  const [showQrCode, setShowQrCode] = useState(true)
  const [showSignature, setShowSignature] = useState(true)
  const [radSearch, setRadSearch] = useState('')
  const [quickPatientName, setQuickPatientName] = useState('')
  const [quickPatientPhone, setQuickPatientPhone] = useState('')
  const [quickStudyId, setQuickStudyId] = useState(RADIOLOGY_REPORT_TEMPLATES[0].id)
  const [creatingQuick, setCreatingQuick] = useState(false)
  const [listTab, setListTab] = useState<LabResultListTab>('pending')

  useEffect(() => {
    try {
      const saved = localStorage.getItem(`clinic_${slug}_lab_report_design`)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (parsed.designStyle) setReportDesignStyle(parsed.designStyle)
        if (parsed.pageSize) setReportPageSize(parsed.pageSize)
        if (typeof parsed.accentColor === 'string') setReportAccentColor(parsed.accentColor)
        if (typeof parsed.showHeaderFooter === 'boolean') setShowHeaderFooter(parsed.showHeaderFooter)
        if (typeof parsed.showQrCode === 'boolean') setShowQrCode(parsed.showQrCode)
        if (typeof parsed.showSignature === 'boolean') setShowSignature(parsed.showSignature)
      }
    } catch {}
  }, [slug])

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
        if (clinicProfile.prescriptionTemplateMode === 'custom' && clinicProfile.prescriptionTemplateUrl) {
          setReportTemplateMode('custom')
        }
      }
      const data = await res.json().catch(() => ({}))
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
      toast.error('تعذر تحميل بيانات الأشعة')
    }
    return []
  }
  useLabOfflineReload(() => loadData())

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
      }
      if (print) window.print()
      if (approvedNow && wasFinal) {
        toast.success('تم حفظ التعديل على التقرير المعتمد')
        await loadData()
      } else if (approvedNow) {
        toast.success(
          selectedOrder.patientPhone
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

  return (
    <div className="space-y-5">
      <div className="print:hidden">
        <h1 className="text-xl font-black flex items-center gap-2">
          <ScanLine className="w-5 h-5 text-cyan-600" />
          <span>قسم الأشعة والتصوير الطبي</span>
        </h1>
        <p className="text-xs text-muted-foreground">
          كتابة تقارير الأشعة، اختيار القالب المناسب، رفع صور الأشعة، الطباعة المعتمدة، والإرسال المباشر عبر واتساب.
        </p>
      </div>

      {activeReceptionPatient && (
        <div className="rounded-2xl border border-primary/40 bg-primary/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
          <div>
            <span className="text-[0.6875rem] font-black text-primary block">
              مريض داخل غرفة الأشعة الآن (من لوحة الاستقبال):
            </span>
            <span className="text-sm font-black">
              #{activeReceptionPatient.labQueueNumber} • {getLabDisplayPatientName(activeReceptionPatient, clinic?.labPermissions)} —{' '}
              {(activeReceptionPatient.tests || []).map((t) => t.testName).join('، ')}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => void handleCompleteScan(activeReceptionPatient)}
            className="rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold cursor-pointer"
          >
            تسجيل إتمام الأشعة وكتابة التقرير
          </Button>
        </div>
      )}

      <div className="grid xl:grid-cols-12 gap-5 items-start print:hidden">
        <div className="xl:col-span-3 yalla-card p-4 space-y-2.5 print:hidden">
          <LabResultQueueList
            kind="radiology"
            orders={orders}
            selectedOrderId={selectedOrderId}
            onSelect={setSelectedOrderId}
            tab={listTab}
            onTabChange={setListTab}
            displayName={(o) => getLabDisplayPatientName(o, clinic?.labPermissions)}
            onPrint={(id) => {
              setSelectedOrderId(id)
              printSoon()
            }}
          />
          {selectedOrderId && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedOrderId('')}
              className="w-full rounded-xl text-[0.6875rem] font-bold gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>طلب أشعة جديد مباشر</span>
            </Button>
          )}
        </div>

        <div className="xl:col-span-5 yalla-card p-5 space-y-5">
          {!selectedOrder ? (
            <div className="space-y-6">
              <form onSubmit={handleQuickCreateRadiology} className="rounded-2xl border border-primary/25 bg-primary/5 p-4 space-y-3">
                <h3 className="text-sm font-black flex items-center gap-2 text-primary">
                  <Plus className="w-4 h-4" />
                  <span>إنشاء طلب وتقرير أشعة جديد مباشرة</span>
                </h3>
                <div className="grid sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label className="text-[0.6875rem] font-bold">اسم المريض</Label>
                    <Input
                      value={quickPatientName}
                      onChange={(e) => setQuickPatientName(e.target.value)}
                      placeholder="الاسم بالكامل"
                      className="h-9 text-xs bg-background"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[0.6875rem] font-bold">رقم الهاتف (اختياري)</Label>
                    <Input
                      value={quickPatientPhone}
                      onChange={(e) => setQuickPatientPhone(e.target.value)}
                      placeholder="010..."
                      className="h-9 text-xs bg-background font-mono"
                      dir="ltr"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[0.6875rem] font-bold">نوع فحص الأشعة</Label>
                    <select
                      value={quickStudyId}
                      onChange={(e) => setQuickStudyId(e.target.value)}
                      className="w-full h-9 rounded-lg border border-border bg-background px-2.5 text-xs font-bold"
                    >
                      {radiologyCatalog.length > 0 && (
                        <optgroup label={`الأشعة المسجلة في الإعدادات (${radiologyCatalog.length})`}>
                          {radiologyCatalog.map((t) => (
                            <option key={t.id} value={`clinic_rad:${t.id}`}>
                              {t.name}{canViewMoney ? ` (${t.price} ج.م)` : ''}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <optgroup label="القوالب التشخيصية الجاهزة">
                        {RADIOLOGY_REPORT_TEMPLATES.map((tpl) => (
                          <option key={tpl.id} value={tpl.id}>
                            {tpl.name}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button type="submit" disabled={creatingQuick} className="rounded-xl text-xs font-bold gap-1.5 cursor-pointer">
                    <Plus className="w-3.5 h-3.5" />
                    <span>{creatingQuick ? 'جاري الإنشاء...' : 'بدء كتابة التقرير'}</span>
                  </Button>
                </div>
              </form>

              {tests.some((t) => t.category === 'radiology' && t.isActive !== false) && (
                <div className="space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <h4 className="text-xs font-black text-primary">
                      فحوصات الأشعة المسجلة من الإعدادات ({radiologyCatalog.length})
                    </h4>
                    <div className="relative w-full sm:w-64">
                      <Search className="w-3.5 h-3.5 text-muted-foreground absolute right-2.5 top-2.5" />
                      <Input
                        value={radSearch}
                        onChange={(e) => setRadSearch(e.target.value)}
                        placeholder="ابحث في فحوصات الأشعة..."
                        className="h-8 pr-8 text-[0.6875rem]"
                      />
                    </div>
                  </div>
                  <MotionStagger className="grid sm:grid-cols-2 gap-3">
                    {radiologyCatalog.map((t) => (
                      <MotionStaggerItem
                        key={t.id}
                        className="rounded-2xl border border-primary/20 p-3.5 bg-card hover:border-primary/40 transition flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-black truncate">{t.name}</p>
                          <p className="text-[0.625rem] text-muted-foreground mt-0.5">
                            {canViewMoney && <><span className="font-mono font-bold text-primary">{t.price} ج.م</span> • </>}{t.modality || t.sampleType || 'أشعة'}
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setQuickStudyId(`clinic_rad:${t.id}`)}
                          className="h-7 px-2.5 rounded-lg text-[0.625rem] font-bold border-primary/30 text-primary shrink-0 cursor-pointer"
                        >
                          اختيار
                        </Button>
                      </MotionStaggerItem>
                    ))}
                  </MotionStagger>
                </div>
              )}

              <div className="space-y-2.5">
                <h4 className="text-xs font-black text-muted-foreground">قوالب الأشعة التشخيصية الجاهزة</h4>
                <MotionStagger className="grid sm:grid-cols-2 gap-3">
                  {RADIOLOGY_REPORT_TEMPLATES.map((tpl) => (
                    <MotionStaggerItem
                      key={tpl.id}
                      className="rounded-2xl border border-border p-3.5 bg-card hover:border-primary/40 transition flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-black truncate">{tpl.name}</p>
                        <p className="text-[0.625rem] text-muted-foreground mt-0.5">{tpl.modality}</p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setQuickStudyId(tpl.id)}
                        className="h-7 px-2.5 rounded-lg text-[0.625rem] font-bold border-primary/30 text-primary shrink-0 cursor-pointer"
                      >
                        اختيار
                      </Button>
                    </MotionStaggerItem>
                  ))}
                </MotionStagger>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
                <div>
                  <h2 className="text-lg font-black">{getLabDisplayPatientName(selectedOrder, clinic?.labPermissions)}</h2>
                  <p className="text-xs text-muted-foreground">
                    طلب: <span className="font-mono">{selectedOrder.orderNumber}</span> • التاريخ: {selectedOrder.orderDate}
                  </p>
                  <p className="text-xs font-bold text-cyan-700 dark:text-cyan-300 mt-1">
                    الفحص المطلوب: {(selectedOrder.tests || []).map((t) => t.testName).join('، ')}
                  </p>
                </div>
                <BarcodeSvg value={selectedOrder.patientCode || selectedOrder.orderNumber} mode={clinic?.patientCodeType || 'qr'} height={36} />
              </div>

              <div className="grid sm:grid-cols-2 gap-3 bg-muted/40 p-3 rounded-2xl print:hidden">
                <div className="space-y-1">
                  <Label className="text-[0.6875rem] font-bold flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-cyan-600" />
                    <span>قالب تقرير الأشعة</span>
                  </Label>
                  <select
                    onChange={(e) => {
                      const tpl = RADIOLOGY_REPORT_TEMPLATES.find((t) => t.id === e.target.value)
                      if (tpl) {
                        setModality(tpl.modality)
                        setFindings(tpl.defaultFindings)
                        setImpression(tpl.defaultImpression)
                        setRecommendations(tpl.defaultRecommendations)
                      }
                    }}
                    className="w-full h-9 rounded-xl border border-border bg-background px-3 text-xs font-bold"
                  >
                    {RADIOLOGY_REPORT_TEMPLATES.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label className="text-[0.6875rem] font-bold">نوع الجهاز (Modality)</Label>
                  <Input value={modality} onChange={(e) => setModality(e.target.value)} className="h-9 text-xs font-bold" />
                </div>
              </div>

              <div className="space-y-3">
                <div className="space-y-1">
                  <Label className="text-xs font-bold">التقرير التفصيلي (Findings)</Label>
                  <textarea
                    rows={5}
                    value={findings}
                    onChange={(e) => setFindings(e.target.value)}
                    dir="ltr"
                    className="w-full rounded-xl border border-border bg-background p-3 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-bold">الخلاصة الطبية (Impression)</Label>
                  <textarea
                    rows={2}
                    value={impression}
                    onChange={(e) => setImpression(e.target.value)}
                    dir="ltr"
                    className="w-full rounded-xl border border-border bg-background p-3 text-xs font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-bold">التوصيات (Recommendations)</Label>
                  <Input value={recommendations} onChange={(e) => setRecommendations(e.target.value)} dir="ltr" className="h-9 text-xs" />
                </div>
              </div>

              {/* Radiology File / Image Upload */}
              <div className="space-y-2 border-t border-border pt-4">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-black flex items-center gap-1.5">
                    <ImageIcon className="w-4 h-4 text-primary" />
                    <span>ملفات وصور الأشعة ({attachments.length})</span>
                  </Label>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold cursor-pointer print:hidden">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploading ? 'جاري الرفع...' : 'رفع صورة أشعة'}</span>
                    <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={handleUploadFiles} className="hidden" />
                  </label>
                </div>

                {attachments.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {attachments.map((att, idx) => (
                      <div key={idx} className="relative rounded-2xl overflow-hidden border border-border bg-black/5">
                        <a href={att.url} target="_blank" rel="noopener noreferrer">
                          <img src={att.url} alt={att.name} className="w-full h-36 object-cover" />
                        </a>
                        <button
                          type="button"
                          onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                          className="absolute top-2 left-2 p-1 rounded-lg bg-black/60 text-white hover:bg-rose-600 print:hidden cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border print:hidden">
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" disabled={saving} onClick={() => handleSave(false)} variant="outline" className="rounded-xl text-xs font-bold gap-1.5 cursor-pointer">
                    <Save className="w-3.5 h-3.5" />
                    <span>حفظ</span>
                  </Button>
                  <Button type="button" disabled={saving} onClick={() => handleSave(true)} className="rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold gap-1.5 cursor-pointer">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{isLabOrderResultFinal(selectedOrder) ? 'حفظ التعديل' : 'حفظ واعتماد الأشعة'}</span>
                  </Button>
                  <Button type="button" disabled={saving} onClick={() => handleSave(true, true)} className="rounded-xl bg-[#082544] hover:bg-[#082544]/90 text-white text-xs font-bold gap-1.5 cursor-pointer">
                    <Printer className="w-3.5 h-3.5" />
                    <span>حفظ وطباعة</span>
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" onClick={() => window.print()} className="rounded-xl text-xs font-bold gap-1.5 cursor-pointer">
                    <Printer className="w-3.5 h-3.5" />
                    <span>طباعة فقط</span>
                  </Button>
                  <Button type="button" disabled={sendingWa} onClick={handleSendWhatsApp} className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1.5 cursor-pointer">
                    <Send className="w-3.5 h-3.5" />
                    <span>{sendingWa ? 'جاري الإرسال...' : 'إرسال واتساب'}</span>
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Live Radiology Report Preview Panel (inline like PrescriptionEditor) */}
        <div className="xl:col-span-4 yalla-card p-4 space-y-3 xl:sticky xl:top-20">
          <div className="flex items-center justify-between border-b border-border pb-2.5">
            <h3 className="text-xs font-black text-[#082544] dark:text-white flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5 text-[#087BFF]" />
              <span>معاينة وتصميم تقرير الأشعة</span>
            </h3>
          </div>
          <ReportDesignControls
            clinic={clinic}
            templateMode={reportTemplateMode}
            setTemplateMode={setReportTemplateMode}
            pageSize={reportPageSize}
            setPageSize={setReportPageSize}
            showHeaderFooter={showHeaderFooter}
            setShowHeaderFooter={setShowHeaderFooter}
            showQrCode={showQrCode}
            setShowQrCode={setShowQrCode}
            showSignature={showSignature}
            setShowSignature={setShowSignature}
            onPrint={selectedOrder ? () => window.print() : undefined}
          />
          {!selectedOrder ? (
            <p className="text-xs text-muted-foreground py-12 text-center">اختر طلب أشعة لعرض معاينة التقرير.</p>
          ) : (
            <div className="rounded-2xl border border-border bg-slate-100 dark:bg-slate-900 p-2 overflow-y-auto max-h-[640px]">
              <div style={{ zoom: 0.44 }} className="mx-auto">
                <A4LabReport
                  clinic={clinic}
                  reportType="radiology"
                  patientName={getLabDisplayPatientName(selectedOrder, clinic?.labPermissions)}
                  patientCode={selectedOrder.patientCode}
                  orderNumber={selectedOrder.orderNumber}
                  reportTitle={(selectedOrder.tests || []).map((t) => t.testName).join(' • ')}
                  date={selectedOrder.orderDate}
                  approvedBy={existingResult?.approvedBy}
                  radiologyModality={modality}
                  radiologyFindings={findings}
                  radiologyImpression={impression}
                  radiologyRecommendations={recommendations}
                  templateMode={reportTemplateMode}
                  designStyle={reportDesignStyle}
                  accentColor={reportAccentColor || undefined}
                  pageSize={reportPageSize}
                  showHeaderFooter={showHeaderFooter}
                  showQrCode={showQrCode}
                  showSignature={showSignature}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Print-Only Prescription-Style A4 Radiology Report */}
      {selectedOrder && (
        <div className="hidden print:block">
          <A4LabReport
            clinic={clinic}
            reportType="radiology"
            patientName={getLabDisplayPatientName(selectedOrder, clinic?.labPermissions)}
            patientCode={selectedOrder.patientCode}
            orderNumber={selectedOrder.orderNumber}
            reportTitle={(selectedOrder.tests || []).map((t) => t.testName).join(' • ')}
            date={selectedOrder.orderDate}
            approvedBy={existingResult?.approvedBy}
            radiologyModality={modality}
            radiologyFindings={findings}
            radiologyImpression={impression}
            radiologyRecommendations={recommendations}
            templateMode={reportTemplateMode}
            designStyle={reportDesignStyle}
            accentColor={reportAccentColor || undefined}
            pageSize={reportPageSize}
            showHeaderFooter={showHeaderFooter}
            showQrCode={showQrCode}
            showSignature={showSignature}
          />
        </div>
      )}
    </div>
  )
}
