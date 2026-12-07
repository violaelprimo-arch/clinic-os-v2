'use client'

import React, { use, useEffect, useState } from 'react'
import { Tv, ExternalLink, Megaphone, SkipForward, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { publishClinicQueueSignal } from '@/lib/queueSync'
import type { LabOrder } from '@/lib/clinic-erp'

export default function LabWaitingTvPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const [orders, setOrders] = useState<LabOrder[]>([])
  const [refreshKey, setRefreshKey] = useState(0)

  const loadOrders = async () => {
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store' })
      if (res.ok) {
        const data = await res.json()
        const today = data.summary?.todayDate
        const list = (data.orders || []) as LabOrder[]
        setOrders(today ? list.filter((o) => o.orderDate === today) : list)
      }
    } catch {}
  }

  useEffect(() => {
    void loadOrders()
  }, [slug])

  const currentInRoom = orders.find((o) => o.status === 'sample_collected') || null
  const nextWaiting = orders
    .filter((o) => o.status === 'requested' || o.status === 'awaiting_sample')
    .sort((a, b) => Number(a.labQueueNumber || 9999) - Number(b.labQueueNumber || 9999))[0]

  const triggerQueueAction = async (orderId: string, queueAction: 'call' | 'recall') => {
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'queue_action', orderId, queueAction }),
      })
      const data = await res.json()
      if (!res.ok) return toast.error(data.error || 'تعذر تنفيذ النداء')
      publishClinicQueueSignal(slug)
      toast.success(queueAction === 'recall' ? 'تمت إعادة النداء على شاشة الانتظار' : 'تم نداء المريض التالي على شاشة الانتظار')
      await loadOrders()
    } catch {
      toast.error('تعذر الاتصال بشاشة الانتظار')
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <Tv className="w-5 h-5 text-teal-600" />
            <span>شاشة الانتظار المزدوجة (العيادة + المعمل والأشعة)</span>
          </h1>
          <p className="text-xs text-muted-foreground">
            مربوطة لحظياً مع شاشة انتظار العيادة وتنادي بالصوت على مريض غرفة الكشف ومريض التحليل والأشعة معاً.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {currentInRoom && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => triggerQueueAction(currentInRoom.id, 'recall')}
              className="rounded-xl text-xs font-bold border-teal-500/40 text-teal-700 gap-1.5 cursor-pointer"
            >
              <Megaphone className="w-3.5 h-3.5" />
              <span>إعادة نداء #{currentInRoom.labQueueNumber}</span>
            </Button>
          )}
          {nextWaiting && (
            <Button
              type="button"
              size="sm"
              onClick={() => triggerQueueAction(nextWaiting.id, 'call')}
              className="rounded-xl text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white gap-1.5 cursor-pointer"
            >
              <SkipForward className="w-3.5 h-3.5" />
              <span>نداء التالي #{nextWaiting.labQueueNumber}</span>
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setRefreshKey((k) => k + 1)}
            className="rounded-xl text-xs font-bold gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>تحديث المعاينة</span>
          </Button>
          <a href={`/clinic/${slug}/tv`} target="_blank" rel="noopener noreferrer">
            <Button type="button" size="sm" className="rounded-xl text-xs font-bold gap-1.5 cursor-pointer">
              <span>فتح ملء الشاشة</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Button>
          </a>
        </div>
      </div>

      <div className="rounded-3xl overflow-hidden border border-border bg-slate-950 shadow-lg aspect-video w-full">
        <iframe
          key={refreshKey}
          src={`/clinic/${slug}/tv`}
          title="شاشة الانتظار المزدوجة"
          className="w-full h-full border-0"
        />
      </div>
    </div>
  )
}
