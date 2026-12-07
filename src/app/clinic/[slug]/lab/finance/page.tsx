'use client'

import React, { use, useEffect, useState } from 'react'
import { BarChart3, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AnimatedNumber } from '@/components/common/AnimatedNumber'
import { toast } from 'sonner'

export default function LabFinancePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const today = new Date().toISOString().slice(0, 10)
  const monthStart = `${today.slice(0, 8)}01`
  const [from, setFrom] = useState(monthStart)
  const [to, setTo] = useState(today)
  const [summary, setSummary] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  const loadFinance = async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/finance?from=${from}&to=${to}`, {
        cache: 'no-store',
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.summary) {
        setSummary(data.summary)
      } else {
        toast.error(data.error || 'تعذر تحميل التقرير المالي')
      }
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadFinance()
  }, [slug])

  const erp = summary?.erpSummary || {}
  const labCollected = Number(erp.labCollected || 0)
  const inventoryCost = Number(erp.inventoryConsumptionCost || 0)
  const paidPurchases = Number(erp.paidPurchasesOutflow || 0)
  const manualExpenses = Number(erp.manualExpensesTotal || 0)
  const netLabFlow = labCollected - paidPurchases - manualExpenses

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-teal-600" />
            <span>التقارير المالية للمعمل والأشعة</span>
          </h1>
          <p className="text-xs text-muted-foreground">
            إيرادات التحاليل والأشعة، تكلفة استهلاك المستلزمات، المشتريات والمصروفات المرتبطة بالعيادة.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => window.print()} className="rounded-xl text-xs font-bold gap-1.5 cursor-pointer">
          <Printer className="w-3.5 h-3.5" />
          <span>طباعة التقرير</span>
        </Button>
      </div>

      <div className="yalla-card p-4 flex flex-wrap items-end gap-3 print:hidden">
        <div className="space-y-1">
          <Label className="text-xs font-bold">من تاريخ</Label>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 text-xs font-mono" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs font-bold">إلى تاريخ</Label>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 text-xs font-mono" />
        </div>
        <Button type="button" onClick={loadFinance} disabled={loading} className="h-9 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold px-5 cursor-pointer">
          {loading ? 'جاري التحميل...' : 'تحديث التقرير'}
        </Button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="yalla-card p-4 border-emerald-500/25">
          <span className="text-xs font-bold text-muted-foreground">تحصيل المعمل والأشعة</span>
          <div className="text-2xl font-black font-mono text-emerald-600 mt-1"><AnimatedNumber value={labCollected} suffix=" ج.م" /></div>
        </div>
        <div className="yalla-card p-4 border-amber-500/25">
          <span className="text-xs font-bold text-muted-foreground">تكلفة استهلاك الكواشف</span>
          <div className="text-2xl font-black font-mono text-amber-600 mt-1"><AnimatedNumber value={inventoryCost} suffix=" ج.م" /></div>
        </div>
        <div className="yalla-card p-4 border-rose-500/25">
          <span className="text-xs font-bold text-muted-foreground">مشتريات مدفوعة</span>
          <div className="text-2xl font-black font-mono text-rose-600 mt-1"><AnimatedNumber value={paidPurchases} suffix=" ج.م" /></div>
        </div>
        <div className="yalla-card p-4 border-rose-500/25">
          <span className="text-xs font-bold text-muted-foreground">مصروفات تشغيلية</span>
          <div className="text-2xl font-black font-mono text-rose-600 mt-1"><AnimatedNumber value={manualExpenses} suffix=" ج.م" /></div>
        </div>
        <div className="yalla-card p-4 border-teal-500/30 col-span-2 lg:col-span-1">
          <span className="text-xs font-bold text-muted-foreground">صافي التدفق النقدي</span>
          <div className={`text-2xl font-black font-mono mt-1 ${netLabFlow >= 0 ? 'text-teal-600' : 'text-rose-600'}`}>
            <AnimatedNumber value={netLabFlow} suffix=" ج.م" />
          </div>
        </div>
      </div>
    </div>
  )
}
