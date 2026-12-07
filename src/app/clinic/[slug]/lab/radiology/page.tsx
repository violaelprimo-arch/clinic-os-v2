'use client'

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
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { RADIOLOGY_REPORT_TEMPLATES } from '@/lib/lab-templates'
import { BarcodeSvg } from '@/components/clinic/lab/BarcodeSvg'
import type { LabOrder, LabResultRecord, RadiologyAttachment } from '@/lib/clinic-erp'

export default function LabRadiologyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const searchParams = useSearchParams()
  const queryOrderId = searchParams.get('orderId') || ''

  const [orders, setOrders] = useState<LabOrder[]>([])
  const [results, setResults] = useState<LabResultRecord[]>([])
  const [selectedOrderId, setSelectedOrderId] = useState<string>('')
  const [modality, setModality] = useState('X-Ray')
  const [findings, setFindings] = useState('')
  const [impression, setImpression] = useState('')
  const [recommendations, setRecommendations] = useState('')
  const [attachments, setAttachments] = useState<RadiologyAttachment[]>([])
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [sendingWa, setSendingWa] = useState(false)

  const loadData = async () => {
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        const radOrders = ((data.orders || []) as LabOrder[]).filter((o) => o.orderType === 'radiology')
        setOrders(radOrders)
        setResults((data.results || []) as LabResultRecord[])
        if (queryOrderId && radOrders.some((o) => o.id === queryOrderId)) {
          setSelectedOrderId(queryOrderId)
        } else if (!selectedOrderId && radOrders[0]) {
          const active =
            radOrders.find((o) => o.status === 'sample_collected' || o.status === 'in_analysis') ||
            radOrders[0]
          if (active) setSelectedOrderId(active.id)
        }
      }
    } catch {
      toast.error('تعذر تحميل بيانات الأشعة')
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

  const handleSave = async (approve: boolean) => {
    if (!selectedOrder) return toast.error('اختر مريضاً أولاً')
    setSaving(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_result',
          orderId: selectedOrder.id,
          resultId: existingResult?.id,
          resultType: 'radiology',
          radiologyModality: modality,
          radiologyFindings: findings,
          radiologyImpression: impression,
          radiologyRecommendations: recommendations,
          radiologyAttachments: attachments,
          notes: impression,
          approve,
        }),
      })
      const data = await res.json()
      if (!res.ok) return toast.error(data.error || 'تعذر حفظ تقرير الأشعة')
      toast.success(approve ? 'تم حفظ واعتماد تقرير الأشعة!' : 'تم حفظ مسودة تقرير الأشعة')
      await loadData()
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    } finally {
      setSaving(false)
    }
  }

  const handleSendWhatsApp = async () => {
    if (!selectedOrder) return
    if (!selectedOrder.patientPhone) return toast.error('لا يوجد رقم هاتف مسجل لهذا المريض')
    setSendingWa(true)
    const imageLinks = attachments.map((a, i) => `صورة ${i + 1}: ${a.url}`).join('\n')
    const message = `تقرير الأشعة (${modality}) - ${selectedOrder.patientName}\nرقم الطلب: ${selectedOrder.orderNumber}\nالنتيجة / الخلاصة:\n${impression}\n${imageLinks}`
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
        toast.success('تم إرسال تقرير الأشعة عبر واتساب')
      } else {
        window.open(`https://wa.me/${selectedOrder.patientPhone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer')
        toast.info('تم فتح واتساب لإرسال التقرير')
      }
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
        <div className="rounded-2xl border border-cyan-500/40 bg-cyan-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
          <div>
            <span className="text-[11px] font-black text-cyan-700 dark:text-cyan-300 block">
              مريض داخل غرفة الأشعة الآن (من لوحة الاستقبال):
            </span>
            <span className="text-sm font-black">
              #{activeReceptionPatient.labQueueNumber} • {activeReceptionPatient.patientName} —{' '}
              {(activeReceptionPatient.tests || []).map((t) => t.testName).join('، ')}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => setSelectedOrderId(activeReceptionPatient.id)}
            className="rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-bold cursor-pointer"
          >
            فتح تقرير الأشعة
          </Button>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 yalla-card p-4 space-y-2.5 print:hidden">
          <h3 className="text-xs font-black text-muted-foreground">طلبات الأشعة ({orders.length})</h3>
          <div className="space-y-1.5 max-h-[580px] overflow-y-auto">
            {orders.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">
                لا توجد طلبات أشعة بعد. احجز طلباً من لوحة الاستقبال باختيار «أشعة».
              </p>
            ) : (
              orders.map((ord) => (
                <button
                  key={ord.id}
                  type="button"
                  onClick={() => setSelectedOrderId(ord.id)}
                  className={`w-full text-right p-3 rounded-2xl border transition cursor-pointer ${
                    ord.id === selectedOrderId ? 'border-cyan-500 bg-cyan-500/10' : 'border-border hover:bg-muted/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-xs truncate">
                      <span className="font-mono text-cyan-700 ml-1">#{ord.labQueueNumber || '-'}</span>
                      {ord.patientName}
                    </span>
                    <Badge variant="outline" className="text-[10px]">
                      {ord.radiologyModality || 'أشعة'}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1 truncate">
                    {(ord.tests || []).map((t) => t.testName).join('، ')}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-8 yalla-card p-5 space-y-5">
          {!selectedOrder ? (
            <p className="text-xs text-muted-foreground py-12 text-center">اختر طلب أشعة لكتابة التقرير ورفع الصور.</p>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
                <div>
                  <h2 className="text-lg font-black">{selectedOrder.patientName}</h2>
                  <p className="text-xs text-muted-foreground">
                    طلب: <span className="font-mono">{selectedOrder.orderNumber}</span> • التاريخ: {selectedOrder.orderDate}
                  </p>
                  <p className="text-xs font-bold text-cyan-700 dark:text-cyan-300 mt-1">
                    الفحص المطلوب: {(selectedOrder.tests || []).map((t) => t.testName).join('، ')}
                  </p>
                </div>
                <BarcodeSvg value={selectedOrder.patientCode || selectedOrder.orderNumber} height={36} />
              </div>

              <div className="grid sm:grid-cols-2 gap-3 bg-muted/40 p-3 rounded-2xl print:hidden">
                <div className="space-y-1">
                  <Label className="text-[11px] font-bold flex items-center gap-1">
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
                  <Label className="text-[11px] font-bold">نوع الجهاز (Modality)</Label>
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
                    <ImageIcon className="w-4 h-4 text-cyan-600" />
                    <span>ملفات وصور الأشعة ({attachments.length})</span>
                  </Label>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-bold cursor-pointer print:hidden">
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
                  <Button type="button" disabled={saving} onClick={() => handleSave(true)} className="rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-bold gap-1.5 cursor-pointer">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>حفظ واعتماد الأشعة</span>
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" onClick={() => window.print()} className="rounded-xl text-xs font-bold gap-1.5 cursor-pointer">
                    <Printer className="w-3.5 h-3.5" />
                    <span>طباعة التقرير</span>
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
      </div>
    </div>
  )
}
