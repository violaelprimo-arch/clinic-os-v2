'use client'

import React, { use, useEffect, useState } from 'react'
import { CheckCircle2, Clock, MessageSquare, Save, Send } from 'lucide-react'
import { toast } from 'sonner'
import { loadClinicProfile } from '@/lib/clinic-profile-client'
import { getLabDisplayPatientName, isLabOrderResultFinal, type LabOrder } from '@/lib/clinic-erp'
import { labDisplayName, normalizeLabSettings } from '@/lib/lab-settings'
import {
  LabCard, LabEmpty, LabError, LabHeader, LabPill, LabSkeleton, LabStatus, labButton, labTestNames, labTextarea, useLabText,
} from '@/components/clinic/lab/LabKit'

const DEFAULT_LAB_WA_TEMPLATE =
  'مرحباً {patientName}، نتائج {orderType} الخاصة بكم ({orderNumber}) في {clinicName} جاهزة الآن.'

export default function LabWhatsAppPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const { L, dir } = useLabText()
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const [orders, setOrders] = useState<LabOrder[]>([])
  const [waLogs, setWaLogs] = useState<any[]>([])
  const [waSession, setWaSession] = useState<any>(null)
  const [clinic, setClinic] = useState<any>(null)
  const [template, setTemplate] = useState(DEFAULT_LAB_WA_TEMPLATE)
  const [savingTpl, setSavingTpl] = useState(false)
  const [sendingId, setSendingId] = useState<string | null>(null)

  useEffect(() => {
    const load = async () => {
      try {
        const [lRes, wRes, prof] = await Promise.all([
          fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store' }),
          fetch(`/api/clinic/${encodeURIComponent(slug)}/whatsapp`, { cache: 'no-store' }),
          loadClinicProfile(slug).catch(() => null),
        ])
        if (prof) {
          setClinic(prof)
          if (typeof prof.labWhatsappTemplate === 'string' && prof.labWhatsappTemplate.trim()) {
            setTemplate(prof.labWhatsappTemplate)
          }
        }
        setFailed(!lRes.ok)
        if (lRes.ok) {
          const lData = await lRes.json()
          setOrders(lData.orders || [])
        }
        if (wRes.ok) {
          const wData = await wRes.json()
          setWaLogs(wData.logs || [])
          setWaSession(wData.session || wData.status || null)
        }
      } catch {
        setFailed(true)
      } finally {
        setLoading(false)
      }
    }
    void load()
  }, [slug, reload])

  const formatMessage = (ord: LabOrder) =>
    template
      .replace(/\{patientName\}/g, ord.patientName || '')
      .replace(/\{orderNumber\}/g, ord.orderNumber || '')
      .replace(/\{orderType\}/g, ord.orderType === 'radiology' ? 'الأشعة' : 'التحاليل')
      .replace(/\{clinicName\}/g, labDisplayName(clinic) || 'العيادة')

  const handleSaveTemplate = async () => {
    setSavingTpl(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ labWhatsappTemplate: template }),
      })
      if (res.ok) toast.success('تم حفظ قالب رسالة المعمل بنجاح')
      else toast.error('حفظ القالب متاح لحساب الطبيب من إعدادات العيادة')
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    } finally {
      setSavingTpl(false)
    }
  }

  const sendViaAutomationOrWa = async (targetPhone: string, text: string, orderId?: string) => {
    const clean = targetPhone.replace(/[^0-9]/g, '')
    if (!clean) return toast.error('يرجى إدخال رقم هاتف صحيح')
    setSendingId(orderId || 'direct')
    try {
      const res = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug,
          phone: clean,
          message: text,
          source: 'lab_portal',
          orderId,
        }),
      })
      if (res.ok) {
        toast.success('تم إرسال الرسالة تلقائياً عبر أتمتة واتساب العيادة')
        return
      }
    } catch {}
    finally {
      setSendingId(null)
    }
    window.open(`https://wa.me/${clean}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer')
  }

  const isConnected = Boolean(waSession?.connected || waSession === 'connected')

  const ready = orders.filter((o) => isLabOrderResultFinal(o)).slice(0, 30)
  const autoSend = normalizeLabSettings(clinic?.labSettings).autoSendResults
  const variables = [
    ['{patientName}', L('اسم المريض', 'Patient name')], ['{orderNumber}', L('رقم الطلب', 'Order number')],
    ['{orderType}', L('تحاليل أو أشعة', 'Lab or radiology')], ['{clinicName}', L('اسم المعمل', 'Lab name')],
  ]
  const sample = template
    .replace(/\{patientName\}/g, L('أحمد محمود', 'Ahmed Mahmoud')).replace(/\{orderNumber\}/g, 'LAB-1024')
    .replace(/\{orderType\}/g, 'التحاليل').replace(/\{clinicName\}/g, labDisplayName(clinic) || 'العيادة')

  return (
    <div className="space-y-5">
      <LabHeader icon={MessageSquare} title={L('رسائل الواتساب', 'WhatsApp messages')} hint={autoSend
        ? L('المريض بيوصله رسالة لوحده أول ما النتيجة تتعتمد.', 'Patients get a message as soon as a result is approved.')
        : L('الإرسال التلقائي مقفول، ابعت للمريض من هنا.', 'Automatic sending is off, so message patients from here.')}>
        <LabPill className={isConnected ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/12 text-amber-700 dark:text-amber-300'}>
          <span className={`h-2 w-2 rounded-full ${isConnected ? 'bg-emerald-500' : 'bg-amber-500'}`} />{isConnected ? L('واتساب العيادة متصل', 'Clinic WhatsApp connected') : L('واتساب العيادة مش متصل', 'Clinic WhatsApp not connected')}
        </LabPill>
      </LabHeader>
      {failed && <LabError onRetry={() => setReload((k) => k + 1)} />}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <LabCard icon={Send} title={L('نتائج جاهزة، بلّغ المريض', 'Results ready to send')} bodyClass="">
          {loading ? <LabSkeleton /> : !ready.length ? (
            <LabEmpty icon={MessageSquare} title={L('مفيش نتائج جاهزة', 'No results ready')} hint={L('النتيجة بتظهر هنا بعد ما تتعتمد.', 'A result shows here after it is approved.')} />
          ) : (
            <ul className="divide-y divide-border/60">
              {ready.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-black">{getLabDisplayPatientName(o, clinic?.labPermissions)}<LabStatus order={o} /></p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">{labTestNames(o)} • {o.patientPhone ? <span dir="ltr">{o.patientPhone}</span> : L('مفيش رقم', 'No phone')}</p>
                  </div>
                  <button type="button" disabled={!o.patientPhone || sendingId === o.id} onClick={() => void sendViaAutomationOrWa(o.patientPhone || '', formatMessage(o), o.id)} className={labButton.whatsapp}>
                    <Send className="h-3.5 w-3.5" />{sendingId === o.id ? L('جاري الإرسال...', 'Sending...') : L('بلّغ المريض', 'Notify')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </LabCard>

        <div className="space-y-5">
          <LabCard icon={MessageSquare} title={L('نص الرسالة', 'Message text')}>
            <div className="space-y-3">
              <textarea rows={4} aria-label={L('نص الرسالة', 'Message text')} value={template} onChange={(e) => setTemplate(e.target.value)} dir={dir} className={labTextarea} />
              <div className="flex flex-wrap gap-1.5">
                {variables.map(([code, label]) => (
                  <button key={code} type="button" onClick={() => setTemplate((t) => `${t} ${code}`)} className="min-h-9 cursor-pointer rounded-xl border border-border px-2.5 text-xs font-bold hover:border-primary/40 hover:text-primary">+ {label}</button>
                ))}
              </div>
              <div className="rounded-2xl rounded-ss-sm bg-emerald-500/10 p-3 text-xs leading-relaxed">{sample}</div>
              <button type="button" disabled={savingTpl} onClick={() => void handleSaveTemplate()} className={`${labButton.primary} h-11 w-full`}><Save className="h-4 w-4" />{savingTpl ? L('جاري الحفظ...', 'Saving...') : L('حفظ الرسالة', 'Save message')}</button>
            </div>
          </LabCard>

          {waLogs.length > 0 && (
            <LabCard icon={Clock} title={L('آخر الرسائل', 'Recent messages')} bodyClass="px-5 py-2">
              {waLogs.slice(0, 5).map((log, i) => (
                <div key={log.id || i} className="flex items-center justify-between border-b border-border/60 py-3 text-xs last:border-0">
                  <span className="font-mono" dir="ltr">{log.phone || log.to || '-'}</span>
                  <span className="inline-flex items-center gap-1.5 font-bold text-muted-foreground">
                    {log.status === 'sent' ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <Clock className="h-4 w-4" />}
                    {log.status === 'sent' ? L('اتبعتت', 'Sent') : log.status === 'failed' ? L('ما اتبعتتش', 'Failed') : L('في الانتظار', 'Queued')}
                  </span>
                </div>
              ))}
            </LabCard>
          )}
        </div>
      </div>
    </div>
  )
}
