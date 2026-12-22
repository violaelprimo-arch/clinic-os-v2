'use client'

import React, { use, useEffect, useMemo, useState } from 'react'
import { Printer, Receipt } from 'lucide-react'
import { toast } from 'sonner'
import { loadClinicProfile } from '@/lib/clinic-profile-client'
import {
  LabCard, LabEmpty, LabError, LabHeader, LabPill, LabSearch, LabSkeleton, LabStats, LabTable, LabTabs,
  labButton, labTestNames, useLabChanged, useLabText,
} from '@/components/clinic/lab/LabKit'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { LabPartnersPanel } from '@/components/clinic/lab/LabPartners'
import type { LabPartner } from '@/lib/lab-insights'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'
import { labDisplayName, normalizeLabSettings } from '@/lib/lab-settings'
import {
  generateThermalReceiptHtml,
  generateFinancialReportHtml,
  printHtmlViaIframe,
} from '@/lib/printService'
import { getLabDisplayPatientName, type LabOrder } from '@/lib/clinic-erp'

export default function LabAccountsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const { L, dir, egp, money } = useLabText()
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [orders, setOrders] = useState<LabOrder[]>([])
  const [clinic, setClinic] = useState<any>(null)
  const [selectedOrder, setSelectedOrder] = useState<LabOrder | null>(null)
  const [filter, setFilter] = useState<'all' | 'due' | 'paid'>('all')
  const [loading, setLoading] = useState(true)
  const [partners, setPartners] = useState<LabPartner[]>([])
  const [view, setView] = useState<'invoices' | 'partners'>('invoices')

  const loadOrders = async () => {
    try {
      const [res, prof] = await Promise.all([
        fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store' }),
        loadClinicProfile(slug).catch(() => null),
      ])
      if (prof) setClinic(prof)
      setFailed(!res.ok)
      if (res.ok) {
        const data = await res.json()
        const list = ((data.orders || []) as LabOrder[]).filter((o) => o.status !== 'cancelled')
        setOrders(list)
        setPartners(data.partners || [])
        setSelectedOrder((cur) => (cur ? list.find((o) => o.id === cur.id) || null : null))
      }
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadOrders()
  }, [slug])

  useLabChanged(loadOrders)

  const sumUp = (list: LabOrder[]) => list.reduce(
    (acc, o) => ({
      total: acc.total + Number(o.totalPrice || 0),
      collected: acc.collected + Number(o.paidAmount || 0),
      due: acc.due + Number(o.dueAmount || 0),
    }),
    { total: 0, collected: 0, due: 0 },
  )
  const metrics = useMemo(() => sumUp(orders), [orders])

  const visibleOrders = useMemo(() => {
    const q = query.trim().toLowerCase()
    return orders.filter((o) => {
      if (filter === 'due' && Number(o.dueAmount || 0) <= 0) return false
      if (filter === 'paid' && !(Number(o.dueAmount || 0) <= 0 && o.paymentStatus === 'paid')) return false
      return !q || `${o.orderNumber || ''} ${o.patientName || ''} ${o.patientCode || ''}`.toLowerCase().includes(q)
    })
  }, [orders, filter, query])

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

  const lab = normalizeLabSettings(clinic?.labSettings)
  const handlePrintClinicInvoice = (ord: LabOrder) => {
    const html = generateThermalReceiptHtml({
      clinicName: labDisplayName(clinic) || 'Yalla Clinic',
      branchName: ord.branchName || 'الفرع الرئيسي',
      clinicAddress: lab.address || clinic?.clinicAddress || '',
      clinicPhone: lab.phone || clinic?.clinicPhone || clinic?.doctorPhone || '',
      logoUrl: lab.logoUrl || clinic?.thermalMonoLogoUrl || clinic?.logoUrl || '',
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
    // The statement covers exactly the invoices on screen.
    const shown = sumUp(visibleOrders)
    const today = new Date().toISOString().slice(0, 10)
    const cashSum = visibleOrders.filter((o) => o.paymentMethod === 'cash' || !o.paymentMethod).reduce((s, o) => s + Number(o.paidAmount || 0), 0)
    const instapaySum = visibleOrders.filter((o) => o.paymentMethod === 'instapay').reduce((s, o) => s + Number(o.paidAmount || 0), 0)
    const walletSum = visibleOrders.filter((o) => o.paymentMethod === 'wallet').reduce((s, o) => s + Number(o.paidAmount || 0), 0)
    const html = generateFinancialReportHtml({
      clinicName: labDisplayName(clinic) || 'Yalla Clinic',
      logoUrl: lab.logoUrl || clinic?.logoUrl || '',
      fromDate: visibleOrders[visibleOrders.length - 1]?.orderDate || today,
      toDate: visibleOrders[0]?.orderDate || today,
      generatedAtCairo: new Date().toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' }),
      totals: {
        revenue: shown.total,
        collected: shown.collected,
        due: shown.due,
        discounts: 0,
        cash: cashSum,
        instapay: instapaySum,
        wallet: walletSum,
        labCollected: shown.collected,
        patientsCount: visibleOrders.length,
      },
      transactions: visibleOrders.map((ord) => ({
        id: ord.orderNumber || ord.id,
        date: ord.orderDate,
        patientName: getLabDisplayPatientName(ord, clinic?.labPermissions),
        phone: ord.patientPhone || '',
        branchName: ord.branchName || '',
        serviceName: labTestNames(ord),
        price: Number(ord.totalPrice || 0),
        discount: Number((ord as any).discount || 0),
        netPrice: Number(ord.totalPrice || 0),
        paidAmount: Number(ord.paidAmount || 0),
        dueAmount: Number(ord.dueAmount || 0),
        paymentMethod: ord.paymentMethod === 'instapay' ? 'إنستاباي' : ord.paymentMethod === 'wallet' ? 'محفظة' : 'كاش',
        paymentStatus: ord.dueAmount > 0 ? 'unpaid' : 'paid',
      })),
    })
    printHtmlViaIframe(html, 'a4')
  }

  const nameOf = (o: LabOrder) => getLabDisplayPatientName(o, clinic?.labPermissions)

  return (
    <div className="space-y-5">
      <LabHeader icon={Receipt} title={L('الحسابات والفواتير', 'Accounts and invoices')} hint={L('كل فاتورة، اتحصل منها كام والباقي كام.', 'Every invoice, what was collected and what is due.')}>
        <button type="button" onClick={handlePrintAccountsReport} disabled={!visibleOrders.length} className={labButton.outline}><Printer className="h-4 w-4" />{L('طباعة كشف الحساب', 'Print statement')}</button>
      </LabHeader>
      {failed && <LabError blocking={!orders.length} onRetry={() => void loadOrders()} />}
      {isClinicFeatureEnabled(clinic, 'labExternal') && (
        <LabTabs label={L('أقسام الحسابات', 'Accounts sections')} value={view} onChange={setView} options={[{ id: 'invoices', label: L('فواتير المرضى', 'Patient invoices') }, { id: 'partners', label: L('المعامل الخارجية', 'Outside labs') }]} />
      )}
      {view === 'partners' ? <LabPartnersPanel slug={slug} orders={orders} partners={partners} onDone={loadOrders} /> : <>
      <LabStats items={[
        { label: L('إجمالي الفواتير', 'Total invoiced'), value: metrics.total, unit: egp, tone: 'primary', sub: L(`${orders.length} فاتورة`, `${orders.length} invoices`) },
        { label: L('اتحصل', 'Collected'), value: metrics.collected, unit: egp, tone: 'emerald', progress: metrics.total ? metrics.collected / metrics.total : 0 },
        { label: L('لسه متحصلش', 'Still due'), value: metrics.due, unit: egp, tone: 'rose', sub: L(`${orders.filter((o) => o.dueAmount > 0).length} فاتورة`, `${orders.filter((o) => o.dueAmount > 0).length} invoices`) },
      ]} />

      <LabCard bodyClass="">
        <div className="flex flex-wrap items-center gap-3 border-b border-border/70 p-4">
          <LabTabs label={L('حالة الفاتورة', 'Invoice state')} value={filter} onChange={setFilter} options={[
            { id: 'all', label: L('كل الفواتير', 'All') },
            { id: 'due', label: L('عليها باقي', 'Due'), count: orders.filter((o) => o.dueAmount > 0).length },
            { id: 'paid', label: L('مدفوعة', 'Paid') },
          ]} />
          <LabSearch value={query} onChange={setQuery} placeholder={L('ابحث برقم الفاتورة أو المريض', 'Search invoice or patient')} className="sm:ms-auto" />
        </div>
        {loading ? <LabSkeleton /> : visibleOrders.length === 0 ? (
          <LabEmpty icon={Receipt} title={L('مفيش فواتير هنا', 'No invoices here')} />
        ) : (
          <LabTable minWidth="44rem" head={[{ label: L('الفاتورة', 'Invoice') }, { label: L('المريض', 'Patient') }, { label: L('القيمة', 'Amount') }, { label: L('الحالة', 'State') }, { label: '', align: 'end' }]}>
            {visibleOrders.map((o) => (
              <tr key={o.id} onClick={() => setSelectedOrder(o)} className="cursor-pointer transition-colors hover:bg-secondary/40">
                <td className="py-3 pe-3 ps-5"><button type="button" className="cursor-pointer font-mono font-black text-primary" dir="ltr">{o.orderNumber}</button><span className="block text-[0.6875rem] tabular-nums text-muted-foreground">{o.orderDate}</span></td>
                <td className="px-3 py-3 text-sm font-black">{nameOf(o)}</td>
                <td className="whitespace-nowrap px-3 py-3 text-sm font-black tabular-nums">{money(o.totalPrice)}</td>
                <td className="px-3 py-3">{o.dueAmount > 0
                  ? <LabPill className="bg-rose-500/12 text-rose-700 dark:text-rose-300">{L(`باقي ${money(o.dueAmount)}`, `${money(o.dueAmount)} due`)}</LabPill>
                  : <LabPill className="bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">{L('مدفوعة', 'Paid')}</LabPill>}</td>
                <td className="py-3 pe-5 ps-3 text-end" onClick={(e) => e.stopPropagation()}>
                  {o.dueAmount > 0
                    ? <button type="button" onClick={() => void collectPayment(o, 'cash')} className={labButton.soft}>{L('تحصيل كاش', 'Collect cash')}</button>
                    : <button type="button" aria-label={L('طباعة الفاتورة', 'Print invoice')} onClick={() => handlePrintClinicInvoice(o)} className="inline-grid h-9 w-9 cursor-pointer place-items-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-primary"><Printer className="h-4 w-4" /></button>}
                </td>
              </tr>
            ))}
          </LabTable>
        )}
      </LabCard>
      </>}

      <Modal open={Boolean(selectedOrder)} onClose={() => setSelectedOrder(null)} presentation="drawer" size="sm" dir={dir}>
        {selectedOrder && (
          <>
            <ModalHeader icon={<Receipt />} title={L('فاتورة المعمل', 'Lab invoice')} description={selectedOrder.orderNumber} />
            <ModalBody>
              <div className="rounded-2xl border border-border/70 p-5">
                <p className="text-center text-base font-black">{labDisplayName(clinic)}</p>
                <dl className="mt-4 space-y-2 border-y border-dashed border-border py-4 text-xs">
                  {[[L('المريض', 'Patient'), nameOf(selectedOrder)], [L('الكود', 'Code'), selectedOrder.patientCode && `#${selectedOrder.patientCode}`], [L('التاريخ', 'Date'), selectedOrder.orderDate]].filter(([, v]) => v).map(([k, v]) => (
                    <div key={k as string} className="flex justify-between gap-3"><dt className="text-muted-foreground">{k}</dt><dd className="font-bold">{v}</dd></div>
                  ))}
                </dl>
                <ul className="space-y-2 py-4 text-sm">
                  {(selectedOrder.tests || []).map((t, i) => <li key={i} className="flex justify-between gap-3"><span className="font-bold">{t.testName}</span><span className="shrink-0 tabular-nums">{money(t.price)}</span></li>)}
                </ul>
                <div className="flex items-center justify-between rounded-2xl bg-[#0B1E45] px-4 py-3 text-white"><span className="text-xs font-bold text-white/75">{L('الإجمالي', 'Total')}</span><span className="text-lg font-black tabular-nums">{money(selectedOrder.totalPrice)}</span></div>
                <p className={`mt-3 text-center text-xs font-black ${selectedOrder.dueAmount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>{selectedOrder.dueAmount > 0 ? L(`الباقي ${money(selectedOrder.dueAmount)}`, `${money(selectedOrder.dueAmount)} due`) : L('مدفوعة بالكامل', 'Fully paid')}</p>
              </div>
            </ModalBody>
            <ModalFooter>
              <button type="button" onClick={() => handlePrintClinicInvoice(selectedOrder)} className={`${labButton.outline} h-11`}><Printer className="h-4 w-4" />{L('طباعة', 'Print')}</button>
              {selectedOrder.dueAmount > 0 && (
                <>
                  <button type="button" onClick={() => void collectPayment(selectedOrder, 'instapay')} className={`${labButton.outline} h-11`}>{L('إنستاباي', 'InstaPay')}</button>
                  <button type="button" onClick={() => void collectPayment(selectedOrder, 'cash')} className={`${labButton.primary} h-11`}>{L('تحصيل كاش', 'Collect cash')}</button>
                </>
              )}
            </ModalFooter>
          </>
        )}
      </Modal>
    </div>
  )
}
