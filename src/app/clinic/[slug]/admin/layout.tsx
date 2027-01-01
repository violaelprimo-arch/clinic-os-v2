'use client'

import { safeHexColor } from '@/lib/safe-markup'
import { DynamicTheme } from '@/components/DynamicTheme'
import { use, useEffect, useState, useMemo, useRef } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  FileText, Users, DollarSign, Calendar, Settings, Bot,
  LogOut, Receipt, Pill, Bell, Search, ExternalLink, Menu,
  X, CheckCircle, ChevronLeft, User, Building2, Sparkles, Clock, Crown, Tv, BarChart3, UserPlus,
  Package, FlaskConical, Stethoscope,
  Plus, Gift,
} from 'lucide-react'
import { db, auth, clearFirestoreDeviceCache } from '@/lib/firebase'
import { CommandPalette } from '@/components/clinic/CommandPalette'
import { collection, query, where, onSnapshot, doc } from 'firebase/firestore'
import { signOut, signInWithCustomToken } from 'firebase/auth'
import { ClinicLogo } from '@/components/clinic/ClinicLogo'
import { ClinicSidebar, ClinicNavDrawer, SidebarModeToggle } from '@/components/clinic/ClinicSidebar'
import { ClinicAdminBootShell } from '@/components/clinic/ClinicAdminBootShell'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { BranchSelector } from '@/components/clinic/BranchSelector'
import { NotificationCenter } from '@/components/clinic/NotificationCenter'
import { TechnicalSupportButton } from '@/components/clinic/TechnicalSupportButton'
import { SubscriptionUpgradeModal } from '@/components/clinic/SubscriptionUpgradeModal'
import { TrialReportCard } from '@/components/clinic/TrialReportCard'
import { SubscriptionBar } from '@/components/clinic/SubscriptionBar'
import { HelpMenu } from '@/components/common/HelpMenu'
import { TourHost, hasPageTour } from '@/components/common/TourHost'
import { referralCopy } from '@/lib/copy/referrals'
import { MustChangePasswordModal } from '@/components/clinic/MustChangePasswordModal'
import { isClinicFeatureEnabled, LockedFeatureScreen, FeatureKey } from '@/lib/featurePermissions'
import { isClinicSuspended, isSuspendedReadOnlyPath } from '@/lib/clinicAccessPolicy'
import { OWNER_FEATURES, featureOfTab } from '@/lib/feature-registry'
import { ThemeToggle } from '@/components/common/ThemeToggle'
import { LanguageToggle } from '@/components/common/LanguageToggle'
import { useLanguage } from '@/context/LanguageContext'
import { ClinicAccessProvider } from '@/context/ClinicAccessContext'
import { ClinicProfileProvider } from '@/context/ClinicProfileContext'
import { useClinicWhatsAppPolicy } from '@/lib/useClinicWhatsAppPolicy'
import { serverMessage, doctorDisplayName } from '@/lib/utils'
import { invalidateClinicProfileCache, primeClinicProfileCache } from '@/lib/clinic-profile-client'
import { OfflineSyncIndicator } from '@/components/offline/OfflineSyncIndicator'
import { clearOfflineDataCache, clearOfflineSession, readOfflineSession, saveOfflineSession } from '@/lib/offline/session-cache'
import { isNetworkError, listOutbox } from '@/lib/offline/outbox'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { StaffBookingModal } from '@/components/clinic/StaffBookingModal'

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
  const router = useRouter()
  const navPrefetchTimer = useRef<number | null>(null)
  const prefetchOnIntent = (href: string) => {
    if (navPrefetchTimer.current) window.clearTimeout(navPrefetchTimer.current)
    navPrefetchTimer.current = window.setTimeout(() => router.prefetch(href), 150)
  }
  const cancelPrefetch = () => {
    if (navPrefetchTimer.current) window.clearTimeout(navPrefetchTimer.current)
  }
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
  const [selectedBranchId, setSelectedBranchId] = useState<string>('all')
  const [showUpgradeModal, setShowUpgradeModal] = useState(false)
  const [packages, setPackages] = useState<any[]>([])
  // Default to false so packages / upgrade buttons never flash during load if hidden by owner
  const [showPackagesInClinics, setShowPackagesInClinics] = useState<boolean>(false)

  useEffect(() => () => {
    if (navPrefetchTimer.current) window.clearTimeout(navPrefetchTimer.current)
  }, [])

  useEffect(() => {
    const saved = localStorage.getItem('clinic_selected_branch') || 'all'
    setSelectedBranchId(saved)
  }, [])

  // Delay the Firestore listeners until the session's Firebase identity is
  // established. Starting them while signed-out triggers needless work and
  // permission errors during every hard refresh.
  useEffect(() => {
    if (!isAuthenticated) return

    const unsubPackages = onSnapshot(collection(db, 'packages'), (snap) => {
      setPackages(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    })

    // Listen to unified public system/platformSettings first, fallback to platformSettings/main
    let unsubFallbackSettings: (() => void) | null = null
    const unsubSettings = onSnapshot(
      doc(db, 'system', 'platformSettings'),
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data()
          if (typeof data.showPackagesInClinics === 'boolean') {
            setShowPackagesInClinics(data.showPackagesInClinics)
            if (!data.showPackagesInClinics) setShowUpgradeModal(false)
          }
        }
      },
      () => {
        // Only create one fallback listener and dispose of it on unmount.
        if (unsubFallbackSettings) return
        unsubFallbackSettings = onSnapshot(doc(db, 'platformSettings', 'main'), (fallbackSnap) => {
          if (fallbackSnap.exists()) {
            const data = fallbackSnap.data()
            if (typeof data.showPackagesInClinics === 'boolean') {
              setShowPackagesInClinics(data.showPackagesInClinics)
              if (!data.showPackagesInClinics) {
                setShowUpgradeModal(false)
              }
            }
          }
        }, () => {})
      }
    )

    return () => {
      unsubPackages()
      unsubSettings()
      unsubFallbackSettings?.()
    }
  }, [isAuthenticated])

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
        // Cookies are shared by the service domain. Firebase persistence is per
        // origin, so establish its identity before child Firestore listeners.
        let res: Response
        try {
          res = await fetch('/api/auth/session', {
            method: 'POST', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ clinicSlug: slug }), cache: 'no-store',
          })
        } catch (networkError) {
          // No internet: open the screen from the last verified session on
          // this device so staff can keep working; changes are queued and the
          // server checks the session again when they are uploaded.
          const cached = isNetworkError(networkError) ? readOfflineSession<any, any>(slug) : null
          if (!cached?.clinic?.id || !active) throw networkError
          if (cached.user?.role === 'lab') {
            window.location.href = `/clinic/${slug}/lab`
            return
          }
          setRole(cached.user.role)
          setMustChangePassword(false)
          if (cached.user.role === 'assistant' && cached.user.branchId) {
            setSelectedBranchId(cached.user.branchId)
          }
          primeClinicProfileCache(slug, cached.clinic)
          setClinic(cached.clinic)
          setIsAuthenticated(true)
          return
        }
        const data = await res.json().catch(() => ({}))
        if (!active) return
        if (res.status === 401 || (data.user && data.user.slug !== slug)) {
          invalidateClinicProfileCache(slug)
          localStorage.removeItem('clinic_session_token')
          window.location.href = `/clinic/${slug}/login`
          return
        }
        if (!res.ok || !data.authenticated || !data.firebaseCustomToken) {
          throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر استعادة جلسة Firebase' : 'Unable to restore your session'))
        }
        // Session now supplies a server-verified, explicitly whitelisted clinic
        // profile. Avoid repeating the same tenant lookup in another API call.
        if (!data.clinic || !data.clinic.id) {
          throw new Error((isRtl ? 'تعذر تحميل بيانات العيادة من الجلسة' : 'Unable to load clinic data from your session'))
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
        await signInWithCustomToken(auth, data.firebaseCustomToken)
        if (!active) return
        primeClinicProfileCache(slug, data.clinic)
        saveOfflineSession(slug, data.user, data.clinic)
        setClinic(data.clinic)
        setIsAuthenticated(true)
      } catch (error) {
        if (active) setAuthError(error instanceof Error ? error.message : (isRtl ? 'تعذر الاتصال بالخادم' : 'Unable to reach the server'))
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
    const waiting = (await listOutbox()).filter((entry) => entry.slug === slug)
    if (waiting.length > 0) {
      const ok = await confirmDialog({
        title: isRtl ? 'فيه تعديلات لسه ما اترفعتش' : 'Some changes are not uploaded yet',
        description: isRtl
          ? `${waiting.length} تعديل محفوظ على الجهاز ده ومستني النت. هيترفع بعد ما حد من العيادة يسجّل دخول تاني على نفس الجهاز. تخرج برضه؟`
          : `${waiting.length} change(s) are saved on this device waiting for the internet. They will upload after someone from this clinic signs in again on this device. Log out anyway?`,
        confirmLabel: isRtl ? 'خروج' : 'Log out',
        cancelLabel: isRtl ? 'رجوع' : 'Back',
        tone: 'warning',
      })
      if (!ok) return
    }
    clearOfflineSession(slug)
    await clearOfflineDataCache()
    await signOut(auth).catch(() => {})
    localStorage.removeItem('clinic_role')
    localStorage.removeItem('clinic_session_token')
    await fetch('/api/auth/session', { method: 'DELETE' }).catch(() => {})
    await clearFirestoreDeviceCache()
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
      const locale = language === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US'
      // Same clock as the reception desk (Africa/Cairo), so the header date
      // never differs from the queue date on devices set to another time zone.
      return new Intl.DateTimeFormat(locale, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Africa/Cairo'
      }).format(new Date())
    } catch (e) {
      return new Date().toLocaleDateString()
    }
  }, [language])

  const assistantPermissions: string[] = Array.isArray(clinic?.assistantPermissions) ? clinic.assistantPermissions : ['appointments']
  // An assistant without the reception section lands on the first section
  // they are allowed to open instead of a blocked reception screen.
  const assistantHome = useMemo(() => {
    const order: Array<[string, string]> = [
      ['appointments', ''], ['patients', '/patients'], ['prescriptions', '/prescriptions'],
      ['lab', '/lab'], ['inventory', '/inventory'], ['accounts', '/accounts'],
      ['finance', '/finance'], ['drugs', '/drugs'],
    ]
    const hit = order.find(([id]) => assistantPermissions.includes(id))
    return hit ? `/clinic/${slug}/admin${hit[1]}` : null
  }, [assistantPermissions, slug])
  useEffect(() => {
    if (role !== 'assistant' || !clinic || assistantPermissions.includes('appointments')) return
    const base = `/clinic/${slug}/admin`
    if ((pathname === base || pathname === `${base}/`) && assistantHome && assistantHome !== base) {
      router.replace(assistantHome)
    }
  }, [role, clinic, assistantPermissions, pathname, slug, assistantHome, router])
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
      name: t('nav_patients', (isRtl ? 'سجل المرضى' : 'Patient Records')),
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
      // The lab portal is for the doctor and lab accounts; assistants have their own lab page.
      href: role === 'assistant' ? `/clinic/${slug}/admin/lab` : `/clinic/${slug}/lab`,
      icon: FlaskConical,
      target: role === 'assistant' ? undefined : '_blank'
    },
    {
      id: 'inventory',
      name: t('nav_inventory', 'المخزون والمشتريات'),
      href: `/clinic/${slug}/admin/inventory`,
      icon: Package
    },
    {
      id: 'accounts',
      name: t('nav_accounts', (isRtl ? 'الحسابات' : 'Accounts')),
      href: `/clinic/${slug}/admin/accounts`,
      icon: Receipt
    },
    {
      id: 'finance',
      name: t('nav_finance', (isRtl ? 'التقارير المالية' : 'Financial Reports')),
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
    ...(role === 'doctor' && waPolicy.sectionVisible ? [{ id:'whatsapp', name:(isRtl ? 'رسائل واتساب' : 'WhatsApp Messages'), href:`/clinic/${slug}/admin/whatsapp`, icon:Settings }] : []),
    ...(role === 'doctor' ? [{
      id: 'referrals',
      name: referralCopy(language).referrals.navLabel,
      href: `/clinic/${slug}/admin/referrals`,
      icon: Gift,
      ...(clinic?.referralFounder ? { badge: referralCopy(language).referrals.founder } : {}),
    }] : []),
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
  const navUpgradeOpen = showPackagesInClinics && isClinicFeatureEnabled(clinic, 'upgradePlans', activePackage)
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
    const page = pathname.match(/\/admin\/([^/]+)/)?.[1]
    if (!page) return null
    if ((page === 'accounts' || page === 'finance') && !isFinanceEnabled) return 'finance'
    if (page === 'inventory') return isInventoryEnabled ? null : 'inventory'
    const feature = OWNER_FEATURES.find((x) => x.adminPath === page)
    if (feature && !isClinicFeatureEnabled(clinic, feature.id, activePackage)) return feature.id
    return null
  }, [pathname, clinic, activePackage, subscriptionSuspended, isFinanceEnabled, isInventoryEnabled])

  // Filter based on role, assistant permissions, and package feature locks
  const filteredNav = navItems.filter(item => {
    if (subscriptionSuspended) return ['patients', 'accounts', 'finance'].includes(item.id)
    const feature = featureOfTab(item.id)
    if (!feature?.ownChoiceOnly) {
      if (clinic?.hiddenTabs && Array.isArray(clinic.hiddenTabs) && clinic.hiddenTabs.includes(item.id)) return false
      if (activePackage?.hiddenTabs && Array.isArray(activePackage.hiddenTabs) && activePackage.hiddenTabs.includes(item.id)) return false
    }
    if (feature && clinic && !isClinicFeatureEnabled(clinic, feature.id, activePackage)) return false
    if (item.id === 'doctor-workspace' && role !== 'doctor') return false
    if (item.id === 'analytics' && !isAnalyticsEnabled) return false
    if ((item.id === 'accounts' || item.id === 'finance') && !isFinanceEnabled) return false
    if (item.id === 'drugs' && !isDrugsEnabled) return false
    if (item.id === 'inventory' && !isInventoryEnabled) return false
    if (item.id === 'lab' && !isLabEnabled) return false
    if (item.id === 'prescriptions' && !isPrescriptionsEnabled) return false
    if (item.id === 'ai-training' && !isAiEnabled) return false
    if (item.id === 'whatsapp' && !waPolicy.sectionVisible) return false
    if (item.id === 'packages' && !navUpgradeOpen) return false

    if (role === 'doctor') return true
    if (role === 'assistant') {
      if (item.id === 'doctor-workspace' || item.id === 'packages' || item.id === 'branches' || item.id === 'settings' || item.id === 'ai-training' || item.id === 'whatsapp' || item.id === 'referrals') return false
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

  // With the reception board hidden, the panel opens on the first page left.
  const receptionHidden = Boolean(clinic) && !subscriptionSuspended && !isClinicFeatureEnabled(clinic, 'reception', activePackage)
  const firstOpenPage = filteredNav.find((item: any) => item.href?.startsWith('/') && !item.target && item.id !== 'in-clinic-booking')?.href
  useEffect(() => {
    if (!receptionHidden || !firstOpenPage) return
    if (/\/admin\/?$/.test(pathname)) router.replace(firstOpenPage)
  }, [receptionHidden, firstOpenPage, pathname, router])

  // Quick bottom nav shortcuts for mobile
  const allBottomNavItems = subscriptionSuspended
    ? [
        { id: 'patients', name: (isRtl ? 'سجل المرضى' : 'Patient Records'), href: `/clinic/${slug}/admin/patients`, icon: Users },
        { id: 'accounts', name: (isRtl ? 'الحسابات' : 'Accounts'), href: `/clinic/${slug}/admin/accounts`, icon: Receipt },
        { id: 'finance', name: (isRtl ? 'التقارير المالية' : 'Financial Reports'), href: `/clinic/${slug}/admin/finance`, icon: DollarSign }
      ]
    : [
    { id: 'dashboard', name: t('nav_queue', 'الاستقبال'), href: `/clinic/${slug}/admin`, icon: Calendar },
    ...(role === 'doctor'
      ? [{ id: 'doctor-workspace', name: t('nav_doctor_workspace', 'الدكتور'), href: `/clinic/${slug}/admin/doctor`, icon: Stethoscope }]
      : []),
    ...(role === 'doctor' || assistantPermissions.includes('appointments') || assistantPermissions.includes('in-clinic-booking')
      ? [{ id: 'in-clinic-booking', name: t('nav_in_clinic_booking', 'الحجز'), href: `/clinic/${slug}/admin?book=1`, icon: UserPlus }]
      : []),
    ...(role === 'doctor' || assistantPermissions.includes('patients')
      ? [{ id: 'patients', name: t('nav_patients', 'المرضى'), href: `/clinic/${slug}/admin/patients`, icon: Users }]
      : []),
    ...(isPrescriptionsEnabled && (role === 'doctor' || assistantPermissions.includes('prescriptions'))
      ? [{ id: 'prescriptions', name: t('nav_prescriptions', 'الروشتات'), href: `/clinic/${slug}/admin/prescriptions`, icon: FileText }]
      : []),
    ...(isFinanceEnabled && (role === 'doctor' || assistantPermissions.includes('accounts'))
      ? [{ id: 'accounts', name: t('nav_accounts', (isRtl ? 'الحسابات' : 'Accounts')), href: `/clinic/${slug}/admin/accounts`, icon: Receipt }]
      : []),
    { id: 'more', name: t('actions', 'المزيد'), icon: Menu, isAction: true },
  ]

  const bottomNavItems = allBottomNavItems.filter((item) => {
    const feature = featureOfTab(item.id === 'dashboard' ? 'appointments' : item.id)
    return subscriptionSuspended || !feature || !clinic || isClinicFeatureEnabled(clinic, feature.id, activePackage)
  })

  const [paletteOpen, setPaletteOpen] = useState(false)
  // The in-clinic booking page is now a window opened from "حجز جديد".
  const canBook = filteredNav.some((item: any) => item.id === 'in-clinic-booking')
  const sidebarNav = filteredNav.filter((item: any) => item.id !== 'in-clinic-booking')
  const [bookingOpen, setBookingOpen] = useState(false)
  useEffect(() => {
    const open = () => setBookingOpen(true)
    window.addEventListener('yalla:open-staff-booking', open)
    return () => window.removeEventListener('yalla:open-staff-booking', open)
  }, [])
  useEffect(() => {
    if (typeof window === 'undefined' || !canBook) return
    const params = new URLSearchParams(window.location.search)
    if (params.get('book') === '1') {
      setBookingOpen(true)
      params.delete('book')
      const qs = params.toString()
      window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`)
    }
  }, [pathname, canBook])


  const sidebarProps = {
    slug,
    items: sidebarNav as any,
    pathname,
    isRtl,
    language,
    clinic,
    roleLabel: role === 'assistant' ? t('assistant', (isRtl ? 'مساعد العيادة' : 'Clinic assistant')) : t('certified_doctor', (isRtl ? 'طبيب معتمد' : 'Doctor')),
    displayName: clinic?.doctorName ? doctorDisplayName(clinic.doctorName, isRtl) : (clinic?.clinicName || (isRtl ? 'العيادة الطبية' : 'Clinic')),
    showUpgrade: navUpgradeOpen,
    packageLabel: clinic?.packageName || (isRtl ? 'الأساسية' : 'Basic'),
    upgradeLabel: t('upgrade_account', (isRtl ? 'ترقية الحساب / الباقات' : 'Upgrade plan')),
    onUpgrade: () => setShowUpgradeModal(true),
    onOpenPalette: () => setPaletteOpen(true),
    onLogout: handleLogout,
    showBookingLink: sessionVerified && role !== 'doctor',
    bookingLinkLabel: t('patient_booking_page', (isRtl ? 'صفحة الحجز للمرضى' : 'Patient booking page')),
    logoutLabel: t('logout', (isRtl ? 'تسجيل الخروج' : 'Log out')),
    copyright: t('copyright_notice', 'جميع الحقوق محفوظة YallaCodeX 2026'),
    prefetch: prefetchOnIntent,
    cancelPrefetch,
    onPrefetchNow: (href: string) => router.prefetch(href),
  }

  if (authError) {
    return <div role="alert" className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center">
      <p>{authError}</p>
      <button className="rounded-xl bg-primary text-primary-foreground px-6 py-3" onClick={() => window.location.reload()}>{isRtl ? 'إعادة المحاولة' : 'Retry'}</button>
    </div>
  }
  if (loading || !sessionVerified || !isAuthenticated) {
    return <ClinicAdminBootShell />
  }

  return (
    <div className="flex h-screen bg-background font-sans overflow-hidden text-foreground print:block print:h-auto print:overflow-visible print:bg-white transition-colors duration-200" dir={dir}>
      <DynamicTheme color={primaryColor} />
      <style dangerouslySetInnerHTML={{ __html: `:root { --primary: ${safeHexColor(primaryColor)}; }` }} />

      <ClinicSidebar {...sidebarProps} />


      <CommandPalette
        slug={slug}
        isRtl={isRtl}
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        navItems={sidebarNav.filter((item: any) => item.href) as any}
      />

      <ClinicNavDrawer {...sidebarProps} open={mobileDrawerOpen} onOpenChange={setMobileDrawerOpen} />

      {canBook && clinic && (
        <StaffBookingModal
          open={bookingOpen}
          onClose={() => setBookingOpen(false)}
          clinic={clinic}
          slug={slug}
          role={role}
          branchId={selectedBranchId}
          isRtl={isRtl}
          dir={isRtl ? 'rtl' : 'ltr'}
        />
      )}

      {/* =========================================================================
          3. MAIN WORKSPACE AREA & TOPBAR
         ========================================================================= */}
      <div className="flex-1 flex flex-col h-screen overflow-hidden print:h-auto print:overflow-visible print:block relative">
        {/* Subtle Ambient Background Orbs for Clean SaaS Depth (desktop only to prevent mobile blur repaint lag) */}
        <div className="hidden md:block fixed top-10 right-60 w-96 h-96 bg-primary/5 dark:bg-primary/10 rounded-full blur-[100px] pointer-events-none z-0 transform-gpu will-change-transform" />
        <div className="hidden md:block fixed bottom-10 left-20 w-96 h-96 bg-sky-500/5 dark:bg-sky-500/10 rounded-full blur-[120px] pointer-events-none z-0 transform-gpu will-change-transform" />

        {/* Sticky Topbar */}
        <header className="yc-topbar h-[72px] bg-background/85 backdrop-blur-md border-b border-border/60 px-4 md:px-6 2xl:px-8 flex items-center justify-between gap-3 z-20 shrink-0 print:hidden">
          {/* Start side: Mobile Menu Button & Search */}
          <div className="flex min-w-0 items-center gap-2 sm:gap-3 flex-1 max-w-lg">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label={isRtl ? 'فتح القائمة' : 'Open menu'}
              aria-expanded={mobileDrawerOpen}
              className="motion-press lg:hidden grid h-10 w-10 place-items-center rounded-xl border border-border text-foreground hover:bg-secondary"
            >
              <Menu className="w-5 h-5" />
            </button>
            <SidebarModeToggle isRtl={isRtl} language={language} />

            {/* Quick Search (opens the Ctrl/Cmd + K palette) */}
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="motion-press relative hidden h-11 w-full min-w-0 max-w-md items-center gap-2.5 rounded-2xl border border-border/70 bg-card px-3.5 text-start text-sm text-muted-foreground shadow-2xs transition-colors hover:border-primary/40 xl:flex"
              aria-label={isRtl ? 'بحث سريع' : 'Quick search'}
            >
              <Search className="h-4 w-4 shrink-0" />
              <span className="flex-1 truncate">{isRtl ? 'ابحث باسم المريض أو التليفون أو الشاشة' : 'Search patients, phones or screens'}</span>
              <kbd className="shrink-0 rounded-md border border-border bg-secondary/60 px-1.5 py-0.5 font-mono text-[0.625rem] font-bold" dir="ltr">Ctrl K</kbd>
            </button>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="xl:hidden grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border text-foreground hover:bg-secondary"
              aria-label={isRtl ? 'بحث سريع' : 'Quick search'}
            >
              <Search className="h-5 w-5" />
            </button>
          </div>

          {/* End side: Date, Branch, Language, Theme, Notifications, Profile */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 xl:gap-3">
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
            <div className="hidden 2xl:flex shrink-0 whitespace-nowrap items-center gap-2 h-11 px-4 rounded-2xl bg-card border border-border/70 text-sm font-black text-foreground shadow-2xs">
              <Calendar className="w-3.5 h-3.5 text-primary" />
              <span>{localizedDate}</span>
            </div>

            {/* Help: replay the tour, explain this page, help icons on/off */}
            {sessionVerified && (role === 'doctor' || role === 'assistant') && (
              <HelpMenu slug={slug} hasPageTour={hasPageTour(role, pathname.slice(`/clinic/${slug}/admin`.length))} />
            )}

            {/* Language + theme toggles. Below xl they live in the sidebar /
                mobile drawer ("Theme & language"), so the bar never overflows. */}
            <div className="hidden xl:flex items-center gap-3">
              <LanguageToggle />
              <ThemeToggle />
            </div>

            {/* Link to Patient Page */}
            {sessionVerified && role !== 'doctor' && <Link
              href={`/clinic/${slug}`}
              target="_blank"
              className="hidden 2xl:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-primary bg-secondary border border-primary/20 hover:bg-primary hover:text-white transition-all shadow-2xs"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              {t('booking_page', 'صفحة الحجز')}
            </Link>}

            {/* Primary action: new walk-in booking */}
            {canBook && (
              <button
                type="button"
                data-tour="new-booking"
                onClick={() => setBookingOpen(true)}
                className="motion-press hidden sm:inline-flex h-11 shrink-0 whitespace-nowrap items-center gap-1.5 rounded-2xl bg-gradient-to-b from-[#1A8BFF] to-[#0A6FE6] px-4 text-sm font-black text-white shadow-lg shadow-primary/30 hover:brightness-110"
              >
                <Plus className="h-4 w-4" />
                {isRtl ? 'حجز جديد' : 'New booking'}
              </button>
            )}

            {/* Notification Center */}
            <NotificationCenter
              clinic={clinic}
              clinicId={clinic?.id}
              slug={slug}
              recipientTarget={clinic?.id || slug}
              recipientLabel={role === 'assistant' ? (isRtl ? 'مساعد العيادة' : 'Clinic assistant') : (isRtl ? 'إدارة العيادة' : 'Clinic management')}
              recipientType="staff"
              branchId={selectedBranchId !== 'all' ? selectedBranchId : undefined}
            />

            {/* User Avatar & Info */}
            <div className="hidden sm:flex items-center gap-2.5 ps-1">
              <Avatar className="w-9 h-9 border border-border">
                <AvatarImage src={clinic?.heroImage} alt="User" className="object-cover" />
                <AvatarFallback className="bg-primary/10 text-primary font-bold text-xs">
                  {clinic?.doctorName?.charAt(0) || 'ط'}
                </AvatarFallback>
              </Avatar>
              <div className="hidden 2xl:block text-start whitespace-nowrap">
                <p className="text-xs font-bold text-foreground leading-tight">
                  {clinic?.doctorName ? doctorDisplayName(clinic.doctorName, isRtl) : 'الطبيب المسجل'}
                </p>
                <p className="text-[0.625rem] text-muted-foreground font-mono">/clinic/{slug}</p>
              </div>
            </div>
          </div>
        </header>

        {/* Doctor-only subscription bar (plan, days left, bonus days). Staff keep the short expiry alert below. */}
        {role === 'doctor' && clinic && (
          <SubscriptionBar
            slug={slug}
            clinic={clinic}
            language={language}
            isRtl={isRtl}
            onRenew={navUpgradeOpen ? () => setShowUpgradeModal(true) : undefined}
          />
        )}
        {role === 'doctor' && clinic && pathname === `/clinic/${slug}/admin` && (
          <TrialReportCard slug={slug} clinic={clinic} isRtl={isRtl} onSubscribe={navUpgradeOpen ? () => setShowUpgradeModal(true) : undefined} />
        )}

        {/* Expiration Notification if needed */}
        {role !== 'doctor' && (() => {
          if (!clinic?.expirationDate) return null;
          const days = daysUntilExpiration;
          if (days === null || days > 7) return null;
          if (days >= 0) {
            return (
              <div className="bg-rose-500 text-white p-2.5 text-center text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-xs shrink-0">
                <Bell className="w-4 h-4 animate-bounce shrink-0" />
                <span>{isRtl ? `تنبيه هام: اشتراك العيادة الخاص بك سينتهي خلال ${days} أيام. يرجى تجديد الاشتراك.` : `Important: your clinic subscription expires in ${days} days. Please renew.`}</span>
              </div>
            );
          }
          return (
            <div className="bg-red-600 text-white p-2.5 text-center text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-xs shrink-0">
              <Bell className="w-4 h-4" />
              {isRtl ? 'تنبيه: لقد انتهى اشتراك العيادة! قد تتوقف بعض الخدمات، يرجى التجديد فوراً.' : 'Alert: the clinic subscription has expired! Some services may stop; please renew now.'}
            </div>
          );
        })()}

        {/* Scrollable Page Body */}
        <main className="flex-1 overflow-y-auto bg-background pb-[calc(5rem+env(safe-area-inset-bottom,0px))] lg:pb-8 relative print:overflow-visible print:bg-white print:p-0">
          {subscriptionSuspended && !isHistoricalRoute ? (
            <div className="max-w-xl mx-auto mt-12 p-8 rounded-3xl bg-card border border-amber-300 shadow-lg space-y-5 text-center" role="alert">
              <div className="text-4xl">🔒</div>
              <h2 className="text-2xl font-black text-foreground">{isRtl ? 'الاشتراك منتهي أو العيادة موقوفة' : 'Subscription expired or clinic suspended'}</h2>
              <p className="text-sm leading-7 text-muted-foreground">
                {isRtl
                  ? 'تم إيقاف العمليات الجديدة مؤقتًا. يمكنك مراجعة الحسابات والتقارير المالية وسجل المرضى السابق فقط، دون تعديل أو إنشاء بيانات جديدة حتى إعادة التفعيل بواسطة مالك المنصة.'
                  : 'New operations are paused. You can only review accounts, financial reports, and past patient records, without editing or creating data, until the platform owner reactivates the clinic.'}
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                <Link href={`/clinic/${slug}/admin/accounts`} className="px-4 py-2 rounded-xl bg-primary text-primary-foreground font-bold text-sm">{isRtl ? 'الحسابات' : 'Accounts'}</Link>
                <Link href={`/clinic/${slug}/admin/finance`} className="px-4 py-2 rounded-xl border border-border font-bold text-sm">{isRtl ? 'التقارير المالية' : 'Financial Reports'}</Link>
                <Link href={`/clinic/${slug}/admin/patients`} className="px-4 py-2 rounded-xl border border-border font-bold text-sm">{isRtl ? 'سجل المرضى' : 'Patient Records'}</Link>
              </div>
            </div>
          ) : role === 'assistant' && pathname.includes('/admin/doctor') ? (
            <div className="max-w-lg mx-auto mt-12 p-8 rounded-3xl bg-card border border-rose-500/30 shadow-lg space-y-4 text-center" role="alert">
              <div className="w-12 h-12 rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center mx-auto">
                <Stethoscope className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-black text-foreground">{isRtl ? 'مساحة عمل الطبيب محمية' : 'The doctor\'s workspace is protected'}</h2>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                {isRtl ? 'هذا القسم مخصص لحساب الطبيب فقط. يمكنك متابعة تنظيم الطابور والاستقبال من لوحة الاستقبال.' : 'This section is for the doctor account only. You can manage the queue and reception from the reception dashboard.'}
              </p>
              <Link
                href={`/clinic/${slug}/admin`}
                className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-bold text-sm shadow-sm hover:opacity-90 transition-opacity"
              >
                {isRtl ? 'العودة إلى لوحة الاستقبال' : 'Back to reception dashboard'}
              </Link>
            </div>
          ) : role === 'assistant' && (
              pathname.includes('/admin/settings') ||
              pathname.includes('/admin/branches') ||
              pathname.includes('/admin/ai-training') ||
              pathname.includes('/admin/whatsapp') ||
              (!assistantPermissions.includes('appointments') && (
                pathname === `/clinic/${slug}/admin` || pathname === `/clinic/${slug}/admin/` ||
                pathname.includes('/admin/booking') || pathname.includes('/admin/waiting-tv')
              )) ||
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
              onRequestUpgrade={navUpgradeOpen ? () => setShowUpgradeModal(true) : undefined}
            />
          ) : (
            <div data-clinic-readonly={subscriptionSuspended ? 'true' : 'false'}>
              {subscriptionSuspended && (
                <div className="sticky top-0 z-10 border-b border-amber-300 bg-amber-50 px-4 py-3 text-center text-xs font-bold text-amber-900">
                  {isRtl ? 'الاشتراك منتهي — عرض السجلات السابقة فقط، لا يُسمح بأي تعديل أو إضافة' : 'Subscription expired — view past records only; no edits or additions allowed'}
                </div>
              )}
              <ClinicProfileProvider clinic={clinic}>
                <ClinicAccessProvider readOnly={subscriptionSuspended}>
                  {children}
                </ClinicAccessProvider>
                <OfflineSyncIndicator slug={slug} loginHref={`/clinic/${slug}/login`} />
              </ClinicProfileProvider>
            </div>
          )}
        </main>

        {/* Mobile Bottom Nav */}
        <nav 
          className="yc-bottomnav lg:hidden fixed bottom-0 inset-x-0 bg-card/95 backdrop-blur-md border-t border-border px-3 z-40 flex justify-around items-center shadow-lg print:hidden transition-colors"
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
                  <span className="text-[0.625rem] font-bold">{item.name}</span>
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
                  <span className="text-[0.625rem]">{item.name}</span>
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

      {/* First-visit guided tours (per role) and short page tours */}
      {sessionVerified && clinic && (role === 'doctor' || role === 'assistant') && (
        <TourHost
          slug={slug}
          role={role}
          displayName={role === 'doctor'
            ? String(clinic?.doctorName || '').replace(/^(د\s*\.?|دكتور|دكتورة|dr\.?)\s*/i, '')
            : (isRtl ? 'بيك' : '')}
          visibleNavIds={filteredNav.map((item: any) => item.id)}
          pathname={pathname}
        />
      )}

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
