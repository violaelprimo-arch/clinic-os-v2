'use client'

import React, { use, useEffect, useState } from 'react'
import { MessageSquare, Send, CheckCircle2, Clock, Sparkles, Save, Wifi } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { loadClinicProfile } from '@/lib/clinic-profile-client'
import { getLabDisplayPatientName, type LabOrder } from '@/lib/clinic-erp'

const DEFAULT_LAB_WA_TEMPLATE =
  'مرحباً {patientName}، نتائج {orderType} الخاصة بكم ({orderNumber}) في {clinicName} جاهزة الآن.'

export default function LabWhatsAppPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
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
        if (lRes.ok) {
          const lData = await lRes.json()
          setOrders(lData.orders || [])
        }
        if (wRes.ok) {
          const wData = await wRes.json()
          setWaLogs(wData.logs || [])
          setWaSession(wData.session || wData.status || null)
        }
      } catch {}
    }
    void load()
  }, [slug])

  const formatMessage = (ord: LabOrder) =>
    template
      .replace(/\{patientName\}/g, ord.patientName || '')
      .replace(/\{orderNumber\}/g, ord.orderNumber || '')
      .replace(/\{orderType\}/g, ord.orderType === 'radiology' ? 'الأشعة' : 'التحاليل')
      .replace(/\{clinicName\}/g, clinic?.clinicName || 'العيادة')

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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-[#082544] dark:text-white flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-[#0D9488]" />
            <span>رسائل واتساب المعمل (مربوطة بأتمتة العيادة)</span>
          </h1>
          <p className="text-xs text-muted-foreground">
            تعمل نفس إعدادات ربط الواتساب الآلي للعيادة، مع إمكانية تخصيص نص رسالة جاهزية نتائج المعمل والأشعة.
          </p>
        </div>

        <Badge
          variant="outline"
          className={`px-3 py-1.5 rounded-xl text-xs font-bold gap-1.5 ${
            isConnected
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-700'
          }`}
        >
          <Wifi className="w-3.5 h-3.5" />
          <span>{isConnected ? 'الأتمتة متصلة بالعيادة' : 'إرسال عبر واتساب العيادة'}</span>
        </Badge>
      </div>

      {/* Custom Lab Message Template */}
      <div className="rounded-3xl bg-white dark:bg-card border border-border p-5 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-black flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[#087BFF]" />
            <span>تخصيص نص رسالة المعمل التلقائية</span>
          </h3>
          <Button
            type="button"
            size="sm"
            disabled={savingTpl}
            onClick={handleSaveTemplate}
            className="rounded-xl bg-[#087BFF] hover:bg-[#087BFF]/90 text-white text-xs font-bold gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingTpl ? 'جاري الحفظ...' : 'حفظ القالب'}</span>
          </Button>
        </div>
        <textarea
          rows={2}
          value={template}
          onChange={(e) => setTemplate(e.target.value)}
          className="w-full rounded-xl border border-border bg-background p-3 text-xs font-medium"
        />
        <p className="text-[0.625rem] text-muted-foreground font-mono" dir="ltr">
          {'Variables: {patientName}, {orderNumber}, {orderType}, {clinicName}'}
        </p>
      </div>

      <div className="rounded-3xl bg-white dark:bg-card border border-border p-5 space-y-3 shadow-xs">
          <h3 className="text-sm font-black">طلبات جاهزة لإبلاغ المريض</h3>
          <div className="space-y-2 max-h-96 overflow-y-auto">
            {orders.slice(0, 12).map((ord) => (
              <div key={ord.id} className="p-3 rounded-2xl border border-border flex items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold">{getLabDisplayPatientName(ord, clinic?.labPermissions)}</span>
                  <span className="text-[0.6875rem] text-muted-foreground block">
                    {(ord.tests || []).map((t) => t.testName).join('، ')} • {ord.patientPhone || 'بدون هاتف'}
                  </span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={!ord.patientPhone || sendingId === ord.id}
                  onClick={() => sendViaAutomationOrWa(ord.patientPhone || '', formatMessage(ord), ord.id)}
                  className="h-8 rounded-xl bg-[#0D9488] hover:bg-[#0D9488]/90 text-white text-xs font-bold gap-1 cursor-pointer"
                >
                  <Send className="w-3 h-3" />
                  <span>{sendingId === ord.id ? 'جاري...' : 'إبلاغ'}</span>
                </Button>
              </div>
            ))}
          </div>

          {waLogs.length > 0 && (
            <div className="pt-4 border-t border-border space-y-2">
              <h4 className="text-xs font-black text-muted-foreground">سجل الإرسال الآلي الأخير</h4>
              {waLogs.slice(0, 5).map((log, i) => (
                <div key={log.id || i} className="flex items-center justify-between text-[0.6875rem] py-1 border-b border-border/50 last:border-0">
                  <span className="font-mono">{log.phone || log.to || '-'}</span>
                  <Badge variant="outline" className="text-[0.625rem] gap-1">
                    {log.status === 'sent' ? <CheckCircle2 className="w-3 h-3 text-emerald-600" /> : <Clock className="w-3 h-3" />}
                    {log.status || 'queued'}
                  </Badge>
                </div>
              ))}
            </div>
          )}
      </div>
    </div>
  )
}
