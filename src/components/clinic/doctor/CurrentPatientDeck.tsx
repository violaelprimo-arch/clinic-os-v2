'use client'

import React, { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowRightCircle,
  BellRing,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Hash,
  Pause,
  Phone,
  Play,
  SkipForward,
  Stethoscope,
  Timer,
  User,
  UserCheck,
  UserX,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/context/LanguageContext'
import { Badge } from '@/components/ui/badge'
import { computeActiveExamElapsedMs, formatExamElapsedClock } from '@/lib/examTimer'
import type { QueueTransitionAction } from '@/lib/server/queue-transition'

export interface CurrentPatientDeckProps {
  slug: string
  patient: any | null
  nextWaitingPatient: any | null
  lastVisitDate?: string | null
  hasOtherInProgress: boolean
  isBusy: boolean
  onTransition: (appointmentId: string, action: QueueTransitionAction) => Promise<void>
  onCallNext: () => Promise<void>
  onCompleteAndCallNext: () => Promise<void>
  /** Jump to a clinical tab, e.g. to edit allergies or vitals. */
  onOpenClinicalTab?: (tab: 'exam' | 'vitals') => void
}

export function CurrentPatientDeck({
  slug,
  patient,
  nextWaitingPatient,
  lastVisitDate,
  hasOtherInProgress,
  isBusy,
  onTransition,
  onCallNext,
  onCompleteAndCallNext,
  onOpenClinicalTab,
}: CurrentPatientDeckProps) {
  const { isRtl, tDynamic } = useLanguage()
  const [tickNowMs, setTickNowMs] = useState(() => Date.now())

  const status = String(patient?.status || 'waiting')
  const isExamActive = status === 'in_progress' || status === 'examining'
  const isExamPaused = status === 'paused'

  useEffect(() => {
    if (!isExamActive) return
    const interval = window.setInterval(() => {
      setTickNowMs(Date.now())
    }, 1000)
    return () => window.clearInterval(interval)
  }, [isExamActive, patient?.id])

  const elapsedMs = patient
    ? computeActiveExamElapsedMs(
        {
          status,
          startedAt: patient.startedAt,
          pausedAt: patient.pausedAt,
          accumulatedPausedMs: patient.accumulatedPausedMs,
        },
        tickNowMs,
      )
    : 0
  const formattedClock = formatExamElapsedClock(elapsedMs)

  if (!patient) {
    return (
      <div className="yalla-card p-6 border border-border flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#086BFA]/10 text-[#086BFA] flex items-center justify-center shrink-0">
            <Stethoscope className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-black text-foreground">
              {isRtl ? 'غرفة الكشف جاهزة لاستقبال المريض التالي' : 'The consultation room is ready for the next patient'}
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {nextWaitingPatient
                ? (isRtl ? `المريض التالي في الطابور: #${nextWaitingPatient.queue_number} — ${nextWaitingPatient.patientName}` : `Next in queue: #${nextWaitingPatient.queue_number} — ${nextWaitingPatient.patientName}`)
                : (isRtl ? 'لا توجد حالات في قائمة الانتظار حالياً لهذا الفرع.' : 'No patients are waiting at this branch right now.')}
            </p>
          </div>
        </div>

        <Button
          type="button"
          disabled={!nextWaitingPatient || isBusy}
          onClick={() => void onCallNext()}
          className="h-11 px-6 text-sm font-black yalla-gradient-btn text-white rounded-2xl shadow-md cursor-pointer gap-2 shrink-0"
        >
          <ArrowRightCircle className="w-4.5 h-4.5" />
          <span>{isRtl ? 'دخول المريض التالي' : 'Call next patient'}</span>
        </Button>
      </div>
    )
  }

  const profileParams = new URLSearchParams()
  if (patient.patientName) profileParams.set('name', patient.patientName)
  if (patient.id) profileParams.set('appointmentId', patient.id)
  if (patient.phone) profileParams.set('phone', patient.phone)
  const profileUrl = `/clinic/${encodeURIComponent(slug)}/admin/patients/${encodeURIComponent(patient.id || patient.phone || 'profile')}?${profileParams.toString()}`

  const allergiesText = Array.isArray(patient.allergies)
    ? patient.allergies.filter(Boolean).join('، ')
    : String(patient.allergies || '').trim()
  const chronicText = Array.isArray(patient.chronicDiseases)
    ? patient.chronicDiseases.filter(Boolean).join('، ')
    : String(patient.chronicDiseases || '').trim()

  const vitals = patient.vitalSigns || {}
  const bpText =
    vitals.bloodPressureSystolic && vitals.bloodPressureDiastolic
      ? `${vitals.bloodPressureSystolic}/${vitals.bloodPressureDiastolic}`
      : ''
  const chronicList = chronicText ? chronicText.split(/[،,]\s*/).filter(Boolean).slice(0, 4) : []
  const genderLabel =
    patient.gender === 'female' || patient.gender === 'أنثى'
      ? (isRtl ? 'أنثى' : 'Female')
      : patient.gender === 'male' || patient.gender === 'ذكر'
      ? (isRtl ? 'ذكر' : 'Male')
      : patient.gender || ''
  const metaParts = [
    patient.age ? (isRtl ? `${patient.age} سنة` : `${patient.age} yrs`) : '',
    genderLabel,
    patient.serviceName ? tDynamic(patient.serviceName) : '',
    lastVisitDate ? (isRtl ? `آخر زيارة ${lastVisitDate}` : `Last visit ${lastVisitDate}`) : '',
  ].filter(Boolean)
  const isPaid = patient.paymentStatus === 'paid'

  const chip = 'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-black transition-colors'
  const ghostBtn = 'motion-press inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-40'

  return (
    <div
      key={patient.id}
      className={`motion-enter rounded-[28px] border bg-card p-4 shadow-sm sm:p-5 ${
        isExamPaused ? 'border-amber-500/40' : isExamActive ? 'border-[#086BFA]/25' : 'border-border/70'
      }`}
    >
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center">
        {/* Identity */}
        <div className="flex min-w-0 flex-1 items-start gap-4">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-b from-[#1A8BFF] to-[#0A6FE6] font-mono text-3xl font-black text-white shadow-lg shadow-[#086BFA]/30">
            {patient.queue_number || '—'}
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-xl font-black text-foreground sm:text-2xl">
                {patient.patientName || (isRtl ? 'مريض غير مسمى' : 'Unnamed patient')}
              </h2>
              <span className={`${chip} ${isPaid ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : 'bg-amber-500/10 text-amber-700 dark:text-amber-400'}`}>
                {isPaid ? (isRtl ? 'مدفوع' : 'Paid') : (isRtl ? 'لم يُدفع' : 'Unpaid')}
              </span>
              {isExamPaused && (
                <span className={`${chip} bg-amber-500/15 text-amber-700 dark:text-amber-300`}>{isRtl ? 'متوقف مؤقتاً' : 'Paused'}</span>
              )}
              {status === 'completed' && (
                <span className={`${chip} bg-sky-500/10 text-sky-700 dark:text-sky-300`}>{isRtl ? 'خلص الكشف' : 'Finished'}</span>
              )}
              {(patient.isUrgent || patient.priorityNext) && (
                <span className={`${chip} bg-rose-500/10 text-rose-600 dark:text-rose-400`}>{isRtl ? 'عاجل' : 'Priority'}</span>
              )}
              <a
                href={profileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-black text-[#086BFA] hover:underline"
              >
                {isRtl ? 'الملف الكامل' : 'Full record'}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
            {metaParts.length > 0 && (
              <p className="truncate text-sm font-semibold text-muted-foreground">{metaParts.join(' • ')}</p>
            )}

            {/* Clinical summary chips (allergies, chronic, last BP) */}
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {allergiesText ? (
                <button type="button" onClick={() => onOpenClinicalTab?.('exam')} className={`${chip} bg-rose-500/10 text-rose-700 hover:bg-rose-500/15 dark:text-rose-300`}>
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {isRtl ? 'حساسية:' : 'Allergy:'} {allergiesText}
                </button>
              ) : (
                <button type="button" onClick={() => onOpenClinicalTab?.('exam')} className={`${chip} bg-secondary text-muted-foreground hover:text-foreground`}>
                  {isRtl ? 'مفيش حساسية متسجلة' : 'No allergies recorded'}
                </button>
              )}
              {chronicList.map((c: string) => (
                <button key={c} type="button" onClick={() => onOpenClinicalTab?.('exam')} className={`${chip} bg-secondary text-foreground/80 hover:bg-secondary/70`}>
                  {c}
                </button>
              ))}
              {bpText && (
                <button type="button" onClick={() => onOpenClinicalTab?.('vitals')} className={`${chip} bg-[#086BFA]/10 text-[#086BFA]`}>
                  {isRtl ? 'ضغط آخر قياس:' : 'Last BP:'} <span dir="ltr" className="font-mono">{bpText}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Timer + main actions */}
        <div className="flex flex-wrap items-center gap-2.5 xl:shrink-0">
          {(isExamActive || isExamPaused) && (
            <div className="flex h-16 items-center gap-3 rounded-2xl bg-[#0B1E45] px-4 text-white">
              <div>
                <span className="block text-[10px] font-bold text-white/55">{isRtl ? 'مدة الكشف' : 'Consultation'}</span>
                <span className={`block font-mono text-2xl font-black tabular-nums leading-tight ${isExamPaused ? 'text-amber-300' : 'text-[#02CFF3]'}`} dir="ltr">
                  {patient.startedAt ? formattedClock : '00:00'}
                </span>
              </div>
              {isExamActive ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void onTransition(patient.id, 'pause')}
                  className="motion-press inline-flex h-9 items-center gap-1 rounded-xl bg-white/10 px-2.5 text-[11px] font-bold hover:bg-white/15 disabled:opacity-40"
                >
                  <Pause className="h-3.5 w-3.5" />
                  {isRtl ? 'إيقاف' : 'Pause'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isBusy || hasOtherInProgress}
                  onClick={() => void onTransition(patient.id, 'resume')}
                  title={hasOtherInProgress ? (isRtl ? 'يوجد كشف آخر نشط حالياً — أنهِ الكشف النشط أولاً' : 'Another consultation is active — finish it first') : undefined}
                  className="motion-press inline-flex h-9 items-center gap-1 rounded-xl bg-amber-400/20 px-2.5 text-[11px] font-bold text-amber-200 hover:bg-amber-400/30 disabled:opacity-40"
                >
                  <Play className="h-3.5 w-3.5" />
                  {isRtl ? 'استئناف' : 'Resume'}
                </button>
              )}
            </div>
          )}

          {(isExamActive || isExamPaused) ? (
            <>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onTransition(patient.id, 'complete')}
                className="motion-press inline-flex h-14 items-center gap-2 rounded-2xl bg-emerald-600 px-5 text-sm font-black text-white shadow-md shadow-emerald-600/25 hover:bg-emerald-700 disabled:opacity-50"
              >
                <CheckCircle2 className="h-5 w-5" />
                {isRtl ? 'إنهاء الكشف' : 'Finish'}
              </button>
              {nextWaitingPatient && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void onCompleteAndCallNext()}
                  className="motion-press inline-flex h-14 items-center gap-2 rounded-2xl bg-gradient-to-b from-[#1A8BFF] to-[#0A6FE6] px-5 text-sm font-black text-white shadow-lg shadow-[#086BFA]/30 hover:brightness-110 disabled:opacity-50"
                >
                  <ArrowRightCircle className="h-5 w-5 rtl:rotate-180" />
                  {isRtl ? `إنهاء ونداء #${nextWaitingPatient.queue_number}` : `Finish & call #${nextWaitingPatient.queue_number}`}
                </button>
              )}
            </>
          ) : (
            <>
              {(status === 'waiting' || status === 'skipped' || status === 'no_show') && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void onTransition(patient.id, 'start')}
                  className="motion-press inline-flex h-14 items-center gap-2 rounded-2xl bg-gradient-to-b from-[#1A8BFF] to-[#0A6FE6] px-6 text-sm font-black text-white shadow-lg shadow-[#086BFA]/30 hover:brightness-110 disabled:opacity-50"
                >
                  <UserCheck className="h-5 w-5" />
                  {isRtl ? 'ابدأ الكشف' : 'Start consultation'}
                </button>
              )}
              {nextWaitingPatient && nextWaitingPatient.id !== patient.id && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void onCallNext()}
                  className="motion-press inline-flex h-14 items-center gap-2 rounded-2xl border border-[#086BFA]/30 px-5 text-sm font-black text-[#086BFA] hover:bg-[#086BFA]/10 disabled:opacity-50"
                >
                  <ArrowRightCircle className="h-5 w-5 rtl:rotate-180" />
                  {isRtl ? `دخّل #${nextWaitingPatient.queue_number}` : `Call #${nextWaitingPatient.queue_number}`}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Secondary queue actions */}
      {(isExamActive || isExamPaused) && (
        <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-border/60 pt-2.5">
          {isExamActive && (
            <button type="button" disabled={isBusy} onClick={() => void onTransition(patient.id, 'recall')} className={ghostBtn}>
              <BellRing className="h-4 w-4" />
              {isRtl ? 'نداء تاني' : 'Recall'}
            </button>
          )}
          <button type="button" disabled={isBusy} onClick={() => void onTransition(patient.id, 'skip')} className={ghostBtn}>
            <SkipForward className="h-4 w-4 rtl:rotate-180" />
            {isRtl ? 'تخطي' : 'Skip'}
          </button>
          <button type="button" disabled={isBusy} onClick={() => void onTransition(patient.id, 'no_show')} className={`${ghostBtn} hover:text-rose-600`}>
            <UserX className="h-4 w-4" />
            {isRtl ? 'لم يحضر' : 'No-show'}
          </button>
          {patient.phone && (
            <span className="ms-auto inline-flex items-center gap-1 font-mono text-xs text-muted-foreground" dir="ltr">
              <Phone className="h-3.5 w-3.5" />
              {patient.phone}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
