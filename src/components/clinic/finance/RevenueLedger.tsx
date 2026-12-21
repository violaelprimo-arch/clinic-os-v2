'use client'

import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { ChevronLeft, ChevronRight, Pencil, Receipt, Search, Trash2 } from 'lucide-react'
import {
  resolveAppointmentFinancials,
  type PaymentStatusKey,
  type UnifiedFinancialReport,
} from '@/lib/financial-reporting'
import { SectionCard, formatCount, formatMoney } from './FinanceUi'

const PAGE_SIZE = 25

const STATUS_META: Record<PaymentStatusKey, { ar: string; en: string; cls: string }> = {
  paid: { ar: 'مدفوع', en: 'Paid', cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20' },
  partial: { ar: 'مدفوع جزئياً', en: 'Partly paid', cls: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/20' },
  unpaid: { ar: 'لم يُحصّل', en: 'Not collected', cls: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20' },
  pending_verification: { ar: 'تحويل بانتظار التأكيد', en: 'Transfer to confirm', cls: 'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/20' },
  refunded: { ar: 'مسترد', en: 'Refunded', cls: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20' },
}

const METHOD_LABEL: Record<string, { ar: string; en: string }> = {
  cash: { ar: 'كاش', en: 'Cash' },
  instapay: { ar: 'إنستاباي', en: 'InstaPay' },
  wallet: { ar: 'محفظة', en: 'E-wallet' },
  card: { ar: 'بطاقة', en: 'Card' },
  other: { ar: 'أخرى', en: 'Other' },
}

export function RevenueLedger({
  rows,
  report,
  isRtl,
  tDynamic,
  canManage,
  busy,
  onEdit,
  onRemove,
}: {
  rows: any[]
  report: UnifiedFinancialReport | null
  isRtl: boolean
  tDynamic: (s: string) => string
  canManage: boolean
  busy: boolean
  onEdit: (row: any) => void
  onRemove: (rows: any[]) => void
}) {
  const ar = (a: string, e: string) => (isRtl ? a : e)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<'all' | PaymentStatusKey>('all')
  const [method, setMethod] = useState('all')
  const [service, setService] = useState('all')
  const [page, setPage] = useState(1)

  const enriched = useMemo(
    () => rows.map((r) => ({ row: r, fin: r.financials || resolveAppointmentFinancials(r) })),
    [rows],
  )
  const serviceNames = useMemo(
    () => Array.from(new Set(rows.map((r) => String(r.serviceName || '').trim()).filter(Boolean))).sort(),
    [rows],
  )

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return enriched.filter(({ row, fin }) => {
      if (status !== 'all' && fin.effectivePaymentStatus !== status) return false
      if (method !== 'all' && fin.paymentBucket !== method) return false
      if (service !== 'all' && String(row.serviceName || '').trim() !== service) return false
      if (!q) return true
      return [row.patientName, row.phone, row.patientCode, row.invoiceNumber, row.queue_number]
        .filter((v) => v !== undefined && v !== null)
        .some((v) => String(v).toLowerCase().includes(q))
    })
  }, [enriched, search, status, method, service])

  const filterKey = `${search}|${status}|${method}|${service}|${rows.length}`
  const [prevKey, setPrevKey] = useState(filterKey)
  if (prevKey !== filterKey) {
    setPrevKey(filterKey)
    setPage(1)
  }

  const totals = useMemo(
    () =>
      filtered.reduce(
        (acc, { fin }) => ({
          gross: acc.gross + fin.grossPrice,
          discount: acc.discount + fin.discount,
          net: acc.net + fin.netPrice,
          paid: acc.paid + (fin.isRefunded ? 0 : fin.paidAmt),
          due: acc.due + fin.dueAmt,
        }),
        { gross: 0, discount: 0, net: 0, paid: 0, due: 0 },
      ),
    [filtered],
  )

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pages)
  const visible = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
  const narrowed = Boolean(search || status !== 'all' || method !== 'all' || service !== 'all')

  const statusChips = (Object.keys(STATUS_META) as PaymentStatusKey[]).filter(
    (k) => (report?.paymentStatus?.[k]?.count || 0) > 0,
  )

  return (
    <SectionCard
      title={ar(`سجل الإيرادات (${rows.length} عملية)`, `Revenue ledger (${rows.length} entries)`)}
      subtitle={ar('كل كشف أو خدمة بسعرها وخصمها والمدفوع والمتبقي', 'Every visit or service with its price, discount, paid and outstanding amounts')}
      icon={<Receipt className="w-4 h-4" />}
      actions={canManage && filtered.length > 0 ? (
        <button
          type="button"
          onClick={() => onRemove(filtered.map((f) => f.row))}
          disabled={busy}
          className="px-3 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-600 hover:bg-rose-500/20 inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer disabled:opacity-50"
        >
          <Trash2 className="w-3.5 h-3.5" />
          {narrowed ? ar(`حذف المعروض (${filtered.length})`, `Delete shown (${filtered.length})`) : ar('حذف الكل', 'Delete all')}
        </button>
      ) : undefined}
    >
      <div className="space-y-4">
        {statusChips.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setStatus('all')}
              className={`px-3 py-1.5 rounded-xl border text-[0.6875rem] font-black cursor-pointer transition-colors ${status === 'all' ? 'bg-primary text-primary-foreground border-primary' : 'bg-card border-border hover:bg-secondary'}`}
            >
              {ar('الكل', 'All')} ({formatCount(rows.length, isRtl)})
            </button>
            {statusChips.map((k) => {
              const meta = STATUS_META[k]
              const data = report!.paymentStatus[k]
              const active = status === k
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setStatus(active ? 'all' : k)}
                  className={`px-3 py-1.5 rounded-xl border text-[0.6875rem] font-black cursor-pointer transition-colors ${active ? 'ring-2 ring-primary/40 ' : ''}${meta.cls}`}
                >
                  {isRtl ? meta.ar : meta.en} ({formatCount(data.count, isRtl)})
                  <span className="ms-1.5 font-bold opacity-80 tabular-nums">{formatMoney(data.amount, isRtl)}</span>
                </button>
              )
            })}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
          <div className="relative md:col-span-2">
            <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={ar('ابحث بالاسم أو الموبايل أو كود المريض أو رقم الفاتورة', 'Search by name, mobile, patient code or invoice number')}
              className="ps-9 h-10 text-xs rounded-xl"
            />
          </div>
          <select value={method} onChange={(e) => setMethod(e.target.value)} className="h-10 px-3 rounded-xl border border-border bg-background text-xs font-bold">
            <option value="all">{ar('كل طرق الدفع', 'All payment methods')}</option>
            {Object.entries(METHOD_LABEL).map(([id, l]) => (
              <option key={id} value={id}>{isRtl ? l.ar : l.en}</option>
            ))}
          </select>
          <select value={service} onChange={(e) => setService(e.target.value)} className="h-10 px-3 rounded-xl border border-border bg-background text-xs font-bold">
            <option value="all">{ar('كل الخدمات', 'All services')}</option>
            {serviceNames.map((n) => (
              <option key={n} value={n}>{tDynamic(n)}</option>
            ))}
          </select>
        </div>

        {filtered.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-8">
            {rows.length === 0 ? ar('مفيش إيرادات متسجلة في الفترة دي', 'No revenue recorded in this period') : ar('مفيش نتايج بالفلتر ده', 'Nothing matches these filters')}
          </p>
        ) : (
          <div className="overflow-x-auto -mx-4 sm:-mx-5">
            <table className="w-full text-xs text-start min-w-[880px]">
              <thead className="bg-secondary/60 text-muted-foreground">
                <tr>
                  <th className="p-2.5 ps-4 sm:ps-5 text-start">{ar('التاريخ', 'Date')}</th>
                  <th className="p-2.5 text-start">{ar('المريض', 'Patient')}</th>
                  <th className="p-2.5 text-start">{ar('الخدمة', 'Service')}</th>
                  <th className="p-2.5 text-start">{ar('السعر', 'Price')}</th>
                  <th className="p-2.5 text-start">{ar('الخصم', 'Discount')}</th>
                  <th className="p-2.5 text-start">{ar('الصافي', 'Net')}</th>
                  <th className="p-2.5 text-start">{ar('المدفوع', 'Paid')}</th>
                  <th className="p-2.5 text-start">{ar('المتبقي', 'Due')}</th>
                  <th className="p-2.5 text-start">{ar('الدفع', 'Payment')}</th>
                  {canManage && <th className="p-2.5 pe-4 sm:pe-5 text-center">{ar('تعديل / حذف', 'Edit / delete')}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {visible.map(({ row, fin }) => {
                  const meta = STATUS_META[fin.effectivePaymentStatus as PaymentStatusKey] || STATUS_META.unpaid
                  const m = METHOD_LABEL[fin.paymentBucket] || METHOD_LABEL.other
                  return (
                    <tr key={row.id} className="hover:bg-secondary/40 transition-colors">
                      <td className="p-2.5 ps-4 sm:ps-5 font-mono text-muted-foreground" dir="ltr">{row.date || '—'}</td>
                      <td className="p-2.5">
                        <span className="font-bold text-foreground">{row.patientName || ar('مريض', 'Patient')}</span>
                        {(row.patientCode || row.branchName) && (
                          <span className="block text-[0.625rem] text-muted-foreground">
                            {row.patientCode ? `#${row.patientCode}` : ''}{row.patientCode && row.branchName ? ' • ' : ''}{row.branchName ? tDynamic(row.branchName) : ''}
                          </span>
                        )}
                      </td>
                      <td className="p-2.5">{tDynamic(row.serviceName || '') || ar('كشف', 'Consultation')}</td>
                      <td className="p-2.5">{formatMoney(fin.grossPrice, isRtl)}</td>
                      <td className="p-2.5 text-rose-600">{fin.discount > 0 ? `−${formatMoney(fin.discount, isRtl)}` : '—'}</td>
                      <td className="p-2.5 font-black">{formatMoney(fin.netPrice, isRtl)}</td>
                      <td className="p-2.5 font-bold text-emerald-600">{formatMoney(fin.isRefunded ? 0 : fin.paidAmt, isRtl)}</td>
                      <td className="p-2.5 font-bold text-amber-600">{fin.dueAmt > 0 ? formatMoney(fin.dueAmt, isRtl) : '—'}</td>
                      <td className="p-2.5">
                        <Badge variant="outline" className={`text-[0.625rem] font-bold ${meta.cls}`}>{isRtl ? meta.ar : meta.en}</Badge>
                        <span className="block text-[0.625rem] text-muted-foreground mt-0.5">{isRtl ? m.ar : m.en}</span>
                      </td>
                      {canManage && (
                        <td className="p-2.5 pe-4 sm:pe-5">
                          <div className="flex items-center justify-center gap-1">
                            <button type="button" onClick={() => onEdit(row)} disabled={busy} title={ar('تعديل', 'Edit')} aria-label={ar('تعديل', 'Edit')} className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-primary hover:bg-primary/10 cursor-pointer disabled:opacity-50">
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button type="button" onClick={() => onRemove([row])} disabled={busy} title={ar('حذف', 'Delete')} aria-label={ar('حذف', 'Delete')} className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-500/10 cursor-pointer disabled:opacity-50">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
              <tfoot className="bg-secondary/40 font-black tabular-nums border-t-2 border-border">
                <tr>
                  <td className="p-2.5 ps-4 sm:ps-5" colSpan={3}>
                    {narrowed ? ar(`إجمالي المعروض (${filtered.length})`, `Shown total (${filtered.length})`) : ar('الإجمالي', 'Total')}
                  </td>
                  <td className="p-2.5">{formatMoney(totals.gross, isRtl)}</td>
                  <td className="p-2.5 text-rose-600">{formatMoney(totals.discount, isRtl)}</td>
                  <td className="p-2.5">{formatMoney(totals.net, isRtl)}</td>
                  <td className="p-2.5 text-emerald-600">{formatMoney(totals.paid, isRtl)}</td>
                  <td className="p-2.5 text-amber-600">{formatMoney(totals.due, isRtl)}</td>
                  <td className="p-2.5" colSpan={canManage ? 2 : 1} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {pages > 1 && (
          <div className="flex items-center justify-between gap-2 text-xs font-bold text-muted-foreground">
            <span>{ar(`صفحة ${safePage} من ${pages}`, `Page ${safePage} of ${pages}`)}</span>
            <div className="flex items-center gap-1.5">
              <button type="button" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)} className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-border hover:bg-secondary disabled:opacity-40 cursor-pointer" aria-label={ar('السابق', 'Previous')}>
                <ChevronRight className="w-4 h-4 ltr:rotate-180" />
              </button>
              <button type="button" disabled={safePage >= pages} onClick={() => setPage(safePage + 1)} className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-border hover:bg-secondary disabled:opacity-40 cursor-pointer" aria-label={ar('التالي', 'Next')}>
                <ChevronLeft className="w-4 h-4 ltr:rotate-180" />
              </button>
            </div>
          </div>
        )}
      </div>
    </SectionCard>
  )
}
