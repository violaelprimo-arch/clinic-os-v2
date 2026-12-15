'use client'

import { useState, useEffect, useMemo } from 'react'
import { LandingPageManager } from '@/components/owner/LandingPageManager'
import { MediaUploader } from '@/components/common/MediaUploader'
import { useOwnerNavigation } from '@/components/owner/OwnerNavigationContext'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import {
  Plus, Trash2, Building, MapPin, FileEdit, CheckCircle2,
  XCircle, Edit, Bot, FileSignature, Phone, MessageSquare,
  Sparkles, Upload, Search, ExternalLink, Power, Check,
  AlertCircle, Eye, ShieldCheck, Clock, Users, ArrowUpRight,
  Copy, CheckCircle, RefreshCw, ChevronLeft, Calendar, Download,
  FileSpreadsheet, Tv, Layers, Key, EyeOff, Package, Crown,
  Gem, Rocket, Stethoscope, Building2, Star, Award, Zap, X, Tag,
  Inbox, Palette, Pill, Receipt, Bell, CreditCard, BarChart3, DollarSign, Settings, FileText,
  Megaphone,
} from 'lucide-react'
import { ClinicRequestsManager, type ClinicRegistrationRequest } from '@/components/owner/ClinicRequestsManager'
import { OwnerWhatsAppManager } from '@/components/owner/OwnerWhatsAppManager'
import { OwnerCampaignsManager } from '@/components/owner/OwnerCampaignsManager'
import { MedicineSyncMonitorWidget } from '@/components/owner/MedicineSyncMonitorWidget'
import { OwnerNotificationsDropdown } from '@/components/owner/OwnerNotificationsDropdown'
import { db } from '@/lib/firebase'
import { collection, addDoc, getDocs, deleteDoc, updateDoc, doc, setDoc, onSnapshot, query, where } from 'firebase/firestore'
import { Switch } from '@/components/ui/switch'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { ClinicLogo } from '@/components/clinic/ClinicLogo'
import { SINGLE_CLINIC_SLUG } from '@/lib/single-clinic'
import { hashPassword } from '@/lib/auth-crypto'
import { recordAuditLog } from '@/lib/audit-logger'
import { createClinicNotification } from '@/lib/notificationService'
import { exportDoctorsExcel, exportExpiringSubscriptionsExcel } from '@/lib/excelExport'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription
} from '@/components/ui/dialog'
import Link from 'next/link'
import { SYSTEM_FEATURES } from '@/lib/featurePermissions'
import { OWNER_CONTROLLED_SECTIONS } from '@/lib/clinicAccessPolicy'
import { useLanguage } from '@/context/LanguageContext'
import { PhoneInputWithCountry } from '@/components/ui/PhoneInputWithCountry'
import { cleanPhoneForWhatsApp } from '@/lib/countryPhoneHelper'
import { syncClinicScheduleToMainBranch, formatWeeklyScheduleSummary } from '@/lib/branchService'
import OwnerBranchManager from '@/components/owner/OwnerBranchManager'
import { BookingPageEditor } from '@/components/clinic/BookingPageEditor'
import { type BookingPageConfig, DEFAULT_BOOKING_PAGE_CONFIG, normalizeBookingPageConfig } from '@/lib/booking-page-config'
import { LiveViewportPreview } from '@/components/shared/LiveViewportPreview'
import { serverMessage, doctorDisplayName } from '@/lib/utils'
import { optimizeImageForUpload } from '@/lib/imageCompression'
import { findAreaById } from '@/data/egyptGeographicData'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { LatchedModal, ModalHeader } from '@/components/ui/modal'

function formatTime12(timeStr?: string, isRtl: boolean = true): string {
  if (!timeStr) return ''
  const [hStr, mStr] = timeStr.split(':')
  let h = parseInt(hStr, 10)
  const m = mStr || '00'
  if (isNaN(h)) return timeStr
  const period = h >= 12 ? (isRtl ? 'م' : 'PM') : (isRtl ? 'ص' : 'AM')
  h = h % 12 || 12
  return `${h}:${m} ${period}`
}

function getLocalDate(): string {
  return new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0]
}

function getDoctorScheduleSummary(weeklySchedule?: any[], isRtl: boolean = true): { summaryText: string; count: number } {
  const defStart = isRtl ? '05:00 م' : '05:00 PM'
  const defEnd = isRtl ? '10:00 م' : '10:00 PM'
  if (!Array.isArray(weeklySchedule) || weeklySchedule.length === 0) {
    return { summaryText: isRtl ? 'السبت - الخميس (05:00 م - 10:00 م)' : 'Sat - Thu (05:00 PM - 10:00 PM)', count: 6 }
  }
  const openDays = weeklySchedule.filter((s: any) => s.isOpen !== false)
  if (openDays.length === 0) {
    return { summaryText: isRtl ? 'مغلق طوال الأسبوع' : 'Closed all week', count: 0 }
  }
  const first = openDays[0]
  const range = `${first?.start ? formatTime12(first.start, isRtl) : defStart} - ${first?.end ? formatTime12(first.end, isRtl) : defEnd}`
  if (openDays.length === 7) {
    return {
      summaryText: isRtl ? `يومياً (${range})` : `Daily (${range})`,
      count: 7
    }
  }
  return {
    summaryText: isRtl ? `${openDays.length} أيام (${range})` : `${openDays.length} days (${range})`,
    count: openDays.length
  }
}

function resolveDoctorNumericPrice(clinic: any, packagesList: any[] = []): number {
  if (clinic.packagePrice !== undefined && clinic.packagePrice !== null && clinic.packagePrice !== '') {
    const num = Number(clinic.packagePrice)
    if (!isNaN(num) && num > 0) return num
  }
  const pkg = packagesList.find(p => p.name === clinic.packageName)
  if (pkg && pkg.price) {
    const num = Number(pkg.price)
    if (!isNaN(num) && num > 0) return num
  }
  const pName = (clinic.packageName || '').toLowerCase()
  if (pName.includes('1800') || pName.includes('ماس') || pName.includes('diamond') || pName.includes('vip')) return 1800
  if (pName.includes('950') || pName.includes('احتراف') || pName.includes('pro')) return 950
  if (pName.includes('سنو') || pName.includes('annual')) return 9500
  return 450
}

function resolveDoctorPackagePrice(clinic: any, packagesList: any[], isRtl: boolean = true): string {
  const locale = isRtl ? 'ar-EG' : 'en-US'
  const cur = isRtl ? 'ج.م' : 'EGP'
  if (clinic.packagePrice !== undefined && clinic.packagePrice !== null && clinic.packagePrice !== '') {
    return `${Number(clinic.packagePrice).toLocaleString(locale)} ${cur}`
  }
  const pkg = packagesList.find(p => p.name === clinic.packageName)
  if (pkg && pkg.price) {
    return `${Number(pkg.price).toLocaleString(locale)} ${cur}`
  }
  return `${resolveDoctorNumericPrice(clinic, []).toLocaleString('en-US')} ${cur}`
}

function getDoctorExpirationInfo(expirationDate?: string, isActive?: boolean, isRtl: boolean = true) {
  if (!expirationDate) {
    return {
      text: isRtl ? 'اشتراك مفتوح' : 'Open-ended subscription',
      badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
      daysLeft: null,
      isExpired: false
    }
  }
  const exp = new Date(expirationDate)
  const now = new Date()
  const diffDays = Math.ceil((exp.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))

  if (isActive === false) {
    return {
      text: isRtl ? 'الحساب موقوف' : 'Account suspended',
      badgeClass: 'bg-rose-100 text-rose-800 border-rose-300 font-bold',
      daysLeft: diffDays,
      isExpired: true
    }
  }
  if (diffDays < 0) {
    return {
      text: isRtl ? `منتهي (${Math.abs(diffDays)} يوم)` : `Expired (${Math.abs(diffDays)} days ago)`,
      badgeClass: 'bg-rose-100 text-rose-800 border-rose-300 font-bold',
      daysLeft: diffDays,
      isExpired: true
    }
  }
  if (diffDays <= 7) {
    return {
      text: isRtl ? `ينتهي خلال ${diffDays} ${diffDays === 1 ? 'يوم' : 'أيام'}` : `Expires in ${diffDays} ${diffDays === 1 ? 'day' : 'days'}`,
      badgeClass: 'bg-amber-100 text-amber-800 border-amber-300 font-bold animate-pulse',
      daysLeft: diffDays,
      isExpired: false
    }
  }
  return {
    text: isRtl ? `ساري (متبقي ${diffDays} يوم)` : `Active (${diffDays} days left)`,
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300 font-bold',
    daysLeft: diffDays,
    isExpired: false
  }
}

export default function OwnerDashboardClient() {
  // Access is checked once for the whole panel in app/owner/layout.tsx.
  return <OwnerDashboard />
}

function OwnerDashboard() {
  const { dir, t, isRtl, language, tDynamic } = useLanguage()
  const currency = isRtl ? 'ج.م' : 'EGP'
  const numLocale = isRtl ? 'ar-EG' : 'en-US'
  const reducedMotion = useReducedMotion()
  const [clinics, setClinics] = useState<any[]>([])
  const {
    activeTab,
    setActiveTab,
    setNewRequestsCount,
    registerExportBackup,
    registerEditClinic,
  } = useOwnerNavigation()
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedRequestIdForCreation, setSelectedRequestIdForCreation] = useState<string | null>(null)
  const [allTrialRequests, setAllTrialRequests] = useState<any[]>([])
  const [filterMode, setFilterMode] = useState<'all' | 'active' | 'inactive' | 'ai-on' | 'ai-off'>('all')

  // Doctors Tab State
  const [doctorsSearchQuery, setDoctorsSearchQuery] = useState('')
  const [showPasswords, setShowPasswords] = useState<{ [id: string]: boolean }>({})
  const [scheduleModalClinic, setScheduleModalClinic] = useState<any | null>(null)
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'unpaid' | 'expiring_soon'>('all')

  // Payment Settlement Modal State (خانة تسديد حساب الدكتور والعيادة)
  const [paymentModalClinic, setPaymentModalClinic] = useState<any | null>(null)
  const [settleAmount, setSettleAmount] = useState<number | string>('')
  const [settleMethod, setSettleMethod] = useState<'instapay' | 'vodafone_cash' | 'cash' | 'bank_transfer' | 'other'>('instapay')
  const [settleDate, setSettleDate] = useState<string>(getLocalDate())
  const [settleNotes, setSettleNotes] = useState<string>('')
  const [isSubmittingPayment, setIsSubmittingPayment] = useState<boolean>(false)

  // Listen to trial requests for Add Clinic import dropdown & requests counter
  useEffect(() => {
    const fetchTrials = async () => {
      try {
        const res = await fetch('/api/owner/landing/trials', {
          credentials: 'same-origin',
          cache: 'no-store',
        })
        if (res.ok) {
          const d = await res.json()
          if (Array.isArray(d.requests)) {
            setAllTrialRequests(d.requests)
          }
        }
      } catch {}
    }
    void fetchTrials()

    const q = query(collection(db, 'trial_requests'))
    const unsub = onSnapshot(
      q,
      (snap) => {
        setAllTrialRequests(snap.docs.map(d => ({ id: d.id, ...d.data() })))
      },
      () => {
        void fetchTrials()
      }
    )
    return () => unsub()
  }, [])

  const newRequestsCount = allTrialRequests.filter((r) => r.status === 'new').length

  useEffect(() => {
    setNewRequestsCount(newRequestsCount)
  }, [newRequestsCount, setNewRequestsCount])

  const handleCreateClinicFromRequest = (req: ClinicRegistrationRequest) => {
    if (req.status === 'clinic_created' || req.createdClinicId) {
      toast.error(isRtl ? 'تم إنشاء عيادة لهذا الطلب مسبقاً!' : 'A clinic was already created for this request!')
      return
    }

    setEditingId(null)
    setSelectedRequestIdForCreation(req.id)
    setClinicName(req.clinicName || '')
    setDoctorName(req.doctorName || '')
    setDoctorEmail(req.email || '')
    setDoctorPhone(req.phone || '')
    setClinicPhone(req.phone || '')
    setSpecialty(req.specialty || '')
    const fullAddr = [req.governorate, req.city, req.address].filter(Boolean).join(' - ')
    setClinicAddress(fullAddr || '')
    // Photos and location the doctor sent with the request appear on the
    // clinic's public page (doctor photo = hero image, map = clinic map link).
    if (req.doctorPhotoUrl) setHeroImage(req.doctorPhotoUrl)
    if (req.mapsLink) setMapsLink(req.mapsLink)
    const autoSlug = (req.clinicName || req.doctorName || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'clinic-' + Date.now().toString(36)
    setSlug(autoSlug)

    // Generate strong initial password
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%'
    let autoPwd = ''
    const rnd = new Uint8Array(9)
    crypto.getRandomValues(rnd)
    for (let i = 0; i < 9; i++) autoPwd += chars[rnd[i] % chars.length]
    setDoctorPassword(autoPwd)

    setActiveTab('add')
    window.scrollTo({ top: 0, behavior: 'smooth' })
    toast.success(isRtl ? `تم استيراد بيانات طلب ${req.doctorName} بنجاح!` : `Request data for ${req.doctorName} imported!`)
  }

  // Real Clinic Branches State
  const [allBranchesList, setAllBranchesList] = useState<any[]>([])
  const [selectedBranchesModal, setSelectedBranchesModal] = useState<{ clinic: any; branches: any[] } | null>(null)

  // Packages Management State
  const [packages, setPackages] = useState<any[]>([])
  const [showPackagesInClinics, setShowPackagesInClinics] = useState<boolean>(true)
  const [isTogglingPackagesVisibility, setIsTogglingPackagesVisibility] = useState<boolean>(false)
  const [packageCategoryFilter, setPackageCategoryFilter] = useState<'all' | 'monthly' | '3_months' | '6_months' | 'annual'>('all')
  const [isPackageModalOpen, setIsPackageModalOpen] = useState(false)
  const [editingPackageId, setEditingPackageId] = useState<string | null>(null)
  const [pkgName, setPkgName] = useState('')
  const [pkgSubtitle, setPkgSubtitle] = useState('')
  const [pkgLogoUrl, setPkgLogoUrl] = useState('')
  const [pkgIcon, setPkgIcon] = useState('crown')
  const [pkgColor, setPkgColor] = useState('#087CF4')
  const [pkgPrice, setPkgPrice] = useState<number | string>(600)
  const [activeBillingCycle, setActiveBillingCycle] = useState<'monthly' | '6_months' | 'yearly'>('monthly')
  const [pkgPriceMonthly, setPkgPriceMonthly] = useState<number | string>(600)
  const [pkgPrice6Months, setPkgPrice6Months] = useState<number | string>(3240)
  const [pkgPriceYearly, setPkgPriceYearly] = useState<number | string>(5760)
  const [pkgOriginalPrice, setPkgOriginalPrice] = useState<number | string>('')
  const [pkgDiscountBadge, setPkgDiscountBadge] = useState('')
  const [pkgCategory, setPkgCategory] = useState<'monthly' | '3_months' | '6_months' | 'annual'>('monthly')
  const [pkgPeriod, setPkgPeriod] = useState('شهري')
  const [pkgAiLimit, setPkgAiLimit] = useState<number | string>(100)
  const [pkgMaxBranches, setPkgMaxBranches] = useState<number | string>(1)
  const [pkgBadge, setPkgBadge] = useState('')
  const [pkgIsPopular, setPkgIsPopular] = useState(false)
  const [pkgFeatures, setPkgFeatures] = useState('')
  const [pkgNewFeatureInput, setPkgNewFeatureInput] = useState('')

  // Granular Package Feature Flags
  const [pkgAllowFinance, setPkgAllowFinance] = useState(true)
  const [pkgAllowDrugs, setPkgAllowDrugs] = useState(true)
  const [pkgAllowPrescriptions, setPkgAllowPrescriptions] = useState(true)
  const [pkgAllowCustomTemplate, setPkgAllowCustomTemplate] = useState(false)
  const [pkgAllowBranding, setPkgAllowBranding] = useState(true)
  const [pkgAllowPatientAlerts, setPkgAllowPatientAlerts] = useState(true)
  const [pkgAllowAi, setPkgAllowAi] = useState(true)
  const [pkgAllowBranches, setPkgAllowBranches] = useState(true)
  const [pkgAllowOnlineBooking, setPkgAllowOnlineBooking] = useState(true)
  const [pkgAllowTvScreen, setPkgAllowTvScreen] = useState(true)
  const [pkgAllowAnalytics, setPkgAllowAnalytics] = useState(true)

  // Clinic Package & AI Limits for active clinic
  const [packageName, setPackageName] = useState('الباقة الأساسية')
  const [aiResponsesLimit, setAiResponsesLimit] = useState<number | string>(100)
  const [aiResponsesCount, setAiResponsesCount] = useState<number>(0)
  const [isPaid, setIsPaid] = useState<boolean>(true)

  // Granular Clinic Feature Overrides
  const [allowFinance, setAllowFinance] = useState(true)
  const [allowDrugs, setAllowDrugs] = useState(true)
  const [allowPrescriptions, setAllowPrescriptions] = useState(true)
  const [allowCustomTemplate, setAllowCustomTemplate] = useState(true)
  const [allowPatientAlerts, setAllowPatientAlerts] = useState(true)
  const [allowOnlineBooking, setAllowOnlineBooking] = useState(true)
  const [allowTvScreen, setAllowTvScreen] = useState(true)
  const [allowAnalytics, setAllowAnalytics] = useState(true)
  const [inventoryEnabled, setInventoryEnabled] = useState(false)
  const [purchasesEnabled, setPurchasesEnabled] = useState(false)
  const [expensesEnabled, setExpensesEnabled] = useState(true)
  const [labEnabled, setLabEnabled] = useState(false)
  const [labBookingEnabled, setLabBookingEnabled] = useState(false)
  const [dualTvEnabled, setDualTvEnabled] = useState(false)
  const [patientPrivacyControlsEnabled, setPatientPrivacyControlsEnabled] = useState(true)
  const [showPatientCodeInBooking, setShowPatientCodeInBooking] = useState(true)
  const [clinicHiddenTabs, setClinicHiddenTabs] = useState<string[]>([])
  const [clinicHiddenSections, setClinicHiddenSections] = useState<string[]>([])
  const [ownerBookingPageConfig, setOwnerBookingPageConfig] = useState<BookingPageConfig>(DEFAULT_BOOKING_PAGE_CONFIG)
  const [clinicEditorStep, setClinicEditorStep] = useState<
    'basic' | 'branches' | 'services' | 'design' | 'permissions' | 'prescription' | 'review'
  >('basic')

  // Edit mode
  const [editingId, setEditingId] = useState<string | null>(null)
  const [globalApiKey, setGlobalApiKey] = useState('')
  const [resendApiKey, setResendApiKey] = useState('')
  const [savedPlatformSecrets, setSavedPlatformSecrets] = useState({
    ai: false,
    resend: false,
  })
  const [supportNumbers, setSupportNumbers] = useState<any[]>([{phone: '01551007018', label: 'دعم المنصة', isActive: true}])
  const [trialAlertSenderClinicId, setTrialAlertSenderClinicId] = useState('')
  const [isSavingGlobal, setIsSavingGlobal] = useState(false)
  const [previewTemplateModal, setPreviewTemplateModal] = useState<string | null>(null)

  // Clinic form fields
  const [clinicName, setClinicName] = useState('')
  const [doctorName, setDoctorName] = useState('')
  const [doctorPhone, setDoctorPhone] = useState('')
  const [clinicPhone, setClinicPhone] = useState('')
  const [slug, setSlug] = useState('')
  const [mapsLink, setMapsLink] = useState('')
  const [doctorEmail, setDoctorEmail] = useState('')
  const [doctorUsername, setDoctorUsername] = useState('')
  const [doctorPassword, setDoctorPassword] = useState('')
  const [assistantEmail, setAssistantEmail] = useState('')
  const [assistantUsername, setAssistantUsername] = useState('')
  const [assistantPassword, setAssistantPassword] = useState('')
  const [aiApiKey, setAiApiKey] = useState('')
  
  // Custom Prescription Template & AI Toggle
  const [prescriptionTemplateUrl, setPrescriptionTemplateUrl] = useState('')
  const [aiEnabled, setAiEnabled] = useState(true)

  // Branch Limits (TASK 9)
  const [branchesEnabled, setBranchesEnabled] = useState(true)
  const [maxBranches, setMaxBranches] = useState<number>(1)
  const [branchCreationAllowed, setBranchCreationAllowed] = useState(true)

  // Clinic Branding (TASK 10)
  const [allowDoctorEditBranding, setAllowDoctorEditBranding] = useState(true)
  const [logoUrl, setLogoUrl] = useState('')
  const [thermalMonoLogoUrl, setThermalMonoLogoUrl] = useState('')
  const [primaryColor, setPrimaryColor] = useState('#087CF4')
  const [secondaryColor, setSecondaryColor] = useState('#02CFF3')
  const [specialty, setSpecialty] = useState('')
  const [certificationTitle, setCertificationTitle] = useState('')
  const [clinicAddress, setClinicAddress] = useState('')
  const [bookingAvailability, setBookingAvailability] = useState<'all_days' | 'today_only'>('all_days')

  // Landing page customization
  const [heroImage, setHeroImage] = useState('')
  const [heroTitle, setHeroTitle] = useState('صحتك تستحق العناية الفائقة')
  const [heroSubtitle, setHeroSubtitle] = useState('نقدم لك ولعائلتك رعاية صحية متكاملة تعتمد على أحدث التقنيات وأفضل الكوادر الطبية المتخصصة لضمان سلامتك وتوفير راحتك.')

  // Badges
  const [badge1Title, setBadge1Title] = useState('أطباء معتمدون')
  const [badge1Value, setBadge1Value] = useState('خبرة +15 سنة')
  const [badge2Title, setBadge2Title] = useState('تقييم العيادة')
  const [badge2Value, setBadge2Value] = useState('4.9/5.0')

  const [activationDate, setActivationDate] = useState(getLocalDate())
  const [expirationDate, setExpirationDate] = useState('')
  const [ownerMessage, setOwnerMessage] = useState('')
  const [isActive, setIsActive] = useState(true)
  const [isLoading, setIsLoading] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)

  const ownerPreviewClinicData = useMemo(() => {
    const editingClinic = editingId ? clinics.find((c) => c.id === editingId) : null
    return {
      ...(editingClinic || {}),
      id: editingId || 'preview-clinic',
      slug: slug || 'demo',
      clinicName: clinicName || 'عيادة الطبيب التخصصية',
      doctorName: doctorName || 'د. أحمد محمد',
      specialty: specialty || 'استشاري الطب التخصصي',
      certificationTitle: certificationTitle || '',
      heroSubtitle: heroSubtitle || '',
      heroImage: heroImage || '',
      logoUrl: logoUrl || '',
      primaryColor: primaryColor || '#087CF4',
      secondaryColor: secondaryColor || '#02CFF3',
      clinicPhone: clinicPhone || doctorPhone || '',
      clinicAddress: clinicAddress || '',
      mapsLink: mapsLink || '',
      isActive: isActive !== false,
      aiEnabled,
      bookingAvailability,
      badge1Title,
      badge1Value,
      badge2Title,
      badge2Value,
      bookingPageConfig: normalizeBookingPageConfig({
        ...ownerBookingPageConfig,
        primaryColor: primaryColor || ownerBookingPageConfig.primaryColor,
        secondaryColor: secondaryColor || ownerBookingPageConfig.secondaryColor,
      }),
    }
  }, [
    editingId,
    clinics,
    slug,
    clinicName,
    doctorName,
    specialty,
    certificationTitle,
    heroSubtitle,
    heroImage,
    logoUrl,
    primaryColor,
    secondaryColor,
    clinicPhone,
    doctorPhone,
    clinicAddress,
    mapsLink,
    isActive,
    aiEnabled,
    bookingAvailability,
    badge1Title,
    badge1Value,
    badge2Title,
    badge2Value,
    ownerBookingPageConfig,
  ])

  const getClinicRealBranches = (c: any) => {
    // 1. From live branches collection in Firestore
    const fromDb = allBranchesList.filter((b: any) =>
      (b.clinicId === c.id || b.clinicId === c.slug || b.clinic_id === c.id || b.clinic_id === c.slug) && !b.isArchived
    )
    if (fromDb.length > 0) return fromDb

    // 2. From embedded clinic branches array if available
    if (Array.isArray(c.branches) && c.branches.length > 0) {
      const activeEmbedded = c.branches.filter((b: any) => !b.isArchived)
      if (activeEmbedded.length > 0) return activeEmbedded
    }

    // Do not invent a virtual branches/main-* record. It cannot be updated in
    // Firestore and makes branch quotas/statuses disagree with patient booking.
    // An unregistered clinic must explicitly create its first real branch.
    return []
  }

  const loadClinics = async () => {
    setIsRefreshing(true)
    try {
      const snap = await getDocs(collection(db, 'clinics'))
      setClinics(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    } catch (err) {
      console.error(err)
    } finally {
      setIsRefreshing(false)
    }
  }

  useEffect(() => {
    const fetchGlobal = async () => {
      try {
        // Secure server API: Firestore rules intentionally forbid browser
        // access to system/config because it contains private API keys.
        const configResponse = await fetch('/api/owner/platform-config', {
          cache: 'no-store', credentials: 'same-origin',
        })
        if (configResponse.ok) {
          const config = await configResponse.json()
          setSavedPlatformSecrets({
            ai: config.hasGlobalAiKey === true,
            resend: config.hasResendApiKey === true,
          })
          if (Array.isArray(config.supportNumbers)) {
            setSupportNumbers(config.supportNumbers)
          }
          if (typeof config.trialAlertSenderClinicId === 'string') {
            setTrialAlertSenderClinicId(config.trialAlertSenderClinicId)
          }
        }
        
        const pSnap = await getDocs(collection(db, 'platformSettings'))
        if (!pSnap.empty) {
          const pData = pSnap.docs[0].data()
          setSupportNumbers(pData.supportNumbers || [])
          if (typeof pData.showPackagesInClinics === 'boolean') {
            setShowPackagesInClinics(pData.showPackagesInClinics)
          }
        }
      } catch (err) {}
    }
    fetchGlobal()

    const unsubClinics = onSnapshot(
      collection(db, 'clinics'),
      (snap) => {
        setClinics(snap.docs.map(d => ({ id: d.id, ...d.data() })))
        setIsRefreshing(false)
      },
      (err) => {
        console.error(err)
        setIsRefreshing(false)
      }
    )

    const unsubPackages = onSnapshot(
      collection(db, 'packages'),
      async (snap) => {
        if (snap.empty) {
          const defaultPkgs = [
            {
              name: 'الباقة الأساسية',
              subtitle: 'انطلاقة مثالية للعيادات الفردية',
              category: 'monthly',
              price: 450,
              originalPrice: 550,
              discountBadge: 'وفر 100 ج.م',
              period: 'شهري',
              aiResponsesLimit: 100,
              maxBranches: 1,
              isPopular: false,
              badge: 'العيادات الفردية',
              allowFinance: false,
              allowDrugs: true,
              allowPrescriptions: true,
              allowCustomTemplate: false,
              allowBranding: false,
              allowPatientAlerts: false,
              allowAi: true,
              allowBranches: false,
              allowOnlineBooking: true,
              features: [
                'روشتات ذكية غير محدودة (A4 / A5)',
                'تصدير PDF وصور عالية الدقة',
                'إرسال الروشتات والفواتير عبر واتساب',
                'بوابة الحجز الذاتي للمرضى وتتبع الدور',
                '100 رد شهري للمساعد الذكي AI',
                'إدارة فرع واحد وسكرتارية العيادة'
              ],
              createdAt: new Date().toISOString()
            },
            {
              name: 'الباقة الاحترافية',
              subtitle: 'الخيار الأكثر ترشيحاً لعيادات النخبة',
              category: 'monthly',
              price: 950,
              originalPrice: 1200,
              discountBadge: 'خصم 20% 🔥',
              period: 'شهري',
              aiResponsesLimit: 500,
              maxBranches: 3,
              isPopular: true,
              badge: 'الأكثر طلباً 🔥',
              allowFinance: true,
              allowDrugs: true,
              allowPrescriptions: true,
              allowCustomTemplate: true,
              allowBranding: true,
              allowPatientAlerts: true,
              allowAi: true,
              allowBranches: true,
              allowOnlineBooking: true,
              features: [
                'جميع مميزات الباقة الأساسية',
                'حتى 3 فروع طبية متكاملة',
                '500 رد شهري للمساعد الذكي AI',
                'قالب روشتة مخصص بهوية العيادة الفاخرة',
                'تنبيهات تلقائية للمرضى قبل موعد الكشف',
                'تقارير مالية وتصدير إكسيل متقدم',
                'دعم فني مخصص وأولوية في التحديثات'
              ],
              createdAt: new Date().toISOString()
            },
            {
              name: 'الباقة الماسية (VIP)',
              subtitle: 'للمراكز الطبية الكبرى والمستشفيات',
              category: 'monthly',
              price: 1800,
              originalPrice: 2200,
              discountBadge: 'عرض حصري ⭐',
              period: 'شهري',
              aiResponsesLimit: 2500,
              maxBranches: 10,
              isPopular: false,
              badge: 'المراكز الطبية الكبرى',
              allowFinance: true,
              allowDrugs: true,
              allowPrescriptions: true,
              allowCustomTemplate: true,
              allowBranding: true,
              allowPatientAlerts: true,
              allowAi: true,
              allowBranches: true,
              allowOnlineBooking: true,
              features: [
                'جميع مميزات الباقة الاحترافية',
                'فروع طبية غير محدودة',
                '2,500 رد شهري للمساعد الذكي AI',
                'ربط نطاق خاص فرعي باسم الدكتور',
                'تدريب مخصص للذكاء الاصطناعي على كافة التخصصات',
                'نسخ احتياطي يومي سحابي فوري',
                'دعم فني خاص على مدار 24/7'
              ],
              createdAt: new Date().toISOString()
            },
            {
              name: 'الباقة السنوية الشاملة (VIP)',
              subtitle: 'اشتراك سنوي كامل مع كافة الميزات وتوفير شهرين',
              category: 'annual',
              price: 9500,
              originalPrice: 11400,
              discountBadge: 'وفر 1,900 ج.م 🎁',
              period: 'سنوي',
              aiResponsesLimit: 5000,
              maxBranches: 5,
              isPopular: true,
              badge: 'أفضل قيمة سنوية 💎',
              allowFinance: true,
              allowDrugs: true,
              allowPrescriptions: true,
              allowCustomTemplate: true,
              allowBranding: true,
              allowPatientAlerts: true,
              allowAi: true,
              allowBranches: true,
              allowOnlineBooking: true,
              features: [
                'سنة كاملة اشتراك (احصل على شهرين مجاناً)',
                'جميع مميزات الباقة الاحترافية والماسية',
                'حتى 5 فروع طبية متكاملة',
                '5,000 رد شهري للمساعد الذكي AI',
                'دومين فرعي خاص + تصميم روشتة حصري مجاناً',
                'دعم فني ذو أولوية فائقة VIP وتدريب شامل للطاقم'
              ],
              createdAt: new Date().toISOString()
            }
          ]
          for (const p of defaultPkgs) {
            await addDoc(collection(db, 'packages'), p)
          }
        } else {
          setPackages(snap.docs.map(d => ({ id: d.id, ...d.data() })))
        }
      }
    )

    const unsubSettings = onSnapshot(doc(db, 'system', 'platformSettings'), (docSnap) => {
      if (docSnap.exists()) {
        const pData = docSnap.data()
        if (typeof pData.showPackagesInClinics === 'boolean') {
          setShowPackagesInClinics(pData.showPackagesInClinics)
        }
      }
    }, () => {
      // Fallback
      onSnapshot(doc(db, 'platformSettings', 'main'), (fallbackSnap) => {
        if (fallbackSnap.exists()) {
          const pData = fallbackSnap.data()
          if (typeof pData.showPackagesInClinics === 'boolean') {
            setShowPackagesInClinics(pData.showPackagesInClinics)
          }
        }
      })
    })

    const unsubBranches = onSnapshot(
      collection(db, 'branches'),
      (snap) => {
        setAllBranchesList(snap.docs.map(d => ({ id: d.id, ...d.data() })))
      },
      (err) => {
        console.warn('Branches snapshot warning:', err)
      }
    )

    return () => {
      unsubClinics()
      unsubPackages()
      unsubSettings()
      unsubBranches()
    }
  }, [])

  const handleExportDoctors = async () => {
    try {
      toast.info((isRtl ? 'جاري إعداد وتصدير كشف الحسابات والتحصيل الشامل...' : 'Preparing the full accounts and collections statement...'))
      await exportDoctorsExcel(clinics, packages)
      toast.success((isRtl ? 'تم تصدير كشف الحسابات والتحصيل بنجاح!' : 'Accounts and collections statement exported!'))
    } catch (err: any) {
      toast.error(isRtl ? 'حدث خطأ أثناء تصدير الإكسيل: ' : 'Excel export failed: ' + err.message)
    }
  }

  const handleExportExpiring = async () => {
    try {
      toast.info((isRtl ? 'جاري إعداد شيت الاشتراكات التي أوشكت على الانتهاء...' : 'Preparing the expiring subscriptions sheet...'))
      await exportExpiringSubscriptionsExcel(clinics, packages)
      toast.success((isRtl ? 'تم تصدير شيت الاشتراكات التي قربت تخلص بنجاح!' : 'Expiring subscriptions sheet exported!'))
    } catch (err: any) {
      toast.error(isRtl ? 'حدث خطأ أثناء تصدير الإكسيل: ' : 'Excel export failed: ' + err.message)
    }
  }

  const handleOpenPaymentModal = (c: any) => {
    if (!c) return
    const numericPrice = resolveDoctorNumericPrice(c, packages)
    const paid = Number(c.paidAmount ?? (c.isPaid ? numericPrice : 0))
    const remaining = Math.max(0, numericPrice - paid)
    setPaymentModalClinic(c)
    // If not fully paid, suggest remaining amount; if already paid, suggest full price
    setSettleAmount(remaining > 0 ? remaining : numericPrice)
    setSettleMethod(c.paymentMethod || 'instapay')
    setSettleDate(c.paidAt ? c.paidAt.split('T')[0] : getLocalDate())
    setSettleNotes(c.paymentNotes || '')
  }

  const handleConfirmSettlement = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!paymentModalClinic) return
    setIsSubmittingPayment(true)
    try {
      const numericPrice = resolveDoctorNumericPrice(paymentModalClinic, packages)
      const amount = Number(settleAmount) || 0
      const isFullyPaid = amount >= numericPrice

      const payload = {
        isPaid: isFullyPaid,
        paidAmount: amount,
        paymentStatus: isFullyPaid ? 'paid' : amount > 0 ? 'partial' : 'unpaid',
        paymentMethod: settleMethod,
        paidAt: settleDate,
        paymentNotes: settleNotes.trim(),
        updatedAt: new Date().toISOString()
      }

      await updateDoc(doc(db, 'clinics', paymentModalClinic.id), payload)

      // Send a notification to the clinic
      await createClinicNotification({
        clinicId: paymentModalClinic.id,
        recipientType: 'staff',
        recipientTarget: paymentModalClinic.id,
        title: 'تأكيد سداد اشتراك العيادة ✅',
        body: `تم تسجيل سداد اشتراك العيادة بقيمة ${amount.toLocaleString(numLocale)} ج.م بنجاح عبر (${
          settleMethod === 'instapay' ? 'إنستاباي InstaPay' : settleMethod === 'vodafone_cash' ? 'فودافون كاش' : settleMethod === 'cash' ? 'نقداً (كاش)' : 'تحويل بنكي'
        }).`,
        type: 'system',
        eventId: `payment_settle_${paymentModalClinic.id}_${Date.now()}`
      }).catch(() => {})

      recordAuditLog({
        action: 'PAYMENT_CONFIRMED',
        actorName: 'مالك المنصة Super Admin',
        actorRole: 'owner',
        clinicId: paymentModalClinic.id,
        details: { clinicName: paymentModalClinic.clinicName, amount, method: settleMethod }
      })

      toast.success(isRtl ? `تم تسديد وتحديث حساب عيادة (${paymentModalClinic.clinicName || 'العيادة'}) بنجاح! ✅` : `Payment recorded for (${paymentModalClinic.clinicName || 'clinic'})! ✅`)
      setPaymentModalClinic(null)
    } catch (err: any) {
      toast.error(isRtl ? 'حدث خطأ أثناء حفظ السداد: ' : 'Error saving the payment: ' + err.message)
    } finally {
      setIsSubmittingPayment(false)
    }
  }

  const handleResetSettlement = async () => {
    if (!paymentModalClinic) return
    if (!(await confirmDialog({ title: isRtl ? `هل أنت متأكد من إلغاء سداد اشتراك عيادة (${paymentModalClinic.clinicName}) وتعيينها كغير مسددة؟` : `Cancel the subscription payment for (${paymentModalClinic.clinicName}) and mark it as unpaid?`, tone: 'danger', confirmLabel: isRtl ? 'أيوه، كمّل' : 'Yes, continue' }))) return
    setIsSubmittingPayment(true)
    try {
      const payload = {
        isPaid: false,
        paidAmount: 0,
        paymentStatus: 'unpaid',
        paymentMethod: '',
        paidAt: '',
        paymentNotes: '',
        updatedAt: new Date().toISOString()
      }
      await updateDoc(doc(db, 'clinics', paymentModalClinic.id), payload)
      toast.info(isRtl ? `تم إلغاء السداد وتعيين عيادة ${paymentModalClinic.clinicName} كغير مسددة ⚠️` : `Payment cancelled; ${paymentModalClinic.clinicName} marked as unpaid ⚠️`)
      setPaymentModalClinic(null)
    } catch (err: any) {
      toast.error(isRtl ? 'حدث خطأ أثناء إلغاء السداد: ' : 'Error cancelling the payment: ' + err.message)
    } finally {
      setIsSubmittingPayment(false)
    }
  }

  const handleTogglePaymentStatus = async (clinicId: string, currentIsPaid: boolean, price: number) => {
    try {
      const newPaid = !currentIsPaid
      await updateDoc(doc(db, 'clinics', clinicId), {
        isPaid: newPaid,
        paidAmount: newPaid ? price : 0,
        paymentStatus: newPaid ? 'paid' : 'unpaid',
        updatedAt: new Date().toISOString()
      })
      toast.success(newPaid ? (isRtl ? 'تم تسجيل الاشتراك كمسدد بالكامل ✅' : 'Subscription marked as fully paid ✅') : (isRtl ? 'تم تغيير حالة الاشتراك إلى غير مسدد ⚠️' : 'Subscription status changed to unpaid ⚠️'))
    } catch (err: any) {
      toast.error(isRtl ? 'حدث خطأ أثناء تحديث حالة السداد: ' : 'Error updating the payment status: ' + err.message)
    }
  }

  const handleResetAiCount = async (clinicId: string) => {
    if (!(await confirmDialog({ title: (isRtl ? 'هل أنت متأكد من تصفير عداد ردود الذكاء الاصطناعي لهذه العيادة؟' : 'Are you sure you want to reset this clinic\'s AI reply counter?'), tone: 'danger', confirmLabel: isRtl ? 'أيوه، كمّل' : 'Yes, continue' }))) return
    try {
      await updateDoc(doc(db, 'clinics', clinicId), { aiResponsesCount: 0 })
      setAiResponsesCount(0)
      toast.success((isRtl ? 'تم تصفير عداد ردود الذكاء الاصطناعي بنجاح!' : 'AI reply counter reset!'))
    } catch (err: any) {
      toast.error(isRtl ? 'حدث خطأ أثناء تصفير العداد: ' : 'Error resetting the counter: ' + err.message)
    }
  }

  const AVAILABLE_PACKAGE_ICONS = [
    { id: 'crown', label: (isRtl ? 'تاج ملكي' : 'Royal crown'), Icon: Crown },
    { id: 'sparkles', label: (isRtl ? 'نجوم وابتكار' : 'Stars & innovation'), Icon: Sparkles },
    { id: 'zap', label: (isRtl ? 'برق وسرعة' : 'Lightning speed'), Icon: Zap },
    { id: 'gem', label: (isRtl ? 'جوهرة VIP' : 'VIP gem'), Icon: Gem },
    { id: 'rocket', label: (isRtl ? 'صاروخ انطلاق' : 'Launch rocket'), Icon: Rocket },
    { id: 'shield', label: (isRtl ? 'درع أمان' : 'Security shield'), Icon: ShieldCheck },
    { id: 'stethoscope', label: (isRtl ? 'طبي وسماعة' : 'Medical stethoscope'), Icon: Stethoscope },
    { id: 'building', label: (isRtl ? 'مراكز ومستشفيات' : 'Centers & hospitals'), Icon: Building2 },
    { id: 'star', label: (isRtl ? 'نجمة تميز' : 'Star of excellence'), Icon: Star },
    { id: 'award', label: (isRtl ? 'وسام معتمد' : 'Certified medal'), Icon: Award },
  ]

  const PACKAGE_THEME_COLORS = [
    { id: 'electric-blue', value: '#087CF4', label: (isRtl ? 'أزرق يلا كلينيك' : 'Yalla Clinic blue') },
    { id: 'cyan', value: '#02CFF3', label: (isRtl ? 'سماوي كهربائي' : 'Electric cyan') },
    { id: 'amber', value: '#F59E0B', label: (isRtl ? 'ذهبي' : 'Gold') },
    { id: 'purple', value: '#8B5CF6', label: (isRtl ? 'بنفسجي' : 'Purple') },
    { id: 'blue', value: '#2563EB', label: (isRtl ? 'أزرق داكن' : 'Dark blue') },
    { id: 'rose', value: '#E11D48', label: (isRtl ? 'وردي' : 'Pink') },
    { id: 'emerald', value: '#059669', label: (isRtl ? 'زمردي' : 'Emerald') },
    { id: 'indigo', value: '#4F46E5', label: (isRtl ? 'نيلي' : 'Indigo') },
    { id: 'slate', value: '#334155', label: (isRtl ? 'فحمي' : 'Charcoal') }
  ]

  const renderPackageIcon = (pkgOrData: { logoUrl?: string; icon?: string; color?: string; name?: string }, size: 'sm' | 'md' | 'lg' = 'md') => {
    const dim = size === 'lg' ? 'w-14 h-14' : size === 'sm' ? 'w-8 h-8' : 'w-11 h-11'
    const iconDim = size === 'lg' ? 'w-7 h-7' : size === 'sm' ? 'w-4 h-4' : 'w-5 h-5'

    if (pkgOrData.logoUrl) {
      return (
        <div className={`${dim} rounded-2xl bg-white border border-slate-200 p-1 flex items-center justify-center shrink-0 shadow-xs overflow-hidden`}>
          <img src={pkgOrData.logoUrl} alt={pkgOrData.name || 'Package'} className="w-full h-full object-contain" />
        </div>
      )
    }

    const iconId = (pkgOrData.icon || 'crown').toLowerCase()
    let IconComp = Crown
    if (iconId === 'sparkles') IconComp = Sparkles
    else if (iconId === 'zap') IconComp = Zap
    else if (iconId === 'gem') IconComp = Gem
    else if (iconId === 'rocket') IconComp = Rocket
    else if (iconId === 'shield') IconComp = ShieldCheck
    else if (iconId === 'stethoscope') IconComp = Stethoscope
    else if (iconId === 'building') IconComp = Building2
    else if (iconId === 'star') IconComp = Star
    else if (iconId === 'award') IconComp = Award

    return (
      <div
        className={`${dim} rounded-2xl flex items-center justify-center shrink-0 text-white shadow-md`}
        style={{ backgroundColor: pkgOrData.color || '#087CF4' }}
      >
        <IconComp className={iconDim} />
      </div>
    )
  }

  const handlePackageLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.files?.[0]
    if (!raw) return
    let file = raw
    try {
      file = (await optimizeImageForUpload(raw, { maxDimension: 512, preserveTransparency: true })).file
    } catch {
      toast.error(isRtl ? 'تعذر قراءة الصورة' : 'Could not read the image')
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error((isRtl ? 'حجم لوجو الباقة كبير، يرجى اختيار صورة أقل من 2 ميجابايت' : 'The package logo is too large. Please choose an image under 2 MB'))
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      setPkgLogoUrl(reader.result as string)
      toast.success((isRtl ? 'تم تحميل لوجو الباقة بنجاح!' : 'Package logo uploaded!'))
    }
    reader.readAsDataURL(file)
  }

  const handleAddFeatureItem = () => {
    if (!pkgNewFeatureInput.trim()) return
    const currentList = pkgFeatures ? pkgFeatures.split('\n').filter(f => f.trim()) : []
    const updated = [...currentList, pkgNewFeatureInput.trim()].join('\n')
    setPkgFeatures(updated)
    setPkgNewFeatureInput('')
  }

  const handleRemoveFeatureItem = (index: number) => {
    const currentList = pkgFeatures.split('\n').filter(f => f.trim())
    currentList.splice(index, 1)
    setPkgFeatures(currentList.join('\n'))
  }

  const getPackageCycle = (p: any): 'monthly' | '3_months' | '6_months' | 'annual' => {
    const cat = (p?.category || '').toLowerCase()
    const period = (p?.period || '').toLowerCase()
    const name = (p?.name || '').toLowerCase()
    if (cat === 'annual' || cat === 'yearly' || period.includes('سنو') || name.includes('سنو') || period.includes('year')) return 'annual'
    if (cat === '6_months' || period.includes('6') || name.includes('6 شهور') || cat === 'semi_annual') return '6_months'
    if (cat === '3_months' || period.includes('3') || name.includes('3 شهور') || cat === 'quarterly') return '3_months'
    return 'monthly'
  }

  const handleToggleShowPackagesInClinics = async (checked: boolean) => {
    setIsTogglingPackagesVisibility(true)
    try {
      await Promise.all([
        setDoc(doc(db, 'system', 'platformSettings'), { showPackagesInClinics: checked }, { merge: true }),
        setDoc(doc(db, 'platformSettings', 'main'), { showPackagesInClinics: checked }, { merge: true }).catch(() => {})
      ])
      setShowPackagesInClinics(checked)
      if (checked) {
        toast.success((isRtl ? 'تم تفعيل عرض الباقات والترقيات في لوحات العيادات بنجاح!' : 'Package and upgrade display enabled in clinic dashboards!'))
      } else {
        toast.warning((isRtl ? 'تم إخفاء الباقات والترقيات من جميع العيادات بنجاح! لن تظهر للأطباء.' : 'Packages and upgrades hidden from all clinics. Doctors will not see them.'))
      }
    } catch (err: any) {
      toast.error(isRtl ? 'حدث خطأ أثناء حفظ حالة عرض الباقات: ' : 'Error saving the package display setting: ' + err.message)
    } finally {
      setIsTogglingPackagesVisibility(false)
    }
  }

  const FEATURE_TITLES: Record<string, string> = {
    finance: 'الحسابات والتقارير المالية وإدارة الأرباح',
    drugs: 'دليل وأسعار الأدوية اليومية والبدائل الطبية',
    prescriptions: 'الروشتات الطبية الذكية والمشاركة عبر واتساب',
    customTemplate: 'قالب وتصميم روشتة مخصص بهوية العيادة',
    branding: 'تخصيص كامل للهوية البصرية والشعار والألوان',
    patientAlerts: 'تنبيهات المرضى التلقائية وتتبع الدور',
    ai: 'المساعد الطبي الذكي (AI Chatbot) للرد والتدريب',
    branches: 'إدارة الفروع والمراكز المتعددة للعيادة',
    onlineBooking: 'بوابة الحجز الذاتي للمرضى والدور المباشر',
    tvScreen: 'شاشة التلفزيون الذكية والنداء الصوتي (Smart TV)',
    analytics: 'التحليلات والإحصائيات وتوزيع المرضى الجغرافي'
  }

  const handleTogglePackageFeature = (featureKey: string, checked: boolean) => {
    if (featureKey === 'finance') setPkgAllowFinance(checked)
    else if (featureKey === 'drugs') setPkgAllowDrugs(checked)
    else if (featureKey === 'prescriptions') setPkgAllowPrescriptions(checked)
    else if (featureKey === 'customTemplate') setPkgAllowCustomTemplate(checked)
    else if (featureKey === 'branding') setPkgAllowBranding(checked)
    else if (featureKey === 'patientAlerts') setPkgAllowPatientAlerts(checked)
    else if (featureKey === 'ai') setPkgAllowAi(checked)
    else if (featureKey === 'branches') setPkgAllowBranches(checked)
    else if (featureKey === 'onlineBooking') setPkgAllowOnlineBooking(checked)
    else if (featureKey === 'tvScreen') setPkgAllowTvScreen(checked)
    else if (featureKey === 'analytics') setPkgAllowAnalytics(checked)

    const title = FEATURE_TITLES[featureKey]
    if (!title) return

    setPkgFeatures(prev => {
      const currentList = prev
        .split('\n')
        .map(f => f.trim())
        .filter(Boolean)

      if (checked) {
        if (!currentList.some(item => item === title || item.includes(title))) {
          return [...currentList, title].join('\n')
        }
        return prev
      } else {
        const filtered = currentList.filter(item => item !== title && !item.includes(title))
        return filtered.join('\n')
      }
    })
  }

  const handleOpenNewPackage = () => {
    setEditingPackageId(null)
    setPkgName('')
    setPkgSubtitle('')
    setPkgLogoUrl('')
    setPkgIcon('crown')
    setPkgColor('#087CF4')
    setPkgPrice(450)
    setPkgPriceMonthly(450)
    setPkgPrice6Months(2430)
    setPkgPriceYearly(4320)
    setPkgOriginalPrice('')
    setPkgDiscountBadge('')
    setPkgCategory('monthly')
    setPkgPeriod('شهري')
    setPkgAiLimit(100)
    setPkgMaxBranches(1)
    setPkgBadge('')
    setPkgIsPopular(false)
    setPkgAllowFinance(true)
    setPkgAllowDrugs(true)
    setPkgAllowPrescriptions(true)
    setPkgAllowCustomTemplate(false)
    setPkgAllowBranding(true)
    setPkgAllowPatientAlerts(true)
    setPkgAllowAi(true)
    setPkgAllowBranches(true)
    setPkgAllowOnlineBooking(true)
    setPkgAllowTvScreen(true)
    setPkgAllowAnalytics(true)
    setPkgFeatures([
      'روشتات ذكية غير محدودة (A4 / A5)',
      'تصدير PDF وصور عالية الدقة للروشتة',
      'بوابة الحجز الذاتي للمرضى وتتبع الدور',
      'إشعارات وتنبيهات تلقائية قبل الكشف'
    ].join('\n'))
    setPkgNewFeatureInput('')
    setIsPackageModalOpen(true)
  }

  const handleEditPackage = (pkg: any) => {
    setEditingPackageId(pkg.id)
    setPkgName(pkg.name || '')
    setPkgSubtitle(pkg.subtitle || '')
    setPkgLogoUrl(pkg.logoUrl || '')
    setPkgIcon(pkg.icon || 'crown')
    setPkgColor(pkg.color || '#087CF4')
    setPkgPrice(pkg.price || 0)
    setPkgPriceMonthly(pkg.priceMonthly !== undefined ? pkg.priceMonthly : (pkg.price || 0))
    setPkgPrice6Months(pkg.price6Months !== undefined ? pkg.price6Months : Math.round((Number(pkg.priceMonthly || pkg.price) || 0) * 6 * 0.9))
    setPkgPriceYearly(pkg.priceYearly !== undefined ? pkg.priceYearly : Math.round((Number(pkg.priceMonthly || pkg.price) || 0) * 10))
    setPkgOriginalPrice(pkg.originalPrice || '')
    setPkgDiscountBadge(pkg.discountBadge || '')
    const detected = getPackageCycle(pkg)
    setPkgCategory(detected)
    setPkgPeriod(pkg.period || (detected === 'annual' ? 'سنوي' : detected === '6_months' ? '6 شهور' : detected === '3_months' ? '3 شهور' : 'شهري'))
    setPkgAiLimit(pkg.aiResponsesLimit || 100)
    setPkgMaxBranches(pkg.maxBranches || 1)
    setPkgBadge(pkg.badge || '')
    setPkgIsPopular(!!pkg.isPopular || !!pkg.isRecommended)
    setPkgAllowFinance(pkg.allowFinance !== false)
    setPkgAllowDrugs(pkg.allowDrugs !== false)
    setPkgAllowPrescriptions(pkg.allowPrescriptions !== false)
    setPkgAllowCustomTemplate(Boolean(pkg.allowCustomTemplate))
    setPkgAllowBranding(pkg.allowBranding !== false)
    setPkgAllowPatientAlerts(pkg.allowPatientAlerts !== false)
    setPkgAllowAi(pkg.allowAi !== false)
    setPkgAllowBranches(pkg.allowBranches !== false)
    setPkgAllowOnlineBooking(pkg.allowOnlineBooking !== false)
    setPkgAllowTvScreen(pkg.allowTvScreen !== false)
    setPkgAllowAnalytics(pkg.allowAnalytics !== false)
    setPkgFeatures(Array.isArray(pkg.features) ? pkg.features.join('\n') : '')
    setPkgNewFeatureInput('')
    setIsPackageModalOpen(true)
  }

  const handleSavePackage = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!pkgName.trim()) return toast.error((isRtl ? 'يرجى كتابة اسم الباقة' : 'Please enter the package name'))

    const featuresList = pkgFeatures
      .split('\n')
      .map(f => f.trim())
      .filter(f => f.length > 0)

    let finalCategory = pkgCategory
    if (pkgCategory === '3_months' || pkgPeriod?.includes('3') || pkgName.includes('3 شهور')) {
      finalCategory = '3_months'
    } else if (pkgCategory === '6_months' || pkgPeriod?.includes('6') || pkgName.includes('6 شهور')) {
      finalCategory = '6_months'
    } else if (pkgCategory === 'annual' || pkgPeriod?.includes('سنو') || pkgName.includes('سنو')) {
      finalCategory = 'annual'
    } else {
      finalCategory = 'monthly'
    }

    const defaultPeriod = finalCategory === 'annual'
      ? 'سنوي'
      : finalCategory === '6_months'
      ? (isRtl ? '6 شهور' : '6 Months')
      : finalCategory === '3_months'
      ? (isRtl ? '3 شهور' : '3 Months')
      : 'شهري'

    const monthly = Number(pkgPriceMonthly) || Number(pkgPrice) || 0
    const sixMonths = Number(pkgPrice6Months) || Math.round(monthly * 6 * 0.9)
    const yearly = Number(pkgPriceYearly) || Math.round(monthly * 10)

    const pkgData = {
      name: pkgName.trim(),
      subtitle: pkgSubtitle.trim(),
      logoUrl: pkgLogoUrl.trim(),
      icon: pkgIcon || 'crown',
      color: pkgColor || '#087CF4',
      price: monthly,
      priceMonthly: monthly,
      price6Months: sixMonths,
      priceYearly: yearly,
      originalPrice: pkgOriginalPrice ? Number(pkgOriginalPrice) : 0,
      discountBadge: pkgDiscountBadge.trim(),
      category: 'monthly',
      period: 'شهري',
      aiResponsesLimit: Number(pkgAiLimit) || 100,
      maxBranches: Number(pkgMaxBranches) || 1,
      badge: pkgBadge.trim(),
      isPopular: pkgIsPopular,
      isRecommended: pkgIsPopular,
      allowFinance: pkgAllowFinance,
      allowDrugs: pkgAllowDrugs,
      allowPrescriptions: pkgAllowPrescriptions,
      allowCustomTemplate: pkgAllowCustomTemplate,
      allowBranding: pkgAllowBranding,
      allowPatientAlerts: pkgAllowPatientAlerts,
      allowAi: pkgAllowAi,
      allowBranches: pkgAllowBranches,
      allowOnlineBooking: pkgAllowOnlineBooking,
      allowTvScreen: pkgAllowTvScreen,
      allowAnalytics: pkgAllowAnalytics,
      features: featuresList,
      updatedAt: new Date().toISOString()
    }

    try {
      if (editingPackageId) {
        await updateDoc(doc(db, 'packages', editingPackageId), pkgData)
        toast.success((isRtl ? 'تم تحديث بيانات وهيكلة الباقة بنجاح!' : 'Package details and structure updated!'))
      } else {
        await addDoc(collection(db, 'packages'), {
          ...pkgData,
          createdAt: new Date().toISOString()
        })
        toast.success((isRtl ? 'تم إنشاء وتكوين الباقة الجديدة بنجاح!' : 'New package created and configured!'))
      }

      // Automatically sync permissions to all clinics currently on this package
      try {
        const clinicsQuery = query(collection(db, 'clinics'), where('packageName', '==', pkgData.name))
        const clinicSnap = await getDocs(clinicsQuery)
        const updateClinicPromises = clinicSnap.docs.map(cDoc => {
          return updateDoc(doc(db, 'clinics', cDoc.id), {
            packagePermissions: {
              allowFinance: pkgAllowFinance,
              allowDrugs: pkgAllowDrugs,
              allowPrescriptions: pkgAllowPrescriptions,
              allowCustomTemplate: pkgAllowCustomTemplate,
              allowBranding: pkgAllowBranding,
              allowPatientAlerts: pkgAllowPatientAlerts,
              allowAi: pkgAllowAi,
              allowBranches: pkgAllowBranches,
              allowOnlineBooking: pkgAllowOnlineBooking,
              allowTvScreen: pkgAllowTvScreen,
              allowAnalytics: pkgAllowAnalytics
            },
            aiResponsesLimit: Number(pkgAiLimit) || 100,
            maxBranches: Number(pkgMaxBranches) || 1
          })
        })
        await Promise.all(updateClinicPromises)
      } catch (syncErr) {
        console.warn('Sync package permissions to clinics notice:', syncErr)
      }

      setIsPackageModalOpen(false)
      setEditingPackageId(null)
    } catch (err: any) {
      toast.error(isRtl ? 'حدث خطأ أثناء حفظ الباقة: ' : 'Error saving the package: ' + err.message)
    }
  }

  const handleDeletePackage = async (pkgId: string, pkgName: string) => {
    if (!(await confirmDialog({ title: isRtl ? `هل أنت متأكد من حذف باقة (${pkgName})؟` : `Delete the package (${pkgName})?`, tone: 'danger', confirmLabel: isRtl ? 'أيوه، كمّل' : 'Yes, continue' }))) return
    try {
      await deleteDoc(doc(db, 'packages', pkgId))
      toast.success((isRtl ? 'تم حذف الباقة بنجاح' : 'Package deleted'))
    } catch (err: any) {
      toast.error(isRtl ? 'فشل حذف الباقة: ' : 'Failed to delete the package: ' + err.message)
    }
  }

  const saveGlobalKey = async () => {
    setIsSavingGlobal(true)
    try {
      const response = await fetch('/api/owner/platform-config', {
        method: 'PUT', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          globalAiKey: globalApiKey,
          resendApiKey,
          supportNumbers,
          trialAlertSenderClinicId,
        }),
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok || result.success !== true) {
        throw new Error(serverMessage(result.error, isRtl) || (isRtl ? 'فشل حفظ إعدادات المالك' : 'Failed to save owner settings'))
      }
      setSavedPlatformSecrets(previous => ({
        ai: previous.ai || !!globalApiKey.trim(),
        resend: previous.resend || !!resendApiKey.trim(),
      }))
      // Never keep a saved secret visible in page state.
      setGlobalApiKey('')
      setResendApiKey('')
      toast.success((isRtl ? 'تم حفظ إعدادات المنصة بنجاح!' : 'Platform settings saved!'))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : (isRtl ? 'حدث خطأ أثناء حفظ الإعدادات' : 'An error occurred while saving the settings'))
    } finally {
      setIsSavingGlobal(false)
    }
  }

  const handleExportBackup = async () => {
    try {
      toast.info((isRtl ? 'جاري تحضير النسخة الاحتياطية المشفرة...' : 'Preparing the encrypted backup...'))
      const collectionsToExport = ['clinics', 'appointments', 'prescriptions', 'expenses', 'audit_logs']
      const backupData: Record<string, any> = {
        exportedAt: new Date().toISOString(),
        system: 'Yalla Clinic - Single Clinic System (zizo)',
        data: {}
      }

      for (const colName of collectionsToExport) {
        const snap = await getDocs(collection(db, colName))
        backupData.data[colName] = snap.docs.map(d => {
          const item = d.data()
          // Sanitize sensitive secrets and plain passwords
          if (colName === 'clinics') {
            const { doctorPassword, assistantPassword, aiApiKey, ...sanitized } = item
            return { id: d.id, ...sanitized }
          }
          return { id: d.id, ...item }
        })
      }

      const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `clinic_os_backup_${new Date().toISOString().split('T')[0]}.json`
      a.click()
      URL.revokeObjectURL(url)

      recordAuditLog({
        action: 'BACKUP_EXPORTED',
        actorName: 'مالك النظام Super Admin',
        actorRole: 'owner',
        clinicId: editingId || 'zizo',
        details: { collections: collectionsToExport }
      })

      toast.success((isRtl ? 'تم تصدير النسخة الاحتياطية وتأمينها بنجاح!' : 'Backup exported and secured!'))
    } catch (err: any) {
      toast.error(isRtl ? 'فشل تصدير النسخة الاحتياطية: ' : 'Backup export failed: ' + err.message)
    }
  }

  const applyPackageToClinicState = (selectedPkgName: string) => {
    setPackageName(selectedPkgName)
    const sel = packages.find(p => p.name === selectedPkgName)
    if (sel) {
      if (sel.aiResponsesLimit !== undefined) setAiResponsesLimit(sel.aiResponsesLimit)
      if (sel.maxBranches !== undefined) setMaxBranches(sel.maxBranches)
      setAllowFinance(sel.allowFinance !== false)
      setAllowDrugs(sel.allowDrugs !== false)
      setAllowPrescriptions(sel.allowPrescriptions !== false)
      setAllowCustomTemplate(Boolean(sel.allowCustomTemplate))
      setAllowDoctorEditBranding(sel.allowBranding !== false)
      setAllowPatientAlerts(sel.allowPatientAlerts !== false)
      setAiEnabled(sel.allowAi !== false)
      setBranchesEnabled(sel.allowBranches !== false && Number(sel.maxBranches || 1) > 1)
      setAllowOnlineBooking(sel.allowOnlineBooking !== false)
      setAllowTvScreen(sel.allowTvScreen !== false)
      setAllowAnalytics(sel.allowAnalytics !== false)
      toast.success(isRtl ? `تم اختيار «${sel.name}» وتطبيق مميزاتها وصلاحياتها تلقائياً على العيادة! ✨` : `“${sel.name}” selected and its features and permissions applied to the clinic! ✨`)
    } else {
      const isPro = selectedPkgName.includes('احتراف') || selectedPkgName.includes('Pro')
      const isVip = selectedPkgName.includes('ماس') || selectedPkgName.includes('VIP')
      setAllowFinance(isPro || isVip)
      setAllowDrugs(true)
      setAllowPrescriptions(true)
      setAllowCustomTemplate(isPro || isVip)
      setAllowDoctorEditBranding(isVip)
      setAllowPatientAlerts(isPro || isVip)
      setAiEnabled(isPro || isVip)
      setBranchesEnabled(isVip)
      setAllowOnlineBooking(true)
      setAllowTvScreen(isPro || isVip)
      setAllowAnalytics(true)
    }
  }

  const handleAddOrUpdateClinic = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)

    try {
      // 1. Multi-Tenant SaaS: validate slug uniqueness for new clinic
      const finalSlug = slug.trim() ? slug.trim().toLowerCase().replace(/\s+/g, '-') : `clinic-${Date.now().toString(36)}`
      if (!editingId && clinics.some(c => c.slug === finalSlug)) {
        toast.error((isRtl ? 'رابط العيادة (Slug) مستخدم بالفعل، يرجى اختيار رابط فريد آخر.' : 'This clinic link (slug) is already in use. Please choose a unique one.'))
        setIsLoading(false)
        return
      }

      // Usernames are optional aliases and must be globally unique.
      // Keep passwords as hashes; an empty password field never resets the account.
      const aliases = [doctorUsername.trim().toLowerCase(), assistantUsername.trim().toLowerCase()].filter(Boolean)
      if (aliases.some(a => !/^[a-z0-9._-]{3,32}$/.test(a)) ||
          new Set(aliases).size !== aliases.length ||
          clinics.some(c => c.id !== editingId && [c.doctorUsername, c.assistantUsername, c.doctorEmail, c.assistantEmail].some(
            (v: unknown) => typeof v === 'string' && aliases.includes(v.trim().toLowerCase())
          ))) {
        toast.error((isRtl ? 'اسم المستخدم يجب أن يكون فريدًا من 3 إلى 32 حرفًا إنجليزيًا أو رقمًا أو نقطة أو شرطة.' : 'Username must be unique, 3 to 32 English letters, digits, dots or dashes.'))
        return
      }
      if (!editingId && (!doctorPassword || (!doctorEmail.trim() && !doctorUsername.trim()))) {
        toast.error((isRtl ? 'لإنشاء عيادة يجب إدخال كلمة مرور الطبيب واسم مستخدم أو بريد إلكتروني.' : 'To create a clinic, enter the doctor\'s password and a username or email.'))
        return
      }

      // Preserve existing credential hashes when editing unrelated clinic
      // settings. Leaving the password boxes empty must never reset login.
      const doctorPasswordHash = doctorPassword ? await hashPassword(doctorPassword) : ''
      const assistantPasswordHash = assistantPassword ? await hashPassword(assistantPassword) : ''
      const accountChanges = {
        ...(doctorPassword ? { doctorPasswordHash, doctorPassword: '' } : {}),
        ...(assistantPassword ? { assistantPasswordHash, assistantPassword: '' } : {}),
      }

      const priorAccount = clinics.find(c => c.id === editingId)
      const credentialsChanged = Object.keys(accountChanges).length > 0 || Boolean(editingId && priorAccount && (
        String(priorAccount.doctorEmail || '').toLowerCase() !== doctorEmail.trim().toLowerCase() ||
        String(priorAccount.doctorUsername || '').toLowerCase() !== doctorUsername.trim().toLowerCase() ||
        String(priorAccount.assistantEmail || '').toLowerCase() !== assistantEmail.trim().toLowerCase() ||
        String(priorAccount.assistantUsername || '').toLowerCase() !== assistantUsername.trim().toLowerCase()
      ))
      const clinicData = {
        clinicName,
        doctorName,
        doctorPhone,
        clinicPhone,
        slug: finalSlug,
        mapsLink,
        doctorEmail: doctorEmail.trim().toLowerCase(),
        doctorUsername: doctorUsername.trim().toLowerCase(),
        assistantEmail: assistantEmail.trim().toLowerCase(),
        assistantUsername: assistantUsername.trim().toLowerCase(),
        ...accountChanges,
        ...(credentialsChanged ? { credentialsVersion: Date.now() } : {}),
        aiApiKey,
        prescriptionTemplateUrl,
        aiEnabled: aiEnabled !== false,

        // Branch Limits & Multi-Branch Subscription (TASK 9)
        branchesEnabled: branchesEnabled !== false,
        maxBranches: Number(maxBranches) || 1,
        branchCreationAllowed: branchCreationAllowed !== false,

        // Clinic Branding & Customizations (TASK 10)
        allowDoctorEditBranding: allowDoctorEditBranding !== false,
        logoUrl: logoUrl || '',
        thermalMonoLogoUrl: thermalMonoLogoUrl || '',
        primaryColor: primaryColor || '#087CF4',
        secondaryColor: secondaryColor || '#02CFF3',
        specialty: specialty || '',
        certificationTitle: certificationTitle || '',
        clinicAddress: clinicAddress || '',
        address: clinicAddress || '',
        bookingAvailability,
        allowFutureBookings: bookingAvailability !== 'today_only',

        // Granular Feature Flags (TASK: Lock/Unlock any feature on doctor)
        allowFinance: allowFinance !== false,
        allowDrugs: allowDrugs !== false,
        allowPrescriptions: allowPrescriptions !== false,
        allowCustomTemplate: allowCustomTemplate !== false,
        allowPatientAlerts: allowPatientAlerts !== false,
        allowOnlineBooking: allowOnlineBooking !== false,
        allowTvScreen: allowTvScreen !== false,
        tvLockedByOwner: !allowTvScreen,
        expensesEnabled: expensesEnabled !== false,
        inventoryEnabled: inventoryEnabled === true,
        purchasesEnabled: purchasesEnabled === true,
        labEnabled: labEnabled === true,
        labBookingEnabled: labEnabled === true && labBookingEnabled === true,
        dualTvEnabled: labEnabled === true && dualTvEnabled === true,
        patientPrivacyControlsEnabled: patientPrivacyControlsEnabled !== false,
        allowExpenses: expensesEnabled !== false,
        allowInventory: inventoryEnabled === true,
        allowPurchases: purchasesEnabled === true,
        allowLab: labEnabled === true,
        allowLabBooking: labEnabled === true && labBookingEnabled === true,
        allowDualTv: labEnabled === true && dualTvEnabled === true,
        allowPatientPrivacyControls: patientPrivacyControlsEnabled !== false,
        showPatientCodeInBooking: showPatientCodeInBooking !== false,

        packagePermissions: {
          allowFinance: allowFinance !== false,
          allowDrugs: allowDrugs !== false,
          allowPrescriptions: allowPrescriptions !== false,
          allowCustomTemplate: allowCustomTemplate !== false,
          allowBranding: allowDoctorEditBranding !== false,
          allowPatientAlerts: allowPatientAlerts !== false,
          allowAi: aiEnabled !== false,
          allowBranches: branchesEnabled !== false,
          allowOnlineBooking: allowOnlineBooking !== false,
          allowTvScreen: allowTvScreen !== false,
          allowAnalytics: allowAnalytics !== false,
          allowExpenses: expensesEnabled !== false,
          allowInventory: inventoryEnabled === true,
          allowPurchases: purchasesEnabled === true,
          allowLab: labEnabled === true,
          allowLabBooking: labEnabled === true && labBookingEnabled === true,
          allowDualTv: labEnabled === true && dualTvEnabled === true,
          allowPatientPrivacyControls: patientPrivacyControlsEnabled !== false,
          showPatientCodeInBooking: showPatientCodeInBooking !== false,
          maxBranches: Number(maxBranches) || 1
        },

        allowAnalytics: allowAnalytics !== false,
        hiddenTabs: clinicHiddenTabs,
        hiddenSections: clinicHiddenSections,
        bookingPageConfig: normalizeBookingPageConfig(ownerBookingPageConfig),
        heroImage,
        heroTitle,
        heroSubtitle,
        badge1Title,
        badge1Value,
        badge2Title,
        badge2Value,
        activationDate,
        expirationDate: expirationDate ? expirationDate.replace(/^20266/, '2026') : '',
        ownerMessage,
        packageName: packageName || 'الباقة الأساسية',
        packagePrice: packages.find(p => p.name === packageName)?.price || (packageName?.includes('ماس') ? 1800 : packageName?.includes('احتراف') ? 950 : 450),
        isPaid: isPaid !== false,
        paidAmount: isPaid !== false ? (packages.find(p => p.name === packageName)?.price || (packageName?.includes('ماس') ? 1800 : packageName?.includes('احتراف') ? 950 : 450)) : 0,
        paymentStatus: isPaid !== false ? 'paid' : 'unpaid',
        aiResponsesLimit: Number(aiResponsesLimit) || 100,
        aiResponsesCount: Number(aiResponsesCount) || 0,
        isActive,
        updatedAt: new Date().toISOString()
      }

      if (editingId) {
        await updateDoc(doc(db, 'clinics', editingId), clinicData)
        await syncClinicScheduleToMainBranch(editingId, undefined, undefined, {
          address: clinicAddress || '',
          phone: clinicPhone || ''
        })
        if (ownerMessage && ownerMessage.trim()) {
          await createClinicNotification({
            clinicId: editingId,
            recipientType: 'staff',
            recipientTarget: editingId,
            title: 'رسالة إدارية من مالك المنصة 📢',
            body: ownerMessage.trim(),
            type: 'system',
            eventId: `owner_msg_${editingId}_${Date.now()}`
          })
        }
        recordAuditLog({
          action: 'SETTINGS_UPDATED',
          actorName: 'مالك المنصة Super Admin',
          actorRole: 'owner',
          clinicId: editingId,
          details: { clinicName, doctorName }
        })
        toast.success((isRtl ? 'تم تحديث بيانات وإعدادات العيادة بنجاح!' : 'Clinic details and settings updated!'))
        setEditingId(null)
      } else {
        if (selectedRequestIdForCreation) {
          const reqCheck = allTrialRequests.find((r) => r.id === selectedRequestIdForCreation)
          if (reqCheck && (reqCheck.status === 'clinic_created' || reqCheck.createdClinicId)) {
            toast.error((isRtl ? 'تم إنشاء عيادة لهذا الطلب مسبقاً لمنع التكرار!' : 'A clinic was already created for this request; duplicate prevented!'))
            return
          }
        }

        const newDoc = await addDoc(collection(db, 'clinics'), { ...clinicData, createdAt: new Date().toISOString() })

        if (selectedRequestIdForCreation) {
          try {
            await updateDoc(doc(db, 'trial_requests', selectedRequestIdForCreation), {
              status: 'clinic_created',
              createdClinicId: newDoc.id,
              createdClinicSlug: slug.trim().toLowerCase(),
              updatedAt: new Date().toISOString(),
            }).catch(() => {})

            await fetch('/api/owner/landing/trials', {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                id: selectedRequestIdForCreation,
                status: 'clinic_created',
                createdClinicId: newDoc.id,
                createdClinicSlug: slug.trim().toLowerCase(),
              }),
            }).catch(() => {})

            setAllTrialRequests((prev) =>
              prev.map((r) =>
                r.id === selectedRequestIdForCreation
                  ? {
                      ...r,
                      status: 'clinic_created',
                      createdClinicId: newDoc.id,
                      createdClinicSlug: slug.trim().toLowerCase(),
                    }
                  : r
              )
            )
          } catch (err) {
            console.warn('Could not link trial request:', err)
          }
          // Register the main branch from the request (branch photo, location,
          // governorate/area) so it shows on the clinic's public page. Owner
          // registered branches start closed until the doctor sets the schedule.
          const sourceRequest = allTrialRequests.find((r) => r.id === selectedRequestIdForCreation)
          if (sourceRequest && (sourceRequest.branchPhotoUrl || sourceRequest.mapsLink || sourceRequest.governorate)) {
            const geo = sourceRequest.areaId ? findAreaById(String(sourceRequest.areaId)) : null
            await fetch(`/api/clinic/${encodeURIComponent(slug.trim().toLowerCase())}/branches`, {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                name: 'الفرع الرئيسي',
                isMain: true,
                governorate: sourceRequest.governorate || '',
                city: geo?.city.nameAr || sourceRequest.city || '',
                area: sourceRequest.city || '',
                address: sourceRequest.address || clinicAddress || '',
                mapsLink: sourceRequest.mapsLink || '',
                ...(typeof sourceRequest.latitude === 'number' && typeof sourceRequest.longitude === 'number'
                  ? { latitude: sourceRequest.latitude, longitude: sourceRequest.longitude }
                  : {}),
                phone: clinicPhone || doctorPhone || '',
                whatsapp: doctorPhone || '',
                image: sourceRequest.branchPhotoUrl || '',
              }),
            })
              .then((res) => {
                if (!res.ok) throw new Error(String(res.status))
              })
              .catch(() => {
                toast.warning(isRtl
                  ? 'تم إنشاء العيادة، لكن تعذر تسجيل الفرع الرئيسي من بيانات الطلب. أضفه من إدارة الفروع.'
                  : 'Clinic created, but the main branch from the request could not be registered. Add it from branch management.')
              })
          }
          setSelectedRequestIdForCreation(null)
        }

        if (ownerMessage && ownerMessage.trim()) {
          await createClinicNotification({
            clinicId: newDoc.id,
            recipientType: 'staff',
            recipientTarget: newDoc.id,
            title: 'رسالة إدارية من مالك المنصة 📢',
            body: ownerMessage.trim(),
            type: 'system',
            eventId: `owner_msg_${newDoc.id}_${Date.now()}`
          })
        }
        recordAuditLog({
          action: 'SETTINGS_UPDATED',
          actorName: 'مالك المنصة Super Admin',
          actorRole: 'owner',
          clinicId: newDoc.id,
          details: { clinicName, doctorName }
        })
        toast.success((isRtl ? 'تم حفظ العيادة بكامل تفاصيلها بنجاح!' : 'Clinic saved with all its details!'))
      }

      // Reset form
      setClinicName('')
      setDoctorName('')
      setDoctorPhone('')
      setClinicPhone('')
      setSlug('')
      setMapsLink('')
      setDoctorEmail('')
      setDoctorUsername('')
      setDoctorPassword('')
      setAssistantEmail('')
      setAssistantUsername('')
      setAssistantPassword('')
      setAiApiKey('')
      setPrescriptionTemplateUrl('')
      setAiEnabled(true)
      setBranchesEnabled(true)
      setMaxBranches(3)
      setBranchCreationAllowed(true)
      setAllowDoctorEditBranding(true)
      setAllowFinance(true)
      setAllowDrugs(true)
      setAllowPrescriptions(true)
      setAllowCustomTemplate(true)
      setAllowPatientAlerts(true)
      setAllowOnlineBooking(true)
      setAllowTvScreen(true)
      setAllowAnalytics(true)
      setInventoryEnabled(false)
      setPurchasesEnabled(false)
      setExpensesEnabled(true)
      setLabEnabled(false)
      setLabBookingEnabled(false)
      setDualTvEnabled(false)
      setPatientPrivacyControlsEnabled(true)
      setShowPatientCodeInBooking(true)
      setLogoUrl('')
      setThermalMonoLogoUrl('')
      setPrimaryColor('#087CF4')
      setSecondaryColor('#02CFF3')
      setSpecialty('')
      setCertificationTitle('')
      setClinicAddress('')
      setHeroImage('')
      setHeroTitle('صحتك تستحق العناية الفائقة')
      setHeroSubtitle('نقدم لك ولعائلتك رعاية صحية متكاملة تعتمد على أحدث التقنيات وأفضل الكوادر الطبية المتخصصة لضمان سلامتك وتوفير راحتك.')
      setBadge1Title('أطباء معتمدون')
      setBadge1Value('خبرة +15 سنة')
      setBadge2Title('تقييم العيادة')
      setBadge2Value('4.9/5.0')

      loadClinics()
      setActiveTab('clinics')
    } catch (err: any) {
      toast.error(isRtl ? 'حدث خطأ أثناء حفظ البيانات: ' : 'Error saving the data: ' + err.message)
    } finally {
      setIsLoading(false)
    }
  }

  const handleEdit = (c: any) => {
    setEditingId(c.id)
    setClinicName(c.clinicName || '')
    setDoctorName(c.doctorName || '')
    setDoctorPhone(c.doctorPhone || '')
    setClinicPhone(c.clinicPhone || '')
    setSlug(c.slug || '')
    setMapsLink(c.mapsLink || '')
    setDoctorEmail(c.doctorEmail || '')
    setDoctorUsername(c.doctorUsername || '')
    setDoctorPassword('') // Blank means keep existing password when editing
    setAssistantEmail(c.assistantEmail || '')
    setAssistantUsername(c.assistantUsername || '')
    setAssistantPassword('') // Blank means keep existing password when editing
    setAiApiKey(c.aiApiKey || '')
    setPrescriptionTemplateUrl(c.prescriptionTemplateUrl || '')
    setAiEnabled(c.aiEnabled !== false)
    setBranchesEnabled(c.branchesEnabled !== false)
    setMaxBranches(c.maxBranches !== undefined ? c.maxBranches : 3)
    setBranchCreationAllowed(c.branchCreationAllowed !== false)
    setAllowDoctorEditBranding(c.allowDoctorEditBranding !== false)
    setAllowFinance(c.allowFinance !== false)
    setAllowDrugs(c.allowDrugs !== false)
    setAllowPrescriptions(c.allowPrescriptions !== false)
    setAllowCustomTemplate(c.allowCustomTemplate !== false)
    setAllowPatientAlerts(c.allowPatientAlerts !== false)
    setAllowOnlineBooking(c.allowOnlineBooking !== false)
    setAllowTvScreen(c.allowTvScreen !== false && c.tvLockedByOwner !== true)
    setAllowAnalytics(c.allowAnalytics !== false)
    setExpensesEnabled(c.expensesEnabled !== false && c.allowExpenses !== false && c.packagePermissions?.allowExpenses !== false)
    setInventoryEnabled(c.inventoryEnabled === true || c.allowInventory === true || c.packagePermissions?.allowInventory === true)
    setPurchasesEnabled(c.purchasesEnabled === true || c.allowPurchases === true || c.packagePermissions?.allowPurchases === true)
    const isLabOn = c.labEnabled === true || c.allowLab === true || c.packagePermissions?.allowLab === true
    setLabEnabled(isLabOn)
    setLabBookingEnabled(isLabOn && (c.labBookingEnabled === true || c.allowLabBooking === true || c.packagePermissions?.allowLabBooking === true))
    setDualTvEnabled(isLabOn && (c.dualTvEnabled === true || c.allowDualTv === true || c.packagePermissions?.allowDualTv === true))
    setPatientPrivacyControlsEnabled(c.patientPrivacyControlsEnabled !== false && c.allowPatientPrivacyControls !== false && c.packagePermissions?.allowPatientPrivacyControls !== false)
    setShowPatientCodeInBooking(c.showPatientCodeInBooking !== false && c.packagePermissions?.showPatientCodeInBooking !== false)
    setClinicHiddenTabs(Array.isArray(c.hiddenTabs) ? c.hiddenTabs : [])
    setClinicHiddenSections(Array.isArray(c.hiddenSections) ? c.hiddenSections : [])
    setOwnerBookingPageConfig(normalizeBookingPageConfig(c.bookingPageConfig))
    setLogoUrl(c.logoUrl || '')
    setThermalMonoLogoUrl(c.thermalMonoLogoUrl || '')
    setPrimaryColor(c.primaryColor || '#087CF4')
    setSecondaryColor(c.secondaryColor || '#02CFF3')
    setSpecialty(c.specialty || '')
    setCertificationTitle(c.certificationTitle || '')
    setClinicAddress(c.clinicAddress || c.address || '')
    setBookingAvailability(c.bookingAvailability || (c.allowFutureBookings === false ? 'today_only' : 'all_days'))
    setHeroImage(c.heroImage || '')
    setHeroTitle(c.heroTitle || 'صحتك تستحق العناية الفائقة')
    setHeroSubtitle(c.heroSubtitle || 'نقدم لك ولعائلتك رعاية صحية متكاملة تعتمد على أحدث التقنيات وأفضل الكوادر الطبية المتخصصة لضمان سلامتك وتوفير راحتك.')
    setBadge1Title(c.badge1Title || 'أطباء معتمدون')
    setBadge1Value(c.badge1Value || 'خبرة +15 سنة')
    setBadge2Title(c.badge2Title || 'تقييم العيادة')
    setBadge2Value(c.badge2Value || '4.9/5.0')
    setActivationDate(c.activationDate || getLocalDate())
    setExpirationDate(c.expirationDate || '')
    setOwnerMessage(c.ownerMessage || '')
    setPackageName(c.packageName || 'الباقة الأساسية')
    setAiResponsesLimit(c.aiResponsesLimit ?? 100)
    setAiResponsesCount(c.aiResponsesCount ?? 0)
    setIsActive(c.isActive !== false)
    setIsPaid(c.paidAmount !== undefined && c.paidAmount !== null ? Number(c.paidAmount) >= (Number(c.packagePrice) || 450) : c.isPaid !== false)

    setActiveTab('add')
    window.scrollTo({ top: 0, behavior: 'smooth' })
    toast.info(isRtl ? 'جاري تعديل بيانات عيادة: ' : 'Editing clinic: ' + (c.clinicName || ''))
  }

  const cancelEdit = () => {
    setEditingId(null)
    setClinicName('')
    setDoctorName('')
    setDoctorEmail('')
    setDoctorUsername('')
    setDoctorPassword('')
    setAssistantEmail('')
    setAssistantUsername('')
    setAssistantPassword('')
    setSlug('')
    setPrescriptionTemplateUrl('')
    setAiEnabled(true)
    setBranchesEnabled(true)
    setMaxBranches(3)
    setBranchCreationAllowed(true)
    setAllowDoctorEditBranding(true)
    setLogoUrl('')
    setThermalMonoLogoUrl('')
    setPrimaryColor('#087CF4')
    setSecondaryColor('#02CFF3')
    setSpecialty('')
    setCertificationTitle('')
    setClinicAddress('')
    setBookingAvailability('all_days')
    setPackageName('الباقة الأساسية')
    setAiResponsesLimit(100)
    setAiResponsesCount(0)
    setIsPaid(true)
    setClinicHiddenTabs([])
    setClinicHiddenSections([])
    setOwnerBookingPageConfig(DEFAULT_BOOKING_PAGE_CONFIG)
    setActiveTab('clinics')
    toast.info((isRtl ? 'تم إلغاء التعديل' : 'Editing cancelled'))
  }

  // Register backup export and edit clinic actions for unified sidebar navigation
  useEffect(() => {
    registerExportBackup(handleExportBackup)
    return () => registerExportBackup(null)
  }, [handleExportBackup, registerExportBackup])

  useEffect(() => {
    const triggerEdit = () => {
      if (editingId) {
        setActiveTab('add')
      } else if (clinics.length > 0) {
        handleEdit(clinics[0])
      } else {
        setActiveTab('add')
      }
    }
    registerEditClinic(triggerEdit)
    return () => registerEditClinic(null)
  }, [editingId, clinics, handleEdit, setActiveTab, registerEditClinic])

  const toggleStatus = async (id: string, currentStatus: boolean) => {
    try {
      await updateDoc(doc(db, 'clinics', id), { isActive: !currentStatus })
      toast.success(currentStatus ? (isRtl ? 'تم إيقاف العيادة مؤقتاً' : 'Clinic paused') : (isRtl ? 'تم تفعيل العيادة للعمل' : 'Clinic activated'))
      loadClinics()
    } catch (err) {
      toast.error((isRtl ? 'حدث خطأ أثناء التحديث' : 'An error occurred while updating'))
    }
  }

  // Instant AI toggle with optimistic update & immediate Firestore persist
  const toggleClinicAi = async (id: string, currentAi: boolean) => {
    const nextAi = !currentAi
    // Optimistic UI update
    setClinics(prev => prev.map(c => c.id === id ? { ...c, aiEnabled: nextAi, aiLockedByOwner: !nextAi } : c))
    try {
      await updateDoc(doc(db, 'clinics', id), { aiEnabled: nextAi, aiLockedByOwner: !nextAi })
      toast.success(
        nextAi
          ? (isRtl ? 'تم تفعيل AI Chatbot للعيادة بنجاح (سيظهر المساعد في لوحة العيادة وصفحة الحجز)' : 'AI Chatbot enabled for the clinic (the assistant will appear in the clinic dashboard and booking page)')
          : (isRtl ? 'تم تعطيل AI Chatbot عن العيادة (تم حذف المساعد من القائمة والإعدادات فوراً)' : 'AI Chatbot disabled for the clinic (the assistant was removed from the menu and settings immediately)')
      )
    } catch (err) {
      toast.error((isRtl ? 'حدث خطأ أثناء تعديل حالة الذكاء الاصطناعي' : 'An error occurred while changing the AI status'))
      loadClinics()
    }
  }

  const [deletionModal, setDeletionModal] = useState<{
    clinicId: string
    loading: boolean
    inventory: any | null
    confirmSlug: string
    backupVerified: boolean
    retentionAck: boolean
    executing: boolean
    jobResult: any | null
    error: string | null
  } | null>(null)

  const deleteClinic = async (id: string) => {
    setDeletionModal({
      clinicId: id,
      loading: true,
      inventory: null,
      confirmSlug: '',
      backupVerified: false,
      retentionAck: false,
      executing: false,
      jobResult: null,
      error: null,
    })
    try {
      const res = await fetch(`/api/owner/clinics/${encodeURIComponent(id)}/delete`, {
        credentials: 'same-origin',
        cache: 'no-store',
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.inventory) {
        setDeletionModal((prev) =>
          prev ? { ...prev, loading: false, error: data.error || (isRtl ? 'تعذر جرد بيانات العيادة' : 'Could not inventory clinic data') } : null,
        )
        return
      }
      setDeletionModal((prev) =>
        prev ? { ...prev, loading: false, inventory: data.inventory } : null,
      )
    } catch {
      setDeletionModal((prev) =>
        prev ? { ...prev, loading: false, error: isRtl ? 'تعذر الاتصال بالخادم لجرد السجلات' : 'Could not reach the server to inventory records' } : null,
      )
    }
  }

  const executeAuditedClinicDeletion = async () => {
    if (!deletionModal?.inventory) return
    setDeletionModal((prev) => (prev ? { ...prev, executing: true, error: null } : null))
    try {
      const res = await fetch(
        `/api/owner/clinics/${encodeURIComponent(deletionModal.clinicId)}/delete`,
        {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            confirmSlug: deletionModal.confirmSlug,
            confirmationToken: deletionModal.inventory.confirmationToken,
            backupVerified: deletionModal.backupVerified,
            retentionAcknowledged: deletionModal.retentionAck,
          }),
        },
      )
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.job?.verified || data.job?.status !== 'completed') {
        setDeletionModal((prev) =>
          prev
            ? {
                ...prev,
                executing: false,
                jobResult: data.job || null,
                error: data.error || 'لم تكتمل عملية التحقق من الحذف الكامل',
              }
            : null,
        )
        return
      }
      setDeletionModal((prev) =>
        prev ? { ...prev, executing: false, jobResult: data.job } : null,
      )
      toast.success('تم الحذف الكامل والتحقق من تنظيف جميع سجلات العيادة وملفاتها')
      if (editingId === deletionModal.clinicId) cancelEdit()
      loadClinics()
    } catch {
      setDeletionModal((prev) =>
        prev ? { ...prev, executing: false, error: 'حدث خطأ أثناء تنفيذ الحذف الخادمي' } : null,
      )
    }
  }

  // Filtered clinics list
  const filteredClinics = useMemo(() => {
    return clinics.filter(c => {
      const matchesSearch =
        (c.clinicName || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (c.doctorName || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (c.slug || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (c.clinicPhone || '').includes(searchQuery)

      if (!matchesSearch) return false

      if (filterMode === 'active') return c.isActive !== false
      if (filterMode === 'inactive') return c.isActive === false
      if (filterMode === 'ai-on') return c.aiEnabled !== false
      if (filterMode === 'ai-off') return c.aiEnabled === false

      return true
    })
  }, [clinics, searchQuery, filterMode])

  // Global Financial Statistics for Subscriptions
  const financialSummary = useMemo(() => {
    let totalDue = 0
    let totalCollected = 0
    let unpaidCount = 0
    let expiringSoonCount = 0
    const now = new Date()

    clinics.forEach(c => {
      const price = resolveDoctorNumericPrice(c, packages)
      totalDue += price
      const paid = Number(c.paidAmount ?? (c.isPaid ? price : 0))
      totalCollected += paid
      if (paid < price) unpaidCount++

      if (c.expirationDate) {
        const exp = new Date(c.expirationDate)
        const diffDays = Math.ceil((exp.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
        if (diffDays <= 7) expiringSoonCount++
      }
    })

    const totalRemaining = Math.max(0, totalDue - totalCollected)
    return {
      totalDue,
      totalCollected,
      totalRemaining,
      unpaidCount,
      expiringSoonCount
    }
  }, [clinics, packages])

  // Filtered doctors list for Doctors Tab
  const filteredDoctors = useMemo(() => {
    let list = clinics
    if (doctorsSearchQuery.trim()) {
      const q = doctorsSearchQuery.trim().toLowerCase()
      list = list.filter(c =>
        (c.doctorName || '').toLowerCase().includes(q) ||
        (c.clinicName || '').toLowerCase().includes(q) ||
        (c.specialty || '').toLowerCase().includes(q) ||
        (c.clinicPhone || '').includes(q) ||
        (c.doctorPhone || '').includes(q) ||
        (c.slug || '').toLowerCase().includes(q)
      )
    }

    if (paymentFilter === 'unpaid') {
      list = list.filter(c => {
        const price = resolveDoctorNumericPrice(c, packages)
        const paid = Number(c.paidAmount ?? (c.isPaid ? price : 0))
        return paid < price
      })
    } else if (paymentFilter === 'expiring_soon') {
      const now = new Date()
      list = list.filter(c => {
        if (!c.expirationDate) return false
        const exp = new Date(c.expirationDate)
        const diffDays = Math.ceil((exp.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
        return diffDays <= 7
      })
    }

    return list
  }, [clinics, doctorsSearchQuery, paymentFilter, packages])

  // KPI Metrics
  const totalClinics = clinics.length
  const activeClinicsCount = clinics.filter(c => c.isActive !== false).length
  const aiEnabledCount = clinics.filter(c => c.aiEnabled !== false).length
  const customTemplateCount = clinics.filter(c => !!c.prescriptionTemplateUrl).length

  return (
    <div className="space-y-7 pb-16 font-sans text-[#182230] transition-colors dark:text-slate-100 w-full min-w-0 max-w-full overflow-hidden" dir={dir}>
      
      {/* 1. Header Overview & Title */}
      <motion.div
        initial={reducedMotion ? false : { opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: 'easeOut' }}
        className="relative flex flex-col justify-between gap-5 overflow-hidden rounded-[2rem] border border-primary/15 bg-gradient-to-br from-card via-card to-primary/5 p-5 shadow-sm sm:p-7 md:flex-row md:items-center"
      >
        <div className="pointer-events-none absolute -end-16 -top-24 size-64 rounded-full bg-primary/10 blur-3xl" />
        <div>
          <p className="mb-2 text-xs font-black tracking-[0.16em] text-primary">
            YALLA CLINIC · PLATFORM OWNER
          </p>
          <h1 className="flex items-center gap-2.5 text-2xl font-black text-[#092145] dark:text-[#F3FAFF] sm:text-3xl">
            <ShieldCheck className="size-7 shrink-0 text-[#087CF4] sm:size-8" />
            {t('owner_dashboard_title')}
          </h1>
          <p className="mt-2 max-w-2xl text-xs leading-6 text-slate-500 dark:text-slate-400 sm:text-sm">
            {t('owner_dashboard_subtitle')}
          </p>
        </div>

        <div className="relative z-10 flex shrink-0 items-center gap-2">
          <OwnerNotificationsDropdown
            onSelectRequest={() => {
              setActiveTab('clinic-requests')
            }}
          />

          <Button
            variant="outline"
            size="sm"
            onClick={loadClinics}
            disabled={isRefreshing}
            className="h-11 rounded-xl border-[#DCE9F5] text-xs font-bold text-slate-700 transition-all hover:-translate-y-0.5 hover:bg-[#F4FAFF] dark:border-[#254565] dark:text-slate-200 dark:hover:bg-[#0E2342]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ml-1.5 ${isRefreshing ? 'animate-spin text-[#087CF4]' : ''}`} />
            {isRtl ? 'تحديث البيانات' : 'Refresh data'}
          </Button>

          <Button
            size="sm"
            onClick={() => {
              setEditingId(null)
              setActiveTab('add')
            }}
            className="yalla-gradient-btn h-11 cursor-pointer rounded-xl px-4 text-xs font-black text-white shadow-md transition-all hover:-translate-y-0.5 hover:shadow-lg"
          >
            <Plus className="w-4 h-4 ml-1.5" />
            {t('add_new_clinic')}
          </Button>
        </div>
        </motion.div>

      {/* 2. KPI Metrics Cards (Apple Vision / iOS Glassmorphism) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        
        {/* Card 1: Total Clinics */}
        <motion.div initial={reducedMotion ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: reducedMotion ? 0 : 0.04 }} className="ios-glass-card group relative flex items-center gap-4 overflow-hidden rounded-3xl border border-border/80 p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-primary/50 hover:shadow-xl">
          <div className="w-13 h-13 rounded-2xl bg-gradient-to-br from-primary/25 to-primary/10 text-primary border border-primary/30 flex items-center justify-center shrink-0 shadow-md shadow-primary/20 group-hover:scale-105 transition-transform">
            <Building className="w-6 h-6" />
          </div>
          <div>
            <span className="text-xs font-bold text-muted-foreground block">{isRtl ? 'إجمالي العيادات' : 'Total Clinics'}</span>
            <span className="text-2xl sm:text-3xl font-black text-foreground font-mono">{totalClinics}</span>
          </div>
        </motion.div>

        {/* Card 2: Active Clinics */}
        <motion.div initial={reducedMotion ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: reducedMotion ? 0 : 0.1 }} className="ios-glass-card group relative flex items-center gap-4 overflow-hidden rounded-3xl border border-border/80 p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-emerald-500/50 hover:shadow-xl">
          <div className="w-13 h-13 rounded-2xl bg-gradient-to-br from-emerald-500/25 to-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 flex items-center justify-center shrink-0 shadow-md shadow-emerald-500/20 group-hover:scale-105 transition-transform">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div>
            <span className="text-xs font-bold text-muted-foreground block">{isRtl ? 'العيادات النشطة' : 'Active Clinics'}</span>
            <span className="text-2xl sm:text-3xl font-black text-emerald-600 dark:text-emerald-400 font-mono">{activeClinicsCount}</span>
          </div>
        </motion.div>

        {/* Card 3: AI Chatbot Enabled */}
        <motion.div initial={reducedMotion ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: reducedMotion ? 0 : 0.16 }} className="ios-glass-card group relative flex items-center gap-4 overflow-hidden rounded-3xl border border-border/80 p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-purple-500/50 hover:shadow-xl">
          <div className="w-13 h-13 rounded-2xl bg-gradient-to-br from-purple-500/25 to-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/30 flex items-center justify-center shrink-0 shadow-md shadow-purple-500/20 group-hover:scale-105 transition-transform">
            <Bot className="w-6 h-6" />
          </div>
          <div>
            <span className="text-xs font-bold text-muted-foreground block">{isRtl ? 'مفعل بها AI Chatbot' : 'AI Chatbot On'}</span>
            <div className="flex items-baseline gap-1">
              <span className="text-2xl sm:text-3xl font-black text-purple-600 dark:text-purple-400 font-mono">{aiEnabledCount}</span>
              <span className="text-[11px] text-muted-foreground font-bold">{isRtl ? `من ${totalClinics}` : `of ${totalClinics}`}</span>
            </div>
          </div>
        </motion.div>

        {/* Card 4: Custom Prescription Template */}
        <motion.div initial={reducedMotion ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: reducedMotion ? 0 : 0.22 }} className="ios-glass-card group relative flex items-center gap-4 overflow-hidden rounded-3xl border border-border/80 p-5 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-cyan-500/50 hover:shadow-xl">
          <div className="w-13 h-13 rounded-2xl bg-gradient-to-br from-cyan-500/25 to-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/30 flex items-center justify-center shrink-0 shadow-md shadow-cyan-500/20 group-hover:scale-105 transition-transform">
            <FileSignature className="w-6 h-6" />
          </div>
          <div>
            <span className="text-xs font-bold text-muted-foreground block">{isRtl ? 'روشتات مخصصة' : 'Custom Templates'}</span>
            <span className="text-2xl sm:text-3xl font-black text-cyan-600 dark:text-cyan-400 font-mono">{customTemplateCount}</span>
          </div>
        </motion.div>

      </div>

      {/* 3. Navigation Tabs (iOS Segmented Pill Bar) */}
      <div className="ios-glass-card flex items-center gap-1.5 overflow-x-auto rounded-2xl border border-border/80 p-2 shadow-sm no-scrollbar">
        <button
          type="button"
          onClick={() => setActiveTab('clinic-requests')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'clinic-requests'
              ? 'bg-[#0066FF] text-white shadow-md shadow-blue-500/30'
              : 'text-muted-foreground hover:text-foreground hover:bg-secondary/60'
          }`}
        >
          <Inbox className="w-4 h-4" />
          <span>{isRtl ? 'طلبات العيادات' : 'Clinic Requests'}</span>
          {newRequestsCount > 0 && (
            <span className="inline-flex items-center justify-center px-2 py-0.5 text-[10px] font-black rounded-full bg-rose-500 text-white shadow-xs">
              {newRequestsCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('landing')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'landing'
              ? 'bg-[#0066FF] text-white shadow-md shadow-blue-500/30'
              : 'text-muted-foreground hover:text-foreground hover:bg-secondary/60'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          <span>{isRtl ? 'الواجهة الرئيسية واستطلاع الرأي' : 'Landing & Reviews'}</span>
        </button>
        <button
          onClick={() => setActiveTab('clinics')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'clinics'
              ? 'bg-[#0066FF] text-white shadow-md shadow-blue-500/30'
              : 'text-muted-foreground hover:text-foreground hover:bg-secondary/60'
          }`}
        >
          <Building className="w-4 h-4" />
          <span>{isRtl ? 'إدارة العيادات والنظام' : 'Clinics Management'}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('whatsapp')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'whatsapp'
              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-500/30'
              : 'text-muted-foreground hover:text-foreground hover:bg-secondary/60'
          }`}
        >
          <MessageSquare className="w-4 h-4 text-emerald-400" />
          <span>{isRtl ? 'إدارة واتساب العيادات' : 'Clinic WhatsApp'}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('campaigns')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'campaigns'
              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-500/30'
              : 'text-muted-foreground hover:text-foreground hover:bg-secondary/60'
          }`}
        >
          <Megaphone className="w-4 h-4 text-emerald-400" />
          <span>{isRtl ? 'حملات واتساب للأطباء' : 'Doctor WhatsApp Campaigns'}</span>
        </button>

        <button
          onClick={() => setActiveTab('doctors')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'doctors'
              ? 'bg-[#0066FF] text-white shadow-md shadow-blue-500/30'
              : 'text-muted-foreground hover:text-foreground hover:bg-secondary/60'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>{isRtl ? 'حسابات الأطباء والمواعيد' : 'Doctors & Bookings'}</span>
        </button>

        <button
          onClick={() => setActiveTab('packages')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'packages'
              ? 'bg-[#0066FF] text-white shadow-md shadow-blue-500/30'
              : 'text-muted-foreground hover:text-foreground hover:bg-secondary/60'
          }`}
        >
          <Package className="w-4 h-4" />
          <span>{isRtl ? 'التحكم في الباقات والاشتراكات' : 'Packages & Plans'}</span>
        </button>

        <button
          onClick={() => {
            if (clinics.length > 0) {
              handleEdit(clinics[0])
            } else {
              setActiveTab('add')
            }
          }}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'add'
              ? 'bg-[#0066FF] text-white shadow-md shadow-blue-500/30'
              : 'text-muted-foreground hover:text-foreground hover:bg-secondary/60'
          }`}
        >
          <Edit className="w-4 h-4" />
          <span>{isRtl ? 'تعديل بيانات العيادة' : 'Edit Clinic Details'}</span>
        </button>

        <button
          onClick={() => setActiveTab('settings')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs transition-all cursor-pointer whitespace-nowrap ${
            activeTab === 'settings'
              ? 'bg-[#0066FF] text-white shadow-md shadow-blue-500/30'
              : 'text-muted-foreground hover:text-foreground hover:bg-secondary/60'
          }`}
        >
          <Bot className="w-4 h-4" />
          <span>{isRtl ? 'مفتاح AI المركزي' : 'AI Global Key'}</span>
        </button>

        <button
          onClick={handleExportBackup}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs transition-all cursor-pointer bg-secondary/80 hover:bg-secondary text-foreground border border-border shadow-2xs mr-auto whitespace-nowrap"
        >
          <Download className="w-4 h-4" />
          <span>{isRtl ? 'نسخة احتياطية (JSON)' : 'Backup (JSON)'}</span>
        </button>
      </div>

      {/* 4. TAB 1: Clinics List with Instant AI Toggle */}
      {activeTab === 'landing' && <LandingPageManager />}

      {activeTab === 'clinic-requests' && (
        <ClinicRequestsManager
          onCreateClinicFromRequest={handleCreateClinicFromRequest}
        />
      )}

      {activeTab === 'whatsapp' && <OwnerWhatsAppManager />}

      {activeTab === 'campaigns' && <OwnerCampaignsManager />}

      {activeTab === 'clinics' && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="space-y-5"
        >
          {/* Search and Filters Strip */}
          <div className="ios-glass-card flex flex-col items-stretch justify-between gap-4 rounded-2xl border border-border/80 p-4 shadow-sm sm:p-5 md:flex-row md:items-center">
            <div className="relative w-full md:w-96">
              <Search className={`w-4 h-4 absolute ${isRtl ? 'right-3.5' : 'left-3.5'} top-1/2 -translate-y-1/2 text-muted-foreground`} />
              <Input
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder={isRtl ? "ابحث بالاسم، الطبيب، الهاتف، أو الرابط slug..." : "Search by name, doctor, phone, or slug..."}
                className={`${isRtl ? 'pr-10' : 'pl-10'} h-10 text-xs bg-background/80 rounded-xl border-border/80 text-foreground`}
              />
            </div>

            <div className="flex w-full flex-wrap items-center gap-2 md:w-auto">
              {[
                { id: 'all', label: isRtl ? 'الكل' : 'All' },
                { id: 'active', label: isRtl ? 'النشطة' : 'Active' },
                { id: 'inactive', label: isRtl ? 'الموقوفة' : 'Inactive' },
                { id: 'ai-on', label: isRtl ? 'AI يعمل' : 'AI On' },
                { id: 'ai-off', label: isRtl ? 'AI مغلق' : 'AI Off' },
              ].map(f => (
                <button
                  key={f.id}
                  onClick={() => setFilterMode(f.id as any)}
                  className={`cursor-pointer rounded-xl border px-3.5 py-2 text-xs font-bold transition-all duration-200 hover:-translate-y-0.5 ${
                    filterMode === f.id
                      ? 'bg-[#0066FF] text-white shadow-xs'
                      : 'bg-secondary/70 text-foreground hover:bg-secondary'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Clinics Data Table (Glassmorphism Translucent Container) */}
          <div className="ios-glass-card overflow-hidden rounded-3xl border border-border/80 shadow-md shadow-slate-900/5">
            <div className="overflow-x-auto">
              <table className={`w-full min-w-[1050px] ${isRtl ? 'text-right' : 'text-left'} text-xs`}>
                <thead className="bg-secondary/40 text-muted-foreground font-bold border-b border-border/80 select-none">
                  <tr>
                    <th className="py-4 px-4">{isRtl ? 'العيادة والطبيب' : 'Clinic & Doctor'}</th>
                    <th className="py-4 px-4">{isRtl ? 'روابط المنصة' : 'Platform Links'}</th>
                    <th className="py-4 px-4 text-center">
                      <span className="flex items-center justify-center gap-1.5 text-purple-600 dark:text-purple-400">
                        <Bot className="w-4 h-4" />
                        <span>{isRtl ? 'تشغيل / قفل AI Chatbot' : 'Enable / Lock AI Chatbot'}</span>
                      </span>
                    </th>
                    <th className="py-4 px-4 text-center">{isRtl ? 'تصميم الروشتة' : 'Prescription Design'}</th>
                    <th className="py-4 px-4 text-center">
                      <span className="flex items-center justify-center gap-1.5 text-blue-600 dark:text-blue-400">
                        <Building2 className="w-4 h-4" />
                        <span>{isRtl ? 'الفروع الحقيقية للعيادة' : 'Clinic Branches'}</span>
                      </span>
                    </th>
                    <th className="py-4 px-4 text-center">{isRtl ? 'حالة الاشتراك' : 'Subscription Status'}</th>
                    <th className="py-4 px-4 text-center">{isRtl ? 'الإجراءات' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredClinics.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-muted-foreground">
                        {clinics.length === 0 ? (isRtl ? 'لا توجد عيادات مسجلة حتى الآن.' : 'No clinics registered yet.') : (isRtl ? 'لا توجد نتائج تطابق بحثك.' : 'No results match your search.')}
                      </td>
                    </tr>
                  ) : (
                    filteredClinics.map((c) => {
                      const hasAi = c.aiEnabled !== false
                      const hasCustomTemplate = !!c.prescriptionTemplateUrl
                      return (
                        <tr key={c.id} className="hover:bg-muted/40 transition-colors">
                          
                          {/* Clinic Name & Doctor */}
                          <td className="py-4 px-4">
                            <div className="space-y-0.5">
                              <h4 className="font-black text-sm text-foreground">{c.clinicName}</h4>
                              <p className="text-muted-foreground font-semibold text-[11px]">
                                {c.doctorName ? doctorDisplayName(c.doctorName, isRtl) : (isRtl ? 'طبيب العيادة' : 'Clinic doctor')}
                              </p>
                              <div className="flex items-center gap-2 pt-1 font-mono text-[10px] text-muted-foreground/80">
                                <span>{isRtl ? 'واتساب:' : 'WhatsApp:'} {c.clinicPhone || '—'}</span>
                                {c.doctorPhone && <span>• {isRtl ? 'شخصي:' : 'Personal:'} {c.doctorPhone}</span>}
                              </div>
                            </div>
                          </td>

                          {/* Quick Platform Links */}
                          <td className="py-4 px-4 space-y-2">
                            {/* Official Subdomain Badge with Copy */}
                            <div className="flex items-center justify-between gap-1 bg-teal-500/10 border border-teal-500/20 rounded-xl px-2.5 py-1 text-[11px] font-mono font-bold text-teal-700 dark:text-teal-300" dir="ltr">
                              <span className="truncate max-w-[170px]">{c.slug}.yalla-clinic.com</span>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(`https://${c.slug}.yalla-clinic.com`)
                                  toast.success((isRtl ? 'تم نسخ رابط العيادة المباشر!' : 'Clinic direct link copied!'))
                                }}
                                className="p-0.5 hover:text-teal-900 dark:hover:text-teal-100 text-teal-600 dark:text-teal-400 rounded transition-colors cursor-pointer shrink-0"
                                title={(isRtl ? 'نسخ الرابط المباشر' : 'Copy direct link')}
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap text-[11px]">
                              <a
                                href={`https://${c.slug}.yalla-clinic.com`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-primary font-bold hover:underline"
                                title={(isRtl ? 'فتح صفحة الحجز المباشرة' : 'Open the live booking page')}
                              >
                                <span>{isRtl ? 'الحجز' : 'Booking'}</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                              <span className="text-muted-foreground/30">•</span>
                              <a
                                href={`https://${c.slug}.yalla-clinic.com/patient`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-cyan-600 dark:text-cyan-400 font-bold hover:underline"
                                title={(isRtl ? 'فتح بوابة المرضى' : 'Open the patient portal')}
                              >
                                <span>{isRtl ? 'المرضى' : 'Patients'}</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                              <span className="text-muted-foreground/30">•</span>
                              <a
                                href={`https://${c.slug}.yalla-clinic.com/admin`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-foreground hover:text-primary font-bold hover:underline"
                                title={(isRtl ? 'فتح لوحة تحكم الطبيب' : 'Open the doctor dashboard')}
                              >
                                <span>{isRtl ? 'اللوحة' : 'Dashboard'}</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                            </div>
                          </td>

                          {/* DEDICATED AI CHATBOT INSTANT TOGGLE (Apple iOS 18 Switch) */}
                          <td className="py-4 px-4 text-center">
                            <div className="flex flex-col items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => toggleClinicAi(c.id, hasAi)}
                                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-200 ease-in-out cursor-pointer ${
                                  hasAi
                                    ? 'bg-gradient-to-r from-blue-600 to-cyan-500 shadow-md shadow-blue-500/30'
                                    : 'bg-slate-300 dark:bg-slate-700'
                                }`}
                                title={isRtl ? "اضغط لتبديل حالة الذكاء الاصطناعي لهذه العيادة فوراً" : "Toggle AI Chatbot"}
                              >
                                <span
                                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-md transition-transform duration-200 ease-in-out ${
                                    hasAi
                                      ? (isRtl ? '-translate-x-5' : 'translate-x-5')
                                      : (isRtl ? '-translate-x-0.5' : 'translate-x-0.5')
                                  }`}
                                />
                              </button>
                              
                              <span className={`text-[10px] font-bold ${hasAi ? 'text-cyan-600 dark:text-cyan-400' : 'text-muted-foreground'}`}>
                                {hasAi ? (isRtl ? 'مفعل بالعيادة ✓' : 'Active ✓') : (isRtl ? 'معطل ✗' : 'Disabled ✗')}
                              </span>
                            </div>
                          </td>

                          {/* Prescription Template */}
                          <td className="py-4 px-4 text-center">
                            {hasCustomTemplate ? (
                              <div className="flex flex-col items-center gap-1">
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 text-[10px] font-bold">
                                  <FileSignature className="w-3 h-3" />
                                  <span>{isRtl ? 'تصميم مخصص' : 'Custom'}</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setPreviewTemplateModal(c.prescriptionTemplateUrl)}
                                  className="text-[10px] font-bold text-primary hover:underline flex items-center gap-0.5 cursor-pointer"
                                >
                                  <Eye className="w-3 h-3" />
                                  <span>{isRtl ? 'معاينة القالب' : 'Preview'}</span>
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-muted-foreground font-medium">{isRtl ? 'قالب قياسي A4' : 'Standard A4'}</span>
                            )}
                          </td>

                          {/* Real Clinic Branches */}
                          <td className="py-4 px-4 text-center">
                            {(() => {
                              const realBranches = getClinicRealBranches(c)
                              return (
                                <div className="flex flex-col items-center gap-1.5 min-w-[170px] max-w-[240px] mx-auto">
                                  {/* Count & Status Badges */}
                                  <div className="flex items-center gap-1.5 flex-wrap justify-center">
                                    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-black border shadow-xs ${
                                      realBranches.length > 1
                                        ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30'
                                        : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                                    }`}>
                                      <Building2 className="w-3.5 h-3.5" />
                                      <span>
                                        {realBranches.length}{' '}
                                        {realBranches.length === 1
                                          ? (isRtl ? 'فرع مسجل' : 'Branch')
                                          : (isRtl ? 'فروع مسجلة' : 'Branches')}
                                      </span>
                                    </span>

                                    {c.branchesEnabled === false && (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground border font-bold">
                                        {isRtl ? 'فرع فردي' : 'Single'}
                                      </span>
                                    )}
                                  </div>

                                  {/* Real Branch Names Pills */}
                                  <div className="flex flex-wrap items-center justify-center gap-1 max-w-[220px]">
                                    {realBranches.slice(0, 2).map((br: any) => (
                                      <button
                                        key={br.id}
                                        type="button"
                                        onClick={() => setSelectedBranchesModal({ clinic: c, branches: realBranches })}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-secondary/80 hover:bg-secondary text-[10px] font-medium text-foreground border border-border/70 max-w-[140px] truncate cursor-pointer transition-colors"
                                        title={`${br.name} - ${br.city || br.governorate || br.address || ''}`}
                                      >
                                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${br.isOpen !== false ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                                        <span className="truncate">{br.name}</span>
                                        {br.city && <span className="text-muted-foreground text-[9px] shrink-0">({br.city})</span>}
                                      </button>
                                    ))}
                                    {realBranches.length > 2 && (
                                      <button
                                        type="button"
                                        onClick={() => setSelectedBranchesModal({ clinic: c, branches: realBranches })}
                                        className="text-[10px] text-primary font-bold px-1.5 py-0.5 rounded bg-primary/10 border border-primary/20 hover:bg-primary/20 cursor-pointer transition-colors"
                                        title={isRtl ? 'عرض باقي الفروع' : 'View more'}
                                      >
                                        +{realBranches.length - 2}
                                      </button>
                                    )}
                                  </div>

                                  {/* Details Link & Package Limit Subtext */}
                                  <div className="flex flex-col items-center gap-0.5 mt-0.5">
                                    <button
                                      type="button"
                                      onClick={() => setSelectedBranchesModal({ clinic: c, branches: realBranches })}
                                      className="inline-flex items-center gap-1 text-[10px] font-bold text-primary hover:underline cursor-pointer"
                                    >
                                      <Eye className="w-3 h-3" />
                                      <span>{isRtl ? 'عرض تفاصيل الفروع' : 'View Details'}</span>
                                    </button>
                                    <span className="text-[9px] text-muted-foreground font-medium">
                                      {isRtl
                                        ? `${isRtl ? 'الحد المسموح بالباقة:' : 'Package limit:'} ${c.maxBranches || 1} ${c.maxBranches === 1 ? (isRtl ? 'فرع' : 'branch') : (isRtl ? 'فروع' : 'branches')}`
                                        : `Package limit: ${c.maxBranches || 1}`}
                                    </span>
                                  </div>
                                </div>
                              )
                            })()}
                          </td>

                          {/* Subscription & Active Status (Wireframe Glowing Status Pill) */}
                          <td className="py-4 px-4 text-center">
                            <div className="flex flex-col items-center gap-1">
                              <button
                                type="button"
                                onClick={() => toggleStatus(c.id, c.isActive !== false)}
                                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black cursor-pointer transition-all ${
                                  c.isActive !== false
                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shadow-[0_0_12px_rgba(16,185,129,0.25)] hover:bg-emerald-500/25'
                                    : 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30 shadow-[0_0_12px_rgba(244,63,94,0.25)] hover:bg-rose-500/25'
                                }`}
                                title={isRtl ? "اضغط لتبديل حالة العيادة" : "Click to toggle clinic status"}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full ${c.isActive !== false ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`} />
                                <span>{c.isActive !== false ? (isRtl ? 'نشط' : 'Active') : (isRtl ? 'منتهي' : 'Expired')}</span>
                              </button>
                              {c.expirationDate && (
                                <span className="text-[10px] text-muted-foreground font-mono">
                                  {isRtl ? 'ينتهي:' : 'Exp:'} {new Date(c.expirationDate).toLocaleDateString(isRtl ? 'ar-EG' : 'en-GB', { timeZone: 'Africa/Cairo' })}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Action Buttons */}
                          <td className="py-4 px-4 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleEdit(c)}
                                className="h-8 px-2.5 text-xs font-bold text-primary border-primary/25 hover:bg-primary/10 rounded-xl"
                              >
                                <Edit className="w-3.5 h-3.5 ml-1" />
                                {isRtl ? 'تعديل' : 'Edit'}
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => deleteClinic(c.id)}
                                className="h-8 w-8 text-rose-500 hover:bg-rose-500/10 hover:text-rose-600 rounded-xl"
                                title={(isRtl ? 'حذف العيادة' : 'Delete clinic')}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            </div>
                          </td>

                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </motion.div>
      )}

      {/* TAB: Doctors Accounts & Schedules */}
      {activeTab === 'doctors' && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="space-y-5"
        >
          {/* 1. Grand Financial KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* Total Due */}
            <div className="yalla-card p-5 bg-gradient-to-br from-slate-900 to-slate-800 text-white rounded-3xl border border-slate-700 shadow-md">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-300">{isRtl ? 'المبلغ المستحق إجمالي (المطلوب)' : 'Total Amount Due'}</span>
                <div className="w-9 h-9 rounded-2xl bg-white/10 flex items-center justify-center text-amber-400">
                  <Receipt className="w-5 h-5" />
                </div>
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tracking-tight text-amber-400">
                  {financialSummary.totalDue.toLocaleString(numLocale)}
                </span>
                <span className="text-xs text-slate-400 font-bold">{currency}</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                {isRtl ? `إجمالي رسوم اشتراكات كافة العيادات والأطباء المسجلين (${clinics.length} عيادة)` : `Total subscription fees for all registered clinics and doctors (${clinics.length} clinics)`}
              </p>
            </div>

            {/* Total Collected */}
            <div className="yalla-card p-5 bg-gradient-to-br from-emerald-900/90 to-teal-900 text-white rounded-3xl border border-emerald-700/50 shadow-md">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-200">{isRtl ? 'المبلغ المحصل (اللي استلمته)' : 'Amount Collected'}</span>
                <div className="w-9 h-9 rounded-2xl bg-emerald-500/20 flex items-center justify-center text-emerald-300">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tracking-tight text-emerald-300">
                  {financialSummary.totalCollected.toLocaleString(numLocale)}
                </span>
                <span className="text-xs text-emerald-200 font-bold">{currency}</span>
              </div>
              <p className="text-[11px] text-emerald-200/80 mt-1">
                {isRtl ? 'المبالغ التي تم تحصيلها واستلامها بالفعل من الأطباء' : 'Amounts already collected from doctors'}
              </p>
            </div>

            {/* Total Remaining - CLICKABLE to filter unpaid! */}
            <div
              onClick={() => {
                setPaymentFilter(paymentFilter === 'unpaid' ? 'all' : 'unpaid')
              }}
              className={`yalla-card p-5 rounded-3xl border shadow-md cursor-pointer transition-all transform hover:-translate-y-0.5 select-none relative overflow-hidden ${
                paymentFilter === 'unpaid'
                  ? 'bg-rose-950 text-white border-rose-500 ring-2 ring-rose-500 shadow-rose-900/40'
                  : 'bg-gradient-to-br from-rose-900/90 to-red-950 text-white border-rose-700/60 hover:border-rose-400'
              }`}
              title={(isRtl ? 'انقر لتصفية وعرض من لم يسدد الاشتراك' : 'Click to filter and show unpaid subscriptions')}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-rose-200">{isRtl ? 'المبلغ المتبقي (غير المحصل)' : 'Outstanding Amount'}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                    paymentFilter === 'unpaid' ? 'bg-white text-rose-900' : 'bg-rose-500 text-white animate-pulse'
                  }`}>
                    {paymentFilter === 'unpaid' ? (isRtl ? 'نشط الآن ✓' : 'Active now ✓') : (isRtl ? 'اضغط للعرض 👆' : 'Click to view 👆')}
                  </span>
                </div>
                <div className="w-9 h-9 rounded-2xl bg-rose-500/20 flex items-center justify-center text-rose-300">
                  <AlertCircle className="w-5 h-5" />
                </div>
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tracking-tight text-rose-300">
                  {financialSummary.totalRemaining.toLocaleString(numLocale)}
                </span>
                <span className="text-xs text-rose-200 font-bold">{currency}</span>
              </div>
              <div className="flex items-center justify-between mt-1 text-[11px] text-rose-200">
                <span>
                  {financialSummary.unpaidCount > 0
                    ? (isRtl ? `${financialSummary.unpaidCount} عيادات لم تسدد بعد` : `${financialSummary.unpaidCount} clinics have not paid yet`)
                    : (isRtl ? 'جميع الاشتراكات مسددة بالكامل' : 'All subscriptions are fully paid')}
                </span>
                <span className="text-[10px] underline font-bold">
                  {paymentFilter === 'unpaid' ? (isRtl ? '✕ إلغاء التصفية' : '✕ Clear filter') : (isRtl ? 'اضغط لمعرفة مين مدفعش ←' : 'Click to see who hasn\'t paid →')}
                </span>
              </div>
            </div>
          </div>

          {/* 2. Filter Pills Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-2 bg-slate-100/80 rounded-2xl border border-slate-200">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setPaymentFilter('all')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                  paymentFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
                }`}
              >
                {isRtl ? 'جميع الأطباء' : 'All doctors'} ({clinics.length})
              </button>
              <button
                type="button"
                onClick={() => setPaymentFilter('unpaid')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                  paymentFilter === 'unpaid'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'text-rose-700 hover:bg-rose-50'
                }`}
              >
                <span>{isRtl ? 'غير المسددين (مين مدفعش)' : 'Unpaid'}</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                  paymentFilter === 'unpaid' ? 'bg-rose-800 text-white' : 'bg-rose-100 text-rose-700'
                }`}>
                  {financialSummary.unpaidCount}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setPaymentFilter('expiring_soon')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                  paymentFilter === 'expiring_soon'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-amber-800 hover:bg-amber-50'
                }`}
              >
                <span>{isRtl ? 'اشتراكات قربت تخلص ⚠️' : 'Expiring soon ⚠️'}</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                  paymentFilter === 'expiring_soon' ? 'bg-amber-800 text-white' : 'bg-amber-100 text-amber-800'
                }`}>
                  {financialSummary.expiringSoonCount}
                </span>
              </button>
            </div>

            {paymentFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setPaymentFilter('all')}
                className="text-xs font-bold text-slate-500 hover:text-slate-800 underline cursor-pointer px-2"
              >
                {isRtl ? 'إلغاء التصفية وعرض الكل' : 'Clear filter and show all'}
              </button>
            )}
          </div>

          {/* 3. Search and Dual Excel Export Bar */}
          <div className="yalla-card p-4 border border-border rounded-2xl flex flex-col lg:flex-row items-center justify-between gap-3 shadow-2xs">
            <div className="relative w-full lg:w-96">
              <Search className="w-4 h-4 absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={doctorsSearchQuery}
                onChange={e => setDoctorsSearchQuery(e.target.value)}
                placeholder={(isRtl ? 'ابحث باسم الطبيب، العيادة، التخصص، أو الهاتف...' : 'Search by doctor, clinic, specialty or phone...')}
                className="pr-10 h-10 text-xs bg-background rounded-xl border-border text-foreground"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto justify-between lg:justify-end">
              <Button
                onClick={() => {
                  const firstUnpaid = clinics.find(c => {
                    const price = resolveDoctorNumericPrice(c, packages)
                    const paid = Number(c.paidAmount ?? (c.isPaid ? price : 0))
                    return paid < price
                  })
                  handleOpenPaymentModal(firstUnpaid || clinics[0] || null)
                }}
                className="h-10 px-4 text-xs font-black bg-teal-600 hover:bg-teal-700 text-white rounded-xl shadow-md cursor-pointer flex items-center gap-2"
                title={(isRtl ? 'تسجيل عملية تسديد حساب أو تحصيل اشتراك من عيادة أو طبيب' : 'Record a payment or collect a subscription from a clinic or doctor')}
              >
                <CreditCard className="w-4 h-4" />
                <span>{isRtl ? 'تسديد حساب عيادة / دكتور 💳' : 'Record Clinic / Doctor Payment 💳'}</span>
              </Button>

              <Button
                onClick={handleExportExpiring}
                variant="outline"
                className="h-10 px-3.5 text-xs font-black border-amber-300 text-amber-800 hover:bg-amber-50 rounded-xl cursor-pointer flex items-center gap-1.5 shadow-2xs"
                title={(isRtl ? 'تصدير شيت إكسيل احترافي خاص بالاشتراكات التي أوشكت على الانتهاء لمتابعة التجديد' : 'Export a professional Excel sheet of subscriptions about to expire, for renewal follow-up')}
              >
                <Clock className="w-4 h-4 text-amber-600" />
                <span>{isRtl ? 'شيت الاشتراكات التي قربت تخلص' : 'Expiring Subscriptions Sheet'}</span>
              </Button>

              <Button
                onClick={handleExportDoctors}
                className="h-10 px-4 text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-md cursor-pointer flex items-center gap-2"
                title={(isRtl ? 'تصدير شيت إكسيل مالي شامل يتضمن خانة المبالغ المستحقة والمحصلة والمتبقية لكل طبيب' : 'Export a full financial Excel sheet with amounts due, collected and outstanding per doctor')}
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>{isRtl ? 'تصدير كشف الحسابات والتحصيل الشامل' : 'Export Full Accounts & Collections Statement'}</span>
              </Button>
            </div>
          </div>

          {/* Active Filter Notification Banner */}
          {paymentFilter === 'unpaid' && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-2xl flex items-center justify-between text-xs text-rose-800 font-bold">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{isRtl ? `جاري عرض الأطباء والعيادات غير المسددين للاشتراك فقط (${filteredDoctors.length} عيادة)` : `Showing only unpaid doctors and clinics (${filteredDoctors.length} clinics)`}</span>
              </div>
              <button
                type="button"
                onClick={() => setPaymentFilter('all')}
                className="underline hover:text-rose-950 cursor-pointer"
              >
                {isRtl ? 'عرض كافة الأطباء' : 'Show all doctors'}
              </button>
            </div>
          )}

          {paymentFilter === 'expiring_soon' && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-2xl flex items-center justify-between text-xs text-amber-900 font-bold">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                <span>{isRtl ? `جاري عرض الاشتراكات التي أوشكت على الانتهاء أو المنتهية (${filteredDoctors.length} عيادة)` : `Showing expiring or expired subscriptions (${filteredDoctors.length} clinics)`}</span>
              </div>
              <button
                type="button"
                onClick={() => setPaymentFilter('all')}
                className="underline hover:text-amber-950 cursor-pointer"
              >
                {isRtl ? 'عرض كافة الأطباء' : 'Show all doctors'}
              </button>
            </div>
          )}

          {/* 4. Doctors & Accounts Table */}
          <div className="yalla-card border border-border rounded-2xl overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead className="bg-secondary/60 text-muted-foreground font-bold border-b border-border">
                  <tr>
                    <th className="py-3.5 px-3 text-center">#</th>
                    <th className="py-3.5 px-4">{isRtl ? 'اسم الدكتور' : 'Doctor Name'}</th>
                    <th className="py-3.5 px-4">{isRtl ? 'العيادة' : 'Clinic'}</th>
                    <th className="py-3.5 px-4 text-center">{isRtl ? 'تاريخ البدء' : 'Start Date'}</th>
                    <th className="py-3.5 px-4 text-center">{isRtl ? 'متبقي على الانتهاء' : 'Time Remaining'}</th>
                    <th className="py-3.5 px-4 text-center">{isRtl ? 'الباقة' : 'Package'}</th>
                    <th className="py-3.5 px-4 text-center">{isRtl ? 'سعر الباقة' : 'Package Price'}</th>
                    <th className="py-3.5 px-4 text-center">{isRtl ? 'تسديد الحساب وحالة السداد' : 'Payment & Status'}</th>
                    <th className="py-3.5 px-4">{isRtl ? 'مواعيد العمل' : 'Working Hours'}</th>
                    <th className="py-3.5 px-4 text-center">{isRtl ? 'إجراءات' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5EAF0]">
                  {filteredDoctors.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-12 text-center text-slate-400">
                        {paymentFilter === 'unpaid'
                          ? (isRtl ? 'رائع! لا يوجد أطباء متأخرين عن السداد حالياً.' : 'Great! No doctors are behind on payment right now.')
                          : paymentFilter === 'expiring_soon'
                          ? (isRtl ? 'لا توجد اشتراكات تنتهي قريباً.' : 'No subscriptions expiring soon.')
                          : clinics.length === 0
                          ? (isRtl ? 'لا يوجد أطباء مسجلين حتى الآن.' : 'No doctors registered yet.')
                          : (isRtl ? 'لا توجد نتائج تطابق بحثك.' : 'No results match your search.')}
                      </td>
                    </tr>
                  ) : (
                    filteredDoctors.map((c, idx) => {
                      const schedInfo = getDoctorScheduleSummary(c.weeklySchedule, isRtl)
                      const expInfo = getDoctorExpirationInfo(c.expirationDate, c.isActive, isRtl)
                      const resolvedPrice = resolveDoctorPackagePrice(c, packages, isRtl)
                      const numericPrice = resolveDoctorNumericPrice(c, packages)
                      const paid = Number(c.paidAmount ?? (c.isPaid ? numericPrice : 0))
                      const isFullyPaid = paid >= numericPrice
                      const primaryPhone = c.doctorPhone || c.clinicPhone || ''

                      return (
                        <tr key={c.id} className="hover:bg-slate-50/80 transition-colors">
                          {/* # */}
                          <td className="py-3.5 px-3 text-center font-mono text-slate-400 font-bold">
                            {idx + 1}
                          </td>

                          {/* 1. Doctor Name */}
                          <td className="py-3.5 px-4 min-w-[190px]">
                            <div className="flex items-center gap-2.5">
                              <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center font-black text-teal-700 text-sm shrink-0 shadow-2xs">
                                {c.doctorName ? c.doctorName.charAt(0) : (isRtl ? 'ط' : 'D')}
                              </div>
                              <div className="min-w-0">
                                <h4 className="font-black text-sm text-[#182230] truncate">
                                  {c.doctorName ? doctorDisplayName(c.doctorName, isRtl) : (isRtl ? 'طبيب العيادة' : 'Clinic doctor')}
                                </h4>
                                <p className="text-[11px] text-slate-500 font-medium truncate">
                                  {c.specialty || (isRtl ? 'طبيب عام' : 'General practitioner')} {c.certificationTitle ? `• ${c.certificationTitle}` : ''}
                                </p>
                              </div>
                            </div>
                          </td>

                          {/* 2. Clinic Name & Phone */}
                          <td className="py-3.5 px-4 min-w-[190px]">
                            <div className="space-y-1">
                              <h4 className="font-bold text-xs text-[#182230] flex items-center gap-1.5">
                                <Building2 className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                                <span className="truncate">{c.clinicName}</span>
                              </h4>
                              {primaryPhone && (
                                <div className="flex items-center gap-2 text-[10px]">
                                  <span className="font-mono font-bold text-slate-700" dir="ltr">
                                    {primaryPhone}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(primaryPhone)
                                      toast.success((isRtl ? 'تم نسخ رقم الهاتف!' : 'Phone number copied!'))
                                    }}
                                    className="p-0.5 hover:text-teal-700 text-slate-400 cursor-pointer"
                                    title={(isRtl ? 'نسخ الرقم' : 'Copy number')}
                                  >
                                    <Copy className="w-2.5 h-2.5" />
                                  </button>
                                  <a
                                    href={`https://wa.me/${cleanPhoneForWhatsApp(primaryPhone)}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-0.5 text-emerald-600 hover:text-emerald-700 font-bold hover:underline"
                                  >
                                    <MessageSquare className="w-2.5 h-2.5" />
                                    <span>{isRtl ? 'واتساب' : 'WhatsApp'}</span>
                                  </a>
                                </div>
                              )}
                              {(c.clinicAddress || c.address) && (
                                <p className="text-[10px] text-slate-400 flex items-center gap-1 truncate max-w-[190px]">
                                  <MapPin className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                                  <span className="truncate">{c.clinicAddress || c.address}</span>
                                </p>
                              )}
                              {c.bookingAvailability === 'today_only' && (
                                <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                  {isRtl ? 'حجز اليوم فقط' : 'Same-day booking only'}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* 3. Activation / Start Date */}
                          <td className="py-3.5 px-4 text-center min-w-[120px]">
                            <div className="space-y-0.5">
                              <span className="font-mono text-xs font-bold text-slate-700" dir="ltr">
                                {c.activationDate || '—'}
                              </span>
                              <p className="text-[10px] text-slate-400">{isRtl ? 'تاريخ البدء' : 'Start Date'}</p>
                            </div>
                          </td>

                          {/* 4. Remaining Until Expiration */}
                          <td className="py-3.5 px-4 text-center min-w-[150px]">
                            <div className="flex flex-col items-center gap-1">
                              <span className={`px-2.5 py-1 rounded-xl text-[10px] border font-black shadow-2xs ${expInfo.badgeClass}`}>
                                {expInfo.text}
                              </span>
                              <span className="font-mono text-[10px] text-slate-400" dir="ltr">
                                {c.expirationDate ? `${isRtl ? 'ينتهي:' : 'Expires:'} ${new Date(c.expirationDate).toLocaleDateString(numLocale, { timeZone: 'Africa/Cairo' })}` : (isRtl ? 'اشتراك مفتوح' : 'Open-ended subscription')}
                              </span>
                            </div>
                          </td>

                          {/* 5. Package Name */}
                          <td className="py-3.5 px-4 text-center min-w-[130px]">
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-black bg-amber-50 text-amber-900 border border-amber-200 shadow-2xs">
                              <Crown className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              <span>{tDynamic(c.packageName || 'الباقة الأساسية')}</span>
                            </div>
                          </td>

                          {/* 6. Package Price */}
                          <td className="py-3.5 px-4 text-center min-w-[110px]">
                            <span className="font-mono font-black text-xs text-slate-900 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200 inline-block shadow-2xs">
                              {resolvedPrice}
                            </span>
                          </td>

                          {/* 7. Settle Account & Payment Status (خانة تسديد الحساب) */}
                          <td className="py-3.5 px-4 text-center min-w-[150px]">
                            {isFullyPaid ? (
                              <div className="inline-flex flex-col items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleOpenPaymentModal(c)}
                                  className="px-2.5 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-black text-[11px] inline-flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs"
                                  title={(isRtl ? 'اضغط لعرض أو تعديل تفاصيل السداد' : 'Click to view or edit payment details')}
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                  <span>{isRtl ? 'تم السداد بالكامل ✅' : 'Paid in full ✅'}</span>
                                </button>
                                <span className="font-mono text-[10px] text-slate-500 font-bold">
                                  {paid} {currency} • {isRtl ? 'اضغط للتعديل' : 'click to edit'}
                                </span>
                              </div>
                            ) : (
                              <div className="inline-flex flex-col items-center gap-1">
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => handleOpenPaymentModal(c)}
                                  className="h-8 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-md shadow-emerald-600/20 cursor-pointer flex items-center gap-1.5 transition-all hover:scale-105"
                                  title={(isRtl ? 'تسديد حساب واشتراك هذه العيادة' : 'Record a payment for this clinic\'s subscription')}
                                >
                                  <CreditCard className="w-3.5 h-3.5" />
                                  <span>{isRtl ? 'تسديد الحساب 💳' : 'Record Payment 💳'}</span>
                                </Button>
                                <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                                  {isRtl ? 'متبقي:' : 'Remaining:'} {Math.max(0, numericPrice - paid)} {currency} 🛑
                                </span>
                              </div>
                            )}
                          </td>

                          {/* 8. Working Schedule */}
                          <td className="py-3.5 px-4 min-w-[160px]">
                            <div className="space-y-1">
                              <p className="text-[11px] font-bold text-slate-700">
                                {schedInfo.summaryText}
                              </p>
                              {schedInfo.count > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setScheduleModalClinic(c)}
                                  className="inline-flex items-center gap-1 text-[10px] text-teal-700 hover:text-teal-900 font-bold hover:underline cursor-pointer"
                                >
                                  <Clock className="w-3.5 h-3.5" />
                                  <span>{isRtl ? 'عرض تفاصيل الأيام' : 'Show day details'} ({schedInfo.count})</span>
                                </button>
                              )}
                            </div>
                          </td>

                          {/* 9. Actions */}
                          <td className="py-3.5 px-4 text-center min-w-[170px]">
                            <div className="flex items-center justify-center gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleOpenPaymentModal(c)}
                                className="h-8 px-2.5 text-xs font-bold text-emerald-700 border-emerald-300 hover:bg-emerald-50 rounded-xl cursor-pointer"
                                title={(isRtl ? 'تسجيل تسديد الحساب' : 'Record payment')}
                              >
                                <CreditCard className="w-3.5 h-3.5 ml-1 text-emerald-600" />
                                {isRtl ? 'تسديد' : 'Pay'}
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleEdit(c)}
                                className="h-8 px-2.5 text-xs font-bold text-blue-600 border-blue-200 hover:bg-blue-50 rounded-xl cursor-pointer"
                                title={(isRtl ? 'تعديل العيادة' : 'Edit clinic')}
                              >
                                <Edit className="w-3.5 h-3.5 ml-1" />
                                {isRtl ? 'تعديل' : 'Edit'}
                              </Button>
                              <a
                                href={`/clinic/${c.slug}/admin/branches`}
                                target="_blank"
                                rel="noreferrer"
                                onClick={() => {
                                  localStorage.setItem('clinic_role', 'owner')
                                }}
                                className="h-8 px-2.5 inline-flex items-center gap-1 rounded-xl border border-sky-300 bg-sky-50/60 hover:bg-sky-100 text-sky-700 text-xs font-bold cursor-pointer transition-colors"
                                title={(isRtl ? 'إدارة وإضافة فروع هذه العيادة بصلاحيات المالك' : 'Manage and add branches for this clinic with owner permissions')}
                              >
                                <Building2 className="w-3.5 h-3.5 text-sky-600" />
                                <span>{isRtl ? 'الفروع' : 'Branches'}</span>
                              </a>
                              <a
                                href={`https://${c.slug}.yalla-clinic.com/admin`}
                                target="_blank"
                                rel="noreferrer"
                                className="h-8 px-2.5 inline-flex items-center gap-1 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                                title={(isRtl ? 'فتح لوحة تحكم الطبيب' : 'Open the doctor dashboard')}
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>{isRtl ? 'لوحة الطبيب' : 'Doctor dashboard'}</span>
                              </a>
                            </div>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Weekly Schedule Details Modal */}
          <Dialog open={!!scheduleModalClinic} onOpenChange={() => setScheduleModalClinic(null)}>
            <DialogContent className="max-w-md p-6 rounded-3xl" dir={dir}>
              <DialogHeader className="text-start">
                <DialogTitle className="text-base font-black text-[#182230] flex items-center gap-2">
                  <Clock className="w-5 h-5 text-teal-600" />
                  <span>{isRtl ? 'مواعيد عمل:' : 'Working hours:'} {scheduleModalClinic?.clinicName}</span>
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-400">
                  {isRtl ? 'الطبيب:' : 'Doctor:'} {scheduleModalClinic?.doctorName ? doctorDisplayName(scheduleModalClinic.doctorName, isRtl) : (isRtl ? 'طبيب العيادة' : 'Clinic doctor')} {scheduleModalClinic?.specialty ? `(${scheduleModalClinic.specialty})` : ''}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-2 py-3">
                {Array.isArray(scheduleModalClinic?.weeklySchedule) && scheduleModalClinic.weeklySchedule.length > 0 ? (
                  scheduleModalClinic.weeklySchedule.map((s: any, idx: number) => {
                    const isOpen = s.isOpen !== false
                    return (
                      <div
                        key={idx}
                        className={`flex items-center justify-between p-2.5 rounded-xl border text-xs ${
                          isOpen ? 'bg-teal-50/60 border-teal-200 text-teal-900 font-bold' : 'bg-slate-50 border-slate-200 text-slate-400'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className={`w-2 h-2 rounded-full ${isOpen ? 'bg-teal-500' : 'bg-slate-300'}`} />
                          <span>{s.day || s.id}</span>
                        </div>
                        <div className="font-mono text-xs" dir="ltr">
                          {isOpen ? `${formatTime12(s.start, isRtl)} - ${formatTime12(s.end, isRtl)}` : (isRtl ? 'عطلة مغلقة' : 'Closed (day off)')}
                        </div>
                      </div>
                    )
                  })
                ) : (
                  <div className="text-center py-6 text-xs text-slate-400">
                    {isRtl ? 'السبت إلى الخميس: 05:00 م - 10:00 م (الجدول الافتراضي)' : 'Saturday to Thursday: 05:00 PM - 10:00 PM (default schedule)'}
                  </div>
                )}
              </div>
            </DialogContent>
          </Dialog>

          {/* Payment Settlement Modal (نافذة تسديد حساب الدكتور أو العيادة) */}
          <Dialog open={!!paymentModalClinic} onOpenChange={(open) => !open && setPaymentModalClinic(null)}>
            <DialogContent className="max-w-lg p-6 rounded-3xl" dir={dir}>
              <DialogHeader className="text-start pb-3 border-b border-slate-100">
                <DialogTitle className="text-base font-black text-[#182230] flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                    <CreditCard className="w-4 h-4" />
                  </div>
                  <span>{isRtl ? 'تسديد حساب الطبيب واشتراك العيادة 💳' : 'Doctor Account & Clinic Subscription Payment 💳'}</span>
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-500">
                  {isRtl ? 'تسجيل وتأكيد عملية سداد اشتراك المنصة لحساب العيادة وتحديث السجلات المالية' : 'Record and confirm a platform subscription payment for the clinic and update financial records'}
                </DialogDescription>
              </DialogHeader>

              {paymentModalClinic && (() => {
                const numericPrice = resolveDoctorNumericPrice(paymentModalClinic, packages)
                const currentPaid = Number(paymentModalClinic.paidAmount ?? (paymentModalClinic.isPaid ? numericPrice : 0))
                const remaining = Math.max(0, numericPrice - currentPaid)
                const isFullyPaid = currentPaid >= numericPrice

                return (
                  <form onSubmit={handleConfirmSettlement} className="space-y-4 pt-2">
                    {/* Switcher Dropdown to Select Any Clinic */}
                    <div className="space-y-1">
                      <Label className="text-xs font-bold text-slate-700">{isRtl ? 'العيادة المراد تسديد حسابها:' : 'Clinic being paid for:'}</Label>
                      <select
                        value={paymentModalClinic.id}
                        onChange={e => {
                          const selected = clinics.find(c => c.id === e.target.value)
                          if (selected) handleOpenPaymentModal(selected)
                        }}
                        className="h-10 text-xs font-bold rounded-xl bg-slate-50 border border-slate-200 px-3 w-full focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 cursor-pointer"
                      >
                        {clinics.map(c => {
                          const p = resolveDoctorNumericPrice(c, packages)
                          const pd = Number(c.paidAmount ?? (c.isPaid ? p : 0))
                          const paidDone = pd >= p
                          return (
                            <option key={c.id} value={c.id}>
                              {c.clinicName} — {c.doctorName ? doctorDisplayName(c.doctorName, isRtl) : (isRtl ? 'طبيب' : 'Doctor')} ({paidDone ? (isRtl ? 'مسدد بالكامل ✅' : 'Paid in full ✅') : `${isRtl ? 'متبقي' : 'Remaining'} ${p - pd} ${currency} 🛑`})
                            </option>
                          )
                        })}
                      </select>
                    </div>

                    {/* Summary KPI Pill */}
                    <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <h4 className="font-black text-sm text-[#182230]">
                            {paymentModalClinic.clinicName}
                          </h4>
                          <p className="text-xs text-slate-500">
                            {paymentModalClinic.doctorName ? doctorDisplayName(paymentModalClinic.doctorName, isRtl) : (isRtl ? 'طبيب العيادة' : 'Clinic doctor')} {paymentModalClinic.specialty ? `• ${paymentModalClinic.specialty}` : ''}
                          </p>
                        </div>
                        <Badge className="bg-amber-100 text-amber-900 border-amber-300 font-bold text-xs">
                          {tDynamic(paymentModalClinic.packageName || 'الباقة الأساسية')}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/60 text-center text-xs">
                        <div className="bg-white p-2 rounded-xl border border-slate-100 shadow-2xs">
                          <span className="text-slate-400 block text-[10px] font-bold">{isRtl ? 'المبلغ المطلوب' : 'Amount due'}</span>
                          <span className="font-mono font-black text-slate-800">{numericPrice} {currency}</span>
                        </div>
                        <div className="bg-white p-2 rounded-xl border border-slate-100 shadow-2xs">
                          <span className="text-slate-400 block text-[10px] font-bold">{isRtl ? 'المسدد حالياً' : 'Paid so far'}</span>
                          <span className="font-mono font-black text-emerald-600">{currentPaid} {currency}</span>
                        </div>
                        <div className="bg-white p-2 rounded-xl border border-slate-100 shadow-2xs">
                          <span className="text-slate-400 block text-[10px] font-bold">{isRtl ? 'المبلغ المتبقي' : 'Remaining'}</span>
                          <span className={`font-mono font-black ${remaining > 0 ? 'text-rose-600' : 'text-slate-400'}`}>
                            {remaining} {currency}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Settle Amount Field */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs font-bold text-slate-700">
                          {isRtl ? 'المبلغ المراد سداده وتسجيله (ج.م) *' : 'Amount to pay and record (EGP) *'}
                        </Label>
                        <button
                          type="button"
                          onClick={() => setSettleAmount(numericPrice)}
                          className="text-[11px] font-bold text-emerald-600 hover:text-emerald-800 underline cursor-pointer"
                        >
                          {isRtl ? 'تسديد المبلغ بالكامل' : 'Pay full amount'} ({numericPrice} {currency})
                        </button>
                      </div>
                      <Input
                        type="number"
                        min="0"
                        step="10"
                        required
                        value={settleAmount}
                        onChange={e => setSettleAmount(e.target.value)}
                        className="h-11 font-mono font-black text-sm bg-white border-slate-200 text-left"
                        dir="ltr"
                        placeholder={(isRtl ? 'أدخل المبلغ المسدد...' : 'Enter the amount paid...')}
                      />
                    </div>

                    {/* Payment Method & Date */}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label className="text-xs font-bold text-slate-700">{isRtl ? 'طريقة التحصيل / الدفع' : 'Collection / payment method'}</Label>
                        <select
                          value={settleMethod}
                          onChange={e => setSettleMethod(e.target.value as any)}
                          className="h-10 text-xs font-bold rounded-xl bg-white border border-slate-200 px-3 w-full focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 cursor-pointer"
                        >
                          <option value="instapay">{isRtl ? 'إنستاباي (InstaPay)' : 'InstaPay'}</option>
                          <option value="vodafone_cash">{isRtl ? 'فودافون كاش / محفظة ذكية' : 'Vodafone Cash / e-wallet'}</option>
                          <option value="cash">{isRtl ? 'نقداً (كاش Cash)' : 'Cash'}</option>
                          <option value="bank_transfer">{isRtl ? 'تحويل بنكي' : 'Bank transfer'}</option>
                          <option value="other">{isRtl ? 'طريقة أخرى' : 'Other method'}</option>
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-xs font-bold text-slate-700">{isRtl ? 'تاريخ السداد' : 'Payment date'}</Label>
                        <Input
                          type="date"
                          value={settleDate}
                          onChange={e => setSettleDate(e.target.value)}
                          className="h-10 text-xs bg-white border-slate-200"
                        />
                      </div>
                    </div>

                    {/* Payment Notes or Transaction Reference */}
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold text-slate-700">{isRtl ? 'ملاحظات أو رقم العملية / الإيصال (اختياري)' : 'Notes or transaction / receipt number (optional)'}</Label>
                      <Input
                        value={settleNotes}
                        onChange={e => setSettleNotes(e.target.value)}
                        placeholder={(isRtl ? 'مثال: رقم تحويل انستاباي #123456، اسم المحول، إلخ...' : 'e.g. InstaPay transfer #123456, sender name, etc...')}
                        className="h-10 text-xs bg-white border-slate-200"
                      />
                    </div>

                    {/* Action Buttons */}
                    <div className="flex items-center justify-between pt-3 border-t border-slate-100 gap-2">
                      <div className="flex items-center gap-2">
                        <Button
                          type="submit"
                          disabled={isSubmittingPayment}
                          className="h-11 px-6 text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-md cursor-pointer flex items-center gap-1.5"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>{isSubmittingPayment ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'تأكيد وحفظ السداد ✅' : 'Confirm & Save Payment ✅')}</span>
                        </Button>

                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => setPaymentModalClinic(null)}
                          className="h-11 px-4 text-xs font-bold text-slate-500 rounded-xl"
                        >
                          {isRtl ? 'إلغاء' : 'Cancel'}
                        </Button>
                      </div>

                      {isFullyPaid && (
                        <button
                          type="button"
                          onClick={handleResetSettlement}
                          disabled={isSubmittingPayment}
                          className="text-[11px] font-bold text-rose-600 hover:text-rose-800 underline cursor-pointer"
                        >
                          {isRtl ? 'إلغاء السداد وتعيين كغير مسدد ⚠️' : 'Cancel payment and mark as unpaid ⚠️'}
                        </button>
                      )}
                    </div>
                  </form>
                )
              })()}
            </DialogContent>
          </Dialog>
        </motion.div>
      )}

      {/* TAB: Packages Management */}
      {activeTab === 'packages' && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="space-y-6 relative overflow-hidden"
        >
          {/* Animated Floating Ambient Background Mesh (خلفية متحركة متدفقة) */}
          <div className="absolute inset-0 overflow-hidden pointer-events-none -z-10">
            <motion.div
              animate={{
                x: [0, 90, -50, 0],
                y: [0, -70, 50, 0],
                scale: [1, 1.25, 0.9, 1],
                opacity: [0.15, 0.35, 0.2, 0.15]
              }}
              transition={{ duration: 15, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute -top-32 -right-32 w-96 h-96 rounded-full bg-gradient-to-br from-cyan-400/30 to-blue-600/30 blur-3xl"
            />
            <motion.div
              animate={{
                x: [0, -80, 60, 0],
                y: [0, 60, -50, 0],
                scale: [1, 1.2, 0.85, 1],
                opacity: [0.12, 0.3, 0.18, 0.12]
              }}
              transition={{ duration: 18, repeat: Infinity, ease: 'easeInOut', delay: 1 }}
              className="absolute top-1/2 -left-32 w-96 h-96 rounded-full bg-gradient-to-tr from-purple-600/30 to-pink-500/25 blur-3xl"
            />
            <motion.div
              animate={{
                x: [0, 70, -60, 0],
                y: [0, -50, 70, 0],
                scale: [0.9, 1.15, 1, 0.9],
                opacity: [0.1, 0.25, 0.15, 0.1]
              }}
              transition={{ duration: 20, repeat: Infinity, ease: 'easeInOut', delay: 2 }}
              className="absolute -bottom-32 right-1/3 w-96 h-96 rounded-full bg-gradient-to-r from-emerald-500/25 to-teal-500/20 blur-3xl"
            />
            <div className="absolute inset-0 bg-[radial-gradient(#3b82f6_1px,transparent_1px)] [background-size:24px_24px] opacity-[0.06] dark:opacity-[0.12]" />
          </div>
          {/* Header & Add Button */}
          <div className="yalla-card p-6 border border-border rounded-3xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
            <div>
              <h2 className="text-xl font-black text-foreground flex items-center gap-2">
                <Package className="w-6 h-6 text-amber-500" />
                {isRtl ? 'التحكم في باقات واشتراكات المنصة' : 'Platform Packages & Subscriptions'}
              </h2>
              <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                {isRtl ? 'أنشئ وعدل باقات الاشتراك مع تحديد الأسعار والعروض (بدل كذا)، وتصنيفها (شهرية / سنوية)، وتحديد عدد الفروع وحدود ردود المساعد الذكي AI. تظهر هذه الباقات تلقائياً للأطباء في لوحة العيادة تحت خانة «ترقية حسابك / الباقات».' : 'Create and edit subscription packages with prices and offers (was/now), categorize them (monthly / annual), and set branch counts and AI assistant reply limits. These packages appear automatically to doctors in the clinic dashboard under “Upgrade your account / Packages”.'}
              </p>
            </div>

            <Button
              onClick={handleOpenNewPackage}
              className="h-11 px-5 text-xs font-black bg-amber-600 hover:bg-amber-700 text-white rounded-xl shadow-md cursor-pointer flex items-center gap-2 shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>{isRtl ? 'إضافة باقة جديدة' : 'Add New Package'}</span>
            </Button>
          </div>

          {/* Master Switch: Toggle Package Visibility in Clinics */}
          <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-slate-900 via-indigo-950 to-[#0A1128] text-white border border-indigo-500/30 shadow-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 backdrop-blur-xl">
            <div className="flex items-center gap-3.5">
              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border transition-all ${
                showPackagesInClinics
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400 shadow-lg shadow-emerald-500/10'
                  : 'bg-rose-500/20 border-rose-500/40 text-rose-400 shadow-lg shadow-rose-500/10'
              }`}>
                {showPackagesInClinics ? <Crown className="w-6 h-6 animate-pulse" /> : <EyeOff className="w-6 h-6" />}
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-black text-white">{isRtl ? 'عرض باقات الاشتراك والترقية في لوحات العيادات' : 'Show subscription and upgrade packages in clinic dashboards'}</h3>
                  <Badge className={showPackagesInClinics ? 'bg-emerald-500 text-white font-black text-[10px] px-2.5 py-0.5' : 'bg-rose-500 text-white font-black text-[10px] px-2.5 py-0.5'}>
                    {showPackagesInClinics ? (isRtl ? 'ظاهرة للأطباء ومفعلة ✓' : 'Visible to doctors and enabled ✓') : (isRtl ? 'مخفية تماماً عن العيادات ✕' : 'Completely hidden from clinics ✕')}
                  </Badge>
                </div>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  {showPackagesInClinics
                    ? (isRtl ? 'الباقات معروضة حالياً للأطباء في الشريط الجانبي وتحت اسم الدكتور داخل لوحة العيادة للترقية الفورية.' : 'Packages are currently shown to doctors in the sidebar and under the doctor\'s name in the clinic dashboard for instant upgrade.')
                    : (isRtl ? 'تم إخفاء خانة الباقات وزر الترقية تماماً من جميع العيادات (لن تظهر أي باقة أو إمكانية ترقية للطبيب).' : 'The packages section and upgrade button are fully hidden from all clinics (no package or upgrade option will appear to doctors).')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0 self-end sm:self-center bg-white/5 border border-white/10 px-4 py-2.5 rounded-2xl">
              <span className="text-xs font-bold text-slate-200">
                {showPackagesInClinics ? (isRtl ? 'إخفاء من العيادات' : 'Hide from clinics') : (isRtl ? 'إظهار للعيادات' : 'Show to clinics')}
              </span>
              <Switch
                checked={showPackagesInClinics}
                onCheckedChange={handleToggleShowPackagesInClinics}
                disabled={isTogglingPackagesVisibility}
                className="data-[state=checked]:bg-emerald-500"
              />
            </div>
          </div>

          {/* Billing Cycle Switcher (شهرياً / 6 شهور / سنوياً) */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-3 bg-gradient-to-r from-slate-100 via-slate-50 to-slate-100 dark:from-slate-900/60 dark:to-slate-800/60 rounded-3xl border border-slate-200/80 dark:border-white/10 shadow-sm">
            <div className="flex items-center gap-1.5 p-1 bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-white/10 shadow-inner w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setActiveBillingCycle('monthly')}
                className={`relative flex-1 sm:flex-initial px-5 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-2 ${
                  activeBillingCycle === 'monthly'
                    ? 'text-teal-900 dark:text-teal-200 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                {activeBillingCycle === 'monthly' && (
                  <motion.div
                    layoutId="ownerCyclePill"
                    className="absolute inset-0 bg-gradient-to-r from-teal-50 to-teal-100 dark:from-teal-950 dark:to-teal-900 border border-teal-300 dark:border-teal-700 rounded-xl -z-10"
                    transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                  />
                )}
                <span>{isRtl ? '🗓️ الدفع الشهري' : '🗓️ Monthly billing'}</span>
                <span className="text-[10px] font-bold text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-900/50 px-2 py-0.5 rounded-full">
                  {isRtl ? 'شهرياً' : 'Monthly'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveBillingCycle('6_months')}
                className={`relative flex-1 sm:flex-initial px-5 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-2 ${
                  activeBillingCycle === '6_months'
                    ? 'text-purple-900 dark:text-purple-200 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                {activeBillingCycle === '6_months' && (
                  <motion.div
                    layoutId="ownerCyclePill"
                    className="absolute inset-0 bg-gradient-to-r from-purple-50 to-purple-100 dark:from-purple-950 dark:to-purple-900 border border-purple-300 dark:border-purple-700 rounded-xl -z-10"
                    transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                  />
                )}
                <span>{isRtl ? '📦 6 شهور' : '📦 6 Months'}</span>
                <span className="text-[10px] font-black text-purple-700 dark:text-purple-300 bg-purple-100 dark:bg-purple-900/60 px-2 py-0.5 rounded-full">
                  {isRtl ? 'وفر 10% 🔥' : 'Save 10% 🔥'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveBillingCycle('yearly')}
                className={`relative flex-1 sm:flex-initial px-5 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-2 ${
                  activeBillingCycle === 'yearly'
                    ? 'text-amber-900 dark:text-amber-200 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                {activeBillingCycle === 'yearly' && (
                  <motion.div
                    layoutId="ownerCyclePill"
                    className="absolute inset-0 bg-gradient-to-r from-amber-50 to-amber-100 dark:from-amber-950 dark:to-amber-900 border border-amber-300 dark:border-amber-700 rounded-xl -z-10"
                    transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                  />
                )}
                <span>{isRtl ? '👑 الدفع السنوي' : '👑 Annual billing'}</span>
                <span className="text-[10px] font-black text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-900/60 px-2 py-0.5 rounded-full">
                  {isRtl ? 'وفر شهرين 🎁' : 'Save 2 months 🎁'}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-white/10 text-[11px] font-bold text-slate-500">
              <span>{isRtl ? 'إجمالي الباقات النشطة:' : 'Total active packages:'}</span>
              <span className="font-mono text-primary font-black text-xs">{packages.length}</span>
            </div>
          </div>

          {/* Packages Grid */}
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {packages.map(pkg => {
              const isPop = pkg.isPopular || pkg.isRecommended
              const monthly = Number(pkg.priceMonthly || pkg.price) || 0
              const sixMonths = Number(pkg.price6Months) || Math.round(monthly * 6 * 0.9)
              const yearly = Number(pkg.priceYearly) || Math.round(monthly * 10)

              // Active selected price & duration label
              const activePrice = activeBillingCycle === 'yearly'
                ? yearly
                : activeBillingCycle === '6_months'
                ? sixMonths
                : monthly

              const cycleLabel = activeBillingCycle === 'yearly'
                ? (isRtl ? 'سنوياً' : 'Annually')
                : activeBillingCycle === '6_months'
                ? (isRtl ? 'لكل 6 شهور' : 'Per 6 months')
                : (isRtl ? 'شهرياً' : 'Monthly')

              const equivalentMonthly = activeBillingCycle === 'yearly'
                ? Math.round(yearly / 12)
                : activeBillingCycle === '6_months'
                ? Math.round(sixMonths / 6)
                : monthly

              return (
                <motion.div
                  key={pkg.id}
                  whileHover={{ y: -8, scale: 1.02 }}
                  transition={{ type: 'spring', stiffness: 350, damping: 25 }}
                  className={`yalla-card relative border rounded-3xl p-6 flex flex-col justify-between transition-all duration-300 ${
                    isPop
                      ? 'border-primary/80 shadow-2xl ring-2 ring-primary/20 bg-gradient-to-b from-white via-white to-blue-50/20 dark:from-slate-900 dark:via-slate-900 dark:to-blue-950/20'
                      : 'border-border shadow-sm hover:shadow-xl bg-card'
                  }`}
                >
                  {/* Top Recommended / Custom Badge */}
                  {Boolean(pkg.badge && pkg.badge.trim()) && (
                    <div className="absolute -top-3.5 right-6 z-10">
                      <span className={`px-3.5 py-1 rounded-full text-[11px] font-black shadow-md flex items-center gap-1.5 ${
                        isPop
                          ? 'bg-gradient-to-r from-amber-500 via-orange-500 to-teal-500 text-white'
                          : 'bg-slate-800 text-white'
                      }`}>
                        {isPop && <Sparkles className="w-3.5 h-3.5 text-amber-200" />}
                        <span>{tDynamic(pkg.badge.trim())}</span>
                      </span>
                    </div>
                  )}

                  <div>
                    {/* Header: Logo, Name, Subtitle */}
                    <div className="flex items-start gap-3 mb-4 pt-1">
                      {renderPackageIcon(pkg, 'md')}
                      <div className="flex-1 overflow-hidden">
                        <h3 className="text-lg font-black text-foreground truncate">
                          {tDynamic(pkg.name)}
                        </h3>
                        {pkg.subtitle && (
                          <p className="text-[11px] text-muted-foreground font-medium leading-tight mt-0.5 line-clamp-2">
                            {tDynamic(pkg.subtitle)}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Main Dynamic Price Display with Motion Flip */}
                    <div className="my-3 p-4 rounded-2xl bg-gradient-to-br from-slate-50 to-slate-100/80 dark:from-slate-800/50 dark:to-slate-900/50 border border-slate-200/80 dark:border-white/10 space-y-1.5 shadow-inner">
                      <div className="flex items-baseline justify-between gap-2" dir={dir}>
                        <AnimatePresence mode="wait">
                          <motion.div
                            key={`${pkg.id}-${activeBillingCycle}`}
                            initial={{ opacity: 0, y: 8, scale: 0.96 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -8, scale: 0.96 }}
                            transition={{ duration: 0.2 }}
                            className="flex items-baseline gap-1.5"
                          >
                            <span className="text-3xl sm:text-4xl font-black text-foreground font-mono tracking-tight drop-shadow-xs">
                              {activePrice.toLocaleString()}
                            </span>
                            <span className="text-xs font-bold text-muted-foreground">{currency} / {cycleLabel}</span>
                          </motion.div>
                        </AnimatePresence>
                        {activeBillingCycle !== 'monthly' && (
                          <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-lg border border-emerald-200 dark:border-emerald-800">
                            {isRtl ? `(يعادل ${equivalentMonthly.toLocaleString()} ج.م/شهرياً)` : `(equals ${equivalentMonthly.toLocaleString()} EGP/month)`}
                          </span>
                        )}
                      </div>

                      {/* 3-Prices Comparative Row on Every Card */}
                      <div className="pt-2.5 mt-1 border-t border-slate-200/60 dark:border-white/5 grid grid-cols-3 gap-1.5 text-center text-[10px]">
                        <div className={`p-1.5 rounded-xl border transition-all ${
                          activeBillingCycle === 'monthly'
                            ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-300 dark:border-teal-700 font-black text-teal-800 dark:text-teal-200'
                            : 'bg-white/60 dark:bg-slate-800/40 border-slate-200/60 dark:border-white/5 text-slate-500'
                        }`}>
                          <span className="block text-[9px] opacity-75 font-bold">{isRtl ? '🗓️ شهري' : '🗓️ Monthly'}</span>
                          <span className="font-mono font-bold">{monthly.toLocaleString()} {currency}</span>
                        </div>
                        <div className={`p-1.5 rounded-xl border transition-all ${
                          activeBillingCycle === '6_months'
                            ? 'bg-purple-50 dark:bg-purple-950/60 border-purple-300 dark:border-purple-700 font-black text-purple-800 dark:text-purple-200'
                            : 'bg-white/60 dark:bg-slate-800/40 border-slate-200/60 dark:border-white/5 text-slate-500'
                        }`}>
                          <span className="block text-[9px] opacity-75 font-bold">{isRtl ? '📦 6 شهور' : '📦 6 Months'}</span>
                          <span className="font-mono font-bold">{sixMonths.toLocaleString()} {currency}</span>
                        </div>
                        <div className={`p-1.5 rounded-xl border transition-all ${
                          activeBillingCycle === 'yearly'
                            ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 font-black text-amber-800 dark:text-amber-200'
                            : 'bg-white/60 dark:bg-slate-800/40 border-slate-200/60 dark:border-white/5 text-slate-500'
                        }`}>
                          <span className="block text-[9px] opacity-75 font-bold">{isRtl ? '👑 سنوي' : '👑 Annual'}</span>
                          <span className="font-mono font-bold">{yearly.toLocaleString()} {currency}</span>
                        </div>
                      </div>
                    </div>

                    {/* AI & Branches Highlights */}
                    <div className="grid grid-cols-2 gap-2 mb-3 p-3 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/60 dark:border-white/5 text-center">
                      <div>
                        <span className="text-[10px] text-muted-foreground block font-bold">{isRtl ? 'المساعد الذكي AI' : 'AI Assistant'}</span>
                        <span className={`text-xs font-black font-mono ${pkg.allowAi === false ? 'text-rose-600' : 'text-purple-700 dark:text-purple-400'}`}>
                          {pkg.allowAi === false ? (isRtl ? '🚫 معطل تماماً' : '🚫 Completely disabled') : `${(pkg.aiResponsesLimit || 100).toLocaleString()} ${isRtl ? 'رد' : 'replies'}`}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-muted-foreground block font-bold">{isRtl ? 'عدد الفروع' : 'Branches'}</span>
                        <span className={`text-xs font-black font-mono ${pkg.allowBranches === false ? 'text-slate-600' : 'text-blue-700 dark:text-blue-400'}`}>
                          {pkg.allowBranches === false ? (isRtl ? 'فرع رئيسي فقط' : 'Main branch only') : `${pkg.maxBranches || 1} ${pkg.maxBranches === 1 ? (isRtl ? 'فرع' : 'branch') : (isRtl ? 'فروع' : 'branches')}`}
                        </span>
                      </div>
                    </div>

                    {/* Feature Gating Pills Status */}
                    <div className="flex flex-wrap gap-1.5 mb-4">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border ${
                        pkg.allowFinance !== false
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                          : 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800 line-through'
                      }`}>
                        {isRtl ? 'الحسابات' : 'Accounts'}
                      </span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border ${
                        pkg.allowDrugs !== false
                          ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                          : 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800 line-through'
                      }`}>
                        {isRtl ? 'الأدوية' : 'Drugs'}
                      </span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border ${
                        pkg.allowPrescriptions !== false
                          ? 'bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800'
                          : 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800 line-through'
                      }`}>
                        {isRtl ? 'الروشتات' : 'Prescriptions'}
                      </span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border ${
                        pkg.allowOnlineBooking !== false
                          ? 'bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800'
                          : 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800 line-through'
                      }`}>
                        {isRtl ? 'الحجز الذاتي' : 'Self-booking'}
                      </span>
                    </div>

                    {/* Features List */}
                    <div className="space-y-2 mb-6">
                      <span className="text-[11px] font-black text-foreground block">{isRtl ? 'مميزات الباقة:' : 'Package features:'}</span>
                      {Array.isArray(pkg.features) && pkg.features.map((feat: string, idx: number) => (
                        <div key={idx} className="flex items-start gap-2 text-xs text-muted-foreground">
                          <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          <span>{tDynamic(feat)}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="pt-4 border-t border-border flex items-center justify-between gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleEditPackage(pkg)}
                      className="flex-1 h-9 rounded-xl text-xs font-bold text-blue-600 border-blue-200 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                    >
                      <Edit className="w-3.5 h-3.5 ml-1" />
                      {isRtl ? 'تعديل الباقة والأسعار' : 'Edit package & prices'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleDeletePackage(pkg.id, pkg.name)}
                      className="h-9 px-3 rounded-xl text-xs font-bold text-rose-500 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </motion.div>
              )
            })}
          </div>

          {/* Add / Edit Package Modal with Full Customization */}
          <Dialog open={isPackageModalOpen} onOpenChange={setIsPackageModalOpen}>
            <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto p-6 sm:p-7 rounded-3xl" dir={dir}>
              <DialogHeader className="text-start">
                <DialogTitle className="text-lg font-black text-[#182230] flex items-center gap-2">
                  <Package className="w-5 h-5 text-amber-600" />
                  <span>{editingPackageId ? (isRtl ? 'تخصيص وتعديل بيانات الباقة' : 'Customize Package Details') : (isRtl ? 'إنشاء وتخصيص باقة جديدة' : 'Create & Customize New Package')}</span>
                </DialogTitle>
                <DialogDescription className="text-xs text-slate-400">
                  {isRtl ? 'تحكم كامل في لوجو الباقة، الألوان، تمييز الباقة الموصى بها (Recommended)، والاسم والوصف والمميزات.' : 'Full control over the package logo, colors, recommended highlight, name, description and features.'}
                </DialogDescription>
              </DialogHeader>

              <form onSubmit={handleSavePackage} className="space-y-6 pt-3">
                {/* 1. Basic Names & Tagline */}
                <div className="space-y-3 p-4 rounded-2xl bg-slate-50 border border-slate-200">
                  <h4 className="text-xs font-black text-slate-800 flex items-center gap-2">
                    <Edit className="w-4 h-4 text-blue-600" />
                    <span>{isRtl ? 'الأسماء والوصف الترويجي للباقة' : 'Package Names & Promo Description'}</span>
                  </h4>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold text-slate-700">{isRtl ? 'اسم الباقة الأساسي *' : 'Main package name *'}</Label>
                      <Input
                        value={pkgName}
                        onChange={e => setPkgName(e.target.value)}
                        placeholder={(isRtl ? 'مثل: الباقة الاحترافية (Pro)' : 'e.g. Professional Plan (Pro)')}
                        required
                        className="h-10 text-xs rounded-xl bg-white"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold text-slate-700">{isRtl ? 'الوصف أو الشعار الترويجي (Subtitle)' : 'Description or promo tagline (Subtitle)'}</Label>
                      <Input
                        value={pkgSubtitle}
                        onChange={e => setPkgSubtitle(e.target.value)}
                        placeholder={(isRtl ? 'مثل: الخيار الأكثر ترشيحاً لعيادات النخبة والمراكز الطبية' : 'e.g. The top recommended choice for leading clinics and medical centers')}
                        className="h-10 text-xs rounded-xl bg-white"
                      />
                    </div>
                  </div>
                </div>

                {/* 2. Logo & Visual Identity */}
                <div className="space-y-3 p-4 rounded-2xl bg-slate-50 border border-slate-200">
                  <h4 className="text-xs font-black text-slate-800 flex items-center gap-2">
                    <Crown className="w-4 h-4 text-amber-500" />
                    <span>{isRtl ? 'تخصيص لوجو وهوية الباقة' : 'Package Logo & Identity'}</span>
                  </h4>

                  {/* Logo Upload or URL */}
                  <div className="grid sm:grid-cols-2 gap-3 items-center">
                    <div className="space-y-2">
                      <Label className="text-xs font-bold text-slate-700">{isRtl ? 'رفع لوجو مخصص (صورة)' : 'Upload a custom logo (image)'}</Label>
                      <div className="flex items-center gap-2">
                        <label className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#E5EAF0] hover:bg-slate-100 cursor-pointer text-xs font-bold text-slate-700 transition-colors shadow-2xs">
                          <Upload className="w-4 h-4 text-[#087CF4]" />
                          <span>{isRtl ? 'رفع لوجو صورة' : 'Upload logo image'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={handlePackageLogoUpload}
                            className="hidden"
                          />
                        </label>
                        {pkgLogoUrl && (
                          <button
                            type="button"
                            onClick={() => setPkgLogoUrl('')}
                            className="text-[11px] font-bold text-rose-500 hover:text-rose-700 cursor-pointer"
                          >
                            {isRtl ? 'إزالة اللوجو' : 'Remove logo'}
                          </button>
                        )}
                      </div>
                      <Input
                        value={pkgLogoUrl}
                        onChange={e => setPkgLogoUrl(e.target.value)}
                        placeholder={(isRtl ? 'أو الصق رابط صورة اللوجو (https://...)' : 'Or paste the logo image URL (https://...)')}
                        dir="ltr"
                        className="h-9 text-xs rounded-xl bg-white font-mono text-start"
                      />
                    </div>

                    {/* Live Preview Box */}
                    <div className="p-3 rounded-2xl bg-white border border-slate-200 flex items-center gap-3">
                      {renderPackageIcon({ logoUrl: pkgLogoUrl, icon: pkgIcon, color: pkgColor, name: pkgName }, 'lg')}
                      <div className="overflow-hidden">
                        <span className="text-[10px] text-slate-400 block font-bold">{isRtl ? 'معاينة هوية الباقة:' : 'Package identity preview:'}</span>
                        <h5 className="font-black text-sm text-[#182230] truncate">{pkgName || (isRtl ? 'اسم الباقة' : 'Package name')}</h5>
                        <span className="text-[10px] font-mono font-bold" style={{ color: pkgColor }}>
                          {pkgColor}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Icon Selector (used when no custom logo is uploaded) */}
                  <div className="space-y-2 pt-2 border-t border-slate-200">
                    <Label className="text-xs font-bold text-slate-700 block">
                      {isRtl ? 'أو اختر أيقونة الباقة (عند عدم رفع صورة):' : 'Or choose a package icon (when no image is uploaded):'}
                    </Label>
                    <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
                      {AVAILABLE_PACKAGE_ICONS.map(ic => {
                        const Icon = ic.Icon
                        const isSelected = pkgIcon === ic.id
                        return (
                          <button
                            key={ic.id}
                            type="button"
                            onClick={() => setPkgIcon(ic.id)}
                            className={`p-2 rounded-xl border flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-white border-[#087CF4] ring-2 ring-[#087CF4]/20 shadow-xs'
                                : 'bg-white/60 border-slate-200 hover:bg-white text-slate-600'
                            }`}
                            title={ic.label}
                          >
                            <Icon className={`w-4 h-4 ${isSelected ? 'text-[#087CF4]' : 'text-slate-500'}`} />
                            <span className="text-[9px] font-medium truncate max-w-[45px]">{ic.label}</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {/* Theme Color Selector */}
                  <div className="space-y-2 pt-2 border-t border-slate-200">
                    <Label className="text-xs font-bold text-slate-700 block">
                      {isRtl ? 'لون ثيم الباقة (Theme Color):' : 'Package theme color:'}
                    </Label>
                    <div className="flex flex-wrap items-center gap-2">
                      {PACKAGE_THEME_COLORS.map(c => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setPkgColor(c.value)}
                          className={`w-7 h-7 rounded-xl transition-all cursor-pointer flex items-center justify-center border ${
                            pkgColor === c.value ? 'ring-2 ring-offset-2 ring-slate-400 scale-110 shadow-xs' : 'hover:scale-105'
                          }`}
                          style={{ backgroundColor: c.value }}
                          title={c.label}
                        >
                          {pkgColor === c.value && <Check className="w-3.5 h-3.5 text-white" />}
                        </button>
                      ))}
                      <div className="flex items-center gap-1.5 mr-auto">
                        <input
                          type="color"
                          value={pkgColor}
                          onChange={e => setPkgColor(e.target.value)}
                          className="w-7 h-7 rounded-lg cursor-pointer border border-slate-200 p-0.5 bg-white"
                        />
                        <span className="text-xs font-mono font-bold text-slate-600" dir="ltr">{pkgColor}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3. Badge Text & Recommendation Customization */}
                <div className="space-y-4 p-4 rounded-2xl bg-amber-50/50 border border-amber-200">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                        <Sparkles className="w-4 h-4 text-amber-500" />
                        <span>{isRtl ? 'تمييز الباقة بإطار متوهج (Recommended Card)' : 'Highlight package with a glowing frame (Recommended Card)'}</span>
                      </h4>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {isRtl ? 'تفعيل هذا الخيار يمنح كارت الباقة إطاراً متوهجاً ولوناً بارزاً لجذب انتباه الطبيب' : 'Enabling this gives the package card a glowing frame and a standout color to catch the doctor\'s attention'}
                      </p>
                    </div>
                    <Switch checked={pkgIsPopular} onCheckedChange={setPkgIsPopular} />
                  </div>

                  {/* Badge Text Input & Presets - Always Visible and Controllable */}
                  <div className="space-y-2 pt-3 border-t border-amber-200/80">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                        <Tag className="w-3.5 h-3.5 text-amber-600" />
                        <span>{isRtl ? 'نص الشارة المعروضة أعلى الكارت (Badge Text):' : 'Badge text shown above the card:'}</span>
                      </Label>
                      {pkgBadge && (
                        <button
                          type="button"
                          onClick={() => setPkgBadge('')}
                          className="text-[11px] font-bold text-rose-600 hover:text-rose-800 cursor-pointer"
                        >
                          {isRtl ? 'إزالة الشارة نهائياً (فارغ) ✕' : 'Remove badge (empty) ✕'}
                        </button>
                      )}
                    </div>

                    <Input
                      value={pkgBadge}
                      onChange={e => setPkgBadge(e.target.value)}
                      placeholder={(isRtl ? 'اكتب هنا نص الشارة (مثل: الأكثر طلباً وموصى بها 🔥) أو اتركه فارغاً' : 'Type the badge text here (e.g. Most Popular & Recommended 🔥) or leave it empty')}
                      className="h-10 text-xs rounded-xl bg-white font-bold"
                    />

                    {/* Quick Preset Badges */}
                    <div className="space-y-1 pt-1">
                      <span className="text-[10px] font-bold text-slate-500 block">{isRtl ? 'نماذج ونصوص مقترحة للشارة (اضغط للاختيار السريع):' : 'Suggested badge texts (click to pick):'}</span>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          'الأكثر طلباً وموصى بها 🔥',
                          'الخيار الأفضل 💎',
                          'الأكثر توفيراً 🌟',
                          'عرض خاص ومحدود ⚡',
                          'باقة العيادات الفردية 🩺',
                          'المراكز الطبية الكبرى 🏥',
                          'الباقة الشاملة VIP 👑'
                        ].map((txt, bIdx) => (
                          <button
                            key={bIdx}
                            type="button"
                            onClick={() => setPkgBadge(txt)}
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer border ${
                              pkgBadge === txt
                                ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                                : 'bg-white hover:bg-amber-100 text-slate-700 border-amber-200'
                            }`}
                          >
                            {tDynamic(txt)}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 4. Three-Price Architecture (شهري، 6 شهور، سنوي) */}
                <div className="space-y-4 p-4 rounded-2xl bg-gradient-to-br from-slate-50 to-blue-50/30 border border-slate-200">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
                    <div>
                      <h4 className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                        <Tag className="w-4 h-4 text-emerald-600" />
                        <span>{isRtl ? 'هيكلة أسعار الباقة (3 أسعار: شهري، 6 شهور، سنوي)' : 'Package Pricing (3 prices: monthly, 6 months, annual)'}</span>
                      </h4>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {isRtl ? 'تحدد هنا الأسعار الثلاثة المباشرة للباقة دون الحاجة لإنشاء باقات منفصلة لكل فترة' : 'Set the package\'s three direct prices here, without creating separate packages for each period'}
                      </p>
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const m = Number(pkgPriceMonthly) || 0
                        if (m > 0) {
                          setPkgPrice6Months(Math.round(m * 6 * 0.9))
                          setPkgPriceYearly(Math.round(m * 10))
                          toast.success((isRtl ? 'تم احتساب أسعار الـ 6 شهور والسنوي تلقائياً بنجاح!' : '6-month and annual prices calculated automatically!'))
                        } else {
                          toast.error((isRtl ? 'يرجى إدخال السعر الشهري أولاً' : 'Please enter the monthly price first'))
                        }
                      }}
                      className="h-8 px-3 rounded-xl text-[11px] font-bold text-blue-700 bg-white border-blue-200 hover:bg-blue-50 cursor-pointer flex items-center gap-1.5 shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-blue-500" />
                      <span>{isRtl ? 'احتساب تلقائي للـ 6 شهور والسنوي' : 'Auto-calculate 6-month and annual prices'}</span>
                    </Button>
                  </div>

                  {/* 3 Price Fields */}
                  <div className="grid sm:grid-cols-3 gap-3">
                    {/* Monthly Price */}
                    <div className="space-y-1.5 p-3 rounded-xl bg-white border border-teal-200 shadow-2xs">
                      <Label className="text-xs font-black text-teal-800 flex items-center justify-between">
                        <span>{isRtl ? '🗓️ سعر الاشتراك الشهري (ج.م) *' : '🗓️ Monthly price (EGP) *'}</span>
                      </Label>
                      <Input
                        type="number"
                        min="0"
                        value={pkgPriceMonthly}
                        onChange={e => {
                          setPkgPriceMonthly(e.target.value)
                          setPkgPrice(e.target.value)
                        }}
                        required
                        placeholder={(isRtl ? 'مثال: 600' : 'e.g. 600')}
                        className="h-10 text-xs font-mono font-bold rounded-xl bg-slate-50"
                      />
                      <span className="text-[10px] text-teal-600 font-medium block">{isRtl ? 'لكل شهر' : 'per month'}</span>
                    </div>

                    {/* 6 Months Price */}
                    <div className="space-y-1.5 p-3 rounded-xl bg-white border border-purple-200 shadow-2xs">
                      <Label className="text-xs font-black text-purple-800 flex items-center justify-between">
                        <span>{isRtl ? '📦 سعر الـ 6 شهور (ج.م) *' : '📦 6-month price (EGP) *'}</span>
                      </Label>
                      <Input
                        type="number"
                        min="0"
                        value={pkgPrice6Months}
                        onChange={e => setPkgPrice6Months(e.target.value)}
                        required
                        placeholder={(isRtl ? 'مثال: 3240' : 'e.g. 3240')}
                        className="h-10 text-xs font-mono font-bold rounded-xl bg-slate-50"
                      />
                      <span className="text-[10px] text-purple-600 font-medium block">
                        {isRtl ? 'وفر 10% (يعادل' : 'Save 10% (equals'} {(Number(pkgPrice6Months) > 0 ? (Number(pkgPrice6Months) / 6).toFixed(0) : 0)} {isRtl ? 'ج.م/شهر)' : 'EGP/month)'}
                      </span>
                    </div>

                    {/* Yearly Price */}
                    <div className="space-y-1.5 p-3 rounded-xl bg-white border border-amber-200 shadow-2xs">
                      <Label className="text-xs font-black text-amber-800 flex items-center justify-between">
                        <span>{isRtl ? '👑 سعر الاشتراك السنوي (ج.م) *' : '👑 Annual price (EGP) *'}</span>
                      </Label>
                      <Input
                        type="number"
                        min="0"
                        value={pkgPriceYearly}
                        onChange={e => setPkgPriceYearly(e.target.value)}
                        required
                        placeholder={(isRtl ? 'مثال: 5760' : 'e.g. 5760')}
                        className="h-10 text-xs font-mono font-bold rounded-xl bg-slate-50"
                      />
                      <span className="text-[10px] text-amber-600 font-medium block">
                        {isRtl ? 'وفر شهرين (يعادل' : 'Save 2 months (equals'} {(Number(pkgPriceYearly) > 0 ? (Number(pkgPriceYearly) / 12).toFixed(0) : 0)} {isRtl ? 'ج.م/شهر)' : 'EGP/month)'}
                      </span>
                    </div>
                  </div>

                  {/* Limits: AI responses & Max branches */}
                  <div className="grid sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold text-slate-700">{isRtl ? 'حد ردود AI شهرياً' : 'Monthly AI reply limit'}</Label>
                      <Input
                        type="number"
                        min="0"
                        value={pkgAiLimit}
                        onChange={e => setPkgAiLimit(e.target.value)}
                        className="h-10 text-xs font-mono font-bold rounded-xl bg-white"
                        placeholder="100"
                      />
                      <span className="text-[10px] text-slate-400">{isRtl ? 'عدد رسائل واستشارات الذكاء الاصطناعي المتاحة' : 'Number of AI messages and consultations available'}</span>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold text-slate-700">{isRtl ? 'الحد الأقصى للفروع' : 'Maximum branches'}</Label>
                      <Input
                        type="number"
                        min="1"
                        max="50"
                        value={pkgMaxBranches}
                        onChange={e => setPkgMaxBranches(e.target.value)}
                        className="h-10 text-xs font-mono font-bold rounded-xl bg-white"
                        placeholder="1"
                      />
                      <span className="text-[10px] text-slate-400">{isRtl ? 'كم فرع طبي مسموح للعيادة بإنشائه' : 'How many branches the clinic may create'}</span>
                    </div>
                  </div>
                </div>

                {/* 5. Granular Feature Locks / Permissions */}
                <div className="space-y-3 p-4 rounded-2xl bg-amber-50/40 border border-amber-200">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-amber-600" />
                        <span>{isRtl ? 'التحكم في تفعيل وقفل ميزات المنصة (Feature Permissions)' : 'Platform Feature Permissions'}</span>
                      </h4>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {isRtl ? 'أي ميزة يتم إغلاقها هنا تُقفل تماماً على الطبيب وتختفي من القائمة وتُمنع من الفتح' : 'Any feature locked here is fully locked for the doctor, hidden from the menu and blocked from opening'}
                      </p>
                    </div>
                    <Badge variant="outline" className="text-[10px] font-bold text-amber-700 bg-white border-amber-300">
                      {isRtl ? 'تحكم كامل للمالك' : 'Full owner control'}
                    </Badge>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-2.5 pt-2">
                    {/* 1. Finance */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                          <Receipt className="w-4 h-4" />
                        </div>
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">
                            {isRtl ? 'الحسابات والتقارير المالية' : 'Accounts & Financial Reports'}
                          </Label>
                          <span className="text-[10px] text-slate-400 block">{isRtl ? 'المصروفات والإيرادات وأرباح العيادة' : 'Clinic expenses, revenue and profit'}</span>
                        </div>
                      </div>
                      <Switch checked={pkgAllowFinance} onCheckedChange={val => handleTogglePackageFeature('finance', val)} />
                    </div>

                    {/* 2. Drugs */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                          <Pill className="w-4 h-4" />
                        </div>
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">
                            {isRtl ? 'دليل وأسعار الأدوية' : 'Drug Directory & Prices'}
                          </Label>
                          <span className="text-[10px] text-slate-400 block">{isRtl ? 'البحث في الأدوية والأسعار اليومية والبدائل' : 'Search medicines, daily prices and alternatives'}</span>
                        </div>
                      </div>
                      <Switch checked={pkgAllowDrugs} onCheckedChange={val => handleTogglePackageFeature('drugs', val)} />
                    </div>

                    {/* 3. Prescriptions */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-600 flex items-center justify-center shrink-0">
                          <FileSignature className="w-4 h-4" />
                        </div>
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">
                            {isRtl ? 'الروشتات الطبية الذكية' : 'Smart Prescriptions'}
                          </Label>
                          <span className="text-[10px] text-slate-400 block">{isRtl ? 'تحرير وطباعة ومشاركة الروشتة للمريض' : 'Write, print and share prescriptions with patients'}</span>
                        </div>
                      </div>
                      <Switch checked={pkgAllowPrescriptions} onCheckedChange={val => handleTogglePackageFeature('prescriptions', val)} />
                    </div>

                    {/* 4. Custom Template */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                          <Sparkles className="w-4 h-4" />
                        </div>
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">
                            {isRtl ? 'تصميم وقالب روشتة مخصص' : 'Custom Prescription Template'}
                          </Label>
                          <span className="text-[10px] text-slate-400 block">{isRtl ? 'رفع تصميم مخصص للروشتة خاص بالعيادة' : 'Upload a clinic-specific prescription design'}</span>
                        </div>
                      </div>
                      <Switch checked={pkgAllowCustomTemplate} onCheckedChange={val => handleTogglePackageFeature('customTemplate', val)} />
                    </div>

                    {/* 5. Doctor Branding */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                          <Eye className="w-4 h-4" />
                        </div>
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">
                            {isRtl ? 'تعديل هوية العيادة والألوان' : 'Edit Clinic Branding & Colors'}
                          </Label>
                          <span className="text-[10px] text-slate-400 block">{isRtl ? 'سماح الطبيب بتغيير الشعار والألوان بنفسه' : 'Let the doctor change the logo and colors'}</span>
                        </div>
                      </div>
                      <Switch checked={pkgAllowBranding} onCheckedChange={val => handleTogglePackageFeature('branding', val)} />
                    </div>

                    {/* 6. Patient Alerts */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                          <Bell className="w-4 h-4" />
                        </div>
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">
                            {isRtl ? 'تنبيهات المرضى وواتساب' : 'Patient Alerts & WhatsApp'}
                          </Label>
                          <span className="text-[10px] text-slate-400 block">{isRtl ? 'إرسال رسائل تذكير الدور والمواعيد تلقائياً' : 'Send queue and appointment reminders automatically'}</span>
                        </div>
                      </div>
                      <Switch checked={pkgAllowPatientAlerts} onCheckedChange={val => handleTogglePackageFeature('patientAlerts', val)} />
                    </div>

                    {/* 7. AI Chatbot */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                          <Bot className="w-4 h-4" />
                        </div>
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">
                            {isRtl ? 'المساعد الذكي (AI Chatbot)' : 'AI Assistant (AI Chatbot)'}
                          </Label>
                          <span className="text-[10px] text-slate-400 block">{isRtl ? 'الشات بوت الطبي الذكي وتدريبه للعيادة' : 'The clinic\'s smart medical chatbot and its training'}</span>
                        </div>
                      </div>
                      <Switch checked={pkgAllowAi} onCheckedChange={val => handleTogglePackageFeature('ai', val)} />
                    </div>

                    {/* 8. Branches */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg bg-cyan-50 text-cyan-600 flex items-center justify-center shrink-0">
                          <Building2 className="w-4 h-4" />
                        </div>
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">
                            {isRtl ? 'إدارة الفروع المتعددة' : 'Multi-Branch Management'}
                          </Label>
                          <span className="text-[10px] text-slate-400 block">{isRtl ? 'إمكانية فتح أكثر من فرع طبي للعيادة' : 'Allow the clinic to open more than one branch'}</span>
                        </div>
                      </div>
                      <Switch checked={pkgAllowBranches} onCheckedChange={val => handleTogglePackageFeature('branches', val)} />
                    </div>

                    {/* 9. Online Booking */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between sm:col-span-2">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                          <Calendar className="w-4 h-4" />
                        </div>
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">
                            {isRtl ? 'بوابة الحجز الذاتي للمرضى وتتبع الدور' : 'Patient Self-Booking Portal & Queue Tracking'}
                          </Label>
                          <span className="text-[10px] text-slate-400 block">{isRtl ? 'تفعيل رابط الحجز الإلكتروني للمرضى وتتبع الطابور الحي' : 'Enable the online booking link and live queue tracking for patients'}</span>
                        </div>
                      </div>
                      <Switch checked={pkgAllowOnlineBooking} onCheckedChange={val => handleTogglePackageFeature('onlineBooking', val)} />
                    </div>

                    {/* 10. Smart TV Screen */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between sm:col-span-2">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                          <Tv className="w-4 h-4" />
                        </div>
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">
                            {isRtl ? 'شاشة التلفزيون الذكية والنداء الصوتي (Smart TV)' : 'Smart TV Screen & Voice Calling'}
                          </Label>
                          <span className="text-[10px] text-slate-400 block">{isRtl ? 'شاشة الانتظار للعيادة مع النداء الصوتي والشريط الإخباري' : 'Clinic waiting screen with voice calls and news ticker'}</span>
                        </div>
                      </div>
                      <Switch checked={pkgAllowTvScreen} onCheckedChange={val => handleTogglePackageFeature('tvScreen', val)} />
                    </div>

                    {/* Analytics */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between sm:col-span-2">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg bg-cyan-50 text-cyan-600 flex items-center justify-center shrink-0">
                          <BarChart3 className="w-4 h-4" />
                        </div>
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">
                            {isRtl ? 'التحليلات والإحصائيات وتوزيع المرضى (Analytics)' : 'Analytics & Patient Distribution'}
                          </Label>
                          <span className="text-[10px] text-slate-400 block">{isRtl ? 'رسوم بيانية، مؤشرات الأداء، وخريطة التوزيع الجغرافي للمرضى' : 'Charts, KPIs and the patient geography map'}</span>
                        </div>
                      </div>
                      <Switch checked={pkgAllowAnalytics} onCheckedChange={val => handleTogglePackageFeature('analytics', val)} />
                    </div>
                  </div>
                </div>

                {/* 6. Features Bullet Points Customization */}
                <div className="space-y-3 p-4 rounded-2xl bg-slate-50 border border-slate-200">
                  <h4 className="text-xs font-black text-slate-800 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>{isRtl ? 'تخصيص نصوص مميزات الباقة' : 'Customize Package Feature Texts'}</span>
                  </h4>

                  {/* Add New Feature Item Field */}
                  <div className="flex items-center gap-2">
                    <Input
                      value={pkgNewFeatureInput}
                      onChange={e => setPkgNewFeatureInput(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          handleAddFeatureItem()
                        }
                      }}
                      placeholder={(isRtl ? 'اكتب ميزة جديدة واضغط إضافة (مثل: إرسال تنبيهات تلقائية للمرضى)' : 'Type a new feature and click Add (e.g. Automatic patient reminders)')}
                      className="h-10 text-xs rounded-xl bg-white flex-1"
                    />
                    <Button
                      type="button"
                      onClick={handleAddFeatureItem}
                      className="h-10 px-4 text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-xs shrink-0 cursor-pointer"
                    >
                      <Plus className="w-4 h-4 ml-1" />
                      {isRtl ? 'إضافة ميزة' : 'Add feature'}
                    </Button>
                  </div>

                  {/* Features Chips / Items List */}
                  {pkgFeatures && (
                    <div className="flex flex-wrap gap-2 pt-2">
                      {pkgFeatures.split('\n').filter(f => f.trim()).map((feat, fIdx) => (
                        <span
                          key={fIdx}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 shadow-2xs"
                        >
                          <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>{feat}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveFeatureItem(fIdx)}
                            className="text-slate-400 hover:text-rose-500 rounded-full p-0.5 transition-colors cursor-pointer"
                            title={(isRtl ? 'حذف هذه الميزة' : 'Delete this feature')}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Direct Multi-line Textarea for Bulk Editing */}
                  <div className="space-y-1.5 pt-2 border-t border-slate-200">
                    <Label className="text-[11px] font-bold text-slate-500">
                      {isRtl ? 'أو تعديل قائمة المميزات مباشرة (سطر واحد لكل ميزة للنسخ واللصق السريع):' : 'Or edit the feature list directly (one feature per line for quick copy and paste):'}
                    </Label>
                    <textarea
                      value={pkgFeatures}
                      onChange={e => setPkgFeatures(e.target.value)}
                      rows={4}
                      placeholder={isRtl ? 'روشتات ذكية غير محدودة\nتنبيهات للمرضى قبل الكشف\nتصدير إكسيل متقدم' : 'Unlimited smart prescriptions\nPatient reminders before visits\nAdvanced Excel export'}
                      className="w-full text-xs rounded-xl border border-slate-200 p-2.5 bg-white focus:outline-none focus:ring-2 focus:ring-[#087CF4]/20 focus:border-[#087CF4]"
                    />
                  </div>
                </div>

                {/* Submit Actions */}
                <div className="flex items-center gap-2 pt-3 border-t border-slate-200">
                  <Button
                    type="submit"
                    className="flex-1 h-12 text-xs font-black bg-amber-600 hover:bg-amber-700 text-white rounded-xl shadow-md cursor-pointer"
                  >
                    {editingPackageId ? (isRtl ? 'حفظ كافة تعديلات الباقة' : 'Save All Package Changes') : (isRtl ? 'إنشاء وحفظ الباقة في المنصة' : 'Create & Save Package')}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsPackageModalOpen(false)}
                    className="h-12 px-6 text-xs font-bold rounded-xl"
                  >
                    {isRtl ? 'إلغاء' : 'Cancel'}
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>
        </motion.div>
      )}

      {/* 5. TAB 2: Add or Edit Clinic Form */}
      {activeTab === 'add' && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="space-y-6"
        >
          <div className="yalla-card border border-border rounded-3xl p-5 sm:p-7 shadow-md">
            
            <div className="flex items-center justify-between pb-5 border-b border-border mb-6">
              <div>
                <h2 className="text-xl font-black text-foreground flex items-center gap-2">
                  {editingId ? <Edit className="w-5 h-5 text-primary" /> : <Building className="w-5 h-5 text-primary" />}
                  {editingId ? (isRtl ? 'تعديل بيانات العيادة وإعداداتها' : 'Edit Clinic Details & Settings') : (isRtl ? 'إضافة وتكوين عيادة طبية جديدة' : 'Add & Configure a New Clinic')}
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {isRtl ? 'محرر العيادة: الهوية، الصلاحيات، المحتوى، الباقات، والفروع — مع معاينة مباشرة للتعديلات قبل الحفظ' : 'Clinic editor: identity, permissions, content, packages and branches, with a live preview before saving'}
                </p>
              </div>

              {editingId && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={cancelEdit}
                  className="rounded-xl text-xs font-bold"
                >
                  {isRtl ? 'إلغاء التعديل' : 'Cancel editing'}
                </Button>
              )}
            </div>

            <div className="mb-6">
              <div className="flex flex-wrap items-stretch gap-2 p-2 rounded-2xl bg-muted/50 border border-border">
                {(
                  [
                    { id: 'basic', step: 1, label: (isRtl ? 'بيانات العيادة' : 'Clinic Details'), icon: Building, done: Boolean(clinicName && doctorName && slug) },
                    { id: 'branches', step: 2, label: (isRtl ? 'الفروع والمواعيد' : 'Branches & Hours'), icon: Building2, done: Boolean(branchesEnabled) },
                    { id: 'services', step: 3, label: (isRtl ? 'الخدمات والأسعار' : 'Services & Prices'), icon: Crown, done: Boolean(packageName) },
                    { id: 'design', step: 4, label: (isRtl ? 'تصميم صفحة الحجز' : 'Booking Page Design'), icon: Palette, done: Boolean(primaryColor) },
                    { id: 'permissions', step: 5, label: (isRtl ? 'المميزات والصلاحيات' : 'Features & Permissions'), icon: ShieldCheck, done: true },
                    { id: 'prescription', step: 6, label: (isRtl ? 'إعدادات الروشتة' : 'Prescription Settings'), icon: FileSignature, done: Boolean(prescriptionTemplateUrl || specialty) },
                    { id: 'review', step: 7, label: (isRtl ? 'المراجعة والحفظ' : 'Review & Save'), icon: CheckCircle2, done: false },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon
                  const active = clinicEditorStep === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setClinicEditorStep(item.id)}
                      className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer min-w-fit flex-1 sm:flex-initial justify-center sm:justify-start ${
                        active
                          ? 'bg-primary text-white shadow-sm ring-2 ring-primary/20'
                          : 'bg-card text-foreground/80 hover:text-foreground hover:bg-card/80 border border-border/60'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black shrink-0 ${
                          active
                            ? 'bg-white/20 text-white'
                            : item.done
                            ? 'bg-emerald-500/15 text-emerald-600'
                            : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {item.step}
                      </span>
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="leading-snug text-center sm:text-right">{item.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(360px,440px)] gap-6 items-start">
            <form onSubmit={handleAddOrUpdateClinic} className="space-y-8 min-w-0">
              {!editingId && allTrialRequests.filter(r => r.status !== 'clinic_created' && r.status !== 'rejected').length > 0 && (
                <div className="p-4 rounded-2xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-sky-800 dark:text-sky-300 flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-sky-600" />
                      {isRtl ? 'استيراد وتعبئة البيانات من طلب عيادة مسجل:' : 'Import and fill data from a registered clinic request:'}
                    </span>
                    {selectedRequestIdForCreation && (
                      <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-full border border-emerald-200">
                        {isRtl ? '✓ تم ربط بيانات الطلب بنجاح' : '✓ Request data linked'}
                      </span>
                    )}
                  </div>
                  <select
                    onChange={(e) => {
                      const req = allTrialRequests.find(r => r.id === e.target.value)
                      if (req) handleCreateClinicFromRequest(req)
                    }}
                    value={selectedRequestIdForCreation || ''}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200 font-bold"
                  >
                    <option value="">{isRtl ? '-- اختر طلباً مسجلاً لتعبئة البيانات تلقائياً --' : '-- Choose a registered request to fill the data automatically --'}</option>
                    {allTrialRequests.filter(r => r.status !== 'clinic_created' && r.status !== 'rejected').map(r => (
                      <option key={r.id} value={r.id}>
                        {r.requestNumber || r.id} — {doctorDisplayName(r.doctorName, isRtl)} ({r.clinicName} - {r.specialty || (isRtl ? 'تخصص عام' : 'General specialty')})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              
              {/* Section 1: Basic Info */}
              <div className={clinicEditorStep === 'basic' || clinicEditorStep === 'review' ? 'space-y-3' : 'hidden'}>
                <h3 className="text-xs font-black text-slate-700 flex items-center gap-2">
                  <Building className="w-4 h-4 text-[#087CF4]" />
                  {isRtl ? 'البيانات الأساسية للعيادة' : 'Clinic Basic Details'}
                </h3>
                <div className="grid md:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold text-slate-600">{isRtl ? 'اسم الطبيب المعالج *' : 'Treating doctor\'s name *'}</Label>
                    <Input
                      value={doctorName}
                      onChange={e => setDoctorName(e.target.value)}
                      required
                      placeholder={isRtl ? 'د. أحمد محمد' : 'Dr. Ahmed Mohamed'}
                      className="h-10 text-xs rounded-xl"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold text-slate-600">{isRtl ? 'اسم العيادة *' : 'Clinic name *'}</Label>
                    <Input
                      value={clinicName}
                      onChange={e => setClinicName(e.target.value)}
                      required
                      placeholder={(isRtl ? 'عيادة الشفاء التخصصية' : 'e.g. Al Shifa Specialty Clinic')}
                      className="h-10 text-xs rounded-xl"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold text-slate-600 flex items-center justify-between">
                      <span>{isRtl ? 'رابط العيادة الخاص (Subdomain) *' : 'Clinic subdomain link *'}</span>
                      <span className="text-[10px] text-[#087CF4] font-mono" dir="ltr">.yalla-clinic.com</span>
                    </Label>
                    <div className="flex items-center rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs focus-within:border-[#087CF4] focus-within:ring-2 focus-within:ring-[#087CF4]/20" dir="ltr">
                      <span className="px-2.5 text-xs text-slate-400 select-none bg-slate-50 border-r border-slate-200 py-2">
                        https://
                      </span>
                      <Input
                        value={slug}
                        onChange={e => setSlug(e.target.value.toLowerCase().trim().replace(/[^a-z0-9-]/g, ''))}
                        required
                        placeholder={(isRtl ? 'اسم-الدكتور' : 'doctor-name')}
                        className="h-10 text-xs font-mono font-bold text-slate-800 border-none shadow-none focus-visible:ring-0 px-2"
                        disabled={!!editingId}
                      />
                      <span className="px-2.5 text-xs font-bold text-[#087CF4] select-none bg-[#087CF4]/10 border-l border-[#087CF4]/20 py-2">
                        .yalla-clinic.com
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-400 font-sans">
                      {isRtl ? 'الرابط المباشر للعيادة:' : 'Clinic direct link:'} <strong className="text-[#087CF4] font-mono" dir="ltr">https://{slug || (isRtl ? 'اسم-الدكتور' : 'doctor-name')}.yalla-clinic.com</strong>
                    </p>
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <MediaUploader
                      label={(isRtl ? 'صورة الطبيب (Hero Image) — الحد الأقصى 2 ميجابايت' : 'Doctor photo (Hero Image), max 2 MB')}
                      value={heroImage}
                      onChange={setHeroImage}
                      folder="hero"
                    />
                  </div>
                </div>
              </div>

              {/* Section 2: Contact Info */}
              <div className={clinicEditorStep === 'basic' || clinicEditorStep === 'review' ? 'space-y-3' : 'hidden'}>
                <h3 className="text-xs font-black text-slate-700 flex items-center gap-2">
                  <Phone className="w-4 h-4 text-[#087CF4]" />
                  {isRtl ? 'أرقام التواصل وموقع العيادة' : 'Contact Numbers & Clinic Location'}
                </h3>
                <div className="grid md:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold text-slate-600">{isRtl ? 'رقم تليفون الطبيب (شخصي)' : 'Doctor\'s phone (personal)'}</Label>
                    <PhoneInputWithCountry
                      value={doctorPhone}
                      onChange={(fullNumber) => setDoctorPhone(fullNumber)}
                      size="sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold text-slate-600">{isRtl ? 'رقم العيادة (واتساب والحجز والروشتة) *' : 'Clinic number (WhatsApp, booking and prescriptions) *'}</Label>
                    <PhoneInputWithCountry
                      value={clinicPhone}
                      onChange={(fullNumber) => setClinicPhone(fullNumber)}
                      required
                      size="sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold text-slate-600">{isRtl ? 'رابط موقع العيادة (Google Maps)' : 'Clinic location link (Google Maps)'}</Label>
                    <Input
                      value={mapsLink}
                      onChange={e => setMapsLink(e.target.value)}
                      dir="ltr"
                      className="h-10 text-xs rounded-xl text-start"
                      placeholder="https://maps.google.com/..."
                    />
                  </div>
                </div>

                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#087CF4]" />
                      {isRtl ? 'عنوان العيادة التفصيلي' : 'Full clinic address'}
                    </Label>
                    <span className="text-[10px] text-slate-400 font-medium">
                      {isRtl ? 'يظهر للمرضى على الخريطة وصفحة الحجز والروشتة' : 'Shown to patients on the map, booking page and prescriptions'}
                    </span>
                  </div>
                  <Input
                    value={clinicAddress}
                    onChange={e => setClinicAddress(e.target.value)}
                    placeholder={(isRtl ? 'مثال: شارع التسعين الشمالي، التجمع الخامس، مبنى CMC الطبي، الدور الثاني، القاهرة' : 'e.g. North 90th Street, Fifth Settlement, CMC Medical Building, 2nd floor, Cairo')}
                    className="h-10 text-xs rounded-xl bg-white"
                  />
                </div>
              </div>

              {/* Section 3: Custom Prescription Template Upload & AI Controls */}
              <div className={clinicEditorStep === 'prescription' || clinicEditorStep === 'permissions' || clinicEditorStep === 'review' ? 'space-y-3' : 'hidden'}>
                <h3 className="text-xs font-black text-slate-700 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#087CF4]" />
                  {isRtl ? 'تصميم الروشتة والتحكم في الذكاء الاصطناعي' : 'Prescription Design & AI Control'}
                </h3>
                
                <div className="grid md:grid-cols-2 gap-6 bg-slate-50 p-5 rounded-2xl border border-slate-200">
                  
                  {/* Prescription Image Upload */}
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 text-[#182230]">
                      <FileSignature className="w-5 h-5 text-[#087CF4]" />
                      <h4 className="font-bold text-xs">{isRtl ? 'صورة تصميم ورقة الروشتة المطبوعة (A4 Template)' : 'Printed prescription sheet design (A4 Template)'}</h4>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {isRtl ? 'ارفع صورة تصميم الروشتة الخاص بالعيادة مباشرة من الجهاز ليتم طباعة بيانات الكشف والأدوية عليها تلقائياً (الحد الأقصى 2 ميجابايت).' : 'Upload the clinic\'s prescription design image from your device so visit and medicine details print on it automatically (max 2 MB).'}
                    </p>
                    
                    <MediaUploader
                      label={(isRtl ? 'تصميم الروشتة المعتمد' : 'Approved prescription design')}
                      value={prescriptionTemplateUrl}
                      onChange={setPrescriptionTemplateUrl}
                      folder="prescriptions"
                      maxSizeMB={2}
                    />
                  </div>

                  {/* AI Feature Toggle Switch */}
                  <div className="space-y-4 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-[#182230]">
                        <Bot className="w-5 h-5 text-purple-600" />
                        <h4 className="font-bold text-xs">{isRtl ? 'زر تشغيل / تعطيل المساعد الذكي (AI Chatbot) للعيادة' : 'Enable / disable the clinic\'s AI assistant (AI Chatbot)'}</h4>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                        {isRtl ? 'عند قفل هذه الميزة، تختفي خانة تدريب المساعد الذكي والفقاعة العائمة تماماً من لوحة تحكم الطبيب وصفحة المرضى، ولن تظهر كخانة بالعيادة.' : 'When this feature is locked, the AI training section and the floating chat bubble disappear completely from the doctor dashboard and patient page, and will not appear for the clinic.'}
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <Label className="text-xs font-black text-slate-800 block">
                            {isRtl ? 'حالة الذكاء الاصطناعي لهذه العيادة:' : 'AI status for this clinic:'}
                          </Label>
                          <span className={`text-[11px] font-bold ${aiEnabled ? 'text-purple-600' : 'text-slate-400'}`}>
                            {aiEnabled ? (isRtl ? '● مفعل ويعمل بالعيادة' : '● Enabled and running at the clinic') : (isRtl ? '○ معطل ومحذوف من القائمة' : '○ Disabled and removed from the menu')}
                          </span>
                        </div>
                        <Switch
                          checked={aiEnabled}
                          onCheckedChange={setAiEnabled}
                        />
                      </div>

                      <div className="pt-2 border-t border-slate-100">
                        <Label className="text-[11px] font-bold text-slate-500">{isRtl ? 'مفتاح API مخصص للعيادة (اختياري)' : 'Clinic-specific API key (optional)'}</Label>
                        <PasswordInput
                          value={aiApiKey}
                          onChange={e => setAiApiKey(e.target.value)}
                          dir="ltr"
                          placeholder={(isRtl ? 'اتركه فارغاً لاستخدام المفتاح المركزي' : 'Leave empty to use the central key')}
                          className="h-9 text-xs font-mono rounded-lg mt-1"
                        />
                      </div>

                      {/* AI Quota & Auto-Stop Controls */}
                      <div className="pt-3 border-t border-slate-100 space-y-2">
                        <div className="flex items-center justify-between">
                          <Label className="text-[11px] font-bold text-slate-800">
                            {isRtl ? 'الحد الأقصى لعدد ردود المساعد الذكي (AI Responses Quota)' : 'Maximum AI assistant replies (AI Responses Quota)'}
                          </Label>
                          {editingId && (
                            <button
                              type="button"
                              onClick={() => handleResetAiCount(editingId)}
                              className="text-[10px] font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-lg cursor-pointer transition-colors"
                            >
                              {isRtl ? 'تصفير عداد الردود' : 'Reset reply counter'}
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-3 items-center">
                          <div>
                            <Input
                              type="number"
                              min="0"
                              value={aiResponsesLimit}
                              onChange={e => setAiResponsesLimit(Math.max(0, parseInt(e.target.value) || 0))}
                              className="h-9 text-xs font-mono font-bold rounded-lg"
                              placeholder="100"
                            />
                            <span className="text-[10px] text-slate-400">{isRtl ? 'الحد الأقصى المسموح للعيادة' : 'Maximum allowed for the clinic'}</span>
                          </div>
                          <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 text-center">
                            <span className="text-[10px] text-slate-500 block font-medium">{isRtl ? 'الردود المستهلكة:' : 'Replies used:'}</span>
                            <span className="text-xs font-mono font-black text-purple-700">
                              {aiResponsesCount} / {aiResponsesLimit}
                            </span>
                          </div>
                        </div>
                        <p className="text-[10px] text-slate-400 leading-normal">
                          {isRtl ? 'إذا وصل عدد ردود البوت إلى هذا الحد، سيتوقف المساعد الذكي تلقائياً عن الرد ويعتذر للمريض ويطلب منه التواصل هاتفياً، كما يتم إرسال إشعار فوري للطبيب في لوحة العيادة.' : 'When the bot reaches this limit, the AI assistant automatically stops replying, apologizes to the patient and asks them to call, and the doctor gets an instant notification in the clinic dashboard.'}
                        </p>
                      </div>
                    </div>
                  </div>

                </div>
              </div>

              {/* Section 4: Multi-Branch Quota & Management (TASK 9) */}
              <div className={clinicEditorStep === 'branches' || clinicEditorStep === 'review' ? 'space-y-3' : 'hidden'}>
                <h3 className="text-xs font-black text-slate-700 flex items-center gap-2">
                  <Building className="w-4 h-4 text-[#087CF4]" />
                  {isRtl ? 'إدارة باقة الفروع والاشتراك (Multi-Branch Controls)' : 'Branch Package & Subscription (Multi-Branch Controls)'}
                </h3>
                <div className="p-5 rounded-2xl bg-blue-50/40 border border-blue-100 space-y-4">
                  <div className="grid md:grid-cols-3 gap-4">
                    {/* Toggle Branches Enabled */}
                    <div className="p-4 rounded-xl bg-white border border-slate-200 flex flex-col justify-between space-y-3">
                      <div>
                        <Label className="text-xs font-black text-slate-800 block">
                          {isRtl ? 'تفعيل نظام الفروع المتعددة' : 'Enable multi-branch system'}
                        </Label>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {isRtl ? 'إذا تم إيقافه، تعمل العيادة بنظام الفرع الواحد فقط' : 'If disabled, the clinic runs as a single branch only'}
                        </p>
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                        <span className={`text-[11px] font-bold ${branchesEnabled ? 'text-blue-600' : 'text-slate-400'}`}>
                          {branchesEnabled ? (isRtl ? '● باقة فروع متعددة' : '● Multi-branch package') : (isRtl ? '○ فرع رئيسي فقط' : '○ Main branch only')}
                        </span>
                        <Switch checked={branchesEnabled} onCheckedChange={setBranchesEnabled} />
                      </div>
                    </div>

                    {/* Max Branches Allowed */}
                    <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-2">
                      <Label className="text-xs font-black text-slate-800 block">
                        {isRtl ? 'الحد الأقصى للفروع المسموحة (Branch Quota)' : 'Maximum allowed branches (Branch Quota)'}
                      </Label>
                      <p className="text-[11px] text-slate-500">
                        {isRtl ? 'العدد الإجمالي للفروع المسموح للعيادة بإنشائها' : 'Total number of branches the clinic may create'}
                      </p>
                      <Input
                        type="number"
                        min="1"
                        max="50"
                        value={maxBranches}
                        onChange={e => setMaxBranches(Math.max(1, parseInt(e.target.value) || 1))}
                        disabled={!branchesEnabled}
                        className="h-10 text-xs font-mono font-bold rounded-xl mt-1"
                      />
                    </div>

                    {/* Toggle Branch Creation Allowed */}
                    <div className="p-4 rounded-xl bg-white border border-slate-200 flex flex-col justify-between space-y-3">
                      <div>
                        <Label className="text-xs font-black text-slate-800 block">
                          {isRtl ? 'سماح الطبيب بإنشاء فروع' : 'Allow doctor to create branches'}
                        </Label>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {isRtl ? 'السماح للطبيب بإنشاء فروع بنفسه من لوحة العيادة' : 'Let the doctor create branches from the clinic dashboard'}
                        </p>
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                        <span className={`text-[11px] font-bold ${branchCreationAllowed ? 'text-emerald-600' : 'text-amber-600'}`}>
                          {branchCreationAllowed ? (isRtl ? '● مسموح للطبيب' : '● Allowed for doctor') : (isRtl ? '○ محظور (بواسطة المالك فقط)' : '○ Blocked (owner only)')}
                        </span>
                        <Switch
                          checked={branchCreationAllowed}
                          onCheckedChange={setBranchCreationAllowed}
                          disabled={!branchesEnabled}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Section 5: Clinic Branding & Print Identity (TASK 10) */}
              <div className={clinicEditorStep === 'design' || clinicEditorStep === 'prescription' || clinicEditorStep === 'review' ? 'space-y-3' : 'hidden'}>
                <h3 className="text-xs font-black text-slate-700 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#087CF4]" />
                  {isRtl ? 'هوية العيادة والمطبوعات (Branding & Print Identity)' : 'Clinic Identity & Printouts (Branding & Print Identity)'}
                </h3>
                <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
                  
                  {/* Doctor Permission Toggle */}
                  <div className="p-4 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                    <div>
                      <Label className="text-xs font-black text-slate-800 block">
                        {isRtl ? 'السماح للطبيب بتعديل الهوية والألوان والشعار' : 'Allow the doctor to edit branding, colors and logo'}
                      </Label>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {isRtl ? 'عند الإيقاف، يقفل قسم الهوية في إعدادات العيادة ولا يمكن للطبيب تغيير الألوان أو الشعار' : 'When disabled, the branding section in clinic settings is locked and the doctor cannot change colors or logo'}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className={`text-[11px] font-bold ${allowDoctorEditBranding ? 'text-emerald-600' : 'text-amber-600'}`}>
                        {allowDoctorEditBranding ? (isRtl ? '● مسموح للطبيب التعديل' : '● Doctor may edit') : (isRtl ? '○ مغلق (تحكم المالك حصراً)' : '○ Locked (owner control only)')}
                      </span>
                      <Switch
                        checked={allowDoctorEditBranding}
                        onCheckedChange={setAllowDoctorEditBranding}
                      />
                    </div>
                  </div>

                  {/* Specialty, Degree, and Address */}
                  <div className="grid md:grid-cols-3 gap-4">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold text-slate-600">{isRtl ? 'التخصص الطبي (يظهر في ترويسة الروشتة)' : 'Medical specialty (shown in the prescription header)'}</Label>
                      <Input
                        value={specialty}
                        onChange={e => setSpecialty(e.target.value)}
                        placeholder={(isRtl ? 'استشاري جراحة العظام والمفاصل' : 'e.g. Consultant Orthopedic & Joint Surgeon')}
                        className="h-10 text-xs rounded-xl bg-white"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold text-slate-600">{isRtl ? 'الدرجة والشهادات العلمية' : 'Degree & qualifications'}</Label>
                      <Input
                        value={certificationTitle}
                        onChange={e => setCertificationTitle(e.target.value)}
                        placeholder={(isRtl ? 'دكتوراه جراحة العظام - زميل الكلية الملكية' : 'e.g. MD Orthopedic Surgery - Fellow of the Royal College')}
                        className="h-10 text-xs rounded-xl bg-white"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold text-slate-600">{isRtl ? 'عنوان المقر الرئيسي للعيادة' : 'Clinic headquarters address'}</Label>
                      <Input
                        value={clinicAddress}
                        onChange={e => setClinicAddress(e.target.value)}
                        placeholder={(isRtl ? 'القاهرة، التجمع الخامس، شارع التسعين' : 'e.g. Cairo, Fifth Settlement, 90th Street')}
                        className="h-10 text-xs rounded-xl bg-white"
                      />
                    </div>
                  </div>

                  {/* Logos & Colors */}
                  <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="space-y-1.5">
                      <MediaUploader
                        label={(isRtl ? 'الشعار الملون (A4 / شاشات)' : 'Color logo (A4 / screens)')}
                        value={logoUrl}
                        onChange={setLogoUrl}
                        folder="logos"
                        maxSizeMB={2}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <MediaUploader
                        label={(isRtl ? 'الشعار الأحادي (إيصالات 80mm حراري)' : 'Monochrome logo (80mm thermal receipts)')}
                        value={thermalMonoLogoUrl}
                        onChange={setThermalMonoLogoUrl}
                        folder="logos"
                        maxSizeMB={2}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold text-slate-600">{isRtl ? 'اللون الأساسي (Primary Color)' : 'Primary color'}</Label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={primaryColor}
                          onChange={e => setPrimaryColor(e.target.value)}
                          className="w-10 h-10 rounded-xl cursor-pointer border border-slate-200 p-0.5 bg-white"
                        />
                        <Input
                          value={primaryColor}
                          onChange={e => setPrimaryColor(e.target.value)}
                          dir="ltr"
                          className="h-10 text-xs font-mono rounded-xl bg-white flex-1"
                        />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold text-slate-600">{isRtl ? 'اللون الثانوي (Secondary Color)' : 'Secondary color'}</Label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={secondaryColor}
                          onChange={e => setSecondaryColor(e.target.value)}
                          className="w-10 h-10 rounded-xl cursor-pointer border border-slate-200 p-0.5 bg-white"
                        />
                        <Input
                          value={secondaryColor}
                          onChange={e => setSecondaryColor(e.target.value)}
                          dir="ltr"
                          className="h-10 text-xs font-mono rounded-xl bg-white flex-1"
                        />
                      </div>
                    </div>
                  </div>

                </div>
              </div>

              {/* Section 6: Login Accounts */}
              <div className={clinicEditorStep === 'basic' || clinicEditorStep === 'review' ? 'space-y-4 rounded-3xl border border-border bg-card p-5 shadow-sm' : 'hidden'}>
                <h3 className="text-xs font-black text-foreground flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#087CF4]" />
                  {isRtl ? 'حسابات دخول الكادر الطبي' : 'Medical Staff Login Accounts'}
                </h3>
                <p className="text-xs text-muted-foreground">{isRtl ? 'يمكن الدخول باسم المستخدم أو البريد الإلكتروني بنفس كلمة المرور. ترك كلمة المرور فارغة عند التعديل يحافظ على القديمة.' : 'Sign in with username or email using the same password. Leaving the password empty when editing keeps the old one.'}</p>
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                  <div className="p-4 rounded-2xl bg-background border border-border space-y-3 min-w-0">
                    <span className="text-xs font-black text-foreground block">{isRtl ? 'حساب الطبيب (مسؤول العيادة)' : 'Doctor account (clinic admin)'}</span>
                    <Input
                      type="email"
                      dir="ltr"
                      aria-label={(isRtl ? 'البريد الإلكتروني للطبيب (اختياري)' : 'Doctor email (optional)')}
                      autoComplete="off"
                      value={doctorEmail}
                      onChange={e => setDoctorEmail(e.target.value)}
                      placeholder="doctor@clinic.com"
                      className="h-10 text-xs rounded-xl bg-background"
                    />
                    <Input
                      type="text"
                      aria-label={(isRtl ? 'اسم مستخدم الطبيب' : 'Doctor username')}
                      value={doctorUsername}
                      onChange={e => setDoctorUsername(e.target.value.toLowerCase())}
                      autoComplete="off"
                      dir="ltr"
                      maxLength={32}
                      placeholder={(isRtl ? 'اسم المستخدم — مثال: dr.ahmed' : 'Username, e.g. dr.ahmed')}
                      className="h-10 text-xs rounded-xl bg-background"
                    />
                    <PasswordInput
                      aria-label={(isRtl ? 'كلمة مرور الطبيب الجديدة' : 'New doctor password')}
                      autoComplete="new-password"
                      value={doctorPassword}
                      onChange={e => setDoctorPassword(e.target.value)}
                      placeholder={(isRtl ? 'كلمة المرور' : 'Password')}
                      className="h-10 text-xs rounded-xl bg-background"
                    />
                  </div>

                  <div className="p-4 rounded-2xl bg-background border border-border space-y-3 min-w-0">
                    <span className="text-xs font-black text-foreground block">{isRtl ? 'حساب مساعد العيادة (السكرتارية)' : 'Clinic assistant account (reception)'}</span>
                    <Input
                      type="email"
                      dir="ltr"
                      aria-label={(isRtl ? 'البريد الإلكتروني للسكرتير (اختياري)' : 'Receptionist email (optional)')}
                      autoComplete="off"
                      value={assistantEmail}
                      onChange={e => setAssistantEmail(e.target.value)}
                      placeholder="assistant@clinic.com"
                      className="h-10 text-xs rounded-xl bg-background"
                    />
                    <Input
                      type="text"
                      aria-label={(isRtl ? 'اسم مستخدم السكرتير' : 'Receptionist username')}
                      value={assistantUsername}
                      onChange={e => setAssistantUsername(e.target.value.toLowerCase())}
                      autoComplete="off"
                      dir="ltr"
                      maxLength={32}
                      placeholder={(isRtl ? 'اسم المستخدم — مثال: clinic.reception' : 'Username, e.g. clinic.reception')}
                      className="h-10 text-xs rounded-xl bg-background"
                    />
                    <PasswordInput
                      aria-label={(isRtl ? 'كلمة مرور السكرتير الجديدة' : 'New receptionist password')}
                      autoComplete="new-password"
                      value={assistantPassword}
                      onChange={e => setAssistantPassword(e.target.value)}
                      placeholder={(isRtl ? 'كلمة المرور' : 'Password')}
                      className="h-10 text-xs rounded-xl bg-background"
                    />
                  </div>
                </div>
              </div>

              {/* Section 5: Subscription & Package Selection / Upgrade */}
              <div className={clinicEditorStep === 'services' || clinicEditorStep === 'permissions' || clinicEditorStep === 'review' ? 'space-y-4' : 'hidden'}>
                <div className="flex items-center justify-between pb-2 border-b border-border">
                  <h3 className="text-sm font-black text-foreground flex items-center gap-2">
                    <Crown className="w-4 h-4 text-amber-500" />
                    <span>{isRtl ? 'باقة العيادة وخطة الاشتراك (Subscription & Package)' : 'Clinic Package & Subscription Plan'}</span>
                  </h3>
                  {editingId ? (
                    <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30 font-black text-xs px-3 py-1 shadow-2xs">
                      {isRtl ? 'ترقية أو تغيير باقة العيادة ⚡' : 'Upgrade or change the clinic package ⚡'}
                    </Badge>
                  ) : (
                    <Badge className="bg-primary/10 text-primary border-primary/20 font-black text-xs px-3 py-1">
                      {isRtl ? 'تحديد باقة البداية للعيادة' : 'Set the clinic\'s starting package'}
                    </Badge>
                  )}
                </div>

                {/* Prominent Current Package / Upgrade Card */}
                <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-amber-500/10 via-primary/5 to-transparent border border-amber-500/30 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-500 to-amber-600 text-white flex items-center justify-center font-black shadow-md shadow-amber-500/20 shrink-0">
                      <Crown className="w-6 h-6" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-muted-foreground">
                          {editingId ? (isRtl ? 'باقة العيادة الحالية المعتمدة:' : 'Clinic\'s current package:') : (isRtl ? 'الباقة المحددة للعيادة الجديدة:' : 'Package selected for the new clinic:')}
                        </span>
                        <span className="text-base font-black text-foreground underline decoration-amber-500 decoration-2 underline-offset-4">
                          {tDynamic(packageName || 'الباقة الأساسية')}
                        </span>
                        {packages.find(p => p.name === packageName) && (
                          <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-lg bg-amber-500/20 text-amber-800 dark:text-amber-200 border border-amber-500/30">
                            {packages.find(p => p.name === packageName)?.price} {currency} / {tDynamic(packages.find(p => p.name === packageName)?.period || 'شهري')}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">
                        {editingId
                          ? (isRtl ? 'اختر باقة جديدة لترقية العيادة فوراً، وسيتم فتح وإغلاق كافة المميزات والصلاحيات أدناه تلقائياً بما يتوافق مع الباقة' : 'Choose a new package to upgrade the clinic now; all features and permissions below will open or lock automatically to match the package')
                          : (isRtl ? 'عند اختيار أي باقة، يتم ضبط وفتح/إغلاق مميزات العيادة وحدود الذكاء الاصطناعي والفروع تلقائياً' : 'Choosing any package automatically sets the clinic\'s features, AI limits and branches')}
                      </p>
                    </div>
                  </div>

                  <div className="w-full md:w-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <div className="space-y-1 w-full md:w-72">
                      <Label className="text-xs font-black text-foreground block">
                        {editingId ? (isRtl ? 'اختر باقة جديدة للترقية:' : 'Choose a new package to upgrade:') : (isRtl ? 'اختر باقة العيادة:' : 'Choose the clinic package:')}
                      </Label>
                      <select
                        value={packageName}
                        onChange={e => applyPackageToClinicState(e.target.value)}
                        className="h-10 text-xs font-black rounded-xl bg-background border-2 border-amber-500/40 text-foreground px-3 w-full focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 cursor-pointer shadow-xs transition-all"
                      >
                        {packages.map(p => (
                          <option key={p.id} value={p.name}>
                            {tDynamic(p.name)} ({p.price} {currency} / {tDynamic(p.period || 'شهري')})
                          </option>
                        ))}
                        {packages.length === 0 && (
                          <>
                            <option value="الباقة الأساسية">{tDynamic('الباقة الأساسية')}</option>
                            <option value="الباقة الاحترافية (Pro)">{isRtl ? 'الباقة الاحترافية (Pro)' : 'Professional Plan (Pro)'}</option>
                            <option value="الباقة الماسية (VIP)">{tDynamic('الباقة الماسية (VIP)')}</option>
                          </>
                        )}
                      </select>
                    </div>
                  </div>
                </div>

                {/* Subscription Duration & Status Strip */}
                <div className="grid md:grid-cols-4 gap-4 items-center bg-card p-4 rounded-2xl border border-border shadow-xs">
                  <div className="space-y-1">
                    <Label className="text-xs font-bold text-slate-600">{isRtl ? 'تاريخ التفعيل' : 'Activation date'}</Label>
                    <Input
                      type="date"
                      value={activationDate}
                      onChange={e => setActivationDate(e.target.value)}
                      className="h-10 text-xs rounded-xl bg-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-bold text-slate-600">{isRtl ? 'تاريخ الانتهاء' : 'Expiry date'}</Label>
                    <Input
                      type="date"
                      value={expirationDate}
                      onChange={e => setExpirationDate(e.target.value)}
                      className="h-10 text-xs rounded-xl bg-white"
                    />
                  </div>
                  <div className="pt-4 flex items-center justify-between bg-white p-3 rounded-xl border border-slate-200">
                    <Label className="text-xs font-black text-slate-700 cursor-pointer" onClick={() => setIsActive(!isActive)}>
                      {isRtl ? 'العيادة نشطة وجاهزة' : 'Clinic is active and ready'}
                    </Label>
                    <Switch checked={isActive} onCheckedChange={setIsActive} />
                  </div>
                  <div className="pt-4 flex items-center justify-between bg-white p-3 rounded-xl border border-slate-200">
                    <div>
                      <Label className="text-xs font-black text-slate-700 cursor-pointer block" onClick={() => setIsPaid(!isPaid)}>
                        {isRtl ? 'سداد الاشتراك' : 'Subscription payment'}
                      </Label>
                      <span className={`text-[10px] font-bold block ${isPaid ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {isPaid ? (isRtl ? 'تم الدفع ✅' : 'Paid ✅') : (isRtl ? 'غير مسدد 🛑' : 'Unpaid 🛑')}
                      </span>
                    </div>
                    <Switch checked={isPaid} onCheckedChange={setIsPaid} />
                  </div>
                </div>

                <div className="space-y-1.5 mt-4">
                  <Label className="text-xs font-bold text-slate-600">{isRtl ? 'رسالة إشعار (تظهر للطبيب في الجرس)' : 'Notification message (shown to the doctor in the bell)'}</Label>
                  <Input
                    value={ownerMessage}
                    onChange={e => setOwnerMessage(e.target.value)}
                    placeholder={(isRtl ? 'اكتب رسالة للتنبيه حول الاشتراك...' : 'Write a subscription notification message...')}
                    className="h-10 text-xs bg-slate-50 border border-slate-200"
                  />
                </div>

                {/* Granular Clinic Feature Permissions & Lock Overrides */}
                <div className="space-y-3 p-5 rounded-2xl bg-slate-50 border border-slate-200 mt-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
                    <div>
                      <h4 className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-[#087CF4]" />
                        <span>{isRtl ? 'التحكم الدقيق في صلاحيات وميزات هذه العيادة (Custom Feature Overrides)' : 'Custom Feature Overrides for This Clinic'}</span>
                      </h4>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {isRtl ? 'تم أخذ الصلاحيات تلقائياً من الباقة المختارة أعلاه، ويمكنك تفعيل أو قفل أي ميزة محددة حصرياً لهذه العيادة' : 'Permissions were taken from the package selected above; you can enable or lock any specific feature for this clinic only'}
                      </p>
                    </div>
                    <Badge variant="outline" className="text-[10px] font-bold text-[#087CF4] bg-white border-[#087CF4]/20">
                      {isRtl ? 'تخصيص الصلاحيات للعيادة' : 'Customize clinic permissions'}
                    </Badge>
                  </div>

                  <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-3 pt-1">
                    {/* Finance */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Receipt className="w-4 h-4 text-emerald-600" />
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">{isRtl ? 'الحسابات والمالية' : 'Accounts & Finance'}</Label>
                          <span className="text-[9px] text-slate-400">{isRtl ? 'إيرادات ومصروفات' : 'Revenue & expenses'}</span>
                        </div>
                      </div>
                      <Switch checked={allowFinance} onCheckedChange={setAllowFinance} />
                    </div>

                    {/* Drugs */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Pill className="w-4 h-4 text-blue-600" />
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">{isRtl ? 'دليل وأسعار الأدوية' : 'Drug Directory & Prices'}</Label>
                          <span className="text-[9px] text-slate-400">{isRtl ? 'قاعدة الأدوية والبدائل' : 'Drugs & alternatives database'}</span>
                        </div>
                      </div>
                      <Switch checked={allowDrugs} onCheckedChange={setAllowDrugs} />
                    </div>

                    {/* Prescriptions */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <FileSignature className="w-4 h-4 text-teal-600" />
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">{isRtl ? 'الروشتة الذكية' : 'Smart prescription'}</Label>
                          <span className="text-[9px] text-slate-400">{isRtl ? 'تحرير وطباعة ومشاركة' : 'Write, print and share'}</span>
                        </div>
                      </div>
                      <Switch checked={allowPrescriptions} onCheckedChange={setAllowPrescriptions} />
                    </div>

                    {/* Custom Template */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-purple-600" />
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">{isRtl ? 'قالب روشتة مخصص' : 'Custom prescription template'}</Label>
                          <span className="text-[9px] text-slate-400">{isRtl ? 'ورق مطبوع خاص بالعيادة' : 'Clinic-specific printed paper'}</span>
                        </div>
                      </div>
                      <Switch checked={allowCustomTemplate} onCheckedChange={setAllowCustomTemplate} />
                    </div>

                    {/* Branding */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Palette className="w-4 h-4 text-amber-600" />
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">{isRtl ? 'تعديل الطبيب للهوية' : 'Doctor edits branding'}</Label>
                          <span className="text-[9px] text-slate-400">{isRtl ? 'تغيير اللوجو والألوان' : 'Change logo and colors'}</span>
                        </div>
                      </div>
                      <Switch checked={allowDoctorEditBranding} onCheckedChange={setAllowDoctorEditBranding} />
                    </div>

                    {/* Patient Alerts */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Bell className="w-4 h-4 text-rose-600" />
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">{isRtl ? 'تنبيهات المرضى وواتساب' : 'Patient Alerts & WhatsApp'}</Label>
                          <span className="text-[9px] text-slate-400">{isRtl ? 'رسائل وتذكيرات الدور' : 'Queue messages & reminders'}</span>
                        </div>
                      </div>
                      <Switch checked={allowPatientAlerts} onCheckedChange={setAllowPatientAlerts} />
                    </div>

                    {/* AI */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Bot className="w-4 h-4 text-purple-600" />
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">{isRtl ? 'المساعد الذكي AI' : 'AI Assistant'}</Label>
                          <span className="text-[9px] text-slate-400">{isRtl ? 'تشغيل الشات بوت الطبي' : 'Run the medical chatbot'}</span>
                        </div>
                      </div>
                      <Switch checked={aiEnabled} onCheckedChange={setAiEnabled} />
                    </div>

                    {/* Branches */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-cyan-600" />
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">{isRtl ? 'الفروع المتعددة' : 'Multiple branches'}</Label>
                          <span className="text-[9px] text-slate-400">{isRtl ? 'إدارة فروع العيادة' : 'Manage clinic branches'}</span>
                        </div>
                      </div>
                      <Switch checked={branchesEnabled} onCheckedChange={setBranchesEnabled} />
                    </div>

                    {/* Online Booking */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between sm:col-span-2 md:col-span-3">
                      <div className="flex items-center gap-2">
                        <Calendar className="w-4 h-4 text-emerald-600" />
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">{isRtl ? 'بوابة الحجز الذاتي للمرضى وتتبع الدور' : 'Patient Self-Booking Portal & Queue Tracking'}</Label>
                          <span className="text-[9px] text-slate-400">{isRtl ? 'تفعيل رابط الحجز الإلكتروني للمرضى وتتبع الطابور الحي' : 'Enable the online booking link and live queue tracking for patients'}</span>
                        </div>
                      </div>
                      <Switch checked={allowOnlineBooking} onCheckedChange={setAllowOnlineBooking} />
                    </div>

                    {/* TV Screen and Voice Call Toggle */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between sm:col-span-2 md:col-span-3">
                      <div className="flex items-center gap-2">
                        <Tv className="w-4 h-4 text-indigo-600" />
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">{isRtl ? 'شاشة التلفزيون الذكية والنداء الصوتي (Smart TV)' : 'Smart TV Screen & Voice Calling'}</Label>
                          <span className="text-[9px] text-slate-400">{isRtl ? 'تشغيل أو قفل شاشة التلفزيون والنداء الصوتي الذكي على هذه العيادة' : 'Enable or lock the smart TV screen and voice calling for this clinic'}</span>
                        </div>
                      </div>
                      <Switch checked={allowTvScreen} onCheckedChange={setAllowTvScreen} />
                    </div>

                    {/* Analytics */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between sm:col-span-2 md:col-span-3">
                      <div className="flex items-center gap-2">
                        <BarChart3 className="w-4 h-4 text-cyan-600" />
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">{isRtl ? 'التحليلات والإحصائيات وتوزيع المرضى (Analytics)' : 'Analytics & Patient Distribution'}</Label>
                          <span className="text-[9px] text-slate-400">{isRtl ? 'إظهار أو حجب تبويب التحليلات والإحصائيات والخريطة الجغرافية للعيادة' : 'Show or hide the analytics, statistics and geography map tab for the clinic'}</span>
                        </div>
                      </div>
                      <Switch checked={allowAnalytics} onCheckedChange={setAllowAnalytics} />
                    </div>

                    {/* ERP Modules: Expenses, Inventory, Purchases */}
                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Receipt className="w-4 h-4 text-amber-600" />
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">{isRtl ? 'المصروفات والتقارير المالية' : 'Expenses & Financial Reports'}</Label>
                          <span className="text-[9px] text-slate-400">{isRtl ? 'تبويب المصروفات والتدفق النقدي' : 'Expenses and cash flow tab'}</span>
                        </div>
                      </div>
                      <Switch checked={expensesEnabled} onCheckedChange={setExpensesEnabled} />
                    </div>

                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Package className="w-4 h-4 text-emerald-600" />
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">{isRtl ? 'المخزون والمستلزمات' : 'Inventory & Supplies'}</Label>
                          <span className="text-[9px] text-slate-400">{isRtl ? 'إدارة الأصناف والكميات والصلاحية' : 'Manage items, quantities and expiry'}</span>
                        </div>
                      </div>
                      <Switch checked={inventoryEnabled} onCheckedChange={setInventoryEnabled} />
                    </div>

                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <CreditCard className="w-4 h-4 text-teal-600" />
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">{isRtl ? 'المشتريات والموردون' : 'Purchasing & Suppliers'}</Label>
                          <span className="text-[9px] text-slate-400">{isRtl ? 'فواتير الشراء والربط بالمصروفات' : 'Purchase invoices linked to expenses'}</span>
                        </div>
                      </div>
                      <Switch checked={purchasesEnabled} onCheckedChange={setPurchasesEnabled} />
                    </div>

                    {/* Laboratory Module */}
                    <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-teal-700" />
                        <div>
                          <Label className="text-xs font-bold text-teal-950 block cursor-pointer">{isRtl ? 'نظام المعمل والتحاليل' : 'Lab & Tests System'}</Label>
                          <span className="text-[9px] text-teal-700">{isRtl ? 'تفعيل وحدة المعمل (مغلق افتراضياً)' : 'Enable the lab module (off by default)'}</span>
                        </div>
                      </div>
                      <Switch
                        checked={labEnabled}
                        onCheckedChange={(checked) => {
                          setLabEnabled(checked)
                          if (!checked) {
                            setLabBookingEnabled(false)
                            setDualTvEnabled(false)
                          }
                        }}
                      />
                    </div>

                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Calendar className="w-4 h-4 text-teal-600" />
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">{isRtl ? 'حجز المعمل أونلاين' : 'Online Lab Booking'}</Label>
                          <span className="text-[9px] text-slate-400">{isRtl ? 'اختيار المريض بين العيادة والمعمل' : 'Patient chooses between clinic and lab'}</span>
                        </div>
                      </div>
                      <Switch
                        checked={labEnabled && labBookingEnabled}
                        disabled={!labEnabled}
                        onCheckedChange={(checked) => setLabBookingEnabled(checked)}
                      />
                    </div>

                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Tv className="w-4 h-4 text-teal-600" />
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">{isRtl ? 'الشاشة المزدوجة (عيادة + معمل)' : 'Dual Screen (Clinic + Lab)'}</Label>
                          <span className="text-[9px] text-slate-400">{isRtl ? 'عرض طابور العيادة والمعمل معاً' : 'Show the clinic and lab queues together'}</span>
                        </div>
                      </div>
                      <Switch
                        checked={labEnabled && dualTvEnabled}
                        disabled={!labEnabled}
                        onCheckedChange={(checked) => setDualTvEnabled(checked)}
                      />
                    </div>

                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-slate-700" />
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">{isRtl ? 'خصوصية بيانات المرضى للمساعدين' : 'Patient data privacy from assistants'}</Label>
                          <span className="text-[9px] text-slate-400">{isRtl ? 'تمكين الطبيب من إخفاء بيانات المرضى' : 'Let the doctor hide patient data'}</span>
                        </div>
                      </div>
                      <Switch checked={patientPrivacyControlsEnabled} onCheckedChange={setPatientPrivacyControlsEnabled} />
                    </div>

                    <div className="p-3 rounded-xl bg-white border border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Tag className="w-4 h-4 text-blue-600" />
                        <div>
                          <Label className="text-xs font-bold text-slate-800 block cursor-pointer">{isRtl ? 'إظهار كود المريض في الحجز' : 'Show patient code in booking'}</Label>
                          <span className="text-[9px] text-slate-400">{isRtl ? 'عرض الكود الرقمي الدائم بعد الحجز' : 'Show the permanent numeric code after booking'}</span>
                        </div>
                      </div>
                      <Switch checked={showPatientCodeInBooking} onCheckedChange={setShowPatientCodeInBooking} />
                    </div>

                    {/* Granular Sidebar Tab Visibility Control */}
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 sm:col-span-2 md:col-span-3 space-y-3">
                      <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                        <div className="flex items-center gap-2">
                          <Layers className="w-4 h-4 text-[#087CF4]" />
                          <div>
                            <h4 className="text-xs font-black text-slate-800">
                              {isRtl ? 'التحكم في ظهور تبويبات القائمة الجانبية (Sidebar Tabs Visibility)' : 'Sidebar Tabs Visibility'}
                            </h4>
                            <p className="text-[10px] text-slate-500">
                              {isRtl ? 'إظهار أو إخفاء أي تبويب محدد عن هذه العيادة في لوحة التحكم' : 'Show or hide any specific tab for this clinic in the dashboard'}
                            </p>
                          </div>
                        </div>
                        <span className="text-[10px] bg-slate-200/80 text-slate-700 px-2.5 py-0.5 rounded-full font-bold">
                          {11 - clinicHiddenTabs.length} {isRtl ? 'ظاهر' : 'visible'} / {clinicHiddenTabs.length} {isRtl ? 'مخفي' : 'hidden'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 pt-1">
                        {[
                          { id: 'appointments', label: (isRtl ? 'لوحة اليوم (Appointments)' : 'Today\'s Board (Appointments)'), desc: (isRtl ? 'الطابور اليومي المباشر' : 'Live daily queue'), icon: Calendar },
                          { id: 'waiting-tv', label: (isRtl ? 'شاشة الانتظار (Smart TV)' : 'Waiting Screen (Smart TV)'), desc: (isRtl ? 'شاشة التلفزيون والنداء' : 'TV screen and calling'), icon: Tv },
                          { id: 'patients', label: (isRtl ? 'سجل المرضى (Patients)' : 'Patient Records (Patients)'), desc: (isRtl ? 'قاعدة بيانات وسجل المرضى' : 'Patient database and records'), icon: Users },
                          { id: 'prescriptions', label: (isRtl ? 'الروشتات (Prescriptions)' : 'Prescriptions'), desc: (isRtl ? 'تحرير وطباعة الروشتات' : 'Write and print prescriptions'), icon: FileText },
                          { id: 'drugs', label: (isRtl ? 'دليل الأدوية (Drugs)' : 'Drug Directory (Drugs)'), desc: (isRtl ? 'أسعار وقاعدة الأدوية' : 'Drug prices and database'), icon: Pill },
                          { id: 'accounts', label: (isRtl ? 'الحسابات (Accounts)' : 'Accounts'), desc: (isRtl ? 'إيرادات ومصروفات يومية' : 'Daily revenue and expenses'), icon: Receipt },
                          { id: 'finance', label: (isRtl ? 'التقارير المالية (Finance)' : 'Financial Reports (Finance)'), desc: (isRtl ? 'الأرباح والتقارير المالية' : 'Profits and financial reports'), icon: DollarSign },
                          { id: 'analytics', label: (isRtl ? 'التحليلات (Analytics)' : 'Analytics'), desc: (isRtl ? 'الإحصائيات وخريطة التوزيع' : 'Statistics and distribution map'), icon: BarChart3 },
                          { id: 'ai-training', label: (isRtl ? 'المساعد الذكي (AI Assistant)' : 'AI Assistant'), desc: (isRtl ? 'تدريب وشات بوت العيادة' : 'Clinic chatbot and training'), icon: Bot },
                          { id: 'branches', label: (isRtl ? 'إدارة الفروع (Branches)' : 'Branch Management (Branches)'), desc: (isRtl ? 'الفروع والمراكز المتعددة' : 'Branches and multiple centers'), icon: Building2 },
                          { id: 'settings', label: (isRtl ? 'الإعدادات (Settings)' : 'Settings'), desc: (isRtl ? 'إعدادات وهوية العيادة' : 'Clinic settings and branding'), icon: Settings }
                        ].map((tab) => {
                          const isHidden = clinicHiddenTabs.includes(tab.id)
                          const TabIcon = tab.icon
                          return (
                            <div
                              key={tab.id}
                              className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 transition-all ${
                                isHidden
                                  ? 'bg-rose-50/50 border-rose-200/60 opacity-80'
                                  : 'bg-white border-slate-200 shadow-2xs'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <TabIcon className={`w-3.5 h-3.5 shrink-0 ${isHidden ? 'text-rose-500' : 'text-[#087CF4]'}`} />
                                <div className="min-w-0">
                                  <span className={`text-[11px] font-bold block truncate ${isHidden ? 'text-rose-700 line-through' : 'text-slate-800'}`}>
                                    {tab.label}
                                  </span>
                                  <span className="text-[9px] text-slate-400 block truncate">
                                    {tab.desc}
                                  </span>
                                </div>
                              </div>

                              <Switch
                                checked={!isHidden}
                                onCheckedChange={(show) => {
                                  if (show) {
                                    setClinicHiddenTabs(prev => prev.filter(t => t !== tab.id))
                                  } else {
                                    setClinicHiddenTabs(prev => Array.from(new Set([...prev, tab.id])))
                                  }
                                }}
                              />
                            </div>
                          )
                        })}
                      </div>
                    </div>

                    {/* Owner controlled sections inside settings tabs */}
                    <div className="p-4 rounded-2xl bg-white border border-slate-200 sm:col-span-2 md:col-span-3 space-y-4">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-primary" />
                        <div>
                          <h4 className="text-sm font-black text-slate-900">{isRtl ? 'إظهار وإخفاء أقسام الإعدادات من حساب الدكتور' : 'Show / hide settings sections for the doctor\'s account'}</h4>
                          <p className="text-[11px] text-slate-500">
                            {isRtl ? 'تقدر تخفي قسم كامل أو حقل داخله بشكل مستقل لكل عيادة. إخفاء القسم الأب يخفي العناصر التابعة له.' : 'You can hide a whole section or a single field inside it, per clinic. Hiding the parent section hides everything under it.'}
                          </p>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {OWNER_CONTROLLED_SECTIONS.map((section) => {
                          const isHidden = clinicHiddenSections.includes(section.id)
                          const isNested = section.id.split('.').length > 2
                          return (
                            <div key={section.id} className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition-colors ${isHidden ? 'bg-rose-50 border-rose-200' : 'bg-sky-50/50 border-sky-100 hover:border-primary/30'}`}>
                              <span className="min-w-0">
                                <span className="block text-xs font-bold text-slate-800">{section.label}</span>
                                <span className="text-[10px] font-mono text-slate-400">{isNested ? (isRtl ? 'عنصر داخل القسم' : 'Item inside section') : (isRtl ? 'تبويب إعدادات كامل' : 'Whole settings tab')}</span>
                              </span>
                              <Switch
                                checked={!isHidden}
                                onCheckedChange={(visible) => setClinicHiddenSections((prev) =>
                                  visible ? prev.filter((x) => x !== section.id) : [...new Set([...prev, section.id])]
                                )}
                              />
                            </div>
                          )
                        })}
                      </div>
                    </div>

                    {/* Booking Availability (Today Only vs Today + Future Days) */}
                    <div className="p-4 rounded-xl bg-white border border-slate-200 sm:col-span-2 md:col-span-3 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <Clock className="w-5 h-5 text-[#087CF4] shrink-0" />
                          <div>
                            <Label className="text-xs font-black text-slate-800 block cursor-pointer">
                              {isRtl ? 'نطاق وإتاحة مواعيد الحجز للمرضى (Booking Availability)' : 'Patient Booking Availability'}
                            </Label>
                            <span className="text-[11px] text-slate-500">
                              {isRtl ? 'حدد ما إذا كان مسموحاً للمرضى بالحجز في اليوم الحالي فقط، أو لليوم الحالي والأيام القادمة' : 'Choose whether patients can book for today only, or for today and upcoming days'}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl shrink-0">
                          <button
                            type="button"
                            onClick={() => setBookingAvailability('all_days')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                              bookingAvailability === 'all_days'
                                ? 'bg-white text-[#087CF4] shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {isRtl ? 'اليوم الحالي والأيام القادمة' : 'Today and upcoming days'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setBookingAvailability('today_only')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                              bookingAvailability === 'today_only'
                                ? 'bg-amber-500 text-white shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {isRtl ? 'اليوم الحالي فقط' : 'Today only'}
                          </button>
                        </div>
                      </div>

                      <div className="text-[11px] font-medium pt-1 border-t border-slate-100">
                        {bookingAvailability === 'today_only' ? (
                          <span className="text-amber-700 bg-amber-50 border border-amber-200/60 px-2.5 py-1 rounded-lg inline-block">
                            {isRtl ? '⚡ تم تفعيل "اليوم الحالي فقط": يقتصر الحجز على اليوم الحالي حصراً، ولن يتمكن المرضى من اختيار أي تاريخ قادم.' : '⚡ "Today only" is enabled: booking is limited strictly to the current day, and patients cannot choose any future date.'}
                          </span>
                        ) : (
                          <span className="text-emerald-700 bg-emerald-50 border border-emerald-200/60 px-2.5 py-1 rounded-lg inline-block">
                            {isRtl ? '✅ متاح الحجز لليوم الحالي وللأيام القادمة (حتى أسبوع) بناءً على مواعيد العمل المعتمدة للعيادة.' : '✅ Booking is open for today and upcoming days (up to a week) based on the clinic\'s approved working hours.'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <section className={clinicEditorStep === 'design' || clinicEditorStep === 'review' ? 'rounded-2xl border border-primary/15 bg-card p-3 sm:p-4 space-y-3' : 'hidden'}>
                <div className="flex gap-2 items-center px-2">
                  <Palette className="w-5 h-5 text-primary" />
                  <h3 className="text-sm font-black text-foreground">{isRtl ? 'تصميم صفحة حجز المريض بواسطة المالك' : 'Patient Booking Page Design (by Owner)'}</h3>
                </div>
                <p className="text-xs text-muted-foreground px-2">
                  {isRtl ? 'غيّر الألوان والعناوين وأزرار الحجز والتتبع وترتيب الهيرو، واختر الأقسام الظاهرة للمريض. تُحفظ لكل عيادة مستقلة.' : 'Change colors, headings, booking and tracking buttons and the hero order, and choose which sections patients see. Saved separately for each clinic.'}
                </p>
                <BookingPageEditor value={ownerBookingPageConfig} onChange={setOwnerBookingPageConfig} />
              </section>

              {/* Submit Buttons */}
              <div className="flex items-center gap-3 pt-3">
                <Button
                  type="submit"
                  disabled={isLoading}
                  className={`flex-1 h-12 text-xs font-black text-white rounded-xl shadow-lg transition-all cursor-pointer ${
                    editingId ? 'bg-[#087CF4] hover:bg-[#0662C4]' : 'yalla-gradient-btn'
                  }`}
                >
                  {editingId ? <Edit className="w-4 h-4 ml-1.5" /> : <Plus className="w-4 h-4 ml-1.5" />}
                  {isLoading ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : editingId ? (isRtl ? 'تحديث وحفظ كافة بيانات العيادة' : 'Update & Save All Clinic Details') : (isRtl ? 'إضافة العيادة وتفعيلها في المنصة' : 'Add & Activate Clinic on the Platform')}
                </Button>

                {editingId && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={cancelEdit}
                    className="h-12 px-6 text-xs font-bold rounded-xl"
                  >
                    {isRtl ? 'إلغاء' : 'Cancel'}
                  </Button>
                )}
              </div>

            </form>
            <aside className="lg:sticky lg:top-5 space-y-4 min-w-0" aria-label={(isRtl ? 'معاينة العيادة' : 'Clinic Preview')}>
              <LiveViewportPreview
                title={(isRtl ? 'معاينة حية حقيقية' : 'Real live preview')}
                subtitle={(isRtl ? 'تتحدث تلقائيًا مع التعديلات — قبل الحفظ' : 'Updates automatically with your edits, before saving')}
                src={`/clinic/${slug || 'demo'}?preview=1`}
                publicUrl={`https://${slug || 'demo'}.yalla-clinic.com`}
                defaultDevice="mobile"
                draftPayload={ownerPreviewClinicData}
                localStorageKey={`clinic_live_preview_${slug || 'demo'}`}
                minInlineHeight={560}
              />
            </aside>
            </div>
          </div>
        </motion.div>
      )}

      {/* 6. TAB 3: Global System Settings */}
      {activeTab === 'settings' && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="space-y-6 max-w-3xl"
        >
          {/* Medicine Directory & Daily Price Sync Monitoring Widget */}
          <MedicineSyncMonitorWidget />
          <div className="yalla-card border border-border rounded-3xl p-6 sm:p-8 space-y-6 shadow-md">
            <div className="pb-4 border-b border-border">
              <h2 className="text-xl font-black text-foreground flex items-center gap-2">
                <Bot className="w-6 h-6 text-purple-600 dark:text-purple-400" />
                {isRtl ? 'المفتاح المركزي للذكاء الاصطناعي (OpenAI / Gemini)' : 'Central AI Key (OpenAI / Gemini)'}
              </h2>
              <p className="text-xs text-muted-foreground mt-1">
                {isRtl ? 'يشغل المساعد الذكي لكافة العيادات التي يقوم المالك بتفعيل ميزة الـ AI لها تلقائياً.' : 'Powers the AI assistant for every clinic the owner enables AI for.'}
              </p>
            </div>

            <div className="space-y-3">
              <Label className="text-xs font-bold text-slate-700">{isRtl ? 'مفتاح الـ API المركزي (API Key)' : 'Central API Key'}</Label>
              <PasswordInput
                value={globalApiKey}
                onChange={e => setGlobalApiKey(e.target.value)}
                dir="ltr"
                placeholder={savedPlatformSecrets.ai ? (isRtl ? 'تم حفظ المفتاح — اتركه فارغًا للإبقاء عليه' : 'Key saved; leave empty to keep it') : (isRtl ? 'AIzaSy... أو sk-proj-...' : 'AIzaSy... or sk-proj-...')}
                className="h-11 text-xs font-mono rounded-xl bg-slate-50 border-[#E5EAF0] focus:bg-white text-start"
              />
              <p className="text-[11px] text-slate-400">
                {isRtl ? 'يتم حفظ المفتاح بأمان تام واستخدامه في الرد على استفسارات المرضى حول مواعيد وكشوفات العيادات المسموح لها.' : 'The key is stored securely and used to answer patient questions about appointments and visits for permitted clinics.'}
              </p>
            </div>

            <div className="space-y-3 pt-3">
              <Label className="text-xs font-bold text-slate-700">{isRtl ? 'مفتاح إرسال الإيميلات (Resend API Key لرمز OTP)' : 'Email sending key (Resend API key for OTP)'}</Label>
              <PasswordInput
                value={resendApiKey}
                onChange={e => setResendApiKey(e.target.value)}
                dir="ltr"
                placeholder={savedPlatformSecrets.resend ? (isRtl ? 'تم حفظ المفتاح — اتركه فارغًا للإبقاء عليه' : 'Key saved; leave empty to keep it') : 're_...'}
                className="h-11 text-xs font-mono rounded-xl bg-slate-50 border-[#E5EAF0] focus:bg-white text-start"
              />
              <p className="text-[11px] text-slate-400">
                {isRtl ? 'يُستخدم لإرسال كود الـ OTP إلى جيميل الطبيب مباشرة عند طلب استعادة كلمة المرور (احصل عليه مجاناً من resend.com).' : 'Used to send the OTP code to the doctor\'s Gmail when they request a password reset (get one free at resend.com).'}
              </p>

            <div className="pb-4 mt-8 border-b border-[#E5EAF0]">
              <h2 className="text-xl font-black text-[#182230] flex items-center gap-2">
                <Phone className="w-6 h-6 text-emerald-600" />
                {isRtl ? 'أرقام الدعم الفني للمنصة' : 'Platform Support Numbers'}
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                {isRtl ? 'هذه الأرقام تظهر للأطباء في لوحة التحكم الخاصة بهم للتواصل معكم (مثل قسم إعدادات الذكاء الاصطناعي).' : 'These numbers appear to doctors in their dashboard so they can contact you (e.g. the AI settings section).'}
              </p>
            </div>
            <div className="space-y-4 pt-4">
              {supportNumbers.map((num, idx) => (
                <div key={idx} className="flex flex-col sm:flex-row gap-3 items-end p-4 bg-slate-50 border border-slate-200 rounded-2xl">
                  <div className="space-y-1.5 w-full">
                    <Label className="text-xs font-bold text-slate-700">{isRtl ? 'المسمى (مثل: دعم المنصة)' : 'Label (e.g. Platform Support)'}</Label>
                    <Input value={num.label} onChange={e => {
                      const newNums = [...supportNumbers];
                      newNums[idx].label = e.target.value;
                      setSupportNumbers(newNums);
                    }} className="h-10 text-xs rounded-xl bg-white" />
                  </div>
                  <div className="space-y-1.5 w-full">
                    <Label className="text-xs font-bold text-slate-700">{isRtl ? 'رقم الهاتف (واتساب)' : 'Phone number (WhatsApp)'}</Label>
                    <PhoneInputWithCountry
                      value={num.phone}
                      onChange={(fullNumber) => {
                        const newNums = [...supportNumbers];
                        newNums[idx].phone = fullNumber;
                        setSupportNumbers(newNums);
                      }}
                      size="sm"
                    />
                  </div>
                  <div className="flex items-center gap-3 w-full sm:w-auto h-10 px-2">
                    <Switch checked={num.isActive} onCheckedChange={checked => {
                      const newNums = [...supportNumbers];
                      newNums[idx].isActive = checked;
                      setSupportNumbers(newNums);
                    }} className="data-[state=checked]:bg-emerald-500" />
                    <span className="text-xs font-bold text-slate-600">{num.isActive ? (isRtl ? 'متاح' : 'Available') : (isRtl ? 'مخفي' : 'Hidden')}</span>
                    <Button variant="ghost" size="icon" onClick={() => {
                      setSupportNumbers(supportNumbers.filter((_, i) => i !== idx));
                    }} className="text-rose-500 hover:text-rose-600 hover:bg-rose-50">
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              ))}
              <Button variant="outline" onClick={() => setSupportNumbers([...supportNumbers, {phone: '', label: '', isActive: true}])} className="w-full border-dashed h-12 text-xs font-bold text-[#087CF4] border-blue-200 dark:border-blue-900/40 hover:bg-blue-50 dark:hover:bg-blue-950/30">
                <Plus className="w-4 h-4 me-2" /> {isRtl ? 'إضافة رقم دعم جديد' : 'Add new support number'}
              </Button>
            </div>

            <div className="mt-6 space-y-2 p-4 bg-emerald-50/60 border border-emerald-200 rounded-2xl">
              <Label className="text-xs font-bold text-slate-700">
                {isRtl ? 'رقم واتساب المرسِل لتنبيهات طلبات تسجيل العيادات' : 'WhatsApp sender for new clinic request alerts'}
              </Label>
              <select
                value={trialAlertSenderClinicId}
                onChange={(e) => setTrialAlertSenderClinicId(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800"
              >
                <option value="">{isRtl ? '— بدون إرسال تنبيه —' : '— No alert —'}</option>
                {clinics.map((c: any) => (
                  <option key={c.id} value={c.id}>
                    {(c.clinicName || c.name || c.slug || c.id) + (c.slug ? ` (${c.slug})` : '')}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                {isRtl
                  ? 'لما دكتور يبعت طلب تجربة مجانية، الموقع يبعت رسالة تنبيه لأرقام الدعم المفعّلة فوق من رقم واتساب العيادة دي (لازم يكون رقمها مربوط بـ WP Sender).'
                  : 'When a doctor submits a free-trial request, an alert is sent to the active support numbers above from this clinic\'s WhatsApp number (it must be linked to WP Sender).'}
              </p>
            </div>

              <Button
                onClick={saveGlobalKey}
                disabled={isSavingGlobal}
                className="h-11 px-8 font-black text-xs bg-purple-600 hover:bg-purple-700 text-white rounded-xl shadow-md cursor-pointer"
              >
                {isSavingGlobal ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'حفظ إعدادات المنصة' : 'Save Platform Settings')}
              </Button>
            </div>
          </div>
        </motion.div>
      )}

      {/* 7. Modal for Previewing Uploaded Prescription Template */}
      <LatchedModal value={previewTemplateModal} onClose={() => setPreviewTemplateModal(null)} size="lg" mobile="sheet" dir={dir}>{(previewTemplateModal) => (<>
            <ModalHeader icon={<FileSignature />} title={isRtl ? 'معاينة ورقة الروشتة المعتمدة للعيادة' : 'Clinic prescription sheet preview'} />
            <div className="yc-body space-y-4">
            <div className="max-h-[500px] overflow-auto rounded-xl border bg-slate-50 dark:bg-[#07162D] p-3 flex flex-col items-center justify-center min-h-[220px]">
              {previewTemplateModal.toLowerCase().endsWith('.pdf') ? (
                <div className="text-center space-y-3 p-4">
                  <FileText className="w-16 h-16 text-primary mx-auto opacity-80" />
                  <p className="text-sm font-bold text-foreground">{isRtl ? 'مستند روشتة بصيغة PDF' : 'PDF prescription document'}</p>
                  <a
                    href={previewTemplateModal}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-primary text-white hover:bg-primary/90 transition-all shadow-xs"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>{isRtl ? 'فتح المستند في نافذة جديدة' : 'Open the document in a new window'}</span>
                  </a>
                </div>
              ) : (
                <div className="w-full flex flex-col items-center justify-center">
                  <img
                    src={previewTemplateModal}
                    alt="Prescription Template Preview"
                    className="max-h-[460px] object-contain rounded-lg shadow-sm"
                    onError={(e) => {
                      const target = e.currentTarget
                      target.style.display = 'none'
                      const fallback = target.parentElement?.querySelector('.prescription-img-fallback')
                      if (fallback) (fallback as HTMLElement).style.display = 'flex'
                    }}
                  />
                  <div className="prescription-img-fallback hidden flex-col items-center text-center space-y-3 p-4">
                    <FileText className="w-14 h-14 text-muted-foreground mx-auto opacity-70" />
                    <p className="text-sm font-bold text-foreground">{isRtl ? 'الملف المرفوع ليس صورة قابلة للعرض المباشر أو تعذر تحميلها' : 'The uploaded file is not a viewable image or could not be loaded'}</p>
                    <a
                      href={previewTemplateModal}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-primary text-white hover:bg-primary/90 transition-all"
                    >
                      <ExternalLink className="w-4 h-4" />
                      <span>{isRtl ? 'فتح الملف أو تنزيله' : 'Open or download the file'}</span>
                    </a>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <Button
                size="sm"
                onClick={() => setPreviewTemplateModal(null)}
                className="rounded-xl text-xs font-bold bg-[#087CF4] hover:bg-[#0662C4] text-white"
              >
                {isRtl ? 'إغلاق المعاينة' : 'Close preview'}
              </Button>
            </div>
          </div></>)}</LatchedModal>

      {/* Central Interactive Branch Manager for Platform Owner */}
      {selectedBranchesModal && (
        <OwnerBranchManager
          clinics={clinics}
          initialClinicId={selectedBranchesModal.clinic?.id}
          onClose={() => setSelectedBranchesModal(null)}
        />
      )}

      {/* Audited Clinic Deletion Modal */}
      <LatchedModal value={deletionModal} onClose={() => setDeletionModal(null)} size="md" mobile="sheet" dir={dir} className="p-6 space-y-4 overflow-y-auto" tone="danger" showClose={false} dismissible={!deletionModal?.executing}>{(deletionModal) => (<>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-red-600 dark:text-red-400">
                الحذف الكامل والموثق للعيادة
              </h3>
              <button
                type="button"
                disabled={deletionModal.executing}
                onClick={() => setDeletionModal(null)}
                className="text-xs font-bold text-slate-400 hover:text-slate-600"
              >
                إغلاق
              </button>
            </div>

            {deletionModal.loading && (
              <p className="text-xs font-medium text-slate-500 py-6 text-center">
                جاري جرد جميع السجلات والملفات والمهام المعلقة المرتبطة بالعيادة...
              </p>
            )}

            {deletionModal.error && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 font-bold">
                {deletionModal.error}
              </div>
            )}

            {deletionModal.inventory && !deletionModal.jobResult?.verified && (
              <div className="space-y-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0E2342] border border-slate-200 dark:border-[#1E3A5F] space-y-1">
                  <p className="font-black text-slate-800 dark:text-white">
                    {deletionModal.inventory.clinicName} ({deletionModal.inventory.slug})
                  </p>
                  <p className="text-slate-500">
                    إجمالي السجلات المتأثرة: <strong>{deletionModal.inventory.totalRecords}</strong> | ملفات الوسائط:{' '}
                    <strong>{deletionModal.inventory.totalMediaFiles}</strong> | مهام معلقة سيتم إلغاؤها:{' '}
                    <strong>{deletionModal.inventory.pendingTasksCount}</strong>
                  </p>
                </div>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deletionModal.backupVerified}
                    onChange={(e) =>
                      setDeletionModal((p) => (p ? { ...p, backupVerified: e.target.checked } : null))
                    }
                  />
                  <span>أؤكد التحقق من وجود نسخة احتياطية معتمدة قبل الحذف النهائي</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deletionModal.retentionAck}
                    onChange={(e) =>
                      setDeletionModal((p) => (p ? { ...p, retentionAck: e.target.checked } : null))
                    }
                  />
                  <span>أوافق على الاحتفاظ بسجل التدقيق القانوني الأدنى لمدة {deletionModal.inventory.retentionPolicy?.auditRetentionDays || 1825} يوماً</span>
                </label>

                <div className="space-y-1">
                  <label className="font-bold block">
                    اكتب معرف الرابط (<code className="font-mono">{deletionModal.inventory.slug}</code>) لتأكيد الحذف:
                  </label>
                  <input
                    type="text"
                    value={deletionModal.confirmSlug}
                    onChange={(e) =>
                      setDeletionModal((p) => (p ? { ...p, confirmSlug: e.target.value } : null))
                    }
                    placeholder={deletionModal.inventory.slug}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-[#1E3A5F] bg-transparent font-mono text-xs"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={deletionModal.executing}
                    onClick={() => setDeletionModal(null)}
                  >
                    إلغاء
                  </Button>
                  <Button
                    size="sm"
                    disabled={
                      deletionModal.executing ||
                      !deletionModal.backupVerified ||
                      !deletionModal.retentionAck ||
                      deletionModal.confirmSlug.trim().toLowerCase() !== deletionModal.inventory.slug
                    }
                    onClick={executeAuditedClinicDeletion}
                    className="bg-red-600 hover:bg-red-700 text-white"
                  >
                    {deletionModal.executing ? 'جاري التنفيذ والتحقق...' : 'تنفيذ الحذف الكامل'}
                  </Button>
                </div>
              </div>
            )}

            {deletionModal.jobResult?.verified && (
              <div className="space-y-3 text-xs">
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 font-bold">
                  تم الحذف الكامل والتحقق من بقاء 0 سجلات نشطة. تم حفظ سجل التدقيق القانوني.
                </div>
                <div className="flex justify-end">
                  <Button size="sm" onClick={() => setDeletionModal(null)}>
                    تم
                  </Button>
                </div>
              </div>
            )}
          </>)}</LatchedModal>

      {/* Platform Owner Footer */}
      <footer className="mt-12 pt-6 border-t border-[#E5EAF0] dark:border-[#1E3A5F] text-center text-xs text-slate-400 font-medium">
        {isRtl ? 'جميع الحقوق محفوظة YallaCodeX 2026' : 'All rights reserved YallaCodeX 2026'}
      </footer>

    </div>
  )
}
