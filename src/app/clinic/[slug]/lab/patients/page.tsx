'use client'

import React, { use, useEffect, useMemo, useState } from 'react'
import {
  Users,
  Search,
  Barcode,
  FlaskConical,
  ScanLine,
  Printer,
  Phone,
  X,
  FileText,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { BarcodeSvg } from '@/components/clinic/lab/BarcodeSvg'
import type { LabOrder, LabResultRecord } from '@/lib/clinic-erp'
import { toast } from 'sonner'

export default function LabPatientsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const [query, setQuery] = useState('')
  const [patients, setPatients] = useState<any[]>([])
  const [orders, setOrders] = useState<LabOrder[]>([])
  const [results, setResults] = useState<LabResultRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedPatient, setSelectedPatient] = useState<any | null>(null)
  const [historyTab, setHistoryTab] = useState<'lab' | 'radiology'>('lab')

  const loadAll = async (q = '') => {
    setLoading(true)
    try {
      const [pRes, lRes] = await Promise.all([
        fetch(`/api/clinic/${encodeURIComponent(slug)}/patients/search?q=${encodeURIComponent(q)}`, { cache: 'no-store' }),
        fetch(`/api/clinic/${encodeURIComponent(slug)}/lab?historyOnly=1`, { cache: 'no-store' }),
      ])
      if (pRes.ok) {
        const pData = await pRes.json()
        setPatients(pData.patients || [])
      }
      if (lRes.ok) {
        const lData = await lRes.json()
        setOrders(lData.orders || [])
        setResults(lData.results || [])
      }
    } catch {
      toast.error('تعذر تحميل سجل المرضى')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadAll('')
  }, [slug])

  const filteredPatients = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return patients
    return patients.filter((p) => {
      const hay = `${p.name || ''} ${p.phone || ''} ${p.patientCode || ''} ${p.id || ''}`.toLowerCase()
      return hay.includes(q)
    })
  }, [patients, query])

  const patientOrders = useMemo(() => {
    if (!selectedPatient) return []
    return orders.filter(
      (o) =>
        (selectedPatient.id && o.patientId === selectedPatient.id) ||
        (selectedPatient.patientCode && o.patientCode === selectedPatient.patientCode) ||
        (selectedPatient.phone && o.patientPhone === selectedPatient.phone),
    )
  }, [orders, selectedPatient])

  const patientResults = useMemo(() => {
    if (!selectedPatient) return []
    const orderIds = new Set(patientOrders.map((o) => o.id))
    return results.filter(
      (r) =>
        orderIds.has(r.orderId) ||
        (selectedPatient.id && r.patientId === selectedPatient.id) ||
        (selectedPatient.patientCode && r.patientCode === selectedPatient.patientCode),
    )
  }, [results, patientOrders, selectedPatient])

  const labHistory = useMemo(
    () =>
      patientOrders.filter((o) => o.orderType !== 'radiology').map((o) => ({
        order: o,
        result: patientResults.find((r) => r.orderId === o.id),
      })),
    [patientOrders, patientResults],
  )

  const radiologyHistory = useMemo(
    () =>
      patientOrders.filter((o) => o.orderType === 'radiology').map((o) => ({
        order: o,
        result: patientResults.find((r) => r.orderId === o.id),
      })),
    [patientOrders, patientResults],
  )

  const getBarcodeValue = (p: any) =>
    String(p?.patientCode || p?.id || p?.phone || '0000').replace(/[^0-9A-Za-z-]/g, '').slice(0, 18) || '0000'

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <Users className="w-5 h-5 text-teal-600" />
            <span>سجل مرضى المعمل والأشعة</span>
          </h1>
          <p className="text-xs text-muted-foreground">
            ملف متكامل لكل مريض مع كود المريض وباركود قابل للطباعة والمسح وسجل كامل للتحاليل والأشعة السابقة.
          </p>
        </div>
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-muted-foreground absolute right-3 top-3" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="بحث بالاسم، الهاتف، كود المريض، أو الباركود..."
            className="pr-9 h-10 text-xs"
          />
        </div>
      </div>

      {loading ? (
        <div className="yalla-card p-10 text-center text-xs text-muted-foreground">جاري تحميل سجل المرضى...</div>
      ) : filteredPatients.length === 0 ? (
        <div className="yalla-card p-10 text-center text-xs text-muted-foreground">لا توجد سجلات مرضى مطابقة للبحث.</div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 print:hidden">
          {filteredPatients.map((p, idx) => {
            const barcodeVal = getBarcodeValue(p)
            const countOrders = orders.filter(
              (o) =>
                (p.id && o.patientId === p.id) ||
                (p.patientCode && o.patientCode === p.patientCode) ||
                (p.phone && o.patientPhone === p.phone),
            ).length
            return (
              <div
                key={p.id || idx}
                className="yalla-card p-4 flex flex-col justify-between gap-3 hover:border-teal-500/40 transition"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-black text-sm text-foreground truncate">{p.name}</h3>
                    <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5 font-mono" dir="ltr">
                      <Phone className="w-3 h-3" />
                      <span>{p.phone || '—'}</span>
                    </p>
                  </div>
                  <Badge className="bg-teal-500/15 text-teal-700 dark:text-teal-300 border-0 font-mono text-[11px]">
                    {p.patientCode || `#${idx + 1}`}
                  </Badge>
                </div>

                <div className="flex justify-center py-1">
                  <BarcodeSvg value={barcodeVal} height={34} />
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-border text-xs">
                  <span className="text-[11px] text-muted-foreground font-bold">
                    {countOrders} فحوصات مسجلة
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setSelectedPatient(p)}
                    className="h-8 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold gap-1 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>فتح الملف</span>
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Patient Detail & Barcode Modal */}
      {selectedPatient && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
          <div className="bg-card border border-border rounded-3xl w-full max-w-4xl max-h-[90vh] overflow-y-auto p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg font-black">{selectedPatient.name}</h2>
                  {selectedPatient.patientCode && (
                    <Badge className="bg-teal-600 text-white font-mono">كود: {selectedPatient.patientCode}</Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  الهاتف: {selectedPatient.phone || '—'} • العمر: {selectedPatient.age || '—'} • النوع: {selectedPatient.gender || '—'}
                </p>
              </div>
              <div className="flex items-center gap-2 print:hidden">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => window.print()}
                  className="rounded-xl text-xs font-bold gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>طباعة الباركود والملف</span>
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  onClick={() => setSelectedPatient(null)}
                  className="rounded-xl cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
            </div>

            {/* Scannable Barcode Card */}
            <div className="rounded-2xl border border-teal-500/25 bg-teal-500/5 p-4 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="space-y-1 text-center sm:text-right">
                <span className="text-xs font-black text-teal-700 dark:text-teal-300 flex items-center justify-center sm:justify-start gap-1.5">
                  <Barcode className="w-4 h-4" />
                  <span>باركود المريض وملصقات العينات</span>
                </span>
                <p className="text-[11px] text-muted-foreground">
                  يُستخدم لربط أنابيب العينات وتقارير الأشعة والبحث السريع بالماسح الضوئي.
                </p>
              </div>
              <BarcodeSvg value={getBarcodeValue(selectedPatient)} height={48} />
            </div>

            {/* Tabs: Lab vs Radiology History */}
            <div className="flex items-center gap-2 border-b border-border pb-2 print:hidden">
              <button
                type="button"
                onClick={() => setHistoryTab('lab')}
                className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                  historyTab === 'lab' ? 'bg-teal-600 text-white' : 'bg-muted text-muted-foreground'
                }`}
              >
                <FlaskConical className="w-3.5 h-3.5" />
                <span>التحاليل السابقة ({labHistory.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setHistoryTab('radiology')}
                className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                  historyTab === 'radiology' ? 'bg-cyan-600 text-white' : 'bg-muted text-muted-foreground'
                }`}
              >
                <ScanLine className="w-3.5 h-3.5" />
                <span>الأشعة السابقة ({radiologyHistory.length})</span>
              </button>
            </div>

            {historyTab === 'lab' ? (
              labHistory.length === 0 ? (
                <p className="text-xs text-muted-foreground py-6 text-center">لا توجد تحاليل سابقة لهذا المريض.</p>
              ) : (
                <div className="space-y-3">
                  {labHistory.map(({ order, result }) => (
                    <div key={order.id} className="rounded-2xl border border-border p-4 space-y-2">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <span className="font-bold text-xs">
                          {(order.tests || []).map((t) => t.testName).join('، ')}
                        </span>
                        <span className="text-[11px] font-mono text-muted-foreground">
                          {order.orderDate} • {order.orderNumber}
                        </span>
                      </div>
                      {result && Array.isArray(result.rows) && result.rows.length > 0 ? (
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs border-t border-border mt-2">
                            <thead>
                              <tr className="text-muted-foreground text-[11px]">
                                <th className="py-1.5 text-right">المؤشر</th>
                                <th className="py-1.5 text-right">النتيجة</th>
                                <th className="py-1.5 text-right">الوحدة</th>
                                <th className="py-1.5 text-right">المعدل الطبيعي</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border/50">
                              {result.rows.map((r, i) => (
                                <tr key={i}>
                                  <td className="py-1.5 font-bold">{r.parameter}</td>
                                  <td className={`py-1.5 font-mono font-bold ${r.flag === 'high' || r.flag === 'critical' ? 'text-rose-600' : r.flag === 'low' ? 'text-amber-600' : ''}`}>
                                    {r.value}
                                  </td>
                                  <td className="py-1.5 text-muted-foreground">{r.unit}</td>
                                  <td className="py-1.5 font-mono text-muted-foreground">{r.referenceRange}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">لم يتم إدخال نتيجة لهذا الطلب بعد.</p>
                      )}
                    </div>
                  ))}
                </div>
              )
            ) : radiologyHistory.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">لا توجد تقارير أشعة سابقة لهذا المريض.</p>
            ) : (
              <div className="space-y-3">
                {radiologyHistory.map(({ order, result }) => (
                  <div key={order.id} className="rounded-2xl border border-border p-4 space-y-2">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <span className="font-bold text-xs">
                        {(order.tests || []).map((t) => t.testName).join('، ')} ({order.radiologyModality || 'أشعة'})
                      </span>
                      <span className="text-[11px] font-mono text-muted-foreground">
                        {order.orderDate} • {order.orderNumber}
                      </span>
                    </div>
                    {result ? (
                      <div className="space-y-2 text-xs">
                        {result.radiologyFindings && (
                          <div className="bg-muted/40 rounded-xl p-3 whitespace-pre-line">{result.radiologyFindings}</div>
                        )}
                        {result.radiologyImpression && (
                          <div className="font-bold text-cyan-700 dark:text-cyan-300">الخلاصة: {result.radiologyImpression}</div>
                        )}
                        {Array.isArray(result.radiologyAttachments) && result.radiologyAttachments.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {result.radiologyAttachments.map((att, idx) => (
                              <a key={idx} href={att.url} target="_blank" rel="noopener noreferrer" className="block w-24 h-24 rounded-xl overflow-hidden border border-border">
                                <img src={att.url} alt={att.name} className="w-full h-full object-cover" />
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-[11px] text-muted-foreground">لم يتم إصدار تقرير الأشعة بعد.</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
