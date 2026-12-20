'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { CalendarClock, ChevronDown, ChevronUp, Crown, Gift, RefreshCw } from 'lucide-react'
import { referralCopy } from '@/lib/copy/referrals'
import {
  computeSubscriptionBar,
  type SubscriptionBarInput,
  type SubscriptionBonusItem,
  type SubscriptionVipReward,
} from '@/lib/subscription-status'
import { DEFAULT_REFERRAL_SETTINGS, type PublicReferralSettings } from '@/lib/referrals/settings'

interface SubscriptionBarProps {
  slug: string
  clinic: (SubscriptionBarInput & { clinicName?: string }) | null
  language: string
  isRtl: boolean
  /** Opens the in-app upgrade modal; without it "renew" opens WhatsApp support. */
  onRenew?: () => void
}

interface BarData {
  settings: Pick<PublicReferralSettings, 'renewWarningDays' | 'renewDangerDays'>
  bonusItems: SubscriptionBonusItem[]
  vip: SubscriptionVipReward | null
  supportPhone: string
}

const cacheKey = (slug: string) => `yc_subbar_collapsed:${slug}`

/**
 * Doctor-only subscription strip under the top bar: plan, end date, days
 * left and a two-part progress bar (paid days in brand blue, bonus days in
 * cyan). The collapsed choice is saved on the server per user; localStorage
 * only avoids a flash before the server answers.
 */
export function SubscriptionBar({ slug, clinic, language, isRtl, onRenew }: SubscriptionBarProps) {
  const copy = referralCopy(language).subscriptionBar
  const [collapsed, setCollapsed] = useState(false)
  const [data, setData] = useState<BarData>({
    settings: {
      renewWarningDays: DEFAULT_REFERRAL_SETTINGS.renewWarningDays,
      renewDangerDays: DEFAULT_REFERRAL_SETTINGS.renewDangerDays,
    },
    bonusItems: [],
    vip: null,
    supportPhone: '201551007018',
  })
  const [bonusOpen, setBonusOpen] = useState(false)
  const bonusRef = useRef<HTMLDivElement>(null)
  const bonusPanelId = useId()

  useEffect(() => {
    try {
      if (localStorage.getItem(cacheKey(slug)) === '1') setCollapsed(true)
    } catch { /* private mode */ }
    let alive = true
    fetch(`/api/clinic/${encodeURIComponent(slug)}/ui-prefs`, { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!alive || !json?.success) return
        const serverCollapsed = json.prefs?.subscriptionBarCollapsed === true
        setCollapsed(serverCollapsed)
        try { localStorage.setItem(cacheKey(slug), serverCollapsed ? '1' : '0') } catch { /* ignore */ }
        setData((prev) => ({
          settings: {
            renewWarningDays: Number(json.settings?.renewWarningDays) || prev.settings.renewWarningDays,
            renewDangerDays: Number.isFinite(Number(json.settings?.renewDangerDays))
              ? Number(json.settings.renewDangerDays) : prev.settings.renewDangerDays,
          },
          bonusItems: Array.isArray(json.bonusItems) ? json.bonusItems : prev.bonusItems,
          vip: json.vip && typeof json.vip.until === 'string' ? json.vip : prev.vip,
          supportPhone: /^20\d{10}$/.test(String(json.supportPhone || '')) ? json.supportPhone : prev.supportPhone,
        }))
      })
      .catch(() => {})
    return () => { alive = false }
  }, [slug])

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev
      try { localStorage.setItem(cacheKey(slug), next ? '1' : '0') } catch { /* ignore */ }
      fetch(`/api/clinic/${encodeURIComponent(slug)}/ui-prefs`, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscriptionBarCollapsed: next }),
      }).catch(() => {})
      return next
    })
  }, [slug])

  // Close the bonus details on outside click or Esc.
  useEffect(() => {
    if (!bonusOpen) return
    const onDown = (e: MouseEvent) => {
      if (bonusRef.current && !bonusRef.current.contains(e.target as Node)) setBonusOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setBonusOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [bonusOpen])

  const state = useMemo(() => computeSubscriptionBar(clinic, {
    warningDays: data.settings.renewWarningDays,
    dangerDays: data.settings.renewDangerDays,
    bonusItems: data.bonusItems,
    vip: data.vip,
    fallbackPackageName: copy.defaultPackage,
  }), [clinic, data, copy.defaultPackage])

  const fmtDate = useCallback((day: string) => {
    try {
      return new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn', {
        day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
      }).format(new Date(`${day}T00:00:00Z`))
    } catch {
      return day
    }
  }, [language])

  if (!clinic) return null

  const tone = state.tone
  const shell =
    tone === 'expired' || tone === 'danger'
      ? 'bg-rose-50 border-rose-200 text-rose-900 dark:bg-rose-500/10 dark:border-rose-500/30 dark:text-rose-100'
      : tone === 'warning'
        ? 'bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-500/10 dark:border-amber-500/30 dark:text-amber-100'
        : 'bg-card/80 border-border/60 text-foreground'
  const paidColor =
    tone === 'expired' || tone === 'danger' ? 'bg-rose-500' : tone === 'warning' ? 'bg-amber-500' : 'bg-[#087CF4]'

  const remainingText =
    state.tone === 'open' ? copy.openEnded
      : clinic.isActive === false ? copy.suspended
        : state.daysLeft !== null && state.daysLeft < 0 ? copy.expired
          : state.daysLeft === 0 ? copy.endsToday
            : copy.daysLeft(state.daysLeft ?? 0)
  const planLabel = state.isTrial ? copy.trial : state.packageName

  const progress = state.endDate ? (
    <div
      className={`relative flex overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/10 ${collapsed ? 'h-1' : 'h-2'}`}
      role="img"
      aria-label={`${copy.paidPart(state.remainingPaidDays)}${state.remainingBonusDays ? `، ${copy.bonusBadge(state.remainingBonusDays)}` : ''}`}
    >
      <span className={`h-full ${paidColor} transition-[width] duration-500 motion-reduce:transition-none`} style={{ width: `${state.paidPercent}%` }} />
      {state.bonusPercent > 0 && (
        <span className="h-full bg-cyan-400 dark:bg-[#77E7FF] transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${state.bonusPercent}%` }} />
      )}
    </div>
  ) : null

  const renewButton = state.showRenew ? (
    <button
      type="button"
      onClick={() => {
        if (onRenew) return onRenew()
        const text = copy.renewMessage(String(clinic?.clinicName || slug))
        window.open(`https://wa.me/${data.supportPhone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer')
      }}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 font-black text-white shadow-sm transition-colors ${
        tone === 'warning' ? 'bg-amber-600 hover:bg-amber-700' : 'bg-rose-600 hover:bg-rose-700'
      } ${collapsed ? 'h-6 text-[11px]' : 'h-8 text-xs'}`}
    >
      <RefreshCw className="h-3.5 w-3.5" aria-hidden />
      {copy.renew}
    </button>
  ) : null

  const toggleButton = (
    <button
      type="button"
      onClick={toggleCollapsed}
      aria-expanded={!collapsed}
      aria-label={collapsed ? copy.expand : copy.collapse}
      title={collapsed ? copy.expand : copy.collapse}
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-black/5 hover:text-foreground dark:hover:bg-white/10"
    >
      {collapsed ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronUp className="h-4 w-4" aria-hidden />}
    </button>
  )

  if (collapsed) {
    return (
      <div
        role="region"
        aria-label={copy.region}
        data-subscription-bar="collapsed"
        data-tone={tone}
        className={`yc-subscription-bar flex h-8 shrink-0 items-center gap-2 border-b px-4 text-[11px] font-bold md:px-6 print:hidden ${shell}`}
      >
        <Crown className="h-3.5 w-3.5 shrink-0 text-[#087CF4]" aria-hidden />
        <span className="truncate">{planLabel}</span>
        <span className="text-muted-foreground" aria-hidden>·</span>
        <span className="shrink-0 tabular-nums">{remainingText}</span>
        <div className="hidden min-w-[60px] flex-1 sm:block">{progress}</div>
        <div className="flex-1 sm:hidden" />
        {renewButton}
        {toggleButton}
      </div>
    )
  }

  return (
    <div
      role="region"
      aria-label={copy.region}
      data-subscription-bar="expanded"
      data-tone={tone}
      className={`yc-subscription-bar shrink-0 border-b px-4 py-2 md:px-6 print:hidden ${shell}`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#087CF4]/10 text-[#087CF4]">
            <Crown className="h-4 w-4" aria-hidden />
          </span>
          <span className="truncate text-sm font-black">{planLabel}</span>
          {state.vip && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#061A38] px-2 py-0.5 text-[10px] font-black text-[#77E7FF]">
              <Crown className="h-3 w-3" aria-hidden /> {copy.vipBadge}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 text-xs font-bold">
          <CalendarClock className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden />
          {state.endDate && <span className="text-muted-foreground">{copy.endsOn(fmtDate(state.endDate))}</span>}
          {state.endDate && <span className="text-muted-foreground" aria-hidden>·</span>}
          <span className="tabular-nums">{remainingText}</span>
        </div>

        {progress && <div className="order-last w-full min-w-[120px] sm:order-none sm:w-auto sm:flex-1">{progress}</div>}

        <div className="ms-auto flex items-center gap-2 sm:ms-0">
          {state.remainingBonusDays > 0 && (
            <div className="relative" ref={bonusRef}>
              <button
                type="button"
                onClick={() => setBonusOpen((v) => !v)}
                aria-expanded={bonusOpen}
                aria-controls={bonusPanelId}
                className="inline-flex h-7 items-center gap-1 rounded-full border border-cyan-300 bg-cyan-50 px-2.5 text-[11px] font-black text-cyan-800 hover:bg-cyan-100 dark:border-cyan-400/40 dark:bg-cyan-400/10 dark:text-[#77E7FF]"
              >
                <Gift className="h-3.5 w-3.5" aria-hidden />
                {copy.bonusBadge(state.remainingBonusDays)}
              </button>
              {bonusOpen && (
                <div
                  id={bonusPanelId}
                  role="dialog"
                  aria-label={copy.bonusTitle}
                  className="absolute end-0 top-9 z-40 w-64 rounded-xl border border-border bg-popover p-3 text-start text-xs text-popover-foreground shadow-lg"
                >
                  <p className="mb-2 font-black">{copy.bonusTitle}</p>
                  <ul className="space-y-1.5">
                    {state.bonusItems.map((item, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <Gift className="mt-0.5 h-3 w-3 shrink-0 text-cyan-500" aria-hidden />
                        <span>{copy.bonusItem(item.days, isRtl ? item.labelAr : item.labelEn)}</span>
                      </li>
                    ))}
                  </ul>
                  {state.vip && (
                    <p className="mt-2 border-t border-border pt-2 text-muted-foreground">
                      {copy.vipBack(fmtDate(state.vip.untilDate), state.vip.originalPackageName)}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
          {state.vip && state.remainingBonusDays === 0 && (
            <span className="text-[11px] font-bold text-muted-foreground">
              {copy.vipBack(fmtDate(state.vip.untilDate), state.vip.originalPackageName)}
            </span>
          )}
          {renewButton}
          {toggleButton}
        </div>
      </div>
    </div>
  )
}
