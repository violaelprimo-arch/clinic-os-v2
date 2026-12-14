'use client'

import React, { useEffect, useId, useRef, useState } from 'react'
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
  const menuId = useId()
  const visible = items.filter((i) => !i.hidden)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('touchstart', onDown)
    document.addEventListener('keydown', onKey)
    // focus first item
    const first = rootRef.current?.querySelector<HTMLElement>('[role="menuitem"]')
    first?.focus()
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('touchstart', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (visible.length === 0) return null

  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const nodes = Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') || [])
    const idx = nodes.indexOf(document.activeElement as HTMLElement)
    const next = e.key === 'ArrowDown' ? (idx + 1) % nodes.length : (idx - 1 + nodes.length) % nodes.length
    nodes[next]?.focus()
  }

  const itemClass = (item: ActionMenuItem) =>
    `flex w-full items-center gap-2.5 rounded-lg px-3 py-2 whitespace-nowrap text-start text-xs font-bold transition-colors hover:bg-secondary focus:bg-secondary focus:outline-none disabled:opacity-40 disabled:pointer-events-none ${TONES[item.tone || 'default']}`

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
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
      {open && (
        <div
          id={menuId}
          role="menu"
          onKeyDown={onMenuKey}
          className={`motion-pop absolute end-0 top-full z-40 mt-1.5 min-w-64 rounded-2xl border border-border bg-popover p-1.5 shadow-xl shadow-black/10 ${menuClassName}`}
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
        </div>
      )}
    </div>
  )
}

export default ActionMenu
