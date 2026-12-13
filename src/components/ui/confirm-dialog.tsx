'use client'

/**
 * Promise-based confirmation that replaces window.confirm across the app:
 *
 *   if (!(await confirmDialog({ title, description, tone: 'danger' }))) return
 *
 * Rendered by <ConfirmHost /> (mounted once in the root layout). If the host
 * is not mounted (e.g. a page rendered outside the root layout in a test), it
 * falls back to window.confirm so the safety check is never skipped.
 */

import * as React from 'react'
import { AlertTriangle, CheckCircle2, HelpCircle, Trash2 } from 'lucide-react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'

export type ConfirmTone = 'danger' | 'warning' | 'brand' | 'success'

export interface ConfirmOptions {
  title: string
  description?: React.ReactNode
  confirmLabel?: string
  cancelLabel?: string
  tone?: ConfirmTone
  icon?: React.ReactNode
  /** Ask the user to type this exact text before the confirm button enables. */
  requireText?: string
  requireTextLabel?: string
}

type Pending = ConfirmOptions & { id: number; resolve: (ok: boolean) => void }

let hostMounted = 0
let queue: Pending[] = []
let nextId = 1
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

const isEnglish = () => typeof document !== 'undefined' && document.documentElement.lang === 'en'

export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false)
  if (!hostMounted) {
    const text = [options.title, typeof options.description === 'string' ? options.description : '']
      .filter(Boolean)
      .join('\n\n')
    return Promise.resolve(window.confirm(text))
  }
  return new Promise<boolean>((resolve) => {
    queue = [...queue, { ...options, id: nextId++, resolve }]
    emit()
  })
}

function useQueue() {
  return React.useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => queue,
    () => queue
  )
}

const toneIcon: Record<ConfirmTone, React.ReactNode> = {
  danger: <Trash2 aria-hidden="true" />,
  warning: <AlertTriangle aria-hidden="true" />,
  brand: <HelpCircle aria-hidden="true" />,
  success: <CheckCircle2 aria-hidden="true" />,
}

const confirmClass: Record<ConfirmTone, string> = {
  danger: 'bg-[#E5484D] text-white hover:bg-[#d63c41] shadow-[0_10px_24px_-12px_rgba(229,72,77,0.8)]',
  warning: 'bg-[#F59E0B] text-[#1f1300] hover:bg-[#e69209] shadow-[0_10px_24px_-12px_rgba(245,158,11,0.8)]',
  brand: 'bg-primary text-primary-foreground hover:brightness-105 shadow-[0_10px_24px_-12px_rgba(8,124,244,0.8)]',
  success: 'bg-[#12B886] text-white hover:bg-[#0fa577] shadow-[0_10px_24px_-12px_rgba(18,184,134,0.8)]',
}

export function ConfirmHost() {
  const items = useQueue()
  const current = items[0]
  const [open, setOpen] = React.useState(false)
  const [typed, setTyped] = React.useState('')
  const answeredRef = React.useRef(false)

  React.useEffect(() => {
    hostMounted++
    return () => {
      hostMounted--
    }
  }, [])

  React.useEffect(() => {
    if (current) {
      answeredRef.current = false
      setTyped('')
      setOpen(true)
    }
  }, [current?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const answer = (ok: boolean) => {
    if (!current || answeredRef.current) return
    answeredRef.current = true
    current.resolve(ok)
    setOpen(false)
  }

  const en = isEnglish()
  const tone = current?.tone ?? 'brand'
  const needsText = Boolean(current?.requireText)
  const textOk = !needsText || typed.trim() === current?.requireText

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) answer(false)
      }}
      onOpenChangeComplete={(isOpen) => {
        if (!isOpen && current) {
          queue = queue.filter((p) => p.id !== current.id)
          emit()
        }
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="yc-backdrop" style={{ zIndex: 80 }} />
        <DialogPrimitive.Viewport className="yc-viewport" data-mobile="center" style={{ zIndex: 80 }}>
          {current ? (
            <DialogPrimitive.Popup
              role="alertdialog"
              className="yc-surface"
              data-presentation="center"
              data-mobile="center"
              data-size="sm"
              data-tone={tone === 'brand' ? undefined : tone}
              dir={en ? 'ltr' : 'rtl'}
            >
              <div className="yc-header" style={{ paddingInlineEnd: '1.5rem' }}>
                <div className="yc-header-icon">{current.icon ?? toneIcon[tone]}</div>
                <div className="min-w-0 flex-1">
                  <DialogPrimitive.Title className="yc-title">{current.title}</DialogPrimitive.Title>
                  {current.description ? (
                    <DialogPrimitive.Description className="yc-description whitespace-pre-line">
                      {current.description}
                    </DialogPrimitive.Description>
                  ) : null}
                </div>
              </div>
              {needsText ? (
                <div className="yc-body pt-0">
                  <label className="block text-xs font-bold text-muted-foreground mb-1.5">
                    {current.requireTextLabel ??
                      (en ? `Type "${current.requireText}" to confirm` : `اكتب «${current.requireText}» للتأكيد`)}
                  </label>
                  <input
                    autoFocus
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    className="h-11 w-full rounded-xl border border-border bg-background px-3 text-sm font-bold outline-none focus-visible:ring-2 focus-visible:ring-[#E5484D]/40"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && textOk) answer(true)
                    }}
                  />
                </div>
              ) : null}
              <div className="yc-footer" style={{ position: 'static' }}>
                <button
                  type="button"
                  className="h-10 rounded-xl border border-border bg-card px-4 text-sm font-bold text-foreground transition-colors hover:bg-muted motion-press"
                  onClick={() => answer(false)}
                  autoFocus={!needsText && tone === 'danger'}
                >
                  {current.cancelLabel ?? (en ? 'Cancel' : 'إلغاء')}
                </button>
                <button
                  type="button"
                  data-primary=""
                  disabled={!textOk}
                  className={`h-10 rounded-xl px-5 text-sm font-extrabold transition-[filter,background-color,opacity] motion-press disabled:opacity-40 disabled:pointer-events-none ${confirmClass[tone]}`}
                  onClick={() => answer(true)}
                  autoFocus={!needsText && tone !== 'danger'}
                >
                  {current.confirmLabel ?? (en ? 'Confirm' : 'تأكيد')}
                </button>
              </div>
            </DialogPrimitive.Popup>
          ) : null}
        </DialogPrimitive.Viewport>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
