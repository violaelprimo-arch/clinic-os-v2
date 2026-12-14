'use client'

import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { ChevronDown, MoreHorizontal } from 'lucide-react'

export interface ActionMenuItem {
  key: string
  label: string
  icon?: React.ReactNode
  onSelect?: () => void
  href?: string
  target?: string
  tone?: 'default' | 'danger' | 'success' | 'warning' | 'primary'
  disabled?: boolean
  hidden?: boolean
}

const TONES: Record<NonNullable<ActionMenuItem['tone']>, string> = {
  default: 'text-foreground',
  danger: 'text-rose-600 dark:text-rose-400',
  success: 'text-emerald-600 dark:text-emerald-400',
  warning: 'text-amber-600 dark:text-amber-400',
  primary: 'text-primary',
}

/**
 * Compact "more actions" menu for table rows. Keyboard accessible
 * (Enter/Space opens, arrows move, Escape closes) and closes on outside click.
 *
 * The menu is rendered in a portal with fixed positioning: inside a table row it
 * would be trapped in the row's stacking context (rows animate with transforms),
 * so the rows below would paint over it.
 */
export function ActionMenu({
  items,
  label,
  triggerLabel,
  triggerIcon,
  triggerClassName,
  menuClassName = '',
  className = '',
}: {
  items: ActionMenuItem[]
  label: string
  /** Show text on the trigger instead of the "…" icon. */
  triggerLabel?: string
  /** Replace the default "…" icon. */
  triggerIcon?: React.ReactNode
  /** Replace the trigger's default look (e.g. on a dark band). */
  triggerClassName?: string
  menuClassName?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<React.CSSProperties | null>(null)
  const menuId = useId()
  const visible = items.filter((i) => !i.hidden)

  // Place the menu under the trigger, aligned to its inline end; flip above when there is no room.
  const place = React.useCallback(() => {
    const btn = triggerRef.current
    if (!btn) return
    const r = btn.getBoundingClientRect()
    const rtl = getComputedStyle(btn).direction === 'rtl'
    const menuH = menuRef.current?.offsetHeight || 0
    const menuW = menuRef.current?.offsetWidth || 0
    const gap = 6
    const vw = window.innerWidth
    const vh = window.innerHeight
    const below = r.bottom + gap
    const top = menuH && below + menuH > vh - 8 && r.top - gap - menuH > 8 ? r.top - gap - menuH : below
    // Inline end of the trigger: its left edge in RTL, its right edge in LTR.
    let left = rtl ? r.left : r.right - menuW
    if (menuW) left = Math.min(Math.max(8, left), vw - menuW - 8)
    setPos({ position: 'fixed', top: Math.round(top), left: Math.round(left), direction: rtl ? 'rtl' : 'ltr', visibility: menuW ? 'visible' : 'hidden' })
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    place()
    // Second pass once the menu has a size.
    const raf = requestAnimationFrame(place)
    return () => cancelAnimationFrame(raf)
  }, [open, place])

  useEffect(() => {
    if (!open) return
    const inside = (t: EventTarget | null) =>
      Boolean(t && (rootRef.current?.contains(t as Node) || menuRef.current?.contains(t as Node)))
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (!inside(e.target)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    const onScroll = (e: Event) => {
      if (inside(e.target)) return
      place()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', place)
    // focus first item
    const t = window.setTimeout(() => menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true }), 0)
    return () => {
      window.clearTimeout(t)
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', place)
    }
  }, [open, place])

  if (visible.length === 0) return null

  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const nodes = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') || [])
    const idx = nodes.indexOf(document.activeElement as HTMLElement)
    const next = e.key === 'ArrowDown' ? (idx + 1) % nodes.length : (idx - 1 + nodes.length) % nodes.length
    nodes[next]?.focus()
  }

  const itemClass = (item: ActionMenuItem) =>
    `flex w-full items-center gap-2.5 rounded-lg px-3 py-2 whitespace-nowrap text-start text-xs font-bold transition-colors hover:bg-secondary focus:bg-secondary focus:outline-none disabled:opacity-40 disabled:pointer-events-none ${TONES[item.tone || 'default']}`

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((v) => !v)}
        className={triggerClassName ?? `motion-press inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground ${triggerLabel ? 'h-10 px-3.5 text-xs font-black text-foreground' : 'w-9'}`}
      >
        {triggerLabel ? (
          <>
            {triggerIcon}
            <span>{triggerLabel}</span>
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
          </>
        ) : (
          triggerIcon ?? <MoreHorizontal className="h-4 w-4" />
        )}
      </button>
      {open && typeof document !== 'undefined' && createPortal(
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          onKeyDown={onMenuKey}
          style={pos ?? { position: 'fixed', top: 0, left: 0, visibility: 'hidden' }}
          className={`yc-action-menu motion-pop z-[95] min-w-64 rounded-2xl border border-border bg-popover p-1.5 text-popover-foreground shadow-xl shadow-black/15 ${menuClassName}`}
        >
          {visible.map((item) =>
            item.href ? (
              <Link
                key={item.key}
                href={item.href}
                target={item.target}
                role="menuitem"
                tabIndex={-1}
                className={itemClass(item)}
                onClick={() => setOpen(false)}
              >
                {item.icon && <span className="shrink-0 [&>svg]:h-4 [&>svg]:w-4">{item.icon}</span>}
                <span>{item.label}</span>
              </Link>
            ) : (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                tabIndex={-1}
                disabled={item.disabled}
                className={itemClass(item)}
                onClick={() => {
                  setOpen(false)
                  item.onSelect?.()
                }}
              >
                {item.icon && <span className="shrink-0 [&>svg]:h-4 [&>svg]:w-4">{item.icon}</span>}
                <span>{item.label}</span>
              </button>
            ),
          )}
        </div>,
        document.body,
      )}
    </div>
  )
}

export default ActionMenu
