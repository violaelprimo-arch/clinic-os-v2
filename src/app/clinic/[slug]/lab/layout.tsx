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
} from 'lucide-react'
import { ClinicLogo } from '@/components/clinic/ClinicLogo'
import { ClinicLoading } from '@/components/clinic/ClinicLoading'
import { ThemeToggle } from '@/components/common/ThemeToggle'
import { LanguageToggle } from '@/components/common/LanguageToggle'
import { DynamicTheme } from '@/components/DynamicTheme'
import { useLanguage } from '@/context/LanguageContext'
import { loadClinicProfile } from '@/lib/clinic-profile-client'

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
        const [sessRes, profileClinic] = await Promise.all([
          fetch('/api/auth/session', { cache: 'no-store' }),
          loadClinicProfile(slug, { force: true }).catch(() => null),
        ])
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
    localStorage.removeItem('clinic_role')
    localStorage.removeItem('clinic_session_token')
    await fetch('/api/auth/session', { method: 'DELETE' }).catch(() => {})
    window.location.href = `/clinic/${slug}/login`
  }

  if (loading) {
    return <ClinicLoading fullScreen size="lg" label="جاري تحميل بوابة المعمل والأشعة..." />
  }

  const base = `/clinic/${slug}/lab`
  const navItems = [
    {
      id: 'reception',
      name: language === 'en' ? 'Lab Reception & Queue' : 'لوحة الاستقبال',
      href: base,
      icon: Calendar,
      badge: language === 'en' ? 'Live' : 'مباشر',
    },
    {
      id: 'tv',
      name: language === 'en' ? 'Waiting Screen (TV)' : 'شاشة الانتظار',
      href: `${base}/tv`,
      icon: Tv,
      badge: 'TV',
    },
    {
      id: 'patients',
      name: language === 'en' ? 'Patients & Barcodes' : 'سجل المرضى',
      href: `${base}/patients`,
      icon: Users,
    },
    {
      id: 'tests',
      name: language === 'en' ? 'Lab Tests & Results' : 'التحاليل',
      href: `${base}/tests`,
      icon: FlaskConical,
    },
    {
      id: 'radiology',
      name: language === 'en' ? 'Radiology & Imaging' : 'الأشعة',
      href: `${base}/radiology`,
      icon: ScanLine,
    },
    {
      id: 'inventory',
      name: language === 'en' ? 'Inventory & Purchases' : 'المخزون والمشتريات',
      href: `${base}/inventory`,
      icon: Package,
    },
    {
      id: 'accounts',
      name: language === 'en' ? 'Accounts & Billing' : 'الحسابات',
      href: `${base}/accounts`,
      icon: Receipt,
    },
    {
      id: 'finance',
      name: language === 'en' ? 'Financial Reports' : 'التقارير المالية',
      href: `${base}/finance`,
      icon: BarChart3,
    },
    {
      id: 'whatsapp',
      name: language === 'en' ? 'WhatsApp Messages' : 'رسائل الواتساب',
      href: `${base}/whatsapp`,
      icon: MessageSquare,
    },
  ]

  const isItemActive = (href: string) => {
    if (href === base) return pathname === base
    return pathname === href || pathname.startsWith(`${href}/`)
  }

  const SidebarContent = () => (
    <div className="flex flex-col h-full bg-card border-e border-border">
      {/* Lab Portal Brand Header */}
      <div className="p-4 border-b border-border space-y-3">
        <div className="flex items-center gap-3">
          {clinic?.logoUrl ? (
            <img src={clinic.logoUrl} alt={clinic.clinicName || 'Clinic'} className="w-10 h-10 rounded-xl object-cover border border-teal-500/30" />
          ) : (
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-600 to-emerald-500 text-white flex items-center justify-center shadow-sm">
              <Microscope className="w-5 h-5" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-black text-foreground truncate">
              {clinic?.clinicName || 'Yalla Clinic'}
            </h2>
            <span className="inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-500/25">
              بوابة المعمل والأشعة
            </span>
          </div>
        </div>

        <div className="rounded-xl bg-muted/50 px-3 py-2 text-[11px] flex items-center justify-between">
          <span className="font-bold text-foreground truncate">{user?.name || 'مسؤول المعمل'}</span>
          <span className="text-[10px] font-bold text-teal-600 dark:text-teal-400">
            {user?.branchName || (user?.role === 'doctor' ? 'كل الفروع' : 'الفرع الرئيسي')}
          </span>
        </div>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto p-3 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon
          const active = isItemActive(item.href)
          return (
            <Link
              key={item.id}
              href={item.href}
              className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-bold transition-all ${
                active
                  ? 'bg-gradient-to-l from-teal-600 to-emerald-600 text-white shadow-sm'
                  : 'text-muted-foreground hover:bg-teal-500/10 hover:text-teal-700 dark:hover:text-teal-300'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.name}</span>
              </span>
              {item.badge && (
                <span
                  className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-teal-500/10 text-teal-700 dark:text-teal-300'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </Link>
          )
        })}
      </nav>

      {/* Footer Actions */}
      <div className="p-3 border-t border-border space-y-2">
        {user?.role === 'doctor' && (
          <Link
            href={`/clinic/${slug}/admin/doctor`}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-bold bg-primary/10 text-primary hover:bg-primary/20 transition"
          >
            <Stethoscope className="w-4 h-4" />
            <span>العودة للوحة العيادة</span>
          </Link>
        )}
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-500/10 transition cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>{language === 'en' ? 'Sign Out' : 'تسجيل الخروج'}</span>
        </button>
      </div>
    </div>
  )

  return (
    <div dir={dir} className="min-h-screen bg-background text-foreground flex">
      <DynamicTheme color={clinic?.primaryColor} />

      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        <SidebarContent />
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
          <div className={`relative z-10 w-72 max-w-[85vw] h-full ${isRtl ? 'ml-auto' : 'mr-auto'}`}>
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="absolute top-3 left-3 p-1.5 rounded-lg bg-muted text-foreground"
            >
              <X className="w-4 h-4" />
            </button>
            <SidebarContent />
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-14 bg-card/90 backdrop-blur-md border-b border-border px-4 flex items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-border hover:bg-muted"
              aria-label="Menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-teal-500 animate-pulse" />
              <span className="text-xs sm:text-sm font-black text-foreground">
                {language === 'en' ? 'Yalla Lab & Radiology OS' : 'نظام المعمل والأشعة الذكي'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={`/clinic/${slug}/tv`}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-500/10 text-teal-700 dark:text-teal-300 border border-teal-500/25 text-xs font-bold hover:bg-teal-500/20 transition"
            >
              <Tv className="w-3.5 h-3.5" />
              <span>فتح شاشة النداء</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  )
}
