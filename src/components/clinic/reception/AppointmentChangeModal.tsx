'use client'

import { useEffect, useState } from 'react'
import { CalendarClock, CalendarX2, Loader2, Phone, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { isQueuedResponse, offlineMutation } from '@/lib/offline/offline-fetch'

type Mode = 'cancel' | 'reschedule'

type DayOption = { date: string; label: string; subLabel: string; selectable: boolean; statusLabel: string }

const ERRORS_AR: Record<string, string> = {
  PHONE_MISMATCH: 'رقم الموبايل مش مطابق لرقم الحجز.',
  APPOINTMENT_CANNOT_BE_CHANGED: 'الكشف ده بدأ أو خلص، ومينفعش يتغير دلوقتي.',
  APPOINTMENT_CANNOT_BE_CANCELLED: 'الكشف ده بدأ أو خلص، ومينفعش يتلغي دلوقتي.',
  RATE_LIMITED: 'محاولات كتير. استنى شوية وجرّب تاني.',
}
const ERRORS_EN: Record<string, string> = {
  PHONE_MISMATCH: 'This mobile number does not match the booking.',
  APPOINTMENT_CANNOT_BE_CHANGED: 'This visit has started or finished and can no longer be changed.',
  APPOINTMENT_CANNOT_BE_CANCELLED: 'This visit has started or finished and can no longer be cancelled.',
  RATE_LIMITED: 'Too many attempts. Please wait and try again.',
}

/**
 * Cancel or move a booking. Used by reception (staff session) and by the
 * patient on the queue-tracking page (confirms with the booking's mobile).
 */
export function AppointmentChangeModal({
  open,
  mode,
  onClose,
  slug,
  appointment,
  actor,
  hideMoney = false,
  isRtl,
  dir,
  onDone,
}: {
  open: boolean
  mode: Mode
  onClose: () => void
  slug: string
  appointment: { id: string; patientName?: string; date?: string; queue_number?: number; paymentStatus?: string; servicePrice?: number } | null
  actor: 'staff' | 'patient'
  /** Staff without the money permission see no amounts. */
  hideMoney?: boolean
  isRtl: boolean
  dir: 'rtl' | 'ltr'
  onDone?: (result: { mode: Mode; appointment?: Record<string, any>; date?: string; queueNumber?: number; refundDueAmount?: number }) => void
}) {
  const [days, setDays] = useState<DayOption[]>([])
  const [paidAmount, setPaidAmount] = useState(0)
  const [loadingDays, setLoadingDays] = useState(false)
  const [selectedDate, setSelectedDate] = useState('')
  const [phone, setPhone] = useState('')
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const apptId = appointment?.id || ''

  useEffect(() => {
    if (!open || !apptId) return
    setSelectedDate('')
    setReason('')
    let cancelled = false
    setLoadingDays(true)
    fetch(`/api/clinic/${encodeURIComponent(slug)}/appointments/self-service?appointmentId=${encodeURIComponent(apptId)}&lang=${isRtl ? 'ar' : 'en'}`, { cache: 'no-store' })
      .then((r) => r.json().catch(() => ({})))
      .then((data) => {
        if (cancelled) return
        setDays(Array.isArray(data?.days) ? data.days : [])
        setPaidAmount(Number(data?.paidAmount) || 0)
      })
      .catch(() => { if (!cancelled) setDays([]) })
      .finally(() => { if (!cancelled) setLoadingDays(false) })
    return () => { cancelled = true }
  }, [open, apptId, slug, isRtl])

  const submit = async () => {
    if (!appointment || submitting) return
    if (mode === 'reschedule' && !selectedDate) {
      toast.error(L('اختار اليوم الجديد الأول', 'Pick the new day first'))
      return
    }
    if (actor === 'patient' && phone.replace(/\D/g, '').length < 8) {
      toast.error(L('اكتب رقم الموبايل اللي حجزت بيه', 'Enter the mobile number you booked with'))
      return
    }
    setSubmitting(true)
    try {
      let res: Response
      if (actor === 'staff') {
        res = await offlineMutation(`/api/clinic/${encodeURIComponent(slug)}/appointments/manage`, {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            mode === 'cancel'
              ? { action: 'cancel', appointmentId: appointment.id, reason: reason.trim() || undefined }
              : { action: 'reschedule', appointmentId: appointment.id, newDate: selectedDate },
          ),
        }, {
          kind: mode === 'cancel' ? 'cancel-appointment' : 'reschedule',
          labelAr: mode === 'cancel' ? `إلغاء كشف ${appointment.patientName || ''}` : `تغيير ميعاد ${appointment.patientName || ''}`,
          labelEn: mode === 'cancel' ? `Cancel ${appointment.patientName || ''}` : `Reschedule ${appointment.patientName || ''}`,
        })
      } else {
        res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/appointments/self-service`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: mode,
            appointmentId: appointment.id,
            phone,
            newDate: mode === 'reschedule' ? selectedDate : undefined,
            reason: reason.trim() || undefined,
          }),
        })
      }
      if (isQueuedResponse(res)) {
        toast.info(L('اتسجل على الجهاز وهيترفع أول ما النت يرجع', 'Saved on this device; it will upload when the internet is back'))
        onClose()
        return
      }
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data?.success === false) {
        const code = String(data?.error || '')
        const msg = (isRtl ? ERRORS_AR : ERRORS_EN)[code] || (isRtl && /[\u0600-\u06FF]/.test(code) ? code : L('معرفناش نكمّل الطلب. جرّب تاني.', 'We could not complete the request. Please try again.'))
        toast.error(msg)
        return
      }
      if (mode === 'cancel') {
        const refund = Number(data?.refundDueAmount ?? data?.appointment?.refundDueAmount ?? 0)
        toast.success(
          refund > 0 && hideMoney
            ? L('الكشف اتلغى. رجّع للمريض المبلغ المدفوع', 'Visit cancelled. Refund the patient the amount paid')
            : refund > 0
            ? L(`الكشف اتلغى. ${actor === 'patient' ? 'الاستقبال هيتواصل معاك علشان يرجعلك' : 'رجّع للمريض'} ${refund} ج.م`, `Visit cancelled. ${actor === 'patient' ? 'Reception will contact you to refund' : 'Refund the patient'} ${refund} EGP`)
            : L('الكشف اتلغى', 'Visit cancelled'),
        )
        onDone?.({ mode, appointment: data?.appointment, refundDueAmount: refund })
      } else {
        const queueNumber = Number(data?.queueNumber ?? data?.appointment?.queue_number) || undefined
        toast.success(L(`الميعاد اتغيّر ليوم ${selectedDate}${queueNumber ? ` ودورك الجديد #${queueNumber}` : ''}`, `Moved to ${selectedDate}${queueNumber ? `, new turn #${queueNumber}` : ''}`))
        onDone?.({ mode, appointment: data?.appointment, date: selectedDate, queueNumber })
      }
      onClose()
    } catch {
      toast.error(L('مفيش اتصال. جرّب تاني.', 'No connection. Please try again.'))
    } finally {
      setSubmitting(false)
    }
  }

  const isCancel = mode === 'cancel'
  return (
    <Modal open={open} onClose={onClose} size="sm" mobile="sheet" dir={dir} tone={isCancel ? 'danger' : 'brand'}>
      <ModalHeader
        icon={isCancel ? <CalendarX2 /> : <CalendarClock />}
        title={isCancel ? L('إلغاء الكشف', 'Cancel the visit') : L('تغيير ميعاد الكشف', 'Change the visit day')}
        description={
          appointment
            ? `${appointment.patientName || ''}${appointment.queue_number ? ` • ${L('دور', 'Turn')} #${appointment.queue_number}` : ''}${appointment.date ? ` • ${appointment.date}` : ''}`
            : undefined
        }
      />
      <ModalBody className="space-y-4">
        {paidAmount > 0 && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs font-bold text-amber-800 dark:text-amber-200">
            <Wallet className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {isCancel
                ? actor === 'patient'
                  ? L(`إنت دافع ${paidAmount} ج.م. بعد الإلغاء الاستقبال هيوصله تنبيه ويرجعلك فلوسك.`, `You paid ${paidAmount} EGP. Reception is notified and will refund you after the cancellation.`)
                  : hideMoney
                  ? L('المريض دافع. بعد الإلغاء هيظهر عنده زر "رجّع الفلوس".', 'The patient has paid. After cancelling, a "Refund" button appears on the row.')
                  : L(`المريض دافع ${paidAmount} ج.م. بعد الإلغاء هيظهر عنده زر "رجّع الفلوس".`, `The patient paid ${paidAmount} EGP. After cancelling, a "Refund" button appears on the row.`)
                : hideMoney
                ? L('المبلغ المدفوع بيتنقل مع الحجز لليوم الجديد.', 'The amount paid moves with the booking.')
                : L(`المدفوع (${paidAmount} ج.م) بيتنقل مع الحجز لليوم الجديد.`, `The amount paid (${paidAmount} EGP) moves with the booking.`)}
            </span>
          </div>
        )}

        {!isCancel && (
          <div className="space-y-2">
            <p className="text-xs font-black text-foreground">{L('اختار اليوم الجديد', 'Pick the new day')}</p>
            {loadingDays ? (
              <div className="flex items-center gap-2 py-6 text-xs font-bold text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> {L('بنجيب الأيام المتاحة...', 'Loading open days...')}
              </div>
            ) : days.length === 0 ? (
              <p className="rounded-xl bg-secondary/60 p-3 text-xs font-bold text-muted-foreground">{L('مفيش أيام متاحة دلوقتي.', 'No open days right now.')}</p>
            ) : (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {days.map((d) => {
                  const active = selectedDate === d.date
                  return (
                    <button
                      key={d.date}
                      type="button"
                      disabled={!d.selectable}
                      onClick={() => setSelectedDate(d.date)}
                      className={`motion-press flex flex-col items-center rounded-2xl border px-2 py-2.5 text-center transition-all ${
                        active
                          ? 'border-primary bg-primary text-white shadow-md shadow-primary/30'
                          : d.selectable
                          ? 'border-border bg-card hover:border-primary/50 hover:bg-primary/5'
                          : 'cursor-not-allowed border-dashed border-border/70 bg-secondary/40 opacity-60'
                      }`}
                    >
                      <span className="text-xs font-black">{d.label}</span>
                      <span className={`text-[0.625rem] font-bold ${active ? 'text-white/85' : 'text-muted-foreground'}`}>{d.subLabel}</span>
                      {!d.selectable && <span className="mt-0.5 text-[0.5625rem] font-bold text-muted-foreground">{d.date === appointment?.date ? L('الحالي', 'Current') : d.statusLabel}</span>}
                    </button>
                  )
                })}
              </div>
            )}
            <p className="text-[0.6875rem] font-bold text-muted-foreground">{L('هيتحجزلك دور جديد في اليوم اللي تختاره.', 'A new turn number is given on the new day.')}</p>
          </div>
        )}

        {isCancel && (
          <label className="block space-y-1.5">
            <span className="text-xs font-black text-foreground">{L('سبب الإلغاء (اختياري)', 'Reason (optional)')}</span>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={200}
              className="h-11 w-full rounded-2xl border border-border bg-background px-3 text-sm font-bold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              placeholder={L('مثال: ظرف طارئ', 'e.g. emergency')}
            />
          </label>
        )}

        {actor === 'patient' && (
          <label className="block space-y-1.5">
            <span className="flex items-center gap-1.5 text-xs font-black text-foreground">
              <Phone className="h-3.5 w-3.5" /> {L('رقم الموبايل اللي حجزت بيه (للتأكيد)', 'Mobile number you booked with (to confirm)')}
            </span>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              inputMode="tel"
              dir="ltr"
              autoComplete="tel"
              className="h-11 w-full rounded-2xl border border-border bg-background px-3 text-sm font-bold tabular-nums focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              placeholder="01xxxxxxxxx"
            />
          </label>
        )}
      </ModalBody>
      <ModalFooter align="between">
        <button type="button" onClick={onClose} className="h-11 rounded-2xl px-4 text-sm font-black text-muted-foreground hover:bg-secondary">
          {L('رجوع', 'Back')}
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={submitting || (!isCancel && !selectedDate)}
          className={`motion-press inline-flex h-11 items-center gap-2 rounded-2xl px-5 text-sm font-black text-white shadow-md disabled:opacity-50 ${
            isCancel ? 'bg-rose-600 shadow-rose-600/25 hover:bg-rose-700' : 'bg-primary shadow-primary/30 hover:brightness-110'
          }`}
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          {isCancel ? L('أيوه، الغي الكشف', 'Yes, cancel') : L('تأكيد الميعاد الجديد', 'Confirm new day')}
        </button>
      </ModalFooter>
    </Modal>
  )
}
