'use client'

import React, { use, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { FileText, Printer, Users } from 'lucide-react'
import { BarcodeSvg } from '@/components/clinic/lab/BarcodeSvg'
import { getLabDisplayPatientName, type LabOrder, type LabResultRecord } from '@/lib/clinic-erp'
import { loadClinicProfile } from '@/lib/clinic-profile-client'
import { LatchedModal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { labDisplayName } from '@/lib/lab-settings'
import { generateCodeSvgMarkup } from '@/components/clinic/lab/BarcodeSvg'
import { printHtmlViaIframe } from '@/lib/printService'
import {
  LabCard, LabEmpty, LabError, LabHeader, LabPill, LabSearch, LabSkeleton, LabStats, LabStatus, LabTable, LabTabs,
  labButton, labTestNames, useLabChanged, useLabText,
} from '@/components/clinic/lab/LabKit'
import { fetchLabSnapshot } from '@/lib/offline/lab-offline'

export default function LabPatientsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const searchParams = useSearchParams()
  const searchParam = searchParams.get('search') || ''
  const { L, dir } = useLabText()
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState(searchParam)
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
    try {
      const [pRes, lRes, prof] = await Promise.all([
        fetch(`/api/clinic/${encodeURIComponent(slug)}/patients/search?q=${encodeURIComponent(q)}`, { cache: 'no-store' }),
        fetchLabSnapshot(slug, `/api/clinic/${encodeURIComponent(slug)}/lab?historyOnly=1`, { cache: 'no-store' }),
        loadClinicProfile(slug).catch(() => null),
      ])
      if (prof) setClinic(prof)
      setFailed(!lRes.ok)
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
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadAll('')
  }, [slug])
  useLabChanged(() => loadAll(''))
  // Quick search in the top bar can change the word while this page is open.
  useEffect(() => { if (searchParam) setQuery(searchParam) }, [searchParam])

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

  const nameOf = (p: any) => getLabDisplayPatientName(p, clinic?.labPermissions)
  const ordersOf = (p: any) => orders.filter((o) =>
    (p.id && o.patientId === p.id) || (p.patientCode && o.patientCode === p.patientCode) || (p.phone && o.patientPhone === p.phone))
  const codeMode: 'qr' | 'barcode' = clinic?.patientCodeType === 'barcode' ? 'barcode' : 'qr'
  const history = historyTab === 'lab' ? labHistory : radiologyHistory
  const openPatient = (p: any) => {
    // Open on the tab that has something in it.
    setHistoryTab(ordersOf(p).some((o) => o.orderType !== 'radiology') ? 'lab' : 'radiology')
    setSelectedPatient(p)
  }

  /** Prints the patient's code and lab history as one document. */
  const printFile = async (p: any) => {
    const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const svg = await generateCodeSvgMarkup(getBarcodeValue(p), codeMode, 90)
    const block = ({ order, result }: { order: LabOrder; result?: LabResultRecord }) => `<section><h2>${esc(labTestNames(order))}<small>${esc(order.orderDate)}</small></h2>${
      result?.rows?.length
        ? `<table><thead><tr><th>${esc(L('التحليل', 'Test'))}</th><th>${esc(L('النتيجة', 'Result'))}</th><th>${esc(L('الوحدة', 'Unit'))}</th><th>${esc(L('الطبيعي', 'Normal range'))}</th></tr></thead><tbody>${result.rows.map((r) => `<tr><td>${esc(r.parameter)}</td><td><b dir="ltr">${esc(r.value)}</b></td><td dir="ltr">${esc(r.unit)}</td><td dir="ltr">${esc(r.referenceRange)}</td></tr>`).join('')}</tbody></table>`
        : result?.radiologyFindings || result?.radiologyImpression ? `<p dir="auto">${esc([result.radiologyFindings, result.radiologyImpression].filter(Boolean).join('\n\n'))}</p>` : `<p>${esc(L('لسه مفيش نتيجة', 'No result yet'))}</p>`}</section>`
    printHtmlViaIframe(`<!DOCTYPE html><html dir="${dir}"><head><meta charset="utf-8"><title></title><style>
      @page{size:A4;margin:14mm} *{box-sizing:border-box} body{margin:0;font-family:Cairo,Tahoma,Arial,sans-serif;color:#0B1E45;font-size:10.5pt}
      header{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #0B1E45;padding-bottom:4mm;margin-bottom:5mm} h1{font-size:15pt;margin:0 0 1mm}
      header svg{width:26mm;height:26mm} section{break-inside:avoid;margin-bottom:6mm} h2{font-size:11pt;margin:0 0 2mm;display:flex;justify-content:space-between} small{color:#64748B;font-weight:400}
      table{width:100%;border-collapse:collapse} th,td{text-align:start;padding:1.4mm 2mm;border-bottom:1px solid #E2E8F0;width:25%} th{background:#F1F5F9} p{margin:0;white-space:pre-line}</style></head><body>
      <header><div><b>${esc(labDisplayName(clinic))}</b><h1>${esc(nameOf(p))}</h1><span>#${esc(getBarcodeValue(p))}</span></div>${svg}</header>
      ${[...labHistory, ...radiologyHistory].map(block).join('')}</body></html>`, 'a4')
  }

  return (
    <div className="space-y-5">
      <LabHeader icon={Users} title={L('مرضى المعمل', 'Lab patients')} hint={L('كل مريض وتحاليله وأشعته القديمة والكود بتاعه.', 'Every patient with past tests, scans and code.')} />
      {failed && <LabError blocking={!orders.length} onRetry={() => void loadAll('')} />}
      <LabStats items={[
        { label: L('المرضى', 'Patients'), value: labOnlyPatients.length, tone: 'primary' },
        { label: L('طلبات تحاليل', 'Lab orders'), value: orders.filter((o) => o.orderType !== 'radiology').length, tone: 'emerald' },
        { label: L('طلبات أشعة', 'Radiology orders'), value: orders.filter((o) => o.orderType === 'radiology').length, tone: 'amber' },
        { label: L('نتائج معتمدة', 'Approved results'), value: orders.filter((o) => o.status === 'approved' || o.status === 'delivered').length, tone: 'ink' },
      ]} />

      <LabCard bodyClass="">
        <div className="flex flex-wrap items-center gap-3 border-b border-border/70 p-4">
          <LabTabs label={L('نوع الفحص', 'Test type')} value={typeFilter} onChange={setTypeFilter} options={[{ id: 'all', label: L('الكل', 'All') }, { id: 'lab', label: L('تحاليل', 'Lab tests') }, { id: 'radiology', label: L('أشعة', 'Radiology') }]} />
          <LabTabs label={L('طريقة العرض', 'View')} value={viewMode} onChange={setViewMode} options={[{ id: 'table', label: L('جدول', 'Table') }, { id: 'cards', label: L('كروت بالكود', 'Code cards') }]} />
          <LabSearch value={query} onChange={setQuery} placeholder={L('ابحث بالاسم أو التليفون أو الكود', 'Search name, phone or code')} className="sm:ms-auto" />
        </div>
        {loading ? <LabSkeleton /> : !filteredPatients.length ? (
          <LabEmpty icon={Users} title={query ? L('مفيش مريض بالبيانات دي', 'No patient matches') : L('لسه مفيش مرضى للمعمل', 'No lab patients yet')} hint={query ? undefined : L('المريض بيظهر هنا بعد أول تحليل أو أشعة.', 'A patient appears here after the first test or scan.')} />
        ) : viewMode === 'table' ? (
          <LabTable minWidth="44rem" head={[{ label: L('المريض', 'Patient') }, { label: L('التليفون', 'Phone') }, { label: L('الفحوصات', 'Tests') }, { label: L('آخر مرة', 'Last visit') }, { label: '', align: 'end' }]}>
            {filteredPatients.map((p, idx) => {
              const list = ordersOf(p)
              return (
                <tr key={p.id || `${p.phone}-${idx}`} onClick={() => openPatient(p)} className="cursor-pointer transition-colors hover:bg-secondary/40">
                  <td className="py-3 pe-3 ps-5"><span className="text-sm font-black">{nameOf(p)}</span><span className="block text-[0.6875rem] text-muted-foreground">#{getBarcodeValue(p, idx)}</span></td>
                  <td className="px-3 py-3 tabular-nums text-muted-foreground"><span dir="ltr">{p.phone || '-'}</span></td>
                  <td className="px-3 py-3">
                    <span className="flex flex-wrap gap-1">
                      {list.some((o) => o.orderType !== 'radiology') && <LabPill className="bg-primary/10 text-primary">{list.filter((o) => o.orderType !== 'radiology').length} {L('تحاليل', 'lab')}</LabPill>}
                      {list.some((o) => o.orderType === 'radiology') && <LabPill className="bg-amber-500/12 text-amber-700 dark:text-amber-300">{list.filter((o) => o.orderType === 'radiology').length} {L('أشعة', 'radiology')}</LabPill>}
                    </span>
                  </td>
                  <td className="px-3 py-3 tabular-nums text-muted-foreground">{list[0]?.orderDate || '-'}</td>
                  <td className="py-3 pe-5 ps-3 text-end"><button type="button" className={labButton.soft}><FileText className="h-3.5 w-3.5" />{L('الملف', 'File')}</button></td>
                </tr>
              )
            })}
          </LabTable>
        ) : (
          <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {filteredPatients.map((p, idx) => (
              <button key={p.id || `${p.phone}-${idx}`} type="button" onClick={() => openPatient(p)} className="motion-lift flex cursor-pointer items-center gap-3 rounded-2xl border border-border/70 p-4 text-start hover:border-primary/40">
                <span className="rounded-xl bg-white p-1.5"><BarcodeSvg value={getBarcodeValue(p, idx)} mode={codeMode} height={44} showText={false} /></span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-black">{nameOf(p)}</span>
                  <span className="block truncate text-xs text-muted-foreground" dir="ltr">{p.phone || '-'}</span>
                  <span className="mt-1 block text-xs font-bold text-primary">#{getBarcodeValue(p, idx)} • {L(`${ordersOf(p).length} فحص`, `${ordersOf(p).length} tests`)}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </LabCard>

      <LatchedModal value={selectedPatient} onClose={() => setSelectedPatient(null)} size="lg" mobile="fullscreen" dir={dir}>{(p) => (
        <>
          <ModalHeader
            icon={<Users />}
            title={nameOf(p)}
            description={[p.phone, p.age && L(`${p.age} سنة`, `${p.age} years`), p.gender].filter(Boolean).join(' • ') || undefined}
          />
          <ModalBody className="space-y-4">
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-border/70 bg-secondary/30 p-4">
              <div><p className="text-xs font-bold text-muted-foreground">{L('كود المريض', 'Patient code')}</p><p className="text-2xl font-black tabular-nums">#{getBarcodeValue(p)}</p></div>
              <span className="rounded-xl bg-white p-2"><BarcodeSvg value={getBarcodeValue(p)} mode={codeMode} height={64} showText={false} /></span>
            </div>
            <LabTabs label={L('السجل', 'History')} value={historyTab} onChange={setHistoryTab} options={[{ id: 'lab', label: L('التحاليل', 'Lab tests'), count: labHistory.length }, { id: 'radiology', label: L('الأشعة', 'Radiology'), count: radiologyHistory.length }]} />
            {!history.length && <LabEmpty icon={FileText} title={L('مفيش سجل هنا', 'Nothing here yet')} />}
            {history.map(({ order, result }) => (
              <article key={order.id} className="rounded-2xl border border-border/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-black">{labTestNames(order)}</h3>
                  <span className="flex items-center gap-2 text-xs tabular-nums text-muted-foreground">{order.orderDate}<LabStatus order={order} /></span>
                </div>
                {historyTab === 'lab' ? (
                  result?.rows?.length ? (
                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full min-w-[24rem] text-xs">
                        <tbody className="divide-y divide-border/60">
                          {result.rows.map((r, i) => (
                            <tr key={i}>
                              <td className="py-2 pe-2 font-bold">{r.parameter}</td>
                              <td className={`py-2 pe-2 font-black tabular-nums ${r.flag === 'high' || r.flag === 'critical' ? 'text-rose-600 dark:text-rose-400' : r.flag === 'low' ? 'text-amber-600 dark:text-amber-400' : ''}`}><span dir="ltr">{r.value} {r.unit}</span></td>
                              <td className="py-2 text-end text-muted-foreground"><span dir="ltr">{r.referenceRange}</span></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : <p className="mt-2 text-xs text-muted-foreground">{L('لسه مفيش نتيجة.', 'No result yet.')}</p>
                ) : (
                  <>
                    {result?.radiologyFindings && <p className="mt-2 whitespace-pre-line rounded-xl bg-secondary/50 p-3 text-xs leading-relaxed" dir="auto">{result.radiologyFindings}</p>}
                    {result?.radiologyImpression && <p className="mt-2 whitespace-pre-line text-xs font-black leading-relaxed text-primary" dir="auto">{result.radiologyImpression}</p>}
                    {!result && <p className="mt-2 text-xs text-muted-foreground">{L('لسه مفيش تقرير.', 'No report yet.')}</p>}
                    {Boolean(result?.radiologyAttachments?.length) && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {result!.radiologyAttachments!.map((a) => <a key={a.url} href={a.url} target="_blank" rel="noopener noreferrer"><img src={a.url} alt={a.name} className="h-20 w-20 rounded-xl border border-border bg-black object-cover" /></a>)}
                      </div>
                    )}
                  </>
                )}
              </article>
            ))}
          </ModalBody>
          <ModalFooter>
            <button type="button" onClick={() => void printFile(p)} className={`${labButton.primary} h-11`}><Printer className="h-4 w-4" />{L('طباعة الملف والكود', 'Print file and code')}</button>
          </ModalFooter>
        </>
      )}</LatchedModal>
    </div>
  )
}
