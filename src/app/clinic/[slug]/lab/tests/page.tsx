'use client'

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
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { LAB_REPORT_TEMPLATES, evaluateLabFlag } from '@/lib/lab-templates'
import { BarcodeSvg } from '@/components/clinic/lab/BarcodeSvg'
import type { LabOrder, LabResultRecord, LabResultRow, LabTestDefinition } from '@/lib/clinic-erp'

export default function LabTestsWorkspacePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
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

  // Add new lab test definition modal
  const [showCatalogModal, setShowCatalogModal] = useState(false)
  const [newTestName, setNewTestName] = useState('')
  const [newTestSample, setNewTestSample] = useState('دم')
  const [newTestPrice, setNewTestPrice] = useState('150')

  const loadData = async () => {
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        const labOrders = ((data.orders || []) as LabOrder[]).filter((o) => o.orderType !== 'radiology')
        setOrders(labOrders)
        setResults((data.results || []) as LabResultRecord[])
        setTests((data.tests || []) as LabTestDefinition[])

        if (queryOrderId && labOrders.some((o) => o.id === queryOrderId)) {
          setSelectedOrderId(queryOrderId)
        } else if (!selectedOrderId) {
          const active =
            labOrders.find((o) => o.status === 'sample_collected' || o.status === 'in_analysis') ||
            labOrders[0]
          if (active) setSelectedOrderId(active.id)
        }
      }
    } catch {
      toast.error('تعذر تحميل بيانات التحاليل')
    }
  }

  useEffect(() => {
    void loadData()
  }, [slug, queryOrderId])

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) || null,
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

  const applyTemplate = (tplId: string) => {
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

  const handleSaveResult = async (approve: boolean) => {
    if (!selectedOrder) return toast.error('اختر طلباً أولاً')
    setSaving(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_result',
          orderId: selectedOrder.id,
          resultId: existingResult?.id,
          resultType: 'lab',
          rows,
          notes,
          approve,
        }),
      })
      const data = await res.json()
      if (!res.ok) return toast.error(data.error || 'تعذر حفظ النتيجة')
      toast.success(approve ? 'تم حفظ واعتماد نتيجة التحليل بنجاح!' : 'تم حفظ مسودة التحليل بنجاح')
      await loadData()
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    } finally {
      setSaving(false)
    }
  }

  const handleSendWhatsApp = async () => {
    if (!selectedOrder) return
    if (!selectedOrder.patientPhone) {
      return toast.error('لا يوجد رقم هاتف مسجل لهذا المريض')
    }
    setSendingWa(true)
    const lines = rows
      .filter((r) => r.value.trim())
      .map((r) => `• ${r.parameter}: ${r.value} ${r.unit} (${r.referenceRange || '-'})`)
      .join('\n')
    const message = `نتائج التحاليل الطبية - ${selectedOrder.patientName}\nرقم الطلب: ${selectedOrder.orderNumber}\n${lines}${notes ? `\nملاحظات: ${notes}` : ''}`
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/whatsapp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send_custom',
          phone: selectedOrder.patientPhone,
          patientName: selectedOrder.patientName,
          message,
        }),
      })
      if (res.ok) {
        toast.success('تم إرسال نتيجة التحليل عبر واتساب بنجاح')
      } else {
        const waUrl = `https://wa.me/${selectedOrder.patientPhone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(message)}`
        window.open(waUrl, '_blank', 'noopener,noreferrer')
        toast.info('تم فتح واتساب لإرسال النتيجة مباشرة')
      }
    } catch {
      const waUrl = `https://wa.me/${selectedOrder.patientPhone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(message)}`
      window.open(waUrl, '_blank', 'noopener,noreferrer')
    } finally {
      setSendingWa(false)
    }
  }

  const handleCreateTestDef = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newTestName.trim()) return
    const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'upsert_test',
        name: newTestName.trim(),
        category: 'lab',
        sampleType: newTestSample,
        price: Number(newTestPrice) || 0,
      }),
    })
    if (res.ok) {
      toast.success('تمت إضافة التحليل إلى دليل المعمل')
      setNewTestName('')
      setShowCatalogModal(false)
      await loadData()
    } else {
      toast.error('تعذر إضافة التحليل')
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <FlaskConical className="w-5 h-5 text-teal-600" />
            <span>التحاليل الطبية وإصدار التقارير</span>
          </h1>
          <p className="text-xs text-muted-foreground">
            استقبال المريض تلقائياً من الاستقبال، اختيار نوع التحليل، الحساب التلقائي للنسب المرتفعة والمنخفضة، والطباعة أو الإرسال عبر واتساب.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setShowCatalogModal(true)}
          className="rounded-xl text-xs font-bold gap-1.5 border-teal-500/30 text-teal-700 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>إضافة تحليل لدليل الأسعار</span>
        </Button>
      </div>

      {/* Live Entered Patient Banner from Reception */}
      {activeReceptionPatient && (
        <div className="rounded-2xl border border-teal-500/40 bg-teal-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-3">
            <span className="w-3 h-3 rounded-full bg-teal-500 animate-ping" />
            <div>
              <span className="text-[11px] font-black text-teal-700 dark:text-teal-300 block">
                مريض داخل غرفة المعمل الآن (من لوحة الاستقبال):
              </span>
              <span className="text-sm font-black text-foreground">
                #{activeReceptionPatient.labQueueNumber} • {activeReceptionPatient.patientName} —{' '}
                {(activeReceptionPatient.tests || []).map((t) => t.testName).join('، ')}
              </span>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => setSelectedOrderId(activeReceptionPatient.id)}
            className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer"
          >
            فتح تقرير هذا المريض
          </Button>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Orders Sidebar */}
        <div className="lg:col-span-4 yalla-card p-4 space-y-2.5 print:hidden">
          <h3 className="text-xs font-black text-muted-foreground">طلبات التحاليل ({orders.length})</h3>
          <div className="space-y-1.5 max-h-[580px] overflow-y-auto">
            {orders.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">لا توجد طلبات تحاليل مسجلة.</p>
            ) : (
              orders.map((ord) => {
                const active = ord.id === selectedOrderId
                return (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => setSelectedOrderId(ord.id)}
                    className={`w-full text-right p-3 rounded-2xl border transition cursor-pointer ${
                      active ? 'border-teal-500 bg-teal-500/10' : 'border-border hover:bg-muted/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-xs truncate">
                        <span className="font-mono text-teal-700 dark:text-teal-300 ml-1">#{ord.labQueueNumber || '-'}</span>
                        {ord.patientName}
                      </span>
                      <Badge variant={ord.status === 'approved' ? 'default' : 'outline'} className="text-[10px]">
                        {ord.status === 'approved' ? 'معتمد' : ord.status === 'sample_collected' ? 'بالغرفة' : ord.orderDate}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-1 truncate">
                      {(ord.tests || []).map((t) => t.testName).join('، ')}
                    </p>
                  </button>
                )
              })
            )}
          </div>
        </div>

        {/* Report Editor & Printable Sheet */}
        <div className="lg:col-span-8 yalla-card p-5 space-y-5">
          {!selectedOrder ? (
            <p className="text-xs text-muted-foreground py-12 text-center">اختر مريضاً من القائمة لكتابة تقرير التحليل.</p>
          ) : (
            <>
              {/* Report Header (Visible in Print too) */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
                <div>
                  <h2 className="text-lg font-black text-foreground">{selectedOrder.patientName}</h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    طلب: <span className="font-mono">{selectedOrder.orderNumber}</span> • التاريخ: {selectedOrder.orderDate}
                    {selectedOrder.patientCode ? ` • كود المريض: ${selectedOrder.patientCode}` : ''}
                  </p>
                  <p className="text-xs font-bold text-teal-700 dark:text-teal-300 mt-1">
                    التحاليل المطلوبة: {(selectedOrder.tests || []).map((t) => t.testName).join('، ')}
                  </p>
                </div>
                <BarcodeSvg value={selectedOrder.patientCode || selectedOrder.orderNumber} height={36} />
              </div>

              {/* Template Selector */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-muted/40 p-3 rounded-2xl print:hidden">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-black flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-teal-600" />
                    <span>قالب التحليل الجاهز:</span>
                  </span>
                  <select
                    value={selectedTemplateId}
                    onChange={(e) => applyTemplate(e.target.value)}
                    className="h-9 rounded-xl border border-border bg-background px-3 text-xs font-bold"
                  >
                    {LAB_REPORT_TEMPLATES.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.name}
                      </option>
                    ))}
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
                            <Badge className="bg-rose-600 text-white text-[10px] gap-1">
                              <AlertTriangle className="w-3 h-3" />
                              حرج
                            </Badge>
                          ) : r.flag === 'high' ? (
                            <Badge className="bg-rose-500/15 text-rose-700 border-0 text-[10px]">مرتفع ↑</Badge>
                          ) : r.flag === 'low' ? (
                            <Badge className="bg-amber-500/15 text-amber-700 border-0 text-[10px]">منخفض ↓</Badge>
                          ) : (
                            <Badge className="bg-emerald-500/15 text-emerald-700 border-0 text-[10px]">طبيعي</Badge>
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
                    className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>حفظ واعتماد التقرير</span>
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
                    <span>طباعة التقرير</span>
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
      </div>

      {/* Add Test Catalog Modal */}
      {showCatalogModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateTestDef} className="bg-card border border-border rounded-3xl p-5 w-full max-w-md space-y-4">
            <h3 className="text-sm font-black">إضافة تحليل جديد لدليل المعمل</h3>
            <div className="space-y-1">
              <Label className="text-xs font-bold">اسم التحليل</Label>
              <Input value={newTestName} onChange={(e) => setNewTestName(e.target.value)} placeholder="مثال: وظائف كبد كاملة" className="h-9 text-xs" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs font-bold">نوع العينة</Label>
                <Input value={newTestSample} onChange={(e) => setNewTestSample(e.target.value)} className="h-9 text-xs" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold">السعر (ج.م)</Label>
                <Input type="number" value={newTestPrice} onChange={(e) => setNewTestPrice(e.target.value)} className="h-9 text-xs font-mono" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowCatalogModal(false)} className="rounded-xl text-xs">إلغاء</Button>
              <Button type="submit" className="rounded-xl bg-teal-600 text-white text-xs font-bold">حفظ التحليل</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
