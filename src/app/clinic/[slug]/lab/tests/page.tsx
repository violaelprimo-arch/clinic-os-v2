'use client'

import { useCanViewMoney } from '@/lib/use-can-view-money'
import React, { use, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import {
  FlaskConical,
  Plus,
  Printer,
  Send,
  Save,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  Sparkles,
  Eye,
  X,
  Search,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { LAB_REPORT_TEMPLATES, evaluateLabFlag } from '@/lib/lab-templates'
import { BarcodeSvg } from '@/components/clinic/lab/BarcodeSvg'
import { A4LabReport, ReportDesignControls, type LabReportDesignStyle } from '@/components/clinic/lab/A4LabReport'
import { loadClinicProfile } from '@/lib/clinic-profile-client'
import {
  getLabDisplayPatientName,
  isLabOrderPendingResult,
  isLabOrderPerformed,
  isLabOrderResultFinal,
  type LabOrder,
  type LabResultRecord,
  type LabResultRow,
  type LabTestDefinition,
} from '@/lib/clinic-erp'
import { fetchLabSnapshot, labMutation, useLabOfflineReload } from '@/lib/offline/lab-offline'
import { isQueuedResponse } from '@/lib/offline/offline-fetch'
import { LabResultQueueList, type LabResultListTab } from '@/components/clinic/lab/LabResultQueueList'
import { sendLabResultOnWhatsApp } from '@/components/clinic/lab/send-lab-result'

export default function LabTestsWorkspacePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const canViewMoney = useCanViewMoney(slug)
  const searchParams = useSearchParams()
  const queryOrderId = searchParams.get('orderId') || ''

  const [orders, setOrders] = useState<LabOrder[]>([])
  const [results, setResults] = useState<LabResultRecord[]>([])
  const [tests, setTests] = useState<LabTestDefinition[]>([])
  const [selectedOrderId, setSelectedOrderId] = useState<string>('')
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('cbc')
  const [rows, setRows] = useState<LabResultRow[]>([])
  const [notes, setNotes] = useState('')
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
  const [testSearch, setTestSearch] = useState('')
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

  useEffect(() => {
    try {
      localStorage.setItem(
        `clinic_${slug}_lab_report_design`,
        JSON.stringify({
          designStyle: reportDesignStyle,
          pageSize: reportPageSize,
          accentColor: reportAccentColor,
          showHeaderFooter,
          showQrCode,
          showSignature,
        }),
      )
    } catch {}
  }, [slug, reportDesignStyle, reportPageSize, reportAccentColor, showHeaderFooter, showQrCode, showSignature])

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
        const labOrders = ((data.orders || []) as LabOrder[]).filter((o) => o.orderType !== 'radiology')
        setOrders(labOrders)
        setResults((data.results || []) as LabResultRecord[])
        setTests((data.tests || []) as LabTestDefinition[])

        // Only orders the patient has actually done can get a result.
        const linked = queryOrderId ? labOrders.find((o) => o.id === queryOrderId) : null
        if (linked && isLabOrderPerformed(linked)) {
          setSelectedOrderId(linked.id)
          setListTab(isLabOrderResultFinal(linked) ? 'final' : 'pending')
        } else if (!selectedOrderId) {
          const firstPending = labOrders.find((o) => isLabOrderPendingResult(o))
          if (firstPending) setSelectedOrderId(firstPending.id)
        }
        return labOrders
      }
    } catch {
      toast.error('تعذر تحميل بيانات التحاليل')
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

  // Populate rows when order changes or existing result loads
  useEffect(() => {
    if (!selectedOrder) return
    if (existingResult && Array.isArray(existingResult.rows) && existingResult.rows.length > 0) {
      setRows(existingResult.rows)
      setNotes(existingResult.notes || '')
      return
    }
    const orderNames = (selectedOrder.tests || []).map((t) => t.testName.toLowerCase()).join(' ')
    const matchedTpl =
      LAB_REPORT_TEMPLATES.find(
        (tpl) =>
          orderNames.includes(tpl.code.toLowerCase()) ||
          orderNames.includes(tpl.name.toLowerCase()) ||
          orderNames.includes(tpl.id),
      ) || LAB_REPORT_TEMPLATES[0]
    setSelectedTemplateId(matchedTpl.id)
    setRows(
      matchedTpl.rows.map((r) => ({
        parameter: r.parameter,
        value: '',
        unit: r.unit,
        referenceRange: r.referenceRange,
        flag: 'normal',
        critical: false,
      })),
    )
    setNotes('')
  }, [selectedOrderId, existingResult?.id])

  const labCatalog = useMemo(() => {
    const q = testSearch.trim().toLowerCase()
    return tests.filter((t) => {
      if ((t.category || 'lab') === 'radiology' || t.isActive === false) return false
      if (!q) return true
      return t.name.toLowerCase().includes(q) || (t.code && t.code.toLowerCase().includes(q))
    })
  }, [tests, testSearch])

  const filteredTemplates = useMemo(() => {
    const q = testSearch.trim().toLowerCase()
    if (!q) return LAB_REPORT_TEMPLATES
    return LAB_REPORT_TEMPLATES.filter(
      (tpl) =>
        tpl.name.toLowerCase().includes(q) ||
        tpl.nameEn.toLowerCase().includes(q) ||
        tpl.code.toLowerCase().includes(q),
    )
  }, [testSearch])

  const applyTemplate = (tplId: string) => {
    setSelectedTemplateId(tplId)
    if (tplId.startsWith('clinic_test:')) {
      const testId = tplId.slice('clinic_test:'.length)
      const clinicTest = labCatalog.find((t) => t.id === testId)
      if (!clinicTest) return
      const nameLower = clinicTest.name.toLowerCase()
      const codeLower = String(clinicTest.code || '').toLowerCase()
      const matchedTpl = LAB_REPORT_TEMPLATES.find(
        (t) =>
          (codeLower && t.code.toLowerCase() === codeLower) ||
          nameLower.includes(t.code.toLowerCase()) ||
          nameLower.includes(t.id),
      )
      if (matchedTpl) {
        setRows(
          matchedTpl.rows.map((r) => ({
            parameter: r.parameter,
            value: '',
            unit: r.unit,
            referenceRange: r.referenceRange,
            flag: 'normal',
            critical: false,
          })),
        )
      } else {
        setRows([
          {
            parameter: clinicTest.name,
            value: '',
            unit: '',
            referenceRange: '',
            flag: 'normal',
            critical: false,
          },
        ])
      }
      return
    }
    const tpl = LAB_REPORT_TEMPLATES.find((t) => t.id === tplId)
    if (!tpl) return
    setSelectedTemplateId(tplId)
    setRows(
      tpl.rows.map((r) => ({
        parameter: r.parameter,
        value: '',
        unit: r.unit,
        referenceRange: r.referenceRange,
        flag: 'normal',
        critical: false,
      })),
    )
  }

  const updateRowValue = (idx: number, val: string) => {
    setRows((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r
        const { flag, critical } = evaluateLabFlag(val, r.referenceRange)
        return { ...r, value: val, flag, critical }
      }),
    )
  }

  const printSoon = () => {
    // Give React a frame to paint the print-only report before opening the dialog.
    window.setTimeout(() => window.print(), 250)
  }

  const handleSaveResult = async (approve: boolean, print = false) => {
    if (!selectedOrder) return toast.error('اختر طلباً أولاً')
    const savedOrderId = selectedOrder.id
    const wasFinal = isLabOrderResultFinal(selectedOrder)
    setSaving(true)
    try {
      const body = {
        action: 'save_result',
        orderId: savedOrderId,
        resultId: existingResult?.id,
        resultType: 'lab',
        rows,
        notes,
        approve,
      }
      let res = await labMutation(slug, body)
      let approvedNow = approve
      // Staff who cannot approve can still save and print a draft.
      if (!isQueuedResponse(res) && res.status === 403 && approve && print) {
        res = await labMutation(slug, { ...body, approve: false })
        approvedNow = false
      }
      if (!isQueuedResponse(res)) {
        const data = await res.json().catch(() => ({}))
        if (!res.ok) return toast.error(data.error || 'تعذر حفظ النتيجة')
      }
      if (print) {
        // Print now, while this patient's result is still on screen.
        window.print()
      }
      if (approvedNow && wasFinal) {
        toast.success('تم حفظ التعديل على النتيجة المعتمدة')
        await loadData()
      } else if (approvedNow) {
        toast.success('تم اعتماد النتيجة ونقلها لقائمة "جاهزة للطباعة"')
        const fresh = await loadData()
        const next = fresh.find((o) => o.id !== savedOrderId && isLabOrderPendingResult(o))
        setListTab('pending')
        setSelectedOrderId(next?.id || '')
      } else {
        toast.success(print ? 'اتحفظت المسودة واتبعتت للطباعة' : 'تم حفظ مسودة التحليل بنجاح')
        await loadData()
      }
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    } finally {
      setSaving(false)
    }
  }

  const handleCompleteSample = async (order: LabOrder) => {
    const res = await labMutation(slug, { action: 'queue_action', orderId: order.id, queueAction: 'complete_sample' })
    if (!isQueuedResponse(res)) {
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return toast.error(data.error || 'تعذر تسجيل إتمام السحب')
    }
    toast.success('تم تسجيل إتمام السحب، اكتب النتيجة')
    await loadData()
    setListTab('pending')
    setSelectedOrderId(order.id)
  }

  const handleSendWhatsApp = async () => {
    if (!selectedOrder) return
    setSendingWa(true)
    const lines = rows
      .filter((r) => r.value.trim())
      .map((r) => `• ${r.parameter}: ${r.value} ${r.unit} (${r.referenceRange || '-'})`)
      .join('\n')
    const message = `نتائج التحاليل الطبية - ${selectedOrder.patientName}\nرقم الطلب: ${selectedOrder.orderNumber}\n${lines}${notes ? `\nملاحظات: ${notes}` : ''}`
    try {
      await sendLabResultOnWhatsApp({ slug, order: selectedOrder, fallbackMessage: message })
    } finally {
      setSendingWa(false)
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <FlaskConical className="w-5 h-5 text-primary" />
            <span>التحاليل الطبية وإصدار التقارير</span>
          </h1>
          <p className="text-xs text-muted-foreground">
            استقبال المريض تلقائياً من الاستقبال، اختيار نوع التحليل، الحساب التلقائي للنسب المرتفعة والمنخفضة، والطباعة بتصميم الروشتة أو الإرسال عبر واتساب.
          </p>
        </div>
      </div>

      {/* Live Entered Patient Banner from Reception */}
      {activeReceptionPatient && (
        <div className="rounded-2xl border border-primary/40 bg-primary/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden shadow-xs">
          <div className="flex items-center gap-3">
            <span className="w-3 h-3 rounded-full bg-primary animate-ping" />
            <div>
              <span className="text-[0.6875rem] font-black text-primary block">
                مريض داخل غرفة المعمل الآن (من لوحة الاستقبال):
              </span>
              <span className="text-sm font-black text-foreground">
                #{activeReceptionPatient.labQueueNumber} • {getLabDisplayPatientName(activeReceptionPatient, clinic?.labPermissions)} —{' '}
                {(activeReceptionPatient.tests || []).map((t) => t.testName).join('، ')}
              </span>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => void handleCompleteSample(activeReceptionPatient)}
            className="rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold cursor-pointer shadow-xs"
          >
            تسجيل إتمام السحب وكتابة النتيجة
          </Button>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-5 items-start print:hidden">
        {/* Orders Sidebar */}
        <div className="lg:col-span-4 xl:col-span-3 yalla-card p-4 space-y-2.5 print:hidden">
          <LabResultQueueList
            kind="lab"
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
        </div>

        {/* Report Editor & Printable Sheet */}
        <div className="lg:col-span-8 xl:col-span-5 yalla-card p-5 space-y-5">
          {!selectedOrder ? (
            <p className="text-xs text-muted-foreground py-12 text-center leading-relaxed">
              اختار مريض من القائمة لكتابة نتيجة التحليل.
              <br />
              الطلب بيظهر هنا بعد ما المعمل يسجل إتمام سحب العينة.
            </p>
          ) : (
            <>
              {/* Report Header (Visible in Print too) */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
                <div>
                  <h2 className="text-lg font-black text-foreground">{getLabDisplayPatientName(selectedOrder, clinic?.labPermissions)}</h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    طلب: <span className="font-mono">{selectedOrder.orderNumber}</span> • التاريخ: {selectedOrder.orderDate}
                    {selectedOrder.patientCode ? ` • كود المريض: ${selectedOrder.patientCode}` : ''}
                  </p>
                  <p className="text-xs font-bold text-primary mt-1">
                    التحاليل المطلوبة: {(selectedOrder.tests || []).map((t) => t.testName).join('، ')}
                  </p>
                </div>
                <BarcodeSvg value={selectedOrder.patientCode || selectedOrder.orderNumber} height={36} />
              </div>

              {/* Template & Test Search Selector */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-muted/40 p-3 rounded-2xl print:hidden">
                <div className="flex items-center gap-2 flex-wrap flex-1 min-w-[240px]">
                  <span className="text-xs font-black flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-primary" />
                    <span>قالب / تحليل من الإعدادات:</span>
                  </span>
                  <div className="relative w-44">
                    <Search className="w-3.5 h-3.5 text-muted-foreground absolute right-2.5 top-2.5" />
                    <Input
                      value={testSearch}
                      onChange={(e) => setTestSearch(e.target.value)}
                      placeholder="ابحث عن تحليل..."
                      className="h-8 pr-8 text-[0.6875rem] bg-background"
                    />
                  </div>
                  <select
                    value={selectedTemplateId}
                    onChange={(e) => applyTemplate(e.target.value)}
                    className="h-8 rounded-xl border border-border bg-background px-3 text-xs font-bold"
                  >
                    <optgroup label="القوالب القياسية الجاهزة">
                      {filteredTemplates.map((tpl) => (
                        <option key={tpl.id} value={tpl.id}>
                          {tpl.name}
                        </option>
                      ))}
                    </optgroup>
                    {labCatalog.length > 0 && (
                      <optgroup label={`التحاليل المسجلة في الإعدادات (${labCatalog.length})`}>
                        {labCatalog.map((t) => (
                          <option key={t.id} value={`clinic_test:${t.id}`}>
                            {t.name}{canViewMoney ? ` (${t.price} ج.م)` : ''}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setRows((prev) => [...prev, { parameter: '', value: '', unit: '', referenceRange: '', flag: 'normal' }])
                  }
                  className="h-8 rounded-xl text-xs font-bold gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة صف</span>
                </Button>
              </div>

              {/* Results Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="py-2 text-right font-bold">التحليل / المؤشر</th>
                      <th className="py-2 text-right font-bold">النتيجة</th>
                      <th className="py-2 text-right font-bold">الوحدة</th>
                      <th className="py-2 text-right font-bold">المعدل الطبيعي</th>
                      <th className="py-2 text-center font-bold">التقييم</th>
                      <th className="py-2 w-8 print:hidden" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {rows.map((r, idx) => (
                      <tr key={idx}>
                        <td className="py-2 pl-2">
                          <Input
                            value={r.parameter}
                            onChange={(e) =>
                              setRows((prev) => prev.map((x, i) => (i === idx ? { ...x, parameter: e.target.value } : x)))
                            }
                            className="h-8 text-xs font-bold print:border-0 print:px-0"
                          />
                        </td>
                        <td className="py-2 pl-2 w-28">
                          <Input
                            value={r.value}
                            onChange={(e) => updateRowValue(idx, e.target.value)}
                            placeholder="0.0"
                            className={`h-8 text-xs font-mono font-black print:border-0 print:px-0 ${
                              r.flag === 'critical' || r.flag === 'high'
                                ? 'text-rose-600 border-rose-500/50'
                                : r.flag === 'low'
                                ? 'text-amber-600 border-amber-500/50'
                                : ''
                            }`}
                          />
                        </td>
                        <td className="py-2 pl-2 w-24">
                          <Input
                            value={r.unit}
                            onChange={(e) =>
                              setRows((prev) => prev.map((x, i) => (i === idx ? { ...x, unit: e.target.value } : x)))
                            }
                            className="h-8 text-xs print:border-0 print:px-0"
                          />
                        </td>
                        <td className="py-2 pl-2 w-32">
                          <Input
                            value={r.referenceRange || ''}
                            onChange={(e) =>
                              setRows((prev) => prev.map((x, i) => (i === idx ? { ...x, referenceRange: e.target.value } : x)))
                            }
                            className="h-8 text-xs font-mono print:border-0 print:px-0"
                          />
                        </td>
                        <td className="py-2 text-center">
                          {r.flag === 'critical' ? (
                            <Badge className="bg-rose-600 text-white text-[0.625rem] gap-1">
                              <AlertTriangle className="w-3 h-3" />
                              حرج
                            </Badge>
                          ) : r.flag === 'high' ? (
                            <Badge className="bg-rose-500/15 text-rose-700 border-0 text-[0.625rem]">مرتفع ↑</Badge>
                          ) : r.flag === 'low' ? (
                            <Badge className="bg-amber-500/15 text-amber-700 border-0 text-[0.625rem]">منخفض ↓</Badge>
                          ) : (
                            <Badge className="bg-emerald-500/15 text-emerald-700 border-0 text-[0.625rem]">طبيعي</Badge>
                          )}
                        </td>
                        <td className="py-2 print:hidden">
                          <button
                            type="button"
                            onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-muted-foreground hover:text-rose-600 p-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Notes */}
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">ملاحظات المعمل / التفسير الطبي</Label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="أضف أي ملاحظات طبية أو تعليق على النتيجة..."
                  className="w-full rounded-xl border border-border bg-background p-3 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500/20"
                />
              </div>

              {/* Actions Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border print:hidden">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveResult(false)}
                    variant="outline"
                    className="rounded-xl text-xs font-bold gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>حفظ</span>
                  </Button>
                  <Button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveResult(true)}
                    className="rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold gap-1.5 cursor-pointer shadow-xs"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{isLabOrderResultFinal(selectedOrder) ? 'حفظ التعديل' : 'حفظ واعتماد التقرير'}</span>
                  </Button>
                  <Button
                    type="button"
                    disabled={saving}
                    onClick={() => handleSaveResult(true, true)}
                    className="rounded-xl bg-[#082544] hover:bg-[#082544]/90 text-white text-xs font-bold gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>حفظ وطباعة</span>
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => window.print()}
                    className="rounded-xl text-xs font-bold gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>طباعة فقط</span>
                  </Button>
                  <Button
                    type="button"
                    disabled={sendingWa}
                    onClick={handleSendWhatsApp}
                    className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{sendingWa ? 'جاري الإرسال...' : 'إرسال واتساب'}</span>
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Live Report Preview Panel (inline like PrescriptionEditor) */}
        <div className="xl:col-span-4 yalla-card p-4 space-y-3 xl:sticky xl:top-20">
          <div className="flex items-center justify-between border-b border-border pb-2.5">
            <h3 className="text-xs font-black text-[#082544] dark:text-white flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5 text-[#087BFF]" />
              <span>معاينة وتصميم تقرير النتائج</span>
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
            <p className="text-xs text-muted-foreground py-12 text-center">اختر طلباً لعرض معاينة التقرير.</p>
          ) : (
            <div className="rounded-2xl border border-border bg-slate-100 dark:bg-slate-900 p-2 overflow-y-auto max-h-[640px]">
              <div style={{ zoom: 0.44 }} className="mx-auto">
                <A4LabReport
                  clinic={clinic}
                  reportType="lab"
                  patientName={getLabDisplayPatientName(selectedOrder, clinic?.labPermissions)}
                  patientCode={selectedOrder.patientCode}
                  orderNumber={selectedOrder.orderNumber}
                  reportTitle={(selectedOrder.tests || []).map((t) => t.testName).join(' • ')}
                  date={selectedOrder.orderDate}
                  approvedBy={existingResult?.approvedBy}
                  rows={rows}
                  notes={notes}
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

      {/* Print-Only Prescription-Style A4 Lab Report */}
      {selectedOrder && (
        <div className="hidden print:block">
          <A4LabReport
            clinic={clinic}
            reportType="lab"
            patientName={getLabDisplayPatientName(selectedOrder, clinic?.labPermissions)}
            patientCode={selectedOrder.patientCode}
            orderNumber={selectedOrder.orderNumber}
            reportTitle={(selectedOrder.tests || []).map((t) => t.testName).join(' • ')}
            date={selectedOrder.orderDate}
            approvedBy={existingResult?.approvedBy}
            rows={rows}
            notes={notes}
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
