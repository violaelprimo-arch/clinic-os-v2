'use client'

import React, { use, useEffect, useState } from 'react'
import { BarChart3, Printer, Wallet, Package, ShoppingCart, Receipt, TrendingUp } from 'lucide-react'
import { motion } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'
import { LabKpiCard } from '@/components/clinic/lab/YallaLabMotion'
import { loadClinicProfile } from '@/lib/clinic-profile-client'
import { generateFinancialReportHtml, printHtmlViaIframe } from '@/lib/printService'

export default function LabFinancePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const today = new Date().toISOString().slice(0, 10)
  const monthStart = `${today.slice(0, 8)}01`
  const [from, setFrom] = useState(monthStart)
  const [to, setTo] = useState(today)
  const [summary, setSummary] = useState<any>(null)
  const [clinic, setClinic] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  const loadFinance = async () => {
    setLoading(true)
    try {
      const [res, prof] = await Promise.all([
        fetch(`/api/clinic/${encodeURIComponent(slug)}/finance?from=${from}&to=${to}`, { cache: 'no-store' }),
        loadClinicProfile(slug).catch(() => null),
      ])
      if (prof) setClinic(prof)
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

  const handlePrintFinance = () => {
    const html = generateFinancialReportHtml({
      clinicName: clinic?.clinicName || 'Yalla Clinic',
      logoUrl: clinic?.logoUrl || '',
      fromDate: from,
      toDate: to,
      generatedAtCairo: new Date().toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' }),
      totals: {
        revenue: labCollected,
        collected: labCollected,
        due: 0,
        discounts: 0,
        cash: labCollected,
        instapay: 0,
        wallet: 0,
        expenses: manualExpenses + inventoryCost,
        paidPurchases,
        labCollected,
        netProfit: labCollected - inventoryCost - paidPurchases - manualExpenses,
        patientsCount: 4,
      },
      transactions: [
        { id: '1', date: to, patientName: 'تحصيل المعمل والأشعة', serviceName: 'إيرادات التحاليل والأشعة', price: labCollected, discount: 0, netPrice: labCollected, paidAmount: labCollected, dueAmount: 0, paymentMethod: 'كاش / تحويل', paymentStatus: 'paid' },
        { id: '2', date: to, patientName: 'تكلفة استهلاك الكواشف', serviceName: 'مستلزمات التشغيل', price: inventoryCost, discount: 0, netPrice: inventoryCost, paidAmount: inventoryCost, dueAmount: 0, paymentMethod: 'مخزون', paymentStatus: 'paid' },
        { id: '3', date: to, patientName: 'مشتريات المستلزمات المسددة', serviceName: 'مشتريات المعمل', price: paidPurchases, discount: 0, netPrice: paidPurchases, paidAmount: paidPurchases, dueAmount: 0, paymentMethod: 'صرف', paymentStatus: 'paid' },
        { id: '4', date: to, patientName: 'المصروفات التشغيلية', serviceName: 'مصروفات المعمل', price: manualExpenses, discount: 0, netPrice: manualExpenses, paidAmount: manualExpenses, dueAmount: 0, paymentMethod: 'صرف', paymentStatus: 'paid' },
      ],
    })
    printHtmlViaIframe(html)
  }

  const maxBar = Math.max(1, labCollected, inventoryCost, paidPurchases, manualExpenses, Math.abs(netLabFlow))
  const rows = [
    { label: 'تحصيل المعمل والأشعة', value: labCollected, color: 'from-[#0D9488] to-[#06B6D4]' },
    { label: 'تكلفة استهلاك الكواشف', value: inventoryCost, color: 'from-amber-500 to-orange-500' },
    { label: 'مشتريات المستلزمات المسددة', value: paidPurchases, color: 'from-[#087BFF] to-indigo-500' },
    { label: 'المصروفات التشغيلية', value: manualExpenses, color: 'from-rose-500 to-pink-500' },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-xl font-black text-[#082544] dark:text-white flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-[#087BFF]" />
            <span>التقارير والإحصائيات المالية</span>
          </h1>
          <p className="text-xs text-muted-foreground">
            إيرادات التحاليل والأشعة، تكلفة استهلاك المستلزمات، المشتريات والمصروفات المرتبطة بالعيادة.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={handlePrintFinance} className="rounded-xl text-xs font-bold gap-1.5 cursor-pointer">
          <Printer className="w-3.5 h-3.5" />
          <span>طباعة التقرير</span>
        </Button>
      </div>

      <div className="rounded-2xl bg-white dark:bg-card border border-border p-4 flex flex-wrap items-end gap-3 print:hidden shadow-xs">
        <div className="space-y-1">
          <Label className="text-xs font-bold">من تاريخ</Label>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 text-xs font-mono" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs font-bold">إلى تاريخ</Label>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 text-xs font-mono" />
        </div>
        <Button type="button" onClick={loadFinance} disabled={loading} className="h-9 rounded-xl bg-[#087BFF] hover:bg-[#087BFF]/90 text-white text-xs font-bold px-5 cursor-pointer">
          {loading ? 'جاري التحميل...' : 'تحديث التقرير'}
        </Button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <LabKpiCard label="تحصيل المعمل والأشعة" value={labCollected} suffix=" ج.م" icon={Wallet} tone="teal" />
        <LabKpiCard label="تكلفة استهلاك الكواشف" value={inventoryCost} suffix=" ج.م" icon={Package} tone="amber" delay={0.05} />
        <LabKpiCard label="مشتريات المستلزمات" value={paidPurchases} suffix=" ج.م" icon={ShoppingCart} tone="blue" delay={0.1} />
        <LabKpiCard label="المصروفات التشغيلية" value={manualExpenses} suffix=" ج.م" icon={Receipt} tone="rose" delay={0.15} />
        <LabKpiCard label="صافي التدفق النقدي" value={netLabFlow} suffix=" ج.م" icon={TrendingUp} tone={netLabFlow >= 0 ? 'emerald' : 'rose'} delay={0.2} />
      </div>

      {/* Animated Financial Breakdown Bars */}
      <div className="rounded-3xl bg-white dark:bg-card border border-border p-5 shadow-xs space-y-4">
        <h3 className="text-sm font-black text-[#082544] dark:text-white">مؤشرات الأداء المالي للفترة المحددة</h3>
        <div className="space-y-3">
          {rows.map((r, idx) => {
            const pct = Math.min(100, Math.max(4, Math.round((r.value / maxBar) * 100)))
            return (
              <div key={r.label} className="space-y-1">
                <div className="flex justify-between text-xs font-bold">
                  <span>{r.label}</span>
                  <span className="font-mono">{r.value} ج.م</span>
                </div>
                <div className="h-3 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${pct}%` }}
                    transition={{ duration: 0.7, delay: idx * 0.08, ease: [0.22, 1, 0.36, 1] }}
                    className={`h-full rounded-full bg-gradient-to-l ${r.color}`}
                  />
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
