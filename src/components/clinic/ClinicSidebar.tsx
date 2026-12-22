'use client'

/**
 * Staff main navigation: desktop sidebar (expanded / compact) and the
 * mobile + tablet drawer share one look and one item list.
 *
 * Mode (expanded | compact) is stored in localStorage `yc_sidebar` and
 * applied before first paint by the inline script in src/app/layout.tsx
 * (html[data-yc-sidebar="compact"]). "Hide menu" collapses to the icon rail,
 * so every tab stays one click away. Styles: src/styles/shell.css.
 */

import * as React from 'react'
import Link from 'next/link'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { Tooltip } from '@base-ui/react/tooltip'
import { ExternalLink, LogOut, Search, Sparkles, Stethoscope, User, X, PanelRightClose, PanelRightOpen } from 'lucide-react'
import { ClinicLogo } from '@/components/clinic/ClinicLogo'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { ThemeToggle } from '@/components/common/ThemeToggle'
import { LanguageToggle } from '@/components/common/LanguageToggle'
import { TechnicalSupportButton } from '@/components/clinic/TechnicalSupportButton'

export const SIDEBAR_STORAGE_KEY = 'yc_sidebar'
/** Old key from the hide/show toggle; migrated by the head script. */
export const LEGACY_SIDEBAR_KEY = 'clinic_admin_sidebar_open'

/** expanded = full menu, compact = hidden menu with the icon shortcut rail. */
export type SidebarMode = 'expanded' | 'compact'

function readMode(): SidebarMode {
  if (typeof document === 'undefined') return 'expanded'
  const v = document.documentElement.dataset.ycSidebar
  return v === 'compact' || v === 'hidden' ? 'compact' : 'expanded'
}

const modeListeners = new Set<() => void>()
function subscribeMode(listener: () => void) {
  modeListeners.add(listener)
  return () => modeListeners.delete(listener)
}

/** Current desktop sidebar mode, shared by every caller and kept in sync with <html data-yc-sidebar>. */
export function useSidebarMode() {
  const mode = React.useSyncExternalStore<SidebarMode>(subscribeMode, readMode, () => 'expanded')
  const setMode = React.useCallback((next: SidebarMode) => {
    const root = document.documentElement
    if (next === 'expanded') delete root.dataset.ycSidebar
    else root.dataset.ycSidebar = next
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, next)
      localStorage.removeItem('yc_sidebar_last')
      localStorage.removeItem(LEGACY_SIDEBAR_KEY)
    } catch {}
    modeListeners.forEach((l) => l())
  }, [])
  /** Show full menu <-> hide to the icon rail. */
  const toggle = React.useCallback(() => setMode(readMode() === 'compact' ? 'expanded' : 'compact'), [setMode])
  return { mode, setMode, toggle, toggleHidden: toggle }
}

export interface SidebarNavItem {
  id: string
  name: string
  href?: string
  icon: React.ComponentType<{ className?: string }>
  badge?: React.ReactNode
  isAction?: boolean
  onClick?: () => void
  target?: string
}

interface SidebarProps {
  slug: string
  items: SidebarNavItem[]
  pathname: string
  isRtl: boolean
  language: string
  clinic: any
  roleLabel: string
  displayName: string
  showUpgrade: boolean
  packageLabel: string
  upgradeLabel: string
  onUpgrade: () => void
  onOpenPalette: () => void
  onLogout: () => void
  /** Where the logo leads; the reception board by default. */
  homeHref?: string
  /** Extra link above "log out", e.g. from the lab back to the clinic. */
  backLink?: { href: string; label: string }
  showBookingLink: boolean
  bookingLinkLabel: string
  logoutLabel: string
  copyright: string
  prefetch?: (href: string) => void
  cancelPrefetch?: () => void
  onPrefetchNow?: (href: string) => void
}

function NavTip({
  enabled,
  label,
  side,
  children,
}: {
  enabled: boolean
  label: string
  side: 'left' | 'right'
  children: React.ReactElement
}) {
  return (
    <Tooltip.Root disabled={!enabled}>
      <Tooltip.Trigger render={children} delay={80} />
      <Tooltip.Portal>
        <Tooltip.Positioner side={side} sideOffset={14}>
          <Tooltip.Popup className="yc-sb-tip">{label}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

function NavList({
  items,
  pathname,
  compactTips,
  tipSide,
  onNavigate,
  prefetch,
  cancelPrefetch,
  onPrefetchNow,
  packageLabel,
  cascade = false,
}: {
  items: SidebarNavItem[]
  pathname: string
  compactTips: boolean
  tipSide: 'left' | 'right'
  onNavigate?: () => void
  prefetch?: (href: string) => void
  cancelPrefetch?: () => void
  onPrefetchNow?: (href: string) => void
  packageLabel: string
  cascade?: boolean
}) {
  return (
    <ul className={`space-y-1 ${cascade ? 'yc-nd-cascade' : ''}`}>
      {items.map((item) => {
        const Icon = item.icon
        const isActive = item.href ? pathname === item.href : false
        if (item.isAction) {
          return (
            <li key={item.id} data-nav-id={item.id}>
              <NavTip enabled={compactTips} label={item.name} side={tipSide}>
                <button
                  type="button"
                  data-tone="amber"
                  onClick={() => {
                    onNavigate?.()
                    item.onClick?.()
                  }}
                  className="yc-sb-item motion-press w-full"
                  aria-label={item.name}
                >
                  <Icon />
                  <span className="yc-sb-label flex-1 text-start font-bold">{item.name}</span>
                  <span className="yc-sb-x shrink-0 rounded-full border border-amber-500/25 bg-amber-500/15 px-2 py-0.5 text-[0.625rem] font-bold">
                    {packageLabel}
                  </span>
                </button>
              </NavTip>
            </li>
          )
        }
        return (
          <li key={item.id} data-nav-id={item.id}>
            <NavTip enabled={compactTips} label={item.name} side={tipSide}>
              <Link
                href={item.href!}
                target={item.target}
                prefetch={item.id === 'appointments' || item.id === 'doctor-workspace'}
                onMouseEnter={() => prefetch?.(item.href!)}
                onMouseLeave={cancelPrefetch}
                onFocus={() => onPrefetchNow?.(item.href!)}
                onClick={() => onNavigate?.()}
                data-active={isActive ? '' : undefined}
                aria-current={isActive ? 'page' : undefined}
                className="yc-sb-item motion-press"
              >
                <Icon />
                <span className="yc-sb-label flex-1">{item.name}</span>
                {item.badge && !isActive ? (
                  <span className="yc-sb-x shrink-0 rounded-full border border-[#02CFF3]/25 bg-[#02CFF3]/10 px-2 py-0.5 text-[0.625rem] font-bold text-[#77E7FF]">
                    {item.badge}
                  </span>
                ) : null}
              </Link>
            </NavTip>
          </li>
        )
      })}
    </ul>
  )
}

function ProfileCard(props: SidebarProps & { compactAware: boolean }) {
  const { clinic, displayName, roleLabel, showUpgrade, onUpgrade, upgradeLabel, packageLabel, compactAware } = props
  return (
    <div className={`rounded-2xl border border-white/10 bg-white/[0.05] p-2.5 ${compactAware ? 'yc-sb-card' : ''}`}>
      <div className="flex items-center gap-3">
        <Avatar className="h-10 w-10 shrink-0 rounded-2xl border-2 border-[#02CFF3]/35 shadow-sm">
          <AvatarImage src={clinic?.heroImage} alt="" className="rounded-2xl object-cover" />
          <AvatarFallback className="rounded-2xl bg-[#087CF4]/20 text-sm font-bold text-[#77E7FF]">
            <User className="h-5 w-5" />
          </AvatarFallback>
        </Avatar>
        <div className={`min-w-0 flex-1 text-start ${compactAware ? 'yc-sb-label' : ''}`}>
          <h3 className="truncate text-xs font-bold text-white">{displayName}</h3>
          <div className="mt-0.5 flex items-center gap-1.5">
            <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400 motion-safe:animate-pulse" />
            <span className="truncate text-[0.625rem] font-medium text-white/55">{roleLabel}</span>
          </div>
        </div>
      </div>
      {showUpgrade && (
        <button
          type="button"
          onClick={onUpgrade}
          className={`motion-press mt-2.5 flex w-full items-center justify-between rounded-xl border border-[#087CF4]/35 bg-[#087CF4]/15 px-2.5 py-1.5 text-xs font-bold text-[#77E7FF] hover:bg-[#087CF4]/25 ${compactAware ? 'yc-sb-xhide' : ''}`}
        >
          <span className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5" />
            {upgradeLabel}
          </span>
          <span className="rounded bg-white/10 px-1.5 py-0.5 text-[0.625rem]">{packageLabel}</span>
        </button>
      )}
    </div>
  )
}

/** Desktop sidebar (lg and up). */
export function ClinicSidebar(props: SidebarProps) {
  const { mode, toggle } = useSidebarMode()
  const compact = mode === 'compact'

  // Ctrl/Cmd + B shows or hides the sidebar (desktop).
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'b') {
        const t = e.target as HTMLElement | null
        if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
        e.preventDefault()
        toggle()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggle])
  const tipSide: 'left' | 'right' = props.isRtl ? 'left' : 'right'
  const en = props.language !== 'ar'

  return (
    <Tooltip.Provider delay={80} closeDelay={40}>
      <aside
        className="yc-sidebar dark relative z-30 hidden shrink-0 select-none flex-col border-e border-white/5 bg-gradient-to-b from-[#0B1E45] to-[#06132E] text-white shadow-xl print:hidden lg:flex"
        aria-label={en ? 'Main navigation' : 'القائمة الرئيسية'}
      >
        <div className="flex h-[72px] shrink-0 items-center px-3.5">
          <Link href={props.homeHref || `/clinic/${props.slug}/admin`} className="flex min-w-0 items-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-[#02CFF3]">
            <span className="yc-sb-xhide"><ClinicLogo size="md" variant="dark" /></span>
            <span className="yc-sb-c ms-1"><ClinicLogo iconOnly size="md" /></span>
          </Link>
        </div>

        <div className="shrink-0 px-3 pb-2">
          <ProfileCard {...props} compactAware />
        </div>

        <nav className="flex-1 overflow-y-auto overflow-x-hidden px-3 py-2">
          <NavList
            items={props.items}
            pathname={props.pathname}
            compactTips={compact}
            tipSide={tipSide}
            prefetch={props.prefetch}
            cancelPrefetch={props.cancelPrefetch}
            onPrefetchNow={props.onPrefetchNow}
            packageLabel={props.packageLabel}
          />
        </nav>

        <div className="shrink-0 space-y-1.5 border-t border-white/10 px-3 py-3">
          <NavTip enabled={compact} label={compact ? (en ? 'Show menu (Ctrl B)' : 'إظهار القائمة (Ctrl B)') : (en ? 'Hide menu (Ctrl B)' : 'إخفاء القائمة (Ctrl B)')} side={tipSide}>
            <button
              type="button"
              onClick={toggle}
              aria-pressed={compact}
              className="yc-sb-item motion-press w-full text-white/70 hover:text-white"
              aria-label={compact ? (en ? 'Show menu' : 'إظهار القائمة') : (en ? 'Hide menu' : 'إخفاء القائمة')}
            >
              {compact ? (
                <PanelRightOpen className={props.isRtl ? '' : 'rotate-180'} />
              ) : (
                <PanelRightClose className={props.isRtl ? '' : 'rotate-180'} />
              )}
              <span className="yc-sb-label flex-1 text-start text-xs font-bold">{en ? 'Hide menu' : 'إخفاء القائمة'}</span>
              <kbd className="yc-sb-x rounded-md bg-white/10 px-1.5 py-0.5 font-mono text-[0.625rem] text-white/70" dir="ltr">Ctrl B</kbd>
            </button>
          </NavTip>
          <NavTip enabled={compact} label={en ? 'Quick search (Ctrl K)' : 'بحث سريع (Ctrl K)'} side={tipSide}>
            <button type="button" onClick={props.onOpenPalette} className="yc-sb-item motion-press w-full border border-[#02CFF3]/20 bg-[#02CFF3]/[0.06]" aria-label={en ? 'Quick search' : 'بحث سريع'}>
              <Search />
              <span className="yc-sb-label flex-1 text-start font-black text-white">{en ? 'Quick search' : 'بحث سريع'}</span>
              <kbd className="yc-sb-x rounded-md bg-white/10 px-1.5 py-0.5 font-mono text-[0.625rem] text-white/80" dir="ltr">Ctrl K</kbd>
            </button>
          </NavTip>

          <div className="yc-sb-xhide flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.05] px-2 py-1.5">
            <span className="text-[0.625rem] font-bold text-white/55">{en ? 'Theme & language' : 'المظهر واللغة'}</span>
            <div className="flex items-center gap-1.5">
              <LanguageToggle variant="icon" />
              <ThemeToggle />
            </div>
          </div>

          <div className="yc-sb-xhide">
            <TechnicalSupportButton variant="block" className="h-10 rounded-xl border-white/10 bg-white/[0.05] text-white/85 hover:bg-white/10 hover:text-white" />
          </div>

          {props.backLink && (
            <NavTip enabled={compact} label={props.backLink.label} side={tipSide}>
              <Link href={props.backLink.href} className="yc-sb-item" aria-label={props.backLink.label}>
                <Stethoscope />
                <span className="yc-sb-label flex-1">{props.backLink.label}</span>
              </Link>
            </NavTip>
          )}

          {props.showBookingLink && (
            <NavTip enabled={compact} label={props.bookingLinkLabel} side={tipSide}>
              <Link href={`/clinic/${props.slug}`} target="_blank" className="yc-sb-item" aria-label={props.bookingLinkLabel}>
                <ExternalLink />
                <span className="yc-sb-label flex-1">{props.bookingLinkLabel}</span>
              </Link>
            </NavTip>
          )}

          <NavTip enabled={compact} label={props.logoutLabel} side={tipSide}>
            <button type="button" onClick={props.onLogout} className="yc-sb-item w-full !text-[#ff8a8e] hover:!bg-[#E5484D]/12" aria-label={props.logoutLabel}>
              <LogOut className="!text-[#ff8a8e]" />
              <span className="yc-sb-label flex-1 text-start font-bold">{props.logoutLabel}</span>
            </button>
          </NavTip>

          <p className="yc-sb-xhide pt-1 text-center text-[0.625rem] font-medium text-white/30">{props.copyright}</p>
        </div>
      </aside>
    </Tooltip.Provider>
  )
}

/** Top-bar button that hides the desktop menu to its icon rail or shows it again (Ctrl/Cmd + B). */
export function SidebarModeToggle({ isRtl, language, className = '' }: { isRtl: boolean; language: string; className?: string }) {
  const { mode, toggle } = useSidebarMode()
  const en = language !== 'ar'
  const hidden = mode === 'compact'
  const label = hidden ? (en ? 'Show menu' : 'إظهار القائمة') : en ? 'Hide menu' : 'إخفاء القائمة'
  const Icon = hidden ? PanelRightOpen : PanelRightClose
  return (
    <button
      type="button"
      onClick={toggle}
      title={`${label} (Ctrl B)`}
      aria-label={label}
      aria-pressed={hidden}
      aria-keyshortcuts="Control+B"
      className={`yc-sb-toggle motion-press hidden h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border text-foreground/80 transition-colors hover:bg-secondary lg:inline-flex ${className}`}
    >
      <Icon className={`h-[1.15rem] w-[1.15rem] text-primary ${isRtl ? '' : 'rotate-180'}`} />
    </button>
  )
}

/** Mobile + tablet navigation drawer (below lg). Slides from the reading side. */
export function ClinicNavDrawer({
  open,
  onOpenChange,
  ...props
}: SidebarProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const en = props.language !== 'ar'
  const popupRef = React.useRef<HTMLDivElement | null>(null)
  const drag = React.useRef<{ x: number; dx: number; id: number } | null>(null)

  // Swipe toward the edge to close.
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') return
    drag.current = { x: e.clientX, dx: 0, id: e.pointerId }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    const el = popupRef.current
    if (!d || !el || d.id !== e.pointerId) return
    const raw = e.clientX - d.x
    const toward = props.isRtl ? Math.max(0, raw) : Math.min(0, raw)
    if (Math.abs(toward) < 8 && d.dx === 0) return
    d.dx = toward
    el.setAttribute('data-dragging', '')
    el.style.transform = `translate3d(${toward}px,0,0)`
  }
  const onPointerUp = () => {
    const d = drag.current
    const el = popupRef.current
    drag.current = null
    if (!d || !el) return
    el.removeAttribute('data-dragging')
    el.style.transform = ''
    if (Math.abs(d.dx) > 80) onOpenChange(false)
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => onOpenChange(next)}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="yc-navdrawer-backdrop lg:hidden" />
        <DialogPrimitive.Popup
          ref={popupRef}
          className="yc-navdrawer dark bg-gradient-to-b from-[#0B1E45] to-[#06132E] text-white lg:hidden"
          aria-label={en ? 'Main navigation' : 'القائمة الرئيسية'}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-white/10 px-4">
            <ClinicLogo size="sm" variant="dark" />
            <div className="flex items-center gap-1.5">
              <LanguageToggle variant="icon" />
              <ThemeToggle />
              <DialogPrimitive.Close
                className="grid h-10 w-10 place-items-center rounded-xl text-white/70 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-[#02CFF3]"
                aria-label={en ? 'Close menu' : 'إغلاق القائمة'}
              >
                <X className="h-5 w-5" />
              </DialogPrimitive.Close>
            </div>
          </div>

          <div className="shrink-0 px-3 pt-3">
            <ProfileCard
              {...props}
              compactAware={false}
              onUpgrade={() => {
                onOpenChange(false)
                props.onUpgrade()
              }}
            />
          </div>

          <nav className="flex-1 overflow-y-auto px-3 py-3">
            <NavList
              items={props.items}
              pathname={props.pathname}
              compactTips={false}
              tipSide="left"
              onNavigate={() => onOpenChange(false)}
              packageLabel={props.packageLabel}
              cascade
            />
          </nav>

          <div className="shrink-0 space-y-1.5 border-t border-white/10 px-3 py-3" style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' }}>
            <button
              type="button"
              onClick={() => {
                onOpenChange(false)
                props.onOpenPalette()
              }}
              className="yc-sb-item w-full border border-[#02CFF3]/20 bg-[#02CFF3]/[0.06]"
            >
              <Search />
              <span className="yc-sb-label flex-1 text-start font-black text-white">{en ? 'Quick search' : 'بحث سريع'}</span>
            </button>
            <TechnicalSupportButton variant="block" className="h-10 rounded-xl border-white/10 bg-white/[0.05] text-white/85 hover:bg-white/10 hover:text-white" />
            {props.backLink && (
              <Link href={props.backLink.href} className="yc-sb-item" onClick={() => onOpenChange(false)}>
                <Stethoscope />
                <span className="yc-sb-label flex-1">{props.backLink.label}</span>
              </Link>
            )}
            {props.showBookingLink && (
              <Link href={`/clinic/${props.slug}`} target="_blank" className="yc-sb-item" onClick={() => onOpenChange(false)}>
                <ExternalLink />
                <span className="yc-sb-label flex-1">{props.bookingLinkLabel}</span>
              </Link>
            )}
            <button type="button" onClick={props.onLogout} className="yc-sb-item w-full !text-[#ff8a8e]">
              <LogOut className="!text-[#ff8a8e]" />
              <span className="yc-sb-label flex-1 text-start font-bold">{props.logoutLabel}</span>
            </button>
          </div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
