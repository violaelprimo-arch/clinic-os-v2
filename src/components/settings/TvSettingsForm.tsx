'use client'

/**
 * One set of waiting-room screen controls, used by the settings page
 * (TvSettingsSection) and by the screen's own settings popup
 * (WaitingRoomTvClient), so both always edit the same fields the same way.
 */

import React, { useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  BellOff,
  Film,
  FlaskConical,
  Hash,
  Megaphone,
  Monitor,
  Moon,
  Music,
  Palette,
  Play,
  QrCode,
  ShieldCheck,
  Sun,
  User,
  Volume2,
  VolumeX,
} from 'lucide-react'
import type { TvConfig } from '@/lib/tv-config'
import { DEFAULT_TV_ANNOUNCEMENT_CONTENT } from '@/lib/clinic-erp'
import { TvContentSettings, TvMusicSettings } from './TvMediaSettings'
import { TvField, TvGroup, TvSegmented, TvToggle } from './TvSettingsControls'

type TabId = 'content' | 'music' | 'call' | 'look' | 'ticker'

export interface TvSettingsFormProps {
  slug: string
  config: TvConfig
  onChange: (patch: Partial<TvConfig>) => void
  isRtl: boolean
  /** Screen popup on the TV (dark glass look, no branch/colour controls). */
  variant?: 'page' | 'screen'
  dark?: boolean
  canUseLab?: boolean
  branches?: Array<{ id: string; name: string }>
  tDynamic?: (v: string) => string
  defaultTickerText?: string
  accentFallback?: string
  onTestVoice?: (gender: 'female' | 'male') => void
  onTestChime?: (sound: 'luxury' | 'classic') => void
  testingVoice?: boolean
}

export function TvSettingsForm({
  slug,
  config,
  onChange,
  isRtl,
  variant = 'page',
  dark = false,
  canUseLab = false,
  branches = [],
  tDynamic = (v) => v,
  defaultTickerText,
  accentFallback = '#087CF4',
  onTestVoice,
  onTestChime,
  testingVoice = false,
}: TvSettingsFormProps) {
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const content = { ...DEFAULT_TV_ANNOUNCEMENT_CONTENT, ...(config.announcementContent || {}) }
  const setContent = (patch: Partial<typeof content>) =>
    onChange({ announcementContent: { ...content, ...patch } })
  const privacy = config.displayPrivacyMode
  const [tab, setTab] = useState<TabId>('content')
  const inputCls = dark
    ? 'w-full rounded-2xl border border-white/10 bg-white/5 p-3 text-xs font-semibold text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#087CF4]'
    : 'yc-rx-input text-xs'
  const selectCls = dark
    ? 'h-10 w-full rounded-xl border border-white/10 bg-slate-800 px-3 text-xs font-bold text-white'
    : 'h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-bold'
  const tabs: Array<{ id: TabId; label: string; icon: React.ReactNode }> = [
    { id: 'content', label: L('المحتوى', 'Content'), icon: <Film /> },
    { id: 'music', label: L('الموسيقى', 'Music'), icon: <Music /> },
    { id: 'call', label: L('النداء', 'Calling'), icon: <Volume2 /> },
    { id: 'look', label: L('الشكل', 'Look'), icon: <Palette /> },
    { id: 'ticker', label: L('الشريط', 'Ticker'), icon: <Megaphone /> },
  ]

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label={L('إعدادات الشاشة', 'Screen settings')} className={`grid grid-cols-5 gap-1 rounded-2xl p-1 ${dark ? 'bg-white/5' : 'bg-secondary/70'}`}>
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`motion-press flex min-h-14 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl px-0.5 text-[0.6875rem] font-black transition-colors sm:text-xs [&_svg]:h-[1.125rem] [&_svg]:w-[1.125rem] ${
              tab === t.id
                ? 'bg-[#087CF4] text-white'
                : dark
                ? 'text-slate-300 hover:bg-white/5'
                : 'text-muted-foreground hover:bg-card hover:text-foreground'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      <button
        type="button"
        aria-pressed={config.media.muted}
        onClick={() => onChange({ media: { ...config.media, muted: !config.media.muted } })}
        className={`motion-press flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-2xl border-2 px-4 py-2 text-start transition-colors ${
          config.media.muted
            ? 'border-rose-500 bg-rose-500/10 text-rose-600 dark:text-rose-300'
            : dark
            ? 'border-white/10 hover:bg-white/5'
            : 'border-border bg-card hover:bg-secondary/60'
        }`}
      >
        {config.media.muted ? <VolumeX className="h-5 w-5 shrink-0" /> : <Volume2 className="h-5 w-5 shrink-0 text-[#087CF4]" />}
        <span>
          <span className="block text-sm font-black">
            {config.media.muted ? L('شغّل صوت الفيديو والموسيقى', 'Unmute video and music') : L('اكتم صوت الفيديو والموسيقى', 'Mute video and music')}
          </span>
          <span className="block text-[0.6875rem] font-semibold">
            {config.media.muted ? L('الصوت مكتوم الآن، والنداء شغال عادي', 'Muted now; patient calls are still heard') : L('النداء الصوتي مش بيتأثر', 'Patient calls are not affected')}
          </span>
        </span>
      </button>

      <div key={tab} role="tabpanel" className="motion-fade space-y-4">
        {tab === 'content' && <TvContentSettings config={config} onChange={onChange} isRtl={isRtl} dark={dark} />}
        {tab === 'music' && <TvMusicSettings slug={slug} config={config} onChange={onChange} isRtl={isRtl} dark={dark} />}
        {tab === 'call' && (
          <>
            <TvGroup dark={dark} icon={<Megaphone />} title={L('شكل النداء', 'Call animation')}>
              <TvSegmented
                dark={dark}
                name={L('شكل النداء', 'Call animation')}
                value={config.callEffect}
                onChange={(v) => onChange({ callEffect: v })}
                options={[
                  { value: 'full', label: L('يملى الشاشة وبعدها يرجع مكانه', 'Fill the screen, then fold back') },
                  { value: 'panel', label: L('جوه مربع الدور بس', 'Stay inside the call panel') },
                ]}
              />
              <TvField dark={dark} label={L('مدة ظهور النداء (ثانية)', 'Call time (sec)')}>
                <TvSegmented
                  dark={dark}
                  name={L('مدة النداء', 'Call time')}
                  value={config.callOverlayDurationSec || 6}
                  onChange={(v) => onChange({ callOverlayDurationSec: v })}
                  options={[4, 6, 8, 12].map((n) => ({ value: n, label: String(n) }))}
                />
              </TvField>
            </TvGroup>

            {/* 3. Voice call */}
            <TvGroup
              dark={dark}
              icon={<Volume2 />}
              title={L('النداء الصوتي', 'Voice call')}
              action={
                onTestVoice ? (
                  <button
                    type="button"
                    disabled={testingVoice}
                    onClick={() => onTestVoice(config.voiceGender)}
                    className="motion-press inline-flex h-8 items-center gap-1 rounded-xl border border-[#087CF4]/40 px-2.5 text-[0.6875rem] font-black text-[#087CF4] hover:bg-[#087CF4]/10 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {testingVoice ? L('بيشتغل...', 'Playing...') : L('جرّب', 'Test')}
                  </button>
                ) : null
              }
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <TvField dark={dark} label={L('الصوت', 'Voice')}>
                  <TvSegmented
                    dark={dark}
                    name={L('الصوت', 'Voice')}
                    value={config.voiceGender}
                    onChange={(v) => onChange({ voiceGender: v })}
                    options={[
                      { value: 'female', label: L('صوت أنثى', 'Female') },
                      { value: 'male', label: L('صوت ذكر', 'Male') },
                    ]}
                  />
                </TvField>
                <TvField dark={dark} label={L('صيغة النداء', 'Phrase')}>
                  <TvSegmented
                    dark={dark}
                    name={L('صيغة النداء', 'Phrase')}
                    value={config.announcementPhrase || 'patient_number'}
                    onChange={(v) => onChange({ announcementPhrase: v })}
                    options={[
                      { value: 'patient_number', label: L('مريض رقم', '"Patient no."') },
                      { value: 'turn_number', label: L('دور رقم', '"Turn no."') },
                    ]}
                  />
                </TvField>
                <TvField dark={dark} label={L('النبرة', 'Tone')}>
                  <TvSegmented
                    dark={dark}
                    name={L('النبرة', 'Tone')}
                    value={config.speechTone || 'calm'}
                    onChange={(v) => onChange({ speechTone: v })}
                    options={[
                      { value: 'calm', label: L('هادية', 'Calm') },
                      { value: 'natural', label: L('عادية', 'Natural') },
                      { value: 'quick', label: L('سريعة', 'Quick') },
                    ]}
                  />
                </TvField>
                <TvField dark={dark} label={L('تكرار النداء', 'Repeat')}>
                  <TvSegmented
                    dark={dark}
                    name={L('تكرار النداء', 'Repeat')}
                    value={config.voiceRepeatCount || 1}
                    onChange={(v) => onChange({ voiceRepeatCount: v })}
                    options={[1, 2, 3].map((n) => ({ value: n, label: `${n}×` }))}
                  />
                </TvField>
              </div>
              <TvField dark={dark} label={L('الرنة قبل النداء', 'Chime before the call')}>
                <TvSegmented
                  dark={dark}
                  name={L('الرنة', 'Chime')}
                  value={config.chimeSound || 'luxury'}
                  onChange={(v) => {
                    onChange({ chimeSound: v })
                    if (v !== 'none') onTestChime?.(v)
                  }}
                  options={[
                    { value: 'luxury', label: L('هادية', 'Soft'), icon: <Bell className="h-3.5 w-3.5" /> },
                    { value: 'classic', label: L('كلاسيك', 'Classic'), icon: <Bell className="h-3.5 w-3.5" /> },
                    { value: 'none', label: L('من غير', 'None'), icon: <BellOff className="h-3.5 w-3.5" /> },
                  ]}
                />
              </TvField>
              <TvField dark={dark} label={`${L('مستوى الصوت', 'Volume')}: ${Math.round((config.voiceVolume ?? 1) * 100)}%`}>
                <input
                  type="range"
                  min={0.2}
                  max={1}
                  step={0.1}
                  value={config.voiceVolume ?? 1}
                  onChange={(e) => onChange({ voiceVolume: parseFloat(e.target.value) })}
                  className="w-full cursor-pointer accent-[#087CF4]"
                  aria-label={L('مستوى الصوت', 'Volume')}
                />
              </TvField>
              <TvField dark={dark} label={L('النداء يقول', 'The call says')}>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { key: 'includeTurnNumber' as const, label: L('الكود', 'Code'), on: content.includeTurnNumber !== false },
                    { key: 'includePatientName' as const, label: L('الاسم', 'Name'), on: Boolean(content.includePatientName || config.announceName) },
                    { key: 'includeDestination' as const, label: canUseLab ? L('العيادة / المعمل', 'Clinic / lab') : L('العيادة', 'Clinic'), on: content.includeDestination !== false },
                  ].map((chip) => (
                    <button
                      key={chip.key}
                      type="button"
                      aria-pressed={chip.on}
                      onClick={() => {
                        const next = !chip.on
                        if (chip.key === 'includePatientName') {
                          onChange({ announceName: next, announcementContent: { ...content, includePatientName: next } })
                        } else {
                          setContent({ [chip.key]: next })
                        }
                      }}
                      className={`motion-press rounded-full border px-3 py-1.5 text-[0.6875rem] font-black transition-colors ${
                        chip.on
                          ? 'border-[#087CF4] bg-[#087CF4]/10 text-[#087CF4]'
                          : dark
                          ? 'border-white/10 text-slate-400 hover:text-white'
                          : 'border-border text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
                {Boolean(content.includePatientName || config.announceName) && privacy !== 'patient_name' && (
                  <p className={`mt-1.5 text-[0.6875rem] font-semibold ${dark ? 'text-amber-300' : 'text-amber-600'}`}>
                    {L('الاسم مش هيتقال غير لما تختار «الكود + الاسم» في الشكل.', 'The name is only spoken when “Code + name” is chosen under Look.')}
                  </p>
                )}
              </TvField>
            </TvGroup>
          </>
        )}
        {tab === 'look' && (
          <>
            {/* 1. What the screen shows */}
            <TvGroup dark={dark} icon={<Monitor />} title={L('العرض', 'Display')}>
              {variant === 'page' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <TvField dark={dark} label={L('الفرع المعروض', 'Branch shown')}>
                    <select value={config.branchId || 'all'} onChange={(e) => onChange({ branchId: e.target.value })} className={selectCls}>
                      <option value="all">{L('كل الفروع', 'All branches')}</option>
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>{tDynamic(b.name)}</option>
                      ))}
                    </select>
                  </TvField>
                  <TvField dark={dark} label={L('الأقسام', 'Sections')}>
                    <select value={config.displayMode || 'auto'} onChange={(e) => onChange({ displayMode: e.target.value as TvConfig['displayMode'] })} className={selectCls}>
                      <option value="auto">{canUseLab ? L('تلقائي حسب نشاط المعمل', 'Automatic (by lab activity)') : L('تلقائي', 'Automatic')}</option>
                      <option value="clinic_only">{L('الكشف بس', 'Clinic only')}</option>
                      {canUseLab && <option value="dual">{L('الكشف + المعمل', 'Clinic + lab')}</option>}
                      {canUseLab && <option value="lab_only">{L('المعمل بس', 'Lab only')}</option>}
                    </select>
                  </TvField>
                </div>
              )}
              <TvField dark={dark} label={L('خلفية الشاشة', 'Background')}>
                <TvSegmented
                  dark={dark}
                  name={L('المظهر', 'Theme')}
                  value={config.themeMode}
                  onChange={(v) => onChange({ themeMode: v })}
                  options={[
                    { value: 'light', label: L('أبيض', 'White'), icon: <Sun className="h-3.5 w-3.5" /> },
                    { value: 'dark', label: L('ليلي', 'Dark'), icon: <Moon className="h-3.5 w-3.5" /> },
                  ]}
                />
              </TvField>
              {variant === 'page' && (
                <>
                  <TvField dark={dark} label={L('الحركة على الشاشة', 'Screen motion')}>
                    <TvSegmented
                      dark={dark}
                      name={L('الحركة', 'Motion')}
                      value={config.motionLevel || 'full'}
                      onChange={(v) => onChange({ motionLevel: v })}
                      options={[
                        { value: 'full', label: L('كاملة', 'Full') },
                        { value: 'balanced', label: L('متوسطة', 'Balanced') },
                        { value: 'reduced', label: L('خفيفة', 'Light'), hint: L('للشاشات القديمة', 'For older TVs') },
                      ]}
                    />
                  </TvField>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TvField dark={dark} label={L('الأدوار القادمة المعروضة', 'Upcoming turns shown')}>
                      <TvSegmented
                        dark={dark}
                        name={L('الأدوار القادمة', 'Upcoming turns')}
                        value={config.nextCount || 5}
                        onChange={(v) => onChange({ nextCount: v })}
                        options={[3, 5, 7, 10].map((n) => ({ value: n, label: String(n) }))}
                      />
                    </TvField>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TvField dark={dark} label={L('لون الشاشة', 'Screen colour')}>
                      <label className="flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-border px-2">
                        <input
                          type="color"
                          value={config.clinicAccentColor || accentFallback}
                          onChange={(e) => onChange({ clinicAccentColor: e.target.value })}
                          className="h-7 w-7 cursor-pointer rounded-lg border-0 bg-transparent"
                        />
                        <span className="font-mono text-xs font-bold" dir="ltr">{config.clinicAccentColor || accentFallback}</span>
                      </label>
                    </TvField>
                    {canUseLab && (
                      <TvField dark={dark} label={L('لون المعمل', 'Lab colour')}>
                        <label className="flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-border px-2">
                          <input
                            type="color"
                            value={config.labAccentColor || config.clinicAccentColor || accentFallback}
                            onChange={(e) => onChange({ labAccentColor: e.target.value })}
                            className="h-7 w-7 cursor-pointer rounded-lg border-0 bg-transparent"
                          />
                          <span className="font-mono text-xs font-bold" dir="ltr">{config.labAccentColor || config.clinicAccentColor || accentFallback}</span>
                        </label>
                      </TvField>
                    )}
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <TvToggle
                      dark={dark}
                      checked={config.showBookingQr !== false}
                      onChange={(v) => onChange({ showBookingQr: v })}
                      icon={<QrCode className="h-4 w-4" />}
                      label={L('باركود الحجز', 'Booking QR code')}
                      hint={L('المريض يصوّره ويحجز', 'Patients scan it to book')}
                    />
                    {canUseLab && (
                      <TvToggle
                        dark={dark}
                        checked={config.showLabSection !== false}
                        onChange={(v) => onChange({ showLabSection: v })}
                        icon={<FlaskConical className="h-4 w-4" />}
                        label={L('قسم المعمل', 'Lab section')}
                      />
                    )}
                  </div>
                </>
              )}
            </TvGroup>

            {/* 2. Privacy */}
            <TvGroup dark={dark} icon={<ShieldCheck />} title={L('خصوصية المريض', 'Patient privacy')}>
              <TvField dark={dark} label={L('يظهر على الشاشة', 'Shown on screen')}>
                <TvSegmented
                  dark={dark}
                  name={L('يظهر على الشاشة', 'Shown on screen')}
                  value={privacy}
                  onChange={(v) => onChange({ displayPrivacyMode: v, showPatientName: v === 'patient_name' })}
                  options={[
                    { value: 'patient_code', label: L('كود المريض', 'Patient code'), icon: <Hash className="h-3.5 w-3.5" /> },
                    { value: 'patient_name', label: L('الكود + الاسم', 'Code + name'), icon: <User className="h-3.5 w-3.5" /> },
                    { value: 'turn_only', label: L('رقم الدور', 'Turn number') },
                  ]}
                />
              </TvField>
              <p className={`text-[0.6875rem] font-semibold ${dark ? 'text-slate-400' : 'text-muted-foreground'}`}>
                {privacy === 'turn_only'
                  ? L('مثال: C-5 للعيادة و L-2 للمعمل، بترتيب الدور.', 'For example C-5 for the clinic and L-2 for the lab, by turn.')
                  : privacy === 'patient_code'
                  ? L('مثال: C-1001 للعيادة و L-1005 للمعمل، من غير اسم.', 'For example C-1001 for the clinic and L-1005 for the lab, no name.')
                  : L('الاسم بيظهر لكل اللي في الصالة.', 'The name is visible to everyone in the room.')}
              </p>
            </TvGroup>
          </>
        )}
        {tab === 'ticker' && (
          <>
            {/* 4. Ticker + instructions */}
            <TvGroup dark={dark} icon={<Megaphone />} title={L('شريط الكلام المتحرك', 'Scrolling ticker')}>
              <TvToggle
                dark={dark}
                checked={config.showTicker}
                onChange={(v) => onChange({ showTicker: v })}
                label={L('إظهار الشريط', 'Show the ticker')}
                hint={L('سطر متحرك فوق أرقام العيادة', 'A moving line above the clinic numbers')}
              />
              <TvField dark={dark} label={L('الكلام', 'Text')}>
                <textarea
                  rows={2}
                  value={config.tickerText || ''}
                  onChange={(e) => onChange({ tickerText: e.target.value })}
                  placeholder={defaultTickerText || L('سيبه فاضي للترحيب الافتراضي باسم العيادة', 'Leave empty for the default welcome')}
                  className={`${inputCls} resize-none leading-relaxed`}
                />
              </TvField>
              <div className="grid gap-3 sm:grid-cols-2">
                <TvField dark={dark} label={L('اتجاه الحركة', 'Direction')}>
                  <TvSegmented
                    dark={dark}
                    name={L('اتجاه الحركة', 'Direction')}
                    value={config.tickerDirection || 'rtl'}
                    onChange={(v) => onChange({ tickerDirection: v })}
                    options={[
                      { value: 'rtl', label: L('لليسار', 'Leftward'), icon: <ArrowLeft className="h-3.5 w-3.5" /> },
                      { value: 'ltr', label: L('لليمين', 'Rightward'), icon: <ArrowRight className="h-3.5 w-3.5" /> },
                    ]}
                  />
                </TvField>
                <TvField dark={dark} label={L('السرعة', 'Speed')}>
                  <TvSegmented
                    dark={dark}
                    name={L('السرعة', 'Speed')}
                    value={config.tickerSpeed || 'normal'}
                    onChange={(v) => onChange({ tickerSpeed: v })}
                    options={[
                      { value: 'slow', label: L('بطيء', 'Slow') },
                      { value: 'normal', label: L('عادي', 'Normal') },
                      { value: 'fast', label: L('سريع', 'Fast') },
                    ]}
                  />
                </TvField>
              </div>
            </TvGroup>
          </>
        )}
      </div>
    </div>
  )
}
