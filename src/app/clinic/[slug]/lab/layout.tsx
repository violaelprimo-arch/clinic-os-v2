'use client'

import React, { use, useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  Calendar,
  Tv,
  Users,
  FlaskConical,
  ScanLine,
  Package,
  Receipt,
  BarChart3,
  MessageSquare,
  LogOut,
  Menu,
  X,
  Stethoscope,
  ExternalLink,
  Microscope,
  SlidersHorizontal,
  ClipboardList,
  TestTube2,
  Activity,
} from 'lucide-react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { ClinicLogo } from '@/components/clinic/ClinicLogo'
import { ClinicLoading } from '@/components/clinic/ClinicLoading'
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

  const isItemActive = (href: string) => {
    if (href === base) return pathname === base
    return pathname === href || pathname.startsWith(`${href}/`)
  }

  const SidebarContent = () => (
    <div className="yc-sidebar dark flex flex-col h-full bg-gradient-to-b from-[#0B1E45] to-[#06132E] text-white border-e border-white/5">
      {/* Yalla Lab Brand Header */}
      <div className="p-4 border-b border-white/10 space-y-3">
        <div className="flex items-center gap-3">
          {clinic?.logoUrl ? (
            <img
              src={clinic.logoUrl}
              alt={clinic.clinicName || 'Yalla Clinic'}
              className="w-10 h-10 rounded-xl object-cover border border-[#06B6D4]/40 shadow-sm bg-white shrink-0"
            />
          ) : (
            <div className="w-10 h-10 rounded-xl bg-[#087CF4] flex items-center justify-center shadow-md shadow-[#087BFF]/30 shrink-0">
              <Activity className="w-5 h-5 text-white" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <h2 className="text-sm font-black text-white truncate">Yalla Lab</h2>
              <span className="w-2 h-2 rounded-full bg-[#06B6D4] animate-pulse shrink-0" />
            </div>
            <p className="text-[0.625rem] font-bold text-cyan-200/80 truncate">
              {clinic?.clinicName || 'Yalla Clinic'}
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-white/10 border border-white/10 px-3 py-2 text-[0.6875rem] flex items-center justify-between gap-2">
          <span className="font-bold text-white truncate">
            {user?.name || (clinic?.doctorName ? doctorDisplayName(clinic.doctorName, language !== 'en') : (language === 'en' ? 'Lab manager' : 'مسؤول المعمل'))}
          </span>
          <span className="text-[0.625rem] font-bold text-[#06B6D4] shrink-0">
            {user?.branchName || (user?.role === 'doctor' ? (language === 'en' ? 'All branches' : 'كل الفروع') : (language === 'en' ? 'Main branch' : 'الفرع الرئيسي'))}
          </span>
        </div>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto p-3 space-y-1">
        {visibleNavItems.map((item) => {
          const Icon = item.icon
          const active = isItemActive(item.href)
          return (
            <Link
              key={item.id}
              href={item.href}
              data-active={active ? '' : undefined}
              aria-current={active ? 'page' : undefined}
              className="yc-sb-item motion-press"
            >
              <Icon />
              <span className="flex-1 truncate">{item.name}</span>
              {item.badge && (
                <span className="shrink-0 rounded-full border border-[#02CFF3]/25 bg-[#02CFF3]/10 px-2 py-0.5 text-[0.625rem] font-bold text-[#77E7FF]">
                  {item.badge}
                </span>
              )}
            </Link>
          )
        })}
      </nav>

      {/* Footer Actions */}
      <div className="p-3 border-t border-white/10 space-y-2">
        {user?.role === 'doctor' && (
          <Link
            href={`/clinic/${slug}/admin/doctor`}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-bold bg-white/10 text-white hover:bg-white/20 transition"
          >
            <Stethoscope className="w-4 h-4 text-[#02CFF3]" />
            <span>{language === 'en' ? 'Back to clinic panel' : 'العودة للوحة العيادة'}</span>
          </Link>
        )}
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-rose-300 hover:bg-rose-500/20 transition cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>{language === 'en' ? 'Sign Out' : 'تسجيل الخروج'}</span>
        </button>
        <div className="pt-1 text-center text-[0.625rem] text-slate-400 font-medium">
          Yalla Lab • Yalla Clinic 2026
        </div>
      </div>
    </div>
  )

  return (
    <div dir={dir} className="min-h-screen bg-[#F1F7FC] dark:bg-slate-950 text-foreground flex">
      <DynamicTheme color={clinic?.primaryColor} />

      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen print:hidden">
        <SidebarContent />
      </aside>

      {/* Mobile Drawer */}
      <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Backdrop className="yc-navdrawer-backdrop lg:hidden" />
          <DialogPrimitive.Popup
            dir={dir}
            className="yc-navdrawer lg:hidden"
            aria-label={isRtl ? 'قائمة بوابة المعمل' : 'Lab portal navigation'}
          >
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label={isRtl ? 'إغلاق القائمة' : 'Close navigation'}
              className="absolute top-3 end-3 z-10 p-1.5 rounded-lg bg-white/10 text-white"
            >
              <X className="w-4 h-4" />
            </button>
            <SidebarContent />
          </DialogPrimitive.Popup>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-14 bg-card/90 backdrop-blur-md border-b border-border px-4 flex items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-border hover:bg-muted"
              aria-label={isRtl ? 'فتح القائمة' : 'Open menu'}
              aria-expanded={mobileOpen}
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-primary animate-pulse" />
              <span className="text-xs sm:text-sm font-black text-foreground">
                {clinic?.clinicName ? `${clinic.clinicName} — ${language === 'en' ? 'Lab & radiology portal' : 'بوابة المعمل والأشعة'}` : (language === 'en' ? 'Lab & radiology portal' : 'بوابة المعمل والأشعة')}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={`/clinic/${slug}/tv?mode=dual`}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary/10 text-primary border border-primary/25 text-xs font-bold hover:bg-primary/20 transition"
            >
              <Tv className="w-3.5 h-3.5" />
              <span>{language === 'en' ? 'Open call screen' : 'فتح شاشة النداء'}</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto print:p-0 print:max-w-none">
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
