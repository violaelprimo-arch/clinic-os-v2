'use client'

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Sparkles, X } from 'lucide-react'
import { useLanguage } from '@/context/LanguageContext'
import { referralCopy } from '@/lib/copy/referrals'

export interface ResolvedTourStep {
  id: string
  selector?: string
  title: string
  body: string
}

interface OnboardingTourProps {
  steps: ResolvedTourStep[]
  onClose: (result: 'skip' | 'complete', dontShowAgain: boolean) => void
}

const PAD = 6
const CARD_W = 340

export function visibleTarget(selector?: string): HTMLElement | null {
  if (!selector) return null
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(selector))
  return nodes.find((el) => {
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'
  }) || null
}

/**
 * Spotlight tour: the page dims, the explained element is lit, and a small
 * card explains it. Arrows move between steps (respecting RTL), Esc skips,
 * focus stays in the card. On phones the card is a bottom sheet.
 */
export function OnboardingTour({ steps, onClose }: OnboardingTourProps) {
  const { language, isRtl } = useLanguage()
  const copy = referralCopy(language).tours
  const [index, setIndex] = useState(0)
  const [rect, setRect] = useState<DOMRect | null>(null)
  const [dontShow, setDontShow] = useState(false)
  const [isMobile, setIsMobile] = useState(false)
  const [mounted, setMounted] = useState(false)
  const cardRef = useRef<HTMLDivElement>(null)
  const primaryRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const bodyId = useId()
  const step = steps[index]
  const last = index === steps.length - 1

  useEffect(() => { setMounted(true) }, [])

  const measure = useCallback(() => {
    setIsMobile(window.innerWidth < 640)
    const el = visibleTarget(step?.selector)
    setRect(el ? el.getBoundingClientRect() : null)
  }, [step?.selector])

  useLayoutEffect(() => {
    const el = visibleTarget(step?.selector)
    if (el) {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reduce ? 'auto' : 'smooth' })
    }
    measure()
    const t = setTimeout(measure, 350)
    return () => clearTimeout(t)
  }, [index, step?.selector, measure])

  useEffect(() => {
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [measure])

  useEffect(() => { primaryRef.current?.focus() }, [index, mounted])

  const next = useCallback(() => {
    if (last) onClose('complete', dontShow)
    else setIndex((i) => Math.min(steps.length - 1, i + 1))
  }, [last, onClose, dontShow, steps.length])
  const prev = useCallback(() => setIndex((i) => Math.max(0, i - 1)), [])
  const skip = useCallback(() => onClose('skip', dontShow), [onClose, dontShow])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); skip(); return }
      const target = e.target as HTMLElement | null
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) && target.getAttribute('type') !== 'checkbox') return
      const forward = isRtl ? 'ArrowLeft' : 'ArrowRight'
      const back = isRtl ? 'ArrowRight' : 'ArrowLeft'
      if (e.key === forward) { e.preventDefault(); next() }
      else if (e.key === back) { e.preventDefault(); prev() }
      else if (e.key === 'Tab' && cardRef.current) {
        const items = Array.from(cardRef.current.querySelectorAll<HTMLElement>('button, input, [href], [tabindex]:not([tabindex="-1"])'))
          .filter((el) => !el.hasAttribute('disabled'))
        if (!items.length) return
        const first = items[0]
        const lastEl = items[items.length - 1]
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); lastEl.focus() }
        else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); first.focus() }
        else if (!cardRef.current.contains(document.activeElement)) { e.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [isRtl, next, prev, skip])

  if (!mounted || !step) return null

  // Card position: under the target if there is room, else above; centered without a target.
  let cardStyle: React.CSSProperties = {}
  if (!isMobile) {
    const vw = window.innerWidth
    const vh = window.innerHeight
    if (rect) {
      const below = rect.bottom + PAD + 12
      const fitsBelow = below + 270 < vh
      const top = fitsBelow ? below : Math.max(12, rect.top - PAD - 12 - 270)
      const sideBySide = rect.height > vh * 0.5
      if (sideBySide) {
        const left = isRtl ? Math.max(12, rect.left - CARD_W - 16) : Math.min(vw - CARD_W - 12, rect.right + 16)
        cardStyle = { top: Math.max(12, Math.min(vh - 290, rect.top)), left }
      } else {
        const left = Math.min(Math.max(12, rect.left + rect.width / 2 - CARD_W / 2), vw - CARD_W - 12)
        cardStyle = { top, left }
      }
    } else {
      cardStyle = { top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[1000]" data-onboarding-tour="" dir={isRtl ? 'rtl' : 'ltr'}>
      {/* Click-blocker; the dim comes from the spotlight shadow (or a plain layer without a target). */}
      <div className={`absolute inset-0 ${rect ? '' : 'bg-[#061A38]/60'}`} aria-hidden onClick={(e) => e.stopPropagation()} />
      {rect && (
        <div
          aria-hidden
          className="pointer-events-none absolute rounded-2xl ring-2 ring-white/90 transition-all duration-300 ease-out motion-reduce:transition-none"
          style={{
            top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2,
            boxShadow: '0 0 0 4px rgba(8, 124, 244, 0.55), 0 0 0 9999px rgba(6, 26, 56, 0.62)',
          }}
        >
          <span className="absolute -inset-1 rounded-[1.1rem] border-2 border-[#77E7FF] opacity-70 motion-safe:animate-ping motion-reduce:hidden" style={{ animationDuration: '1.8s' }} />
        </div>
      )}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-label={copy.dialogLabel}
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        className={`yc-tour-card absolute overflow-hidden bg-card text-card-foreground shadow-[0_24px_70px_-15px_rgba(6,26,56,0.55)] motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 ${
          isMobile ? 'inset-x-0 bottom-0 rounded-t-3xl border-t border-border p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]' : 'w-[340px] rounded-3xl border border-border p-5'
        }`}
        style={cardStyle}
      >
        <span aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#087CF4] via-[#20C4E8] to-[#77E7FF] rtl:bg-gradient-to-l" />
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#087CF4] to-[#20C4E8] text-white shadow-md shadow-[#087CF4]/30" aria-hidden>
              <Sparkles className="h-4 w-4" />
            </span>
            <span className="text-[0.6875rem] font-black tabular-nums text-muted-foreground">
              {copy.stepOf(index + 1, steps.length)}
            </span>
          </div>
          <button type="button" onClick={skip} aria-label={copy.skip} className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <h2 id={titleId} className="text-[1.0625rem] font-black leading-snug text-foreground">{step.title}</h2>
        <p id={bodyId} className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
        <div className="mt-4 flex gap-1" aria-hidden>
          {steps.map((s, i) => (
            <span key={s.id} className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${i <= index ? 'bg-[#087CF4]' : 'bg-muted'}`} />
          ))}
        </div>
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs font-bold text-muted-foreground">
          <input type="checkbox" checked={dontShow} onChange={(e) => setDontShow(e.target.checked)} className="h-4 w-4 rounded border-border accent-[#087CF4]" />
          {copy.dontShow}
        </label>
        <div className="mt-4 flex items-center justify-between gap-2">
          <button type="button" onClick={skip} className="text-xs font-bold text-muted-foreground hover:text-foreground">{copy.skip}</button>
          <div className="flex gap-2">
            {index > 0 && (
              <button type="button" onClick={prev} className="h-9 rounded-xl border border-border px-3 text-xs font-bold hover:bg-muted">{copy.prev}</button>
            )}
            <button ref={primaryRef} type="button" onClick={next} className="h-9 rounded-xl bg-gradient-to-br from-[#087CF4] to-[#0769D1] px-5 text-xs font-black text-white shadow-md shadow-[#087CF4]/30 transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087CF4]/40 focus-visible:ring-offset-2">
              {last ? copy.finish : copy.next}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
