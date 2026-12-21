'use client'

import { useCallback, useEffect, useState } from 'react'
import { CalendarCheck2, CalendarOff, Loader2, Lock, LockOpen, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { confirmDialog } from '@/components/ui/confirm-dialog'

/**
 * "إغلاق الحجز اليوم": stop new bookings for the selected day (patients are
 * offered the next open day), and reopen it if pressed by mistake.
 * Also shows when the cash drawer was already closed for the day.
 */
export function DayControlBar({
  slug,
  branchId,
  date,
  isRtl,
  refreshKey,
  showShiftButton,
  onOpenShiftClosing,
}: {
  slug: string
  branchId: string
  date: string
  isRtl: boolean
  refreshKey?: number
  showShiftButton?: boolean
  onOpenShiftClosing?: () => void
}) {
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const [state, setState] = useState<{ bookingClosed: boolean; shiftClosed: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/clinic/${encodeURIComponent(slug)}/day-control?date=${encodeURIComponent(date)}&branchId=${encodeURIComponent(branchId || 'all')}`,
        { cache: 'no-store', credentials: 'same-origin' },
      )
      const data = await res.json().catch(() => ({}))
      if (res.ok && data?.success) setState({ bookingClosed: Boolean(data.bookingClosed), shiftClosed: Boolean(data.shiftClosed) })
    } catch {
      // Offline: keep the last known state.
    }
  }, [slug, date, branchId])

  useEffect(() => { void load() }, [load, refreshKey])

  const toggle = async () => {
    if (busy || !state) return
    const closing = !state.bookingClosed
    if (closing) {
      const ok = await confirmDialog({
        title: L('إغلاق الحجز اليوم؟', 'Stop bookings for today?'),
        description: L(
          'مفيش حجوزات جديدة هتدخل على اليوم ده، لا أونلاين ولا من الاستقبال. المريض اللي هيحجز هيتحجزله في اليوم اللي بعده. المرضى المحجوزين بالفعل مش هيتأثروا.',
          'No new bookings will be added for this day, online or at reception. New patients are booked on the next open day. Existing bookings are not affected.',
        ),
        confirmLabel: L('أيوه، اقفل الحجز', 'Yes, stop bookings'),
        tone: 'warning',
      })
      if (!ok) return
    }
    setBusy(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/day-control`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: closing ? 'close_booking' : 'reopen_booking', date, branchId: branchId || 'all' }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.success) throw new Error(String(data?.error || 'FAILED'))
      setState((s) => ({ shiftClosed: Boolean(s?.shiftClosed), bookingClosed: closing }))
      toast.success(closing ? L('الحجز اتقفل لليوم ده. الحجوزات الجديدة هتروح لليوم اللي بعده.', 'Bookings stopped for this day. New bookings go to the next day.') : L('الحجز اتفتح تاني', 'Bookings reopened'))
    } catch {
      toast.error(L('معرفناش نغيّر حالة الحجز. جرّب تاني.', 'Could not change booking status. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  const closed = Boolean(state?.bookingClosed)
  return (
    <div className="flex flex-wrap items-center gap-2">
      {state?.shiftClosed && (
        <span className="inline-flex h-10 items-center gap-1.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-3 text-xs font-black text-emerald-700 dark:text-emerald-300">
          <Wallet className="h-4 w-4" /> {L('الخزينة اتقفلت', 'Drawer closed')}
        </span>
      )}
      <button
        type="button"
        onClick={toggle}
        disabled={busy || !state}
        aria-pressed={closed}
        className={`motion-press inline-flex h-10 items-center gap-1.5 rounded-2xl border px-3.5 text-xs font-black transition-colors disabled:opacity-50 ${
          closed
            ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 hover:bg-rose-500/15 dark:text-rose-300'
            : 'border-border bg-card text-foreground hover:border-amber-500/50 hover:bg-amber-500/10'
        }`}
        title={closed ? L('اضغط لفتح الحجز تاني', 'Press to reopen bookings') : undefined}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : closed ? <CalendarOff className="h-4 w-4" /> : <CalendarCheck2 className="h-4 w-4 text-amber-600" />}
        {closed ? L('الحجز مقفول النهارده', 'Booking closed') : L('إغلاق الحجز اليوم', 'Stop bookings today')}
        {closed ? <LockOpen className="h-3.5 w-3.5 opacity-70" /> : <Lock className="h-3.5 w-3.5 opacity-50" />}
      </button>
      {showShiftButton && onOpenShiftClosing && (
        <button
          type="button"
          onClick={onOpenShiftClosing}
          className="motion-press inline-flex h-10 items-center gap-1.5 rounded-2xl border border-border bg-card px-3.5 text-xs font-black text-foreground hover:bg-secondary"
        >
          <Wallet className="h-4 w-4 text-primary" /> {L('تقفيل الخزينة', 'Close cash drawer')}
        </button>
      )}
    </div>
  )
}
