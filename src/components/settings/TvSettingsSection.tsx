'use client'

import React, { useEffect, useRef, useState } from 'react'
import { Tv, FlaskConical, Save, ExternalLink, Stethoscope } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/context/LanguageContext'
import { TvSettingsForm } from '@/components/settings/TvSettingsForm'
import { isClinicFeatureEnabled } from '@/lib/featurePermissions'
import type { TvConfig } from '@/lib/tv-config'
import { SmartHospitalTvDisplay, type CinematicCallPayload } from '@/components/tv/SmartHospitalTvDisplay'
import { buildVoiceAnnouncementText, DEFAULT_TV_ANNOUNCEMENT_CONTENT } from '@/lib/clinic-erp'
import { getTvTicket, spokenTvTicket, type TvDestination } from '@/lib/tv-ticket'
import { toast } from 'sonner'

// Sample people for the preview only; nothing here is saved.
const PREVIEW_PATIENT = { id: 'preview-1', queueNumber: 12, turnNumber: 12, patientName: 'محمد أحمد علي', patientCode: '1001', status: 'in_progress' }
const PREVIEW_NEXT = [
  { id: 'p2', queueNumber: 13, patientName: 'سارة محمود', patientCode: '1002' },
  { id: 'p3', queueNumber: 14, patientName: 'خالد حسن', patientCode: '1003' },
  { id: 'p4', queueNumber: 15, patientName: 'منى إبراهيم', patientCode: '1004' },
  { id: 'p5', queueNumber: 16, patientName: 'علي سمير', patientCode: '1007' },
  { id: 'p6', queueNumber: 17, patientName: 'هدى كمال', patientCode: '1008' },
]
const PREVIEW_LAB = { id: 'lab-1', labQueueNumber: 4, turnNumber: 4, patientName: 'يوسف طارق', patientCode: '1005', status: 'sample_collected' }
const PREVIEW_LAB_NEXT = [
  { id: 'l2', labQueueNumber: 5, patientName: 'نور الهدى', patientCode: '1006' },
  { id: 'l3', labQueueNumber: 6, patientName: 'عمر خالد', patientCode: '1009' },
]

interface TvSettingsSectionProps {
  slug: string
  clinic: Record<string, any> | null
  tvConfig: TvConfig
  branches: Array<{ id: string; name: string; isMain?: boolean }>
  onChange: (next: TvConfig) => void
  onSave: () => Promise<void>
  isSaving: boolean
}

export function TvSettingsSection({
  slug,
  clinic,
  tvConfig,
  branches,
  onChange,
  onSave,
  isSaving,
}: TvSettingsSectionProps) {
  const { isRtl, dir, tDynamic } = useLanguage()
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const [testingVoice, setTestingVoice] = useState(false)
  const [previewCall, setPreviewCall] = useState<CinematicCallPayload | null>(null)
  const callTimer = useRef(0)
  useEffect(() => () => window.clearTimeout(callTimer.current), [])

  const canUseTv = !clinic || isClinicFeatureEnabled(clinic, 'tvScreen')
  const canUseLab = Boolean(
    clinic &&
      (isClinicFeatureEnabled(clinic, 'lab') ||
        isClinicFeatureEnabled(clinic, 'labBooking') ||
        isClinicFeatureEnabled(clinic, 'dualTvScreen')),
  )

  const update = (patch: Partial<TvConfig>) => {
    onChange({
      ...tvConfig,
      ...patch,
      updatedAt: Date.now(),
    })
  }

  /** Plays the whole call: the animation in the preview and the voice. */
  const testCall = async (destination: TvDestination = 'clinic') => {
    const sample = destination === 'lab' ? PREVIEW_LAB : PREVIEW_PATIENT
    window.clearTimeout(callTimer.current)
    setPreviewCall({ ...sample, id: `test-${Date.now()}`, turnNumber: sample.turnNumber, destination })
    callTimer.current = window.setTimeout(() => setPreviewCall(null), (tvConfig.callOverlayDurationSec + 1.5) * 1000)
    const ticket = getTvTicket(sample, destination, tvConfig.displayPrivacyMode)!
    setTestingVoice(true)
    try {
      const sampleText = buildVoiceAnnouncementText(
        {
          ...(tvConfig.announcementContent || DEFAULT_TV_ANNOUNCEMENT_CONTENT),
          includePatientName: tvConfig.announceName || tvConfig.displayPrivacyMode === 'patient_name',
        },
        {
          turnNumber: ticket.isPatientCode ? spokenTvTicket(ticket, destination) : ticket.number,
          turnPhrase: tvConfig.announcementPhrase === 'turn_number' ? 'دور رقم' : 'مريض رقم',
          patientName: sample.patientName,
          destination,
        },
      )
      const rateParam =
        tvConfig.speechTone === 'calm' ? '-4%' : tvConfig.speechTone === 'quick' ? '+6%' : '0%'
      const url = `/api/tts?text=${encodeURIComponent(sampleText)}&gender=${tvConfig.voiceGender}&tl=ar&rate=${encodeURIComponent(rateParam)}`
      const audio = new Audio(url)
      audio.volume = Math.min(1, Math.max(0.2, tvConfig.voiceVolume ?? 1))
      await audio.play()
    } catch {
      toast.error(isRtl ? 'تعذر تشغيل معاينة الصوت — تأكد إن المتصفح سامح بالصوت' : 'Could not play the voice preview — allow sound in the browser')
    } finally {
      setTestingVoice(false)
    }
  }

  if (!canUseTv) {
    return (
      <div className="yc-sec space-y-2 border-rose-500/30 bg-rose-500/5 p-8 text-center" dir={dir}>
        <Tv className="mx-auto h-10 w-10 text-rose-500" />
        <h3 className="text-lg font-black">{isRtl ? 'شاشة النداء مش مفعلة للعيادة دي' : 'The waiting-room screen is not enabled for this clinic'}</h3>
        <p className="text-xs text-muted-foreground">
          {isRtl ? 'اتقفلت من إعدادات المالك أو من الباقة الحالية.' : 'It was turned off by the owner or is not in the current plan.'}
        </p>
      </div>
    )
  }

  const previewBranchName =
    tvConfig.branchId && tvConfig.branchId !== 'all'
      ? branches.find((b) => b.id === tvConfig.branchId)?.name || (isRtl ? 'الفرع المحدد' : 'Selected branch')
      : clinic?.branchName || (isRtl ? 'الفرع الرئيسي' : 'Main branch')
  const tvUrl = `/clinic/${encodeURIComponent(slug)}/tv${tvConfig.branchId && tvConfig.branchId !== 'all' ? `?branch=${encodeURIComponent(tvConfig.branchId)}` : ''}`

  return (
    <div className="space-y-5" dir={dir}>
      {/* Header + actions */}
      <div className="yc-rx-bar motion-enter">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className="yc-sec-icon"><Tv /></span>
          <div className="min-w-0">
            <h2 className="truncate text-base font-black text-foreground">{isRtl ? 'شاشة الانتظار' : 'Waiting-room screen'}</h2>
            <p className="truncate text-[0.6875rem] font-semibold text-muted-foreground">
              {isRtl ? 'أي تعديل بيظهر في المعاينة فوراً، واضغط حفظ عشان يوصل للشاشة.' : 'Changes show in the preview instantly; save to send them to the screen.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <a href={tvUrl} target="_blank" rel="noopener noreferrer" className="yc-dx-tool motion-press !h-9">
            <ExternalLink />
            <span className="hidden sm:inline">{isRtl ? 'افتح الشاشة' : 'Open screen'}</span>
          </a>
          <Button
            type="button"
            onClick={onSave}
            disabled={isSaving}
            className="h-9 gap-1.5 rounded-xl bg-[#087CF4] px-5 text-xs font-black text-white hover:bg-[#0769D1] motion-press"
          >
            <Save className="h-4 w-4" />
            <span>{isSaving ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : isRtl ? 'حفظ' : 'Save'}</span>
          </Button>
        </div>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        {/* Preview first on small screens, beside the controls and always in view on wide ones */}
        <div className="motion-enter space-y-3 xl:sticky xl:top-24 xl:order-2">
          <div className="rounded-[1.5rem] bg-[#0b1220] p-2.5 sm:p-3">
            <div className="relative w-full overflow-hidden rounded-[0.9rem]" style={{ aspectRatio: '16 / 9' }}>
              <div className="pointer-events-none absolute inset-0" aria-hidden>
                <SmartHospitalTvDisplay
                  slug={slug}
                  clinic={clinic}
                  tvConfig={tvConfig}
                  themeMode={tvConfig.themeMode}
                  activeBranchName={tDynamic(previewBranchName)}
                  currentTime={L('2:35 م', '2:35 PM')}
                  currentDateStr={L('الأحد، 6 ديسمبر', 'Sunday, December 6')}
                  currentPatient={PREVIEW_PATIENT}
                  nextWaitingPatients={PREVIEW_NEXT}
                  totalWaitingCount={PREVIEW_NEXT.length}
                  labQueue={canUseLab ? { currentLabOrder: PREVIEW_LAB, nextWaitingLabOrders: PREVIEW_LAB_NEXT, totalWaitingLab: PREVIEW_LAB_NEXT.length } : null}
                  wsConnected
                  isAudioEnabled={false}
                  isFullscreen={false}
                  activeAnnouncement={previewCall}
                  isRtl={isRtl}
                  tDynamic={tDynamic}
                  previewMode
                />
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button type="button" disabled={testingVoice} onClick={() => void testCall('clinic')} className="yc-dx-tool motion-press !h-11 disabled:opacity-50">
              <Stethoscope />{L('جرّب نداء العيادة', 'Test a clinic call')}
            </button>
            {canUseLab && (
              <button type="button" disabled={testingVoice} onClick={() => void testCall('lab')} className="yc-dx-tool motion-press !h-11 disabled:opacity-50">
                <FlaskConical />{L('جرّب نداء المعمل', 'Test a lab call')}
              </button>
            )}
          </div>
          <p className="text-center text-[0.6875rem] font-semibold text-muted-foreground">
            {L('الأكواد هنا أمثلة. الفيديو في المعاينة من غير صوت.', 'The codes here are examples. Videos are silent in the preview.')}
          </p>
        </div>

        <TvSettingsForm
          slug={slug}
          config={tvConfig}
          onChange={update}
          isRtl={isRtl}
          canUseLab={canUseLab}
          branches={branches}
          tDynamic={tDynamic}
          accentFallback={clinic?.primaryColor || '#087CF4'}
          onTestVoice={() => void testCall()}
          testingVoice={testingVoice}
        />
      </div>
    </div>
  )
}
