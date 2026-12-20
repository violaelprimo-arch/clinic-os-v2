'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { CircleHelp, MapPinned, RotateCcw } from 'lucide-react'
import { useLanguage } from '@/context/LanguageContext'
import { Switch } from '@/components/ui/switch'
import { referralCopy } from '@/lib/copy/referrals'
import { saveUiPref, setUiPrefsSlug, useShowHelpIcons } from '@/lib/ui-prefs-client'
import { requestTour } from './TourHost'

/** "?" in the clinic header: replay the tour, explain this page, help icons on/off. */
export function HelpMenu({ slug, hasPageTour }: { slug: string; hasPageTour: boolean }) {
  const { language } = useLanguage()
  const copy = referralCopy(language).help
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const showIcons = useShowHelpIcons()

  useEffect(() => { setUiPrefsSlug(slug) }, [slug])
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  return (
    <div ref={ref} className="relative" data-help-menu="">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={copy.menuLabel}
        title={copy.menuLabel}
        className="motion-press inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-border/70 bg-card text-muted-foreground shadow-2xs hover:text-foreground"
      >
        <CircleHelp className="h-5 w-5" aria-hidden />
      </button>
      {open && (
        <div id={menuId} role="menu" className="absolute end-0 top-12 z-50 w-64 rounded-2xl border border-border bg-popover p-2 text-popover-foreground shadow-xl">
          <button type="button" role="menuitem" onClick={() => { setOpen(false); requestTour('main') }}
            className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-start text-sm font-bold hover:bg-muted">
            <RotateCcw className="h-4 w-4 text-[#087CF4]" aria-hidden /> {copy.restartTour}
          </button>
          {hasPageTour && (
            <button type="button" role="menuitem" onClick={() => { setOpen(false); requestTour('page') }}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-start text-sm font-bold hover:bg-muted">
              <MapPinned className="h-4 w-4 text-[#087CF4]" aria-hidden /> {copy.restartPageTour}
            </button>
          )}
          <div className="my-1 h-px bg-border" />
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-sm font-bold hover:bg-muted">
            <span>{copy.showIcons}</span>
            <Switch checked={showIcons} onCheckedChange={(v: boolean) => saveUiPref(slug, { showHelpIcons: v })} aria-label={copy.showIcons} />
          </label>
        </div>
      )}
    </div>
  )
}

/** Same switch for the settings page. */
export function HelpIconsSetting({ slug }: { slug: string }) {
  const { language } = useLanguage()
  const copy = referralCopy(language).help
  const showIcons = useShowHelpIcons()
  useEffect(() => { setUiPrefsSlug(slug) }, [slug])
  return (
    <div className="yalla-card flex items-center justify-between gap-4 rounded-2xl border border-border/70 bg-card p-4" data-help-icons-setting="">
      <div>
        <p className="text-sm font-black text-foreground">{copy.showIcons}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{copy.showIconsHint}</p>
      </div>
      <Switch checked={showIcons} onCheckedChange={(v: boolean) => saveUiPref(slug, { showHelpIcons: v })} aria-label={copy.showIcons} />
    </div>
  )
}
