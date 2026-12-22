'use client'

import React, { use, useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  BarChart3, Calendar, ClipboardList, FlaskConical, Menu, MessageSquare, Package, Plus, Receipt, ScanLine, Search,
  SlidersHorizontal, TestTube2, Tv, Users,
} from 'lucide-react'
import { ClinicLoading } from '@/components/clinic/ClinicLoading'
import { ClinicSidebar, ClinicNavDrawer, SidebarModeToggle } from '@/components/clinic/ClinicSidebar'
import { CommandPalette } from '@/components/clinic/CommandPalette'
import { LabBookingModal } from '@/components/clinic/lab/LabBookingModal'
import { openLabBooking } from '@/components/clinic/lab/LabKit'
import { labDisplayName, normalizeLabSettings } from '@/lib/lab-settings'
import { ThemeToggle } from '@/components/common/ThemeToggle'
import { LanguageToggle } from '@/components/common/LanguageToggle'
import { DynamicTheme } from '@/components/DynamicTheme'
import { MotionShell } from '@/components/common/MotionShell'
import { useLanguage } from '@/context/LanguageContext'
import { loadClinicProfile } from '@/lib/clinic-profile-client'
import { normalizeLabPermissions } from '@/lib/clinic-erp'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'
import { LockedFeatureScreen } from '@/lib/featurePermissions'
import { doctorDisplayName } from '@/lib/utils'
import { OfflineSyncIndicator } from '@/components/offline/OfflineSyncIndicator'
import { clearOfflineDataCache, clearOfflineSession, readOfflineSession, saveOfflineSession } from '@/lib/offline/session-cache'
import { isNetworkError } from '@/lib/offline/outbox'
import { clearFirestoreDeviceCache } from '@/lib/firebase'

export default function LabPortalLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ slug: string }>
}) {
  const { slug } = use(params)
  const pathname = usePathname()
  const { language, dir, isRtl } = useLanguage()

  const [loading, setLoading] = useState(true)
  const [user, setUser] = useState<any>(null)
  const [clinic, setClinic] = useState<any>(null)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)

  useEffect(() => {
    let active = true
    const init = async () => {
      try {
        let sessRes: Response
        let profileClinic: any
        try {
          ;[sessRes, profileClinic] = await Promise.all([
            fetch('/api/auth/session', { cache: 'no-store' }),
            loadClinicProfile(slug, { force: true }).catch(() => null),
          ])
        } catch (networkError) {
          // Offline: reopen from the last verified session on this device.
          const cached = isNetworkError(networkError) ? readOfflineSession<any, any>(slug) : null
          if (!cached || !active) throw networkError
          setUser(cached.user)
          setClinic(cached.clinic)
          return
        }
        if (!active) return
        if (!sessRes.ok) {
          window.location.href = `/clinic/${slug}/login`
          return
        }
        const sessData = await sessRes.json().catch(() => null)
        const u = sessData?.user
        if (!u || (u.slug && u.slug !== slug)) {
          window.location.href = `/clinic/${slug}/login`
          return
        }
        if (u.role === 'assistant') {
          window.location.href = `/clinic/${slug}/admin`
          return
        }
        setUser(u)
        setClinic(profileClinic)
        saveOfflineSession(slug, u, profileClinic)
      } catch {
        if (active) window.location.href = `/clinic/${slug}/login`
      } finally {
        if (active) setLoading(false)
      }
    }
    void init()
    return () => {
      active = false
    }
  }, [slug])

  useEffect(() => {
    setMobileOpen(false)
  }, [pathname])

  const handleLogout = async () => {
    clearOfflineSession(slug)
    await clearOfflineDataCache()
    localStorage.removeItem('clinic_role')
    localStorage.removeItem('clinic_session_token')
    await fetch('/api/auth/session', { method: 'DELETE' }).catch(() => {})
    await clearFirestoreDeviceCache()
    window.location.href = `/clinic/${slug}/login`
  }

  if (loading) {
    return <ClinicLoading fullScreen size="lg" label="جاري تحميل بوابة المعمل والأشعة..." />
  }

  const base = `/clinic/${slug}/lab`
  const navItems = [
    {
      id: 'reception',
      name: language === 'en' ? 'Lab Dashboard' : 'لوحة المعمل',
      href: base,
      icon: Calendar,
      badge: language === 'en' ? 'Live' : 'مباشر',
    },
    {
      id: 'orders',
      name: language === 'en' ? 'Lab Orders' : 'طلبات التحاليل',
      href: `${base}/orders`,
      icon: ClipboardList,
    },
    {
      id: 'samples',
      name: language === 'en' ? 'Samples & Workflow' : 'العينات ومراحل التنفيذ',
      href: `${base}/samples`,
      icon: TestTube2,
    },
    {
      id: 'tests',
      name: language === 'en' ? 'Lab Results' : 'نتائج التحاليل',
      href: `${base}/tests`,
      icon: FlaskConical,
    },
    {
      id: 'radiology',
      name: language === 'en' ? 'Radiology & Imaging' : 'الأشعة والتصوير',
      href: `${base}/radiology`,
      icon: ScanLine,
    },
    {
      id: 'settings',
      name: language === 'en' ? 'Tests & Packages' : 'دليل التحاليل والباقات',
      href: `${base}/settings`,
      icon: SlidersHorizontal,
    },
    {
      id: 'patients',
      name: language === 'en' ? 'Lab Patients & QR' : 'سجل مرضى المعمل',
      href: `${base}/patients`,
      icon: Users,
    },
    {
      id: 'inventory',
      name: language === 'en' ? 'Inventory & Reagents' : 'المخزون والمستلزمات',
      href: `${base}/inventory`,
      icon: Package,
    },
    {
      id: 'accounts',
      name: language === 'en' ? 'Accounts & Invoices' : 'الحسابات والفواتير',
      href: `${base}/accounts`,
      icon: Receipt,
    },
    {
      id: 'finance',
      name: language === 'en' ? 'Reports & Analytics' : 'التقارير والإحصائيات',
      href: `${base}/finance`,
      icon: BarChart3,
    },
    {
      id: 'tv',
      name: language === 'en' ? 'Lab Call Screen (TV)' : 'شاشة نداء المعمل',
      href: `${base}/tv`,
      icon: Tv,
      badge: 'TV',
    },
    {
      id: 'whatsapp',
      name: language === 'en' ? 'WhatsApp Messages' : 'رسائل الواتساب',
      href: `${base}/whatsapp`,
      icon: MessageSquare,
    },
  ]

  const labPerms = normalizeLabPermissions(clinic?.labPermissions)
  const labModuleFeature: Record<string, string> = {
    orders: 'labOrders', samples: 'labSamples', tests: 'labResults', settings: 'labCatalog', patients: 'labPatients', accounts: 'labAccounts',
    radiology: 'labRadiology', inventory: 'inventory', finance: 'finance', whatsapp: 'whatsapp', tv: 'tvScreen',
  }
  const isModuleOpen = (id: string) =>
    !clinic || !labModuleFeature[id] || isClinicFeatureEnabled(clinic, labModuleFeature[id])
  const visibleNavItems = navItems.filter(
    (item) =>
      isModuleOpen(item.id) &&
      (user?.role !== 'lab' || item.id === 'reception' || labPerms.modules.includes(item.id)),
  )

  // Route guard: a lab account can only open the modules granted to it in
  // the doctor's lab permissions (typing the URL is not a way around it).
  const currentModule = pathname.startsWith(`${base}/`) ? pathname.slice(base.length + 1).split('/')[0] : ''
  const moduleBlocked =
    user?.role === 'lab' &&
    Boolean(currentModule) &&
    navItems.some((item) => item.id === currentModule) &&
    !labPerms.modules.includes(currentModule)

  const isRtlText = (ar: string, en: string) => (isRtl ? ar : en)
  const primaryColor = clinic?.primaryColor || '#087CF4'
  const labName = labDisplayName(clinic)
  const canBook = !clinic || isClinicFeatureEnabled(clinic, 'lab')
  const today = new Intl.DateTimeFormat(isRtl ? 'ar-EG-u-nu-latn' : 'en-US', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Cairo',
  }).format(new Date())

  const sidebarProps = {
    slug,
    items: visibleNavItems,
    pathname,
    isRtl,
    language,
    clinic: { ...clinic, heroImage: normalizeLabSettings(clinic?.labSettings).logoUrl || clinic?.logoUrl || clinic?.heroImage },
    displayName: labName || isRtlText('المعمل', 'Laboratory'),
    roleLabel: [
      user?.role === 'doctor'
        ? doctorDisplayName(clinic?.doctorName || '', isRtl)
        : user?.name || isRtlText('مسؤول المعمل', 'Lab manager'),
      user?.branchName || (user?.role === 'doctor' ? isRtlText('كل الفروع', 'All branches') : ''),
    ].filter(Boolean).join(' • '),
    showUpgrade: false,
    packageLabel: '',
    upgradeLabel: '',
    onUpgrade: () => {},
    onOpenPalette: () => setPaletteOpen(true),
    onLogout: handleLogout,
    homeHref: base,
    backLink: user?.role === 'doctor'
      ? { href: `/clinic/${slug}/admin/doctor`, label: isRtlText('العودة للوحة العيادة', 'Back to clinic panel') }
      : undefined,
    showBookingLink: false,
    bookingLinkLabel: '',
    logoutLabel: isRtlText('تسجيل الخروج', 'Sign out'),
    copyright: isRtlText('جميع الحقوق محفوظة YallaCodeX 2026', 'All rights reserved YallaCodeX 2026'),
  }

  return (
    <div dir={dir} className="flex h-screen overflow-hidden bg-background font-sans text-foreground print:block print:h-auto print:overflow-visible print:bg-white">
      <DynamicTheme color={primaryColor} />
      <style dangerouslySetInnerHTML={{ __html: `:root { --primary: ${/^#[0-9a-f]{3,8}$/i.test(primaryColor) ? primaryColor : '#087CF4'}; }` }} />

      <ClinicSidebar {...sidebarProps} />
      <ClinicNavDrawer {...sidebarProps} open={mobileOpen} onOpenChange={setMobileOpen} />
      <CommandPalette
        slug={slug}
        isRtl={isRtl}
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        navItems={visibleNavItems}
        patientsHref={`${base}/patients`}
      />
      {canBook && <LabBookingModal slug={slug} clinic={clinic} />}

      <div className="relative flex h-screen min-w-0 flex-1 flex-col overflow-hidden print:block print:h-auto print:overflow-visible">
        <header className="yc-topbar z-20 flex h-[72px] shrink-0 items-center justify-between gap-3 border-b border-border/60 bg-background/85 px-4 backdrop-blur-md print:hidden md:px-6 2xl:px-8">
          <div className="flex min-w-0 max-w-lg flex-1 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label={isRtlText('فتح القائمة', 'Open menu')}
              aria-expanded={mobileOpen}
              className="motion-press grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border text-foreground hover:bg-secondary lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <SidebarModeToggle isRtl={isRtl} language={language} />
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label={isRtlText('بحث سريع', 'Quick search')}
              className="motion-press hidden h-11 w-full min-w-0 max-w-md items-center gap-2.5 rounded-2xl border border-border/70 bg-card px-3.5 text-start text-sm text-muted-foreground shadow-2xs transition-colors hover:border-primary/40 xl:flex"
            >
              <Search className="h-4 w-4 shrink-0" />
              <span className="flex-1 truncate">{isRtlText('ابحث باسم المريض أو التليفون أو الشاشة', 'Search patients, phones or screens')}</span>
              <kbd className="shrink-0 rounded-md border border-border bg-secondary/60 px-1.5 py-0.5 font-mono text-[0.625rem] font-bold" dir="ltr">Ctrl K</kbd>
            </button>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label={isRtlText('بحث سريع', 'Quick search')}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border text-foreground hover:bg-secondary xl:hidden"
            >
              <Search className="h-5 w-5" />
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 xl:gap-3">
            <div className="hidden h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-2xl border border-border/70 bg-card px-4 text-sm font-black shadow-2xs 2xl:flex">
              <Calendar className="h-3.5 w-3.5 text-primary" />
              <span>{today}</span>
            </div>
            {isModuleOpen('tv') && (
              <a
                href={`/clinic/${slug}/tv?mode=dual`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={isRtlText('فتح شاشة النداء', 'Open call screen')}
                className="motion-press inline-flex h-10 items-center gap-1.5 rounded-xl border border-border/70 bg-card px-3 text-sm font-bold hover:border-primary/40 xl:h-11 xl:rounded-2xl"
              >
                <Tv className="h-4 w-4 text-primary" />
                <span className="hidden md:inline">{isRtlText('شاشة النداء', 'Call screen')}</span>
              </a>
            )}
            <div className="hidden items-center gap-3 xl:flex">
              <LanguageToggle />
              <ThemeToggle />
            </div>
            {canBook && (
              <button
                type="button"
                onClick={() => openLabBooking()}
                className="motion-press inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-2xl bg-gradient-to-b from-[#1A8BFF] to-[#0A6FE6] px-3 text-sm font-black text-white shadow-lg shadow-primary/30 hover:brightness-110 sm:h-11 sm:px-4"
              >
                <Plus className="h-4 w-4" />
                {isRtlText('حجز جديد', 'New booking')}
              </button>
            )}
          </div>
        </header>

        <main className="relative z-10 flex-1 overflow-y-auto p-4 print:overflow-visible print:p-0 md:p-6 2xl:p-8">
          <MotionShell motionKey={pathname}>
            {clinic && !isClinicFeatureEnabled(clinic, 'lab') ? (
              <LockedFeatureScreen featureKey="lab" clinic={clinic} />
            ) : !isModuleOpen(currentModule) ? (
              <LockedFeatureScreen featureKey={labModuleFeature[currentModule]} clinic={clinic} />
            ) : moduleBlocked ? (
              <div className="max-w-lg mx-auto mt-12 p-8 rounded-3xl bg-card border border-rose-500/30 shadow-lg space-y-4 text-center" role="alert">
                <h2 className="text-xl font-black text-foreground">
                  {language === 'en' ? 'This section is not enabled for your account' : 'القسم ده مش متاح لحسابك'}
                </h2>
                <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                  {language === 'en'
                    ? 'The doctor has not granted this lab account access to this section.'
                    : 'الدكتور مفعّلش القسم ده لحسابات المعمل. ارجع للأقسام المتاحة لك.'}
                </p>
                <Link
                  href={base}
                  className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-bold text-sm shadow-sm hover:opacity-90 transition-opacity"
                >
                  {language === 'en' ? 'Back to lab dashboard' : 'الرجوع للوحة المعمل'}
                </Link>
              </div>
            ) : children}
          </MotionShell>
          <OfflineSyncIndicator slug={slug} area="lab" loginHref={`/clinic/${slug}/login`} />
        </main>
      </div>
    </div>
  )
}
