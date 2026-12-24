'use client'

import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { BellRing, Check, SkipForward, Loader2 } from 'lucide-react'
import { offlineMutation, isQueuedResponse } from '@/lib/offline/offline-fetch'
import { appointmentFee } from '@/lib/payment-gate'
import { serverMessage } from '@/lib/utils'

type Method = 'cash' | 'instapay' | 'wallet' | 'card'

const METHODS: Array<{ key: Method; ar: string; en: string }> = [
  { key: 'cash', ar: 'كاش', en: 'Cash' },
  { key: 'instapay', ar: 'إنستاباي', en: 'InstaPay' },
  { key: 'wallet', ar: 'محفظة', en: 'Wallet' },
  { key: 'card', ar: 'فيزا', en: 'Card' },
]

type Props = {
  slug: string
  requests: any[]
  isRtl: boolean
  currencyLabel: string
  /** The clinic's plan takes cash only. */
  cashOnly?: boolean
  onPatched: (appointmentId: string, patch: Record<string, any>, serverTime?: string) => void
}

/**
 * Reception tab for the doctor's "did this patient pay?" requests.
 * Paid: records the payment (same path as «تحصيل») and the patient goes in if
 * the room is free. Not paid: the patient's turn is skipped.
 */
export function PaymentCheckRequests({ slug, requests, isRtl, currencyLabel, cashOnly = false, onPatched }: Props) {
  const [busyId, setBusyId] = useState<string | null>(null)
  const [methods, setMethods] = useState<Record<string, Method>>({})
  const announcedRef = useRef<Set<string>>(new Set())

  // Announce each new request once (sound comes from the toast/notification center).
  useEffect(() => {
    for (const r of requests) {
      const key = `${r.id}:${r.paymentCheck?.requestedAt || ''}`
      if (announcedRef.current.has(key)) continue
      announcedRef.current.add(key)
      const requestedAt = Date.parse(String(r.paymentCheck?.requestedAt || ''))
      if (Number.isFinite(requestedAt) && Date.now() - requestedAt < 3 * 60_000) {
        toast.warning(
          isRtl
            ? `الدكتور عاوز يدخّل #${r.queue_number} ${r.patientName}: دفع ولا لأ؟`
            : `The doctor wants to call #${r.queue_number} ${r.patientName}: paid or not?`,
          { id: `pay-check-${key}`, duration: 9000 },
        )
      }
    }
  }, [requests, isRtl])

  if (requests.length === 0) return null

  const answer = async (appt: any, value: 'paid' | 'unpaid') => {
    if (busyId) return
    setBusyId(appt.id)
    try {
      if (value === 'paid') {
        const method = methods[appt.id] || 'cash'
        const payRes = await offlineMutation(`/api/clinic/${encodeURIComponent(slug)}/payments/confirm`, {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ appointmentId: appt.id, paymentMethod: method }),
        }, {
          kind: 'payment',
          labelAr: `تأكيد دفع ${appt.patientName || ''}`.trim(),
          labelEn: `Payment for ${appt.patientName || ''}`.trim(),
        })
        if (isQueuedResponse(payRes)) {
          onPatched(appt.id, { paymentStatus: 'paid', paymentMethod: method })
          toast.info(isRtl ? 'الدفع اتسجل على الجهاز. أول ما النت يرجع أكّد للدكتور من هنا تاني.' : 'Payment saved on this device. Confirm to the doctor again once online.')
          return
        }
        const payData = await payRes.json().catch(() => ({}))
        if (!payRes.ok || !payData.success) throw new Error(serverMessage(payData.error, isRtl) || 'PAYMENT_CONFIRM_FAILED')
        if (payData.appointment) onPatched(appt.id, payData.appointment, payData.serverTime)
      }

      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/appointments/manage`, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentId: appt.id, action: 'payment_check', answer: value }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) throw new Error(serverMessage(data.error, isRtl) || 'PAYMENT_CHECK_FAILED')
      if (data.appointment) onPatched(appt.id, data.appointment, data.serverTime)
      if (value === 'paid') {
        toast.success(
          data.calledIn
            ? (isRtl ? `اتسجل الدفع و«${appt.patientName}» دخل الكشف` : `Payment recorded; "${appt.patientName}" went in`)
            : (isRtl ? `اتسجل الدفع. الدكتور يقدر يدخّل «${appt.patientName}» دلوقتي` : `Payment recorded; the doctor can call "${appt.patientName}" now`),
        )
      } else {
        toast.success(isRtl ? `«${appt.patientName}» اتخطّى دوره لحد ما يدفع` : `"${appt.patientName}" was skipped until they pay`)
      }
    } catch (err) {
      const msg = err instanceof Error && !/_FAILED$/.test(err.message) ? err.message : ''
      toast.error(msg || (isRtl ? 'مقدرناش نسجّل الرد، حاول تاني' : 'Could not save the answer, try again'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section
      className="motion-enter rounded-[24px] border border-amber-300/80 bg-amber-50/80 p-4 shadow-sm dark:border-amber-500/30 dark:bg-amber-500/10"
      aria-label={isRtl ? 'طلبات تأكيد الدفع من الدكتور' : 'Payment checks from the doctor'}
    >
      <div className="mb-3 flex items-center gap-2">
        <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500 text-white">
          <BellRing className="h-4.5 w-4.5" aria-hidden="true" />
          <span className="absolute -top-1 -end-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[0.625rem] font-black">{requests.length}</span>
        </span>
        <div className="min-w-0">
          <h3 className="text-sm font-black text-amber-950 dark:text-amber-100">
            {isRtl ? 'الدكتور بيسأل: المريض ده دفع؟' : 'The doctor asks: did this patient pay?'}
          </h3>
          <p className="text-[0.6875rem] font-semibold text-amber-800/80 dark:text-amber-200/80">
            {isRtl ? 'لو دفع هيدخل الكشف على طول، ولو مدفعش هيتخطّى دوره.' : 'Paid: they go in right away. Not paid: their turn is skipped.'}
          </p>
        </div>
      </div>

      <ul className="space-y-2">
        {requests.map((r) => {
          const busy = busyId === r.id
          const method = methods[r.id] || 'cash'
          return (
            <li key={r.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-card px-3 py-2.5 dark:border-amber-500/20">
              <span className="flex h-9 min-w-9 items-center justify-center rounded-xl bg-[#087CF4]/10 px-2 text-sm font-black text-[#087CF4]">#{r.queue_number}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-black text-foreground">{r.patientName}</p>
                <p className="text-[0.6875rem] font-semibold text-muted-foreground">
                  {r.serviceName || (isRtl ? 'كشف' : 'Visit')} · {appointmentFee(r)} {currencyLabel}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label={isRtl ? 'طريقة الدفع' : 'Payment method'}>
                {METHODS.filter((m) => !cashOnly || m.key === 'cash').map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    role="radio"
                    aria-checked={method === m.key}
                    onClick={() => setMethods((prev) => ({ ...prev, [r.id]: m.key }))}
                    className={`h-8 rounded-lg px-2.5 text-[0.6875rem] font-black transition-colors ${
                      method === m.key ? 'bg-foreground text-background' : 'bg-secondary text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {isRtl ? m.ar : m.en}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={Boolean(busyId)}
                  onClick={() => void answer(r, 'paid')}
                  data-primary
                  className="motion-press inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-black text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  {isRtl ? 'دفع' : 'Paid'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyId)}
                  onClick={() => void answer(r, 'unpaid')}
                  className="motion-press inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-300 bg-card px-3.5 text-xs font-black text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-500/40 dark:hover:bg-rose-500/10"
                >
                  <SkipForward className="h-4 w-4" />
                  {isRtl ? 'مدفعش' : 'Not paid'}
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
