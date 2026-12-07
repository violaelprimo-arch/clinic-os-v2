'use client'

import React, { use, useEffect, useMemo, useState } from 'react'
import { Receipt, Wallet, Printer, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { AnimatedNumber } from '@/components/common/AnimatedNumber'
import { toast } from 'sonner'
import type { LabOrder } from '@/lib/clinic-erp'

export default function LabAccountsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const [orders, setOrders] = useState<LabOrder[]>([])
  const [filter, setFilter] = useState<'all' | 'due' | 'paid'>('all')
  const [loading, setLoading] = useState(true)

  const loadOrders = async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store' })
      if (res.ok) {
        const data = await res.json()
        setOrders(data.orders || [])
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <Receipt className="w-5 h-5 text-teal-600" />
            <span>حسابات المعمل والأشعة</span>
          </h1>
          <p className="text-xs text-muted-foreground">متابعة التحصيلات والمبالغ المستحقة وإصدار الفواتير.</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => window.print()} className="rounded-xl text-xs font-bold gap-1.5 cursor-pointer">
          <Printer className="w-3.5 h-3.5" />
          <span>طباعة كشف الحسابات</span>
        </Button>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <div className="yalla-card p-4">
          <span className="text-xs font-bold text-muted-foreground">إجمالي الفواتير</span>
          <div className="text-2xl font-black font-mono mt-1"><AnimatedNumber value={metrics.total} suffix=" ج.م" /></div>
        </div>
        <div className="yalla-card p-4 border-emerald-500/25">
          <span className="text-xs font-bold text-emerald-700">تم تحصيله</span>
          <div className="text-2xl font-black font-mono text-emerald-600 mt-1"><AnimatedNumber value={metrics.collected} suffix=" ج.م" /></div>
        </div>
        <div className="yalla-card p-4 border-rose-500/25">
          <span className="text-xs font-bold text-rose-700">مستحق التحصيل</span>
          <div className="text-2xl font-black font-mono text-rose-600 mt-1"><AnimatedNumber value={metrics.due} suffix=" ج.م" /></div>
        </div>
      </div>

      <div className="flex gap-2 print:hidden">
        {(['all', 'due', 'paid'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
              filter === f ? 'bg-teal-600 text-white' : 'bg-muted text-muted-foreground'
            }`}
          >
            {f === 'all' ? 'الكل' : f === 'due' ? 'مستحق للدفع' : 'مسدد بالكامل'}
          </button>
        ))}
      </div>

      <div className="yalla-card p-4 space-y-2">
        {loading ? (
          <p className="text-xs text-muted-foreground py-8 text-center">جاري التحميل...</p>
        ) : visibleOrders.length === 0 ? (
          <p className="text-xs text-muted-foreground py-8 text-center">لا توجد فواتير مطابقة.</p>
        ) : (
          visibleOrders.map((ord) => (
            <div key={ord.id} className="p-3 rounded-2xl border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-bold">{ord.patientName}</span>
                  <span className="font-mono text-[11px] text-muted-foreground">{ord.orderNumber}</span>
                  <Badge variant={ord.dueAmount > 0 ? 'destructive' : 'secondary'} className="text-[10px]">
                    {ord.dueAmount > 0 ? `متبقي ${ord.dueAmount} ج.م` : 'مسدد'}
                  </Badge>
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  {(ord.tests || []).map((t) => t.testName).join('، ')} • الإجمالي: {ord.totalPrice} ج.م
                </p>
              </div>
              {ord.dueAmount > 0 ? (
                <div className="flex items-center gap-1.5 print:hidden">
                  <Button type="button" size="sm" onClick={() => collectPayment(ord, 'cash')} className="h-8 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1 cursor-pointer">
                    <Wallet className="w-3.5 h-3.5" />
                    <span>تحصيل كاش</span>
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => collectPayment(ord, 'instapay')} className="h-8 rounded-xl text-xs font-bold cursor-pointer">
                    إنستاباي
                  </Button>
                </div>
              ) : (
                <span className="inline-flex items-center gap-1 text-emerald-600 font-bold text-xs">
                  <CheckCircle2 className="w-4 h-4" />
                  مكتمل
                </span>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
