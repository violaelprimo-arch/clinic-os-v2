'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, FileSignature, MessageCircle, Play, RotateCcw, SkipForward, UserCheck } from 'lucide-react'

interface ReceptionLivePanelProps {
  currentPatient: any | null
  upcoming: any[]
  isProcessing: boolean
  isRtl: boolean
  averageMinutes: number
  showWhatsApp: boolean
  rxEnabled: boolean
  slug: string
  tDynamic: (value: string) => string
  onStart: (patient: any) => void
  onComplete: (patient: any) => void
  onRecall: (patient: any) => void
  onSkip: (patient: any) => void
  onWhatsApp: (patient: any) => void
}

function elapsedMs(patient: any, now: number) {
  if (!patient?.startedAt) return 0
  const started = Date.parse(String(patient.startedAt))
  if (!Number.isFinite(started)) return 0
  const paused = Math.max(0, Number(patient.accumulatedPausedMs || 0))
  return Math.max(0, now - started - paused)
}

function formatClock(ms: number) {
  const total = Math.floor(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

export function patientRecordHref(slug: string, p: any) {
  return `/clinic/${slug}/admin/patients/${encodeURIComponent(p.patientId || p.phone || p.id)}`
}

export function prescriptionHref(slug: string, p: any) {
  return `/clinic/${slug}/admin/prescriptions?appointmentId=${p.id}&patientName=${encodeURIComponent(p.patientName || '')}&patientPhone=${encodeURIComponent(p.phone || '')}&age=${encodeURIComponent(p.age || p.dob || '')}`
}

/** Dark "who is inside now" control panel for the reception desk. */
export function ReceptionLivePanel({
  currentPatient,
  upcoming,
  isProcessing,
  isRtl,
  averageMinutes,
  showWhatsApp,
  rxEnabled,
  slug,
  tDynamic,
  onStart,
  onComplete,
  onRecall,
  onSkip,
  onWhatsApp,
}: ReceptionLivePanelProps) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!currentPatient?.startedAt) return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [currentPatient?.startedAt])

  const next = upcoming[0] || null
  const elapsed = elapsedMs(currentPatient, now)
  const target = Math.max(1, averageMinutes || 15) * 60_000
  const ratio = Math.min(1, elapsed / target)
  const overdue = elapsed > target
  const R = 52
  const C = 2 * Math.PI * R

  const paymentLabel = (p: any) =>
    p.paymentStatus === 'paid'
      ? (isRtl ? 'مدفوع' : 'Paid')
      : (isRtl ? 'لم يُدفع' : 'Unpaid')

  const secondaryBtn =
    'motion-press flex h-11 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.06] text-xs font-bold text-white/90 hover:bg-white/[0.12] disabled:opacity-40'

  return (
    <section
      aria-label={isRtl ? 'جوه الكشف دلوقتي' : 'In the room now'}
      className="motion-enter relative overflow-hidden rounded-[28px] bg-gradient-to-b from-[#0B1E45] to-[#071530] p-5 text-white shadow-xl shadow-[#071530]/25 sm:p-6"
    >
      <div className="pointer-events-none absolute -top-24 end-[-60px] h-64 w-64 rounded-full bg-[#087CF4]/30 blur-3xl" />

      <div className="relative flex items-center justify-between">
        <h2 className="text-sm font-black text-white/90">{isRtl ? 'جوه الكشف دلوقتي' : 'In the room now'}</h2>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-[0.6875rem] font-black text-emerald-300">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 motion-safe:animate-ping" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
          </span>
          {isRtl ? 'لايف' : 'Live'}
        </span>
      </div>

      {currentPatient ? (
        <div key={currentPatient.id} className="motion-enter relative mt-5 flex items-center gap-4">
          <div className="relative h-32 w-32 shrink-0">
            <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
              <circle cx="60" cy="60" r={R} stroke="rgba(255,255,255,0.08)" strokeWidth="9" fill="none" />
              <circle
                cx="60"
                cy="60"
                r={R}
                stroke={overdue ? '#F59E0B' : '#02CFF3'}
                strokeWidth="9"
                strokeLinecap="round"
                fill="none"
                strokeDasharray={C}
                strokeDashoffset={C * (1 - ratio)}
                style={{ transition: 'stroke-dashoffset 1s linear, stroke 300ms ease' }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-mono text-2xl font-black tabular-nums" dir="ltr">{formatClock(elapsed)}</span>
              <span className="text-[0.625rem] font-bold text-white/55">
                {isRtl ? `من ${averageMinutes} د` : `of ${averageMinutes} min`}
              </span>
            </div>
          </div>
          <div className="min-w-0 flex-1 text-start">
            <span className="font-mono text-sm font-black text-[#02CFF3]">#{currentPatient.queue_number}</span>
            <Link
              href={patientRecordHref(slug, currentPatient)}
              className="mt-0.5 block truncate text-xl font-black leading-tight hover:underline"
              title={isRtl ? 'فتح ملف المريض' : 'Open patient record'}
            >
              {currentPatient.patientName}
            </Link>
            <p className="mt-1 truncate text-xs font-semibold text-white/60">
              {tDynamic(currentPatient.serviceName) || (isRtl ? 'كشف' : 'Consultation')}
              {currentPatient.age ? ` • ${currentPatient.age} ${isRtl ? 'سنة' : 'yrs'}` : ''}
              {` • ${paymentLabel(currentPatient)}`}
            </p>
          </div>
        </div>
      ) : (
        <div className="motion-enter relative mt-6 flex flex-col items-center py-4 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/[0.07]">
            <UserCheck className="h-7 w-7 text-white/60" />
          </div>
          <p className="mt-3 text-sm font-black">{isRtl ? 'غرفة الكشف فاضية' : 'The exam room is free'}</p>
          <p className="mt-0.5 text-xs text-white/55">
            {next
              ? (isRtl ? 'جاهزة تستقبل الدور الجاي' : 'Ready for the next patient')
              : (isRtl ? 'مفيش حد في الانتظار' : 'Nobody is waiting')}
          </p>
        </div>
      )}

      <div className="relative mt-5 space-y-2.5">
        {currentPatient && next ? (
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => onStart(next)}
            className="motion-press flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-white text-base font-black text-[#071530] shadow-lg shadow-black/20 hover:bg-white/90 disabled:opacity-50"
          >
            <CheckCircle2 className="h-5 w-5" />
            {isRtl ? `إنهاء ودخول التالي #${next.queue_number}` : `Finish & call next #${next.queue_number}`}
          </button>
        ) : currentPatient ? (
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => onComplete(currentPatient)}
            className="motion-press flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-white text-base font-black text-[#071530] shadow-lg shadow-black/20 hover:bg-white/90 disabled:opacity-50"
          >
            <CheckCircle2 className="h-5 w-5" />
            {isRtl ? 'إنهاء الكشف' : 'Finish consultation'}
          </button>
        ) : next ? (
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => onStart(next)}
            className="motion-press flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#087CF4] to-[#02CFF3] text-base font-black text-white shadow-lg shadow-[#087CF4]/30 hover:brightness-110 disabled:opacity-50"
          >
            <Play className="h-5 w-5" />
            {isRtl ? `دخّل الدور #${next.queue_number}` : `Call in #${next.queue_number}`}
          </button>
        ) : null}

        {currentPatient && (
          <div className="grid grid-cols-3 gap-2">
            <button type="button" disabled={isProcessing} onClick={() => onRecall(currentPatient)} className={secondaryBtn}>
              <RotateCcw className="h-4 w-4" />
              {isRtl ? 'نداء تاني' : 'Recall'}
            </button>
            <button type="button" disabled={isProcessing} onClick={() => onSkip(currentPatient)} className={secondaryBtn}>
              <SkipForward className="h-4 w-4 rtl:rotate-180" />
              {isRtl ? 'تخطي' : 'Skip'}
            </button>
            {next && showWhatsApp && next.phone && !next.phoneHidden ? (
              <button
                type="button"
                onClick={() => onWhatsApp(next)}
                className={`${secondaryBtn} border-emerald-400/25 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25`}
                title={isRtl ? `ابعت للدور #${next.queue_number} إنه قرب` : `Tell #${next.queue_number} their turn is close`}
              >
                <MessageCircle className="h-4 w-4" />
                {isRtl ? 'واتساب' : 'WhatsApp'}
              </button>
            ) : rxEnabled ? (
              <Link href={prescriptionHref(slug, currentPatient)} className={secondaryBtn}>
                <FileSignature className="h-4 w-4" />
                {isRtl ? 'روشتة' : 'Rx'}
              </Link>
            ) : (
              <span />
            )}
          </div>
        )}

        {currentPatient && next && (
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => onComplete(currentPatient)}
            className="w-full py-1 text-center text-[0.6875rem] font-bold text-white/50 underline-offset-4 hover:text-white/80 hover:underline disabled:opacity-40"
          >
            {isRtl ? 'إنهاء الكشف بس من غير ما أدخّل حد' : 'Finish only, without calling the next patient'}
          </button>
        )}
        {currentPatient && rxEnabled && next && showWhatsApp && next.phone && !next.phoneHidden && (
          <Link
            href={prescriptionHref(slug, currentPatient)}
            className="motion-press flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/10 text-xs font-bold text-white/75 hover:bg-white/[0.08]"
          >
            <FileSignature className="h-4 w-4" />
            {isRtl ? 'روشتة للمريض اللي جوه' : 'Prescription for current patient'}
          </Link>
        )}
      </div>

      <div className="relative mt-6">
        <h3 className="mb-2.5 text-xs font-black text-white/60">{isRtl ? 'الدور الجاي' : 'Up next'}</h3>
        {upcoming.length === 0 ? (
          <p className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-5 text-center text-xs font-bold text-white/50">
            {isRtl ? 'قائمة الانتظار فاضية' : 'The queue is empty'}
          </p>
        ) : (
          <ul className="motion-stagger space-y-2">
            {upcoming.map((p, i) => (
              <li key={p.id}>
                <Link
                  href={patientRecordHref(slug, p)}
                  className="motion-lift flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.05] p-3 hover:bg-white/[0.09]"
                >
                  <span
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl font-mono text-base font-black ${
                      i === 0 ? 'bg-amber-400/15 text-amber-300' : 'bg-white/[0.08] text-white/70'
                    }`}
                  >
                    {p.queue_number}
                  </span>
                  <span className="min-w-0 flex-1 text-start">
                    <span className="block truncate text-sm font-black">{p.patientName}</span>
                    <span className="block truncate text-[0.6875rem] font-semibold text-white/50">
                      {tDynamic(p.serviceName) || (isRtl ? 'كشف' : 'Consultation')} • {paymentLabel(p)}
                    </span>
                  </span>
                  {p.priorityNext && (
                    <span className="shrink-0 rounded-full bg-rose-500/15 px-2.5 py-1 text-[0.625rem] font-black text-rose-300">
                      {isRtl ? 'عاجل' : 'Priority'}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

export default ReceptionLivePanel
