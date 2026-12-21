'use client'

import React, { use, useEffect, useMemo, useState } from 'react'
import { Receipt, Wallet, Printer, CheckCircle2, Eye, FileText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { loadClinicProfile } from '@/lib/clinic-profile-client'
import { LabKpiCard } from '@/components/clinic/lab/YallaLabMotion'
import {
  generateThermalReceiptHtml,
  generateFinancialReportHtml,
  printHtmlViaIframe,
} from '@/lib/printService'
import { getLabDisplayPatientName, type LabOrder } from '@/lib/clinic-erp'

export default function LabAccountsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const [orders, setOrders] = useState<LabOrder[]>([])
  const [clinic, setClinic] = useState<any>(null)
  const [selectedOrder, setSelectedOrder] = useState<LabOrder | null>(null)
  const [filter, setFilter] = useState<'all' | 'due' | 'paid'>('all')
  const [loading, setLoading] = useState(true)

  const loadOrders = async () => {
    setLoading(true)
    try {
      const [res, prof] = await Promise.all([
        fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store' }),
        loadClinicProfile(slug).catch(() => null),
      ])
      if (prof) setClinic(prof)
      if (res.ok) {
        const data = await res.json()
        const list = (data.orders || []) as LabOrder[]
        setOrders(list)
        if (!selectedOrder && list[0]) setSelectedOrder(list[0])
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadOrders()
  }, [slug])

  const metrics = useMemo(() => {
    return orders.reduce(
      (acc, o) => {
        if (o.status === 'cancelled') return acc
        acc.total += Number(o.totalPrice || 0)
        acc.collected += Number(o.paidAmount || 0)
        acc.due += Number(o.dueAmount || 0)
        return acc
      },
      { total: 0, collected: 0, due: 0 },
    )
  }, [orders])

  const visibleOrders = useMemo(() => {
    if (filter === 'due') return orders.filter((o) => Number(o.dueAmount || 0) > 0)
    if (filter === 'paid') return orders.filter((o) => Number(o.dueAmount || 0) <= 0 && o.paymentStatus === 'paid')
    return orders
  }, [orders, filter])

  const collectPayment = async (order: LabOrder, method: 'cash' | 'instapay' | 'wallet') => {
    const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'collect_payment',
        orderId: order.id,
        amount: order.dueAmount,
        paymentMethod: method,
      }),
    })
    if (res.ok) {
      toast.success('تم تحصيل المبلغ بنجاح')
      await loadOrders()
    } else {
      toast.error('تعذر التحصيل')
    }
  }

  const handlePrintClinicInvoice = (ord: LabOrder) => {
    const html = generateThermalReceiptHtml({
      clinicName: clinic?.clinicName || 'Yalla Clinic',
      branchName: ord.branchName || 'الفرع الرئيسي',
      clinicAddress: clinic?.clinicAddress || '',
      clinicPhone: clinic?.clinicPhone || clinic?.doctorPhone || '',
      logoUrl: clinic?.thermalMonoLogoUrl || clinic?.logoUrl || '',
      invoiceNumber: ord.orderNumber || ord.id,
      date: ord.orderDate || new Date().toISOString().slice(0, 10),
      patientName: getLabDisplayPatientName(ord, clinic?.labPermissions),
      patientPhone: ord.patientPhone || '',
      serviceName: (ord.tests || []).map((t) => t.testName).join(' + ') || 'فحوصات معملية',
      originalPrice: Number(ord.totalPrice || 0),
      discountAmount: Number((ord as any).discount || 0),
      netPrice: Number(ord.totalPrice || 0),
      paymentMethod: (ord.paymentMethod as any) || 'cash',
      paymentStatus: ord.dueAmount > 0 ? 'unpaid' : 'paid',
      footerNote: clinic?.receiptFooterNote || 'نتمنى لكم الشفاء العاجل',
      queueNumber: ord.labQueueNumber,
    })
    printHtmlViaIframe(html)
  }

  const handlePrintAccountsReport = () => {
    const today = new Date().toISOString().slice(0, 10)
    const cashSum = visibleOrders.filter((o) => o.paymentMethod === 'cash' || !o.paymentMethod).reduce((s, o) => s + Number(o.paidAmount || 0), 0)
    const instapaySum = visibleOrders.filter((o) => o.paymentMethod === 'instapay').reduce((s, o) => s + Number(o.paidAmount || 0), 0)
    const walletSum = visibleOrders.filter((o) => o.paymentMethod === 'wallet').reduce((s, o) => s + Number(o.paidAmount || 0), 0)
    const html = generateFinancialReportHtml({
      clinicName: clinic?.clinicName || 'Yalla Clinic',
      logoUrl: clinic?.logoUrl || '',
      fromDate: visibleOrders[visibleOrders.length - 1]?.orderDate || today,
      toDate: visibleOrders[0]?.orderDate || today,
      generatedAtCairo: new Date().toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' }),
      totals: {
        revenue: metrics.total,
        collected: metrics.collected,
        due: metrics.due,
        discounts: 0,
        cash: cashSum,
        instapay: instapaySum,
        wallet: walletSum,
        labCollected: metrics.collected,
        patientsCount: visibleOrders.length,
      },
      transactions: visibleOrders.map((ord) => ({
        id: ord.orderNumber || ord.id,
        date: ord.orderDate,
        patientName: getLabDisplayPatientName(ord, clinic?.labPermissions),
        phone: ord.patientPhone || '',
        branchName: ord.branchName || '',
        serviceName: (ord.tests || []).map((t) => t.testName).join('، '),
        price: Number(ord.totalPrice || 0),
        discount: Number((ord as any).discount || 0),
        netPrice: Number(ord.totalPrice || 0),
        paidAmount: Number(ord.paidAmount || 0),
        dueAmount: Number(ord.dueAmount || 0),
        paymentMethod: ord.paymentMethod === 'instapay' ? 'إنستاباي' : ord.paymentMethod === 'wallet' ? 'محفظة' : 'كاش',
        paymentStatus: ord.dueAmount > 0 ? 'unpaid' : 'paid',
      })),
    })
    printHtmlViaIframe(html)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-xl font-black text-[#082544] dark:text-white flex items-center gap-2">
            <Receipt className="w-5 h-5 text-[#087BFF]" />
            <span>حسابات المعمل والفواتير</span>
          </h1>
          <p className="text-xs text-muted-foreground">متابعة التحصيلات والمبالغ المستحقة ومعاينة الفواتير وإصدارها.</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={handlePrintAccountsReport} className="rounded-xl text-xs font-bold gap-1.5 cursor-pointer">
          <Printer className="w-3.5 h-3.5" />
          <span>طباعة كشف الحسابات</span>
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 print:hidden">
        <LabKpiCard label="إجمالي الفواتير" value={metrics.total} suffix=" ج.م" icon={FileText} tone="blue" />
        <LabKpiCard label="إجمالي المحصل" value={metrics.collected} suffix=" ج.م" icon={CheckCircle2} tone="teal" delay={0.05} />
        <LabKpiCard label="فواتير غير مسددة" value={metrics.due} suffix=" ج.م" icon={Wallet} tone="rose" delay={0.1} />
      </div>

      <div className="flex gap-2 print:hidden">
        {(['all', 'due', 'paid'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition ${
              filter === f ? 'bg-[#087BFF] text-white shadow-xs' : 'bg-white dark:bg-card border border-border text-muted-foreground'
            }`}
          >
            {f === 'all' ? 'كل الفواتير' : f === 'due' ? 'غير مسددة' : 'مدفوعة'}
          </button>
        ))}
      </div>

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Invoices Table */}
        <div className="lg:col-span-7 rounded-3xl bg-white dark:bg-card border border-border overflow-hidden shadow-xs print:hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F1F7FC] dark:bg-muted/40 border-b border-border">
                <tr>
                  <th className="py-3 px-3 text-right font-black">رقم الفاتورة</th>
                  <th className="py-3 px-3 text-right font-black">اسم المريض</th>
                  <th className="py-3 px-3 text-center font-black">التاريخ</th>
                  <th className="py-3 px-3 text-center font-black">القيمة</th>
                  <th className="py-3 px-3 text-center font-black">الحالة</th>
                  <th className="py-3 px-3 text-center font-black">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-muted-foreground">جاري التحميل...</td>
                  </tr>
                ) : visibleOrders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-muted-foreground">لا توجد فواتير مطابقة.</td>
                  </tr>
                ) : (
                  visibleOrders.map((ord) => {
                    const active = selectedOrder?.id === ord.id
                    return (
                      <tr
                        key={ord.id}
                        onClick={() => setSelectedOrder(ord)}
                        className={`cursor-pointer transition-colors ${active ? 'bg-[#087BFF]/10' : 'hover:bg-muted/30'}`}
                      >
                        <td className="py-3 px-3 font-mono font-black text-[#087BFF]">{ord.orderNumber}</td>
                        <td className="py-3 px-3 font-bold">{getLabDisplayPatientName(ord, clinic?.labPermissions)}</td>
                        <td className="py-3 px-3 text-center font-mono text-muted-foreground">{ord.orderDate}</td>
                        <td className="py-3 px-3 text-center font-mono font-black">{ord.totalPrice} ج.م</td>
                        <td className="py-3 px-3 text-center">
                          <Badge className={`border-0 text-[0.625rem] ${ord.dueAmount > 0 ? 'bg-rose-500/15 text-rose-700' : 'bg-[#0D9488]/15 text-[#0D9488]'}`}>
                            {ord.dueAmount > 0 ? `متبقي ${ord.dueAmount}` : 'مدفوعة'}
                          </Badge>
                        </td>
                        <td className="py-3 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                          {ord.dueAmount > 0 ? (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => collectPayment(ord, 'cash')}
                              className="h-7 px-2.5 rounded-lg bg-[#0D9488] hover:bg-[#0D9488]/90 text-white text-[0.625rem] font-bold cursor-pointer"
                            >
                              تحصيل
                            </Button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setSelectedOrder(ord)}
                              className="text-muted-foreground hover:text-[#087BFF] cursor-pointer"
                            >
                              <Eye className="w-4 h-4 inline" />
                            </button>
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

        {/* Live Invoice Preview Panel */}
        <div className="lg:col-span-5 rounded-3xl bg-white dark:bg-card border border-border p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3 print:hidden">
            <h3 className="text-sm font-black">معاينة الفاتورة</h3>
            {selectedOrder && (
              <Button type="button" size="sm" variant="outline" onClick={() => handlePrintClinicInvoice(selectedOrder)} className="h-7 rounded-lg text-[0.6875rem] font-bold gap-1 cursor-pointer">
                <Printer className="w-3 h-3" />
                <span>طباعة فاتورة العيادة</span>
              </Button>
            )}
          </div>

          {!selectedOrder ? (
            <p className="text-xs text-muted-foreground py-12 text-center">اختر فاتورة لعرض تفاصيلها.</p>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white text-slate-900 p-4 space-y-4">
              <div className="text-center border-b border-dashed border-slate-300 pb-3 space-y-1">
                <p className="text-sm font-black text-[#082544]">{clinic?.clinicName || 'Yalla Clinic — Yalla Lab'}</p>
                <p className="text-xs font-bold text-[#0D9488]">فاتورة معمل وأشعة</p>
                <p className="text-[0.6875rem] font-mono text-slate-500">رقم الفاتورة: {selectedOrder.orderNumber}</p>
              </div>

              <div className="text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">التاريخ:</span>
                  <span className="font-mono font-bold">{selectedOrder.orderDate}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">اسم المريض:</span>
                  <span className="font-black">{getLabDisplayPatientName(selectedOrder, clinic?.labPermissions)}</span>
                </div>
                {selectedOrder.patientCode && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">كود المريض:</span>
                    <span className="font-mono font-bold">#{selectedOrder.patientCode}</span>
                  </div>
                )}
              </div>

              <div className="border-t border-b border-slate-200 py-2 space-y-1.5 text-xs">
                <div className="flex justify-between font-black text-slate-600 text-[0.6875rem]">
                  <span>البيان</span>
                  <span>السعر</span>
                </div>
                {(selectedOrder.tests || []).map((t, i) => (
                  <div key={i} className="flex justify-between">
                    <span>{t.testName}</span>
                    <span className="font-mono font-bold">{t.price} ج.م</span>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between text-sm font-black">
                <span>الإجمالي</span>
                <span className="font-mono text-[#087BFF]">{selectedOrder.totalPrice} ج.م</span>
              </div>

              <div className="flex justify-center pt-1">
                <span
                  className={`px-4 py-1 rounded-xl text-xs font-black border-2 ${
                    selectedOrder.dueAmount > 0
                      ? 'border-rose-500 text-rose-600 bg-rose-50'
                      : 'border-[#0D9488] text-[#0D9488] bg-emerald-50'
                  }`}
                >
                  {selectedOrder.dueAmount > 0 ? `مستحق ${selectedOrder.dueAmount} ج.م` : '✓ مدفوعة بالكامل'}
                </span>
              </div>

              {selectedOrder.dueAmount > 0 && (
                <div className="flex gap-2 pt-2 print:hidden">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => collectPayment(selectedOrder, 'cash')}
                    className="flex-1 rounded-xl bg-[#0D9488] hover:bg-[#0D9488]/90 text-white text-xs font-bold cursor-pointer"
                  >
                    تحصيل كاش
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => collectPayment(selectedOrder, 'instapay')}
                    className="flex-1 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    إنستاباي
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
