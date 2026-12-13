'use client'

/**
 * Yalla overlay system: one component for confirm dialogs, forms, previews,
 * side drawers and mobile sheets.
 *
 * - Desktop/tablet: centered surface (`presentation="center"`) or a drawer that
 *   slides from the inline end (`presentation="drawer"`).
 * - Phones (< 640px): bottom sheet (default), full screen, or centered,
 *   chosen per dialog with `mobile`.
 * - Focus trap, Escape, outside click, scroll lock and focus return to the
 *   opener come from Base UI Dialog.
 * - `dirty` asks before discarding unsaved changes.
 * - Styles and motion live in src/styles/overlays.css.
 */

import * as React from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { XIcon } from 'lucide-react'
import { cn } from 'cn'
import { confirmDialog } from '@/components/ui/confirm-dialog'

export type ModalSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'full'
export type ModalTone = 'brand' | 'danger' | 'warning' | 'success' | 'lab'
export type ModalMobile = 'sheet' | 'fullscreen' | 'center'
export type ModalPresentation = 'center' | 'drawer'

type FocusTarget = DialogPrimitive.Popup.Props['initialFocus']

export interface ModalProps {
  open: boolean
  /** Called with `false` when the user dismisses (Escape, outside click, close button). */
  onOpenChange?: (open: boolean) => void
  /** Shorthand for `onOpenChange(false)`. */
  onClose?: () => void
  children: React.ReactNode
  size?: ModalSize
  tone?: ModalTone
  presentation?: ModalPresentation
  /** Drawer side, logical: `end` = left in Arabic, right in English. */
  side?: 'start' | 'end'
  mobile?: ModalMobile
  /** Escape / outside click / close button allowed. Default true. */
  dismissible?: boolean
  /** Outside click closes. Default true when dismissible (forms with `dirty` still ask first). */
  closeOnOutsideClick?: boolean
  /** Show the close (X) button. Default true when dismissible. */
  showClose?: boolean
  /** When true, dismissing asks before discarding changes. */
  dirty?: boolean
  dirtyMessage?: { title?: string; description?: string }
  className?: string
  dir?: 'rtl' | 'ltr'
  initialFocus?: FocusTarget
  finalFocus?: DialogPrimitive.Popup.Props['finalFocus']
  /** Accessible name when the content has no ModalHeader / ModalTitle. */
  'aria-label'?: string
  /** Hide the colored signal edge (e.g. image lightboxes). */
  edge?: boolean
  onOpenChangeComplete?: (open: boolean) => void
}

const isEnglish = () => typeof document !== 'undefined' && document.documentElement.lang === 'en'

/** Keeps sheets above the on-screen keyboard (iOS ignores interactive-widget). */
function useKeyboardInset(active: boolean) {
  React.useEffect(() => {
    if (!active || typeof window === 'undefined' || !window.visualViewport) return
    const vv = window.visualViewport
    const root = document.documentElement
    const update = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
      root.style.setProperty('--yc-kb', `${Math.round(inset)}px`)
    }
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
      root.style.removeProperty('--yc-kb')
    }
  }, [active])
}

interface ModalContextValue {
  dismissible: boolean
  requestClose: () => void
}
const ModalContext = React.createContext<ModalContextValue | null>(null)

export function useModal() {
  return React.useContext(ModalContext)
}

export function Modal({
  open,
  onOpenChange,
  onClose,
  children,
  size = 'md',
  tone = 'brand',
  presentation = 'center',
  side = 'end',
  mobile = 'sheet',
  dismissible = true,
  closeOnOutsideClick = true,
  showClose,
  dirty = false,
  dirtyMessage,
  className,
  dir,
  initialFocus,
  finalFocus,
  edge = true,
  onOpenChangeComplete,
  ...rest
}: ModalProps) {
  const surfaceRef = React.useRef<HTMLDivElement | null>(null)
  const showCloseButton = showClose ?? dismissible
  const dragRef = React.useRef<{ y: number; dy: number; id: number } | null>(null)
  const askingRef = React.useRef(false)
  useKeyboardInset(open)

  const close = React.useCallback(() => {
    onOpenChange?.(false)
    onClose?.()
  }, [onOpenChange, onClose])

  const requestClose = React.useCallback(async () => {
    if (!dismissible) return
    if (dirty) {
      if (askingRef.current) return
      askingRef.current = true
      const en = isEnglish()
      const ok = await confirmDialog({
        tone: 'warning',
        title: dirtyMessage?.title ?? (en ? 'Discard unsaved changes?' : 'تجاهل التعديلات غير المحفوظة؟'),
        description:
          dirtyMessage?.description ??
          (en ? 'Your changes in this window will be lost.' : 'هتضيع التعديلات اللي عملتها في النافذة دي.'),
        confirmLabel: en ? 'Discard' : 'تجاهل التعديلات',
        cancelLabel: en ? 'Keep editing' : 'كمّل التعديل',
      })
      askingRef.current = false
      if (!ok) return
    }
    close()
  }, [dismissible, dirty, dirtyMessage, close])

  const handleOpenChange = (next: boolean, details: DialogPrimitive.Root.ChangeEventDetails) => {
    if (next) {
      onOpenChange?.(true)
      return
    }
    if (!dismissible && details.reason !== 'imperative-action') {
      details.cancel()
      return
    }
    if (details.reason === 'outside-press' && !closeOnOutsideClick) {
      details.cancel()
      return
    }
    if (dirty) {
      details.cancel()
      void requestClose()
      return
    }
    close()
  }

  // Swipe down to dismiss on phone sheets (handle + header area).
  const onPointerDown = (e: React.PointerEvent) => {
    if (!dismissible || e.pointerType === 'mouse') return
    if (typeof window !== 'undefined' && window.innerWidth >= 640) return
    const target = e.target as HTMLElement
    if (!target.closest('[data-drag-zone]')) return
    if (target.closest('button, a, input, textarea, select')) return
    dragRef.current = { y: e.clientY, dy: 0, id: e.pointerId }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current
    const el = surfaceRef.current
    if (!d || !el || e.pointerId !== d.id) return
    d.dy = Math.max(0, e.clientY - d.y)
    el.setAttribute('data-dragging', '')
    el.style.transform = `translate3d(0, ${d.dy}px, 0)`
  }
  const onPointerUp = () => {
    const d = dragRef.current
    const el = surfaceRef.current
    dragRef.current = null
    if (!d || !el) return
    el.removeAttribute('data-dragging')
    el.style.transform = ''
    if (d.dy > Math.min(140, el.offsetHeight * 0.28)) void requestClose()
  }


  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={handleOpenChange}
      onOpenChangeComplete={onOpenChangeComplete}
      disablePointerDismissal={!dismissible || !closeOnOutsideClick}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="yc-backdrop" />
        <DialogPrimitive.Viewport
          className="yc-viewport"
          data-presentation={presentation}
          data-side={side}
          data-mobile={mobile}
        >
          <DialogPrimitive.Popup
            ref={surfaceRef}
            dir={dir}
            initialFocus={initialFocus}
            finalFocus={finalFocus}
            aria-label={rest['aria-label']}
            data-yc-modal=""
            data-presentation={presentation}
            data-side={side}
            data-mobile={mobile}
            data-size={size}
            data-tone={tone}
            data-edge={edge ? undefined : 'none'}
            data-has-close={showCloseButton ? '' : undefined}
            className={cn('yc-surface', className)}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            <ModalContext.Provider value={{ dismissible, requestClose: () => void requestClose() }}>
              {(mobile === 'sheet' || presentation === 'drawer') && (
                <div className="yc-handle" data-drag-zone="" aria-hidden="true">
                  <span />
                </div>
              )}
              {children}
              {showCloseButton && (
                <button
                  type="button"
                  className="yc-close print:hidden"
                  onClick={() => void requestClose()}
                  aria-label={isEnglish() ? 'Close' : 'إغلاق'}
                >
                  <XIcon aria-hidden="true" />
                </button>
              )}
            </ModalContext.Provider>
          </DialogPrimitive.Popup>
        </DialogPrimitive.Viewport>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

export function ModalHeader({
  icon,
  title,
  description,
  className,
  children,
}: {
  icon?: React.ReactNode
  title: React.ReactNode
  description?: React.ReactNode
  className?: string
  children?: React.ReactNode
}) {
  return (
    <div className={cn('yc-header', className)} data-drag-zone="">
      {icon ? <div className="yc-header-icon">{icon}</div> : null}
      <div className="min-w-0 flex-1">
        <DialogPrimitive.Title className="yc-title">{title}</DialogPrimitive.Title>
        {description ? (
          <DialogPrimitive.Description className="yc-description">{description}</DialogPrimitive.Description>
        ) : null}
        {children}
      </div>
    </div>
  )
}

export const ModalTitle = DialogPrimitive.Title
export const ModalDescription = DialogPrimitive.Description

export function ModalBody({ className, children, reveal = false, ...props }: React.ComponentProps<'div'> & { reveal?: boolean }) {
  return (
    <div className={cn('yc-body', reveal && 'yc-reveal', className)} {...props}>
      {children}
    </div>
  )
}

export function ModalFooter({
  className,
  children,
  align = 'end',
  ...props
}: React.ComponentProps<'div'> & { align?: 'end' | 'between' }) {
  return (
    <div className={cn('yc-footer', className)} data-align={align} {...props}>
      {children}
    </div>
  )
}

/** Animated success mark for moments that matter (booking confirmed, Rx sent, sample ready). */
export function SuccessBurst({
  tone = 'success',
  className,
}: {
  tone?: 'success' | 'brand' | 'lab'
  className?: string
}) {
  const colors =
    tone === 'brand'
      ? { a: '#087CF4', b: '#02CFF3' }
      : tone === 'lab'
        ? { a: '#7C5CFF', b: '#02CFF3' }
        : { a: '#12B886', b: '#02CFF3' }
  return (
    <div
      className={cn('yc-burst', className)}
      style={{ ['--yc-burst-a' as string]: colors.a, ['--yc-burst-b' as string]: colors.b }}
      aria-hidden="true"
    >
      {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
        <span key={deg} className="yc-burst-dot" style={{ ['--a' as string]: `${deg}deg` }} />
      ))}
      <span className="yc-burst-ring" />
      <span className="yc-burst-disc" />
      <svg className="yc-burst-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    </div>
  )
}

/**
 * Keeps the last non-empty value while a modal plays its exit animation,
 * for dialogs driven by `item | null` state (open = item !== null).
 */
export function useLatched<T>(value: T | null | undefined): T | null {
  const ref = React.useRef<T | null>(value ?? null)
  if (value !== null && value !== undefined) ref.current = value
  return value ?? ref.current
}

/**
 * Modal driven by an `item | null` value. Children receive the item, and the
 * last item stays rendered while the exit animation plays.
 *
 *   <LatchedModal value={editing} onClose={() => setEditing(null)}>
 *     {(editing) => <>...</>}
 *   </LatchedModal>
 */
export function LatchedModal<T>({
  value,
  children,
  ...props
}: Omit<ModalProps, 'open' | 'children'> & {
  value: T | null | undefined | false
  children: (value: T) => React.ReactNode
}) {
  const latched = useLatched(value === false ? null : value)
  if (latched === null) return null
  return (
    <Modal open={value !== null && value !== undefined && value !== false} {...props}>
      {children(latched)}
    </Modal>
  )
}
