'use client'

import React, { use, useEffect, useState } from 'react'
import { BarChart3, Printer } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LabCard, LabError, LabHeader, LabSkeleton, LabStats, labButton, useLabText } from '@/components/clinic/lab/LabKit'
import { labDisplayName, normalizeLabSettings } from '@/lib/lab-settings'
import type { LabOrder } from '@/lib/clinic-erp'
import { loadClinicProfile } from '@/lib/clinic-profile-client'
import { generateFinancialReportHtml, printHtmlViaIframe } from '@/lib/printService'

export default function LabFinancePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const { L, egp, money } = useLabText()
  const [failed, setFailed] = useState(false)
  const [ordersInRange, setOrdersInRange] = useState(0)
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
      const [res, prof, labRes] = await Promise.all([
        fetch(`/api/clinic/${encodeURIComponent(slug)}/finance?from=${from}&to=${to}`, { cache: 'no-store' }),
        loadClinicProfile(slug).catch(() => null),
        fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store' }).catch(() => null),
      ])
      if (prof) setClinic(prof)
      const data = await res.json().catch(() => ({}))
      setFailed(!(res.ok && data.summary))
      if (res.ok && data.summary) setSummary(data.summary)
      const lab = labRes?.ok ? await labRes.json().catch(() => ({})) : {}
      setOrdersInRange(((lab.orders || []) as LabOrder[]).filter((o) => o.status !== 'cancelled' && o.orderDate >= from && o.orderDate <= to).length)
    } catch {
      setFailed(true)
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
      clinicName: labDisplayName(clinic) || 'Yalla Clinic',
      logoUrl: normalizeLabSettings(clinic?.labSettings).logoUrl || clinic?.logoUrl || '',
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
        patientsCount: ordersInRange,
      },
      transactions: [
        { id: '1', date: to, patientName: 'تحصيل المعمل والأشعة', serviceName: 'إيرادات التحاليل والأشعة', price: labCollected, discount: 0, netPrice: labCollected, paidAmount: labCollected, dueAmount: 0, paymentMethod: 'كاش / تحويل', paymentStatus: 'paid' },
        { id: '2', date: to, patientName: 'تكلفة استهلاك الكواشف', serviceName: 'مستلزمات التشغيل', price: inventoryCost, discount: 0, netPrice: inventoryCost, paidAmount: inventoryCost, dueAmount: 0, paymentMethod: 'مخزون', paymentStatus: 'paid' },
        { id: '3', date: to, patientName: 'مشتريات المستلزمات المسددة', serviceName: 'مشتريات المعمل', price: paidPurchases, discount: 0, netPrice: paidPurchases, paidAmount: paidPurchases, dueAmount: 0, paymentMethod: 'صرف', paymentStatus: 'paid' },
        { id: '4', date: to, patientName: 'المصروفات التشغيلية', serviceName: 'مصروفات المعمل', price: manualExpenses, discount: 0, netPrice: manualExpenses, paidAmount: manualExpenses, dueAmount: 0, paymentMethod: 'صرف', paymentStatus: 'paid' },
      ],
    })
    printHtmlViaIframe(html, 'a4')
  }

  const outflow = [
    { label: L('المشتريات المدفوعة', 'Paid purchases'), value: paidPurchases, color: 'bg-primary' },
    { label: L('المصروفات', 'Expenses'), value: manualExpenses, color: 'bg-rose-500' },
    { label: L('مستلزمات اتستهلكت', 'Supplies used'), value: inventoryCost, color: 'bg-amber-500' },
  ]
  const rows = [{ label: L('تحصيل المعمل والأشعة', 'Lab and radiology income'), value: labCollected, color: 'bg-emerald-500' }, ...outflow]
  const maxBar = Math.max(1, ...rows.map((r) => r.value))

  return (
    <div className="space-y-5">
      <LabHeader icon={BarChart3} title={L('التقارير المالية', 'Financial reports')} hint={L('دخل المعمل واللي اتصرف عليه في الفترة اللي تختارها.', 'Lab income and spending for the dates you pick.')}>
        <button type="button" onClick={handlePrintFinance} disabled={!summary} className={labButton.outline}><Printer className="h-4 w-4" />{L('طباعة التقرير', 'Print report')}</button>
      </LabHeader>
      {failed && <LabError onRetry={() => void loadFinance()} />}

      <LabCard>
        <form onSubmit={(e) => { e.preventDefault(); void loadFinance() }} className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="lab-fin-from" className="text-xs font-bold">{L('من', 'From')}</Label>
            <Input id="lab-fin-from" type="date" max={to} value={from} onChange={(e) => setFrom(e.target.value)} className="h-10 text-xs" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lab-fin-to" className="text-xs font-bold">{L('إلى', 'To')}</Label>
            <Input id="lab-fin-to" type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} className="h-10 text-xs" />
          </div>
          <button type="submit" disabled={loading} className={labButton.primary}>{loading ? L('جاري التحميل...', 'Loading...') : L('عرض الفترة', 'Show period')}</button>
        </form>
      </LabCard>

      {loading && !summary ? <LabSkeleton rows={3} /> : (
        <>
          <LabStats items={[
            { label: L('تحصيل المعمل', 'Lab income'), value: labCollected, unit: egp, tone: 'emerald', sub: L(`${ordersInRange} طلب`, `${ordersInRange} orders`) },
            { label: L('المشتريات', 'Purchases'), value: paidPurchases, unit: egp, tone: 'primary' },
            { label: L('المصروفات', 'Expenses'), value: manualExpenses, unit: egp, tone: 'rose' },
            { label: L('مستلزمات اتستهلكت', 'Supplies used'), value: inventoryCost, unit: egp, tone: 'amber' },
            { label: L('الصافي', 'Net'), value: netLabFlow, unit: egp, tone: netLabFlow >= 0 ? 'emerald' : 'rose', sub: L('بعد المشتريات والمصروفات', 'After purchases and expenses') },
          ]} />
          <LabCard icon={BarChart3} title={L('الدخل مقابل المصروف', 'Income against spending')}>
            <div className="space-y-4">
              {rows.map((r) => (
                <div key={r.label}>
                  <div className="mb-1.5 flex justify-between text-xs font-bold"><span>{r.label}</span><span className="tabular-nums">{money(r.value)}</span></div>
                  <div className="h-3 overflow-hidden rounded-full bg-secondary"><div className={`h-full rounded-full transition-[width] duration-500 ${r.color}`} style={{ width: `${Math.round((r.value / maxBar) * 100)}%` }} /></div>
                </div>
              ))}
            </div>
          </LabCard>
        </>
      )}
    </div>
  )
}
