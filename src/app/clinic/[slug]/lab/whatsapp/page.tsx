'use client'

import React, { use, useEffect, useState } from 'react'
import { MessageSquare, Send, CheckCircle2, Clock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import type { LabOrder } from '@/lib/clinic-erp'

export default function LabWhatsAppPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const [orders, setOrders] = useState<LabOrder[]>([])
  const [waLogs, setWaLogs] = useState<any[]>([])
  const [phone, setPhone] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    const load = async () => {
      try {
        const [lRes, wRes] = await Promise.all([
          fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store' }),
          fetch(`/api/clinic/${encodeURIComponent(slug)}/whatsapp`, { cache: 'no-store' }),
        ])
        if (lRes.ok) {
          const lData = await lRes.json()
          setOrders(lData.orders || [])
        }
        if (wRes.ok) {
          const wData = await wRes.json()
          setWaLogs(wData.logs || [])
        }
      } catch {}
    }
    void load()
  }, [slug])

  const sendDirect = (targetPhone: string, text: string) => {
    const clean = targetPhone.replace(/[^0-9]/g, '')
    if (!clean) return toast.error('يرجى إدخال رقم هاتف صحيح')
    window.open(`https://wa.me/${clean}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer')
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-black flex items-center gap-2">
          <MessageSquare className="w-5 h-5 text-emerald-600" />
          <span>رسائل واتساب المعمل والأشعة</span>
        </h1>
        <p className="text-xs text-muted-foreground">
          إرسال إشعارات جاهزية النتائج، تذكير بسحب العينات، وإرسال تقارير التحاليل والأشعة مباشرة لمرضى المعمل.
        </p>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 yalla-card p-5 space-y-3">
          <h3 className="text-sm font-black">إرسال رسالة سريعة لمريض</h3>
          <div className="space-y-1">
            <Label className="text-xs font-bold">رقم الهاتف</Label>
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="2010..." className="h-9 text-xs font-mono" dir="ltr" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-bold">نص الرسالة</Label>
            <textarea
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="مرحباً، نتيجة التحليل/الأشعة الخاصة بك جاهزة الآن بالمعمل..."
              className="w-full rounded-xl border border-border bg-background p-3 text-xs"
            />
          </div>
          <Button type="button" onClick={() => sendDirect(phone, message)} className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold gap-1.5 cursor-pointer">
            <Send className="w-3.5 h-3.5" />
            <span>إرسال عبر واتساب</span>
          </Button>
        </div>

        <div className="lg:col-span-7 yalla-card p-5 space-y-3">
          <h3 className="text-sm font-black">طلبات جاهزة لإبلاغ المريض</h3>
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {orders.slice(0, 12).map((ord) => (
              <div key={ord.id} className="p-3 rounded-2xl border border-border flex items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold">{ord.patientName}</span>
                  <span className="text-[11px] text-muted-foreground block">
                    {(ord.tests || []).map((t) => t.testName).join('، ')} • {ord.patientPhone || 'بدون هاتف'}
                  </span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={!ord.patientPhone}
                  onClick={() =>
                    sendDirect(
                      ord.patientPhone || '',
                      `مرحباً ${ord.patientName}، نتائج ${ord.orderType === 'radiology' ? 'الأشعة' : 'التحاليل'} الخاصة بكم (${ord.orderNumber}) جاهزة الآن.`,
                    )
                  }
                  className="h-8 rounded-xl bg-emerald-600 text-white text-xs font-bold gap-1 cursor-pointer"
                >
                  <Send className="w-3 h-3" />
                  <span>إبلاغ</span>
                </Button>
              </div>
            ))}
          </div>

          {waLogs.length > 0 && (
            <div className="pt-4 border-t border-border space-y-2">
              <h4 className="text-xs font-black text-muted-foreground">سجل الإرسال الآلي الأخير</h4>
              {waLogs.slice(0, 5).map((log, i) => (
                <div key={log.id || i} className="flex items-center justify-between text-[11px] py-1 border-b border-border/50 last:border-0">
                  <span className="font-mono">{log.phone || log.to || '-'}</span>
                  <Badge variant="outline" className="text-[10px] gap-1">
                    {log.status === 'sent' ? <CheckCircle2 className="w-3 h-3 text-emerald-600" /> : <Clock className="w-3 h-3" />}
                    {log.status || 'queued'}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
