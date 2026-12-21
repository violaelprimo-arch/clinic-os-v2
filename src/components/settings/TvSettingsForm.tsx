'use client'

/**
 * One set of waiting-room screen controls, used by the settings page
 * (TvSettingsSection) and by the screen's own settings popup
 * (WaitingRoomTvClient), so both always edit the same fields the same way.
 */

import React from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  BellOff,
  FlaskConical,
  Hash,
  Megaphone,
  Monitor,
  Moon,
  Play,
  QrCode,
  ShieldCheck,
  Sun,
  User,
  Volume2,
} from 'lucide-react'
import type { TvConfig } from '@/lib/tv-config'
import { DEFAULT_TV_ANNOUNCEMENT_CONTENT } from '@/lib/clinic-erp'

type Option<T extends string | number> = { value: T; label: string; icon?: React.ReactNode; hint?: string }

export function TvSegmented<T extends string | number>({
  value,
  options,
  onChange,
  name,
  dark = false,
}: {
  value: T
  options: Option<T>[]
  onChange: (v: T) => void
  name: string
  dark?: boolean
}) {
  return (
    <div
      role="radiogroup"
      aria-label={name}
      className={`grid gap-1 rounded-2xl p-1 ${dark ? 'bg-white/5' : 'bg-secondary/70'}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o) => {
        const active = o.value === value
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            title={o.hint}
            className={`motion-press flex min-h-9 items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-center text-[0.6875rem] font-black leading-tight transition-colors ${
              active
                ? 'bg-[#087CF4] text-white shadow-sm shadow-[#087CF4]/30'
                : dark
                ? 'text-slate-300 hover:bg-white/5 hover:text-white'
                : 'text-muted-foreground hover:bg-card hover:text-foreground'
            }`}
          >
            {o.icon}
            <span>{o.label}</span>
          </button>
        )
      })}
    </div>
  )
}

export function TvToggle({
  checked,
  onChange,
  label,
  hint,
  icon,
  dark = false,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  hint?: string
  icon?: React.ReactNode
  dark?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`flex w-full items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-start transition-colors ${
        dark ? 'border-white/10 hover:bg-white/5' : 'border-border hover:bg-secondary/50'
      }`}
    >
      {icon && <span className={`shrink-0 ${checked ? 'text-[#087CF4]' : dark ? 'text-slate-400' : 'text-muted-foreground'}`}>{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-black">{label}</span>
        {hint && <span className={`block text-[0.6875rem] font-semibold ${dark ? 'text-slate-400' : 'text-muted-foreground'}`}>{hint}</span>}
      </span>
      <span
        aria-hidden
        className={`relative h-6 w-10 shrink-0 rounded-full transition-colors duration-200 ${checked ? 'bg-[#087CF4]' : dark ? 'bg-white/15' : 'bg-slate-300 dark:bg-slate-600'}`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 [inset-inline-start:0.125rem] ${
            checked ? 'translate-x-4 rtl:-translate-x-4' : ''
          }`}
        />
      </span>
    </button>
  )
}

function Group({ title, icon, children, dark, action }: { title: string; icon: React.ReactNode; children: React.ReactNode; dark?: boolean; action?: React.ReactNode }) {
  return (
    <section className={dark ? 'space-y-3 rounded-3xl border border-white/10 bg-white/[0.03] p-4' : 'yc-sec space-y-3 p-4 sm:p-5'}>
      <div className="flex items-center gap-2.5">
        <span className={dark ? 'grid h-8 w-8 place-items-center rounded-xl bg-[#087CF4]/20 text-[#77E7FF] [&_svg]:h-4 [&_svg]:w-4' : 'yc-sec-icon'}>{icon}</span>
        <h3 className="flex-1 text-sm font-black">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

function Field({ label, children, dark }: { label: string; children: React.ReactNode; dark?: boolean }) {
  return (
    <div className="space-y-1.5">
      <span className={`block text-[0.6875rem] font-bold ${dark ? 'text-slate-400' : 'text-muted-foreground'}`}>{label}</span>
      {children}
    </div>
  )
}

export interface TvSettingsFormProps {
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
  defaultInstructionsText?: string
  accentFallback?: string
  onTestVoice?: (gender: 'female' | 'male') => void
  onTestChime?: (sound: 'luxury' | 'classic') => void
  testingVoice?: boolean
}

export function TvSettingsForm({
  config,
  onChange,
  isRtl,
  variant = 'page',
  dark = false,
  canUseLab = false,
  branches = [],
  tDynamic = (v) => v,
  defaultTickerText,
  defaultInstructionsText,
  accentFallback = '#087CF4',
  onTestVoice,
  onTestChime,
  testingVoice = false,
}: TvSettingsFormProps) {
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const content = { ...DEFAULT_TV_ANNOUNCEMENT_CONTENT, ...(config.announcementContent || {}) }
  const setContent = (patch: Partial<typeof content>) =>
    onChange({ announcementContent: { ...content, ...patch } })
  const privacy = config.displayPrivacyMode || (config.showPatientName ? 'patient_name' : 'turn_only')
  const inputCls = dark
    ? 'w-full rounded-2xl border border-white/10 bg-white/5 p-3 text-xs font-semibold text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#087CF4]'
    : 'yc-rx-input text-xs'
  const selectCls = dark
    ? 'h-10 w-full rounded-xl border border-white/10 bg-slate-800 px-3 text-xs font-bold text-white'
    : 'h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-bold'

  return (
    <div className={`grid items-start gap-4 ${variant === 'page' ? 'lg:grid-cols-2' : ''}`}>
      {/* 1. What the screen shows */}
      <Group dark={dark} icon={<Monitor />} title={L('العرض', 'Display')}>
        {variant === 'page' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field dark={dark} label={L('الفرع المعروض', 'Branch shown')}>
              <select value={config.branchId || 'all'} onChange={(e) => onChange({ branchId: e.target.value })} className={selectCls}>
                <option value="all">{L('كل الفروع', 'All branches')}</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>{tDynamic(b.name)}</option>
                ))}
              </select>
            </Field>
            <Field dark={dark} label={L('الأقسام', 'Sections')}>
              <select value={config.displayMode || 'auto'} onChange={(e) => onChange({ displayMode: e.target.value as TvConfig['displayMode'] })} className={selectCls}>
                <option value="auto">{canUseLab ? L('تلقائي حسب نشاط المعمل', 'Automatic (by lab activity)') : L('تلقائي', 'Automatic')}</option>
                <option value="clinic_only">{L('الكشف بس', 'Clinic only')}</option>
                {canUseLab && <option value="dual">{L('الكشف + المعمل', 'Clinic + lab')}</option>}
                {canUseLab && <option value="lab_only">{L('المعمل بس', 'Lab only')}</option>}
              </select>
            </Field>
          </div>
        )}
        <Field dark={dark} label={L('المظهر', 'Theme')}>
          <TvSegmented
            dark={dark}
            name={L('المظهر', 'Theme')}
            value={config.themeMode || 'dark'}
            onChange={(v) => onChange({ themeMode: v })}
            options={[
              { value: 'dark', label: L('ليلي', 'Dark'), icon: <Moon className="h-3.5 w-3.5" /> },
              { value: 'light', label: L('نهاري', 'Light'), icon: <Sun className="h-3.5 w-3.5" /> },
            ]}
          />
        </Field>
        {variant === 'page' && (
          <>
            <Field dark={dark} label={L('الحركة على الشاشة', 'Screen motion')}>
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
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field dark={dark} label={L('الأدوار القادمة المعروضة', 'Upcoming turns shown')}>
                <TvSegmented
                  dark={dark}
                  name={L('الأدوار القادمة', 'Upcoming turns')}
                  value={config.nextCount || 5}
                  onChange={(v) => onChange({ nextCount: v })}
                  options={[3, 5, 7, 10].map((n) => ({ value: n, label: String(n) }))}
                />
              </Field>
              <Field dark={dark} label={L('مدة ظهور النداء (ثانية)', 'Call banner time (sec)')}>
                <TvSegmented
                  dark={dark}
                  name={L('مدة النداء', 'Call time')}
                  value={config.callOverlayDurationSec || 6}
                  onChange={(v) => onChange({ callOverlayDurationSec: v })}
                  options={[4, 6, 8, 12].map((n) => ({ value: n, label: String(n) }))}
                />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field dark={dark} label={L('لون الكشف', 'Clinic colour')}>
                <label className="flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-border px-2">
                  <input
                    type="color"
                    value={config.clinicAccentColor || accentFallback}
                    onChange={(e) => onChange({ clinicAccentColor: e.target.value })}
                    className="h-7 w-7 cursor-pointer rounded-lg border-0 bg-transparent"
                  />
                  <span className="font-mono text-xs font-bold" dir="ltr">{config.clinicAccentColor || accentFallback}</span>
                </label>
              </Field>
              {canUseLab && (
                <Field dark={dark} label={L('لون المعمل', 'Lab colour')}>
                  <label className="flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-border px-2">
                    <input
                      type="color"
                      value={config.labAccentColor || '#14B8A6'}
                      onChange={(e) => onChange({ labAccentColor: e.target.value })}
                      className="h-7 w-7 cursor-pointer rounded-lg border-0 bg-transparent"
                    />
                    <span className="font-mono text-xs font-bold" dir="ltr">{config.labAccentColor || '#14B8A6'}</span>
                  </label>
                </Field>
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
      </Group>

      {/* 2. Privacy */}
      <Group dark={dark} icon={<ShieldCheck />} title={L('خصوصية المريض', 'Patient privacy')}>
        <Field dark={dark} label={L('يظهر على الشاشة', 'Shown on screen')}>
          <TvSegmented
            dark={dark}
            name={L('يظهر على الشاشة', 'Shown on screen')}
            value={privacy}
            onChange={(v) => onChange({ displayPrivacyMode: v, showPatientName: v === 'patient_name' })}
            options={[
              { value: 'turn_only', label: L('رقم الدور', 'Turn no.'), icon: <Hash className="h-3.5 w-3.5" /> },
              { value: 'patient_code', label: L('الدور + الكود', 'Turn + code') },
              { value: 'patient_name', label: L('الدور + الاسم', 'Turn + name'), icon: <User className="h-3.5 w-3.5" /> },
            ]}
          />
        </Field>
        <p className={`text-[0.6875rem] font-semibold ${dark ? 'text-slate-400' : 'text-muted-foreground'}`}>
          {privacy === 'turn_only'
            ? L('أعلى خصوصية: رقم الدور بس.', 'Most private: turn number only.')
            : privacy === 'patient_code'
            ? L('رقم الدور وكود المريض من غير اسم.', 'Turn number and patient code, no name.')
            : L('الاسم بيظهر لكل اللي في الصالة.', 'The name is visible to everyone in the room.')}
        </p>
      </Group>

      {/* 3. Voice call */}
      <Group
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
          <Field dark={dark} label={L('الصوت', 'Voice')}>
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
          </Field>
          <Field dark={dark} label={L('صيغة النداء', 'Phrase')}>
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
          </Field>
          <Field dark={dark} label={L('النبرة', 'Tone')}>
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
          </Field>
          <Field dark={dark} label={L('تكرار النداء', 'Repeat')}>
            <TvSegmented
              dark={dark}
              name={L('تكرار النداء', 'Repeat')}
              value={config.voiceRepeatCount || 1}
              onChange={(v) => onChange({ voiceRepeatCount: v })}
              options={[1, 2, 3].map((n) => ({ value: n, label: `${n}×` }))}
            />
          </Field>
        </div>
        <Field dark={dark} label={L('الرنة قبل النداء', 'Chime before the call')}>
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
        </Field>
        <Field dark={dark} label={`${L('مستوى الصوت', 'Volume')} · ${Math.round((config.voiceVolume ?? 1) * 100)}%`}>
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
        </Field>
        <Field dark={dark} label={L('النداء يقول', 'The call says')}>
          <div className="flex flex-wrap gap-1.5">
            {[
              { key: 'includeTurnNumber' as const, label: L('رقم الدور', 'Turn no.'), on: content.includeTurnNumber !== false },
              { key: 'includePatientName' as const, label: L('الاسم', 'Name'), on: Boolean(content.includePatientName || config.announceName) },
              { key: 'includePatientCode' as const, label: L('الكود', 'Code'), on: Boolean(content.includePatientCode) },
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
              {L('الاسم مش هيتقال غير لما تختار «اسم المريض» في الخصوصية فوق.', 'The name is only spoken when privacy is set to "Patient name" above.')}
            </p>
          )}
          {Boolean(content.includePatientCode) && privacy === 'turn_only' && (
            <p className={`mt-1.5 text-[0.6875rem] font-semibold ${dark ? 'text-amber-300' : 'text-amber-600'}`}>
              {L('الكود مش هيتقال لما الخصوصية «رقم الدور بس».', 'The code is not spoken when privacy is "Turn only".')}
            </p>
          )}
        </Field>
      </Group>

      {/* 4. Ticker + instructions */}
      <Group dark={dark} icon={<Megaphone />} title={L('الشريط والتعليمات', 'Ticker & instructions')}>
        <Field dark={dark} label={L('الشريط المتحرك تحت', 'Scrolling ticker')}>
          <textarea
            rows={2}
            value={config.tickerText || ''}
            onChange={(e) => onChange({ tickerText: e.target.value })}
            placeholder={defaultTickerText || L('سيبه فاضي للترحيب الافتراضي باسم العيادة', 'Leave empty for the default welcome')}
            className={`${inputCls} resize-none leading-relaxed`}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field dark={dark} label={L('اتجاه الحركة', 'Direction')}>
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
          </Field>
          <Field dark={dark} label={L('السرعة', 'Speed')}>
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
          </Field>
        </div>
        <Field dark={dark} label={L('تعليمات صالة الانتظار', 'Waiting-room instructions')}>
          <textarea
            rows={2}
            value={config.instructionsText || ''}
            onChange={(e) => onChange({ instructionsText: e.target.value })}
            placeholder={defaultInstructionsText || L('سيبه فاضي للتعليمات الافتراضية', 'Leave empty for the default instructions')}
            className={`${inputCls} resize-none leading-relaxed`}
          />
        </Field>
      </Group>
    </div>
  )
}

