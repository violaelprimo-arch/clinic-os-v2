'use client'

import React, { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowRightCircle,
  BellRing,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  HeartPulse,
  Activity,
  Pause,
  Phone,
  Play,
  SkipForward,
  Stethoscope,
  UserCheck,
  UserX,
} from 'lucide-react'
import { useLanguage } from '@/context/LanguageContext'
import { ActionMenu, type ActionMenuItem } from '@/components/common/ActionMenu'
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
  onOpenClinicalTab?: (tab: 'exam' | 'vitals' | 'prescription') => void
  /** Used when the appointment itself has no flags but the prescription does. */
  fallbackAllergies?: string
  fallbackChronic?: string
}

function listText(value: unknown): string {
  return Array.isArray(value) ? value.filter(Boolean).join('، ') : String(value || '').trim()
}

/**
 * Doctor panel header: who is in the room, how long, the main actions and the
 * case summary (complaint from booking / reception, allergies, chronic
 * diseases, last vitals) so the doctor reads the case before typing.
 */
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
  fallbackAllergies,
  fallbackChronic,
}: CurrentPatientDeckProps) {
  const { isRtl, tDynamic } = useLanguage()
  const [tickNowMs, setTickNowMs] = useState(() => Date.now())

  const status = String(patient?.status || 'waiting')
  const isExamActive = status === 'in_progress' || status === 'examining'
  const isExamPaused = status === 'paused'
  const inRoom = isExamActive || isExamPaused

  useEffect(() => {
    if (!isExamActive) return
    const interval = window.setInterval(() => setTickNowMs(Date.now()), 1000)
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
      <section className="yc-dx-hero motion-enter">
        <div className="yc-dx-band flex flex-col items-center gap-4 px-6 py-8 text-center sm:flex-row sm:text-start">
          <span className="yc-dx-ready grid h-12 w-14 shrink-0 place-items-center rounded-2xl bg-white/10 text-[#77E7FF]">
            <Stethoscope className="h-7 w-7" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-black text-white sm:text-xl">
              {isRtl ? 'غرفة الكشف جاهزة' : 'The consultation room is ready'}
            </h2>
            <p className="mt-1 text-sm font-semibold text-white/60">
              {nextWaitingPatient
                ? isRtl
                  ? `التالي: #${nextWaitingPatient.queue_number} — ${nextWaitingPatient.patientName}`
                  : `Next: #${nextWaitingPatient.queue_number} — ${nextWaitingPatient.patientName}`
                : isRtl
                ? 'مفيش حد مستني دلوقتي.'
                : 'Nobody is waiting right now.'}
            </p>
          </div>
          <button
            type="button"
            disabled={!nextWaitingPatient || isBusy}
            onClick={() => void onCallNext()}
            className="yc-dx-cta motion-press inline-flex h-12 shrink-0 items-center gap-2 rounded-2xl px-6 text-sm font-black disabled:opacity-40"
          >
            <ArrowRightCircle className="h-5 w-5 rtl:rotate-180" />
            {isRtl ? 'دخّل المريض التالي' : 'Call next patient'}
          </button>
        </div>
      </section>
    )
  }

  const profileParams = new URLSearchParams()
  if (patient.patientName) profileParams.set('name', patient.patientName)
  if (patient.id) profileParams.set('appointmentId', patient.id)
  if (patient.phone) profileParams.set('phone', patient.phone)
  const profileUrl = `/clinic/${encodeURIComponent(slug)}/admin/patients/${encodeURIComponent(patient.id || patient.phone || 'profile')}?${profileParams.toString()}`

  const complaint = String(patient.chiefComplaint || '').trim()
  const complaintSource = String(patient.chiefComplaintUpdatedBy || '')
  const complaintSourceLabel =
    complaintSource === 'patient'
      ? isRtl ? 'كتبها المريض وهو بيحجز' : 'Written by the patient when booking'
      : complaintSource === 'reception'
      ? isRtl ? 'من الاستقبال' : 'From reception'
      : complaintSource === 'doctor'
      ? isRtl ? 'من الدكتور' : 'From the doctor'
      : ''
  const allergiesText = listText(patient.allergies) || (fallbackAllergies || '').trim()
  const chronicText = listText(patient.chronicDiseases) || (fallbackChronic || '').trim()

  const vitals = patient.vitalSigns || {}
  const bpText =
    vitals.bloodPressureSystolic && vitals.bloodPressureDiastolic
      ? `${vitals.bloodPressureSystolic}/${vitals.bloodPressureDiastolic}`
      : String(vitals.bp || '')
  const vitalsParts = [
    bpText ? `${isRtl ? 'ضغط' : 'BP'} ${bpText}` : '',
    vitals.pulse || vitals.heartRate ? `${isRtl ? 'نبض' : 'Pulse'} ${vitals.pulse || vitals.heartRate}` : '',
    vitals.temperature || vitals.temp ? `${isRtl ? 'حرارة' : 'Temp'} ${vitals.temperature || vitals.temp}°` : '',
    vitals.weight ? `${isRtl ? 'وزن' : 'Wt'} ${vitals.weight}` : '',
  ].filter(Boolean)

  const genderLabel =
    patient.gender === 'female' || patient.gender === 'أنثى'
      ? isRtl ? 'أنثى' : 'Female'
      : patient.gender === 'male' || patient.gender === 'ذكر'
      ? isRtl ? 'ذكر' : 'Male'
      : patient.gender || ''
  const metaParts = [
    patient.age ? (isRtl ? `${patient.age} سنة` : `${patient.age} yrs`) : '',
    genderLabel,
    patient.serviceName ? tDynamic(patient.serviceName) : '',
    lastVisitDate ? (isRtl ? `آخر زيارة ${lastVisitDate}` : `Last visit ${lastVisitDate}`) : '',
  ].filter(Boolean)
  const isPaid = patient.paymentStatus === 'paid'
  const statusLabel = isExamActive
    ? isRtl ? 'جوه الكشف' : 'In consultation'
    : isExamPaused
    ? isRtl ? 'متوقف مؤقتاً' : 'Paused'
    : status === 'completed'
    ? isRtl ? 'خلص الكشف' : 'Finished'
    : isRtl ? 'مستني' : 'Waiting'

  const moreItems: ActionMenuItem[] = [
    { key: 'recall', label: isRtl ? 'نداء تاني على الشاشة' : 'Call again on screen', icon: <BellRing className="h-4 w-4" />, onSelect: () => void onTransition(patient.id, 'recall'), hidden: !isExamActive, disabled: isBusy },
    { key: 'skip', label: isRtl ? 'تخطي المريض' : 'Skip patient', icon: <SkipForward className="h-4 w-4 rtl:rotate-180" />, onSelect: () => void onTransition(patient.id, 'skip'), tone: 'warning', hidden: !inRoom, disabled: isBusy },
    { key: 'noshow', label: isRtl ? 'لم يحضر' : 'No-show', icon: <UserX className="h-4 w-4" />, onSelect: () => void onTransition(patient.id, 'no_show'), tone: 'danger', hidden: !inRoom, disabled: isBusy },
    { key: 'file', label: isRtl ? 'فتح ملف المريض' : 'Open patient file', icon: <ExternalLink className="h-4 w-4" />, href: profileUrl, target: '_blank' },
    { key: 'tel', label: patient.phone ? `${isRtl ? 'اتصال' : 'Call'} ${patient.phone}` : '', icon: <Phone className="h-4 w-4" />, href: patient.phone ? `tel:${patient.phone}` : undefined, hidden: !patient.phone },
  ]
  return (
    <section key={patient.id} className="yc-dx-hero motion-enter" data-state={isExamPaused ? 'paused' : isExamActive ? 'active' : 'idle'}>
      {/* Identity + timer + main actions */}
      <div className="yc-dx-band flex flex-col gap-4 p-4 sm:p-5 xl:flex-row xl:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <div className="yc-dx-turn motion-pop" aria-label={isRtl ? 'رقم الدور' : 'Queue number'}>
            <span className="text-[10px] font-bold text-white/55">{isRtl ? 'دور' : 'No.'}</span>
            <span className="font-mono text-3xl font-black leading-none tabular-nums">{patient.queue_number || '—'}</span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-xl font-black text-white sm:text-2xl">
                {patient.patientName || (isRtl ? 'مريض غير مسمى' : 'Unnamed patient')}
              </h2>
              <span className="yc-dx-chip" data-tone={isExamPaused ? 'amber' : isExamActive ? 'cyan' : 'muted'}>
                {isExamActive && <span className="yc-dx-live" aria-hidden />}
                {statusLabel}
              </span>
              <span className="yc-dx-chip" data-tone={isPaid ? 'green' : 'amber'}>
                {isPaid ? (isRtl ? 'مدفوع' : 'Paid') : isRtl ? 'لم يُدفع' : 'Unpaid'}
              </span>
              {(patient.isUrgent || patient.priorityNext) && (
                <span className="yc-dx-chip" data-tone="rose">{isRtl ? 'عاجل' : 'Priority'}</span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold text-white/60">
              {metaParts.length > 0 && <span className="truncate">{metaParts.join(' • ')}</span>}
              {patient.patientCode && (
                <span className="font-mono text-xs text-white/45" dir="ltr">#{patient.patientCode}</span>
              )}
              <a
                href={profileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-black text-[#77E7FF] hover:underline"
              >
                {isRtl ? 'ملف المريض' : 'Patient file'}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 xl:shrink-0">
          {inRoom && (
            <div className="flex h-12 items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.06] ps-4 pe-2">
              <div>
                <span className="block text-[10px] font-bold text-white/50">{isRtl ? 'مدة الكشف' : 'Consultation'}</span>
                <span
                  className={`block font-mono text-2xl font-black tabular-nums leading-tight ${isExamPaused ? 'text-amber-300' : 'text-[#02CFF3]'}`}
                  dir="ltr"
                >
                  {patient.startedAt ? formattedClock : '00:00'}
                </span>
              </div>
              {isExamActive ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void onTransition(patient.id, 'pause')}
                  className="motion-press grid h-10 w-10 place-items-center rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-40"
                  title={isRtl ? 'إيقاف مؤقت' : 'Pause'}
                  aria-label={isRtl ? 'إيقاف مؤقت' : 'Pause'}
                >
                  <Pause className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isBusy || hasOtherInProgress}
                  onClick={() => void onTransition(patient.id, 'resume')}
                  title={
                    hasOtherInProgress
                      ? isRtl ? 'يوجد كشف آخر نشط حالياً — أنهِ الكشف النشط أولاً' : 'Another consultation is active — finish it first'
                      : isRtl ? 'استئناف' : 'Resume'
                  }
                  aria-label={isRtl ? 'استئناف' : 'Resume'}
                  className="motion-press grid h-10 w-10 place-items-center rounded-xl bg-amber-400/20 text-amber-200 hover:bg-amber-400/30 disabled:opacity-40"
                >
                  <Play className="h-4 w-4" />
                </button>
              )}
            </div>
          )}

          {inRoom ? (
            <>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onTransition(patient.id, 'complete')}
                className="motion-press inline-flex h-12 items-center gap-2 rounded-2xl bg-emerald-500 px-5 text-sm font-black text-white shadow-lg shadow-emerald-500/25 hover:bg-emerald-600 disabled:opacity-50"
              >
                <CheckCircle2 className="h-5 w-5" />
                {isRtl ? 'إنهاء الكشف' : 'Finish'}
              </button>
              {nextWaitingPatient && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void onCompleteAndCallNext()}
                  className="yc-dx-cta motion-press inline-flex h-12 items-center gap-2 rounded-2xl px-5 text-sm font-black disabled:opacity-50"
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
                  className="yc-dx-cta motion-press inline-flex h-12 items-center gap-2 rounded-2xl px-6 text-sm font-black disabled:opacity-50"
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
                  className="motion-press inline-flex h-12 items-center gap-2 rounded-2xl border border-white/15 px-5 text-sm font-black text-white hover:bg-white/10 disabled:opacity-50"
                >
                  <ArrowRightCircle className="h-5 w-5 rtl:rotate-180" />
                  {isRtl ? `دخّل #${nextWaitingPatient.queue_number}` : `Call #${nextWaitingPatient.queue_number}`}
                </button>
              )}
            </>
          )}
          <ActionMenu
            items={moreItems}
            label={isRtl ? 'إجراءات تانية' : 'More actions'}
            triggerClassName="motion-press grid h-12 w-12 place-items-center rounded-2xl border border-white/15 bg-white/[0.06] text-white hover:bg-white/15"
          />
        </div>
      </div>

      {/* Case summary: complaint first, then safety flags and last vitals */}
      <div className="yc-dx-summary" aria-label={isRtl ? 'ملخص الحالة' : 'Case summary'}>
        <div className="yc-dx-cell yc-dx-complaint" data-empty={complaint ? undefined : ''}>
          <div className="yc-dx-cell-head">
            <ClipboardList />
            <span>{isRtl ? 'الشكوى' : 'Complaint'}</span>
            {complaint && complaintSourceLabel && <em>{complaintSourceLabel}</em>}
          </div>
          {complaint ? (
            <p key={complaint} className="motion-fade text-[15px] font-bold leading-relaxed text-foreground">{complaint}</p>
          ) : (
            <button type="button" onClick={() => onOpenClinicalTab?.('prescription')} className="text-start text-sm font-semibold text-muted-foreground hover:text-primary">
              {isRtl ? 'مفيش شكوى متسجلة — اكتبها في الروشتة' : 'No complaint recorded — add it in the prescription'}
            </button>
          )}
        </div>

        <button type="button" onClick={() => onOpenClinicalTab?.('exam')} className="yc-dx-cell text-start" data-tone={allergiesText ? 'rose' : undefined}>
          <div className="yc-dx-cell-head">
            <AlertTriangle />
            <span>{isRtl ? 'حساسية' : 'Allergies'}</span>
          </div>
          <p className="line-clamp-2 text-sm font-bold">{allergiesText || (isRtl ? 'مفيش' : 'None recorded')}</p>
        </button>

        <button type="button" onClick={() => onOpenClinicalTab?.('exam')} className="yc-dx-cell text-start" data-tone={chronicText ? 'amber' : undefined}>
          <div className="yc-dx-cell-head">
            <Activity />
            <span>{isRtl ? 'أمراض مزمنة' : 'Chronic'}</span>
          </div>
          <p className="line-clamp-2 text-sm font-bold">{chronicText || (isRtl ? 'مفيش' : 'None recorded')}</p>
        </button>

        <button type="button" onClick={() => onOpenClinicalTab?.('vitals')} className="yc-dx-cell text-start">
          <div className="yc-dx-cell-head">
            <HeartPulse />
            <span>{isRtl ? 'القياسات' : 'Vitals'}</span>
          </div>
          <p className="line-clamp-2 text-sm font-bold" dir={vitalsParts.length ? 'auto' : undefined}>
            {vitalsParts.length ? vitalsParts.join(' · ') : isRtl ? 'لسه متقاستش' : 'Not measured yet'}
          </p>
        </button>
      </div>

    </section>
  )
}
