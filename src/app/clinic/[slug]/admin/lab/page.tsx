'use client'

import React, { use, useEffect, useMemo, useState } from 'react'
import {
  FlaskConical,
  Plus,
  ClipboardList,
  TestTube2,
  FileCheck2,
  BarChart3,
  CheckCircle2,
  X,
  Search,
  Megaphone,
  SkipForward,
  Wallet,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import {
  LAB_STATUS_LABELS,
  LAB_STATUS_LABELS_EN,
  type InventoryItem,
  type LabOrder,
  type LabOrderStatus,
  type LabResultRow,
  type LabTestDefinition,
} from '@/lib/clinic-erp'
import { publishClinicQueueSignal } from '@/lib/queueSync'
import { useLanguage } from '@/context/LanguageContext'
import { serverMessage } from '@/lib/utils'

const LAB_FLOW_ORDER: LabOrderStatus[] = [
  'requested',
  'awaiting_sample',
  'sample_collected',
  'in_analysis',
  'ready_for_review',
  'approved',
  'delivered',
]

export default function LabPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const { isRtl, dir } = useLanguage()
  const currency = isRtl ? 'ج.م' : 'EGP'
  const numLocale = isRtl ? 'ar-EG' : 'en-US'
  const statusLabels: Record<string, string> = isRtl ? LAB_STATUS_LABELS : LAB_STATUS_LABELS_EN
  const [subTab, setSubTab] = useState<'overview' | 'tests' | 'orders' | 'samples' | 'results' | 'reports'>('overview')
  const [loading, setLoading] = useState(true)
  const [forbidden, setForbidden] = useState(false)

  const [tests, setTests] = useState<LabTestDefinition[]>([])
  const [orders, setOrders] = useState<LabOrder[]>([])
  const [summary, setSummary] = useState<any>({})
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([])

  // Test Definition Drawer
  const [testDrawerOpen, setTestDrawerOpen] = useState(false)
  const [testForm, setTestForm] = useState({
    name: '',
    code: '',
    sampleType: 'دم',
    price: '150',
    expectedDuration: '24 ساعة',
    prepInstructions: '',
    requiresFasting: false,
    supplies: [] as Array<{ itemId: string; itemName: string; quantity: number; unit: any }>,
  })
  const [savingTest, setSavingTest] = useState(false)

  // New Order Form
  const [patientQuery, setPatientQuery] = useState('')
  const [patientMatches, setPatientMatches] = useState<any[]>([])
  const [selectedPatient, setSelectedPatient] = useState<any | null>(null)
  const [manualPatientName, setManualPatientName] = useState('')
  const [manualPatientPhone, setManualPatientPhone] = useState('')
  const [selectedTestIds, setSelectedTestIds] = useState<string[]>([])
  const [orderPaymentStatus, setOrderPaymentStatus] = useState<'paid' | 'unpaid'>('unpaid')
  const [creatingOrder, setCreatingOrder] = useState(false)

  // Result Entry Modal
  const [resultOrder, setResultOrder] = useState<LabOrder | null>(null)
  const [resultRows, setResultRows] = useState<LabResultRow[]>([{ parameter: '', value: '', unit: '', referenceRange: '' }])
  const [resultNotes, setResultNotes] = useState('')
  const [resultPdfUrl, setResultPdfUrl] = useState('')
  const [savingResult, setSavingResult] = useState(false)

  const loadLab = async () => {
    setLoading(true)
    try {
      const [labRes, invRes] = await Promise.all([
        fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store', credentials: 'same-origin' }),
        fetch(`/api/clinic/${encodeURIComponent(slug)}/inventory`, { cache: 'no-store', credentials: 'same-origin' }).catch(() => null),
      ])
      if (labRes.status === 403) {
        setForbidden(true)
        setLoading(false)
        return
      }
      const data = await labRes.json().catch(() => ({}))
      if (labRes.ok) {
        setForbidden(false)
        setTests(data.tests || [])
        setOrders(data.orders || [])
        setSummary(data.summary || {})
      }
      if (invRes && invRes.ok) {
        const invData = await invRes.json().catch(() => ({}))
        setInventoryItems(invData.items || [])
      }
    } catch {
      toast.error((isRtl ? 'تعذر تحميل بيانات المعمل' : 'Could not load lab data'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    Promise.all([
      fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store', credentials: 'same-origin' }),
      fetch(`/api/clinic/${encodeURIComponent(slug)}/inventory`, { cache: 'no-store', credentials: 'same-origin' }).catch(() => null),
    ])
      .then(async ([labRes, invRes]) => {
        if (cancelled) return
        if (labRes.status === 403) {
          setForbidden(true)
          return
        }
        const data = await labRes.json().catch(() => ({}))
        if (!cancelled && labRes.ok) {
          setForbidden(false)
          setTests(data.tests || [])
          setOrders(data.orders || [])
          setSummary(data.summary || {})
        }
        if (!cancelled && invRes && invRes.ok) {
          const invData = await invRes.json().catch(() => ({}))
          setInventoryItems(invData.items || [])
        }
      })
      .catch(() => {
        if (!cancelled) toast.error((isRtl ? 'تعذر تحميل بيانات المعمل' : 'Could not load lab data'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [slug])

  useEffect(() => {
    const timer = setTimeout(async () => {
      if (!patientQuery.trim()) {
        setPatientMatches([])
        return
      }
      try {
        const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/patients/search?q=${encodeURIComponent(patientQuery)}`, {
          credentials: 'same-origin',
        })
        const data = await res.json().catch(() => ({}))
        if (res.ok && Array.isArray(data.patients)) {
          setPatientMatches(data.patients)
        }
      } catch {}
    }, 250)
    return () => clearTimeout(timer)
  }, [patientQuery, slug])

  const handleSaveTest = async (e: React.FormEvent) => {
    e.preventDefault()
    if (savingTest) return
    setSavingTest(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          action: 'upsert_test',
          ...testForm,
          price: Number(testForm.price || 0),
        }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        toast.error(serverMessage(d.error, isRtl) || (isRtl ? 'تعذر حفظ التحليل' : 'Could not save the test'))
        return
      }
      toast.success((isRtl ? 'تم حفظ التحليل في قائمة المعمل بنجاح' : 'Test saved to the lab catalog'))
      setTestDrawerOpen(false)
      void loadLab()
    } finally {
      setSavingTest(false)
    }
  }

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault()
    if (creatingOrder) return
    const pName = selectedPatient?.name || manualPatientName.trim()
    const pPhone = selectedPatient?.phone || manualPatientPhone.trim()
    if (!pName || selectedTestIds.length === 0) {
      toast.error((isRtl ? 'يرجى تحديد المريض واختيار تحليل واحد على الأقل' : 'Please select a patient and at least one test'))
      return
    }
    setCreatingOrder(true)
    try {
      const chosenTests = tests
        .filter((t) => selectedTestIds.includes(t.id))
        .map((t) => ({
          testId: t.id,
          testName: t.name,
          testCode: t.code,
          price: t.price,
          sampleType: t.sampleType,
          prepInstructions: t.prepInstructions,
        }))

      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          action: 'create_order',
          patientId: selectedPatient?.id,
          patientName: pName,
          patientPhone: pPhone,
          tests: chosenTests,
          paymentStatus: orderPaymentStatus,
          assignLabQueue: true,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر إنشاء طلب التحليل' : 'Could not create the lab order'))
        return
      }
      toast.success(isRtl ? `تم إنشاء طلب المعمل ${data.order?.orderNumber} • دور المعمل #${data.order?.labQueueNumber || 1}` : `Lab order ${data.order?.orderNumber} created • Lab queue #${data.order?.labQueueNumber || 1}`)
      setSelectedTestIds([])
      setSelectedPatient(null)
      setManualPatientName('')
      setManualPatientPhone('')
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('clinic_erp_updated', { detail: { type: 'lab_order_created' } }))
      }
      publishClinicQueueSignal(slug)
      void loadLab()
    } finally {
      setCreatingOrder(false)
    }
  }

  const handleTransition = async (orderId: string, toStatus: LabOrderStatus) => {
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'transition_order', orderId, toStatus }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر تحديث حالة التحليل' : 'Could not update the test status'))
        return
      }
      toast.success(isRtl ? `تم تحديث الحالة إلى: ${statusLabels[toStatus]}` : `Status updated to: ${statusLabels[toStatus]}`)
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('clinic_erp_updated', { detail: { type: 'lab_order_transition' } }))
      }
      publishClinicQueueSignal(slug)
      void loadLab()
    } catch {
      toast.error((isRtl ? 'حدث خطأ أثناء تحديث الحالة' : 'An error occurred while updating the status'))
    }
  }

  const handleCollectPayment = async (orderId: string, defaultAmount: number, refund = false) => {
    const raw = refund
      ? prompt(isRtl ? 'تأكيد استرداد مبلغ طلب التحليل (اترك القيمة أو عدّل المبلغ المسترد):' : 'Confirm the lab order refund (keep or edit the refund amount):', String(defaultAmount))
      : prompt(isRtl ? 'أدخل المبلغ المحصل الآن (ج.م):' : 'Enter the amount collected now (EGP):', String(defaultAmount))
    if (raw === null) return
    const amount = Number(raw)
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error((isRtl ? 'يرجى إدخال مبلغ صحيح أكبر من صفر' : 'Please enter a valid amount greater than zero'))
      return
    }
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'collect_payment', orderId, amount, refund }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر تنفيذ العملية المالية للمعمل' : 'Could not complete the lab payment operation'))
        return
      }
      toast.success(refund ? (isRtl ? 'تم تسجيل استرداد المبلغ للمريض' : 'Refund to patient recorded') : (isRtl ? 'تم تحصيل قيمة التحليل وربطها بحسابات العيادة' : 'Test payment collected and linked to clinic accounts'))
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('clinic_erp_updated', { detail: { type: 'lab_payment' } }))
      }
      publishClinicQueueSignal(slug)
      void loadLab()
    } catch {
      toast.error((isRtl ? 'حدث خطأ أثناء تنفيذ العملية المالية' : 'An error occurred during the payment operation'))
    }
  }

  const handleSaveResult = async (approve: boolean) => {
    if (!resultOrder || savingResult) return
    setSavingResult(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          action: 'save_result',
          orderId: resultOrder.id,
          rows: resultRows.filter((r) => r.parameter.trim() || r.value.trim()),
          notes: resultNotes,
          pdfUrl: resultPdfUrl,
          approve,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر حفظ النتيجة' : 'Could not save the result'))
        return
      }
      toast.success(approve ? (isRtl ? 'تم اعتماد نتيجة التحليل وإتاحتها في سجل المريض' : 'Result approved and added to the patient record') : (isRtl ? 'تم حفظ النتيجة للمراجعة' : 'Result saved for review'))
      setResultOrder(null)
      void loadLab()
    } finally {
      setSavingResult(false)
    }
  }

  const topTests = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const o of orders) {
      for (const t of o.tests || []) {
        counts[t.testName] = (counts[t.testName] || 0) + 1
      }
    }
    return Object.entries(counts)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8)
  }, [orders])

  if (forbidden) {
    return (
      <div className="p-8 max-w-2xl mx-auto text-center" dir={dir}>
        <div className="yalla-card p-8 border border-border space-y-3">
          <FlaskConical className="w-10 h-10 text-muted-foreground mx-auto" />
          <h1 className="text-lg font-black">{isRtl ? 'نظام المعمل الطبي غير مفعل' : 'The medical lab module is not enabled'}</h1>
          <p className="text-xs text-muted-foreground">{isRtl ? 'يمكن لمالك المنصة تفعيل نظام المعمل لهذه العيادة من لوحة المالك.' : 'The platform owner can enable the lab module for this clinic from the owner dashboard.'}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-7xl mx-auto" dir={dir}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-foreground flex items-center gap-2">
            <FlaskConical className="w-6 h-6 text-teal-600" />
            <span>{isRtl ? 'المعمل الطبي والتحاليل' : 'Medical Lab & Tests'}</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            {isRtl ? 'إدارة التحاليل، طلبات المرضى، العينات، النتائج المعتمدة، وصرف مستلزمات المخزون.' : 'Manage tests, patient orders, samples, approved results and inventory supply usage.'}
          </p>
        </div>
        <Button
          type="button"
          onClick={() => setTestDrawerOpen(true)}
          className="h-9 text-xs font-black rounded-xl bg-teal-600 hover:bg-teal-700 text-white gap-1.5"
        >
          <Plus className="w-4 h-4" />
          <span>{isRtl ? 'إضافة تحليل جديد' : 'Add New Test'}</span>
        </Button>
      </div>

      {/* 6 Sub-tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl bg-muted/50 p-1.5 border border-border">
        {[
          { id: 'overview', label: (isRtl ? 'لوحة المعمل الرئيسية' : 'Lab Dashboard'), icon: FlaskConical },
          { id: 'tests', label: (isRtl ? 'التحاليل والخدمات' : 'Tests & Services'), icon: TestTube2 },
          { id: 'orders', label: (isRtl ? 'طلبات التحاليل' : 'Lab Orders'), icon: ClipboardList },
          { id: 'samples', label: (isRtl ? 'العينات ومراحل التنفيذ' : 'Samples & Workflow'), icon: SkipForward },
          { id: 'results', label: (isRtl ? 'نتائج التحاليل' : 'Test Results'), icon: FileCheck2 },
          { id: 'reports', label: (isRtl ? 'تقارير المعمل' : 'Lab Reports'), icon: BarChart3 },
        ].map((tab) => {
          const Icon = tab.icon
          const active = subTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id as any)}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                active ? 'bg-card text-teal-700 shadow-xs' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>

      {subTab === 'overview' && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="yalla-card p-5 border border-border"><span className="text-xs text-muted-foreground font-bold">{isRtl ? 'طلبات اليوم' : 'Today\'s Orders'}</span><span className="text-2xl font-black block mt-1">{summary.todayCount || 0}</span></div>
          <div className="yalla-card p-5 border border-border"><span className="text-xs text-muted-foreground font-bold">{isRtl ? 'المرضى المنتظرين' : 'Waiting Patients'}</span><span className="text-2xl font-black text-amber-600 block mt-1">{summary.waitingCount || 0}</span></div>
          <div className="yalla-card p-5 border border-border"><span className="text-xs text-muted-foreground font-bold">{isRtl ? 'قيد المعالجة' : 'In Progress'}</span><span className="text-2xl font-black text-sky-600 block mt-1">{summary.inProgressCount || 0}</span></div>
          <div className="yalla-card p-5 border border-border"><span className="text-xs text-muted-foreground font-bold">{isRtl ? 'النتائج الجاهزة' : 'Ready Results'}</span><span className="text-2xl font-black text-teal-600 block mt-1">{summary.readyCount || 0}</span></div>
          <div className="yalla-card p-5 border border-border"><span className="text-xs text-muted-foreground font-bold">{isRtl ? 'التحاليل المنتهية' : 'Completed Tests'}</span><span className="text-2xl font-black text-emerald-600 block mt-1">{summary.completedCount || 0}</span></div>
          <div className="yalla-card p-5 border border-border"><span className="text-xs text-muted-foreground font-bold">{isRtl ? 'المبالغ المحصلة' : 'Collected Amounts'}</span><span className="text-2xl font-black text-emerald-600 font-mono block mt-1">{Number(summary.collectedRevenue || 0).toLocaleString(numLocale)} {currency}</span></div>
          <div className="yalla-card p-5 border border-border"><span className="text-xs text-muted-foreground font-bold">{isRtl ? 'المبالغ المستحقة' : 'Outstanding Amounts'}</span><span className="text-2xl font-black text-rose-600 font-mono block mt-1">{Number(summary.dueRevenue || 0).toLocaleString(numLocale)} {currency}</span></div>
          <div className="yalla-card p-5 border border-border"><span className="text-xs text-muted-foreground font-bold">{isRtl ? 'تكلفة المستلزمات' : 'Supplies Cost'}</span><span className="text-2xl font-black text-amber-600 font-mono block mt-1">{Number(summary.suppliesCostTotal || 0).toLocaleString(numLocale)} {currency}</span></div>
        </div>
      )}

      {subTab === 'tests' && (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {tests.map((test) => (
            <div key={test.id} className="yalla-card p-4 border border-border space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-black text-sm">{test.name}</span>
                <Badge variant="outline" className="font-mono text-[10px]">{test.code}</Badge>
              </div>
              <div className="text-xs text-muted-foreground">{isRtl ? 'العينة:' : 'Sample:'} {test.sampleType} • {isRtl ? 'المدة:' : 'Turnaround:'} {test.expectedDuration}</div>
              {test.prepInstructions && <div className="text-[11px] bg-amber-50 text-amber-800 rounded-lg p-2">{test.prepInstructions}</div>}
              <div className="flex items-center justify-between pt-2 border-t border-border text-xs font-bold">
                <span className="text-teal-700 font-mono">{test.price} {currency}</span>
                <span className="text-[11px] text-muted-foreground">{isRtl ? 'مستلزمات مرتبطة:' : 'Linked supplies:'} {test.supplies?.length || 0}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {subTab === 'orders' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form onSubmit={handleCreateOrder} className="lg:col-span-5 yalla-card p-5 border border-border space-y-4 h-fit">
            <h3 className="text-sm font-black">{isRtl ? 'إنشاء طلب تحليل جديد' : 'Create New Lab Order'}</h3>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">{isRtl ? 'بحث عن مريض (بالاسم أو الكود أو الهاتف)' : 'Find a patient (name, code or phone)'}</Label>
              <Input
                value={patientQuery}
                onChange={(e) => setPatientQuery(e.target.value)}
                placeholder={(isRtl ? 'اكتب اسم المريض أو كوده...' : 'Type patient name or code...')}
                className="h-9 text-xs rounded-xl"
              />
              {patientMatches.length > 0 && (
                <div className="rounded-xl border border-border bg-background max-h-40 overflow-y-auto divide-y">
                  {patientMatches.map((p, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        setSelectedPatient(p)
                        setPatientMatches([])
                        setPatientQuery('')
                      }}
                      className="w-full text-start px-3 py-2 text-xs hover:bg-muted flex items-center justify-between cursor-pointer"
                    >
                      <span className="font-bold">{p.name}</span>
                      <span className="font-mono text-[10px] text-muted-foreground">{p.patientCode ? `#${p.patientCode}` : ''} • {p.phone}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {selectedPatient ? (
              <div className="rounded-xl bg-teal-50 border border-teal-200 p-3 text-xs flex items-center justify-between">
                <div>
                  <div className="font-bold text-teal-900">{selectedPatient.name}</div>
                  <div className="text-[11px] text-teal-700 font-mono">{isRtl ? 'كود:' : 'Code:'} {selectedPatient.patientCode || (isRtl ? 'جديد' : 'New')} • {selectedPatient.phone}</div>
                </div>
                <Button type="button" size="sm" variant="ghost" onClick={() => setSelectedPatient(null)}><X className="w-3.5 h-3.5" /></Button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Input value={manualPatientName} onChange={(e) => setManualPatientName(e.target.value)} placeholder={(isRtl ? 'اسم المريض *' : 'Patient name *')} className="h-9 text-xs" />
                <Input value={manualPatientPhone} onChange={(e) => setManualPatientPhone(e.target.value)} placeholder={(isRtl ? 'رقم الهاتف *' : 'Phone number *')} className="h-9 text-xs font-mono" dir="ltr" />
              </div>
            )}

            <div className="space-y-1.5">
              <Label className="text-xs font-bold">{isRtl ? 'اختر التحاليل المطلوبة:' : 'Select the required tests:'}</Label>
              <div className="space-y-1.5 max-h-48 overflow-y-auto border rounded-xl p-2.5">
                {tests.filter((t) => t.isActive !== false).map((t) => (
                  <label key={t.id} className="flex items-center justify-between text-xs p-1.5 rounded-lg hover:bg-muted cursor-pointer">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedTestIds.includes(t.id)}
                        onChange={(e) => {
                          if (e.target.checked) setSelectedTestIds((prev) => [...prev, t.id])
                          else setSelectedTestIds((prev) => prev.filter((x) => x !== t.id))
                        }}
                      />
                      <span className="font-bold">{t.name}</span>
                    </div>
                    <span className="font-mono text-teal-700">{t.price} {currency}</span>
                  </label>
                ))}
              </div>
            </div>

            <select value={orderPaymentStatus} onChange={(e) => setOrderPaymentStatus(e.target.value as any)} className="w-full h-9 rounded-xl border bg-background px-3 text-xs font-bold">
              <option value="unpaid">{isRtl ? 'غير مدفوع (تحصيل لاحقًا)' : 'Unpaid (collect later)'}</option>
              <option value="paid">{isRtl ? 'مدفوع بالكامل الآن' : 'Paid in full now'}</option>
            </select>

            <Button type="submit" disabled={creatingOrder} className="w-full h-10 text-xs font-black bg-teal-600 hover:bg-teal-700 text-white rounded-xl">
              {creatingOrder ? (isRtl ? 'جاري الإنشاء...' : 'Creating...') : (isRtl ? 'إنشاء طلب المعمل وإصدار الدور' : 'Create Lab Order & Issue Queue Number')}
            </Button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {orders.map((ord) => (
              <div key={ord.id} className="yalla-card p-4 border border-border flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Badge className="bg-teal-600 text-white font-mono">{isRtl ? 'دور المعمل' : 'Lab queue'} #{ord.labQueueNumber || '—'}</Badge>
                    <span className="font-black text-sm">{ord.patientName}</span>
                    {ord.patientCode && <Badge variant="outline" className="font-mono text-[10px]">{isRtl ? 'كود:' : 'Code:'} {ord.patientCode}</Badge>}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {ord.orderNumber} • {(ord.tests || []).map((t) => t.testName).join(isRtl ? '، ' : ', ')}
                  </div>
                  <div className="text-[11px] font-mono">
                    {isRtl ? 'الإجمالي:' : 'Total:'} {ord.totalPrice} {currency} • {isRtl ? 'المدفوع:' : 'Paid:'} {ord.paidAmount} {currency} • {isRtl ? 'المتبقي:' : 'Remaining:'} {ord.dueAmount} {currency}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{statusLabels[ord.status] || ord.status}</Badge>
                  {ord.dueAmount > 0 && ord.paymentStatus !== 'refunded' && (
                    <Button type="button" size="sm" variant="outline" onClick={() => handleCollectPayment(ord.id, ord.dueAmount, false)} className="h-8 text-xs text-emerald-700 border-emerald-300 gap-1">
                      <Wallet className="w-3.5 h-3.5" />
                      <span>{isRtl ? 'تحصيل' : 'Collect'} ({ord.dueAmount})</span>
                    </Button>
                  )}
                  {ord.paidAmount > 0 && ord.paymentStatus !== 'refunded' && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => handleCollectPayment(ord.id, ord.paidAmount, true)} className="h-8 text-xs text-rose-600">
                      {isRtl ? 'استرداد' : 'Refund'}
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'samples' && (
        <div className="space-y-3">
          {orders.map((ord) => {
            const currentIdx = LAB_FLOW_ORDER.indexOf(ord.status)
            const nextStatus = currentIdx >= 0 && currentIdx < LAB_FLOW_ORDER.length - 1 ? LAB_FLOW_ORDER[currentIdx + 1] : null
            return (
              <div key={ord.id} className="yalla-card p-4 border border-border flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-black text-sm">{ord.orderNumber} — {ord.patientName}</div>
                  <div className="text-xs text-muted-foreground mt-0.5">
                    {isRtl ? 'الحالة الحالية:' : 'Current status:'} <strong>{statusLabels[ord.status]}</strong>
                    {ord.suppliesConsumed && <span className="text-emerald-600 ms-2">✓ {isRtl ? 'تم صرف مستلزمات المخزون' : 'Inventory supplies deducted'} ({ord.suppliesConsumptionCost} {currency})</span>}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {nextStatus && nextStatus !== 'approved' && (
                    <Button type="button" size="sm" onClick={() => handleTransition(ord.id, nextStatus)} className="h-8 text-xs bg-teal-600 text-white">
                      {isRtl ? 'نقل إلى:' : 'Move to:'} {statusLabels[nextStatus]}
                    </Button>
                  )}
                  {(ord.status === 'in_analysis' || ord.status === 'ready_for_review') && (
                    <Button type="button" size="sm" variant="outline" onClick={() => setResultOrder(ord)} className="h-8 text-xs">
                      {isRtl ? 'إدخال / اعتماد النتيجة' : 'Enter / Approve Result'}
                    </Button>
                  )}
                  {ord.status !== 'cancelled' && ord.status !== 'delivered' && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => handleTransition(ord.id, 'cancelled')} className="h-8 text-xs text-rose-600">
                      {isRtl ? 'إلغاء' : 'Cancel'}
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {subTab === 'results' && (
        <div className="space-y-3">
          {orders.map((ord) => (
            <div key={ord.id} className="yalla-card p-4 border border-border flex items-center justify-between">
              <div>
                <div className="font-black text-sm">{ord.orderNumber} — {ord.patientName}</div>
                <div className="text-xs text-muted-foreground">{(ord.tests || []).map((t) => t.testName).join(isRtl ? '، ' : ', ')}</div>
              </div>
              <div className="flex items-center gap-2">
                <Badge>{statusLabels[ord.status]}</Badge>
                <Button type="button" size="sm" variant="outline" onClick={() => setResultOrder(ord)} className="h-8 text-xs">
                  {isRtl ? 'فتح / تعديل النتيجة' : 'Open / Edit Result'}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {subTab === 'reports' && (
        <div className="yalla-card p-5 border border-border space-y-4">
          <h3 className="text-sm font-black">{isRtl ? 'أكثر التحاليل طلبًا' : 'Most Requested Tests'}</h3>
          <div className="space-y-2">
            {topTests.map((t, i) => (
              <div key={i} className="flex items-center justify-between rounded-xl border border-border p-3 text-xs">
                <span className="font-bold">{t.name}</span>
                <Badge variant="outline" className="font-mono">{t.count} {isRtl ? 'طلب' : 'orders'}</Badge>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Add Lab Test Drawer */}
      {testDrawerOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div onClick={() => setTestDrawerOpen(false)} className="flex-1 bg-black/50" />
          <div className="w-full max-w-md bg-card border-s border-border shadow-2xl flex flex-col h-full">
            <div className="p-5 border-b border-border flex items-center justify-between">
              <h3 className="font-black text-sm">{isRtl ? 'إضافة تحليل معمل جديد' : 'Add New Lab Test'}</h3>
              <Button type="button" size="icon" variant="ghost" onClick={() => setTestDrawerOpen(false)}><X className="w-4 h-4" /></Button>
            </div>
            <form onSubmit={handleSaveTest} className="flex-1 overflow-y-auto p-5 space-y-3">
              <div><Label className="text-xs font-bold">{isRtl ? 'اسم التحليل *' : 'Test name *'}</Label><Input required value={testForm.name} onChange={(e) => setTestForm({ ...testForm, name: e.target.value })} placeholder={(isRtl ? 'مثال: صورة دم كاملة (CBC)' : 'e.g. Complete Blood Count (CBC)')} className="h-9 text-xs mt-1" /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><Label className="text-xs font-bold">{isRtl ? 'كود التحليل' : 'Test code'}</Label><Input value={testForm.code} onChange={(e) => setTestForm({ ...testForm, code: e.target.value })} placeholder="CBC-01" className="h-9 text-xs mt-1 font-mono" /></div>
                <div><Label className="text-xs font-bold">{isRtl ? 'نوع العينة' : 'Sample type'}</Label><Input value={testForm.sampleType} onChange={(e) => setTestForm({ ...testForm, sampleType: e.target.value })} className="h-9 text-xs mt-1" /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><Label className="text-xs font-bold">{isRtl ? 'السعر (ج.م)' : 'Price (EGP)'}</Label><Input type="number" value={testForm.price} onChange={(e) => setTestForm({ ...testForm, price: e.target.value })} className="h-9 text-xs mt-1 font-mono" /></div>
                <div><Label className="text-xs font-bold">{isRtl ? 'المدة المتوقعة' : 'Expected turnaround'}</Label><Input value={testForm.expectedDuration} onChange={(e) => setTestForm({ ...testForm, expectedDuration: e.target.value })} className="h-9 text-xs mt-1" /></div>
              </div>
              <div><Label className="text-xs font-bold">{isRtl ? 'تعليمات التحضير / الصيام' : 'Preparation / fasting instructions'}</Label><Input value={testForm.prepInstructions} onChange={(e) => setTestForm({ ...testForm, prepInstructions: e.target.value })} placeholder={(isRtl ? 'مثال: صيام 8 ساعات قبل سحب العينة' : 'e.g. Fast 8 hours before the sample')} className="h-9 text-xs mt-1" /></div>

              {inventoryItems.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-border">
                  <Label className="text-xs font-bold">{isRtl ? 'المستلزمات المستهلكة من المخزون:' : 'Supplies consumed from inventory:'}</Label>
                  <select
                    onChange={(e) => {
                      const item = inventoryItems.find((i) => i.id === e.target.value)
                      if (item && !testForm.supplies.some((s) => s.itemId === item.id)) {
                        setTestForm((prev) => ({
                          ...prev,
                          supplies: [...prev.supplies, { itemId: item.id, itemName: item.name, quantity: 1, unit: item.unit }],
                        }))
                      }
                    }}
                    className="w-full h-9 rounded-xl border bg-background px-2.5 text-xs"
                  >
                    <option value="">{isRtl ? '+ ربط صنف من المخزون...' : '+ Link an inventory item...'}</option>
                    {inventoryItems.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.quantity})</option>)}
                  </select>
                  {testForm.supplies.map((s, idx) => (
                    <div key={idx} className="flex items-center justify-between text-xs bg-muted/40 rounded-lg p-2">
                      <span>{s.itemName} ({isRtl ? 'الكمية:' : 'Qty:'} {s.quantity})</span>
                      <button type="button" onClick={() => setTestForm((p) => ({ ...p, supplies: p.supplies.filter((_, i) => i !== idx) }))} className="text-rose-500">{isRtl ? 'حذف' : 'Delete'}</button>
                    </div>
                  ))}
                </div>
              )}

              <Button type="submit" disabled={savingTest} className="w-full h-10 text-xs font-black bg-teal-600 text-white rounded-xl mt-4">
                {savingTest ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'حفظ التحليل' : 'Save Test')}
              </Button>
            </form>
          </div>
        </div>
      )}

      {/* Result Modal */}
      {resultOrder && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-card border border-border rounded-2xl max-w-2xl w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-black text-sm">{isRtl ? 'نتيجة التحليل:' : 'Test result:'} {resultOrder.orderNumber} — {resultOrder.patientName}</h3>
              <Button type="button" size="icon" variant="ghost" onClick={() => setResultOrder(null)}><X className="w-4 h-4" /></Button>
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto">
              {resultRows.map((row, i) => (
                <div key={i} className="grid grid-cols-4 gap-2">
                  <Input value={row.parameter} onChange={(e) => { const n = [...resultRows]; n[i].parameter = e.target.value; setResultRows(n) }} placeholder={(isRtl ? 'العنصر (Hemoglobin)' : 'Parameter (Hemoglobin)')} className="h-8 text-xs" />
                  <Input value={row.value} onChange={(e) => { const n = [...resultRows]; n[i].value = e.target.value; setResultRows(n) }} placeholder={(isRtl ? 'النتيجة' : 'Result')} className="h-8 text-xs font-mono" />
                  <Input value={row.unit} onChange={(e) => { const n = [...resultRows]; n[i].unit = e.target.value; setResultRows(n) }} placeholder={(isRtl ? 'الوحدة (g/dL)' : 'Unit (g/dL)')} className="h-8 text-xs" />
                  <Input value={row.referenceRange || ''} onChange={(e) => { const n = [...resultRows]; n[i].referenceRange = e.target.value; setResultRows(n) }} placeholder={(isRtl ? 'المدى المرجعي' : 'Reference range')} className="h-8 text-xs" />
                </div>
              ))}
              <Button type="button" size="sm" variant="outline" onClick={() => setResultRows((p) => [...p, { parameter: '', value: '', unit: '', referenceRange: '' }])} className="h-7 text-xs">
                {isRtl ? '+ إضافة سطر نتيجة' : '+ Add result row'}
              </Button>
            </div>

            <Input value={resultPdfUrl} onChange={(e) => setResultPdfUrl(e.target.value)} placeholder={(isRtl ? 'رابط ملف PDF للنتيجة (اختياري)' : 'Result PDF link (optional)')} className="h-9 text-xs font-mono" dir="ltr" />
            <textarea rows={2} value={resultNotes} onChange={(e) => setResultNotes(e.target.value)} placeholder={(isRtl ? 'ملاحظات فنية...' : 'Technical notes...')} className="w-full rounded-xl border bg-background p-2.5 text-xs" />

            <div className="flex items-center justify-end gap-2 pt-2 border-t">
              <Button type="button" variant="outline" onClick={() => handleSaveResult(false)} disabled={savingResult} className="h-9 text-xs font-bold">
                {isRtl ? 'حفظ للمراجعة' : 'Save for Review'}
              </Button>
              <Button type="button" onClick={() => handleSaveResult(true)} disabled={savingResult} className="h-9 text-xs font-black bg-teal-600 text-white">
                <CheckCircle2 className="w-4 h-4 me-1.5" />
                {isRtl ? 'اعتماد النتيجة وإتاحتها للمريض' : 'Approve Result & Share with Patient'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
