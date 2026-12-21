'use client'

import { ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { Tooltip } from '@base-ui/react/tooltip'
import { onAuthStateChanged } from 'firebase/auth'
import { collection, onSnapshot, query, where } from 'firebase/firestore'
import { ChevronLeft, LogOut, Menu, UserRound, X } from 'lucide-react'
import { OwnerNavigationContext, type OwnerTab } from '@/components/owner/OwnerNavigationContext'
import {
  ALL_OWNER_NAV_ITEMS,
  OWNER_EDITOR_PAGE,
  OWNER_NAVIGATION_SECTIONS,
  parseOwnerTab,
  type OwnerNavItemConfig,
} from '@/components/owner/OwnerNavigationConfig'
import { OwnerAccessGate, useOwnerSession } from '@/components/owner/OwnerAccessGate'
import { OwnerNotificationsDropdown } from '@/components/owner/OwnerNotificationsDropdown'
import { ClinicLogo } from '@/components/clinic/ClinicLogo'
import { SidebarModeToggle, useSidebarMode } from '@/components/clinic/ClinicSidebar'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { ThemeToggle } from '@/components/common/ThemeToggle'
import { LanguageToggle } from '@/components/common/LanguageToggle'
import { auth, db } from '@/lib/firebase'
import { useLanguage } from '@/context/LanguageContext'

export default function OwnerLayout({ children }: { children: ReactNode }) {
  return (
    <OwnerAccessGate>
      <OwnerShell>{children}</OwnerShell>
    </OwnerAccessGate>
  )
}

/** Keeps the open page in ?tab= so refresh, Back/Forward and shared links work. */
function useOwnerTabRoute() {
  const [activeTab, setTab] = useState<OwnerTab>(() =>
    typeof window === 'undefined'
      ? 'home'
      : parseOwnerTab(new URLSearchParams(window.location.search).get('tab'), true),
  )

  useEffect(() => {
    // A first-load redirect (e.g. ?tab=add -> clinics) is written back once.
    const url = new URL(window.location.href)
    const current = url.searchParams.get('tab')
    const wanted = activeTab === 'home' ? null : activeTab
    if (current !== wanted) {
      if (wanted) url.searchParams.set('tab', wanted)
      else url.searchParams.delete('tab')
      window.history.replaceState(window.history.state, '', url)
    }
    const onPop = () => setTab(parseOwnerTab(new URLSearchParams(window.location.search).get('tab')))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Push outside the state updater: React may run updaters twice, which
  // recorded the same page twice and made Back look broken.
  const currentRef = useRef(activeTab)
  currentRef.current = activeTab
  const setActiveTab = useCallback((tab: OwnerTab) => {
    if (currentRef.current === tab) return
    currentRef.current = tab
    const url = new URL(window.location.href)
    if (tab === 'home') url.searchParams.delete('tab')
    else url.searchParams.set('tab', tab)
    window.history.pushState(window.history.state, '', url)
    setTab(tab)
  }, [])

  return { activeTab, setActiveTab }
}

function OwnerShell({ children }: { children: ReactNode }) {
  const { dir, isRtl } = useLanguage()
  const session = useOwnerSession()
  const { mode } = useSidebarMode()
  const compact = mode === 'compact'
  const { activeTab, setActiveTab } = useOwnerTabRoute()
  const [ownerEmail, setOwnerEmail] = useState('')
  const [ownerPhotoUrl, setOwnerPhotoUrl] = useState<string | null>(null)
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false)
  const [newRequestsCount, setNewRequestsCount] = useState(0)
  const mainRef = useRef<HTMLElement>(null)

  useEffect(() => {
    let unsubRequests: (() => void) | null = null
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setOwnerPhotoUrl(user?.photoURL || null)
      setOwnerEmail(user?.email || '')
      unsubRequests?.()
      unsubRequests = null
      if (!user) return
      unsubRequests = onSnapshot(
        query(collection(db, 'trial_requests'), where('status', '==', 'new')),
        (snap) => setNewRequestsCount(snap.size),
        () => {
          // The requests page keeps its own count from the server API.
        },
      )
    })
    return () => {
      unsubRequests?.()
      unsubAuth()
    }
  }, [])

  // Every page starts at the top (the main column is the scroll container, not the window).
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 })
  }, [activeTab])

  // Ctrl/Cmd + B hides the menu to the icon rail or shows it again.
  const { toggle } = useSidebarMode()
  useEffect(() => {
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

  const selectTab = (tab: OwnerTab) => {
    setActiveTab(tab)
    setMobileDrawerOpen(false)
  }

  const page = activeTab === 'add' ? null : ALL_OWNER_NAV_ITEMS.find((i) => i.id === activeTab)
  const parentPage = ALL_OWNER_NAV_ITEMS.find((i) => i.id === OWNER_EDITOR_PAGE.parent)
  const title = page ? (isRtl ? page.labelAr : page.labelEn) : isRtl ? OWNER_EDITOR_PAGE.labelAr : OWNER_EDITOR_PAGE.labelEn
  const hint = page ? (isRtl ? page.hintAr : page.hintEn) : isRtl ? OWNER_EDITOR_PAGE.hintAr : OWNER_EDITOR_PAGE.hintEn
  const navActiveId: OwnerTab = activeTab === 'add' ? OWNER_EDITOR_PAGE.parent : activeTab
  const tipSide: 'left' | 'right' = isRtl ? 'left' : 'right'

  const profile = (
    <div className="yc-sb-card flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.05] p-2">
      <Avatar className="h-9 w-9 shrink-0 border-2 border-[#02CFF3]/35">
        <AvatarImage
          src={ownerPhotoUrl || undefined}
          alt={isRtl ? 'صورة مالك المنصة' : 'Platform owner profile'}
          referrerPolicy="no-referrer"
          className="object-cover object-center"
        />
        <AvatarFallback className="bg-[#087CF4]/20 text-[#77E7FF]">
          <UserRound className="h-4 w-4" />
        </AvatarFallback>
      </Avatar>
      <div className="yc-sb-label min-w-0 flex-1">
        <p className="truncate text-xs font-bold text-white">{isRtl ? 'مالك المنصة' : 'Platform owner'}</p>
        <p className="truncate text-[0.625rem] text-white/55" dir="ltr">{ownerEmail}</p>
      </div>
    </div>
  )

  const navItem = (item: OwnerNavItemConfig, inDrawer: boolean) => {
    const Icon = item.icon
    const active = navActiveId === item.id
    const label = isRtl ? item.labelAr : item.labelEn
    const badge = item.showBadge && newRequestsCount > 0 ? newRequestsCount : 0
    const button = (
      <button
        key={item.id}
        type="button"
        onClick={() => selectTab(item.id)}
        data-active={active ? '' : undefined}
        aria-current={active ? 'page' : undefined}
        aria-label={badge ? `${label} (${badge})` : label}
        data-owner-nav={item.id}
        className="yc-sb-item motion-press w-full cursor-pointer"
      >
        <Icon />
        <span className={`${inDrawer ? '' : 'yc-sb-label'} flex-1 text-start`}>{label}</span>
        {badge > 0 && (
          <span
            className={`${inDrawer ? '' : 'yc-sb-x'} inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1.5 text-[0.625rem] font-black text-white tabular-nums`}
          >
            {badge}
          </span>
        )}
        {badge > 0 && !inDrawer && (
          <span className="yc-sb-c absolute top-1.5 end-2 size-2 rounded-full bg-rose-500 ring-2 ring-[#0B1E45]" aria-hidden />
        )}
      </button>
    )
    if (inDrawer) return button
    return (
      <Tooltip.Root key={item.id} disabled={!compact}>
        <Tooltip.Trigger render={button} delay={80} />
        <Tooltip.Portal>
          <Tooltip.Positioner side={tipSide} sideOffset={14}>
            <Tooltip.Popup className="yc-sb-tip">{label}</Tooltip.Popup>
          </Tooltip.Positioner>
        </Tooltip.Portal>
      </Tooltip.Root>
    )
  }

  const navSections = (inDrawer: boolean) =>
    OWNER_NAVIGATION_SECTIONS.map((section) => (
      <div key={section.id} className="space-y-1">
        <div
          className={`${inDrawer ? '' : 'yc-sb-label'} px-3 pb-1 pt-2 text-[0.625rem] font-black uppercase tracking-wider text-white/40`}
        >
          {isRtl ? section.titleAr : section.titleEn}
        </div>
        {section.items.map((item) => navItem(item, inDrawer))}
      </div>
    ))

  const logoutLabel = isRtl ? 'تسجيل الخروج' : 'Sign out'

  return (
    <OwnerNavigationContext.Provider
      value={{ activeTab, setActiveTab, newRequestsCount, setNewRequestsCount }}
    >
      <div
        className="flex h-dvh min-h-0 overflow-hidden bg-[#F4FAFF] font-sans text-foreground transition-colors duration-200 dark:bg-background"
        dir={dir}
      >
        {/* Desktop sidebar: full menu or icon rail (Ctrl/Cmd + B) */}
        <Tooltip.Provider delay={80} closeDelay={40}>
          <aside
            className="yc-sidebar dark relative z-30 hidden h-full shrink-0 select-none flex-col border-e border-white/5 bg-gradient-to-b from-[#0B1E45] to-[#06132E] text-white shadow-xl lg:flex"
            aria-label={isRtl ? 'قائمة لوحة المالك' : 'Owner navigation'}
          >
            <div className="flex h-[72px] shrink-0 items-center gap-2 px-3.5">
              <button
                type="button"
                onClick={() => selectTab('home')}
                className="flex min-w-0 items-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-[#02CFF3]"
                aria-label={isRtl ? 'الرئيسية' : 'Home'}
              >
                <span className="yc-sb-xhide"><ClinicLogo size="md" variant="dark" /></span>
                <span className="yc-sb-c ms-1"><ClinicLogo iconOnly size="md" /></span>
              </button>
              <span className="yc-sb-x ms-auto rounded-full border border-[#02CFF3]/25 bg-[#02CFF3]/10 px-2 py-0.5 text-[0.625rem] font-bold text-[#77E7FF]">
                {isRtl ? 'المالك' : 'Owner'}
              </span>
            </div>

            <nav className="min-h-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden px-3 py-2 no-scrollbar">
              {navSections(false)}
            </nav>

            <div className="shrink-0 space-y-2 border-t border-white/10 px-3 py-3">
              <div className="yc-sb-xhide flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.05] px-2 py-1.5">
                <span className="text-[0.625rem] font-bold text-white/55">{isRtl ? 'المظهر واللغة' : 'Theme & language'}</span>
                <div className="flex items-center gap-1">
                  <LanguageToggle variant="icon" />
                  <ThemeToggle />
                </div>
              </div>
              {profile}
              {session && (
                <Tooltip.Root disabled={!compact}>
                  <Tooltip.Trigger
                    delay={80}
                    render={
                      <button
                        type="button"
                        onClick={() => void session.logout()}
                        disabled={session.busy}
                        aria-label={logoutLabel}
                        className="yc-sb-item w-full cursor-pointer !text-[#ff8a8e] hover:!bg-[#E5484D]/12 disabled:opacity-50"
                      >
                        <LogOut className="!text-[#ff8a8e]" />
                        <span className="yc-sb-label flex-1 text-start font-bold">{logoutLabel}</span>
                      </button>
                    }
                  />
                  <Tooltip.Portal>
                    <Tooltip.Positioner side={tipSide} sideOffset={14}>
                      <Tooltip.Popup className="yc-sb-tip">{logoutLabel}</Tooltip.Popup>
                    </Tooltip.Positioner>
                  </Tooltip.Portal>
                </Tooltip.Root>
              )}
            </div>
          </aside>
        </Tooltip.Provider>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {/* Top bar: page title + notifications (all sizes) */}
          <header className="yc-topbar z-20 flex h-16 shrink-0 items-center gap-3 border-b border-border/60 bg-background/85 px-3 backdrop-blur-md sm:px-4 lg:h-[72px] lg:px-6">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="motion-press inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border text-foreground/80 hover:bg-secondary lg:hidden"
              aria-label={isRtl ? 'فتح القائمة' : 'Open menu'}
            >
              <Menu className="size-5" />
            </button>
            <SidebarModeToggle isRtl={isRtl} language={isRtl ? 'ar' : 'en'} />

            <div className="min-w-0 flex-1">
              {activeTab === 'add' && parentPage ? (
                <nav className="flex items-center gap-1 text-[0.6875rem] font-bold text-muted-foreground" aria-label={isRtl ? 'مسار الصفحة' : 'Breadcrumb'}>
                  <button type="button" onClick={() => selectTab(parentPage.id)} className="cursor-pointer hover:text-primary hover:underline">
                    {isRtl ? parentPage.labelAr : parentPage.labelEn}
                  </button>
                  <ChevronLeft className="size-3.5 ltr:rotate-180" />
                  <span className="text-foreground/80">{title}</span>
                </nav>
              ) : null}
              <h1 className="truncate text-base font-black text-[#061A38] dark:text-white sm:text-lg" key={activeTab}>
                {title}
              </h1>
              <p className="hidden truncate text-[0.6875rem] text-muted-foreground sm:block">{hint}</p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <div className="flex items-center gap-1 lg:hidden">
                <LanguageToggle variant="icon" />
              </div>
              <OwnerNotificationsDropdown onSelectRequest={() => selectTab('clinic-requests')} />
            </div>
          </header>

          {/* Mobile / tablet navigation drawer */}
          <DialogPrimitive.Root open={mobileDrawerOpen} onOpenChange={setMobileDrawerOpen}>
            <DialogPrimitive.Portal>
              <DialogPrimitive.Backdrop className="yc-navdrawer-backdrop lg:hidden" />
              <DialogPrimitive.Popup
                className="yc-navdrawer dark border-e border-white/5 bg-gradient-to-b from-[#0B1E45] to-[#06132E] p-4 text-white lg:hidden"
                aria-label={isRtl ? 'قائمة لوحة المالك' : 'Owner navigation'}
              >
                <div className="mb-3 flex shrink-0 items-center justify-between border-b border-white/10 pb-3">
                  <ClinicLogo size="sm" variant="dark" className="max-w-[140px]" />
                  <button
                    type="button"
                    onClick={() => setMobileDrawerOpen(false)}
                    aria-label={isRtl ? 'إغلاق القائمة' : 'Close navigation'}
                    className="cursor-pointer rounded-xl border border-white/15 p-2 text-white/70 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <X className="size-5" />
                  </button>
                </div>
                <div className="yc-nd-cascade min-h-0 flex-1 space-y-3 overflow-y-auto px-1 no-scrollbar">
                  {navSections(true)}
                </div>
                <div className="shrink-0 space-y-2 border-t border-white/10 pt-3">
                  <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.05] px-2 py-1.5">
                    <span className="text-[0.625rem] font-bold text-white/55">{isRtl ? 'المظهر واللغة' : 'Theme & language'}</span>
                    <div className="flex items-center gap-1">
                      <LanguageToggle variant="icon" />
                      <ThemeToggle />
                    </div>
                  </div>
                  {profile}
                  {session && (
                    <button
                      type="button"
                      onClick={() => void session.logout()}
                      disabled={session.busy}
                      className="yc-sb-item motion-press w-full cursor-pointer justify-center !text-[#ff8a8e]"
                    >
                      <LogOut className="!text-[#ff8a8e]" />
                      <span>{logoutLabel}</span>
                    </button>
                  )}
                </div>
              </DialogPrimitive.Popup>
            </DialogPrimitive.Portal>
          </DialogPrimitive.Root>

          <main
            ref={mainRef}
            className="min-h-0 min-w-0 flex-1 overflow-y-auto p-3 sm:p-4 lg:p-6 xl:p-8"
          >
            <div className="mx-auto w-full max-w-[1440px]">{children}</div>
          </main>
        </div>
      </div>
    </OwnerNavigationContext.Provider>
  )
}
