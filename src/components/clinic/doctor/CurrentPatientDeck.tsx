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

  return (
    <div
      className={`yalla-card p-5 border-2 transition-colors space-y-4 ${
        isExamActive
          ? 'border-[#086BFA]/50 shadow-[0_12px_36px_-18px_rgba(8,107,250,0.45)]'
          : isExamPaused
          ? 'border-amber-500/50 bg-amber-50/30 dark:bg-amber-950/10'
          : 'border-border'
      }`}
    >
      {/* Top Row: Patient Identity & Real Server Timer */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-[#086BFA] text-white font-black text-xs font-mono shadow-xs">
              <Hash className="w-3.5 h-3.5" />
              {patient.queue_number || '—'}
            </span>

            {patient.patientCode && (
              <Badge variant="outline" className="text-[11px] font-mono font-bold border-border">
                {isRtl ? 'كود:' : 'Code:'} {patient.patientCode}
              </Badge>
            )}

            <Badge
              className={`text-[11px] font-black border ${
                isExamActive
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                  : isExamPaused
                  ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/40'
                  : status === 'completed'
                  ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                  : 'bg-secondary text-foreground border-border'
              }`}
            >
              {isExamActive
                ? (isRtl ? 'جاري الكشف الآن' : 'In consultation')
                : isExamPaused
                ? (isRtl ? 'الكشف متوقف مؤقتاً' : 'Consultation paused')
                : status === 'completed'
                ? (isRtl ? 'تم إنهاء الكشف' : 'Consultation finished')
                : (isRtl ? 'في الانتظار / محدد' : 'Waiting / selected')}
            </Badge>

            {patient.isUrgent && (
              <Badge variant="destructive" className="text-[11px] font-black">
                {isRtl ? 'حالة مستعجلة ⚡' : 'Urgent case ⚡'}
              </Badge>
            )}

            {patient.priorityNext && (
              <Badge className="bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-500/30 text-[11px] font-black">
                {isRtl ? 'أولوية دخول' : 'Priority entry'}
              </Badge>
            )}
          </div>

          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h2 className="text-xl sm:text-2xl font-black text-foreground flex items-center gap-2">
              <User className="w-5 h-5 text-[#086BFA] shrink-0" />
              <span>{patient.patientName || (isRtl ? 'مريض غير مسمى' : 'Unnamed patient')}</span>
            </h2>

            <a
              href={profileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-bold text-[#086BFA] hover:underline"
            >
              <span>{isRtl ? 'ملف المريض الكامل' : 'Full patient record'}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          {/* Strict Real Fields Only */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
            {patient.age && (
              <span>
                {isRtl ? 'السن:' : 'Age:'} <strong className="text-foreground">{patient.age}</strong>
              </span>
            )}
            {patient.gender && (
              <span>
                {isRtl ? 'النوع:' : 'Gender:'} <strong className="text-foreground">{patient.gender === 'female' || patient.gender === 'أنثى' ? (isRtl ? 'أنثى' : 'Female') : patient.gender === 'male' || patient.gender === 'ذكر' ? (isRtl ? 'ذكر' : 'Male') : patient.gender}</strong>
              </span>
            )}
            {patient.phone && (
              <span className="inline-flex items-center gap-1" dir="ltr">
                <Phone className="w-3.5 h-3.5 text-muted-foreground" />
                <strong className="text-foreground font-mono">{patient.phone}</strong>
              </span>
            )}
            {patient.serviceName && (
              <span>
                {isRtl ? 'الخدمة:' : 'Service:'} <strong className="text-foreground">{tDynamic(patient.serviceName)}</strong>
              </span>
            )}
            {patient.branchName && (
              <span className="inline-flex items-center gap-1">
                <Building2 className="w-3.5 h-3.5" />
                <strong className="text-foreground">{patient.branchName}</strong>
              </span>
            )}
            {patient.time && (
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                <strong className="text-foreground">{patient.time}</strong>
              </span>
            )}
            {lastVisitDate && (
              <span className="inline-flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" />
                <span>{isRtl ? 'آخر زيارة:' : 'Last visit:'} <strong className="text-foreground font-mono">{lastVisitDate}</strong></span>
              </span>
            )}
          </div>
        </div>

        {/* Live Exam Timer Clock */}
        <div className="flex items-center gap-3 self-start lg:self-center shrink-0">
          <div
            className={`px-4 py-2.5 rounded-2xl border flex items-center gap-3 ${
              isExamActive
                ? 'bg-[#086BFA]/10 border-[#086BFA]/30 text-[#086BFA] dark:text-[#7DD3FC]'
                : isExamPaused
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
                : 'bg-muted/50 border-border text-muted-foreground'
            }`}
          >
            <Timer className="w-5 h-5 shrink-0" />
            <div>
              <span className="text-[10px] font-bold block leading-none mb-1">
                {isExamActive ? (isRtl ? 'مدة الكشف الفعلية' : 'Actual consultation time') : isExamPaused ? (isRtl ? 'مؤقت متوقف' : 'Timer paused') : (isRtl ? 'توقيت الكشف' : 'Consultation timer')}
              </span>
              <span className="text-lg font-black font-mono tracking-wider leading-none" dir="ltr">
                {patient.startedAt ? formattedClock : '00:00'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Allergy / Chronic Alert Bar (Real Data Only) */}
      {(allergiesText || chronicText) && (
        <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex flex-wrap items-center gap-3 text-xs">
          <AlertTriangle className="w-4.5 h-4.5 text-rose-600 dark:text-rose-400 shrink-0" />
          {allergiesText && (
            <span className="font-bold text-rose-800 dark:text-rose-200">
              {isRtl ? 'حساسية دوائية:' : 'Drug allergies:'} <span className="underline">{allergiesText}</span>
            </span>
          )}
          {chronicText && (
            <span className="font-bold text-amber-800 dark:text-amber-200">
              {isRtl ? 'أمراض مزمنة:' : 'Chronic diseases:'} {chronicText}
            </span>
          )}
        </div>
      )}

      {/* Action Controls Bar */}
      <div className="pt-2 border-t border-border/80 flex flex-wrap items-center gap-2">
        {(isExamActive || isExamPaused) ? (
          <>
            {isExamActive ? (
              <Button
                type="button"
                variant="outline"
                disabled={isBusy}
                onClick={() => void onTransition(patient.id, 'pause')}
                className="h-10 px-4 text-xs font-black border-amber-500/50 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 rounded-xl cursor-pointer gap-1.5"
              >
                <Pause className="w-4 h-4" />
                <span>{isRtl ? 'إيقاف مؤقت' : 'Pause'}</span>
              </Button>
            ) : (
              <Button
                type="button"
                disabled={isBusy || hasOtherInProgress}
                onClick={() => void onTransition(patient.id, 'resume')}
                className="h-10 px-4 text-xs font-black bg-[#086BFA] hover:bg-[#087CF4] text-white rounded-xl cursor-pointer gap-1.5"
                title={hasOtherInProgress ? (isRtl ? 'يوجد كشف آخر نشط حالياً — أنهِ الكشف النشط أولاً' : 'Another consultation is active — finish it first') : undefined}
              >
                <Play className="w-4 h-4" />
                <span>{isRtl ? 'استئناف الكشف' : 'Resume consultation'}</span>
              </Button>
            )}

            <Button
              type="button"
              disabled={isBusy}
              onClick={() => void onTransition(patient.id, 'complete')}
              className="h-10 px-4 text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-xs cursor-pointer gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isRtl ? 'إنهاء الكشف' : 'Finish consultation'}</span>
            </Button>

            {nextWaitingPatient && (
              <Button
                type="button"
                disabled={isBusy}
                onClick={() => void onCompleteAndCallNext()}
                className="h-10 px-4 text-xs font-black yalla-gradient-btn text-white rounded-xl shadow-xs cursor-pointer gap-1.5"
              >
                <ArrowRightCircle className="w-4 h-4" />
                <span>{isRtl ? 'إنهاء ودخول التالي' : 'Finish & call next'} (#{nextWaitingPatient.queue_number})</span>
              </Button>
            )}

            {isExamActive && (
              <Button
                type="button"
                variant="outline"
                disabled={isBusy}
                onClick={() => void onTransition(patient.id, 'recall')}
                className="h-10 px-3.5 text-xs font-bold border-sky-500/40 text-sky-700 dark:text-sky-300 hover:bg-sky-500/10 rounded-xl cursor-pointer gap-1.5"
              >
                <BellRing className="w-4 h-4" />
                <span>{isRtl ? 'إعادة النداء' : 'Recall'}</span>
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              disabled={isBusy}
              onClick={() => void onTransition(patient.id, 'skip')}
              className="h-10 px-3.5 text-xs font-bold border-border text-muted-foreground hover:text-foreground rounded-xl cursor-pointer gap-1.5"
            >
              <SkipForward className="w-4 h-4" />
              <span>{isRtl ? 'تخطي' : 'Skip'}</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              disabled={isBusy}
              onClick={() => void onTransition(patient.id, 'no_show')}
              className="h-10 px-3.5 text-xs font-bold border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 rounded-xl cursor-pointer gap-1.5"
            >
              <UserX className="w-4 h-4" />
              <span>{isRtl ? 'لم يحضر' : 'No-show'}</span>
            </Button>
          </>
        ) : (
          <>
            {(status === 'waiting' || status === 'skipped' || status === 'no_show') && (
              <Button
                type="button"
                disabled={isBusy}
                onClick={() => void onTransition(patient.id, 'start')}
                className="h-10 px-5 text-xs font-black yalla-gradient-btn text-white rounded-xl shadow-xs cursor-pointer gap-1.5"
              >
                <UserCheck className="w-4 h-4" />
                <span>{isRtl ? 'بدء الكشف الآن' : 'Start consultation now'}</span>
              </Button>
            )}

            {nextWaitingPatient && nextWaitingPatient.id !== patient.id && (
              <Button
                type="button"
                variant="outline"
                disabled={isBusy}
                onClick={() => void onCallNext()}
                className="h-10 px-4 text-xs font-black border-[#086BFA]/40 text-[#086BFA] hover:bg-[#086BFA]/10 rounded-xl cursor-pointer gap-1.5"
              >
                <ArrowRightCircle className="w-4 h-4" />
                <span>{isRtl ? 'دخول التالي' : 'Call next'} (#{nextWaitingPatient.queue_number})</span>
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  )
}
