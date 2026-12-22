'use client'

/**
 * New lab / radiology booking in two short steps (patient, then tests and
 * payment). Mounted once in the lab layout and opened from any lab screen
 * with `openLabBooking()`; a doctor's request opens it with its patient ready.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Plus, Search, Stethoscope, X } from 'lucide-react'
import { toast } from 'sonner'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { LAB_BOOKING_EVENT, LAB_CHANGED_EVENT, LabPill, LabTabs, labButton, labSelect, labTestNames, useLabText } from '@/components/clinic/lab/LabKit'
import { getLabDisplayPatientName, isLabOrderAwaitingCheckIn, type LabOrder, type LabTestDefinition } from '@/lib/clinic-erp'
import { isLabPackage } from '@/lib/lab-insights'
import { publishClinicQueueSignal } from '@/lib/queueSync'
import { fetchLabSnapshot, labMutation } from '@/lib/offline/lab-offline'
import { isQueuedResponse } from '@/lib/offline/offline-fetch'
import { useCanViewMoney } from '@/lib/use-can-view-money'

export const RADIOLOGY_MODALITIES = [
  { id: 'X-Ray', ar: 'أشعة عادية (X-Ray)', en: 'X-Ray' },
  { id: 'Ultrasound', ar: 'سونار / موجات صوتية (Ultrasound)', en: 'Ultrasound' },
  { id: 'Doppler', ar: 'دوبلر ملون (Doppler)', en: 'Color Doppler' },
  { id: 'CT', ar: 'أشعة مقطعية (CT)', en: 'CT scan' },
  { id: 'MRI', ar: 'رنين مغناطيسي (MRI)', en: 'MRI' },
  { id: 'Echo', ar: 'إيكو على القلب (Echo)', en: 'Echocardiogram' },
  { id: 'Panorama', ar: 'بانوراما أسنان (Panorama)', en: 'Dental panorama' },
]

const num = (v: unknown) => Math.max(0, Number(v) || 0)
const round = (v: number) => Math.round(v * 100) / 100

export function LabBookingModal({ slug, clinic }: { slug: string; clinic: any }) {
  const { L, isRtl, dir, egp, money } = useLabText()
  const canViewMoney = useCanViewMoney(slug)
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<1 | 2>(1)
  const [tests, setTests] = useState<LabTestDefinition[]>([])
  const [orders, setOrders] = useState<LabOrder[]>([])

  const [orderType, setOrderType] = useState<'lab' | 'radiology'>('lab')
  const [patientQuery, setPatientQuery] = useState('')
  const [patientMatches, setPatientMatches] = useState<any[]>([])
  const [selectedPatient, setSelectedPatient] = useState<any | null>(null)
  const [manualName, setManualName] = useState('')
  const [manualPhone, setManualPhone] = useState('')
  const [selectedTestIds, setSelectedTestIds] = useState<string[]>([])
  const [catalogQuery, setCatalogQuery] = useState('')
  const [customName, setCustomName] = useState('')
  const [customPrice, setCustomPrice] = useState('200')
  const [modality, setModality] = useState('X-Ray')
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'unpaid'>('unpaid')
  const [assignQueue, setAssignQueue] = useState(true)
  // Doctor-request tests booked now (default: all of them).
  const [checkedRx, setCheckedRx] = useState<Record<string, boolean>>({})
  const [testDiscounts, setTestDiscounts] = useState<Record<string, string>>({})
  const [invType, setInvType] = useState<'fixed' | 'percentage'>('fixed')
  const [invValue, setInvValue] = useState('')
  const [creating, setCreating] = useState(false)

  const reset = useCallback(() => {
    setStep(1)
    setOrderType('lab')
    setPatientQuery('')
    setPatientMatches([])
    setSelectedPatient(null)
    setManualName('')
    setManualPhone('')
    setSelectedTestIds([])
    setCatalogQuery('')
    setCustomName('')
    setCheckedRx({})
    setTestDiscounts({})
    setInvValue('')
    setPaymentStatus('unpaid')
    setAssignQueue(true)
  }, [])

  const pickRequest = useCallback((o: LabOrder) => {
    setSelectedPatient({ id: o.patientId, name: o.patientName, phone: o.patientPhone, patientCode: o.patientCode })
    setPatientQuery('')
    setPatientMatches([])
    setOrderType(o.orderType === 'radiology' ? 'radiology' : 'lab')
  }, [])

  useEffect(() => {
    const onOpen = (e: Event) => {
      reset()
      const request = (e as CustomEvent).detail as LabOrder | null
      if (request) pickRequest(request)
      setOpen(true)
      void fetchLabSnapshot(slug, `/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store' })
        .then(async (res) => {
          const data = await res.json().catch(() => ({}))
          if (!res.ok) throw new Error()
          setTests(data.tests || [])
          setOrders(data.orders || [])
        })
        .catch(() => toast.error('تعذر الاتصال بالخادم'))
    }
    window.addEventListener(LAB_BOOKING_EVENT, onOpen)
    return () => window.removeEventListener(LAB_BOOKING_EVENT, onOpen)
  }, [slug, reset, pickRequest])

  useEffect(() => {
    const q = patientQuery.trim()
    if (q.length < 2) {
      setPatientMatches([])
      return
    }
    let active = true
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/patients/search?q=${encodeURIComponent(q)}`)
        const data = res.ok ? await res.json() : null
        if (active && data) setPatientMatches(data.patients || [])
      } catch {}
    }, 250)
    return () => { active = false; clearTimeout(timer) }
  }, [patientQuery, slug])

  const doctorRequests = useMemo(() => orders.filter((o) => isLabOrderAwaitingCheckIn(o)), [orders])
  const patientRequests = useMemo(() => {
    if (!selectedPatient) return [] as LabOrder[]
    return doctorRequests.filter(
      (o) =>
        (selectedPatient.id && o.patientId === selectedPatient.id) ||
        (selectedPatient.patientCode && o.patientCode === selectedPatient.patientCode) ||
        (selectedPatient.phone && o.patientPhone && o.patientPhone === selectedPatient.phone),
    )
  }, [doctorRequests, selectedPatient])
  const isRxChecked = (orderId: string, idx: number) => checkedRx[`${orderId}:${idx}`] !== false

  const catalog = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase()
    return tests.filter((t) => (t.category || 'lab') === orderType && t.isActive !== false &&
      (!q || `${t.name} ${t.code || ''} ${t.sampleType || ''}`.toLowerCase().includes(q)))
      .sort((a, b) => Number(isLabPackage(b)) - Number(isLabPackage(a)))
  }, [tests, orderType, catalogQuery])
  const picked = tests.filter((t) => selectedTestIds.includes(t.id))
  const discountOf = (t: LabTestDefinition) => Math.min(num(t.price), num(testDiscounts[t.id]))

  const requestsTotal = patientRequests.reduce((s, o) => s + (o.tests || []).reduce((a, t, i) => a + (isRxChecked(o.id, i) ? num(t.price) : 0), 0), 0)
  const gross = picked.reduce((a, t) => a + num(t.price), 0) + (customName.trim() ? num(customPrice) : 0)
  const afterItems = Math.max(0, gross - picked.reduce((a, t) => a + discountOf(t), 0))
  const net = Math.max(0, afterItems - (invType === 'percentage' ? afterItems * Math.min(100, num(invValue)) / 100 : Math.min(afterItems, num(invValue))))

  const goStep2 = () => {
    if (!selectedPatient && !manualName.trim()) return void toast.error('اختار المريض أو اكتب اسمه')
    setStep(2)
  }

  const submit = async () => {
    const patientName = selectedPatient?.name || manualName.trim()
    const patientPhone = selectedPatient?.phone || manualPhone.trim()
    const toItem = (t: LabTestDefinition) => ({
      testId: t.id,
      testName: t.name,
      testCode: t.code,
      price: t.price,
      discountAmount: discountOf(t),
      sampleType: t.category === 'radiology' ? t.modality || t.sampleType || 'أشعة' : t.sampleType,
    })
    const items = {
      lab: picked.filter((t) => t.category !== 'radiology').map(toItem),
      radiology: picked.filter((t) => t.category === 'radiology').map(toItem),
    }
    if (customName.trim()) {
      items[orderType].push({
        testId: `custom_${Date.now()}`,
        testName: customName.trim(),
        testCode: orderType === 'radiology' ? modality.toUpperCase() : 'LAB',
        price: num(customPrice),
        discountAmount: 0,
        sampleType: orderType === 'radiology' ? modality : 'دم',
      })
    }
    const checkIns = patientRequests
      .map((o) => ({ order: o, indexes: (o.tests || []).map((_, i) => i).filter((i) => isRxChecked(o.id, i)) }))
      .filter((c) => c.indexes.length > 0)
    if (!items.lab.length && !items.radiology.length && !checkIns.length) {
      return void toast.error('اختر تحليلاً أو فحص أشعة واحداً على الأقل')
    }

    setCreating(true)
    try {
      let lastQueueNum: any = ''
      // The doctor's requests are booked as they are (no duplicate order).
      for (const c of checkIns) {
        const res = await labMutation(slug, {
          action: 'check_in_order',
          orderId: c.order.id,
          patientName,
          testIndexes: c.indexes,
          paymentStatus,
          paymentMethod: 'cash',
        })
        if (isQueuedResponse(res)) continue
        const data = await res.json().catch(() => ({}))
        if (!res.ok) return void toast.error(data.error || 'تعذر حجز طلب الدكتور')
        if (data.order?.labQueueNumber) lastQueueNum = data.order.labQueueNumber
      }
      // A fixed invoice discount is shared between the lab and radiology orders by their value.
      for (const type of ['lab', 'radiology'] as const) {
        const groupItems = items[type]
        if (!groupItems.length) continue
        const groupNet = groupItems.reduce((s, t) => s + Math.max(0, num(t.price) - num(t.discountAmount)), 0)
        const invoiceDiscount = num(invValue) > 0
          ? invType === 'percentage'
            ? { type: 'percentage' as const, value: Math.min(100, num(invValue)) }
            : { type: 'fixed' as const, value: afterItems > 0 ? round(num(invValue) * groupNet / afterItems) : 0 }
          : null
        const total = Math.max(0, groupNet - (invoiceDiscount
          ? invoiceDiscount.type === 'percentage' ? groupNet * invoiceDiscount.value / 100 : invoiceDiscount.value
          : 0))
        const res = await labMutation(slug, {
          action: 'create_order',
          patientId: selectedPatient?.id,
          patientName,
          patientPhone,
          orderType: type,
          radiologyModality: type === 'radiology' ? modality : undefined,
          tests: groupItems,
          invoiceDiscount,
          paymentStatus,
          paidAmount: paymentStatus === 'paid' ? total : 0,
          assignLabQueue: assignQueue,
          idempotencyKey: `lab_portal_${slug}_${type}_${Date.now()}`,
        })
        if (isQueuedResponse(res)) continue
        const data = await res.json().catch(() => ({}))
        if (!res.ok) return void toast.error(data.error || 'تعذر تسجيل الطلب')
        if (data.order?.labQueueNumber) lastQueueNum = data.order.labQueueNumber
      }
      publishClinicQueueSignal(slug)
      toast.success(lastQueueNum
        ? L(`تم الحجز، ورقم الدور ${lastQueueNum}`, `Booked. Turn number ${lastQueueNum}`)
        : L('الطلب اتسجل من غير رقم دور', 'Order saved without a turn number'))
      setOpen(false)
      window.dispatchEvent(new Event(LAB_CHANGED_EVENT))
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    } finally {
      setCreating(false)
    }
  }

  const steps = [L('المريض', 'Patient'), L('الفحوصات والدفع', 'Tests and payment')]

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      size="md"
      mobile="fullscreen"
      dir={dir}
      dirty={Boolean(manualName.trim() || selectedTestIds.length || customName.trim())}
    >
      <ModalHeader
        icon={<Plus />}
        title={L('حجز جديد', 'New booking')}
        description={L('اختار المريض، وبعدين التحاليل أو الأشعة والدفع', 'Pick the patient, then the tests or scans and payment')}
      />
      <form className="contents" onSubmit={(e) => { e.preventDefault(); if (step === 1) goStep2(); else void submit() }}>
        <ModalBody className="space-y-4">
          <ol className="flex items-center gap-2" aria-label={L('خطوات الحجز', 'Booking steps')}>
            {steps.map((label, i) => {
              const id = i + 1
              return (
                <li key={label} className={`flex items-center gap-2 ${i === 0 ? 'flex-1' : ''}`}>
                  <button type="button" onClick={() => id < step && setStep(1)} className="flex min-h-11 items-center gap-2" aria-current={step === id ? 'step' : undefined}>
                    <span className={`grid h-8 w-8 place-items-center rounded-xl text-xs font-black transition-colors ${step === id ? 'bg-primary text-primary-foreground' : id < step ? 'bg-emerald-600 text-white' : 'bg-secondary text-muted-foreground'}`}>
                      {id < step ? <CheckCircle2 className="h-4 w-4" /> : id}
                    </span>
                    <span className={`text-xs font-black ${step === id ? 'text-foreground' : 'text-muted-foreground'}`}>{label}</span>
                  </button>
                  {i === 0 && <span className={`h-0.5 flex-1 rounded-full transition-colors ${step > 1 ? 'bg-emerald-600' : 'bg-border'}`} />}
                </li>
              )
            })}
          </ol>

          {step === 1 ? (
            <div className="motion-enter space-y-4">
              {selectedPatient ? (
                <div className="flex items-center gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-black">{selectedPatient.name}</p>
                    <p className="text-xs text-muted-foreground" dir="ltr">{[selectedPatient.patientCode && `#${selectedPatient.patientCode}`, selectedPatient.phone].filter(Boolean).join(' • ')}</p>
                  </div>
                  <button type="button" onClick={() => { setSelectedPatient(null); setCheckedRx({}) }} className={labButton.outline}>
                    <X className="h-3.5 w-3.5" />{L('تغيير', 'Change')}
                  </button>
                </div>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="lab-booking-search" className="text-xs font-bold">{L('مريض مسجل عندنا', 'Registered patient')}</Label>
                    <div className="relative">
                      <Search className="pointer-events-none absolute start-3 top-3.5 h-4 w-4 text-muted-foreground" />
                      <Input id="lab-booking-search" value={patientQuery} onChange={(e) => setPatientQuery(e.target.value)} placeholder={L('الاسم أو التليفون أو الكود أو امسح QR', 'Name, phone, code or scan QR')} className="h-11 ps-9 text-sm" />
                    </div>
                    {patientMatches.length > 0 && (
                      <div className="max-h-48 divide-y divide-border overflow-y-auto rounded-2xl border border-border bg-card shadow-lg">
                        {patientMatches.map((p, i) => (
                          <button key={p.id || i} type="button" onClick={() => { setSelectedPatient(p); setPatientQuery(''); setPatientMatches([]) }} className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 px-3 py-2 text-start text-xs hover:bg-secondary/60">
                            <span className="truncate font-bold">{p.name}</span>
                            <span className="shrink-0 text-muted-foreground" dir="ltr">{[p.patientCode && `#${p.patientCode}`, p.phone].filter(Boolean).join(' • ')}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="lab-booking-name" className="text-xs font-bold">{L('أو مريض جديد: الاسم', 'Or a new patient: name')}</Label>
                      <Input id="lab-booking-name" value={manualName} onChange={(e) => setManualName(e.target.value)} className="h-11 text-sm" />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="lab-booking-phone" className="text-xs font-bold">{L('رقم التليفون', 'Phone number')}</Label>
                      <Input id="lab-booking-phone" value={manualPhone} onChange={(e) => setManualPhone(e.target.value)} inputMode="tel" placeholder="010" className="h-11 text-sm" dir="ltr" />
                    </div>
                  </div>
                  {doctorRequests.length > 0 && (
                    <div className="space-y-2 rounded-2xl border border-border bg-secondary/30 p-3">
                      <p className="flex items-center gap-1.5 text-xs font-black"><Stethoscope className="h-4 w-4 text-primary" />{L(`طلبات من الدكتور مستنية حجز (${doctorRequests.length})`, `Doctor's requests waiting for booking (${doctorRequests.length})`)}</p>
                      <div className="max-h-44 space-y-1.5 overflow-y-auto">
                        {doctorRequests.slice(0, 20).map((req) => (
                          <button key={req.id} type="button" onClick={() => pickRequest(req)} className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-card px-3 py-2 text-start text-xs hover:border-primary/50">
                            <span className="truncate font-bold">{getLabDisplayPatientName(req, clinic?.labPermissions)}{req.patientCode ? <span className="text-muted-foreground"> #{req.patientCode}</span> : null}</span>
                            <span className="max-w-[45%] truncate text-muted-foreground">{labTestNames(req)}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              {selectedPatient && patientRequests.length > 0 && (
                <div className="space-y-2 rounded-2xl border border-border bg-secondary/30 p-3">
                  <p className="flex items-center gap-1.5 text-xs font-black"><Stethoscope className="h-4 w-4 text-primary" />{L('اللي طلبه الدكتور للمريض', 'What the doctor asked for')}</p>
                  <p className="text-xs text-muted-foreground">{L('شيل علامة أي فحص مش هيتعمل النهارده.', 'Untick any test that will not be done today.')}</p>
                  {patientRequests.map((o) => (
                    <div key={o.id} className="rounded-xl border border-border bg-card px-3 py-1.5">
                      <div className="flex items-center justify-between py-1 text-[0.6875rem] text-muted-foreground">
                        <span dir="ltr">{o.orderNumber} • {o.orderDate}</span>
                        <span>{o.orderType === 'radiology' ? L('أشعة', 'Radiology') : L('تحاليل', 'Lab tests')}</span>
                      </div>
                      {(o.tests || []).map((t, i) => {
                        const on = isRxChecked(o.id, i)
                        return (
                          <label key={i} className="flex min-h-10 cursor-pointer items-center gap-2 text-xs font-bold">
                            <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={on} onChange={(e) => setCheckedRx((prev) => ({ ...prev, [`${o.id}:${i}`]: e.target.checked }))} />
                            <span className={`flex-1 ${on ? '' : 'text-muted-foreground line-through'}`}>{t.testName}</span>
                            {canViewMoney && <span className="tabular-nums text-muted-foreground">{money(t.price)}</span>}
                          </label>
                        )
                      })}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="motion-enter space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <LabTabs
                  label={L('نوع الحجز', 'Booking type')}
                  value={orderType}
                  onChange={(v) => { setOrderType(v); setCatalogQuery('') }}
                  options={[{ id: 'lab', label: L('تحاليل', 'Lab tests') }, { id: 'radiology', label: L('أشعة', 'Radiology') }]}
                />
                {orderType === 'radiology' && (
                  <select value={modality} onChange={(e) => setModality(e.target.value)} aria-label={L('نوع الأشعة', 'Scan type')} className={labSelect}>
                    {RADIOLOGY_MODALITIES.map((m) => <option key={m.id} value={m.id}>{isRtl ? m.ar : m.en}</option>)}
                  </select>
                )}
              </div>

              {tests.some((t) => (t.category || 'lab') === orderType && t.isActive !== false) && (
                <div className="space-y-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute start-3 top-3.5 h-4 w-4 text-muted-foreground" />
                    <Input value={catalogQuery} onChange={(e) => setCatalogQuery(e.target.value)} aria-label={L('ابحث في الدليل', 'Search the catalog')} placeholder={L(`ابحث في الدليل (${catalog.length})`, `Search the catalog (${catalog.length})`)} className="h-11 ps-9 text-sm" />
                  </div>
                  <div className="grid max-h-56 gap-1.5 overflow-y-auto sm:grid-cols-2">
                    {catalog.map((t) => {
                      const on = selectedTestIds.includes(t.id)
                      return (
                        <button key={t.id} type="button" aria-pressed={on} onClick={() => setSelectedTestIds((prev) => on ? prev.filter((id) => id !== t.id) : [...prev, t.id])} className={`flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-start text-xs transition-colors ${on ? 'border-primary bg-primary/10 font-black' : 'border-border font-bold hover:bg-secondary/60'}`}>
                          <CheckCircle2 className={`h-4 w-4 shrink-0 ${on ? 'text-primary' : 'text-border'}`} />
                          <span className="min-w-0 flex-1 truncate" title={isLabPackage(t) ? t.packageTestIds!.map((id) => tests.find((x) => x.id === id)?.name).filter(Boolean).join('، ') : undefined}>{t.name}</span>
                          {isLabPackage(t) && <LabPill className="bg-primary/10 text-primary">{L(`باقة ${t.packageTestIds!.length}`, `Pack of ${t.packageTestIds!.length}`)}</LabPill>}
                          {canViewMoney && <span className="shrink-0 tabular-nums text-muted-foreground">{t.price}</span>}
                        </button>
                      )
                    })}
                    {!catalog.length && <p className="py-4 text-center text-xs text-muted-foreground sm:col-span-2">{L('مفيش نتيجة بالاسم ده. اكتبه تحت كفحص خاص.', 'Nothing matches. Type it below as a custom test.')}</p>}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div className={`space-y-1.5 ${canViewMoney ? 'col-span-2' : 'col-span-3'}`}>
                  <Label htmlFor="lab-booking-custom" className="text-xs font-bold">{L('فحص مش موجود في الدليل', 'Test not in the catalog')}</Label>
                  <Input id="lab-booking-custom" value={customName} onChange={(e) => setCustomName(e.target.value)} placeholder={orderType === 'radiology' ? L('مثال: أشعة على الصدر', 'e.g. Chest X-ray') : L('مثال: صورة دم كاملة', 'e.g. Complete blood count')} className="h-11 text-sm" />
                </div>
                {canViewMoney && (
                  <div className="space-y-1.5">
                    <Label htmlFor="lab-booking-custom-price" className="text-xs font-bold">{L('السعر', 'Price')}</Label>
                    <Input id="lab-booking-custom-price" type="number" min={0} value={customPrice} onChange={(e) => setCustomPrice(e.target.value)} className="h-11 text-sm" />
                  </div>
                )}
              </div>

              {picked.length > 0 && (
                <div className="rounded-2xl border border-border p-3">
                  <div className="flex items-center justify-between gap-2 pb-1">
                    <p className="flex flex-wrap items-center gap-1.5 text-xs font-black">
                      {L('المختار', 'Selected')}
                      <LabPill className="bg-primary/10 text-primary">{L(`${picked.filter((t) => t.category !== 'radiology').length} تحاليل`, `${picked.filter((t) => t.category !== 'radiology').length} tests`)}</LabPill>
                      <LabPill className="bg-primary/10 text-primary">{L(`${picked.filter((t) => t.category === 'radiology').length} أشعة`, `${picked.filter((t) => t.category === 'radiology').length} scans`)}</LabPill>
                    </p>
                    <button type="button" onClick={() => setSelectedTestIds([])} className="min-h-9 cursor-pointer px-2 text-xs font-bold text-rose-600 hover:underline">{L('مسح الكل', 'Clear all')}</button>
                  </div>
                  <div className="divide-y divide-border/60">
                    {picked.map((t) => (
                      <div key={t.id} className="flex items-center gap-2 py-2 text-xs">
                        <span className="min-w-0 flex-1 truncate font-bold">{t.name}</span>
                        {canViewMoney && (
                          <>
                            <span className="tabular-nums text-muted-foreground">{t.price}</span>
                            <Input type="number" min={0} aria-label={L(`خصم ${t.name}`, `Discount on ${t.name}`)} placeholder={L('خصم', 'Disc.')} value={testDiscounts[t.id] || ''} onChange={(e) => setTestDiscounts((prev) => ({ ...prev, [t.id]: e.target.value }))} className="h-9 w-20 px-2 text-xs" />
                            <span className="w-14 text-end font-black tabular-nums">{num(t.price) - discountOf(t)}</span>
                          </>
                        )}
                        <button type="button" aria-label={L(`شيل ${t.name}`, `Remove ${t.name}`)} onClick={() => setSelectedTestIds((prev) => prev.filter((id) => id !== t.id))} className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-rose-600"><X className="h-4 w-4" /></button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {canViewMoney && (gross > 0 || requestsTotal > 0) && (
                <div className="space-y-3 rounded-2xl bg-[#0B1E45] p-4 text-white">
                  {gross > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white/75">{L('خصم على الفاتورة كلها', 'Discount on the whole invoice')}</span>
                      <div className="flex items-center gap-1.5">
                        <div className="flex rounded-xl bg-white/10 p-1">
                          {(['fixed', 'percentage'] as const).map((tp) => (
                            <button key={tp} type="button" aria-pressed={invType === tp} onClick={() => setInvType(tp)} className={`h-8 min-w-9 cursor-pointer rounded-lg px-2 text-xs font-black ${invType === tp ? 'bg-white text-[#0B1E45]' : 'text-white/75'}`}>{tp === 'fixed' ? egp : '%'}</button>
                          ))}
                        </div>
                        <Input type="number" min={0} aria-label={L('قيمة الخصم', 'Discount value')} value={invValue} onChange={(e) => setInvValue(e.target.value)} placeholder="0" className="h-10 w-20 border-white/20 bg-white/10 text-sm text-white placeholder:text-white/50" />
                      </div>
                    </div>
                  )}
                  <div className="flex items-end justify-between gap-3">
                    <div className="text-xs font-bold text-white/75">
                      <p>{L('الإجمالي', 'Total')}</p>
                      {requestsTotal > 0 && <p className="mt-0.5 font-semibold">{L(`منهم ${money(requestsTotal)} طلب الدكتور`, `Including ${money(requestsTotal)} doctor's request`)}</p>}
                      {gross !== net && <p className="mt-0.5 font-semibold line-through">{money(gross + requestsTotal)}</p>}
                    </div>
                    <span className="text-2xl font-black tabular-nums">{money(net + requestsTotal)}</span>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <LabTabs
                  label={L('الدفع', 'Payment')}
                  value={paymentStatus}
                  onChange={setPaymentStatus}
                  options={[{ id: 'paid', label: L('مدفوع', 'Paid') }, { id: 'unpaid', label: L('الدفع عند الاستلام', 'Pay on collection') }]}
                />
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-bold">
                  <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={assignQueue} onChange={(e) => setAssignQueue(e.target.checked)} />
                  {L('إصدار دور انتظار', 'Give a turn number')}
                </label>
              </div>
            </div>
          )}
        </ModalBody>
        <ModalFooter>
          {step === 2 && <button type="button" onClick={() => setStep(1)} className={`${labButton.outline} h-11`}>{L('رجوع', 'Back')}</button>}
          <button type="submit" disabled={creating} className={`${labButton.primary} h-11 px-6`}>
            {step === 1
              ? L('التالي', 'Next')
              : creating
                ? L('جاري الحجز...', 'Booking...')
                : patientRequests.length > 0 || assignQueue ? L('حجز وإصدار دور', 'Book and give a turn') : L('حفظ من غير دور', 'Save without a turn')}
          </button>
        </ModalFooter>
      </form>
    </Modal>
  )
}
