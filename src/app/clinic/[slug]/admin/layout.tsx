'use client'
import { DynamicTheme } from '@/components/DynamicTheme'
import { use, useEffect, useState, useMemo } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  FileText, Users, DollarSign, Calendar, Settings, Bot,
  LogOut, Receipt, Pill, Bell, Search, ExternalLink, Menu,
  X, CheckCircle, ChevronLeft, User, Building2, Sparkles, Clock, Crown, Tv, BarChart3, UserPlus,
  Package, FlaskConical, Stethoscope, PanelLeftClose, PanelLeftOpen
} from 'lucide-react'
import { db, auth } from '@/lib/firebase'
import { collection, doc, getDoc, getDocs } from 'firebase/firestore'
import { signOut, signInWithCustomToken } from 'firebase/auth'
import { ClinicLogo } from '@/components/clinic/ClinicLogo'
import { ClinicLoading } from '@/components/clinic/ClinicLoading'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { BranchSelector } from '@/components/clinic/BranchSelector'
import { NotificationCenter } from '@/components/clinic/NotificationCenter'
import { TechnicalSupportButton } from '@/components/clinic/TechnicalSupportButton'
import { SubscriptionUpgradeModal } from '@/components/clinic/SubscriptionUpgradeModal'
import { MustChangePasswordModal } from '@/components/clinic/MustChangePasswordModal'
import { isClinicFeatureEnabled, LockedFeatureScreen, FeatureKey } from '@/lib/featurePermissions'
import { isClinicSuspended, isSuspendedReadOnlyPath } from '@/lib/clinicAccessPolicy'
import { ThemeToggle } from '@/components/common/ThemeToggle'
import { LanguageToggle } from '@/components/common/LanguageToggle'
import { useLanguage } from '@/context/LanguageContext'
import { ClinicAccessProvider } from '@/context/ClinicAccessContext'
import { MotionShell } from '@/components/common/MotionShell'
import { motion } from 'framer-motion'
import { useClinicWhatsAppPolicy } from '@/lib/useClinicWhatsAppPolicy'
import { loadClinicProfile, invalidateClinicProfileCache } from '@/lib/clinic-profile-client'

export default function AdminLayout({
  children,
  params
}: {
  children: React.ReactNode,
  params: Promise<{ slug: string }>
}) {
  const resolvedParams = use(params)
  const slug = resolvedParams.slug
  const pathname = usePathname()
  const { t, language, dir, isRtl } = useLanguage()
  const [role, setRole] = useState<string | null>(null)
  const [sessionVerified, setSessionVerified] = useState(false)
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const [mustChangePassword, setMustChangePassword] = useState(false)
  const [clinic, setClinic] = useState<any>(null)
  const { policy: waPolicy } = useClinicWhatsAppPolicy(slug, clinic)
  const [loading, setLoading] = useState(true)
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false)
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedBranchId, setSelectedBranchId] = useState<string>('all')
  const [showUpgradeModal, setShowUpgradeModal] = useState(false)
  const [packages, setPackages] = useState<any[]>([])
  // Default to false so packages / upgrade buttons never flash during load if hidden by owner
  const [showPackagesInClinics, setShowPackagesInClinics] = useState<boolean>(false)

  useEffect(() => {
    const saved = localStorage.getItem('clinic_selected_branch') || 'all'
    setSelectedBranchId(saved)
    const savedSidebar = localStorage.getItem('clinic_admin_sidebar_open')
    if (savedSidebar === 'false') setDesktopSidebarOpen(false)

    let active = true
    const loadPlatformMeta = async () => {
      try {
        const [pkgSnap, sysSnap] = await Promise.all([
          getDocs(collection(db, 'packages')),
          getDoc(doc(db, 'system', 'platformSettings')).catch(() => null),
        ])
        if (!active) return
        setPackages(pkgSnap.docs.map(d => ({ id: d.id, ...d.data() })))

        const applySettings = (data: Record<string, any> | undefined) => {
          if (data && typeof data.showPackagesInClinics === 'boolean') {
            setShowPackagesInClinics(data.showPackagesInClinics)
            if (!data.showPackagesInClinics) setShowUpgradeModal(false)
          }
        }

        if (sysSnap?.exists()) {
          applySettings(sysSnap.data())
        } else {
          const fallbackSnap = await getDoc(doc(db, 'platformSettings', 'main')).catch(() => null)
          if (active && fallbackSnap?.exists()) {
            applySettings(fallbackSnap.data())
          }
        }
      } catch {}
    }

    void loadPlatformMeta()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const handleOpenModal = () => {
      if (showPackagesInClinics) {
        setShowUpgradeModal(true)
      } else {
        setShowUpgradeModal(false)
      }
    }
    window.addEventListener('open_upgrade_modal', handleOpenModal)
    return () => window.removeEventListener('open_upgrade_modal', handleOpenModal)
  }, [showPackagesInClinics])

  // A branch can be normalized by the dashboard when an old or phantom
  // browser-saved branch ID no longer exists. Keep the header in sync.
  useEffect(() => {
    const onBranchChanged = (event: Event) => {
      const next = (event as CustomEvent<{ branchId?: string }>).detail?.branchId
      if (typeof next === 'string' && next) setSelectedBranchId(next)
    }
    window.addEventListener('clinic_branch_changed', onBranchChanged)
    return () => window.removeEventListener('clinic_branch_changed', onBranchChanged)
  }, [])

  const handleSelectBranch = (bId: string) => {
    // If assistant is locked to a specific branch, never permit switching
    const locked = typeof window !== 'undefined' ? localStorage.getItem('clinic_locked_branch') : null
    if (role === 'assistant' && locked) {
      bId = locked
    }
    setSelectedBranchId(bId)
    localStorage.setItem('clinic_selected_branch', bId)
    window.dispatchEvent(new CustomEvent('clinic_branch_changed', { detail: { branchId: bId } }))
  }

  useEffect(() => {
    let active = true
    setSessionVerified(false)
    setAuthError(null)
    const initialize = async () => {
      try {
        // Run session verification and clinic profile fetch in parallel instead of
        // waiting on Firebase custom-token sign-in before requesting staff-profile.
        const [res, profileClinic] = await Promise.all([
          fetch('/api/auth/session', {
            method: 'POST', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: '{}', cache: 'no-store',
          }),
          loadClinicProfile(slug).catch(() => null),
        ])
        const data = await res.json().catch(() => ({}))
        if (!active) return
        if (res.status === 401 || (data.user && data.user.slug !== slug)) {
          invalidateClinicProfileCache(slug)
          localStorage.removeItem('clinic_session_token')
          window.location.href = `/clinic/${slug}/login`
          return
        }
        if (!res.ok || !data.authenticated || !data.firebaseCustomToken) {
          throw new Error(data.error || 'تعذر استعادة جلسة Firebase')
        }
        if (data.user.role === 'lab') {
          window.location.href = `/clinic/${slug}/lab`
          return
        }
        setRole(data.user.role)
        localStorage.setItem('clinic_role', data.user.role)
        setMustChangePassword(data.user.mustChangePassword === true)
        if (data.user.role === 'assistant' && data.user.branchId) {
          setSelectedBranchId(data.user.branchId)
          localStorage.setItem('clinic_selected_branch', data.user.branchId)
          localStorage.setItem('clinic_locked_branch', data.user.branchId)
        } else {
          localStorage.removeItem('clinic_locked_branch')
        }

        const [, clinicData] = await Promise.all([
          signInWithCustomToken(auth, data.firebaseCustomToken),
          profileClinic ? Promise.resolve(profileClinic) : loadClinicProfile(slug, { force: true }),
        ])
        if (!active) return
        setClinic(clinicData)
        setIsAuthenticated(true)
      } catch (error) {
        if (active) setAuthError(error instanceof Error ? error.message : 'تعذر الاتصال بالخادم')
      } finally {
        if (active) { setLoading(false); setSessionVerified(true) }
      }
    }
    void initialize()
    return () => { active = false }
  }, [slug])

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileDrawerOpen(false)
  }, [pathname])

  const handleLogout = async () => {
    await signOut(auth)
    localStorage.removeItem('clinic_role')
    localStorage.removeItem('clinic_session_token')
    await fetch('/api/auth/session', { method: 'DELETE' }).catch(() => {})
    window.location.href = `/clinic/${slug}/login`
  }

  // Calculate days until expiration with sanitization for 5-digit years (e.g. 20266 -> 2026)
  const daysUntilExpiration = useMemo(() => {
    if (!clinic?.expirationDate) return null
    let expStr = String(clinic.expirationDate).trim()
    if (expStr.length > 10 && expStr.startsWith('20266')) {
      expStr = expStr.replace('20266', '2026')
    }
    const expTime = new Date(expStr).getTime()
    if (isNaN(expTime)) return null
    return Math.ceil((expTime - Date.now()) / (1000 * 3600 * 24))
  }, [clinic?.expirationDate])

  const localizedDate = useMemo(() => {
    try {
      const locale = language === 'ar' ? 'ar-EG' : 'en-US'
      return new Intl.DateTimeFormat(locale, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      }).format(new Date())
    } catch (e) {
      return new Date().toLocaleDateString()
    }
  }, [language])

  const assistantPermissions = clinic?.assistantPermissions || ['appointments']
  const primaryColor = clinic?.primaryColor || '#087CF4'
  const subscriptionSuspended = isClinicSuspended(clinic)
  const isHistoricalRoute = isSuspendedReadOnlyPath(pathname, slug)

  const navItems = [
    {
      id: 'appointments',
      name: t('nav_queue', 'لوحة الاستقبال'),
      href: `/clinic/${slug}/admin`,
      icon: Calendar,
      badge: t('live', 'مباشر')
    },
    {
      id: 'doctor-workspace',
      name: t('nav_doctor_workspace', 'لوحة الدكتور'),
      href: `/clinic/${slug}/admin/doctor`,
      icon: Stethoscope,
      badge: 'Pro'
    },
    {
      id: 'in-clinic-booking',
      name: t('nav_in_clinic_booking', 'الحجز داخل العيادة'),
      href: `/clinic/${slug}/admin/booking`,
      icon: UserPlus,
      badge: t('badge_in_clinic', 'استقبال')
    },
    {
      id: 'waiting-tv',
      name: t('nav_tv_screen', 'شاشة الانتظار (TV)'),
      href: `/clinic/${slug}/tv`,
      icon: Tv,
      target: '_blank',
      badge: '4K'
    },
    {
      id: 'patients',
      name: t('nav_patients', 'سجل المرضى'),
      href: `/clinic/${slug}/admin/patients`,
      icon: Users
    },
    {
      id: 'prescriptions',
      name: t('nav_prescriptions', 'الروشتات الطبية'),
      href: `/clinic/${slug}/admin/prescriptions`,
      icon: FileText
    },
    {
      id: 'drugs',
      name: t('nav_drugs', 'دليل الأدوية'),
      href: `/clinic/${slug}/admin/drugs`,
      icon: Pill
    },
    {
      id: 'lab',
      name: t('nav_lab', 'المعمل'),
      href: `/clinic/${slug}/lab`,
      icon: FlaskConical,
      target: '_blank'
    },
    {
      id: 'inventory',
      name: t('nav_inventory', 'المخزون والمشتريات'),
      href: `/clinic/${slug}/admin/inventory`,
      icon: Package
    },
    {
      id: 'accounts',
      name: t('nav_accounts', 'الحسابات'),
      href: `/clinic/${slug}/admin/accounts`,
      icon: Receipt
    },
    {
      id: 'finance',
      name: t('nav_finance', 'التقارير المالية'),
      href: `/clinic/${slug}/admin/finance`,
      icon: DollarSign
    },
    {
      id: 'analytics',
      name: t('nav_analytics', 'التحليلات والإحصائيات'),
      href: `/clinic/${slug}/admin/analytics`,
      icon: BarChart3
    },
    {
      id: 'ai-training',
      name: t('nav_ai_training', 'المساعد الذكي'),
      href: `/clinic/${slug}/admin/ai-training`,
      icon: Bot
    },
    {
      id: 'branches',
      name: t('nav_branches', 'إدارة الفروع'),
      href: `/clinic/${slug}/admin/branches`,
      icon: Building2
    },
    ...(showPackagesInClinics ? [{
      id: 'packages',
      name: t('nav_packages', 'الباقات والاشتراك'),
      href: '#packages',
      icon: Crown,
      isAction: true,
      onClick: () => setShowUpgradeModal(true)
    }] : []),
    ...(role === 'doctor' && waPolicy.sectionVisible ? [{ id:'whatsapp', name: t('nav_whatsapp', 'رسائل واتساب'), href:`/clinic/${slug}/admin/whatsapp`, icon:Settings }] : []),
    {
      id: 'settings',
      name: t('nav_settings', 'الإعدادات'),
      href: `/clinic/${slug}/admin/settings`,
      icon: Settings
    },
  ]

  // Find the active package for this clinic
  const activePackage = useMemo(() => {
    if (!clinic?.packageName) return null
    return packages.find(p => (clinic?.packageId && p.id === clinic.packageId) || p.name === clinic?.packageName) || clinic?.packageData || null
  }, [clinic?.packageName, packages])

  // Check feature permissions for this clinic
  const isFinanceEnabled = useMemo(() => isClinicFeatureEnabled(clinic, 'finance', activePackage), [clinic, activePackage])
  const isDrugsEnabled = useMemo(() => isClinicFeatureEnabled(clinic, 'drugs', activePackage), [clinic, activePackage])
  const isPrescriptionsEnabled = useMemo(() => isClinicFeatureEnabled(clinic, 'prescriptions', activePackage), [clinic, activePackage])
  const isAiEnabled = useMemo(() => isClinicFeatureEnabled(clinic, 'ai', activePackage), [clinic, activePackage])
  const isBranchesEnabled = useMemo(() => isClinicFeatureEnabled(clinic, 'branches', activePackage), [clinic, activePackage])
  const isAnalyticsEnabled = useMemo(() => isClinicFeatureEnabled(clinic, 'analytics', activePackage), [clinic, activePackage])
  const isInventoryEnabled = useMemo(() => isClinicFeatureEnabled(clinic, 'inventory', activePackage) || isClinicFeatureEnabled(clinic, 'purchases', activePackage), [clinic, activePackage])
  const isLabEnabled = useMemo(() => isClinicFeatureEnabled(clinic, 'lab', activePackage), [clinic, activePackage])
  const isExpensesEnabled = useMemo(() => isClinicFeatureEnabled(clinic, 'expenses', activePackage), [clinic, activePackage])

  // Route-level lock detector
  const currentLockedFeature = useMemo<FeatureKey | null>(() => {
    if (!clinic || subscriptionSuspended) return null
    if (pathname.includes('/admin/accounts') || pathname.includes('/admin/finance')) {
      if (!isFinanceEnabled) return 'finance'
    }
    if (pathname.includes('/admin/inventory')) {
      if (!isInventoryEnabled) return 'inventory'
    }
    if (pathname.includes('/admin/lab')) {
      if (!isLabEnabled) return 'lab'
    }
    if (pathname.includes('/admin/drugs')) {
      if (!isDrugsEnabled) return 'drugs'
    }
    if (pathname.includes('/admin/prescriptions')) {
      if (!isPrescriptionsEnabled) return 'prescriptions'
    }
    if (pathname.includes('/admin/branches')) {
      if (!isBranchesEnabled) return 'branches'
    }
    if (pathname.includes('/admin/ai-training')) {
      if (!isAiEnabled) return 'ai'
    }
    if (pathname.includes('/admin/analytics')) {
      if (!isAnalyticsEnabled) return 'analytics'
    }
    return null
  }, [pathname, clinic, subscriptionSuspended, isFinanceEnabled, isDrugsEnabled, isPrescriptionsEnabled, isBranchesEnabled, isAiEnabled, isAnalyticsEnabled, isInventoryEnabled, isLabEnabled])

  // Filter based on role, assistant permissions, and package feature locks
  const filteredNav = navItems.filter(item => {
    if (subscriptionSuspended) return ['patients', 'accounts', 'finance'].includes(item.id)
    if (clinic?.hiddenTabs && Array.isArray(clinic.hiddenTabs) && clinic.hiddenTabs.includes(item.id)) return false
    if (activePackage?.hiddenTabs && Array.isArray(activePackage.hiddenTabs) && activePackage.hiddenTabs.includes(item.id)) return false
    if (item.id === 'doctor-workspace' && role !== 'doctor') return false
    if (item.id === 'analytics' && !isAnalyticsEnabled) return false
    if ((item.id === 'accounts' || item.id === 'finance') && !isFinanceEnabled) return false
    if (item.id === 'drugs' && !isDrugsEnabled) return false
    if (item.id === 'inventory' && !isInventoryEnabled) return false
    if (item.id === 'lab' && !isLabEnabled) return false
    if (item.id === 'prescriptions' && !isPrescriptionsEnabled) return false
    if (item.id === 'ai-training' && !isAiEnabled) return false
    if (item.id === 'branches' && !isBranchesEnabled) return false
    if (item.id === 'whatsapp' && !waPolicy.sectionVisible) return false
    if (item.id === 'packages' && showPackagesInClinics === false) return false

    if (role === 'doctor') return true
    if (role === 'assistant') {
      if (item.id === 'doctor-workspace' || item.id === 'packages' || item.id === 'branches' || item.id === 'settings' || item.id === 'ai-training' || item.id === 'whatsapp') return false
      if (item.id === 'in-clinic-booking' || item.id === 'waiting-tv') {
        return assistantPermissions.includes('appointments') || assistantPermissions.includes(item.id)
      }
      if (item.id === 'analytics') {
        return assistantPermissions.includes('analytics') || assistantPermissions.includes('appointments') || assistantPermissions.includes('finance')
      }
      return assistantPermissions.includes(item.id)
    }
    return false
  })

  // Quick bottom nav shortcuts for mobile
  const bottomNavItems = subscriptionSuspended
    ? [
        { id: 'patients', name: 'سجل المرضى', href: `/clinic/${slug}/admin/patients`, icon: Users },
        { id: 'accounts', name: 'الحسابات', href: `/clinic/${slug}/admin/accounts`, icon: Receipt },
        { id: 'finance', name: 'التقارير المالية', href: `/clinic/${slug}/admin/finance`, icon: DollarSign }
      ]
    : [
    { id: 'dashboard', name: t('nav_queue', 'الاستقبال'), href: `/clinic/${slug}/admin`, icon: Calendar },
    ...(role === 'doctor'
      ? [{ id: 'doctor-workspace', name: t('nav_doctor_workspace', 'الدكتور'), href: `/clinic/${slug}/admin/doctor`, icon: Stethoscope }]
      : []),
    ...(role === 'doctor' || assistantPermissions.includes('appointments') || assistantPermissions.includes('in-clinic-booking')
      ? [{ id: 'in-clinic-booking', name: t('nav_in_clinic_booking', 'الحجز'), href: `/clinic/${slug}/admin/booking`, icon: UserPlus }]
      : []),
    ...(role === 'doctor' || assistantPermissions.includes('patients')
      ? [{ id: 'patients', name: t('nav_patients', 'المرضى'), href: `/clinic/${slug}/admin/patients`, icon: Users }]
      : []),
    ...(isPrescriptionsEnabled && (role === 'doctor' || assistantPermissions.includes('prescriptions'))
      ? [{ id: 'prescriptions', name: t('nav_prescriptions', 'الروشتات'), href: `/clinic/${slug}/admin/prescriptions`, icon: FileText }]
      : []),
    ...(isFinanceEnabled && (role === 'doctor' || assistantPermissions.includes('accounts') || assistantPermissions.includes('finance'))
      ? [{ id: 'accounts', name: t('nav_accounts', 'الحسابات'), href: `/clinic/${slug}/admin/accounts`, icon: Receipt }]
      : []),
    { id: 'more', name: t('actions', 'المزيد'), icon: Menu, isAction: true },
  ]

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault()
    if (!searchQuery.trim()) return
    window.location.href = `/clinic/${slug}/admin/patients?search=${encodeURIComponent(searchQuery)}`
  }

  if (authError) {
    return <div role="alert" className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center">
      <p>{authError}</p>
      <button className="rounded-xl bg-primary text-primary-foreground px-6 py-3" onClick={() => window.location.reload()}>إعادة المحاولة</button>
    </div>
  }
  if (loading || !sessionVerified || !isAuthenticated) {
    return <ClinicLoading fullScreen size="lg" label={t('loading', 'جاري تحميل نظام العيادة...')} />
  }

  return (
    <div className="flex h-screen bg-background font-sans overflow-hidden text-foreground print:block print:h-auto print:overflow-visible print:bg-white transition-colors duration-200" dir={dir}>
      <DynamicTheme color={primaryColor} />
      <style dangerouslySetInnerHTML={{ __html: `:root { --primary: ${primaryColor}; }` }} />

      {/* =========================================================================
          1. DESKTOP SIDEBAR (Theme-Aware: Clean White in Light / Deep Navy in Dark)
         ========================================================================= */}
      <aside className={`w-68 bg-white/80 dark:bg-[#081226]/90 backdrop-blur-2xl text-sidebar-foreground hidden ${desktopSidebarOpen ? 'lg:flex' : 'lg:hidden'} flex-col border-e border-sidebar-border/80 dark:border-white/10 relative z-30 shrink-0 select-none shadow-xl print:hidden transition-all duration-200`}>
        {/* Brand Header */}
        <div className="p-4 border-b border-sidebar-border/80 dark:border-white/10 bg-sidebar/50 backdrop-blur-sm">
          <div className="flex items-center justify-between gap-2">
            <Link href={`/clinic/${slug}/admin`} className="flex items-center gap-3 min-w-0">
              <ClinicLogo size="md" variant="auto" />
            </Link>
            <button
              type="button"
              onClick={() => {
                setDesktopSidebarOpen(false)
                try { localStorage.setItem('clinic_admin_sidebar_open', 'false') } catch {}
              }}
              title={language === 'ar' ? 'إخفاء القائمة الجانبية' : 'Hide Sidebar'}
              aria-label={language === 'ar' ? 'إخفاء القائمة الجانبية' : 'Hide Sidebar'}
              className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-secondary/80 border border-transparent hover:border-border transition-colors cursor-pointer shrink-0"
            >
              <PanelLeftClose className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
            </button>
          </div>

          {/* Doctor Profile Mini Card */}
          <div className="mt-3 p-3 rounded-2xl bg-secondary/50 dark:bg-[#0E2342]/70 border border-sidebar-border/80 dark:border-white/10 shadow-sm backdrop-blur-md transition-colors">
            <div className="flex items-center gap-3">
              <Avatar className="w-10 h-10 rounded-2xl border-2 border-primary/40 shadow-sm shrink-0">
                <AvatarImage src={clinic?.heroImage} alt="Doctor" className="object-cover rounded-2xl" />
                <AvatarFallback className="bg-primary/10 text-primary font-bold text-sm rounded-2xl">
                  <User className="w-5 h-5" />
                </AvatarFallback>
              </Avatar>
              <div className="overflow-hidden flex-1 text-start">
                <h3 className="font-bold text-xs text-foreground truncate">
                  {clinic?.doctorName ? `د. ${clinic.doctorName}` : (clinic?.clinicName || 'العيادة الطبية')}
                </h3>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                  <span className="text-[10px] text-muted-foreground font-medium truncate">
                    {role === 'assistant' ? t('assistant', 'مساعد العيادة') : t('certified_doctor', 'طبيب معتمد')}
                  </span>
                </div>
              </div>
            </div>

            {/* Upgrade Account Button right under the doctor's name */}
            {showPackagesInClinics && (
              <button
                type="button"
                onClick={() => setShowUpgradeModal(true)}
                className="mt-2.5 w-full py-1.5 px-2.5 rounded-xl bg-gradient-to-r from-primary/15 via-primary/10 to-primary/5 hover:from-primary/20 hover:to-primary/10 border border-primary/25 text-primary flex items-center justify-between text-xs font-bold transition-all cursor-pointer shadow-2xs group active:scale-95"
              >
                <span className="flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-primary group-hover:rotate-12 transition-transform" />
                  {t('upgrade_account', 'ترقية الحساب / الباقات')}
                </span>
                <span className="text-[10px] bg-primary/20 text-primary px-1.5 py-0.5 rounded font-mono font-bold">
                  {clinic?.packageName || 'الأساسية'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto p-3 space-y-1.5 py-3">
          {filteredNav.map((item) => {
            const Icon = item.icon
            const isActive = item.href ? pathname === item.href : false

            if ((item as any).isAction) {
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={(item as any).onClick}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-all duration-200 cursor-pointer text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 font-bold active:scale-98 border border-amber-500/25 shadow-xs group"
                >
                  <div className="flex items-center gap-3">
                    <Icon className="w-4.5 h-4.5 text-amber-500 group-hover:scale-110 transition-transform" />
                    <span className="text-xs tracking-wide">{item.name}</span>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                    {clinic?.packageName || t('upgrade', 'ترقية')}
                  </span>
                </button>
              )
            }

            return (
              <Link key={item.href} href={item.href} target={(item as any).target} prefetch={item.id === 'appointments' || item.id === 'doctor-workspace'}>
                <div
                  className={`relative flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-colors duration-200 cursor-pointer ${
                    isActive
                      ? 'text-white font-bold'
                      : 'text-muted-foreground hover:text-foreground hover:bg-secondary/70 dark:hover:bg-white/5 font-semibold active:scale-98'
                  }`}
                >
                  {isActive && (
                    <motion.div
                      layoutId="clinicSidebarActivePill"
                      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                      className="absolute inset-0 rounded-xl bg-[#0066FF] shadow-[0_4px_20px_rgba(0,102,255,0.45)] border border-white/20"
                    />
                  )}
                  <div className="relative z-10 flex items-center gap-3">
                    <Icon className={`w-4.5 h-4.5 ${isActive ? 'text-white' : 'text-primary/70 dark:text-muted-foreground'}`} />
                    <span className="text-xs tracking-wide">{item.name}</span>
                  </div>
                  {item.badge && !isActive && (
                    <span className="relative z-10 text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                      {item.badge}
                    </span>
                  )}
                </div>
              </Link>
            )
          })}
        </nav>

        {/* Sidebar Footer */}
        <div className="p-3 border-t border-sidebar-border/80 dark:border-white/10 bg-sidebar/50 space-y-2">
          <div className="flex items-center justify-between px-2 py-1.5 rounded-xl bg-secondary/50 dark:bg-[#0E2342]/70 border border-sidebar-border/80 dark:border-white/10">
            <span className="text-[10px] font-bold text-muted-foreground">{language === 'ar' ? 'المظهر واللغة:' : 'Theme & Lang:'}</span>
            <div className="flex items-center gap-1.5">
              <LanguageToggle variant="icon" />
              <ThemeToggle />
            </div>
          </div>
          <TechnicalSupportButton variant="block" className="bg-secondary/60 dark:bg-[#0E2342]/70 text-foreground border-sidebar-border/80 dark:border-white/10 hover:bg-secondary hover:text-foreground rounded-xl" />
          {sessionVerified && role !== 'doctor' && <Link
            href={`/clinic/${slug}`}
            target="_blank"
            className="flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold text-muted-foreground hover:text-primary hover:bg-secondary/70 dark:hover:bg-white/5 transition-colors"
          >
            <span className="flex items-center gap-2">
              <ExternalLink className="w-3.5 h-3.5 text-primary" />
              {t('patient_booking_page', 'صفحة الحجز للمرضى')}
            </span>
            <ChevronLeft className="w-3.5 h-3.5 rtl:rotate-0 ltr:rotate-180" />
          </Link>}
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            {t('logout', 'تسجيل الخروج')}
          </button>
          <div className="pt-1.5 text-center text-[10px] text-muted-foreground/80 font-medium border-t border-sidebar-border/80 dark:border-white/10">
            {t('copyright_notice', 'جميع الحقوق محفوظة YallaCodeX 2026')}
          </div>
        </div>
      </aside>

      {/* =========================================================================
          2. MOBILE DRAWER OVERLAY
         ========================================================================= */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs lg:hidden transition-opacity"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <div
            className={`fixed inset-y-0 ${isRtl ? 'right-0 border-l' : 'left-0 border-r'} w-72 bg-sidebar text-sidebar-foreground shadow-2xl flex flex-col z-50 p-4 border-sidebar-border`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-sidebar-border">
              <ClinicLogo size="md" variant="auto" />
              <div className="flex items-center gap-1.5">
                <LanguageToggle variant="icon" />
                <ThemeToggle />
                <button
                  onClick={() => setMobileDrawerOpen(false)}
                  className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Mobile Doctor Profile */}
            <div className="mt-3 p-2.5 rounded-2xl bg-secondary/60 dark:bg-card-elevated border border-sidebar-border">
              <div className="flex items-center gap-2.5">
                <Avatar className="w-9 h-9 border border-primary/30 shadow-2xs shrink-0">
                  <AvatarImage src={clinic?.heroImage} alt="Doctor" className="object-cover" />
                  <AvatarFallback className="bg-primary/10 text-primary font-bold text-xs">
                    <User className="w-4 h-4" />
                  </AvatarFallback>
                </Avatar>
                <div className="overflow-hidden flex-1 text-start">
                  <h3 className="font-bold text-xs text-foreground truncate">
                    {clinic?.doctorName ? `د. ${clinic.doctorName}` : (clinic?.clinicName || 'العيادة الطبية')}
                  </h3>
                  <span className="text-[10px] text-muted-foreground font-medium block truncate">
                    {role === 'assistant' ? t('assistant', 'مساعد العيادة') : t('certified_doctor', 'طبيب معتمد')}
                  </span>
                </div>
              </div>
            </div>

            <nav className="flex-1 overflow-y-auto py-3 space-y-1">
              {filteredNav.map((item) => {
                const Icon = item.icon
                const isActive = item.href ? pathname === item.href : false

                if ((item as any).isAction) {
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setMobileDrawerOpen(false)
                        if ((item as any).onClick) (item as any).onClick()
                      }}
                      className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-all text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/25 font-bold cursor-pointer"
                    >
                      <div className="flex items-center gap-3">
                        <Icon className="w-4.5 h-4.5 text-amber-500" />
                        <span className="text-xs font-bold">{item.name}</span>
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20">
                        {clinic?.packageName || t('upgrade', 'ترقية')}
                      </span>
                    </button>
                  )
                }

                return (
                  <Link key={item.href} href={item.href} target={(item as any).target} prefetch={item.id === 'appointments' || item.id === 'doctor-workspace'}>
                    <div
                      className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-all ${
                        isActive
                          ? 'bg-primary text-primary-foreground font-bold shadow-md shadow-primary/25 border border-white/20'
                          : 'text-muted-foreground hover:text-foreground hover:bg-secondary/70 dark:hover:bg-card-elevated'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <Icon className="w-4.5 h-4.5" />
                        <span className="text-xs font-bold">{item.name}</span>
                      </div>
                    </div>
                  </Link>
                )
              })}
            </nav>

            <div className="pt-3 border-t border-sidebar-border space-y-2">
              <TechnicalSupportButton variant="block" className="bg-secondary/60 dark:bg-card-elevated text-foreground border-sidebar-border hover:bg-secondary" />
              {sessionVerified && role !== 'doctor' && <Link
                href={`/clinic/${slug}`}
                target="_blank"
                className="flex items-center justify-between px-3 py-2 text-xs font-bold text-primary bg-secondary/80 dark:bg-card-elevated rounded-xl border border-sidebar-border"
              >
                <span className="flex items-center gap-2">
                  <ExternalLink className="w-3.5 h-3.5" /> {t('patient_booking_page', 'صفحة حجز المرضى')}
                </span>
              </Link>}
              <button
                onClick={handleLogout}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-bold text-destructive hover:bg-destructive/10 rounded-xl"
              >
                <LogOut className="w-3.5 h-3.5" /> {t('logout', 'تسجيل الخروج')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          3. MAIN WORKSPACE AREA & TOPBAR
         ========================================================================= */}
      <div className="flex-1 flex flex-col h-screen overflow-hidden print:h-auto print:overflow-visible print:block relative">
        {/* Subtle Ambient Background Orbs for Clean SaaS Depth (desktop only to prevent mobile blur repaint lag) */}
        <div className="hidden md:block fixed top-10 right-60 w-96 h-96 bg-primary/5 dark:bg-primary/10 rounded-full blur-[100px] pointer-events-none z-0 transform-gpu will-change-transform" />
        <div className="hidden md:block fixed bottom-10 left-20 w-96 h-96 bg-sky-500/5 dark:bg-sky-500/10 rounded-full blur-[120px] pointer-events-none z-0 transform-gpu will-change-transform" />

        {/* Sticky Topbar */}
        <header className="h-16 bg-card/80 backdrop-blur-md border-b border-border/80 px-4 md:px-8 flex items-center justify-between gap-4 z-20 shrink-0 print:hidden transition-colors duration-200">
          {/* Start side: Mobile Menu Button & Search */}
          <div className="flex items-center gap-3 flex-1 max-w-lg">
            <button
              onClick={() => setMobileDrawerOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-border text-foreground hover:bg-secondary focus:outline-none"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !desktopSidebarOpen
                setDesktopSidebarOpen(next)
                try { localStorage.setItem('clinic_admin_sidebar_open', String(next)) } catch {}
              }}
              title={desktopSidebarOpen ? (language === 'ar' ? 'إخفاء القائمة' : 'Hide Sidebar') : (language === 'ar' ? 'إظهار القائمة' : 'Show Sidebar')}
              aria-label={desktopSidebarOpen ? (language === 'ar' ? 'إخفاء القائمة' : 'Hide Sidebar') : (language === 'ar' ? 'إظهار القائمة' : 'Show Sidebar')}
              className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border border-border text-foreground hover:bg-secondary focus:outline-none transition-colors cursor-pointer shrink-0"
            >
              {desktopSidebarOpen ? (
                <PanelLeftClose className={`w-4.5 h-4.5 text-primary ${isRtl ? 'rotate-180' : ''}`} />
              ) : (
                <PanelLeftOpen className={`w-4.5 h-4.5 text-primary ${isRtl ? 'rotate-180' : ''}`} />
              )}
            </button>

            {/* Quick Search */}
            <form onSubmit={handleGlobalSearch} className="relative w-full max-w-md hidden sm:block">
              <Search className={`w-4 h-4 absolute ${isRtl ? 'right-3' : 'left-3'} top-1/2 -translate-y-1/2 text-muted-foreground`} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('search_patient_placeholder', 'ابحث عن مريض بالاسم أو رقم الهاتف...')}
                className={`w-full h-10 ${isRtl ? 'pr-9 pl-4' : 'pl-9 pr-4'} rounded-xl bg-secondary/50 hover:bg-secondary/70 focus:bg-background border border-border/70 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all`}
              />
            </form>
          </div>

          {/* End side: Date, Branch, Language, Theme, Notifications, Profile */}
          <div className="flex items-center gap-2 sm:gap-3">
            {/* Branch Selector */}
            {isBranchesEnabled && (
              <BranchSelector
              clinic={clinic}
              selectedBranchId={selectedBranchId}
              onSelectBranch={handleSelectBranch}
              role={role}
              lockedBranchId={role === 'assistant' ? (typeof window !== 'undefined' ? localStorage.getItem('clinic_locked_branch') : null) : null}
              />
            )}

            {/* Realtime Date Badge */}
            <div className="hidden xl:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-background border border-border text-xs font-bold text-muted-foreground">
              <Calendar className="w-3.5 h-3.5 text-primary" />
              <span>{localizedDate}</span>
            </div>

            {/* Language Toggle (AR / EN) */}
            <LanguageToggle />

            {/* Theme Toggle (Dark / Light) */}
            <ThemeToggle />

            {/* Link to Patient Page */}
            {sessionVerified && role !== 'doctor' && <Link
              href={`/clinic/${slug}`}
              target="_blank"
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-primary bg-secondary border border-primary/20 hover:bg-primary hover:text-white transition-all shadow-2xs"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              {t('booking_page', 'صفحة الحجز')}
            </Link>}

            {/* Notification Center */}
            <NotificationCenter
              clinic={clinic}
              clinicId={clinic?.id}
              slug={slug}
              recipientTarget={clinic?.id || slug}
              recipientLabel={role === 'assistant' ? 'مساعد العيادة' : 'إدارة العيادة'}
              recipientType="staff"
              branchId={selectedBranchId !== 'all' ? selectedBranchId : undefined}
            />

            {/* User Avatar & Info */}
            <div className="flex items-center gap-2.5 ps-1">
              <Avatar className="w-9 h-9 border border-border">
                <AvatarImage src={clinic?.heroImage} alt="User" className="object-cover" />
                <AvatarFallback className="bg-primary/10 text-primary font-bold text-xs">
                  {clinic?.doctorName?.charAt(0) || 'ط'}
                </AvatarFallback>
              </Avatar>
              <div className="hidden xl:block text-start">
                <p className="text-xs font-bold text-foreground leading-tight">
                  {clinic?.doctorName ? `د. ${clinic.doctorName}` : 'الطبيب المسجل'}
                </p>
                <p className="text-[10px] text-muted-foreground font-mono">/clinic/{slug}</p>
              </div>
            </div>
          </div>
        </header>

        {/* Expiration Notification if needed */}
        {(() => {
          if (!clinic?.expirationDate) return null;
          const days = daysUntilExpiration;
          if (days === null || days > 7) return null;
          if (days >= 0) {
            return (
              <div className="bg-rose-500 text-white p-2.5 text-center text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-xs shrink-0">
                <Bell className="w-4 h-4 animate-bounce shrink-0" />
                <span>تنبيه هام: اشتراك العيادة الخاص بك سينتهي خلال {days} أيام. يرجى تجديد الاشتراك.</span>
              </div>
            );
          }
          return (
            <div className="bg-red-600 text-white p-2.5 text-center text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-xs shrink-0">
              <Bell className="w-4 h-4" />
              تنبيه: لقد انتهى اشتراك العيادة! قد تتوقف بعض الخدمات، يرجى التجديد فوراً.
            </div>
          );
        })()}

        {/* Scrollable Page Body */}
        <main className="flex-1 overflow-y-auto bg-background pb-[calc(5rem+env(safe-area-inset-bottom,0px))] lg:pb-8 relative print:overflow-visible print:bg-white print:p-0">
          {subscriptionSuspended && !isHistoricalRoute ? (
            <div className="max-w-xl mx-auto mt-12 p-8 rounded-3xl bg-card border border-amber-300 shadow-lg space-y-5 text-center" role="alert">
              <div className="text-4xl">🔒</div>
              <h2 className="text-2xl font-black text-foreground">الاشتراك منتهي أو العيادة موقوفة</h2>
              <p className="text-sm leading-7 text-muted-foreground">
                تم إيقاف العمليات الجديدة مؤقتًا. يمكنك مراجعة الحسابات والتقارير المالية وسجل المرضى السابق فقط،
                دون تعديل أو إنشاء بيانات جديدة حتى إعادة التفعيل بواسطة مالك المنصة.
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                <Link href={`/clinic/${slug}/admin/accounts`} className="px-4 py-2 rounded-xl bg-primary text-primary-foreground font-bold text-sm">الحسابات</Link>
                <Link href={`/clinic/${slug}/admin/finance`} className="px-4 py-2 rounded-xl border border-border font-bold text-sm">التقارير المالية</Link>
                <Link href={`/clinic/${slug}/admin/patients`} className="px-4 py-2 rounded-xl border border-border font-bold text-sm">سجل المرضى</Link>
              </div>
            </div>
          ) : role === 'assistant' && pathname.includes('/admin/doctor') ? (
            <div className="max-w-lg mx-auto mt-12 p-8 rounded-3xl bg-card border border-rose-500/30 shadow-lg space-y-4 text-center" role="alert">
              <div className="w-12 h-12 rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center mx-auto">
                <Stethoscope className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-black text-foreground">مساحة عمل الطبيب محمية</h2>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                هذا القسم مخصص لحساب الطبيب فقط. يمكنك متابعة تنظيم الطابور والاستقبال من لوحة الاستقبال.
              </p>
              <Link
                href={`/clinic/${slug}/admin`}
                className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-bold text-sm shadow-sm hover:opacity-90 transition-opacity"
              >
                العودة إلى لوحة الاستقبال
              </Link>
            </div>
          ) : role === 'assistant' && (
              pathname.includes('/admin/settings') ||
              pathname.includes('/admin/branches') ||
              pathname.includes('/admin/ai-training') ||
              pathname.includes('/admin/whatsapp') ||
              (pathname.includes('/admin/patients') && !assistantPermissions.includes('patients')) ||
              (pathname.includes('/admin/prescriptions') && !assistantPermissions.includes('prescriptions')) ||
              (pathname.includes('/admin/drugs') && !assistantPermissions.includes('drugs')) ||
              (pathname.includes('/admin/lab') && !assistantPermissions.includes('lab')) ||
              (pathname.includes('/admin/inventory') && !assistantPermissions.includes('inventory')) ||
              (pathname.includes('/admin/accounts') && !assistantPermissions.includes('accounts')) ||
              (pathname.includes('/admin/finance') && !assistantPermissions.includes('finance'))
            ) ? (
            <div className="max-w-lg mx-auto mt-12 p-8 rounded-3xl bg-card border border-rose-500/30 shadow-lg space-y-4 text-center" role="alert">
              <div className="w-12 h-12 rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center mx-auto">
                <Stethoscope className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-black text-foreground">هذا القسم غير مصرح به لحساب المساعد</h2>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                صلاحية الوصول إلى هذا القسم غير مفعلة من إعدادات الطبيب. يمكنك العودة للأقسام المصرح لك بها.
              </p>
              <Link
                href={`/clinic/${slug}/admin`}
                className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-bold text-sm shadow-sm hover:opacity-90 transition-opacity"
              >
                العودة إلى لوحة الاستقبال
              </Link>
            </div>
          ) : currentLockedFeature ? (
            <LockedFeatureScreen
              featureKey={currentLockedFeature}
              clinic={clinic}
              onRequestUpgrade={showPackagesInClinics ? () => setShowUpgradeModal(true) : undefined}
            />
          ) : (
            <div data-clinic-readonly={subscriptionSuspended ? 'true' : 'false'}>
              {subscriptionSuspended && (
                <div className="sticky top-0 z-10 border-b border-amber-300 bg-amber-50 px-4 py-3 text-center text-xs font-bold text-amber-900">
                  الاشتراك منتهي — عرض السجلات السابقة فقط، لا يُسمح بأي تعديل أو إضافة
                </div>
              )}
              <ClinicAccessProvider readOnly={subscriptionSuspended}>
                <MotionShell motionKey={pathname}>
                  {children}
                </MotionShell>
              </ClinicAccessProvider>
            </div>
          )}
        </main>

        {/* Mobile Bottom Nav */}
        <nav 
          className="lg:hidden fixed bottom-0 inset-x-0 bg-card/95 backdrop-blur-md border-t border-border px-3 z-40 flex justify-around items-center shadow-lg print:hidden transition-colors"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 8px) + 6px)', paddingTop: '6px' }}
        >
          {bottomNavItems.map((item: any) => {
            const Icon = item.icon
            const isActive = item.href ? pathname === item.href : false
            
            if (item.isAction) {
              return (
                <button
                  key={item.id}
                  onClick={() => setMobileDrawerOpen(true)}
                  className="flex-1 flex flex-col items-center justify-center py-1 text-muted-foreground hover:text-primary font-medium transition-colors"
                >
                  <Icon className="w-5 h-5 mb-0.5" />
                  <span className="text-[10px] font-bold">{item.name}</span>
                </button>
              )
            }

            return (
              <Link key={item.id} href={item.href || '#'} target={(item as any).target} className="flex-1">
                <div
                  className={`flex flex-col items-center justify-center py-1 transition-all ${
                    isActive ? 'text-primary font-bold' : 'text-muted-foreground hover:text-foreground font-medium'
                  }`}
                >
                  <Icon className={`w-5 h-5 mb-0.5 ${isActive ? 'scale-110' : ''}`} />
                  <span className="text-[10px]">{item.name}</span>
                </div>
              </Link>
            )
          })}
        </nav>
      </div>

      {/* Mandatory First-Login Password Change Modal */}
      <MustChangePasswordModal
        slug={slug}
        isOpen={mustChangePassword}
        onSuccess={() => window.location.reload()}
      />

      {/* Subscription Upgrade Modal */}
      {showPackagesInClinics && (
        <SubscriptionUpgradeModal
          isOpen={showUpgradeModal}
          onClose={() => setShowUpgradeModal(false)}
          clinic={clinic}
          packages={packages}
        />
      )}
    </div>
  )
}
