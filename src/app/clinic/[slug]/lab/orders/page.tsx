'use client'

import { useCanViewMoney } from '@/lib/use-can-view-money'
import React, { use, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  ClipboardList,
  Search,
  Plus,
  X,
  Printer,
  Wallet,
  FileText,
  FlaskConical,
  ScanLine,
  Clock,
} from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { useLanguage } from '@/context/LanguageContext'
import { isLabOrderAwaitingCheckIn, isLabOrderPerformed, LAB_STATUS_LABELS, LAB_STATUS_LABELS_EN, type LabOrder, type LabTestDefinition } from '@/lib/clinic-erp'
import { LabKpiCard } from '@/components/clinic/lab/YallaLabMotion'
import { Modal, ModalHeader } from '@/components/ui/modal'
import { fetchLabSnapshot, labMutation, useLabOfflineReload } from '@/lib/offline/lab-offline'

export default function LabOrdersPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const canViewMoney = useCanViewMoney(slug)
  const { isRtl } = useLanguage()
  const [orders, setOrders] = useState<LabOrder[]>([])
  const [tests, setTests] = useState<LabTestDefinition[]>([])
  const [summary, setSummary] = useState<any>({})
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [sourceFilter, setSourceFilter] = useState<'all' | 'rx' | 'direct'>('all')
  const [selectedOrder, setSelectedOrder] = useState<LabOrder | null>(null)

  // New Order Modal
  const [showNewModal, setShowNewModal] = useState(false)
  const [newPatientName, setNewPatientName] = useState('')
  const [newPatientPhone, setNewPatientPhone] = useState('')
  const [newOrderType, setNewOrderType] = useState<'lab' | 'radiology'>('lab')
  const [newSelectedIds, setNewSelectedIds] = useState<string[]>([])
  const [creating, setCreating] = useState(false)

  const loadOrders = async () => {
    setLoading(true)
    try {
      const res = await fetchLabSnapshot(slug, `/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        setOrders(data.orders || [])
        setTests(data.tests || [])
        setSummary(data.summary || {})
        if (!selectedOrder && (data.orders || []).length > 0) {
          setSelectedOrder(data.orders[0])
        }
      }
    } catch {
      toast.error('تعذر تحميل طلبات التحاليل')
    } finally {
      setLoading(false)
    }
  }
  useLabOfflineReload(() => loadOrders())

  useEffect(() => {
    void loadOrders()
  }, [slug])

  const filteredOrders = useMemo(() => {
    const q = query.trim().toLowerCase()
    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false
      if (sourceFilter === 'rx' && !o.prescriptionId) return false
      if (sourceFilter === 'direct' && o.prescriptionId) return false
      if (!q) return true
      const hay = `${o.orderNumber || ''} ${o.patientName || ''} ${o.patientCode || ''} ${(o.tests || []).map((t) => t.testName).join(' ')}`.toLowerCase()
      return hay.includes(q)
    })
  }, [orders, query, statusFilter, sourceFilter])

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newPatientName.trim()) return toast.error('يرجى إدخال اسم المريض')
    const chosen = tests
      .filter((t) => newSelectedIds.includes(t.id))
      .map((t) => ({
        testId: t.id,
        testName: t.name,
        testCode: t.code,
        price: t.price,
        sampleType: t.sampleType,
      }))
    if (!chosen.length) return toast.error('اختر تحليلاً أو فحصاً واحداً على الأقل')
    setCreating(true)
    try {
      const res = await labMutation(slug, {
          action: 'create_order',
          patientName: newPatientName.trim(),
          patientPhone: newPatientPhone.trim(),
          orderType: newOrderType,
          tests: chosen,
          paymentStatus: 'unpaid',
        })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return toast.error(data.error || 'تعذر إنشاء الطلب')
      toast.success('تم إنشاء طلب التحليل بنجاح')
      setShowNewModal(false)
      setNewPatientName('')
      setNewPatientPhone('')
      setNewSelectedIds([])
      await loadOrders()
      if (data.order) setSelectedOrder(data.order)
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-[#082544] dark:text-white flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-[#087BFF]" />
            <span>طلبات التحاليل والأشعة</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            إدارة جميع طلبات المعمل القادمة من الروشتة الطبية أو الحجز المباشر مع تتبع الحالة والدفع.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => setShowNewModal(true)}
          className="rounded-xl bg-[#087BFF] hover:bg-[#087BFF]/90 text-white text-xs font-bold gap-1.5 shadow-sm cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>طلب جديد</span>
        </Button>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <LabKpiCard label="إجمالي الطلبات" value={orders.length} icon={ClipboardList} tone="blue" />
        <LabKpiCard label="طلبات اليوم" value={summary.todayCount || 0} icon={Clock} tone="cyan" delay={0.05} />
        <LabKpiCard label="من الروشتات" value={orders.filter((o) => Boolean(o.prescriptionId)).length} icon={FileText} tone="teal" delay={0.1} />
        {canViewMoney && <LabKpiCard label="مبالغ مستحقة" value={summary.dueRevenue || 0} suffix=" ج.م" icon={Wallet} tone="rose" delay={0.15} />}
      </div>

      {/* Search & Filters */}
      <div className="rounded-2xl bg-white dark:bg-card border border-border p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-muted-foreground absolute right-3 top-2.5" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث برقم الطلب، اسم المريض، الكود، أو التحليل..."
            className="pr-9 h-9 text-xs"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-xl border border-border bg-background px-3 text-xs font-bold"
        >
          <option value="all">{isRtl ? 'كل الحالات' : 'All statuses'}</option>
          {Object.entries(isRtl ? LAB_STATUS_LABELS : LAB_STATUS_LABELS_EN).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value as any)}
          className="h-9 rounded-xl border border-border bg-background px-3 text-xs font-bold"
        >
          <option value="all">{isRtl ? 'كل المصادر' : 'All sources'}</option>
          <option value="rx">{isRtl ? 'من الروشتة الطبية' : 'From prescription'}</option>
          <option value="direct">{isRtl ? 'حجز مباشر' : 'Direct booking'}</option>
        </select>
      </div>

      {/* Table + Side Detail Panel */}
      <div className="grid lg:grid-cols-12 gap-5 items-start">
        <div className={`${selectedOrder ? 'lg:col-span-8' : 'lg:col-span-12'} rounded-3xl bg-white dark:bg-card border border-border overflow-hidden shadow-xs`}>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F1F7FC] dark:bg-muted/40 border-b border-border text-[#082544] dark:text-slate-200">
                <tr>
                  <th className="py-3 px-3 text-right font-black">رقم الطلب</th>
                  <th className="py-3 px-3 text-right font-black">المريض</th>
                  <th className="py-3 px-3 text-right font-black">التاريخ</th>
                  <th className="py-3 px-3 text-center font-black">التحاليل</th>
                  <th className="py-3 px-3 text-center font-black">المصدر</th>
                  <th className="py-3 px-3 text-center font-black">الحالة</th>
                  <th className="py-3 px-3 text-center font-black">المالية</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-muted-foreground">
                      جاري تحميل الطلبات...
                    </td>
                  </tr>
                ) : filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-muted-foreground">
                      لا توجد طلبات مطابقة للبحث.
                    </td>
                  </tr>
                ) : (
                  filteredOrders.map((ord) => {
                    const active = selectedOrder?.id === ord.id
                    return (
                      <tr
                        key={ord.id}
                        onClick={() => setSelectedOrder(ord)}
                        className={`cursor-pointer transition-colors ${
                          active ? 'bg-[#087BFF]/10' : 'hover:bg-[#F1F7FC]/70 dark:hover:bg-muted/20'
                        }`}
                      >
                        <td className="py-3 px-3 font-mono font-black text-[#087BFF]">{ord.orderNumber}</td>
                        <td className="py-3 px-3 font-bold text-foreground">
                          {ord.patientName}
                          {ord.patientCode && (
                            <span className="text-[0.625rem] font-mono text-muted-foreground mr-1.5">#{ord.patientCode}</span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono text-muted-foreground">{ord.orderDate}</td>
                        <td className="py-3 px-3 text-center font-bold">{(ord.tests || []).length}</td>
                        <td className="py-3 px-3 text-center">
                          <Badge variant="outline" className="text-[0.625rem]">
                            {ord.prescriptionId ? 'روشتة' : 'مباشر'}
                          </Badge>
                        </td>
                        <td className="py-3 px-3 text-center">
                          {isLabOrderAwaitingCheckIn(ord) ? (
                            <Badge className="bg-[#7C3AED]/15 text-[#6D28D9] dark:text-[#C4B5FD] border-0 text-[0.625rem]">
                              لسه ماتحجزش
                            </Badge>
                          ) : (
                            <Badge className="bg-[#0D9488]/15 text-[#0D9488] border-0 text-[0.625rem]">
                              {LAB_STATUS_LABELS[ord.status] || ord.status}
                            </Badge>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center font-mono font-bold">
                          {ord.dueAmount > 0 ? (
                            <span className="text-rose-600">{canViewMoney ? `${ord.totalPrice} ج.م (مستحق)` : 'مستحق'}</span>
                          ) : (
                            <span className="text-emerald-600">{canViewMoney ? `${ord.totalPrice} ج.م` : 'مدفوع'}</span>
                          )}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Side Detail Drawer */}
        <AnimatePresence>
          {selectedOrder && (
            <motion.aside
              initial={{ opacity: 0, x: -16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16 }}
              className="lg:col-span-4 rounded-3xl bg-white dark:bg-card border border-[#087BFF]/25 p-5 shadow-sm space-y-4"
            >
              <div className="flex items-start justify-between gap-2 border-b border-border pb-3">
                <div>
                  <span className="text-[0.625rem] font-black text-[#087BFF] block">تفاصيل طلب التحليل</span>
                  <h3 className="text-base font-black font-mono">{selectedOrder.orderNumber}</h3>
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  onClick={() => setSelectedOrder(null)}
                  className="h-7 w-7 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>

              <div className="rounded-2xl bg-[#F1F7FC] dark:bg-muted/30 p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">المريض:</span>
                  <span className="font-black">{selectedOrder.patientName}</span>
                </div>
                {selectedOrder.patientCode && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">كود المريض:</span>
                    <span className="font-mono font-bold">#{selectedOrder.patientCode}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-muted-foreground">الفرع:</span>
                  <span className="font-bold">{selectedOrder.branchName || 'الفرع الرئيسي'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">الحالة:</span>
                  <Badge className="bg-[#0D9488]/15 text-[#0D9488] border-0 text-[0.625rem]">
                    {LAB_STATUS_LABELS[selectedOrder.status] || selectedOrder.status}
                  </Badge>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-black text-foreground">
                  التحاليل المطلوبة ({(selectedOrder.tests || []).length})
                </h4>
                <div className="space-y-1.5">
                  {(selectedOrder.tests || []).map((t, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between text-xs p-2.5 rounded-xl border border-border bg-background"
                    >
                      <span className="font-bold flex items-center gap-1.5">
                        {selectedOrder.orderType === 'radiology' ? (
                          <ScanLine className="w-3.5 h-3.5 text-[#06B6D4]" />
                        ) : (
                          <FlaskConical className="w-3.5 h-3.5 text-[#0D9488]" />
                        )}
                        {t.testName}
                      </span>
                      {canViewMoney && <span className="font-mono text-muted-foreground">{t.price} ج.م</span>}
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-2 border-t border-border">
                {isLabOrderPerformed(selectedOrder) ? (
                  <Link
                    href={`/clinic/${slug}/lab/${selectedOrder.orderType === 'radiology' ? 'radiology' : 'tests'}?orderId=${selectedOrder.id}`}
                  >
                    <Button type="button" className="w-full rounded-xl bg-[#087BFF] hover:bg-[#087BFF]/90 text-white text-xs font-bold gap-1.5 cursor-pointer">
                      <FileText className="w-3.5 h-3.5" />
                      <span>فتح محرر النتائج والتقرير</span>
                    </Button>
                  </Link>
                ) : (
                  <p className="rounded-xl bg-muted/60 px-3 py-2 text-[0.6875rem] font-bold text-muted-foreground text-center">
                    {isLabOrderAwaitingCheckIn(selectedOrder)
                      ? 'طلب من الدكتور: احجزه من لوحة المعمل الأول'
                      : 'النتيجة هتفتح بعد تسجيل إن المريض عمل التحليل / الأشعة'}
                  </p>
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => window.print()}
                  className="w-full rounded-xl text-xs font-bold gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة نموذج الطلب</span>
                </Button>
              </div>
            </motion.aside>
          )}
        </AnimatePresence>
      </div>

      {/* Create New Order Modal */}
      <Modal open={showNewModal} onOpenChange={setShowNewModal} size="md" tone="lab" mobile="fullscreen" dirty={Boolean(newPatientName || newSelectedIds.length)}>
        <ModalHeader icon={<FlaskConical className="h-5 w-5" />} title={isRtl ? 'إنشاء طلب تحليل / أشعة جديد' : 'New lab / radiology order'} />
        <form onSubmit={handleCreateOrder} className="yc-body space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-bold">{isRtl ? 'اسم المريض' : 'Patient name'}</Label>
                <Input value={newPatientName} onChange={(e) => setNewPatientName(e.target.value)} className="h-9 text-xs" required />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold">{isRtl ? 'رقم الهاتف' : 'Phone number'}</Label>
                <Input value={newPatientPhone} onChange={(e) => setNewPatientPhone(e.target.value)} className="h-9 text-xs font-mono" dir="ltr" />
              </div>
            </div>
            <div className="flex gap-2">
              {(['lab', 'radiology'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setNewOrderType(t)
                    setNewSelectedIds([])
                  }}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                    newOrderType === t ? 'bg-[#087BFF] text-white' : 'bg-muted text-muted-foreground'
                  }`}
                >
                  {t === 'lab' ? (isRtl ? 'تحاليل طبية' : 'Lab tests') : (isRtl ? 'أشعة تشخيصية' : 'Radiology')}
                </button>
              ))}
            </div>
            <div className="max-h-48 overflow-y-auto space-y-1.5 border border-border rounded-xl p-2">
              {tests
                .filter((t) => (t.category || 'lab') === newOrderType && t.isActive !== false)
                .map((t) => {
                  const active = newSelectedIds.includes(t.id)
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        setNewSelectedIds((prev) => (active ? prev.filter((id) => id !== t.id) : [...prev, t.id]))
                      }
                      className={`w-full text-start px-3 py-2 rounded-lg text-xs flex justify-between cursor-pointer ${
                        active ? 'bg-[#087BFF]/15 text-[#087BFF] font-bold' : 'hover:bg-muted/50'
                      }`}
                    >
                      <span>{t.name}</span>
                      {canViewMoney && <span className="font-mono">{t.price} {isRtl ? 'ج.م' : 'EGP'}</span>}
                    </button>
                  )
                })}
            </div>
            <div className="yc-footer">
              <Button type="button" variant="outline" onClick={() => setShowNewModal(false)} className="rounded-xl text-xs">
                {isRtl ? 'إلغاء' : 'Cancel'}
              </Button>
              <Button data-primary type="submit" disabled={creating} className="rounded-xl bg-[#087BFF] text-white text-xs font-bold px-5 cursor-pointer">
                {creating ? (isRtl ? 'جاري الإنشاء...' : 'Creating...') : (isRtl ? 'حفظ الطلب' : 'Save order')}
              </Button>
            </div>
        </form>
      </Modal>
    </div>
  )
}
