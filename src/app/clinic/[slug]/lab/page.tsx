'use client'

import React, { use, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  FlaskConical,
  ScanLine,
  Megaphone,
  SkipForward,
  Plus,
  Search,
  CheckCircle2,
  Clock,
  Wallet,
  RotateCcw,
  UserX,
  ArrowRight,
  Microscope,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import {
  LAB_STATUS_LABELS,
  type LabOrder,
  type LabTestDefinition,
} from '@/lib/clinic-erp'
import { publishClinicQueueSignal } from '@/lib/queueSync'
import { AnimatedNumber } from '@/components/common/AnimatedNumber'

export default function LabReceptionPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const [loading, setLoading] = useState(true)
  const [tests, setTests] = useState<LabTestDefinition[]>([])
  const [orders, setOrders] = useState<LabOrder[]>([])
  const [summary, setSummary] = useState<any>({})

  // Quick Registration State
  const [orderType, setOrderType] = useState<'lab' | 'radiology'>('lab')
  const [patientQuery, setPatientQuery] = useState('')
  const [patientMatches, setPatientMatches] = useState<any[]>([])
  const [selectedPatient, setSelectedPatient] = useState<any | null>(null)
  const [manualName, setManualName] = useState('')
  const [manualPhone, setManualPhone] = useState('')
  const [selectedTestIds, setSelectedTestIds] = useState<string[]>([])
  const [customStudyName, setCustomStudyName] = useState('')
  const [customStudyPrice, setCustomStudyPrice] = useState('200')
  const [radiologyModality, setRadiologyModality] = useState('X-Ray')
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'unpaid'>('unpaid')
  const [creating, setCreating] = useState(false)

  const loadData = async () => {
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        setTests(data.tests || [])
        setOrders(data.orders || [])
        setSummary(data.summary || {})
      } else {
        toast.error(data.error || 'تعذر تحميل بيانات استقبال المعمل')
      }
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadData()
  }, [slug])

  useEffect(() => {
    const q = patientQuery.trim()
    if (q.length < 2) {
      setPatientMatches([])
      return
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/patients/search?q=${encodeURIComponent(q)}`)
        if (res.ok) {
          const data = await res.json()
          setPatientMatches(data.patients || [])
        }
      } catch {}
    }, 250)
    return () => clearTimeout(timer)
  }, [patientQuery, slug])

  const todayOrders = useMemo(() => {
    const today = summary?.todayDate
    return today ? orders.filter((o) => o.orderDate === today) : orders
  }, [orders, summary?.todayDate])

  const currentInRoom = useMemo(
    () => todayOrders.find((o) => o.status === 'sample_collected') || null,
    [todayOrders],
  )
  const waitingQueue = useMemo(
    () =>
      todayOrders
        .filter((o) => o.status === 'requested' || o.status === 'awaiting_sample')
        .sort((a, b) => Number(a.labQueueNumber || 9999) - Number(b.labQueueNumber || 9999)),
    [todayOrders],
  )
  const skippedQueue = useMemo(
    () => todayOrders.filter((o) => o.status === 'skipped' || o.status === 'no_show'),
    [todayOrders],
  )
  const inAnalysisQueue = useMemo(
    () => todayOrders.filter((o) => o.status === 'in_analysis'),
    [todayOrders],
  )

  const filteredCatalog = useMemo(
    () => tests.filter((t) => (t.category || 'lab') === orderType && t.isActive !== false),
    [tests, orderType],
  )

  const handleQueueAction = async (
    orderId: string,
    queueAction: 'call' | 'recall' | 'skip' | 'no_show' | 'requeue' | 'complete_sample',
  ) => {
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'queue_action', orderId, queueAction }),
      })
      const data = await res.json()
      if (!res.ok) return toast.error(data.error || 'تعذر تنفيذ إجراء الدور')
      publishClinicQueueSignal(slug)
      toast.success(
        queueAction === 'call'
          ? `تم نداء الدور #${data.order?.labQueueNumber || ''} على شاشة الانتظار`
          : queueAction === 'recall'
          ? `تمت إعادة النداء للدور #${data.order?.labQueueNumber || ''}`
          : queueAction === 'complete_sample'
          ? 'تم إتمام سحب العينة / الأشعة ودخول الحالة لقسم التنفيذ'
          : 'تم تحديث دور المعمل',
      )
      await loadData()
    } catch {
      toast.error('تعذر تنفيذ إجراء الدور')
    }
  }

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault()
    const patientName = selectedPatient?.name || manualName.trim()
    const patientPhone = selectedPatient?.phone || manualPhone.trim()
    if (!patientName) return toast.error('يرجى إدخال اسم المريض أو اختياره')

    const chosenTests = tests
      .filter((t) => selectedTestIds.includes(t.id))
      .map((t) => ({
        testId: t.id,
        testName: t.name,
        testCode: t.code,
        price: t.price,
        sampleType: t.sampleType,
      }))

    if (!chosenTests.length && customStudyName.trim()) {
      chosenTests.push({
        testId: `custom_${Date.now()}`,
        testName: customStudyName.trim(),
        testCode: orderType === 'radiology' ? radiologyModality.toUpperCase() : 'LAB',
        price: Number(customStudyPrice) || 0,
        sampleType: orderType === 'radiology' ? radiologyModality : 'دم',
      })
    }

    if (!chosenTests.length) {
      return toast.error(orderType === 'radiology' ? 'اختر نوع الأشعة أو اكتب اسم الفحص' : 'اختر تحليلاً واحداً على الأقل أو اكتب اسم التحليل')
    }

    setCreating(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_order',
          patientId: selectedPatient?.id,
          patientName,
          patientPhone,
          tests: chosenTests,
          paymentStatus,
          orderType,
          radiologyModality: orderType === 'radiology' ? radiologyModality : undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok) return toast.error(data.error || 'تعذر تسجيل الطلب')
      publishClinicQueueSignal(slug)
      toast.success(`تم تسجيل الدور #${data.order?.labQueueNumber || ''} بنجاح`)
      setSelectedPatient(null)
      setPatientQuery('')
      setManualName('')
      setManualPhone('')
      setSelectedTestIds([])
      setCustomStudyName('')
      await loadData()
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    } finally {
      setCreating(false)
    }
  }

  const handleCollectPayment = async (order: LabOrder) => {
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'collect_payment', orderId: order.id, amount: order.dueAmount, paymentMethod: 'cash' }),
      })
      const data = await res.json()
      if (!res.ok) return toast.error(data.error || 'تعذر تحصيل المبلغ')
      toast.success('تم التحصيل بنجاح')
      await loadData()
    } catch {
      toast.error('تعذر التحصيل')
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-foreground flex items-center gap-2">
            <Microscope className="w-6 h-6 text-teal-600" />
            <span>لوحة استقبال المعمل والأشعة</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            تنظيم دخول المرضى، نداء الدور على شاشة الانتظار المزدوجة، وتسجيل طلبات التحاليل والأشعة.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href={`/clinic/${slug}/lab/tests`}>
            <Button variant="outline" size="sm" className="rounded-xl text-xs font-bold gap-1.5 border-teal-500/30 text-teal-700 dark:text-teal-300">
              <FlaskConical className="w-3.5 h-3.5" />
              <span>قسم التحاليل</span>
            </Button>
          </Link>
          <Link href={`/clinic/${slug}/lab/radiology`}>
            <Button variant="outline" size="sm" className="rounded-xl text-xs font-bold gap-1.5 border-cyan-500/30 text-cyan-700 dark:text-cyan-300">
              <ScanLine className="w-3.5 h-3.5" />
              <span>قسم الأشعة</span>
            </Button>
          </Link>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="yalla-card p-4 border-teal-500/20">
          <span className="text-[11px] font-bold text-muted-foreground">طلبات اليوم</span>
          <div className="text-2xl font-black font-mono mt-1"><AnimatedNumber value={summary.todayCount || 0} /></div>
        </div>
        <div className="yalla-card p-4 border-amber-500/20">
          <span className="text-[11px] font-bold text-muted-foreground">في الانتظار</span>
          <div className="text-2xl font-black font-mono text-amber-600 mt-1"><AnimatedNumber value={waitingQueue.length} /></div>
        </div>
        <div className="yalla-card p-4 border-cyan-500/20">
          <span className="text-[11px] font-bold text-muted-foreground">قيد التنفيذ</span>
          <div className="text-2xl font-black font-mono text-cyan-600 mt-1"><AnimatedNumber value={inAnalysisQueue.length} /></div>
        </div>
        <div className="yalla-card p-4 border-emerald-500/20">
          <span className="text-[11px] font-bold text-muted-foreground">المحصل اليوم</span>
          <div className="text-2xl font-black font-mono text-emerald-600 mt-1"><AnimatedNumber value={summary.collectedRevenue || 0} suffix=" ج.م" /></div>
        </div>
        <div className="yalla-card p-4 border-rose-500/20 col-span-2 md:col-span-1">
          <span className="text-[11px] font-bold text-muted-foreground">المستحق</span>
          <div className="text-2xl font-black font-mono text-rose-600 mt-1"><AnimatedNumber value={summary.dueRevenue || 0} suffix=" ج.م" /></div>
        </div>
      </div>

      {/* Live Queue Control Card */}
      <div className="rounded-3xl border border-teal-500/30 bg-gradient-to-br from-teal-500/10 via-card to-emerald-500/5 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-black text-foreground flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-teal-600" />
              <span>التحكم في دور المعمل والأشعة (متصل بشاشة الانتظار)</span>
            </h2>
            <p className="text-[11px] text-muted-foreground">
              نداء المريض هنا يظهر فوراً في قسم المعمل على شاشة الانتظار المزدوجة ويسمح بفتح ملفه في التحاليل أو الأشعة.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {currentInRoom && (
              <Button
                type="button"
                size="sm"
                onClick={() => handleQueueAction(currentInRoom.id, 'recall')}
                variant="outline"
                className="h-9 rounded-xl border-teal-500/40 text-teal-700 dark:text-teal-300 font-bold text-xs gap-1.5 cursor-pointer"
              >
                <Megaphone className="w-3.5 h-3.5" />
                <span>إعادة النداء (#{currentInRoom.labQueueNumber})</span>
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              disabled={!waitingQueue.length}
              onClick={() => waitingQueue[0] && handleQueueAction(waitingQueue[0].id, 'call')}
              className="h-9 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs gap-1.5 cursor-pointer"
            >
              <SkipForward className="w-3.5 h-3.5" />
              <span>{waitingQueue.length ? `استدعاء التالي (#${waitingQueue[0].labQueueNumber})` : 'لا يوجد منتظرون'}</span>
            </Button>
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          {/* Current Patient In Room */}
          <div className="rounded-2xl border border-teal-500/30 bg-card p-4 flex flex-col justify-between gap-3">
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-teal-600">الدور الحالي داخل غرفة المعمل / الأشعة</span>
                {currentInRoom && (
                  <Badge className="bg-teal-500/15 text-teal-700 dark:text-teal-300 border-0 text-[10px]">
                    {currentInRoom.orderType === 'radiology' ? 'أشعة' : 'تحاليل'}
                  </Badge>
                )}
              </div>
              <div className="text-2xl font-black font-mono text-teal-700 dark:text-teal-300 mt-1">
                {currentInRoom ? `#${currentInRoom.labQueueNumber} • ${currentInRoom.patientName}` : 'الغرفة متاحة لاستدعاء المريض التالي'}
              </div>
              {currentInRoom && (
                <div className="text-xs text-muted-foreground mt-1">
                  {(currentInRoom.tests || []).map((t) => t.testName).join('، ')}
                  {currentInRoom.patientCode ? ` • كود المريض: ${currentInRoom.patientCode}` : ''}
                </div>
              )}
            </div>

            {currentInRoom && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleQueueAction(currentInRoom.id, 'complete_sample')}
                  className="h-8 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>إتمام السحب / الفحص</span>
                </Button>
                <Link
                  href={`/clinic/${slug}/lab/${currentInRoom.orderType === 'radiology' ? 'radiology' : 'tests'}?orderId=${currentInRoom.id}`}
                >
                  <Button type="button" size="sm" variant="outline" className="h-8 rounded-xl text-xs font-bold gap-1 border-teal-500/40 text-teal-700 cursor-pointer">
                    <span>فتح التقرير</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                </Link>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleQueueAction(currentInRoom.id, 'skip')}
                  className="h-8 rounded-xl text-xs font-bold border-amber-500/40 text-amber-700 cursor-pointer"
                >
                  تخطي
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleQueueAction(currentInRoom.id, 'no_show')}
                  className="h-8 rounded-xl text-xs font-bold border-rose-500/40 text-rose-700 cursor-pointer"
                >
                  <UserX className="w-3.5 h-3.5 ml-1" />
                  لم يحضر
                </Button>
              </div>
            )}
          </div>

          {/* Waiting List */}
          <div className="rounded-2xl border border-border bg-card p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-black">
              <span className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-600" />
                القادمون في طابور المعمل والأشعة
              </span>
              <Badge variant="outline" className="font-mono text-[10px]">{waitingQueue.length} بالانتظار</Badge>
            </div>
            {waitingQueue.length === 0 ? (
              <p className="text-xs text-muted-foreground py-4 text-center">لا يوجد مرضى في الانتظار حالياً.</p>
            ) : (
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {waitingQueue.map((ord) => (
                  <div key={ord.id} className="flex items-center justify-between gap-2 text-xs py-1.5 px-2 rounded-xl bg-muted/40 border border-border/60">
                    <div className="min-w-0">
                      <span className="font-bold truncate block">
                        <span className="font-mono text-teal-700 dark:text-teal-300 ml-1">#{ord.labQueueNumber}</span>
                        {ord.patientName}
                      </span>
                      <span className="text-[10px] text-muted-foreground truncate block">
                        {ord.orderType === 'radiology' ? 'أشعة: ' : 'تحاليل: '}
                        {(ord.tests || []).map((t) => t.testName).join('، ')}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleQueueAction(ord.id, 'skip')}
                        className="h-7 px-2 text-[10px] font-bold rounded-lg border-amber-500/30 text-amber-700 cursor-pointer"
                      >
                        تخطي
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleQueueAction(ord.id, 'call')}
                        className="h-7 px-2.5 text-[11px] font-bold rounded-lg bg-teal-600 hover:bg-teal-700 text-white cursor-pointer"
                      >
                        دخول ونداء
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {skippedQueue.length > 0 && (
              <div className="pt-2 border-t border-border/70 flex flex-wrap gap-1.5">
                {skippedQueue.map((ord) => (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => handleQueueAction(ord.id, 'requeue')}
                    className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-lg bg-amber-500/10 text-amber-700 border border-amber-500/25 hover:bg-amber-500/20 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>إعادة #{ord.labQueueNumber} {ord.patientName}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Registration Form + Today Orders */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleCreateOrder} className="lg:col-span-5 yalla-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black flex items-center gap-2">
              <Plus className="w-4 h-4 text-teal-600" />
              <span>حجز دور جديد (تحليل / أشعة)</span>
            </h3>
            <div className="inline-flex rounded-xl bg-muted p-1">
              <button
                type="button"
                onClick={() => { setOrderType('lab'); setSelectedTestIds([]) }}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  orderType === 'lab' ? 'bg-teal-600 text-white' : 'text-muted-foreground'
                }`}
              >
                تحاليل
              </button>
              <button
                type="button"
                onClick={() => { setOrderType('radiology'); setSelectedTestIds([]) }}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  orderType === 'radiology' ? 'bg-cyan-600 text-white' : 'text-muted-foreground'
                }`}
              >
                أشعة
              </button>
            </div>
          </div>

          {/* Patient Search */}
          <div className="space-y-1.5">
            <Label className="text-xs font-bold">بحث عن مريض (بالاسم / الهاتف / الكود / الباركود)</Label>
            <div className="relative">
              <Search className="w-4 h-4 text-muted-foreground absolute right-3 top-3" />
              <Input
                value={patientQuery}
                onChange={(e) => setPatientQuery(e.target.value)}
                placeholder="ابحث أو اقرأ باركود المريض..."
                className="pr-9 h-10 text-xs"
              />
            </div>
            {patientMatches.length > 0 && !selectedPatient && (
              <div className="border border-border rounded-xl divide-y divide-border max-h-36 overflow-y-auto bg-background">
                {patientMatches.map((p, idx) => (
                  <button
                    key={p.id || idx}
                    type="button"
                    onClick={() => { setSelectedPatient(p); setPatientQuery(p.name); setPatientMatches([]) }}
                    className="w-full text-right px-3 py-2 text-xs hover:bg-muted/60 flex items-center justify-between cursor-pointer"
                  >
                    <span className="font-bold">{p.name}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">{p.patientCode || p.phone}</span>
                  </button>
                ))}
              </div>
            )}
            {selectedPatient && (
              <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-teal-500/10 border border-teal-500/25 text-xs">
                <span className="font-bold text-teal-800 dark:text-teal-200">
                  {selectedPatient.name} {selectedPatient.patientCode ? `(${selectedPatient.patientCode})` : ''}
                </span>
                <button type="button" onClick={() => setSelectedPatient(null)} className="text-rose-600 text-[11px] font-bold cursor-pointer">
                  تغيير
                </button>
              </div>
            )}
          </div>

          {!selectedPatient && (
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-[11px] font-bold">اسم المريض</Label>
                <Input value={manualName} onChange={(e) => setManualName(e.target.value)} placeholder="الاسم بالكامل" className="h-9 text-xs" />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-bold">رقم الهاتف</Label>
                <Input value={manualPhone} onChange={(e) => setManualPhone(e.target.value)} placeholder="010..." className="h-9 text-xs font-mono" dir="ltr" />
              </div>
            </div>
          )}

          {orderType === 'radiology' && (
            <div className="space-y-1">
              <Label className="text-[11px] font-bold">نوع الأشعة (Modality)</Label>
              <select
                value={radiologyModality}
                onChange={(e) => setRadiologyModality(e.target.value)}
                className="w-full h-9 rounded-xl border border-border bg-background px-3 text-xs font-bold"
              >
                <option value="X-Ray">أشعة عادية (X-Ray)</option>
                <option value="Ultrasound">سونار / موجات صوتية (Ultrasound)</option>
                <option value="Doppler">دوبلر ملون (Doppler)</option>
                <option value="CT">أشعة مقطعية (CT)</option>
                <option value="MRI">رنين مغناطيسي (MRI)</option>
                <option value="Echo">إيكو على القلب (Echo)</option>
                <option value="Panorama">بانوراما أسنان (Panorama)</option>
              </select>
            </div>
          )}

          {/* Registered Catalog Tests */}
          {filteredCatalog.length > 0 && (
            <div className="space-y-1.5">
              <Label className="text-[11px] font-bold">
                {orderType === 'radiology' ? 'اختر من قائمة الأشعة المسجلة' : 'اختر من قائمة التحاليل المسجلة'}
              </Label>
              <div className="grid grid-cols-1 gap-1.5 max-h-36 overflow-y-auto">
                {filteredCatalog.map((t) => {
                  const active = selectedTestIds.includes(t.id)
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        setSelectedTestIds((prev) =>
                          prev.includes(t.id) ? prev.filter((id) => id !== t.id) : [...prev, t.id],
                        )
                      }
                      className={`px-3 py-2 rounded-xl border text-xs flex items-center justify-between transition cursor-pointer ${
                        active ? 'border-teal-500 bg-teal-500/10 font-bold' : 'border-border hover:bg-muted/50'
                      }`}
                    >
                      <span>{t.name}</span>
                      <span className="font-mono text-teal-700 dark:text-teal-300">{t.price} ج.م</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* Quick Custom Test/Study */}
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2 space-y-1">
              <Label className="text-[11px] font-bold">
                {orderType === 'radiology' ? 'أو اكتب اسم فحص الأشعة' : 'أو اكتب اسم التحليل مباشرة'}
              </Label>
              <Input
                value={customStudyName}
                onChange={(e) => setCustomStudyName(e.target.value)}
                placeholder={orderType === 'radiology' ? 'مثال: أشعة على الصدر' : 'مثال: صورة دم كاملة CBC'}
                className="h-9 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-bold">السعر (ج.م)</Label>
              <Input
                type="number"
                value={customStudyPrice}
                onChange={(e) => setCustomStudyPrice(e.target.value)}
                className="h-9 text-xs font-mono"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <div className="flex items-center gap-2 text-xs">
              <label className="flex items-center gap-1.5 cursor-pointer font-bold">
                <input type="radio" checked={paymentStatus === 'paid'} onChange={() => setPaymentStatus('paid')} />
                <span>مدفوع</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer font-bold">
                <input type="radio" checked={paymentStatus === 'unpaid'} onChange={() => setPaymentStatus('unpaid')} />
                <span>آجل / عند الاستلام</span>
              </label>
            </div>
            <Button type="submit" disabled={creating} className="rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold px-5 cursor-pointer">
              {creating ? 'جاري التسجيل...' : 'حجز وإصدار دور'}
            </Button>
          </div>
        </form>

        {/* Today's Orders List */}
        <div className="lg:col-span-7 yalla-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black">طلبات اليوم ({todayOrders.length})</h3>
            <span className="text-[11px] text-muted-foreground">اضغط فتح لكتابة التقرير أو الطباعة</span>
          </div>

          {loading ? (
            <p className="text-xs text-muted-foreground py-8 text-center">جاري التحميل...</p>
          ) : todayOrders.length === 0 ? (
            <p className="text-xs text-muted-foreground py-8 text-center">لا توجد طلبات مسجلة اليوم بعد.</p>
          ) : (
            <div className="space-y-2 max-h-[540px] overflow-y-auto">
              {todayOrders.map((ord) => (
                <div key={ord.id} className="p-3 rounded-2xl border border-border bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-black text-teal-700 dark:text-teal-300 text-sm">
                        #{ord.labQueueNumber || '-'}
                      </span>
                      <span className="font-bold text-xs text-foreground">{ord.patientName}</span>
                      <Badge variant="outline" className="text-[10px]">
                        {ord.orderType === 'radiology' ? `أشعة ${ord.radiologyModality || ''}` : 'تحاليل'}
                      </Badge>
                      <Badge variant="secondary" className="text-[10px]">
                        {LAB_STATUS_LABELS[ord.status] || ord.status}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                      {(ord.tests || []).map((t) => t.testName).join('، ')} • الإجمالي: {ord.totalPrice} ج.م
                      {ord.dueAmount > 0 ? ` (متبقي ${ord.dueAmount} ج.م)` : ' (مدفوع)'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {ord.dueAmount > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleCollectPayment(ord)}
                        className="h-8 text-[11px] font-bold rounded-xl border-emerald-500/40 text-emerald-700 gap-1 cursor-pointer"
                      >
                        <Wallet className="w-3 h-3" />
                        <span>تحصيل</span>
                      </Button>
                    )}
                    <Link href={`/clinic/${slug}/lab/${ord.orderType === 'radiology' ? 'radiology' : 'tests'}?orderId=${ord.id}`}>
                      <Button type="button" size="sm" className="h-8 text-[11px] font-bold rounded-xl bg-teal-600 hover:bg-teal-700 text-white cursor-pointer">
                        {ord.orderType === 'radiology' ? 'تقرير الأشعة' : 'نتائج التحليل'}
                      </Button>
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
