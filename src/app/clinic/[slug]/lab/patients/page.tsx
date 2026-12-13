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
import { AnimatedNumber } from '@/components/common/AnimatedNumber'
import { MotionStagger, MotionStaggerItem } from '@/components/common/MotionShell'
import { getLabDisplayPatientName, type LabOrder, type LabResultRecord } from '@/lib/clinic-erp'
import { toast } from 'sonner'
import { loadClinicProfile } from '@/lib/clinic-profile-client'

export default function LabPatientsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const [query, setQuery] = useState('')
  const [patients, setPatients] = useState<any[]>([])
  const [clinic, setClinic] = useState<any>(null)
  const [orders, setOrders] = useState<LabOrder[]>([])
  const [results, setResults] = useState<LabResultRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedPatient, setSelectedPatient] = useState<any | null>(null)
  const [historyTab, setHistoryTab] = useState<'lab' | 'radiology'>('lab')
  const [typeFilter, setTypeFilter] = useState<'all' | 'lab' | 'radiology'>('all')
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table')

  const loadAll = async (q = '') => {
    setLoading(true)
    try {
      const [pRes, lRes, prof] = await Promise.all([
        fetch(`/api/clinic/${encodeURIComponent(slug)}/patients/search?q=${encodeURIComponent(q)}`, { cache: 'no-store' }),
        fetch(`/api/clinic/${encodeURIComponent(slug)}/lab?historyOnly=1`, { cache: 'no-store' }),
        loadClinicProfile(slug).catch(() => null),
      ])
      if (prof) setClinic(prof)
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

  const labOnlyPatients = useMemo(() => {
    const orderIds = new Set<string>()
    const orderCodes = new Set<string>()
    const orderPhones = new Set<string>()
    for (const o of orders) {
      if (o.patientId) orderIds.add(String(o.patientId))
      if (o.patientCode) orderCodes.add(String(o.patientCode).trim())
      if (o.patientPhone) orderPhones.add(String(o.patientPhone).trim())
    }

    const matched: any[] = []
    const seenKeys = new Set<string>()

    for (const p of patients) {
      const hasLabOrder =
        (p.id && orderIds.has(String(p.id))) ||
        (p.patientCode && orderCodes.has(String(p.patientCode).trim())) ||
        (p.phone && orderPhones.has(String(p.phone).trim()))
      if (!hasLabOrder) continue
      const key = String(p.patientCode || p.id || p.phone || p.name || '')
      if (key && seenKeys.has(key)) continue
      if (key) seenKeys.add(key)
      matched.push(p)
    }

    for (const o of orders) {
      const code = String(o.patientCode || '').trim()
      const pid = String(o.patientId || '').trim()
      const phone = String(o.patientPhone || '').trim()
      const alreadyIncluded = matched.some(
        (p) =>
          (pid && p.id === pid) ||
          (code && String(p.patientCode || '').trim() === code) ||
          (phone && String(p.phone || '').trim() === phone),
      )
      if (alreadyIncluded) continue
      const key = code || pid || phone || String(o.patientName || o.id)
      if (seenKeys.has(key)) continue
      seenKeys.add(key)
      matched.push({
        id: pid || o.id,
        name: o.patientName,
        patientName: o.patientName,
        nameHidden: (o as any).nameHidden,
        phone: o.patientPhone,
        patientCode: o.patientCode,
        labQueueNumber: o.labQueueNumber,
      })
    }

    return matched
  }, [patients, orders])

  const filteredPatients = useMemo(() => {
    const q = query.trim().toLowerCase()
    return labOnlyPatients.filter((p) => {
      const pOrders = orders.filter(
        (o) =>
          (p.id && o.patientId === p.id) ||
          (p.patientCode && o.patientCode === p.patientCode) ||
          (p.phone && o.patientPhone === p.phone),
      )
      if (typeFilter === 'lab' && !pOrders.some((o) => o.orderType !== 'radiology')) return false
      if (typeFilter === 'radiology' && !pOrders.some((o) => o.orderType === 'radiology')) return false
      if (!q) return true
      const displayName = getLabDisplayPatientName(p, clinic?.labPermissions)
      const hay = `${displayName} ${p.phone || ''} ${p.patientCode || ''} ${p.id || ''}`.toLowerCase()
      return hay.includes(q)
    })
  }, [labOnlyPatients, orders, typeFilter, query, clinic?.labPermissions])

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

  const getBarcodeValue = (p: any, fallbackIndex = 0) => {
    const code = String(p?.patientCode || '').trim()
    if (/^\d{4,12}$/.test(code)) return code
    const docId = String(p?.id || '').replace(/[^0-9A-Za-z-]/g, '').slice(0, 14)
    if (docId) return docId
    return `P-${10001 + fallbackIndex}`
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-xl font-black text-[#082544] dark:text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-[#0D9488]" />
            <span>سجل مرضى المعمل والأشعة</span>
          </h1>
          <p className="text-xs text-muted-foreground">
            ملف متكامل لكل مريض مع كود مريض فريد وQR/باركود قابل للطباعة والمسح وسجل كامل للتحاليل والأشعة السابقة.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-border bg-card p-1 text-xs font-bold">
            <button type="button" onClick={() => setViewMode('table')} className={`px-2.5 py-1 rounded-lg cursor-pointer ${viewMode === 'table' ? 'bg-[#082544] text-white' : 'text-muted-foreground'}`}>جدول</button>
            <button type="button" onClick={() => setViewMode('cards')} className={`px-2.5 py-1 rounded-lg cursor-pointer ${viewMode === 'cards' ? 'bg-[#082544] text-white' : 'text-muted-foreground'}`}>بطاقات</button>
          </div>
          <div className="inline-flex rounded-xl border border-border bg-card p-1 text-xs font-bold">
            <button type="button" onClick={() => setTypeFilter('all')} className={`px-2.5 py-1 rounded-lg cursor-pointer ${typeFilter === 'all' ? 'bg-[#0D9488] text-white' : 'text-muted-foreground'}`}>الكل</button>
            <button type="button" onClick={() => setTypeFilter('lab')} className={`px-2.5 py-1 rounded-lg cursor-pointer ${typeFilter === 'lab' ? 'bg-[#0D9488] text-white' : 'text-muted-foreground'}`}>تحاليل</button>
            <button type="button" onClick={() => setTypeFilter('radiology')} className={`px-2.5 py-1 rounded-lg cursor-pointer ${typeFilter === 'radiology' ? 'bg-[#06B6D4] text-white' : 'text-muted-foreground'}`}>أشعة</button>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-muted-foreground absolute right-3 top-3" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="بحث بالاسم، الهاتف، كود المريض..."
              className="pr-9 h-10 text-xs"
            />
          </div>
        </div>
      </div>

      {/* Lab Registry KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 print:hidden">
        <div className="yalla-card p-4 border border-[#0D9488]/25 bg-gradient-to-br from-[#0D9488]/10 to-transparent">
          <span className="text-[11px] font-bold text-muted-foreground block">مرضى المعمل</span>
          <p className="text-2xl font-black text-[#0D9488] mt-1"><AnimatedNumber value={labOnlyPatients.length} /></p>
        </div>
        <div className="yalla-card p-4 border border-[#087BFF]/20 bg-gradient-to-br from-[#087BFF]/8 to-transparent">
          <span className="text-[11px] font-bold text-muted-foreground block">طلبات التحاليل</span>
          <p className="text-2xl font-black text-[#087BFF] mt-1"><AnimatedNumber value={orders.filter((o) => o.orderType !== 'radiology').length} /></p>
        </div>
        <div className="yalla-card p-4 border border-[#06B6D4]/25 bg-gradient-to-br from-[#06B6D4]/10 to-transparent">
          <span className="text-[11px] font-bold text-muted-foreground block">طلبات الأشعة</span>
          <p className="text-2xl font-black text-[#06B6D4] mt-1"><AnimatedNumber value={orders.filter((o) => o.orderType === 'radiology').length} /></p>
        </div>
        <div className="yalla-card p-4 border border-border bg-gradient-to-br from-emerald-500/8 to-transparent">
          <span className="text-[11px] font-bold text-muted-foreground block">نتائج معتمدة</span>
          <p className="text-2xl font-black text-emerald-600 mt-1"><AnimatedNumber value={orders.filter((o) => o.status === 'approved' || o.status === 'delivered').length} /></p>
        </div>
      </div>

      {loading ? (
        <div className="yalla-card p-10 text-center text-xs text-muted-foreground">جاري تحميل سجل المرضى...</div>
      ) : filteredPatients.length === 0 ? (
        <div className="yalla-card p-10 text-center text-xs text-muted-foreground">لا توجد سجلات مرضى مطابقة للبحث.</div>
      ) : viewMode === 'table' ? (
        <div className="yalla-card overflow-hidden border border-border print:hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#F1F7FC] dark:bg-muted/40 border-b border-border text-muted-foreground font-black">
                <tr>
                  <th className="py-3.5 px-4">المريض</th>
                  <th className="py-3.5 px-4">كود المريض</th>
                  <th className="py-3.5 px-4">الهاتف</th>
                  <th className="py-3.5 px-4 text-center">عدد الفحوصات</th>
                  <th className="py-3.5 px-4">آخر زيارة</th>
                  <th className="py-3.5 px-4 text-center">التصنيف</th>
                  <th className="py-3.5 px-4 text-center">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {filteredPatients.map((p, idx) => {
                  const barcodeVal = getBarcodeValue(p, idx)
                  const pOrders = orders.filter(
                    (o) =>
                      (p.id && o.patientId === p.id) ||
                      (p.patientCode && o.patientCode === p.patientCode) ||
                      (p.phone && o.patientPhone === p.phone),
                  )
                  const lastOrder = pOrders[0]
                  const hasLab = pOrders.some((o) => o.orderType !== 'radiology')
                  const hasRad = pOrders.some((o) => o.orderType === 'radiology')
                  return (
                    <tr
                      key={p.id || `${p.phone}-${idx}`}
                      onClick={() => setSelectedPatient(p)}
                      className="hover:bg-[#F1F7FC]/60 dark:hover:bg-muted/30 cursor-pointer transition-colors"
                    >
                      <td className="py-3.5 px-4 font-black text-foreground">
                        {getLabDisplayPatientName(p, clinic?.labPermissions)}
                      </td>
                      <td className="py-3.5 px-4">
                        <Badge className="bg-[#0D9488]/15 text-[#0D9488] border-0 font-mono text-[11px]">
                          #{barcodeVal}
                        </Badge>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-muted-foreground" dir="ltr">
                        {p.phone || '—'}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <span className="inline-block px-2.5 py-0.5 rounded-full bg-secondary font-black text-foreground">
                          {pOrders.length}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-muted-foreground">
                        {lastOrder?.orderDate || '—'}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <div className="inline-flex items-center gap-1">
                          {hasLab && <Badge className="bg-[#0D9488]/15 text-[#0D9488] border-0 text-[10px]">تحاليل</Badge>}
                          {hasRad && <Badge className="bg-[#06B6D4]/15 text-[#06B6D4] border-0 text-[10px]">أشعة</Badge>}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setSelectedPatient(p)}
                          className="h-8 rounded-xl bg-[#0D9488] hover:bg-[#0D9488]/90 text-white text-xs font-bold gap-1 cursor-pointer shadow-xs"
                        >
                          <Barcode className="w-3.5 h-3.5" />
                          <span>الملف و QR</span>
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <MotionStagger className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 print:hidden">
          {filteredPatients.map((p, idx) => {
            const barcodeVal = getBarcodeValue(p, idx)
            const countOrders = orders.filter(
              (o) =>
                (p.id && o.patientId === p.id) ||
                (p.patientCode && o.patientCode === p.patientCode) ||
                (p.phone && o.patientPhone === p.phone),
            ).length
            return (
              <MotionStaggerItem
                key={p.id || `${p.phone}-${idx}`}
                className="yalla-card p-4 flex flex-col justify-between gap-3 hover:border-primary/40 hover:shadow-md transition-all"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-black text-sm text-foreground truncate">{getLabDisplayPatientName(p, clinic?.labPermissions)}</h3>
                    <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5 font-mono" dir="ltr">
                      <Phone className="w-3 h-3" />
                      <span>{p.phone || '—'}</span>
                    </p>
                  </div>
                  <Badge className="bg-[#0D9488]/15 text-[#0D9488] border-0 font-mono text-[11px]">
                    #{barcodeVal}
                  </Badge>
                </div>

                <div className="flex justify-center py-1">
                  <BarcodeSvg value={barcodeVal} mode={clinic?.patientCodeType === 'barcode' ? 'barcode' : 'qr'} height={34} />
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-border text-xs">
                  <span className="text-[11px] text-muted-foreground font-bold">
                    {countOrders} فحوصات مسجلة
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setSelectedPatient(p)}
                    className="h-8 rounded-xl bg-[#0D9488] hover:bg-[#0D9488]/90 text-white text-xs font-bold gap-1 cursor-pointer shadow-xs"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>فتح الملف</span>
                  </Button>
                </div>
              </MotionStaggerItem>
            )
          })}
        </MotionStagger>
      )}

      {/* Patient Detail & Barcode Modal */}
      {selectedPatient && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
          <div className="bg-card border border-border rounded-3xl w-full max-w-4xl max-h-[90vh] overflow-y-auto p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg font-black">{getLabDisplayPatientName(selectedPatient, clinic?.labPermissions)}</h2>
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
