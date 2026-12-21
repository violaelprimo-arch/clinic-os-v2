'use client'

import { useEffect } from 'react'
import { CircleHelp, RotateCcw } from 'lucide-react'
import { useLanguage } from '@/context/LanguageContext'
import { Switch } from '@/components/ui/switch'
import { referralCopy } from '@/lib/copy/referrals'
import { saveUiPref, setUiPrefsSlug, useShowHelpIcons } from '@/lib/ui-prefs-client'
import { requestTour } from './TourHost'

/**
 * "?" in the clinic header: one tap explains the page you are on (its page
 * tour, or the general tour where a page has none). Replaying the general
 * tour and the help icons switch live in Settings.
 */
export function HelpMenu({ slug, hasPageTour }: { slug: string; hasPageTour: boolean }) {
  const { language } = useLanguage()
  const copy = referralCopy(language).help
  useEffect(() => { setUiPrefsSlug(slug) }, [slug])
  const label = hasPageTour ? copy.explainPage : copy.restartTour

  return (
    <div className="relative" data-help-menu="">
      <button
        type="button"
        onClick={() => requestTour(hasPageTour ? 'page' : 'main')}
        aria-label={label}
        title={label}
        className="motion-press group inline-flex h-11 items-center justify-center gap-1.5 rounded-2xl border border-[#087CF4]/25 bg-[#087CF4]/[0.06] px-3 text-[#087CF4] shadow-2xs transition-colors hover:border-[#087CF4] hover:bg-[#087CF4] hover:text-white dark:border-sky-400/30 dark:bg-sky-400/10 dark:text-sky-300"
      >
        <CircleHelp className="h-5 w-5" aria-hidden />
        <span className="hidden text-xs font-black xl:inline">{copy.explainShort}</span>
      </button>
    </div>
  )
}

/** Settings card: help icons on/off and replay the general tour. */
export function HelpIconsSetting({ slug }: { slug: string }) {
  const { language } = useLanguage()
  const copy = referralCopy(language).help
  const showIcons = useShowHelpIcons()
  useEffect(() => { setUiPrefsSlug(slug) }, [slug])
  return (
    <div className="yalla-card space-y-3 rounded-2xl border border-border/70 bg-card p-4" data-help-icons-setting="">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-black text-foreground">{copy.showIcons}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{copy.showIconsHint}</p>
        </div>
        <Switch checked={showIcons} onCheckedChange={(v: boolean) => saveUiPref(slug, { showHelpIcons: v })} aria-label={copy.showIcons} />
      </div>
      <div className="flex items-center justify-between gap-4 border-t border-border/70 pt-3">
        <p className="text-xs text-muted-foreground">{copy.explainHint}</p>
        <button type="button" onClick={() => requestTour('main')}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-xs font-bold hover:bg-muted">
          <RotateCcw className="h-3.5 w-3.5 text-[#087CF4]" aria-hidden /> {copy.restartTour}
        </button>
      </div>
    </div>
  )
}
