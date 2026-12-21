'use client'

import React, { use, useEffect, useState } from 'react'
import {
  Tv,
  ExternalLink,
  Megaphone,
  SkipForward,
  RefreshCw,
  Stethoscope,
  Microscope,
  Users,
  Activity,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { publishClinicQueueSignal, subscribeClinicQueueSignal } from '@/lib/queueSync'
import { MotionStagger, MotionStaggerItem } from '@/components/common/MotionShell'
import { getLabDisplayPatientName, isLabOrderWaitingInQueue, type LabOrder } from '@/lib/clinic-erp'
import { loadClinicProfile } from '@/lib/clinic-profile-client'

export default function LabWaitingTvPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const [orders, setOrders] = useState<LabOrder[]>([])
  const [clinic, setClinic] = useState<any>(null)
  const [clinicQueue, setClinicQueue] = useState<{
    currentPatient: any | null
    waitingCount: number
  }>({ currentPatient: null, waitingCount: 0 })
  const [refreshKey, setRefreshKey] = useState(0)

  const loadAll = async () => {
    try {
      const [labRes, qRes, prof] = await Promise.all([
        fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store' }),
        fetch(`/api/clinic/${encodeURIComponent(slug)}/queue?tvOnly=1`, { cache: 'no-store' }).catch(() => null),
        loadClinicProfile(slug).catch(() => null),
      ])
      if (prof) setClinic(prof)
      if (labRes.ok) {
        const data = await labRes.json()
        const today = data.summary?.todayDate
        const list = (data.orders || []) as LabOrder[]
        setOrders(today ? list.filter((o) => o.orderDate === today) : list)
      }
      if (qRes && qRes.ok) {
        const qData = await qRes.json().catch(() => ({}))
        const tvQ = qData?.tvQueue || qData
        setClinicQueue({
          currentPatient: tvQ?.currentPatient || null,
          waitingCount: Number(tvQ?.totalWaiting ?? (Array.isArray(tvQ?.nextWaitingPatients) ? tvQ.nextWaitingPatients.length : 0)),
        })
      }
    } catch {}
  }

  useEffect(() => {
    void loadAll()
    const unsub = subscribeClinicQueueSignal(slug, () => {
      void loadAll()
    })
    const timer = setInterval(() => {
      void loadAll()
    }, 10000)
    return () => {
      unsub()
      clearInterval(timer)
    }
  }, [slug])

  const currentInRoom = orders.find((o) => o.status === 'sample_collected') || null
  const waitingLabOrders = orders
    .filter((o) => isLabOrderWaitingInQueue(o))
    .sort((a, b) => Number(a.labQueueNumber || 9999) - Number(b.labQueueNumber || 9999))
  const nextWaiting = waitingLabOrders[0] || null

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
      toast.success(
        queueAction === 'recall'
          ? 'تمت إعادة النداء على شاشة الانتظار'
          : 'تم نداء المريض التالي على شاشة الانتظار',
      )
      await loadAll()
    } catch {
      toast.error('تعذر الاتصال بشاشة الانتظار')
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <Tv className="w-5 h-5 text-primary" />
            <span>شاشة الانتظار المزدوجة (العيادة + المعمل والأشعة)</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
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
              className="rounded-xl text-xs font-bold border-primary/40 text-primary gap-1.5 cursor-pointer"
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
              className="rounded-xl text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground gap-1.5 cursor-pointer shadow-sm"
            >
              <SkipForward className="w-3.5 h-3.5" />
              <span>نداء التالي #{nextWaiting.labQueueNumber}</span>
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setRefreshKey((k) => k + 1)
              void loadAll()
            }}
            className="rounded-xl text-xs font-bold gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>تحديث المعاينة</span>
          </Button>
          <a href={`/clinic/${slug}/tv?mode=dual`} target="_blank" rel="noopener noreferrer">
            <Button type="button" size="sm" className="rounded-xl text-xs font-bold gap-1.5 cursor-pointer shadow-sm">
              <span>فتح ملء الشاشة</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Button>
          </a>
        </div>
      </div>

      {/* Live Dual Sync Status Bar */}
      <MotionStagger className="grid sm:grid-cols-2 gap-4">
        <MotionStaggerItem className="yalla-card p-4 border-primary/20 bg-primary/5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <Stethoscope className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-xs font-black text-foreground">غرفة الكشف الطبي (العيادة)</p>
                <span className="inline-flex items-center gap-1 text-[0.625rem] font-bold text-emerald-600 dark:text-emerald-400">
                  <Activity className="w-3 h-3 animate-pulse" />
                  مباشر
                </span>
              </div>
              <p className="text-xs text-muted-foreground truncate mt-0.5">
                {clinicQueue.currentPatient
                  ? `الدور الحالي: #${clinicQueue.currentPatient.queueNumber || clinicQueue.currentPatient.turn || ''} — ${clinicQueue.currentPatient.patientName || ''}`
                  : 'لا يوجد مريض داخل غرفة الكشف حالياً'}
              </p>
            </div>
          </div>
          <Badge variant="outline" className="shrink-0 font-bold text-[0.6875rem] gap-1">
            <Users className="w-3 h-3" />
            {clinicQueue.waitingCount} بالانتظار
          </Badge>
        </MotionStaggerItem>

        <MotionStaggerItem className="yalla-card p-4 border-primary/20 bg-card flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <Microscope className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-xs font-black text-foreground">غرفة المعمل والأشعة</p>
                <span className="inline-flex items-center gap-1 text-[0.625rem] font-bold text-primary">
                  <Activity className="w-3 h-3 animate-pulse" />
                  متصل
                </span>
              </div>
              <p className="text-xs text-muted-foreground truncate mt-0.5">
                {currentInRoom
                  ? `الدور الحالي: #${currentInRoom.labQueueNumber} — ${getLabDisplayPatientName(currentInRoom, clinic?.labPermissions)}`
                  : 'المعمل جاهز لاستقبال الدور التالي'}
              </p>
            </div>
          </div>
          <Badge variant="outline" className="shrink-0 font-bold text-[0.6875rem] gap-1">
            <Users className="w-3 h-3" />
            {waitingLabOrders.length} بالانتظار
          </Badge>
        </MotionStaggerItem>
      </MotionStagger>

      <div className="rounded-3xl overflow-hidden border border-border bg-slate-950 shadow-xl aspect-video w-full">
        <iframe
          key={refreshKey}
          src={`/clinic/${slug}/tv?mode=dual`}
          title="شاشة الانتظار المزدوجة"
          className="w-full h-full border-0"
        />
      </div>
    </div>
  )
}
