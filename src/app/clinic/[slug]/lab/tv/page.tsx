'use client'

import React, { use, useEffect, useState } from 'react'
import { ExternalLink, Megaphone, Microscope, RefreshCw, RotateCcw, Stethoscope, Tv } from 'lucide-react'
import { toast } from 'sonner'
import { publishClinicQueueSignal, subscribeClinicQueueSignal } from '@/lib/queueSync'
import { LabHeader, LabPill, labButton, useLabText } from '@/components/clinic/lab/LabKit'
import { getLabDisplayPatientName, isLabOrderWaitingInQueue, type LabOrder } from '@/lib/clinic-erp'
import { loadClinicProfile } from '@/lib/clinic-profile-client'

export default function LabWaitingTvPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const { L } = useLabText()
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

  const rooms = [
    {
      icon: Stethoscope,
      name: L('غرفة الكشف', 'Exam room'),
      number: clinicQueue.currentPatient?.queueNumber || clinicQueue.currentPatient?.turn,
      patient: clinicQueue.currentPatient?.patientName,
      waiting: clinicQueue.waitingCount,
    },
    {
      icon: Microscope,
      name: L('المعمل والأشعة', 'Lab and radiology'),
      number: currentInRoom?.labQueueNumber,
      patient: currentInRoom && getLabDisplayPatientName(currentInRoom, clinic?.labPermissions),
      waiting: waitingLabOrders.length,
    },
  ]

  return (
    <div className="space-y-5">
      <LabHeader icon={Tv} title={L('شاشة نداء المعمل', 'Lab call screen')} hint={L('شاشة واحدة بتنادي على مرضى الكشف والمعمل مع بعض.', 'One screen that calls both exam and lab patients.')}>
        <button type="button" onClick={() => { setRefreshKey((k) => k + 1); void loadAll() }} className={labButton.outline}><RefreshCw className="h-4 w-4" />{L('تحديث', 'Refresh')}</button>
        {currentInRoom && <button type="button" onClick={() => void triggerQueueAction(currentInRoom.id, 'recall')} className={labButton.outline}><RotateCcw className="h-4 w-4" />{L(`نداء تاني ${currentInRoom.labQueueNumber}`, `Recall ${currentInRoom.labQueueNumber}`)}</button>}
        {nextWaiting && <button type="button" onClick={() => void triggerQueueAction(nextWaiting.id, 'call')} className={labButton.primary}><Megaphone className="h-4 w-4" />{L(`نادي رقم ${nextWaiting.labQueueNumber}`, `Call ${nextWaiting.labQueueNumber}`)}</button>}
        <a href={`/clinic/${slug}/tv?mode=dual`} target="_blank" rel="noopener noreferrer" className={labButton.dark}><ExternalLink className="h-4 w-4" />{L('ملء الشاشة', 'Full screen')}</a>
      </LabHeader>

      <div className="grid gap-4 sm:grid-cols-2">
        {rooms.map((r) => (
          <div key={r.name} className="flex items-center gap-4 rounded-3xl border border-border/70 bg-card p-4 shadow-sm sm:p-5">
            <span className={`grid h-14 w-14 shrink-0 place-items-center rounded-2xl text-xl font-black tabular-nums ${r.number ? 'bg-primary text-primary-foreground' : 'bg-primary/10 text-primary'}`}>{r.number || <r.icon className="h-6 w-6" />}</span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-muted-foreground">{r.name}</p>
              <p className="truncate text-base font-black">{r.patient || L('فاضية دلوقتي', 'Free now')}</p>
            </div>
            <LabPill className="bg-secondary text-foreground">{L(`${r.waiting} مستني`, `${r.waiting} waiting`)}</LabPill>
          </div>
        ))}
      </div>

      <div className="aspect-video w-full overflow-hidden rounded-[28px] border border-border bg-[#071530] shadow-lg">
        <iframe key={refreshKey} src={`/clinic/${slug}/tv?mode=dual`} title={L('معاينة شاشة النداء', 'Call screen preview')} className="h-full w-full border-0" />
      </div>
    </div>
  )
}
