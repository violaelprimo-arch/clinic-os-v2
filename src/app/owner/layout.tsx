'use client'

import { ReactNode, useEffect, useState, useRef, useCallback } from 'react'
import {
  OwnerNavigationContext,
  type OwnerTab,
} from '@/components/owner/OwnerNavigationContext'
import {
  OWNER_NAVIGATION_SECTIONS,
} from '@/components/owner/OwnerNavigationConfig'
import { Menu, X, UserRound, LogOut } from 'lucide-react'
import { OwnerAccessGate, useOwnerSession } from '@/components/owner/OwnerAccessGate'
import { ClinicLogo } from '@/components/clinic/ClinicLogo'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { auth, db } from '@/lib/firebase'
import { onAuthStateChanged } from 'firebase/auth'
import { collection, query, onSnapshot } from 'firebase/firestore'
import { ThemeToggle } from '@/components/common/ThemeToggle'
import { LanguageToggle } from '@/components/common/LanguageToggle'
import { TechnicalSupportButton } from '@/components/clinic/TechnicalSupportButton'
import { useLanguage } from '@/context/LanguageContext'
import { toast } from 'sonner'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'

export default function OwnerLayout({ children }: { children: ReactNode }) {
  return (
    <OwnerAccessGate>
      <OwnerShell>{children}</OwnerShell>
    </OwnerAccessGate>
  )
}

function OwnerShell({ children }: { children: ReactNode }) {
  const { dir, isRtl } = useLanguage()
  const session = useOwnerSession()
  const [ownerEmail, setOwnerEmail] = useState('')
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false)
  const [activeOwnerTab, setActiveOwnerTab] = useState<OwnerTab>('clinics')
  const [newRequestsCount, setNewRequestsCount] = useState<number>(0)
  const [ownerPhotoUrl, setOwnerPhotoUrl] = useState<string | null>(null)

  const exportBackupRef = useRef<(() => void | Promise<void>) | null>(null)
  const editClinicRef = useRef<(() => void) | null>(null)

  const registerExportBackup = useCallback((fn: (() => void | Promise<void>) | null) => {
    exportBackupRef.current = fn
  }, [])

  const triggerExportBackup = useCallback(() => {
    if (exportBackupRef.current) {
      exportBackupRef.current()
    } else {
      toast.info(isRtl ? 'جاري تحضير النسخة الاحتياطية المشفرة...' : 'Preparing encrypted backup...')
    }
  }, [isRtl])

  const registerEditClinic = useCallback((fn: (() => void) | null) => {
    editClinicRef.current = fn
  }, [])

  const triggerEditClinic = useCallback(() => {
    if (editClinicRef.current) {
      editClinicRef.current()
    } else {
      setActiveOwnerTab('add')
    }
  }, [])

  useEffect(() => {
    return onAuthStateChanged(auth, (user) => {
      setOwnerPhotoUrl(user?.photoURL || null)
      setOwnerEmail(user?.email || '')
      if (user) {
        try {
          const q = query(collection(db, 'trial_requests'))
          const unsub = onSnapshot(
            q,
            (snap) => {
              const count = snap.docs.filter((d) => d.data()?.status === 'new').length
              setNewRequestsCount(count)
            },
            () => {
              // Ignore snapshot error
            }
          )
          return () => unsub()
        } catch {
          // ignore error
        }
      }
    })
  }, [])

  const handleSelectTab = (tab: OwnerTab) => {
    setActiveOwnerTab(tab)
    setMobileDrawerOpen(false)
  }

  const contextValue = {
    activeTab: activeOwnerTab,
    setActiveTab: setActiveOwnerTab,
    newRequestsCount,
    setNewRequestsCount,
    triggerExportBackup,
    registerExportBackup,
    triggerEditClinic,
    registerEditClinic,
  }

  return (
    <OwnerNavigationContext.Provider value={contextValue}>
      <div className="flex h-dvh min-h-0 overflow-hidden bg-background font-sans text-foreground transition-colors duration-200" dir={dir}>

        {/* Ambient background glows for authentic glassmorphism */}
        <div className="fixed top-20 -right-20 w-96 h-96 bg-primary/10 rounded-full blur-[120px] pointer-events-none -z-10" />
        <div className="fixed bottom-10 -left-20 w-80 h-80 bg-cyan-500/10 rounded-full blur-[100px] pointer-events-none -z-10" />

        {/* Desktop Sidebar */}
        <aside className="yc-sidebar dark z-20 hidden h-full w-72 shrink-0 flex-col overflow-hidden border-e border-white/5 bg-gradient-to-b from-[#0B1E45] to-[#06132E] text-white shadow-xl md:flex">
          
          {/* Brand Header */}
          <div className="shrink-0 border-b border-white/10 p-5">
            <div className="flex min-w-0 flex-col items-start gap-2">
              <ClinicLogo size="md" variant="dark" className="max-w-full" />
              <div className="min-w-0">
                <span className="flex items-center gap-2 text-base font-black tracking-tight text-white">
                  Clinic OS <span className="rounded-full border border-[#02CFF3]/25 bg-[#02CFF3]/10 px-2 py-0.5 text-[10px] font-bold text-[#77E7FF]">V2</span>
                </span>
                <p className="mt-1 text-xs text-white/55">
                  {isRtl ? 'لوحة تحكم المالِك' : 'Super Admin Portal'}
                </p>
              </div>
            </div>
          </div>

          {/* Grouped Navigation Items (4 Sections) */}
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-4 no-scrollbar">
            {OWNER_NAVIGATION_SECTIONS.map((section) => (
              <div key={section.id} className="space-y-1">
                <div className="px-3 pt-2 pb-1 text-[10px] font-black uppercase tracking-wider text-white/40 flex items-center justify-between">
                  <span>{isRtl ? section.titleAr : section.titleEn}</span>
                </div>

                <div className="space-y-1">
                  {section.items.map((item) => {
                    const Icon = item.icon

                    // 1. JSON Backup Action Item
                    if (item.isAction) {
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={triggerExportBackup}
                          className="yc-sb-item motion-press w-full cursor-pointer"
                        >
                          <Icon />
                          <span className="flex-1 truncate text-start">{isRtl ? item.labelAr : item.labelEn}</span>
                          <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-white/10 text-white/70">
                            JSON
                          </span>
                        </button>
                      )
                    }

                    // 2. Edit Clinic Details Tab / Action
                    if (item.id === 'add') {
                      const isActive = activeOwnerTab === 'add'
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={triggerEditClinic}
                          data-active={isActive ? '' : undefined}
                          aria-current={isActive ? 'page' : undefined}
                          className="yc-sb-item motion-press w-full cursor-pointer"
                        >
                          <Icon />
                          <span className="flex-1 truncate text-start">{isRtl ? item.labelAr : item.labelEn}</span>
                        </button>
                      )
                    }

                    // 3. Standard Navigation Tab
                    const isActive = activeOwnerTab === item.id

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectTab(item.id as OwnerTab)}
                        data-active={isActive ? '' : undefined}
                        aria-current={isActive ? 'page' : undefined}
                        className="yc-sb-item motion-press w-full cursor-pointer"
                      >
                        <Icon />
                        <span className="flex-1 truncate text-start">{isRtl ? item.labelAr : item.labelEn}</span>
                        {item.showBadge && newRequestsCount > 0 && (
                          <span className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 text-[10px] font-black rounded-full bg-rose-500 text-white">
                            {newRequestsCount}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* Sidebar Footer */}
          <div className="shrink-0 space-y-2.5 border-t border-white/10 p-3">
            <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.05] px-2 py-1.5">
              <span className="text-[10px] font-bold text-white/55">{isRtl ? 'المظهر واللغة' : 'Theme & language'}</span>
              <div className="flex items-center gap-1">
                <ThemeToggle />
                <LanguageToggle />
              </div>
            </div>

            <TechnicalSupportButton
              variant="block"
              className="h-10 min-w-0 justify-center rounded-xl border-white/10 bg-white/[0.05] px-2 text-[11px] text-white/85 hover:bg-white/10 hover:text-white sm:text-xs"
            />

            <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.05] p-2.5">
              <Avatar className="h-10 w-10 border-2 border-[#02CFF3]/35 shadow-sm">
                <AvatarImage
                  src={ownerPhotoUrl || undefined}
                  alt={isRtl ? 'صورة مالك المنصة' : 'Platform owner profile'}
                  referrerPolicy="no-referrer"
                  className="object-cover object-center"
                />
                <AvatarFallback className="bg-[#087CF4]/20 text-[#77E7FF]">
                  <UserRound className="h-5 w-5" />
                </AvatarFallback>
              </Avatar>
              <div className="flex-1 overflow-hidden">
                <p className="text-xs font-bold text-white truncate">
                  {isRtl ? 'مالك المنصة' : 'Platform owner'}
                </p>
                <p className="text-[10px] text-white/55 truncate" dir="ltr">
                  {ownerEmail}
                </p>
              </div>
              {session && (
                <button
                  type="button"
                  onClick={() => void session.logout()}
                  disabled={session.busy}
                  aria-label={isRtl ? 'تسجيل الخروج' : 'Sign out'}
                  title={isRtl ? 'تسجيل الخروج' : 'Sign out'}
                  className="motion-press grid size-9 shrink-0 place-items-center rounded-xl text-rose-300 hover:bg-rose-500/15 hover:text-rose-200 disabled:opacity-50 cursor-pointer"
                >
                  <LogOut className="size-4" />
                </button>
              )}
            </div>
          </div>
        </aside>

        {/* Main Content Container */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          
          {/* Mobile Header */}
          <header className="z-30 flex shrink-0 items-center justify-between border-b border-border/50 bg-card/85 p-3 backdrop-blur-md md:hidden">
            <div className="flex items-center gap-2">
              <ClinicLogo size="sm" className="max-w-[120px]" />
              <span className="hidden font-bold text-sm text-foreground sm:inline">Clinic OS</span>
            </div>
            <div className="flex items-center gap-2">
              <ThemeToggle />
              <LanguageToggle />
              <button
                onClick={() => setMobileDrawerOpen(!mobileDrawerOpen)}
                className="p-2 rounded-lg bg-muted/60 text-foreground cursor-pointer"
                aria-label={isRtl ? 'فتح القائمة' : 'Open menu'}
              >
                {mobileDrawerOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </header>

          {/* Mobile Nav Drawer */}
          <DialogPrimitive.Root open={mobileDrawerOpen} onOpenChange={setMobileDrawerOpen}>
            <DialogPrimitive.Portal>
              <DialogPrimitive.Backdrop className="yc-navdrawer-backdrop md:hidden" />
              <DialogPrimitive.Popup
                className="yc-navdrawer dark border-e border-white/5 bg-gradient-to-b from-[#0B1E45] to-[#06132E] p-4 text-white md:hidden"
                aria-label={isRtl ? 'قائمة لوحة المالك' : 'Owner navigation'}
              >
              <div className="mb-4 flex shrink-0 items-center justify-between border-b border-white/10 pb-3">
                <ClinicLogo size="sm" variant="dark" className="max-w-[140px]" />
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  aria-label={isRtl ? 'إغلاق القائمة' : 'Close navigation'}
                  className="rounded-xl border border-white/15 p-2 text-white/70 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <X className="size-5" />
                </button>
              </div>

              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-1 py-2 no-scrollbar">
                {OWNER_NAVIGATION_SECTIONS.map((section) => (
                  <div key={section.id} className="space-y-1">
                    <div className="px-3 py-1 text-[11px] font-black uppercase tracking-wider text-white/40">
                      {isRtl ? section.titleAr : section.titleEn}
                    </div>

                    <div className="space-y-1">
                      {section.items.map((item) => {
                        const Icon = item.icon

                        // Action: JSON Backup
                        if (item.isAction) {
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => {
                                setMobileDrawerOpen(false)
                                triggerExportBackup()
                              }}
                              className="yc-sb-item motion-press w-full cursor-pointer"
                            >
                              <Icon />
                              <span className="flex-1 text-start">{isRtl ? item.labelAr : item.labelEn}</span>
                              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/10 text-white/70">
                                JSON
                              </span>
                            </button>
                          )
                        }

                        // Action: Edit Clinic Details
                        if (item.id === 'add') {
                          const isActive = activeOwnerTab === 'add'
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => {
                                setMobileDrawerOpen(false)
                                triggerEditClinic()
                              }}
                              data-active={isActive ? '' : undefined}
                              className="yc-sb-item motion-press w-full cursor-pointer"
                            >
                              <Icon />
                              <span className="flex-1 text-start">{isRtl ? item.labelAr : item.labelEn}</span>
                            </button>
                          )
                        }

                        // Standard Tab
                        const isActive = activeOwnerTab === item.id

                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectTab(item.id as OwnerTab)}
                            data-active={isActive ? '' : undefined}
                            aria-current={isActive ? 'page' : undefined}
                            className="yc-sb-item motion-press w-full cursor-pointer"
                          >
                            <Icon />
                            <span className="flex-1 text-start">{isRtl ? item.labelAr : item.labelEn}</span>
                            {item.showBadge && newRequestsCount > 0 && (
                              <span className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 text-[10px] font-black rounded-full bg-rose-500 text-white">
                                {newRequestsCount}
                              </span>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="shrink-0 space-y-2.5 border-t border-white/10 pt-4">
                <TechnicalSupportButton variant="block" className="h-10 rounded-xl border-white/10 bg-white/[0.05] text-white/85 hover:bg-white/10 hover:text-white" />
                {session && (
                  <button
                    type="button"
                    onClick={() => void session.logout()}
                    disabled={session.busy}
                    className="yc-sb-item motion-press w-full justify-center text-rose-300 hover:text-rose-200 cursor-pointer"
                  >
                    <LogOut />
                    <span>{isRtl ? 'تسجيل الخروج' : 'Sign out'}</span>
                  </button>
                )}
              </div>
            </DialogPrimitive.Popup>
            </DialogPrimitive.Portal>
          </DialogPrimitive.Root>

          {/* Dynamic Page Content */}
          <main className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-gradient-to-b from-background via-background/95 to-muted/20 p-3 sm:p-4 md:p-6 xl:p-8">
            <div className="mx-auto w-full max-w-[1440px] space-y-6">
              {children}
            </div>
          </main>
        </div>

      </div>
    </OwnerNavigationContext.Provider>
  )
}
