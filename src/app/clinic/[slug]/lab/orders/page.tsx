'use client'

import React, { use, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { ClipboardList, FileText, FlaskConical, Plus, Printer, ScanLine, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { LabWorkflowStepper } from '@/components/clinic/lab/YallaLabMotion'
import {
  LabCard, LabEmpty, LabError, LabHeader, LabPill, LabSearch, LabSkeleton, LabStats, LabStatus, LabTable,
  labButton, labSelect, labTestNames, openLabBooking, useLabChanged, useLabText, type LabStat,
} from '@/components/clinic/lab/LabKit'
import {
  getLabDisplayPatientName, isLabOrderAwaitingCheckIn, isLabOrderPerformed,
  LAB_STATUS_LABELS, LAB_STATUS_LABELS_EN, type LabOrder,
} from '@/lib/clinic-erp'
import { labDisplayName } from '@/lib/lab-settings'
import { loadClinicProfile } from '@/lib/clinic-profile-client'
import { printHtmlViaIframe } from '@/lib/printService'
import { fetchLabSnapshot, labMutation, useLabOfflineReload } from '@/lib/offline/lab-offline'
import { isQueuedResponse } from '@/lib/offline/offline-fetch'
import { useCanViewMoney } from '@/lib/use-can-view-money'

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export default function LabOrdersPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const { L, isRtl, dir, language, egp, money } = useLabText()
  const canViewMoney = useCanViewMoney(slug)
  const [orders, setOrders] = useState<LabOrder[]>([])
  const [summary, setSummary] = useState<any>({})
  const [clinic, setClinic] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [sourceFilter, setSourceFilter] = useState<'all' | 'rx' | 'direct'>('all')
  const [selectedId, setSelectedId] = useState('')

  const loadOrders = async () => {
    try {
      const [res, prof] = await Promise.all([
        fetchLabSnapshot(slug, `/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store' }),
        loadClinicProfile(slug).catch(() => null),
      ])
      if (prof) setClinic(prof)
      const data = await res.json().catch(() => ({}))
      setFailed(!res.ok)
      if (res.ok) {
        setOrders(data.orders || [])
        setSummary(data.summary || {})
      }
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }
  useLabOfflineReload(() => loadOrders())
  useLabChanged(loadOrders)
  useEffect(() => { void loadOrders() }, [slug])

  const nameOf = (o: LabOrder) => getLabDisplayPatientName(o, clinic?.labPermissions)
  const selected = orders.find((o) => o.id === selectedId) || null

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false
      if (sourceFilter === 'rx' && !o.prescriptionId) return false
      if (sourceFilter === 'direct' && o.prescriptionId) return false
      return !q || `${o.orderNumber || ''} ${o.patientName || ''} ${o.patientCode || ''} ${labTestNames(o, ' ')}`.toLowerCase().includes(q)
    })
  }, [orders, query, statusFilter, sourceFilter])

  const collect = async (o: LabOrder) => {
    try {
      const res = await labMutation(slug, { action: 'collect_payment', orderId: o.id, amount: o.dueAmount, paymentMethod: 'cash' })
      if (!isQueuedResponse(res)) {
        const data = await res.json().catch(() => ({}))
        if (!res.ok) return void toast.error(data.error || 'تعذر تحصيل المبلغ')
        toast.success('تم التحصيل بنجاح')
      }
      await loadOrders()
    } catch {
      toast.error('تعذر التحصيل')
    }
  }

  /** One-page request form for the order only, not the whole screen. */
  const printForm = (o: LabOrder) => {
    const row = (k: string, v: unknown) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`
    printHtmlViaIframe(`<!DOCTYPE html><html dir="${dir}" lang="${language}"><head><meta charset="utf-8"><title></title><style>
      @page{size:A5;margin:12mm} *{box-sizing:border-box} body{font-family:Cairo,Tahoma,Arial,sans-serif;color:#0B1E45;margin:0;font-size:11pt}
      h1{font-size:15pt;margin:0} header{display:flex;justify-content:space-between;align-items:baseline;border-bottom:2px solid #0B1E45;padding-bottom:3mm;margin-bottom:5mm}
      table{width:100%;border-collapse:collapse;margin-bottom:5mm} th{text-align:start;width:32%;color:#64748B;font-weight:600} th,td{padding:1.6mm 0;border-bottom:1px solid #E2E8F0}
      li{padding:1.4mm 0} </style></head><body>
      <header><h1>${esc(labDisplayName(clinic) || L('المعمل', 'Laboratory'))}</h1><b dir="ltr">${esc(o.orderNumber)}</b></header>
      <table>${row(L('المريض', 'Patient'), nameOf(o))}${o.patientCode ? row(L('الكود', 'Code'), `#${o.patientCode}`) : ''}${row(L('التاريخ', 'Date'), o.orderDate)}${o.labQueueNumber ? row(L('رقم الدور', 'Turn'), o.labQueueNumber) : ''}${canViewMoney ? row(L('الإجمالي', 'Total'), money(o.totalPrice)) + (o.dueAmount > 0 ? row(L('الباقي', 'Due'), money(o.dueAmount)) : '') : ''}</table>
      <b>${esc(L('المطلوب', 'Requested'))}</b><ol>${(o.tests || []).map((t) => `<li>${esc(t.testName)}</li>`).join('')}</ol></body></html>`, 'a5')
  }

  const fromRx = orders.filter((o) => o.prescriptionId).length
  const stats: LabStat[] = [
    { label: L('كل الطلبات', 'All orders'), value: orders.length, tone: 'primary' },
    { label: L('طلبات النهارده', "Today's orders"), value: summary.todayCount || 0, tone: 'emerald' },
    { label: L('من روشتات الدكتور', "From doctor's prescriptions"), value: fromRx, tone: 'ink' },
    ...(canViewMoney ? [{ label: L('مبالغ لسه متحصلتش', 'Still to collect'), value: summary.dueRevenue || 0, unit: egp, tone: 'rose' as const }] : []),
  ]
  const labels = isRtl ? LAB_STATUS_LABELS : LAB_STATUS_LABELS_EN
  const filtering = Boolean(query || statusFilter !== 'all' || sourceFilter !== 'all')

  return (
    <div className="space-y-5">
      <LabHeader icon={ClipboardList} title={L('طلبات التحاليل والأشعة', 'Lab and radiology orders')} hint={L('كل طلب جه من روشتة الدكتور أو اتحجز من المعمل.', 'Every order from a prescription or booked at the lab.')}>
        <button type="button" onClick={() => openLabBooking()} className={labButton.primary}><Plus className="h-4 w-4" />{L('طلب جديد', 'New order')}</button>
      </LabHeader>
      {failed && <LabError blocking={!orders.length} onRetry={() => void loadOrders()} />}
      <LabStats items={stats} />

      <LabCard bodyClass="">
        <div className="flex flex-wrap items-center gap-2 border-b border-border/70 p-4">
          <LabSearch value={query} onChange={setQuery} placeholder={L('ابحث برقم الطلب أو الاسم أو الكود أو التحليل', 'Search order, name, code or test')} className="sm:w-96" />
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label={L('الحالة', 'Status')} className={labSelect}>
            <option value="all">{L('كل الحالات', 'All statuses')}</option>
            {Object.entries(labels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value as typeof sourceFilter)} aria-label={L('المصدر', 'Source')} className={labSelect}>
            <option value="all">{L('كل المصادر', 'All sources')}</option>
            <option value="rx">{L('من الروشتة', 'From prescription')}</option>
            <option value="direct">{L('حجز مباشر', 'Direct booking')}</option>
          </select>
          <span className="ms-auto text-xs font-bold text-muted-foreground">{L(`${filtered.length} طلب`, `${filtered.length} orders`)}</span>
        </div>

        {loading ? <LabSkeleton /> : filtered.length === 0 ? (
          <LabEmpty icon={ClipboardList} title={filtering ? L('مفيش طلب بالمواصفات دي', 'No order matches') : L('لسه مفيش طلبات', 'No orders yet')} hint={filtering ? L('غيّر البحث أو الفلتر.', 'Change the search or filter.') : undefined} />
        ) : (
          <LabTable minWidth="48rem" head={[
            { label: L('رقم الطلب', 'Order') }, { label: L('المريض', 'Patient') }, { label: L('الفحوصات', 'Tests') },
            { label: L('المصدر', 'Source') }, { label: L('الحالة', 'Status') }, { label: L('الدفع', 'Payment'), align: 'end' },
          ]}>
            {filtered.map((o) => (
              <tr key={o.id} onClick={() => setSelectedId(o.id)} className="cursor-pointer transition-colors hover:bg-secondary/40">
                <td className="py-3 pe-3 ps-5">
                  <button type="button" className="cursor-pointer font-mono font-black text-primary" dir="ltr">{o.orderNumber}</button>
                  <span className="block text-[0.6875rem] tabular-nums text-muted-foreground">{o.orderDate}</span>
                </td>
                <td className="px-3 py-3"><span className="text-sm font-black">{nameOf(o)}</span>{o.patientCode && <span className="block text-[0.6875rem] text-muted-foreground">#{o.patientCode}</span>}</td>
                <td className="max-w-64 px-3 py-3"><span className="block truncate text-muted-foreground">{labTestNames(o)}</span></td>
                <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">{o.prescriptionId ? L('روشتة', 'Prescription') : L('مباشر', 'Direct')}</td>
                <td className="px-3 py-3"><LabStatus order={o} /></td>
                <td className="whitespace-nowrap py-3 pe-5 ps-3 text-end">
                  {canViewMoney && <span className="block font-black tabular-nums">{money(o.totalPrice)}</span>}
                  <span className={`text-[0.6875rem] font-bold ${o.dueAmount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>{o.dueAmount > 0 ? canViewMoney ? L(`باقي ${o.dueAmount}`, `${o.dueAmount} due`) : L('مستحق', 'Due') : L('مدفوع', 'Paid')}</span>
                </td>
              </tr>
            ))}
          </LabTable>
        )}
      </LabCard>

      <Modal open={Boolean(selected)} onClose={() => setSelectedId('')} presentation="drawer" size="md" dir={dir}>
        {selected && (
          <>
            <ModalHeader icon={<ClipboardList />} title={nameOf(selected)} description={`${selected.orderNumber}${selected.patientCode ? ` • #${selected.patientCode}` : ''}`} />
            <ModalBody className="space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <LabStatus order={selected} />
                <LabPill className="bg-secondary text-muted-foreground">{selected.branchName || L('الفرع الرئيسي', 'Main branch')}</LabPill>
                <LabPill className="bg-secondary text-muted-foreground">{selected.orderDate}</LabPill>
              </div>
              {!isLabOrderAwaitingCheckIn(selected) && <LabWorkflowStepper status={selected.status} history={selected.transitionHistory} />}
              <div>
                <h3 className="mb-2 text-xs font-black text-muted-foreground">{L(`المطلوب (${(selected.tests || []).length})`, `Requested (${(selected.tests || []).length})`)}</h3>
                <ul className="divide-y divide-border/60 rounded-2xl border border-border/70">
                  {(selected.tests || []).map((t, i) => (
                    <li key={i} className="flex items-center gap-2.5 px-3 py-3 text-sm font-bold">
                      {selected.orderType === 'radiology' ? <ScanLine className="h-4 w-4 shrink-0 text-primary" /> : <FlaskConical className="h-4 w-4 shrink-0 text-primary" />}
                      <span className="flex-1">{t.testName}</span>
                      {canViewMoney && <span className="text-xs tabular-nums text-muted-foreground">{money(t.price)}</span>}
                    </li>
                  ))}
                </ul>
              </div>
              {canViewMoney && (
                <div className="flex items-center justify-between rounded-2xl bg-[#0B1E45] px-4 py-3 text-white">
                  <span className="text-xs font-bold text-white/75">{selected.dueAmount > 0 ? L(`الإجمالي، باقي ${money(selected.dueAmount)}`, `Total, ${money(selected.dueAmount)} due`) : L('الإجمالي، مدفوع بالكامل', 'Total, fully paid')}</span>
                  <span className="text-lg font-black tabular-nums">{money(selected.totalPrice)}</span>
                </div>
              )}
              {!isLabOrderPerformed(selected) && !isLabOrderAwaitingCheckIn(selected) && (
                <p className="rounded-2xl bg-secondary/60 px-4 py-3 text-xs font-bold leading-relaxed text-muted-foreground">{L('النتيجة هتفتح بعد ما يتسجل إن المريض عمل التحليل أو الأشعة.', 'The result opens once the lab records that the patient did the test.')}</p>
              )}
            </ModalBody>
            <ModalFooter>
              <button type="button" onClick={() => printForm(selected)} className={`${labButton.outline} h-11`}><Printer className="h-4 w-4" />{L('طباعة الطلب', 'Print order')}</button>
              {selected.dueAmount > 0 && <button type="button" onClick={() => void collect(selected)} className={`${labButton.outline} h-11 !text-emerald-700 dark:!text-emerald-300`}><Wallet className="h-4 w-4" />{L('تحصيل', 'Collect')}</button>}
              {isLabOrderAwaitingCheckIn(selected) ? (
                <button type="button" onClick={() => { setSelectedId(''); openLabBooking(selected) }} className={`${labButton.primary} h-11`}>{L('احجزه دلوقتي', 'Book it now')}</button>
              ) : isLabOrderPerformed(selected) && (
                <Link href={`/clinic/${slug}/lab/${selected.orderType === 'radiology' ? 'radiology' : 'tests'}?orderId=${selected.id}`} className={`${labButton.primary} h-11`}><FileText className="h-4 w-4" />{selected.orderType === 'radiology' ? L('افتح التقرير', 'Open report') : L('افتح النتيجة', 'Open result')}</Link>
              )}
            </ModalFooter>
          </>
        )}
      </Modal>
    </div>
  )
}
