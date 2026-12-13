'use client'

import React, { useState } from 'react'
import {
  Tv,
  Volume2,
  Sparkles,
  Eye,
  Save,
  Sun,
  Moon,
  FlaskConical,
  QrCode,
  Sliders,
  Megaphone,
  Play,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { isClinicFeatureEnabled } from '@/lib/featurePermissions'
import type { TvConfig } from '@/lib/tv-config'
import { SmartHospitalTvDisplay } from '@/components/tv/SmartHospitalTvDisplay'
import { buildVoiceAnnouncementText, DEFAULT_TV_ANNOUNCEMENT_CONTENT } from '@/lib/clinic-erp'
import { toast } from 'sonner'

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
      toast.error('تعذر تشغيل معاينة الصوت — تأكد من سماح المتصفح بتشغيل الصوت')
    } finally {
      setTestingVoice(false)
    }
  }

  if (!canUseTv) {
    return (
      <div className="yalla-card p-8 border border-rose-500/30 bg-rose-500/5 text-center space-y-2 rounded-3xl">
        <Tv className="w-10 h-10 text-rose-500 mx-auto" />
        <h3 className="text-lg font-black">شاشة النداء غير مفعلة لهذه العيادة</h3>
        <p className="text-xs text-muted-foreground">
          تم تعطيل شاشة النداء الآلي من إعدادات المالك أو باقة الاشتراك الحالية.
        </p>
      </div>
    )
  }

  const previewBranchName =
    tvConfig.branchId && tvConfig.branchId !== 'all'
      ? branches.find((b) => b.id === tvConfig.branchId)?.name || 'الفرع المحدد'
      : clinic?.branchName || 'الفرع الرئيسي'

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header + Save Action */}
      <div className="yalla-card p-5 border border-border rounded-3xl flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
            <Tv className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-black text-foreground">إعدادات شاشة النداء</h2>
            <p className="text-xs text-muted-foreground">
              تخصيص العرض الذكي، قسم المعمل، النداء الصوتي، الموشن جرافيك، والمعاينة الحية قبل الحفظ.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setShowPreview((v) => !v)}
            className="h-10 rounded-xl text-xs font-bold gap-1.5"
          >
            <Eye className="w-4 h-4" />
            <span>{showPreview ? 'إخفاء المعاينة' : 'إظهار المعاينة الحية'}</span>
          </Button>
          <Button
            type="button"
            onClick={onSave}
            disabled={isSaving}
            className="h-10 px-5 rounded-xl text-xs font-black gap-1.5"
          >
            <Save className="w-4 h-4" />
            <span>{isSaving ? 'جاري الحفظ...' : 'حفظ إعدادات الشاشة'}</span>
          </Button>
        </div>
      </div>

      {/* Live Real Preview */}
      {showPreview && (
        <div className="yalla-card p-4 border border-border rounded-3xl space-y-3">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-black text-primary flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" />
              <span>معاينة حية حقيقية لشاشة الانتظار قبل الحفظ</span>
            </span>
            <span className="text-[11px] text-muted-foreground font-bold">
              الوضع: {tvConfig.themeMode === 'dark' ? 'ليلي' : 'نهاري'} • الموشن: {tvConfig.motionLevel}
            </span>
          </div>
          <div className="overflow-hidden rounded-2xl border border-border/80">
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
          </div>
        </div>
      )}

      {/* Configuration Cards Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Display & Layout Card */}
        <div className="yalla-card p-5 border border-border rounded-3xl space-y-4">
          <h3 className="text-sm font-black flex items-center gap-2">
            <Sliders className="w-4 h-4 text-primary" />
            <span>العرض والخصوصية والمظهر</span>
          </h3>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">الفرع المعروض</Label>
              <select
                value={tvConfig.branchId || 'all'}
                onChange={(e) => update({ branchId: e.target.value })}
                className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
              >
                <option value="all">جميع الفروع</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold">طريقة عرض الشاشة</Label>
              <select
                value={tvConfig.displayMode || 'auto'}
                onChange={(e) => update({ displayMode: e.target.value as TvConfig['displayMode'] })}
                className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
              >
                <option value="auto">تلقائي حسب نشاط المعمل</option>
                <option value="clinic_only">الكشف الطبي فقط</option>
                {canUseLab && <option value="dual">مزدوج (الكشف + المعمل)</option>}
                {canUseLab && <option value="lab_only">معمل التحاليل فقط</option>}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold">عرض هوية المريض</Label>
              <select
                value={tvConfig.displayPrivacyMode || 'turn_only'}
                onChange={(e) => {
                  const val = e.target.value as TvConfig['displayPrivacyMode']
                  update({
                    displayPrivacyMode: val,
                    showPatientName: val === 'patient_name',
                  })
                }}
                className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
              >
                <option value="turn_only">رقم الدور فقط (أقصى خصوصية)</option>
                <option value="patient_code">رقم الدور + كود المريض</option>
                <option value="patient_name">رقم الدور + اسم المريض</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold">مستوى الموشن جرافيك</Label>
              <select
                value={tvConfig.motionLevel || 'full'}
                onChange={(e) => update({ motionLevel: e.target.value as TvConfig['motionLevel'] })}
                className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
              >
                <option value="full">كامل (تأثيرات سينمائية كاملة)</option>
                <option value="balanced">متوازن (مناسب للشاشات المتوسطة)</option>
                <option value="reduced">خفيف (للتلفزيونات القديمة)</option>
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">مدة نافذة النداء السينمائية (ثوانٍ)</Label>
              <Input
                type="number"
                min={3}
                max={15}
                value={tvConfig.callOverlayDurationSec || 6}
                onChange={(e) => update({ callOverlayDurationSec: Number(e.target.value) || 6 })}
                className="h-10 rounded-xl font-mono text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold">عدد الأدوار القادمة المعروضة</Label>
              <Input
                type="number"
                min={3}
                max={10}
                value={tvConfig.nextCount || 5}
                onChange={(e) => update({ nextCount: Number(e.target.value) || 5 })}
                className="h-10 rounded-xl font-mono text-xs"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">لون قسم الكشف</Label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={tvConfig.clinicAccentColor || clinic?.primaryColor || '#087CF4'}
                  onChange={(e) => update({ clinicAccentColor: e.target.value })}
                  className="w-10 h-10 rounded-xl border border-border cursor-pointer"
                />
                <Input
                  value={tvConfig.clinicAccentColor || clinic?.primaryColor || '#087CF4'}
                  onChange={(e) => update({ clinicAccentColor: e.target.value })}
                  className="h-10 rounded-xl font-mono text-xs"
                />
              </div>
            </div>

            {canUseLab && (
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">لون قسم المعمل</Label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={tvConfig.labAccentColor || '#14B8A6'}
                    onChange={(e) => update({ labAccentColor: e.target.value })}
                    className="w-10 h-10 rounded-xl border border-border cursor-pointer"
                  />
                  <Input
                    value={tvConfig.labAccentColor || '#14B8A6'}
                    onChange={(e) => update({ labAccentColor: e.target.value })}
                    className="h-10 rounded-xl font-mono text-xs"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => update({ themeMode: tvConfig.themeMode === 'dark' ? 'light' : 'dark' })}
              className="flex items-center gap-2 px-3.5 py-2 rounded-xl border border-border bg-secondary/50 text-xs font-bold cursor-pointer"
            >
              {tvConfig.themeMode === 'dark' ? <Moon className="w-4 h-4 text-amber-400" /> : <Sun className="w-4 h-4 text-amber-500" />}
              <span>{tvConfig.themeMode === 'dark' ? 'الوضع الليلي (مفعل)' : 'الوضع النهاري (مفعل)'}</span>
            </button>

            <button
              type="button"
              onClick={() => update({ showBookingQr: !tvConfig.showBookingQr })}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                tvConfig.showBookingQr ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-secondary/40 text-muted-foreground'
              }`}
            >
              <QrCode className="w-4 h-4" />
              <span>{tvConfig.showBookingQr ? 'إظهار باركود الحجز: مفعل' : 'إظهار باركود الحجز: مخفي'}</span>
            </button>

            {canUseLab && (
              <button
                type="button"
                onClick={() => update({ showLabSection: !tvConfig.showLabSection })}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-bold cursor-pointer ${
                  tvConfig.showLabSection !== false
                    ? 'border-teal-500 bg-teal-500/10 text-teal-600'
                    : 'border-border bg-secondary/40 text-muted-foreground'
                }`}
              >
                <FlaskConical className="w-4 h-4" />
                <span>{tvConfig.showLabSection !== false ? 'قسم المعمل: ظاهر' : 'قسم المعمل: مخفي'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Voice & Ticker Card */}
        <div className="yalla-card p-5 border border-border rounded-3xl space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-primary" />
              <span>إعدادات النداء الصوتي وشريط الأخبار</span>
            </h3>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={testingVoice}
              onClick={handleTestVoice}
              className="h-8 rounded-xl text-[11px] font-black gap-1 border-primary/40 text-primary"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{testingVoice ? 'جاري التشغيل...' : 'تجربة الصوت'}</span>
            </Button>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">جنس الصوت</Label>
              <select
                value={tvConfig.voiceGender}
                onChange={(e) => update({ voiceGender: e.target.value as 'female' | 'male' })}
                className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
              >
                <option value="female">صوت أنثوي (سلمى - مصري)</option>
                <option value="male">صوت ذكوري (شاكر - مصري)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold">رنين التنبيه قبل النداء</Label>
              <select
                value={tvConfig.chimeSound}
                onChange={(e) => update({ chimeSound: e.target.value as TvConfig['chimeSound'] })}
                className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
              >
                <option value="luxury">رنين المستشفيات الفاخر</option>
                <option value="classic">رنين كلاسيكي</option>
                <option value="none">بدون رنين</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold">سرعة ونبرة النطق</Label>
              <select
                value={tvConfig.speechTone}
                onChange={(e) => update({ speechTone: e.target.value as TvConfig['speechTone'] })}
                className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
              >
                <option value="calm">هادئ وواضح</option>
                <option value="natural">متزن إذاعي</option>
                <option value="quick">سريع</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold">عدد مرات تكرار النداء</Label>
              <select
                value={tvConfig.voiceRepeatCount || 1}
                onChange={(e) => update({ voiceRepeatCount: Number(e.target.value) || 1 })}
                className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
              >
                <option value={1}>مرة واحدة</option>
                <option value={2}>مرتان</option>
                <option value={3}>3 مرات</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold">
              <span>مستوى الصوت</span>
              <span className="font-mono">{Math.round((tvConfig.voiceVolume ?? 1) * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.2}
              max={1}
              step={0.1}
              value={tvConfig.voiceVolume ?? 1}
              onChange={(e) => update({ voiceVolume: parseFloat(e.target.value) })}
              className="w-full accent-primary cursor-pointer"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-bold flex items-center gap-1.5">
              <Megaphone className="w-3.5 h-3.5 text-primary" />
              <span>شريط الأخبار والإعلانات المتحرك</span>
            </Label>
            <textarea
              rows={2}
              value={tvConfig.tickerText || ''}
              onChange={(e) => update({ tickerText: e.target.value })}
              placeholder="اتركه فارغاً لاستخدام النص الترحيبي الافتراضي..."
              className="w-full rounded-xl border border-border bg-background p-2.5 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-bold">التعليمات الطبية بصالة الانتظار</Label>
            <textarea
              rows={2}
              value={tvConfig.instructionsText || ''}
              onChange={(e) => update({ instructionsText: e.target.value })}
              placeholder="اتركه فارغاً لاستخدام التعليمات الافتراضية..."
              className="w-full rounded-xl border border-border bg-background p-2.5 text-xs"
            />
          </div>
        </div>
      </div>
    </div>
  )
}
