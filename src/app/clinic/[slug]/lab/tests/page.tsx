'use client'

import { useCanViewMoney } from '@/lib/use-can-view-money'
import React, { use, useEffect, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import { useSearchParams } from 'next/navigation'
import { AlertTriangle, CheckCircle2, FlaskConical, Plus, Printer, Save, Send, Trash2 } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'
import { LAB_REPORT_TEMPLATES, evaluateLabFlag } from '@/lib/lab-templates'
import { BarcodeSvg } from '@/components/clinic/lab/BarcodeSvg'
import {
  LabCard, LabEmpty, LabError, LabHeader, LabPill, labButton, labSelect, labTestNames, labTextarea, useLabChanged, useLabText, LabStatus
} from '@/components/clinic/lab/LabKit'
import { criticalLabRows, labParameterKey, previousLabValues } from '@/lib/lab-insights'
import { normalizeLabSettings } from '@/lib/lab-settings'
import { LabReportPanel } from '@/components/clinic/lab/LabReportPanel'
import type { A4LabReportProps } from '@/components/clinic/lab/A4LabReport'
import { loadClinicProfile } from '@/lib/clinic-profile-client'
import {
  getLabDisplayPatientName,
  isLabOrderPendingResult,
  isLabOrderPerformed,
  isLabOrderResultFinal,
  type LabOrder,
  type LabResultRecord,
  type LabResultRow,
  type LabTestDefinition,
} from '@/lib/clinic-erp'
import { fetchLabSnapshot, labMutation, useLabOfflineReload } from '@/lib/offline/lab-offline'
import { isQueuedResponse } from '@/lib/offline/offline-fetch'
import { LabResultQueueList, type LabResultListTab } from '@/components/clinic/lab/LabResultQueueList'
import { sendLabResultOnWhatsApp } from '@/components/clinic/lab/send-lab-result'

export default function LabTestsWorkspacePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const { L, isRtl, money } = useLabText()
  const [failed, setFailed] = useState(false)
  const canViewMoney = useCanViewMoney(slug)
  const searchParams = useSearchParams()
  const queryOrderId = searchParams.get('orderId') || ''

  const [orders, setOrders] = useState<LabOrder[]>([])
  const [results, setResults] = useState<LabResultRecord[]>([])
  const [tests, setTests] = useState<LabTestDefinition[]>([])
  const [selectedOrderId, setSelectedOrderId] = useState<string>('')
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('cbc')
  const [rows, setRows] = useState<LabResultRow[]>([])
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [sendingWa, setSendingWa] = useState(false)
  const [clinic, setClinic] = useState<any>(null)
  const [testSearch, setTestSearch] = useState('')
  const [printCheck, setPrintCheck] = useState<{ orderId: string; token: string } | null>(null)
  const [listTab, setListTab] = useState<LabResultListTab>('pending')

  const loadData = async (): Promise<LabOrder[]> => {
    try {
      const [res, clinicProfile] = await Promise.all([
        fetchLabSnapshot(slug, `/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store' }),
        loadClinicProfile(slug).catch(() => null),
      ])
      if (clinicProfile) {
        setClinic(clinicProfile)
      }
      const data = await res.json().catch(() => ({}))
      setFailed(!res.ok)
      if (res.ok) {
        const labOrders = ((data.orders || []) as LabOrder[]).filter((o) => o.orderType !== 'radiology')
        setOrders(labOrders)
        setResults((data.results || []) as LabResultRecord[])
        setTests((data.tests || []) as LabTestDefinition[])

        // Only orders the patient has actually done can get a result.
        const linked = queryOrderId ? labOrders.find((o) => o.id === queryOrderId) : null
        if (linked && isLabOrderPerformed(linked)) {
          setSelectedOrderId(linked.id)
          setListTab(isLabOrderResultFinal(linked) ? 'final' : 'pending')
        } else if (!selectedOrderId) {
          const firstPending = labOrders.find((o) => isLabOrderPendingResult(o))
          if (firstPending) setSelectedOrderId(firstPending.id)
        }
        return labOrders
      }
    } catch {
      setFailed(true)
    }
    return []
  }
  useLabOfflineReload(() => loadData())
  useLabChanged(() => loadData())

  useEffect(() => {
    void loadData()
  }, [slug, queryOrderId])

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId && isLabOrderPerformed(o)) || null,
    [orders, selectedOrderId],
  )

  const existingResult = useMemo(
    () => results.find((r) => r.orderId === selectedOrderId) || null,
    [results, selectedOrderId],
  )

  const activeReceptionPatient = useMemo(
    () => orders.find((o) => o.status === 'sample_collected') || null,
    [orders],
  )

  // Populate rows when order changes or existing result loads
  useEffect(() => {
    if (!selectedOrder) return
    if (existingResult && Array.isArray(existingResult.rows) && existingResult.rows.length > 0) {
      setRows(existingResult.rows)
      setNotes(existingResult.notes || '')
      return
    }
    // Every booked test brings its own rows, so a package opens complete.
    const blank = { value: '', flag: 'normal' as const, critical: false }
    const next: LabResultRow[] = []
    let firstTemplate = ''
    for (const t of selectedOrder.tests || []) {
      const name = String(t.testName || '').toLowerCase()
      const code = String(t.testCode || '').toLowerCase()
      const tpl =
        LAB_REPORT_TEMPLATES.find((x) => code && x.code.toLowerCase() === code) ||
        LAB_REPORT_TEMPLATES.find((x) => name.includes(x.code.toLowerCase()) || name.includes(x.name.toLowerCase()) || name.includes(x.id))
      if (tpl && !firstTemplate) firstTemplate = tpl.id
      const fresh = tpl
        ? tpl.rows.map((r) => ({ parameter: r.parameter, unit: r.unit, referenceRange: r.referenceRange, ...blank }))
        : [{ parameter: t.testName, unit: '', referenceRange: '', ...blank }]
      for (const row of fresh) if (!next.some((r) => labParameterKey(r.parameter) === labParameterKey(row.parameter))) next.push(row)
    }
    setSelectedTemplateId(firstTemplate || LAB_REPORT_TEMPLATES[0].id)
    setRows(next)
    setNotes('')
  }, [selectedOrderId, existingResult?.id])

  const labCatalog = useMemo(() => {
    const q = testSearch.trim().toLowerCase()
    return tests.filter((t) => {
      if ((t.category || 'lab') === 'radiology' || t.isActive === false) return false
      if (!q) return true
      return t.name.toLowerCase().includes(q) || (t.code && t.code.toLowerCase().includes(q))
    })
  }, [tests, testSearch])

  const filteredTemplates = useMemo(() => {
    const q = testSearch.trim().toLowerCase()
    if (!q) return LAB_REPORT_TEMPLATES
    return LAB_REPORT_TEMPLATES.filter(
      (tpl) =>
        tpl.name.toLowerCase().includes(q) ||
        tpl.nameEn.toLowerCase().includes(q) ||
        tpl.code.toLowerCase().includes(q),
    )
  }, [testSearch])

  const applyTemplate = (tplId: string) => {
    setSelectedTemplateId(tplId)
    if (tplId.startsWith('clinic_test:')) {
      const testId = tplId.slice('clinic_test:'.length)
      const clinicTest = labCatalog.find((t) => t.id === testId)
      if (!clinicTest) return
      const nameLower = clinicTest.name.toLowerCase()
      const codeLower = String(clinicTest.code || '').toLowerCase()
      const matchedTpl = LAB_REPORT_TEMPLATES.find(
        (t) =>
          (codeLower && t.code.toLowerCase() === codeLower) ||
          nameLower.includes(t.code.toLowerCase()) ||
          nameLower.includes(t.id),
      )
      if (matchedTpl) {
        setRows(
          matchedTpl.rows.map((r) => ({
            parameter: r.parameter,
            value: '',
            unit: r.unit,
            referenceRange: r.referenceRange,
            flag: 'normal',
            critical: false,
          })),
        )
      } else {
        setRows([
          {
            parameter: clinicTest.name,
            value: '',
            unit: '',
            referenceRange: '',
            flag: 'normal',
            critical: false,
          },
        ])
      }
      return
    }
    const tpl = LAB_REPORT_TEMPLATES.find((t) => t.id === tplId)
    if (!tpl) return
    setSelectedTemplateId(tplId)
    setRows(
      tpl.rows.map((r) => ({
        parameter: r.parameter,
        value: '',
        unit: r.unit,
        referenceRange: r.referenceRange,
        flag: 'normal',
        critical: false,
      })),
    )
  }

  const updateRowValue = (idx: number, val: string) => {
    setRows((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r
        const { flag, critical } = evaluateLabFlag(val, r.referenceRange)
        return { ...r, value: val, flag, critical }
      }),
    )
  }

  const printSoon = () => {
    // Give React a frame to paint the print-only report before opening the dialog.
    window.setTimeout(() => window.print(), 250)
  }

  const handleSaveResult = async (approve: boolean, print = false) => {
    if (!selectedOrder) return toast.error('اختر طلباً أولاً')
    const savedOrderId = selectedOrder.id
    const wasFinal = isLabOrderResultFinal(selectedOrder)
    setSaving(true)
    try {
      const body = {
        action: 'save_result',
        orderId: savedOrderId,
        resultId: existingResult?.id,
        resultType: 'lab',
        rows,
        notes,
        approve,
      }
      let res = await labMutation(slug, body)
      let approvedNow = approve
      let doctorAlerted = false
      // Staff who cannot approve can still save and print a draft.
      if (!isQueuedResponse(res) && res.status === 403 && approve && print) {
        res = await labMutation(slug, { ...body, approve: false })
        approvedNow = false
      }
      if (!isQueuedResponse(res)) {
        const data = await res.json().catch(() => ({}))
        if (!res.ok) return toast.error(data.error || 'تعذر حفظ النتيجة')
        doctorAlerted = Boolean(data.doctorAlerted)
        if (print && data.checkToken) {
          // The verification code exists only after approval: show it before printing.
          flushSync(() => setPrintCheck({ orderId: savedOrderId, token: data.checkToken }))
        }
      }
      if (print) {
        // Print now, while this patient's result is still on screen.
        window.print()
      }
      if (doctorAlerted) toast.warning(L('النتيجة فيها قيمة حرجة، والدكتور اتبعتله تنبيه', 'A value is critical. The doctor was alerted.'), { duration: 8000 })
      if (approvedNow && wasFinal) {
        toast.success('تم حفظ التعديل على النتيجة المعتمدة')
        await loadData()
      } else if (approvedNow) {
        toast.success('تم اعتماد النتيجة ونقلها لقائمة "جاهزة للطباعة"')
        const fresh = await loadData()
        const next = fresh.find((o) => o.id !== savedOrderId && isLabOrderPendingResult(o))
        setListTab('pending')
        setSelectedOrderId(next?.id || '')
      } else {
        toast.success(print ? 'اتحفظت المسودة واتبعتت للطباعة' : 'تم حفظ مسودة التحليل بنجاح')
        await loadData()
      }
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    } finally {
      setSaving(false)
    }
  }

  const handleCompleteSample = async (order: LabOrder) => {
    const res = await labMutation(slug, { action: 'queue_action', orderId: order.id, queueAction: 'complete_sample' })
    if (!isQueuedResponse(res)) {
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return toast.error(data.error || 'تعذر تسجيل إتمام السحب')
    }
    toast.success('تم تسجيل إتمام السحب، اكتب النتيجة')
    await loadData()
    setListTab('pending')
    setSelectedOrderId(order.id)
  }

  const handleSendWhatsApp = async () => {
    if (!selectedOrder) return
    setSendingWa(true)
    const lines = rows
      .filter((r) => r.value.trim())
      .map((r) => `• ${r.parameter}: ${r.value} ${r.unit} (${r.referenceRange || '-'})`)
      .join('\n')
    const message = `نتائج التحاليل الطبية - ${selectedOrder.patientName}\nرقم الطلب: ${selectedOrder.orderNumber}\n${lines}${notes ? `\nملاحظات: ${notes}` : ''}`
    try {
      await sendLabResultOnWhatsApp({ slug, order: selectedOrder, fallbackMessage: message })
    } finally {
      setSendingWa(false)
    }
  }

  const nameOf = (o: LabOrder) => getLabDisplayPatientName(o, clinic?.labPermissions)
  const setRow = (idx: number, patch: Partial<LabResultRow>) =>
    setRows((prev) => prev.map((x, i) => (i === idx ? { ...x, ...patch } : x)))
  const abnormal = rows.filter((r) => r.value.trim() && r.flag !== 'normal').length
  const criticalCount = criticalLabRows(rows).length
  const previous = useMemo(() => previousLabValues(selectedOrder, rows, results, orders), [selectedOrder, rows, results, orders])
  const report: A4LabReportProps | null = selectedOrder && {
    clinic,
    reportType: 'lab',
    patientName: nameOf(selectedOrder),
    patientCode: selectedOrder.patientCode,
    orderNumber: selectedOrder.orderNumber,
    reportTitle: labTestNames(selectedOrder, ' • '),
    date: selectedOrder.orderDate,
    approvedBy: existingResult?.approvedBy,
    rows,
    notes,
    previous,
    checkToken: existingResult?.checkToken || (printCheck?.orderId === selectedOrder.id ? printCheck.token : undefined),
  }

  return (
    <div className="space-y-5">
      <LabHeader icon={FlaskConical} title={L('نتائج التحاليل', 'Lab results')} hint={L('اكتب النتيجة، والمرتفع والمنخفض بيتحسب لوحده، وبعدها اطبع أو ابعت للمريض.', 'Enter values, high and low are flagged for you, then print or send.')} />
      {failed && <div className="print:hidden"><LabError onRetry={() => void loadData()} /></div>}
      {activeReceptionPatient && (
        <div className="flex flex-col justify-between gap-3 rounded-[28px] bg-gradient-to-b from-[#0B1E45] to-[#071530] p-4 text-white shadow-lg print:hidden sm:flex-row sm:items-center sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white/10 font-black tabular-nums text-[#02CFF3]">{activeReceptionPatient.labQueueNumber || '-'}</span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-white/60">{L('جوه غرفة المعمل دلوقتي', 'In the lab room now')}</p>
              <p className="truncate text-sm font-black">{nameOf(activeReceptionPatient)} • {labTestNames(activeReceptionPatient)}</p>
            </div>
          </div>
          <button type="button" onClick={() => void handleCompleteSample(activeReceptionPatient)} className="motion-press h-11 shrink-0 cursor-pointer rounded-2xl bg-white px-5 text-sm font-black text-[#071530] hover:bg-white/90">{L('تم السحب، اكتب النتيجة', 'Sample taken, enter result')}</button>
        </div>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[17rem_minmax(0,1fr)] print:hidden 2xl:grid-cols-[18rem_minmax(0,1fr)_27rem]">
        <LabCard bodyClass="p-3" className="">
          <LabResultQueueList
            kind="lab"
            orders={orders}
            selectedOrderId={selectedOrderId}
            onSelect={setSelectedOrderId}
            tab={listTab}
            onTabChange={setListTab}
            displayName={nameOf}
            onPrint={(id) => {
              setSelectedOrderId(id)
              printSoon()
            }}
          />
        </LabCard>

        <LabCard bodyClass="space-y-5 p-4 sm:p-5">
          {!selectedOrder ? (
            <LabEmpty icon={FlaskConical} title={L('اختار مريض من القايمة', 'Pick a patient from the list')} hint={L('الطلب بيظهر هنا بعد ما المعمل يسجل سحب العينة.', 'An order shows here after the sample is recorded as taken.')} />
          ) : (
            <>
              <div className="flex items-start justify-between gap-4 border-b border-border/70 pb-4">
                <div className="min-w-0">
                  <h2 className="flex flex-wrap items-center gap-2 text-lg font-black">
                    {nameOf(selectedOrder)}
                    <LabStatus order={selectedOrder} />
                  </h2>
                  <p className="mt-1 text-xs text-muted-foreground"><span dir="ltr">{selectedOrder.orderNumber}</span> • {selectedOrder.orderDate}{selectedOrder.patientCode ? ` • #${selectedOrder.patientCode}` : ''}</p>
                  <p className="mt-1 text-xs font-bold text-primary">{labTestNames(selectedOrder)}</p>
                </div>
                <BarcodeSvg value={selectedOrder.patientCode || selectedOrder.orderNumber} mode={clinic?.patientCodeType === 'barcode' ? 'barcode' : 'qr'} height={36} />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Input value={testSearch} onChange={(e) => setTestSearch(e.target.value)} aria-label={L('ابحث عن قالب', 'Find a template')} placeholder={L('ابحث عن قالب', 'Find a template')} className="h-10 w-full rounded-xl text-xs sm:w-40" />
                <select value={selectedTemplateId} onChange={(e) => applyTemplate(e.target.value)} aria-label={L('قالب التحليل', 'Test template')} className={`${labSelect} min-w-0 flex-1`}>
                  <optgroup label={L('قوالب جاهزة', 'Ready templates')}>
                    {filteredTemplates.map((tpl) => <option key={tpl.id} value={tpl.id}>{isRtl ? tpl.name : tpl.nameEn || tpl.name}</option>)}
                  </optgroup>
                  {labCatalog.length > 0 && (
                    <optgroup label={L(`تحاليل المعمل (${labCatalog.length})`, `Lab catalog (${labCatalog.length})`)}>
                      {labCatalog.map((t) => <option key={t.id} value={`clinic_test:${t.id}`}>{t.name}{canViewMoney ? ` (${money(t.price)})` : ''}</option>)}
                    </optgroup>
                  )}
                </select>
                <button type="button" onClick={() => setRows((prev) => [...prev, { parameter: '', value: '', unit: '', referenceRange: '', flag: 'normal' }])} className={labButton.soft + ' h-10'}><Plus className="h-4 w-4" />{L('صف جديد', 'Add row')}</button>
              </div>

              <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
                <table className="w-full min-w-[34rem] text-xs">
                  <thead>
                    <tr className="border-b border-border/70 text-muted-foreground">
                      <th className="pb-2 text-start font-black">{L('التحليل', 'Test')}</th>
                      <th className="w-28 pb-2 text-start font-black">{L('النتيجة', 'Result')}</th>
                      <th className="w-24 pb-2 text-start font-black">{L('الوحدة', 'Unit')}</th>
                      <th className="w-32 pb-2 text-start font-black">{L('الطبيعي', 'Normal range')}</th>
                      <th className="w-20 pb-2 text-center font-black">{L('التقييم', 'Flag')}</th>
                      <th className="w-10 pb-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, idx) => {
                      const has = r.value.trim() !== ''
                      const tone = r.flag === 'critical' || r.flag === 'high' ? 'border-rose-500/60 text-rose-600 dark:text-rose-400' : r.flag === 'low' ? 'border-amber-500/60 text-amber-700 dark:text-amber-300' : ''
                      return (
                        <tr key={idx}>
                          <td className="py-1.5 pe-2"><Input value={r.parameter} aria-label={L('اسم التحليل', 'Test name')} onChange={(e) => setRow(idx, { parameter: e.target.value })} className="h-10 text-xs font-bold" /></td>
                          <td className="py-1.5 pe-2">
                            <Input
                              value={r.value}
                              data-lab-value={idx}
                              aria-label={L(`نتيجة ${r.parameter}`, `${r.parameter} result`)}
                              onChange={(e) => updateRowValue(idx, e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key !== 'Enter') return
                                e.preventDefault()
                                document.querySelector<HTMLInputElement>(`[data-lab-value="${idx + 1}"]`)?.focus()
                              }}
                              className={`h-10 text-sm font-black tabular-nums ${has ? tone : ''}`}
                              dir="auto"
                            />
                            {previous[labParameterKey(r.parameter)] && (
                              <span className="mt-1 block text-[0.6875rem] font-semibold tabular-nums text-muted-foreground" title={previous[labParameterKey(r.parameter)].date}>
                                {L('السابق', 'Last')} <bdi dir="ltr">{previous[labParameterKey(r.parameter)].value}{has && previous[labParameterKey(r.parameter)].trend === 'up' ? ' ↗' : has && previous[labParameterKey(r.parameter)].trend === 'down' ? ' ↘' : ''}</bdi>
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 pe-2"><Input value={r.unit} aria-label={L('الوحدة', 'Unit')} onChange={(e) => setRow(idx, { unit: e.target.value })} className="h-10 text-xs" dir="ltr" /></td>
                          <td className="py-1.5 pe-2">
                            <Input
                              value={r.referenceRange || ''}
                              aria-label={L('المعدل الطبيعي', 'Normal range')}
                              onChange={(e) => setRow(idx, { referenceRange: e.target.value, ...evaluateLabFlag(r.value, e.target.value) })}
                              className="h-10 text-xs"
                              dir="ltr"
                            />
                          </td>
                          <td className="py-1.5 text-center">
                            {!has ? <span className="text-muted-foreground">-</span>
                              : r.flag === 'critical' ? <LabPill className="bg-rose-600 text-white"><AlertTriangle className="h-3 w-3" />{L('حرج', 'Critical')}</LabPill>
                              : r.flag === 'high' ? <LabPill className="bg-rose-500/12 text-rose-700 dark:text-rose-300">{L('مرتفع', 'High')}</LabPill>
                              : r.flag === 'low' ? <LabPill className="bg-amber-500/12 text-amber-700 dark:text-amber-300">{L('منخفض', 'Low')}</LabPill>
                              : <LabPill className="bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">{L('طبيعي', 'Normal')}</LabPill>}
                          </td>
                          <td className="py-1.5 text-end">
                            <button type="button" aria-label={L('حذف الصف', 'Delete row')} onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))} className="grid h-9 w-9 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              {criticalCount > 0 && (
                <p role="alert" className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-xs font-black text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  {normalizeLabSettings(clinic?.labSettings).criticalAlerts
                    ? L(`${criticalCount} قيمة حرجة. راجعها، وأول ما تعتمد النتيجة الدكتور هيوصله تنبيه.`, `${criticalCount} critical values. Check them; the doctor is alerted when you approve.`)
                    : L(`${criticalCount} قيمة حرجة. راجعها قبل الاعتماد.`, `${criticalCount} critical values. Check them before approving.`)}
                </p>
              )}
              {abnormal > 0 && <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-800 dark:text-amber-200">{L(`${abnormal} نتيجة بره المعدل الطبيعي. راجعها قبل الاعتماد.`, `${abnormal} results are out of range. Check them before approving.`)}</p>}

              <div className="space-y-1.5">
                <Label htmlFor="lab-notes" className="text-xs font-bold">{L('ملاحظات المعمل', 'Lab notes')}</Label>
                <textarea id="lab-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={L('أي تعليق على النتيجة يظهر في التقرير', 'Any comment to print on the report')} className={labTextarea} />
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-4">
                <button type="button" disabled={saving} onClick={() => void handleSaveResult(true)} className={`${labButton.primary} h-11 px-5`}>
                  <CheckCircle2 className="h-4 w-4" />{saving ? L('جاري الحفظ...', 'Saving...') : isLabOrderResultFinal(selectedOrder) ? L('حفظ التعديل', 'Save changes') : L('حفظ واعتماد', 'Save and approve')}
                </button>
                <button type="button" disabled={saving} onClick={() => void handleSaveResult(true, true)} className={`${labButton.dark} h-11`}><Printer className="h-4 w-4" />{L('حفظ وطباعة', 'Save and print')}</button>
                <button type="button" disabled={saving} onClick={() => void handleSaveResult(false)} className={`${labButton.outline} h-11`}><Save className="h-4 w-4" />{L('حفظ مسودة', 'Save draft')}</button>
                <button type="button" disabled={sendingWa} onClick={handleSendWhatsApp} className={`${labButton.whatsapp} h-11 sm:ms-auto`}><Send className="h-4 w-4" />{sendingWa ? L('جاري الإرسال...', 'Sending...') : L('إرسال واتساب', 'Send on WhatsApp')}</button>
              </div>
            </>
          )}
        </LabCard>

        <div className="min-w-0 lg:col-span-2 2xl:col-span-1">
          <LabReportPanel report={report} emptyText={L('اختار طلب علشان تشوف التقرير', 'Pick an order to see the report')} />
        </div>
      </div>
    </div>
  )
}
