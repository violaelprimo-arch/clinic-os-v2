'use client'

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { HelpCircle } from 'lucide-react'
import { useLanguage } from '@/context/LanguageContext'
import { referralCopy } from '@/lib/copy/referrals'
import { useShowHelpIcons } from '@/lib/ui-prefs-client'

const OPEN_DELAY_MS = 300

interface HelpTipProps {
  /** Key in the central help texts, e.g. `help.prescription.dose`. */
  helpKey: string
  /** Field the help describes: gets aria-describedby and shows the tip on keyboard focus. */
  fieldId?: string
  /** Optional help article. */
  learnMoreHref?: string
  className?: string
}

/**
 * Small, quiet "?" next to a field or button. Hover (after 300 ms) or keyboard
 * focus shows a one/two-line tip; on touch the "?" toggles it; Esc closes it.
 * The tip sits above the icon (beside it when there is no room), never over
 * the field. Users can hide all icons from the help menu (saved per user).
 */
export function HelpTip({ helpKey, fieldId, learnMoreHref, className = '' }: HelpTipProps) {
  const { language } = useLanguage()
  const copy = referralCopy(language).help
  const text = copy.texts[helpKey]
  const visible = useShowHelpIcons()
  const tipId = useId()
  const [open, setOpen] = useState(false)
  const [side, setSide] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const wrapRef = useRef<HTMLSpanElement>(null)

  const clear = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null } }
  const show = useCallback((delay = OPEN_DELAY_MS) => {
    clear()
    timer.current = setTimeout(() => setOpen(true), delay)
  }, [])
  const hide = useCallback(() => { clear(); setOpen(false) }, [])

  // Link the field to the help text and open the tip on keyboard focus.
  useEffect(() => {
    if (!fieldId || !text) return
    const field = document.getElementById(fieldId)
    if (!field) return
    const prev = field.getAttribute('aria-describedby') || ''
    if (!prev.split(' ').includes(tipId)) field.setAttribute('aria-describedby', `${prev} ${tipId}`.trim())
    const onFocus = () => { if (field.matches(':focus-visible')) show() }
    const onBlur = () => hide()
    const onEnter = () => show()
    field.addEventListener('focus', onFocus)
    field.addEventListener('blur', onBlur)
    field.addEventListener('mouseenter', onEnter)
    field.addEventListener('mouseleave', onBlur)
    return () => {
      field.removeEventListener('focus', onFocus)
      field.removeEventListener('blur', onBlur)
      field.removeEventListener('mouseenter', onEnter)
      field.removeEventListener('mouseleave', onBlur)
      const now = (field.getAttribute('aria-describedby') || '').split(' ').filter((id) => id && id !== tipId).join(' ')
      if (now) field.setAttribute('aria-describedby', now)
      else field.removeAttribute('aria-describedby')
    }
  }, [fieldId, tipId, text, show, hide])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') hide() }
    const onDown = (e: PointerEvent) => { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) hide() }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown)
    }
  }, [open, hide])

  useLayoutEffect(() => {
    if (!open || !wrapRef.current) return
    // No room above: open beside the icon instead of over the field below it.
    setSide(wrapRef.current.getBoundingClientRect().top < 90)
  }, [open])

  useEffect(() => clear, [])

  if (!text || !visible) {
    // Keep the description for screen readers even when the icon is hidden.
    return text && fieldId ? <span id={tipId} className="sr-only">{text}</span> : null
  }

  return (
    <span ref={wrapRef} className={`relative inline-flex align-middle ${className}`} data-help-key={helpKey}>
      <button
        type="button"
        aria-label={copy.iconLabel}
        aria-expanded={open}
        aria-describedby={open ? tipId : undefined}
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') show() }}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') hide() }}
        onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) show() }}
        onBlur={hide}
        onClick={(e) => { e.preventDefault(); clear(); setOpen((v) => !v) }}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-muted-foreground/70 transition-colors hover:text-[#087CF4] focus-visible:text-[#087CF4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087CF4]/50"
      >
        <HelpCircle className="h-3.5 w-3.5" aria-hidden />
      </button>
      <span
        id={tipId}
        role="tooltip"
        className={`${open ? 'visible opacity-100' : 'invisible opacity-0'} pointer-events-auto absolute z-50 w-max max-w-[260px] rounded-lg bg-[#061A38] px-3 py-2 text-start text-[11px] font-semibold leading-relaxed text-white shadow-lg transition-opacity duration-150 motion-reduce:transition-none ${side ? 'start-full bottom-0 ms-2' : 'bottom-6 start-1/2 -translate-x-1/2 rtl:translate-x-1/2'}`}
      >
        {text}
        {learnMoreHref && (
          <a href={learnMoreHref} target="_blank" rel="noopener noreferrer" className="ms-1 font-black text-[#77E7FF] underline underline-offset-2">
            {copy.learnMore}
          </a>
        )}
      </span>
    </span>
  )
}
