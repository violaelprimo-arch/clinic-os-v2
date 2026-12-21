'use client'

import { useCallback, useEffect, useState } from 'react'
import { Gift, Loader2, RotateCcw, Save } from 'lucide-react'
import { toast } from 'sonner'
import { useLanguage } from '@/context/LanguageContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { referralCopy } from '@/lib/copy/referrals'
import {
  DEFAULT_REFERRAL_SETTINGS,
  REFERRAL_SETTING_LIMITS,
  normalizeReferralSettings,
  type ReferralSettings,
} from '@/lib/referrals/settings'

type NumericKey = keyof typeof REFERRAL_SETTING_LIMITS

const GROUPS: Array<{ id: 'invites' | 'confirm' | 'ladder' | 'bar'; keys: NumericKey[] }> = [
  { id: 'invites', keys: ['inviteeTrialDays', 'slotsPerCycle', 'staleDays', 'maxReplacementsPerSlot', 'nudgeIntervalDays', 'maxInvitesPerDay'] },
  { id: 'confirm', keys: ['minRealPatients', 'refundWindowDays', 'sameDeviceWindowDays'] },
  { id: 'ladder', keys: ['tier1Confirmed', 'tier1Days', 'tier2Confirmed', 'tier2Days', 'tier3Confirmed', 'tier3VipDays'] },
  { id: 'bar', keys: ['renewWarningDays', 'renewDangerDays'] },
]

/** Owner panel: every referral program and subscription bar number. */
export function OwnerReferralSettings() {
  const { language, dir } = useLanguage()
  const copy = referralCopy(language).ownerSettings
  const [settings, setSettings] = useState<ReferralSettings>({ ...DEFAULT_REFERRAL_SETTINGS })
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [packages, setPackages] = useState<Array<{ id: string; name: string }>>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [loadError, setLoadError] = useState(false)

  const applyLoaded = (value: ReferralSettings) => {
    setSettings(value)
    setDraft(Object.fromEntries(Object.keys(REFERRAL_SETTING_LIMITS).map((k) => [k, String(value[k as NumericKey])])))
  }

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(false)
    try {
      const res = await fetch('/api/owner/referral-settings', { credentials: 'same-origin', cache: 'no-store' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json?.success) throw new Error(json?.error || 'LOAD_FAILED')
      const parsed = normalizeReferralSettings(json.settings)
      applyLoaded(parsed.ok ? parsed.value : { ...DEFAULT_REFERRAL_SETTINGS })
      setPackages(Array.isArray(json.packages) ? json.packages : [])
    } catch {
      setLoadError(true)
      applyLoaded({ ...DEFAULT_REFERRAL_SETTINGS })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const buildCandidate = () => {
    const candidate: Record<string, unknown> = { enabled: settings.enabled, vipPackageId: settings.vipPackageId }
    for (const key of Object.keys(REFERRAL_SETTING_LIMITS)) {
      const raw = (draft[key] ?? '').trim()
      candidate[key] = raw === '' ? NaN : Number(raw)
    }
    return candidate
  }

  const errorText = (errors: Array<{ key: string; code: string }>) => {
    const first = errors[0]
    if (!first) return copy.errors.invalid
    if (first.key === 'ladder') return copy.errors.ladder
    if (first.key === 'renew') return copy.errors.renew
    const label = copy.fields[first.key as keyof ReferralSettings] || first.key
    return `${first.code === 'range' ? copy.errors.range : copy.errors.invalid}: ${label}`
  }

  const save = async () => {
    const candidate = buildCandidate()
    const local = normalizeReferralSettings(candidate, true)
    if (!local.ok) {
      toast.error(errorText(local.errors))
      return
    }
    setSaving(true)
    try {
      const res = await fetch('/api/owner/referral-settings', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(local.value),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json?.success) {
        toast.error(Array.isArray(json?.errors) ? errorText(json.errors) : (json?.error || copy.loadError))
        return
      }
      applyLoaded(json.settings)
      toast.success(copy.saved)
    } catch {
      toast.error(copy.loadError)
    } finally {
      setSaving(false)
    }
  }

  const resetDefaults = () => applyLoaded({ ...DEFAULT_REFERRAL_SETTINGS, vipPackageId: settings.vipPackageId })

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-muted-foreground" dir={dir}>
        <Loader2 className="h-6 w-6 animate-spin" aria-hidden />
      </div>
    )
  }

  return (
    <div className="motion-enter space-y-5" dir={dir} data-owner-referral-settings="">
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-card md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#087CF4]/10 text-[#087CF4]">
            <Gift className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <h2 className="text-base font-black text-foreground">{copy.title}</h2>
            <p className="mt-0.5 max-w-2xl text-xs leading-relaxed text-muted-foreground">{copy.intro}</p>
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" onClick={resetDefaults} className="h-10 rounded-xl text-xs font-bold">
            <RotateCcw className="me-1.5 h-4 w-4" aria-hidden /> {copy.reset}
          </Button>
          <Button onClick={save} disabled={saving} data-primary="" className="motion-press h-10 rounded-xl bg-[#087CF4] px-4 text-sm font-black text-white hover:bg-[#0769D1]">
            {saving ? <Loader2 className="me-1.5 h-4 w-4 animate-spin" aria-hidden /> : <Save className="me-1.5 h-4 w-4" aria-hidden />}
            {copy.save}
          </Button>
        </div>
      </div>

      {loadError && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-900">{copy.loadError}</div>
      )}

      <div className="yalla-card flex items-center justify-between gap-4 rounded-2xl border border-border/70 bg-card p-4">
        <div>
          <Label htmlFor="referrals-enabled" className="text-sm font-black">{copy.enabled}</Label>
          <p className="mt-0.5 text-xs text-muted-foreground">{copy.enabledHint}</p>
        </div>
        <Switch
          id="referrals-enabled"
          checked={settings.enabled}
          onCheckedChange={(checked: boolean) => setSettings((s) => ({ ...s, enabled: checked }))}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {GROUPS.map((group) => (
          <section key={group.id} className="yalla-card rounded-2xl border border-border/70 bg-card p-4">
            <h3 className="mb-3 text-sm font-black text-foreground">{copy.groups[group.id]}</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {group.keys.map((key) => {
                const [min, max] = REFERRAL_SETTING_LIMITS[key]
                const id = `referral-setting-${key}`
                return (
                  <div key={key} className="space-y-1">
                    <Label htmlFor={id} className="text-xs font-bold text-muted-foreground">{copy.fields[key]}</Label>
                    <Input
                      id={id}
                      type="number"
                      inputMode="numeric"
                      min={min}
                      max={max}
                      step={1}
                      value={draft[key] ?? ''}
                      onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
                      className="h-10 rounded-xl tabular-nums"
                    />
                  </div>
                )
              })}
              {group.id === 'ladder' && (
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="referral-setting-vip" className="text-xs font-bold text-muted-foreground">{copy.fields.vipPackageId}</Label>
                  <select
                    id="referral-setting-vip"
                    value={settings.vipPackageId}
                    onChange={(e) => setSettings((s) => ({ ...s, vipPackageId: e.target.value }))}
                    className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm"
                  >
                    <option value="">{copy.vipNone}</option>
                    {packages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </div>
              )}
            </div>
            <p className="mt-3 text-[0.6875rem] leading-relaxed text-muted-foreground">
              {group.id === 'confirm' ? copy.realPatientHint
                : group.id === 'ladder' ? copy.ladderHint
                  : group.id === 'invites' ? copy.trialHint : null}
            </p>
          </section>
        ))}
      </div>
    </div>
  )
}
