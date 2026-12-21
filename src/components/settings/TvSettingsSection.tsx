'use client'

import React, { useEffect, useRef, useState } from 'react'
import { Tv, Eye, Save, ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/context/LanguageContext'
import { TvSettingsForm } from '@/components/settings/TvSettingsForm'
import { isClinicFeatureEnabled } from '@/lib/featurePermissions'
import type { TvConfig } from '@/lib/tv-config'
import { SmartHospitalTvDisplay } from '@/components/tv/SmartHospitalTvDisplay'
import { buildVoiceAnnouncementText, DEFAULT_TV_ANNOUNCEMENT_CONTENT } from '@/lib/clinic-erp'
import { toast } from 'sonner'

/** Renders the real TV layout at 1600x900 and scales it into a 16:9 frame. */
const TV_W = 1600
const TV_H = 900
function ScaledTvFrame({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0.5)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / TV_W))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <div ref={ref} className="relative w-full overflow-hidden rounded-[1.1rem] ring-1 ring-white/10" style={{ aspectRatio: '16 / 9' }} dir="rtl">
      <div
        className="pointer-events-none absolute top-0 left-0 origin-top-left [&>*]:!min-h-[900px] [&>*]:!rounded-none [&>*]:!border-0"
        style={{ width: TV_W, height: TV_H, transform: `scale(${scale})` }}
        aria-hidden
      >
        {children}
      </div>
    </div>
  )
}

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
  const [testingVoice, setTestingVoice] = useState(false)
  const [showPreview, setShowPreview] = useState(true)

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

  const handleTestVoice = async () => {
    setTestingVoice(true)
    try {
      const sampleText = buildVoiceAnnouncementText(
        {
          ...(tvConfig.announcementContent || DEFAULT_TV_ANNOUNCEMENT_CONTENT),
          includePatientName: tvConfig.announceName || tvConfig.displayPrivacyMode === 'patient_name',
        },
        {
          turnNumber: 'خمسة',
          turnPhrase: tvConfig.announcementPhrase === 'turn_number' ? 'دور رقم' : 'مريض رقم',
          patientName: 'أحمد محمود',
          patientCode: '10045',
          destination: 'clinic',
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
          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            aria-pressed={showPreview}
            className="yc-dx-tool motion-press !h-9"
          >
            <Eye />
            <span className="hidden sm:inline">{isRtl ? 'المعاينة' : 'Preview'}</span>
          </button>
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

      {/* Live preview inside a TV frame */}
      {showPreview && (
        <div className="motion-enter mx-auto max-w-4xl">
          <div className="rounded-[1.75rem] bg-gradient-to-b from-[#1b2740] to-[#0b1220] p-2.5 shadow-2xl shadow-[#061A38]/30 sm:p-3">
            <ScaledTvFrame>
              <SmartHospitalTvDisplay
                slug={slug}
                clinic={clinic}
                tvConfig={tvConfig}
                themeMode={tvConfig.themeMode || 'dark'}
                activeBranchName={previewBranchName}
                currentTime="02:35 م"
                currentDateStr="الأحد، 6 ديسمبر 2026"
                currentPatient={{
                  id: 'preview-1',
                  queueNumber: 12,
                  patientName: 'محمد أحمد علي',
                  patientCode: '10042',
                  serviceName: 'كشف باطنة',
                  status: 'in_progress',
                }}
                nextWaitingPatients={[
                  { id: 'p2', queueNumber: 13, patientName: 'سارة محمود', patientCode: '10043', serviceName: 'كشف' },
                  { id: 'p3', queueNumber: 14, patientName: 'خالد حسن', patientCode: '10044', serviceName: 'استشارة' },
                  { id: 'p4', queueNumber: 15, patientName: 'منى إبراهيم', patientCode: '10045', serviceName: 'كشف' },
                ]}
                totalWaitingCount={3}
                labQueue={
                  canUseLab && tvConfig.showLabSection !== false
                    ? {
                        currentLabOrder: {
                          id: 'lab-1',
                          labQueueNumber: 4,
                          orderNumber: 'LAB-1004',
                          patientName: 'يوسف طارق',
                          patientCode: '10048',
                          status: 'sample_collected',
                        },
                        nextWaitingLabOrders: [
                          { id: 'l2', labQueueNumber: 5, orderNumber: 'LAB-1005', patientName: 'نور الهدى' },
                          { id: 'l3', labQueueNumber: 6, orderNumber: 'LAB-1006', patientName: 'عمر خالد' },
                        ],
                        totalWaitingLab: 2,
                      }
                    : null
                }
                wsConnected={true}
                isAudioEnabled={true}
                isFullscreen={false}
                activeAnnouncement={null}
                previewMode={true}
              />
            </ScaledTvFrame>
          </div>
          <div className="mx-auto h-3 w-40 rounded-b-2xl bg-gradient-to-b from-[#1b2740] to-transparent" aria-hidden />
        </div>
      )}

      <TvSettingsForm
        config={tvConfig}
        onChange={update}
        isRtl={isRtl}
        canUseLab={canUseLab}
        branches={branches}
        tDynamic={tDynamic}
        accentFallback={clinic?.primaryColor || '#087CF4'}
        onTestVoice={() => void handleTestVoice()}
        testingVoice={testingVoice}
      />
    </div>
  )
}
