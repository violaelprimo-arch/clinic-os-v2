'use client'

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Lightbulb } from 'lucide-react'
import { useLanguage } from '@/context/LanguageContext'
import { referralCopy } from '@/lib/copy/referrals'
import { useShowHelpIcons } from '@/lib/ui-prefs-client'

const OPEN_DELAY_MS = 300
const CLOSE_DELAY_MS = 120
const CARD_W = 300
const GAP = 10
const MARGIN = 12

interface HelpTipProps {
  /** Key in the central help texts, e.g. `help.prescription.drug`. */
  helpKey: string
  /** Field the help describes: gets aria-describedby and shows the tip on keyboard focus. */
  fieldId?: string
  /** Optional help article. */
  learnMoreHref?: string
  className?: string
}

interface Placement { top: number; left: number; arrowLeft: number; above: boolean }

/**
 * "?" placed outside a field, at its end side (left in Arabic). Hover (after
 * 300 ms) or keyboard focus opens a small card with a title, a short
 * explanation and an optional example; on touch the "?" toggles it; Esc or a
 * tap outside closes it. The card is rendered in a portal so modals and
 * scroll areas never clip it, flips above/below to stay on screen, and points
 * at the "?" with an arrow. Users can hide all icons from the help menu.
 */
export function HelpTip({ helpKey, fieldId, learnMoreHref, className = '' }: HelpTipProps) {
  const { language, isRtl } = useLanguage()
  const copy = referralCopy(language).help
  const tip = copy.texts[helpKey]
  const visible = useShowHelpIcons()
  const descId = useId()
  const cardId = useId()
  const [open, setOpen] = useState(false)
  const [place, setPlace] = useState<Placement | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)

  const clear = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null } }
  const show = useCallback((delay = OPEN_DELAY_MS) => {
    clear()
    timer.current = setTimeout(() => setOpen(true), delay)
  }, [])
  const hideSoon = useCallback(() => {
    clear()
    timer.current = setTimeout(() => setOpen(false), CLOSE_DELAY_MS)
  }, [])
  const hide = useCallback(() => { clear(); setOpen(false) }, [])

  // Link the field to the help text and open the tip on keyboard focus.
  useEffect(() => {
    if (!fieldId || !tip) return
    const field = document.getElementById(fieldId)
    if (!field) return
    const prev = field.getAttribute('aria-describedby') || ''
    if (!prev.split(' ').includes(descId)) field.setAttribute('aria-describedby', `${prev} ${descId}`.trim())
    const onFocus = () => { if (field.matches(':focus-visible')) show() }
    field.addEventListener('focus', onFocus)
    field.addEventListener('blur', hide)
    return () => {
      field.removeEventListener('focus', onFocus)
      field.removeEventListener('blur', hide)
      const now = (field.getAttribute('aria-describedby') || '').split(' ').filter((id) => id && id !== descId).join(' ')
      if (now) field.setAttribute('aria-describedby', now)
      else field.removeAttribute('aria-describedby')
    }
  }, [fieldId, descId, tip, show, hide])

  const measure = useCallback(() => {
    const btn = btnRef.current
    if (!btn) return
    const r = btn.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    const width = Math.min(CARD_W, vw - MARGIN * 2)
    const cardH = cardRef.current?.offsetHeight || 140
    const cx = r.left + r.width / 2
    // Align the card's start edge with the icon, then keep it on screen.
    let left = isRtl ? r.right - width + 14 : r.left - 14
    left = Math.max(MARGIN, Math.min(left, vw - width - MARGIN))
    const above = r.top - GAP - cardH >= MARGIN || r.bottom + GAP + cardH > vh - MARGIN
    const top = above ? Math.max(MARGIN, r.top - GAP - cardH) : r.bottom + GAP
    setPlace({ top, left, above, arrowLeft: Math.max(14, Math.min(width - 14, cx - left)) })
  }, [isRtl])

  useLayoutEffect(() => {
    if (!open) { setPlace(null); return }
    measure()
    const raf = requestAnimationFrame(measure)
    return () => cancelAnimationFrame(raf)
  }, [open, measure])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { hide(); btnRef.current?.focus() } }
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (btnRef.current?.contains(t) || cardRef.current?.contains(t)) return
      hide()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [open, hide, measure])

  useEffect(() => clear, [])

  if (!tip) return null
  const srText = `${tip.title}. ${tip.body}${tip.example ? ` ${copy.example}: ${tip.example}` : ''}`
  if (!visible) {
    // Keep the description for screen readers even when the icon is hidden.
    return fieldId ? <span id={descId} className="sr-only">{srText}</span> : null
  }

  const card = open && typeof document !== 'undefined' ? createPortal(
    <div
      ref={cardRef}
      id={cardId}
      role="tooltip"
      dir={isRtl ? 'rtl' : 'ltr'}
      data-help-card={helpKey}
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') clear() }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') hideSoon() }}
      className={`fixed z-[1100] rounded-2xl border border-slate-200/90 bg-white text-start shadow-[0_18px_50px_-12px_rgba(6,26,56,0.35)] ring-1 ring-black/[0.03] dark:border-slate-700 dark:bg-slate-900 ${
        place ? 'opacity-100' : 'opacity-0'
      } motion-safe:transition-[opacity,transform] motion-safe:duration-150 ${place && !place.above ? 'motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1' : 'motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1'}`}
      style={{ top: place?.top ?? -9999, left: place?.left ?? -9999, width: Math.min(CARD_W, typeof window !== 'undefined' ? window.innerWidth - MARGIN * 2 : CARD_W) }}
    >
      <span
        aria-hidden
        className={`absolute h-3 w-3 rotate-45 border-slate-200/90 bg-white dark:border-slate-700 dark:bg-slate-900 ${
          place?.above ? '-bottom-1.5 border-b border-e' : '-top-1.5 border-t border-s'
        }`}
        style={{ left: (place?.arrowLeft ?? 20) - 6 }}
      />
      <div className="relative p-4">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#087CF4] to-[#20C4E8] text-white shadow-sm" aria-hidden>
            <Lightbulb className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <p className="text-[0.8125rem] font-black leading-snug text-[#061A38] dark:text-white">{tip.title}</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{tip.body}</p>
          </div>
        </div>
        {tip.example && (
          <div className="mt-3 rounded-xl border border-dashed border-[#087CF4]/30 bg-[#087CF4]/[0.06] px-3 py-2 text-[0.6875rem] leading-relaxed text-slate-700 dark:border-sky-400/30 dark:bg-sky-400/10 dark:text-slate-200">
            <span className="me-1 font-black text-[#087CF4] dark:text-sky-300">{copy.example}:</span>
            {tip.example}
          </div>
        )}
        {learnMoreHref && (
          <a href={learnMoreHref} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block text-[0.6875rem] font-black text-[#087CF4] underline-offset-2 hover:underline">
            {copy.learnMore}
          </a>
        )}
      </div>
    </div>,
    document.body,
  ) : null

  return (
    <span className={`inline-flex shrink-0 align-middle ${className}`} data-help-key={helpKey}>
      <span id={descId} className="sr-only">{srText}</span>
      <button
        ref={btnRef}
        type="button"
        aria-label={copy.iconLabel}
        aria-expanded={open}
        aria-describedby={descId}
        aria-controls={open ? cardId : undefined}
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') show() }}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') hideSoon() }}
        onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) show() }}
        onBlur={(e) => { if (!cardRef.current?.contains(e.relatedTarget as Node)) hideSoon() }}
        onClick={(e) => { e.preventDefault(); clear(); setOpen((v) => !v) }}
        className={`inline-flex h-5 w-5 items-center justify-center rounded-full border text-[0.6875rem] font-black leading-none transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087CF4]/40 ${
          open
            ? 'border-[#087CF4] bg-[#087CF4] text-white shadow-[0_0_0_4px_rgba(8,124,244,0.15)]'
            : 'border-[#087CF4]/30 bg-[#087CF4]/[0.07] text-[#087CF4] hover:border-[#087CF4] hover:bg-[#087CF4] hover:text-white dark:border-sky-400/40 dark:bg-sky-400/10 dark:text-sky-300'
        }`}
      >
        <span aria-hidden>{isRtl ? '؟' : '?'}</span>
      </button>
      {card}
    </span>
  )
}
