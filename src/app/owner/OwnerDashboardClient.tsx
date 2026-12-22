'use client'

import { useState, useEffect, useMemo } from 'react'
import { LandingPageManager } from '@/components/owner/LandingPageManager'
import { useOwnerNavigation } from '@/components/owner/OwnerNavigationContext'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import {
  Plus, Trash2, Building, CheckCircle2, Edit, FileSignature, MessageSquare, Search, ExternalLink,
  Power, AlertCircle, Clock, Users, Copy, FileSpreadsheet, Stethoscope, Building2, CreditCard,
  DollarSign, FileText,
} from 'lucide-react'
import { ClinicRequestsManager, type ClinicRegistrationRequest } from '@/components/owner/ClinicRequestsManager'
import { OwnerWhatsAppManager } from '@/components/owner/OwnerWhatsAppManager'
import { OwnerReferralsAdmin } from '@/components/owner/OwnerReferralsAdmin'
import { OwnerCampaignsManager } from '@/components/owner/OwnerCampaignsManager'
import { OwnerHome } from '@/components/owner/OwnerHome'
import { db } from '@/lib/firebase'
import { collection, addDoc, getDocs, updateDoc, doc, setDoc, onSnapshot, query } from 'firebase/firestore'
import { Switch } from '@/components/ui/switch'
import { hashPassword } from '@/lib/auth-crypto'
import { recordAuditLog } from '@/lib/audit-logger'
import { createClinicNotification } from '@/lib/notificationService'
import { exportDoctorsExcel, exportExpiringSubscriptionsExcel } from '@/lib/excelExport'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { clinicToForm, formToClinicPatch, type ClinicForm } from '@/lib/owner-clinic-form'
import { ownerFeaturesRequest } from '@/lib/owner-api'
import { OwnerClinicEditor } from '@/components/owner/OwnerClinicEditor'
import { OwnerFeaturesManager } from '@/components/owner/OwnerFeaturesManager'
import { OwnerPackages } from '@/components/owner/OwnerPackages'
import { OwnerClinicDeletion } from '@/components/owner/OwnerClinicDeletion'
import { OwnerPlatformSettings } from '@/components/owner/OwnerPlatformSettings'
import { useLanguage } from '@/context/LanguageContext'
import { cleanPhoneForWhatsApp } from '@/lib/countryPhoneHelper'
import { syncClinicScheduleToMainBranch, formatWeeklyScheduleSummary } from '@/lib/branchService'
import OwnerBranchManager from '@/components/owner/OwnerBranchManager'
import { serverMessage, doctorDisplayName } from '@/lib/utils'
import { findAreaById } from '@/data/egyptGeographicData'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { LatchedModal, Modal, ModalHeader } from '@/components/ui/modal'
import { ActionMenu } from '@/components/common/ActionMenu'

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

/** Owner payment changes go through the server (referral confirmation / refund hooks). */
async function ownerClinicPayment(clinicId: string, body: Record<string, unknown>) {
  const res = await fetch(`/api/owner/clinics/${encodeURIComponent(clinicId)}/payment`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data?.success) throw new Error(typeof data?.error === 'string' ? data.error : `HTTP_${res.status}`)
  return data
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
  const { dir, isRtl, tDynamic } = useLanguage()
  const currency = isRtl ? 'ج.م' : 'EGP'
  const numLocale = isRtl ? 'ar-EG' : 'en-US'
  const [clinics, setClinics] = useState<any[]>([])
  const {
    activeTab,
    setActiveTab,
    setNewRequestsCount,
  } = useOwnerNavigation()
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedRequestIdForCreation, setSelectedRequestIdForCreation] = useState<string | null>(null)
  const [allTrialRequests, setAllTrialRequests] = useState<any[]>([])
  const [filterMode, setFilterMode] = useState<'all' | 'active' | 'inactive' | 'ai-on' | 'ai-off'>('all')

  // Doctors Tab State
  const [doctorsSearchQuery, setDoctorsSearchQuery] = useState('')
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

    const slug = (req.clinicName || req.doctorName || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'clinic-' + Date.now().toString(36)

    // Generate strong initial password
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%'
    const rnd = new Uint8Array(9)
    crypto.getRandomValues(rnd)
    const password = [...rnd].map((n) => chars[n % chars.length]).join('')

    setEditingId(null)
    setSelectedRequestIdForCreation(req.id)
    // Photos and location the doctor sent with the request appear on the
    // clinic's public page (doctor photo = hero image, map = clinic map link).
    populateClinicForm({
      clinicName: req.clinicName || '',
      doctorName: req.doctorName || '',
      doctorEmail: req.email || '',
      doctorPhone: req.phone || '',
      clinicPhone: req.phone || '',
      specialty: req.specialty || '',
      clinicAddress: [req.governorate, req.city, req.address].filter(Boolean).join(' - '),
      heroImage: req.doctorPhotoUrl || '',
      mapsLink: req.mapsLink || '',
      slug,
    }, { doctorPassword: password })

    setActiveTab('add')
    toast.success(isRtl ? `تم استيراد بيانات طلب ${req.doctorName} بنجاح!` : `Request data for ${req.doctorName} imported!`)
  }

  // Real Clinic Branches State
  const [allBranchesList, setAllBranchesList] = useState<any[]>([])
  const [selectedBranchesModal, setSelectedBranchesModal] = useState<{ clinic: any; branches: any[] } | null>(null)

  // Packages Management State
  const [packages, setPackages] = useState<any[]>([])
  const [showPackagesInClinics, setShowPackagesInClinics] = useState<boolean>(true)
  const [isTogglingPackagesVisibility, setIsTogglingPackagesVisibility] = useState<boolean>(false)

  /** Features hidden for every clinic (Features page). */
  const [platformHidden, setPlatformHidden] = useState<string[]>([])

  /** The open clinic editor; `key` restarts it with fresh values. */
  const [editor, setEditor] = useState<{ key: number; form: ClinicForm } | null>(null)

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

  const [isLoading, setIsLoading] = useState(false)

  const editingClinic = editingId ? clinics.find((c) => c.id === editingId) || null : null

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
    try {
      const snap = await getDocs(collection(db, 'clinics'))
      setClinics(snap.docs.map(d => ({ id: d.id, ...d.data() })))
    } catch (err) {
      console.error(err)
    } finally {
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
    ownerFeaturesRequest().then((data) => setPlatformHidden(data.hiddenFeatures || [])).catch(() => {})

    const unsubClinics = onSnapshot(
      collection(db, 'clinics'),
      (snap) => {
        setClinics(snap.docs.map(d => ({ id: d.id, ...d.data() })))
      },
      (err) => {
        console.error(err)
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
      toast.error((isRtl ? 'حدث خطأ أثناء تصدير الإكسيل: ' : 'Excel export failed: ') + (err?.message || ''))
    }
  }

  const handleExportExpiring = async () => {
    try {
      toast.info((isRtl ? 'جاري إعداد شيت الاشتراكات التي أوشكت على الانتهاء...' : 'Preparing the expiring subscriptions sheet...'))
      await exportExpiringSubscriptionsExcel(clinics, packages)
      toast.success((isRtl ? 'تم تصدير شيت الاشتراكات التي قربت تخلص بنجاح!' : 'Expiring subscriptions sheet exported!'))
    } catch (err: any) {
      toast.error((isRtl ? 'حدث خطأ أثناء تصدير الإكسيل: ' : 'Excel export failed: ') + (err?.message || ''))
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

      // Server records the payment so referral confirmation runs in the same step.
      await ownerClinicPayment(paymentModalClinic.id, {
        action: 'settle', amount, price: numericPrice, method: settleMethod, paidAt: settleDate, notes: settleNotes.trim(),
      })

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
      toast.error((isRtl ? 'حدث خطأ أثناء حفظ السداد: ' : 'Error saving the payment: ') + (err?.message || ''))
    } finally {
      setIsSubmittingPayment(false)
    }
  }

  const handleResetSettlement = async () => {
    if (!paymentModalClinic) return
    if (!(await confirmDialog({ title: isRtl ? `هل أنت متأكد من إلغاء سداد اشتراك عيادة (${paymentModalClinic.clinicName}) وتعيينها كغير مسددة؟` : `Cancel the subscription payment for (${paymentModalClinic.clinicName}) and mark it as unpaid?`, tone: 'danger', confirmLabel: isRtl ? 'أيوه، كمّل' : 'Yes, continue' }))) return
    setIsSubmittingPayment(true)
    try {
      await ownerClinicPayment(paymentModalClinic.id, { action: 'reset' })
      toast.info(isRtl ? `تم إلغاء السداد وتعيين عيادة ${paymentModalClinic.clinicName} كغير مسددة ⚠️` : `Payment cancelled; ${paymentModalClinic.clinicName} marked as unpaid ⚠️`)
      setPaymentModalClinic(null)
    } catch (err: any) {
      toast.error((isRtl ? 'حدث خطأ أثناء إلغاء السداد: ' : 'Error cancelling the payment: ') + (err?.message || ''))
    } finally {
      setIsSubmittingPayment(false)
    }
  }

  const handleResetAiCount = async (clinicId: string) => {
    if (!(await confirmDialog({ title: (isRtl ? 'هل أنت متأكد من تصفير عداد ردود الذكاء الاصطناعي لهذه العيادة؟' : 'Are you sure you want to reset this clinic\'s AI reply counter?'), tone: 'danger', confirmLabel: isRtl ? 'أيوه، كمّل' : 'Yes, continue' }))) return
    try {
      await updateDoc(doc(db, 'clinics', clinicId), { aiResponsesCount: 0 })
      toast.success((isRtl ? 'تم تصفير عداد ردود الذكاء الاصطناعي بنجاح!' : 'AI reply counter reset!'))
    } catch (err: any) {
      toast.error((isRtl ? 'حدث خطأ أثناء تصفير العداد: ' : 'Error resetting the counter: ') + (err?.message || ''))
    }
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
      toast.error((isRtl ? 'حدث خطأ أثناء حفظ حالة عرض الباقات: ' : 'Error saving the package display setting: ') + (err?.message || ''))
    } finally {
      setIsTogglingPackagesVisibility(false)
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
      toast.error((isRtl ? 'فشل تصدير النسخة الاحتياطية: ' : 'Backup export failed: ') + (err?.message || ''))
    }
  }

  /** Copies the platform-wide hidden list to the clinic and refreshes its live copy. */
  const syncClinicFeatures = (clinicId: string) =>
    ownerFeaturesRequest({ scope: 'sync', clinicId }).catch(() => {
      toast.warning(isRtl ? 'العيادة اتحفظت. ممكن التعديل ياخد دقايق لحد ما يظهر عندها.' : 'The clinic was saved. It may take a few minutes to show there.')
    })

  const handleSaveClinic = async (form: ClinicForm) => {
    setIsLoading(true)
    const clinic = editingClinic
    const { clinicName, doctorName, doctorPhone, clinicAddress } = form
    const clinicPhone = form.phones[0]?.phone || ''
    const slug = form.slug.trim().toLowerCase()

    try {
      if (!editingId && clinics.some(c => c.slug === slug)) {
        toast.error((isRtl ? 'رابط العيادة مستخدم بالفعل، اختار رابط تاني.' : 'This clinic link is already in use. Please choose another one.'))
        return
      }

      // Usernames are optional aliases and must be globally unique.
      // Keep passwords as hashes; an empty password field never resets the account.
      const aliases = [form.doctorUsername.trim().toLowerCase(), form.assistantUsername.trim().toLowerCase()].filter(Boolean)
      if (aliases.some(a => !/^[a-z0-9._-]{3,32}$/.test(a)) ||
          new Set(aliases).size !== aliases.length ||
          clinics.some(c => c.id !== editingId && [c.doctorUsername, c.assistantUsername, c.doctorEmail, c.assistantEmail].some(
            (v: unknown) => typeof v === 'string' && aliases.includes(v.trim().toLowerCase())
          ))) {
        toast.error((isRtl ? 'اسم المستخدم لازم يكون فريد، من 3 إلى 32 حرف إنجليزي أو رقم أو نقطة أو شرطة.' : 'Username must be unique, 3 to 32 English letters, digits, dots or dashes.'))
        return
      }

      // Preserve existing credential hashes when editing unrelated clinic
      // settings. Leaving the password boxes empty must never reset login.
      const accountChanges = {
        ...(form.doctorPassword ? { doctorPasswordHash: await hashPassword(form.doctorPassword), doctorPassword: '' } : {}),
        ...(form.assistantPassword ? { assistantPasswordHash: await hashPassword(form.assistantPassword), assistantPassword: '' } : {}),
      }
      const initial = editor?.form || form
      const patch = formToClinicPatch(form, clinic, initial, packages.find((p) => p.name === form.packageName) || null)
      const loginChanged = Boolean(clinic) && (['doctorEmail', 'doctorUsername', 'assistantEmail', 'assistantUsername'] as const).some(
        (key) => patch[key] !== undefined && String(patch[key]) !== String(clinic?.[key] || '').toLowerCase())
      const scheduleChanged = patch.weeklySchedule !== undefined
      const newMessage = typeof patch.ownerMessage === 'string' ? patch.ownerMessage.trim() : ''
      const clinicData: Record<string, any> = {
        ...patch,
        ...(scheduleChanged ? { workingHours: formatWeeklyScheduleSummary(form.weeklySchedule, true) } : {}),
        ...accountChanges,
        ...(Object.keys(accountChanges).length > 0 || loginChanged ? { credentialsVersion: Date.now() } : {}),
        ...(clinic ? {} : { slug, aiResponsesCount: 0 }),
        updatedAt: new Date().toISOString(),
      }

      if (editingId) {
        await updateDoc(doc(db, 'clinics', editingId), clinicData)
        await syncClinicScheduleToMainBranch(
          editingId,
          scheduleChanged ? form.weeklySchedule : undefined,
          scheduleChanged ? clinicData.workingHours : undefined,
          {
            ...(patch.clinicAddress !== undefined ? { address: clinicAddress } : {}),
            ...(patch.mapsLink !== undefined ? { mapsLink: form.mapsLink } : {}),
            ...(patch.clinicPhone !== undefined ? { phone: clinicPhone } : {}),
            ...(patch.maxDailyBookings !== undefined ? { maxDailyBookings: form.maxDailyBookings } : {}),
          }
        )
        await syncClinicFeatures(editingId)
        if (newMessage) {
          await createClinicNotification({
            clinicId: editingId,
            recipientType: 'staff',
            recipientTarget: editingId,
            title: 'رسالة إدارية من مالك المنصة 📢',
            body: newMessage,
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
        toast.success((isRtl ? 'التعديلات اتحفظت' : 'Changes saved'))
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

            // Invite-link requests get the referral trial (e.g. 14 days) on the server.
            const linkRes = await fetch('/api/owner/referrals', {
              method: 'POST',
              credentials: 'same-origin',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'link', requestId: selectedRequestIdForCreation, clinicId: newDoc.id }),
            }).then((r) => r.json()).catch(() => null)
            if (linkRes?.linked) {
              toast.success(isRtl ? `العيادة اتربطت بدعوة زمالة، وتجربتها لحد ${linkRes.trialEnds}` : `Linked to a referral invite; trial until ${linkRes.trialEnds}`)
            }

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

        await syncClinicFeatures(newDoc.id)
        if (newMessage) {
          await createClinicNotification({
            clinicId: newDoc.id,
            recipientType: 'staff',
            recipientTarget: newDoc.id,
            title: 'رسالة إدارية من مالك المنصة 📢',
            body: newMessage,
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

      setEditingId(null)
      setEditor(null)
      loadClinics()
      setActiveTab('clinics')
    } catch (err: any) {
      toast.error((isRtl ? 'حدث خطأ أثناء حفظ البيانات: ' : 'Error saving the data: ') + (err?.message || ''))
    } finally {
      setIsLoading(false)
    }
  }

  /**
   * Opens the editor form from a clinic document. Passing {} gives the defaults
   * of a brand-new clinic, so "Add clinic" can never inherit the fields of the
   * clinic that was edited before.
   */
  const populateClinicForm = (c: any, extra: Partial<ClinicForm> = {}) => {
    setEditor({ key: Date.now(), form: { ...clinicToForm(c, getLocalDate()), ...extra } })
  }

  const handleEdit = (c: any) => {
    setEditingId(c.id)
    setSelectedRequestIdForCreation(null)
    populateClinicForm(c)
    setActiveTab('add')
  }

  /** Opens an empty editor for a new clinic. */
  const startNewClinic = () => {
    setEditingId(null)
    setSelectedRequestIdForCreation(null)
    populateClinicForm({})
    setActiveTab('add')
  }

  /** Leaves the editor without saving and clears the form. */
  const cancelEdit = () => {
    setEditingId(null)
    setSelectedRequestIdForCreation(null)
    setEditor(null)
    setActiveTab('clinics')
  }

  const toggleStatus = async (id: string, currentStatus: boolean, clinicLabel = '') => {
    if (currentStatus) {
      const ok = await confirmDialog({
        title: isRtl ? `إيقاف ${clinicLabel || 'العيادة'}؟` : `Pause ${clinicLabel || 'this clinic'}?`,
        description: isRtl
          ? 'سيتوقف الحجز ودخول فريق العيادة حتى تعيد تفعيلها. لا يتم حذف أي بيانات.'
          : 'Booking and staff sign-in stop until you activate it again. No data is deleted.',
        confirmLabel: isRtl ? 'إيقاف العيادة' : 'Pause clinic',
        tone: 'warning',
      })
      if (!ok) return
    }
    try {
      await updateDoc(doc(db, 'clinics', id), { isActive: !currentStatus })
      toast.success(currentStatus ? (isRtl ? 'تم إيقاف العيادة مؤقتاً' : 'Clinic paused') : (isRtl ? 'تم تفعيل العيادة للعمل' : 'Clinic activated'))
    } catch (err) {
      toast.error((isRtl ? 'حدث خطأ أثناء التحديث' : 'An error occurred while updating'))
    }
  }

  // Instant AI toggle with optimistic update & immediate Firestore persist
  const toggleClinicAi = async (id: string, currentAi: boolean) => {
    const nextAi = !currentAi
    try {
      const data = await ownerFeaturesRequest({ scope: 'clinic', clinicId: id, features: { ai: nextAi } })
      setClinics(prev => prev.map(c => c.id === id ? { ...c, ...data.clinic } : c))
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

  const [deletingClinicId, setDeletingClinicId] = useState<string | null>(null)
  const deleteClinic = (id: string) => setDeletingClinicId(id)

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

  /** Opens the billing page with the payment form for one clinic (or the first unpaid one). */
  const openPaymentFor = (c: any | null) => {
    const target = c || clinics.find((x) => {
      const price = resolveDoctorNumericPrice(x, packages)
      return Number(x.paidAmount ?? (x.isPaid ? price : 0)) < price
    }) || clinics[0] || null
    if (!target) {
      toast.error(isRtl ? 'لا توجد عيادات مسجلة بعد.' : 'No clinics registered yet.')
      return
    }
    setActiveTab('doctors')
    handleOpenPaymentModal(target)
  }

  return (
    <div className="motion-page space-y-5 pb-16 font-sans text-[#182230] transition-colors dark:text-slate-100 w-full min-w-0 max-w-full overflow-x-clip" dir={dir} key={activeTab}>
      
      {activeTab === 'home' && (
        <OwnerHome
          clinics={clinics}
          requests={allTrialRequests}
          priceOf={(c) => resolveDoctorNumericPrice(c, packages)}
          totalRemaining={financialSummary.totalRemaining}
          onNavigate={setActiveTab}
          onOpenBilling={(f) => {
            setPaymentFilter(f)
            setActiveTab('doctors')
          }}
          onOpenClinics={(f) => {
            setFilterMode(f)
            setSearchQuery('')
            setActiveTab('clinics')
          }}
          onAddClinic={startNewClinic}
          onEditClinic={handleEdit}
          onRecordPayment={openPaymentFor}
          onCreateFromRequest={handleCreateClinicFromRequest}
          onExportBackup={handleExportBackup}
        />
      )}

      {/* 4. TAB 1: Clinics List with Instant AI Toggle */}
      {activeTab === 'landing' && <LandingPageManager />}

      {activeTab === 'clinic-requests' && (
        <ClinicRequestsManager
          onCreateClinicFromRequest={handleCreateClinicFromRequest}
        />
      )}

      {activeTab === 'whatsapp' && <OwnerWhatsAppManager />}

      {activeTab === 'campaigns' && <OwnerCampaignsManager />}
      {activeTab === 'referrals' && <OwnerReferralsAdmin />}

      {activeTab === 'clinics' && (
        <div className="space-y-4" data-owner-page="clinics">
          {/* Toolbar: search, status filter, add */}
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-white/10 dark:bg-card md:flex-row md:items-center">
            <div className="relative min-w-0 flex-1 md:max-w-md">
              <Search className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isRtl ? 'ابحث باسم العيادة أو الطبيب أو الهاتف أو الرابط' : 'Search by clinic, doctor, phone or link'}
                aria-label={isRtl ? 'بحث في العيادات' : 'Search clinics'}
                className="h-10 rounded-xl border-slate-200 bg-slate-50/60 ps-10 text-sm dark:border-white/10 dark:bg-white/5"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/5" role="tablist" aria-label={isRtl ? 'تصفية العيادات' : 'Filter clinics'}>
              {([
                { id: 'all', label: isRtl ? 'الكل' : 'All', count: clinics.length },
                { id: 'active', label: isRtl ? 'نشطة' : 'Active', count: clinics.filter((c) => c.isActive !== false).length },
                { id: 'inactive', label: isRtl ? 'موقوفة' : 'Paused', count: clinics.filter((c) => c.isActive === false).length },
                { id: 'ai-off', label: isRtl ? 'AI مقفول' : 'AI off', count: clinics.filter((c) => c.aiEnabled === false).length },
              ] as const).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={filterMode === f.id}
                  onClick={() => setFilterMode(f.id)}
                  className={`motion-press inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                    filterMode === f.id
                      ? 'bg-white text-[#061A38] shadow-sm dark:bg-white/15 dark:text-white'
                      : 'text-slate-500 hover:text-[#061A38] dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {f.label}
                  <span className="tabular-nums text-[0.625rem] opacity-60">{f.count}</span>
                </button>
              ))}
            </div>
            <Button
              type="button"
              onClick={startNewClinic}
              data-primary=""
              className="h-10 shrink-0 cursor-pointer rounded-xl bg-[#087CF4] px-4 text-sm font-black text-white hover:bg-[#0769D1] md:ms-auto"
            >
              <Plus className="size-4" />
              {isRtl ? 'إضافة عيادة' : 'Add clinic'}
            </Button>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-card">
            {filteredClinics.length === 0 ? (
              <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
                <span className="grid size-12 place-items-center rounded-2xl bg-[#087CF4]/10 text-[#087CF4]">
                  <Building className="size-6" />
                </span>
                <p className="text-sm font-black text-[#061A38] dark:text-white">
                  {clinics.length === 0 ? (isRtl ? 'لا توجد عيادات مسجلة بعد' : 'No clinics yet') : (isRtl ? 'لا توجد نتائج' : 'No results')}
                </p>
                <p className="max-w-sm text-xs text-slate-500">
                  {clinics.length === 0
                    ? (isRtl ? 'أضف أول عيادة أو حوّل طلب انضمام إلى عيادة.' : 'Add the first clinic or turn a join request into a clinic.')
                    : (isRtl ? 'جرّب كلمة بحث أخرى أو اعرض كل العيادات.' : 'Try another search or show every clinic.')}
                </p>
                {clinics.length === 0 ? (
                  <Button type="button" onClick={startNewClinic} className="cursor-pointer rounded-xl bg-[#087CF4] text-white hover:bg-[#0769D1]">
                    <Plus className="size-4" /> {isRtl ? 'إضافة عيادة' : 'Add clinic'}
                  </Button>
                ) : (
                  <Button type="button" variant="outline" onClick={() => { setSearchQuery(''); setFilterMode('all') }} className="cursor-pointer rounded-xl">
                    {isRtl ? 'عرض كل العيادات' : 'Show all clinics'}
                  </Button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-start text-xs">
                  <thead className="border-b border-slate-100 bg-slate-50/70 text-[0.6875rem] font-bold text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3 text-start">{isRtl ? 'العيادة' : 'Clinic'}</th>
                      <th className="px-4 py-3 text-start">{isRtl ? 'الحالة والاشتراك' : 'Status & subscription'}</th>
                      <th className="px-4 py-3 text-start">{isRtl ? 'الفروع' : 'Branches'}</th>
                      <th className="px-4 py-3 text-center">{isRtl ? 'المساعد الذكي' : 'AI assistant'}</th>
                      <th className="px-4 py-3 text-end">{isRtl ? 'إجراءات' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                    {filteredClinics.map((c) => {
                      const hasAi = c.aiEnabled !== false
                      const isOn = c.isActive !== false
                      const exp = getDoctorExpirationInfo(c.expirationDate, isOn, isRtl)
                      const realBranches = getClinicRealBranches(c)
                      const site = `https://${c.slug}.yalla-clinic.com`
                      return (
                        <tr key={c.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-white/[0.03]" data-clinic-row={c.slug}>
                          <td className="px-4 py-3">
                            <button type="button" onClick={() => handleEdit(c)} className="group block max-w-[22rem] cursor-pointer text-start">
                              <span className="block truncate text-sm font-black text-[#061A38] group-hover:text-[#087CF4] dark:text-white">{c.clinicName || c.slug}</span>
                              <span className="block truncate text-[0.6875rem] font-medium text-slate-500">
                                {c.doctorName ? doctorDisplayName(c.doctorName, isRtl) : (isRtl ? 'طبيب العيادة' : 'Clinic doctor')}
                                {c.specialty ? ` · ${tDynamic(c.specialty)}` : ''}
                              </span>
                              <span className="mt-0.5 block truncate font-mono text-[0.625rem] text-slate-400" dir="ltr">{c.slug}.yalla-clinic.com</span>
                            </button>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col items-start gap-1">
                              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[0.6875rem] font-black ${isOn ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-slate-300'}`}>
                                <span className={`size-1.5 rounded-full ${isOn ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                                {isOn ? (isRtl ? 'نشطة' : 'Active') : (isRtl ? 'موقوفة' : 'Paused')}
                              </span>
                              <span className={`text-[0.6875rem] font-semibold ${exp.isExpired ? 'text-rose-600' : exp.daysLeft !== null && exp.daysLeft <= 7 ? 'text-amber-600' : 'text-slate-500'}`}>
                                {exp.text}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => setSelectedBranchesModal({ clinic: c, branches: realBranches })}
                              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100 hover:text-[#087CF4] dark:text-slate-300 dark:hover:bg-white/10"
                            >
                              <Building2 className="size-3.5" />
                              <span className="tabular-nums">{realBranches.length}</span>
                              <span className="text-slate-400">/ {c.maxBranches || 1}</span>
                            </button>
                          </td>
                          <td className="px-4 py-3 text-center">
                            <Switch
                              checked={hasAi}
                              onCheckedChange={() => toggleClinicAi(c.id, hasAi)}
                              aria-label={(isRtl ? 'المساعد الذكي لعيادة ' : 'AI assistant for ') + (c.clinicName || c.slug)}
                            />
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => handleEdit(c)}
                                className="h-8 cursor-pointer rounded-lg px-3 text-xs font-bold"
                              >
                                <Edit className="size-3.5" />
                                {isRtl ? 'تعديل' : 'Edit'}
                              </Button>
                              <ActionMenu
                                label={isRtl ? 'إجراءات أخرى' : 'More actions'}
                                items={[
                                  { key: 'booking', label: isRtl ? 'فتح صفحة الحجز' : 'Open booking page', icon: <ExternalLink className="size-4" />, href: site, target: '_blank' },
                                  { key: 'patient', label: isRtl ? 'فتح بوابة المرضى' : 'Open patient portal', icon: <Users className="size-4" />, href: `${site}/patient`, target: '_blank' },
                                  { key: 'admin', label: isRtl ? 'فتح لوحة الطبيب' : 'Open doctor dashboard', icon: <Stethoscope className="size-4" />, href: `${site}/admin`, target: '_blank' },
                                  {
                                    key: 'copy',
                                    label: isRtl ? 'نسخ رابط العيادة' : 'Copy clinic link',
                                    icon: <Copy className="size-4" />,
                                    onSelect: () => {
                                      navigator.clipboard.writeText(site).then(
                                        () => toast.success(isRtl ? 'تم نسخ رابط العيادة' : 'Clinic link copied'),
                                        () => toast.error(isRtl ? 'تعذر النسخ' : 'Could not copy'),
                                      )
                                    },
                                  },
                                  { key: 'pay', label: isRtl ? 'تسجيل سداد' : 'Record payment', icon: <CreditCard className="size-4" />, onSelect: () => openPaymentFor(c) },
                                  { key: 'branches', label: isRtl ? 'الفروع' : 'Branches', icon: <Building2 className="size-4" />, onSelect: () => setSelectedBranchesModal({ clinic: c, branches: realBranches }) },
                                  { key: 'rx', label: isRtl ? 'معاينة قالب الروشتة' : 'Preview prescription template', icon: <FileSignature className="size-4" />, onSelect: () => setPreviewTemplateModal(c.prescriptionTemplateUrl), hidden: !c.prescriptionTemplateUrl },
                                  {
                                    key: 'status',
                                    label: isOn ? (isRtl ? 'إيقاف العيادة' : 'Pause clinic') : (isRtl ? 'تفعيل العيادة' : 'Activate clinic'),
                                    icon: <Power className="size-4" />,
                                    tone: isOn ? 'warning' : 'success',
                                    onSelect: () => toggleStatus(c.id, isOn, c.clinicName || c.slug),
                                  },
                                  { key: 'delete', label: isRtl ? 'حذف العيادة' : 'Delete clinic', icon: <Trash2 className="size-4" />, tone: 'danger', onSelect: () => deleteClinic(c.id) },
                                ]}
                              />
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: Doctors Accounts & Schedules */}
      {activeTab === 'doctors' && (
        <div className="space-y-4" data-owner-page="billing">
          {/* Money summary: each card filters the table */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {([
              { key: 'all', label: isRtl ? 'إجمالي المستحق' : 'Total due', value: financialSummary.totalDue, sub: isRtl ? `اشتراكات ${clinics.length} عيادة` : `${clinics.length} clinic subscriptions`, tone: 'text-[#061A38] dark:text-white', ring: 'bg-[#087CF4]/10 text-[#087CF4]', icon: <DollarSign className="size-4" /> },
              { key: 'all', label: isRtl ? 'تم تحصيله' : 'Collected', value: financialSummary.totalCollected, sub: isRtl ? 'مبالغ استلمتها بالفعل' : 'Already received', tone: 'text-emerald-600 dark:text-emerald-400', ring: 'bg-emerald-500/10 text-emerald-600', icon: <CheckCircle2 className="size-4" /> },
              { key: 'unpaid', label: isRtl ? 'متبقي لم يُحصّل' : 'Outstanding', value: financialSummary.totalRemaining, sub: financialSummary.unpaidCount > 0 ? (isRtl ? `${financialSummary.unpaidCount} عيادة لم تسدد بالكامل` : `${financialSummary.unpaidCount} clinics not fully paid`) : (isRtl ? 'كل الاشتراكات مسددة' : 'Everything is paid'), tone: 'text-rose-600 dark:text-rose-400', ring: 'bg-rose-500/10 text-rose-600', icon: <AlertCircle className="size-4" /> },
            ] as const).map((card, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setPaymentFilter(card.key)}
                aria-pressed={i === 2 ? paymentFilter === 'unpaid' : undefined}
                className={`motion-lift flex cursor-pointer flex-col gap-2 rounded-2xl border bg-white p-4 text-start shadow-sm transition-colors dark:bg-card ${i === 2 && paymentFilter === 'unpaid' ? 'border-rose-300 ring-2 ring-rose-500/15' : 'border-slate-200 hover:border-[#087CF4]/40 dark:border-white/10'}`}
              >
                <span className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                  {card.label}
                  <span className={`grid size-8 place-items-center rounded-lg ${card.ring}`}>{card.icon}</span>
                </span>
                <span className={`text-2xl font-black tabular-nums ${card.tone}`}>
                  {card.value.toLocaleString(numLocale)} <span className="text-xs font-bold text-slate-500">{currency}</span>
                </span>
                <span className="text-[0.6875rem] text-slate-500">{card.sub}</span>
              </button>
            ))}
          </div>

          {/* One toolbar: search, filter, payment and exports */}
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-white/10 dark:bg-card lg:flex-row lg:items-center">
            <div className="relative min-w-0 flex-1 lg:max-w-sm">
              <Search className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={doctorsSearchQuery}
                onChange={(e) => setDoctorsSearchQuery(e.target.value)}
                placeholder={isRtl ? 'ابحث باسم الطبيب أو العيادة أو الهاتف' : 'Search by doctor, clinic or phone'}
                aria-label={isRtl ? 'بحث في الاشتراكات' : 'Search subscriptions'}
                className="h-10 rounded-xl border-slate-200 bg-slate-50/60 ps-10 text-sm dark:border-white/10 dark:bg-white/5"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/5" role="tablist" aria-label={isRtl ? 'تصفية الاشتراكات' : 'Filter subscriptions'}>
              {([
                { id: 'all', label: isRtl ? 'الكل' : 'All', count: clinics.length },
                { id: 'unpaid', label: isRtl ? 'لم يسدد' : 'Unpaid', count: financialSummary.unpaidCount },
                { id: 'expiring_soon', label: isRtl ? 'قربت تخلص' : 'Expiring soon', count: financialSummary.expiringSoonCount },
              ] as const).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={paymentFilter === f.id}
                  onClick={() => setPaymentFilter(f.id)}
                  className={`motion-press inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                    paymentFilter === f.id
                      ? 'bg-white text-[#061A38] shadow-sm dark:bg-white/15 dark:text-white'
                      : 'text-slate-500 hover:text-[#061A38] dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {f.label}
                  <span className="tabular-nums text-[0.625rem] opacity-60">{f.count}</span>
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 lg:ms-auto">
              <ActionMenu
                label={isRtl ? 'تصدير Excel' : 'Export to Excel'}
                triggerLabel={isRtl ? 'تصدير Excel' : 'Export Excel'}
                triggerIcon={<FileSpreadsheet className="size-4" />}
                items={[
                  { key: 'all', label: isRtl ? 'كشف الحسابات والتحصيل الكامل' : 'Full accounts & collections statement', icon: <FileSpreadsheet className="size-4" />, onSelect: handleExportDoctors },
                  { key: 'exp', label: isRtl ? 'الاشتراكات اللي قربت تخلص' : 'Expiring subscriptions', icon: <Clock className="size-4" />, onSelect: handleExportExpiring },
                ]}
              />
              <Button
                type="button"
                onClick={() => openPaymentFor(null)}
                data-primary=""
                className="h-10 cursor-pointer rounded-xl bg-[#087CF4] px-4 text-sm font-black text-white hover:bg-[#0769D1]"
              >
                <CreditCard className="size-4" />
                {isRtl ? 'تسجيل سداد' : 'Record payment'}
              </Button>
            </div>
          </div>

          {/* Subscriptions table */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-card">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-start text-xs">
                <thead className="border-b border-slate-100 bg-slate-50/70 text-[0.6875rem] font-bold text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 text-start">{isRtl ? 'الطبيب والعيادة' : 'Doctor & clinic'}</th>
                    <th className="px-4 py-3 text-start">{isRtl ? 'الباقة' : 'Plan'}</th>
                    <th className="px-4 py-3 text-start">{isRtl ? 'الاشتراك' : 'Subscription'}</th>
                    <th className="px-4 py-3 text-start">{isRtl ? 'السداد' : 'Payment'}</th>
                    <th className="px-4 py-3 text-end">{isRtl ? 'إجراءات' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                  {filteredDoctors.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-slate-500">
                        {paymentFilter === 'unpaid'
                          ? (isRtl ? 'لا يوجد أطباء متأخرين عن السداد حالياً.' : 'No doctors are behind on payment right now.')
                          : paymentFilter === 'expiring_soon'
                          ? (isRtl ? 'لا توجد اشتراكات تنتهي قريباً.' : 'No subscriptions expiring soon.')
                          : clinics.length === 0
                          ? (isRtl ? 'لا يوجد أطباء مسجلين حتى الآن.' : 'No doctors registered yet.')
                          : (isRtl ? 'لا توجد نتائج تطابق بحثك.' : 'No results match your search.')}
                        {paymentFilter !== 'all' && (
                          <button type="button" onClick={() => setPaymentFilter('all')} className="ms-2 cursor-pointer font-bold text-[#087CF4] hover:underline">
                            {isRtl ? 'عرض الكل' : 'Show all'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ) : (
                    filteredDoctors.map((c) => {
                      const schedInfo = getDoctorScheduleSummary(c.weeklySchedule, isRtl)
                      const expInfo = getDoctorExpirationInfo(c.expirationDate, c.isActive, isRtl)
                      const numericPrice = resolveDoctorNumericPrice(c, packages)
                      const paid = Number(c.paidAmount ?? (c.isPaid ? numericPrice : 0))
                      const isFullyPaid = paid >= numericPrice
                      const remaining = Math.max(0, numericPrice - paid)
                      const primaryPhone = c.doctorPhone || c.clinicPhone || ''

                      return (
                        <tr key={c.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-white/[0.03]">
                          <td className="px-4 py-3">
                            <p className="truncate text-sm font-black text-[#061A38] dark:text-white">
                              {c.doctorName ? doctorDisplayName(c.doctorName, isRtl) : (isRtl ? 'طبيب العيادة' : 'Clinic doctor')}
                            </p>
                            <p className="truncate text-[0.6875rem] text-slate-500">{c.clinicName}</p>
                            {primaryPhone ? <p className="font-mono text-[0.625rem] text-slate-400" dir="ltr" style={{ textAlign: isRtl ? 'right' : 'left' }}>{primaryPhone}</p> : null}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-bold text-[#061A38] dark:text-white">{tDynamic(c.packageName || 'الباقة الأساسية')}</p>
                            <p className="text-[0.6875rem] tabular-nums text-slate-500">{resolveDoctorPackagePrice(c, packages, isRtl)}</p>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`inline-block rounded-lg border px-2 py-0.5 text-[0.6875rem] font-bold ${expInfo.badgeClass.replace('animate-pulse', '')}`}>{expInfo.text}</span>
                            <p className="mt-0.5 text-[0.6875rem] tabular-nums text-slate-500">
                              {c.expirationDate
                                ? `${isRtl ? 'ينتهي' : 'Ends'} ${new Date(c.expirationDate).toLocaleDateString(numLocale, { timeZone: 'Africa/Cairo' })}`
                                : (isRtl ? 'بدون تاريخ انتهاء' : 'No end date')}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            {isFullyPaid ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[0.6875rem] font-black text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 className="size-3.5" />
                                {isRtl ? 'مسدد بالكامل' : 'Paid in full'}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2.5 py-0.5 text-[0.6875rem] font-black tabular-nums text-rose-700 dark:text-rose-300">
                                {isRtl ? `متبقي ${remaining.toLocaleString(numLocale)} ${currency}` : `${remaining.toLocaleString(numLocale)} ${currency} due`}
                              </span>
                            )}
                            <p className="mt-0.5 text-[0.6875rem] tabular-nums text-slate-500">
                              {isRtl ? `مدفوع ${paid.toLocaleString(numLocale)} من ${numericPrice.toLocaleString(numLocale)}` : `${paid.toLocaleString(numLocale)} of ${numericPrice.toLocaleString(numLocale)} paid`}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant={isFullyPaid ? 'outline' : 'default'}
                                onClick={() => handleOpenPaymentModal(c)}
                                className={`h-8 cursor-pointer rounded-lg px-3 text-xs font-bold ${isFullyPaid ? '' : 'bg-[#087CF4] text-white hover:bg-[#0769D1]'}`}
                              >
                                <CreditCard className="size-3.5" />
                                {isFullyPaid ? (isRtl ? 'تفاصيل السداد' : 'Payment details') : (isRtl ? 'تسجيل سداد' : 'Record payment')}
                              </Button>
                              <ActionMenu
                                label={isRtl ? 'إجراءات أخرى' : 'More actions'}
                                items={[
                                  { key: 'wa', label: isRtl ? 'مراسلة على واتساب' : 'Message on WhatsApp', icon: <MessageSquare className="size-4" />, href: `https://wa.me/${cleanPhoneForWhatsApp(primaryPhone)}`, target: '_blank', hidden: !primaryPhone },
                                  {
                                    key: 'copy', label: isRtl ? 'نسخ رقم الهاتف' : 'Copy phone number', icon: <Copy className="size-4" />, hidden: !primaryPhone,
                                    onSelect: () => { navigator.clipboard.writeText(primaryPhone).then(() => toast.success(isRtl ? 'تم نسخ الرقم' : 'Number copied'), () => toast.error(isRtl ? 'تعذر النسخ' : 'Could not copy')) },
                                  },
                                  { key: 'hours', label: (isRtl ? 'مواعيد العمل' : 'Working hours') + ` (${schedInfo.count})`, icon: <Clock className="size-4" />, onSelect: () => setScheduleModalClinic(c) },
                                  { key: 'edit', label: isRtl ? 'تعديل العيادة والاشتراك' : 'Edit clinic & subscription', icon: <Edit className="size-4" />, onSelect: () => handleEdit(c) },
                                  {
                                    key: 'branches', label: isRtl ? 'إدارة الفروع' : 'Manage branches', icon: <Building2 className="size-4" />,
                                    onSelect: () => { localStorage.setItem('clinic_role', 'owner'); window.open(`/clinic/${c.slug}/admin/branches`, '_blank', 'noopener') },
                                  },
                                  { key: 'admin', label: isRtl ? 'فتح لوحة الطبيب' : 'Open doctor dashboard', icon: <ExternalLink className="size-4" />, href: `https://${c.slug}.yalla-clinic.com/admin`, target: '_blank' },
                                ]}
                              />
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
                  <span>{isRtl ? 'تسديد حساب الطبيب واشتراك العيادة' : 'Doctor Account & Clinic Subscription Payment'}</span>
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
                              {c.clinicName} — {c.doctorName ? doctorDisplayName(c.doctorName, isRtl) : (isRtl ? 'طبيب' : 'Doctor')} ({paidDone ? (isRtl ? 'مسدد بالكامل' : 'Paid in full') : `${isRtl ? 'متبقي' : 'Remaining'} ${p - pd} ${currency}`})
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
                          <span className="text-slate-400 block text-[0.625rem] font-bold">{isRtl ? 'المبلغ المطلوب' : 'Amount due'}</span>
                          <span className="font-mono font-black text-slate-800">{numericPrice} {currency}</span>
                        </div>
                        <div className="bg-white p-2 rounded-xl border border-slate-100 shadow-2xs">
                          <span className="text-slate-400 block text-[0.625rem] font-bold">{isRtl ? 'المسدد حالياً' : 'Paid so far'}</span>
                          <span className="font-mono font-black text-emerald-600">{currentPaid} {currency}</span>
                        </div>
                        <div className="bg-white p-2 rounded-xl border border-slate-100 shadow-2xs">
                          <span className="text-slate-400 block text-[0.625rem] font-bold">{isRtl ? 'المبلغ المتبقي' : 'Remaining'}</span>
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
                          className="text-[0.6875rem] font-bold text-emerald-600 hover:text-emerald-800 underline cursor-pointer"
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
                          <span>{isSubmittingPayment ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'تأكيد وحفظ السداد' : 'Confirm & Save Payment')}</span>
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
                          className="text-[0.6875rem] font-bold text-rose-600 hover:text-rose-800 underline cursor-pointer"
                        >
                          {isRtl ? 'إلغاء السداد وتعيين كغير مسدد' : 'Cancel payment and mark as unpaid'}
                        </button>
                      )}
                    </div>
                  </form>
                )
              })()}
            </DialogContent>
          </Dialog>
        </div>
      )}

      {/* TAB: Packages Management */}
      {activeTab === 'packages' && (
        <OwnerPackages
          packages={packages}
          clinics={clinics}
          platformHidden={platformHidden}
          showPlans={showPackagesInClinics}
          onShowPlans={handleToggleShowPackagesInClinics}
          togglingPlans={isTogglingPackagesVisibility}
        />
      )}

      {/* 5. TAB 2: Add or Edit Clinic Form */}
      {activeTab === 'add' && editor && (
        <OwnerClinicEditor
          key={editor.key}
          clinic={editingClinic}
          initial={editor.form}
          packages={packages}
          requests={allTrialRequests}
          requestId={selectedRequestIdForCreation}
          platformHidden={platformHidden}
          branches={editingClinic ? getClinicRealBranches(editingClinic) : []}
          saving={isLoading}
          onPickRequest={handleCreateClinicFromRequest}
          onSave={handleSaveClinic}
          onCancel={cancelEdit}
          onResetAiCount={handleResetAiCount}
          onManageBranches={(clinic) => setSelectedBranchesModal({ clinic, branches: getClinicRealBranches(clinic) })}
        />
      )}

      {activeTab === 'features' && (
        <OwnerFeaturesManager
          clinics={clinics}
          packages={packages}
          onClinicChange={(id, data) => setClinics((prev) => prev.map((c) => (c.id === id ? { ...c, ...data } : c)))}
        />
      )}

      {activeTab === 'settings' && (
        <OwnerPlatformSettings
          aiKey={globalApiKey}
          onAiKey={setGlobalApiKey}
          resendKey={resendApiKey}
          onResendKey={setResendApiKey}
          savedKeys={savedPlatformSecrets}
          supportNumbers={supportNumbers}
          onSupportNumbers={setSupportNumbers}
          alertSender={trialAlertSenderClinicId}
          onAlertSender={setTrialAlertSenderClinicId}
          clinics={clinics}
          saving={isSavingGlobal}
          onSave={saveGlobalKey}
          onBackup={handleExportBackup}
        />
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
      {/* Branches open in a popup over the page (it used to render at the very
          bottom of the page, so "Branches" looked like it did nothing). */}
      <Modal open={Boolean(selectedBranchesModal)} onClose={() => setSelectedBranchesModal(null)} size="full" mobile="fullscreen" dir={dir}>
        <ModalHeader icon={<Building2 />} title={(isRtl ? 'فروع ' : 'Branches: ') + (selectedBranchesModal?.clinic?.clinicName || '')} />
        <div className="yc-body">
          {selectedBranchesModal && (
            <OwnerBranchManager
              clinics={clinics}
              initialClinicId={selectedBranchesModal.clinic?.id}
              onClose={() => setSelectedBranchesModal(null)}
            />
          )}
        </div>
      </Modal>

      {deletingClinicId && (
        <OwnerClinicDeletion
          key={deletingClinicId}
          clinicId={deletingClinicId}
          onClose={() => setDeletingClinicId(null)}
          onDeleted={(id) => {
            if (editingId === id) cancelEdit()
            loadClinics()
          }}
        />
      )}

      {/* Platform Owner Footer */}
      <footer className="mt-12 pt-6 border-t border-[#E5EAF0] dark:border-[#1E3A5F] text-center text-xs text-slate-400 font-medium">
        {isRtl ? 'جميع الحقوق محفوظة YallaCodeX 2026' : 'All rights reserved YallaCodeX 2026'}
      </footer>

    </div>
  )
}
