'use client'

import { normalizeInternalServices, type InternalServiceDef } from '@/lib/appointment-billing'
import { readClinicPhoneEntries } from '@/lib/clinic-phones'
import { DayServicesPicker } from '@/components/settings/DayServicesPicker'
import React, { use, useState, useEffect, useRef, useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Save, Plus, Trash2, Pencil, Palette, Phone, MapPin, Bot, Wallet, Users, Clock, Printer, ShieldCheck, Settings, Lock, CheckCircle2, Bell, Sparkles, Building2, Copy, ExternalLink, Monitor, Tablet, Smartphone, User, RefreshCw, ArrowUp, ArrowDown, Zap, Banknote, CreditCard, AlertCircle, Check, Eye, EyeOff, X } from 'lucide-react'
import {
  BookingPageConfig,
  DEFAULT_BOOKING_PAGE_CONFIG,
  normalizeBookingPageConfig
} from '@/lib/booking-page-config'
import BookingPageEditor from '@/components/clinic/BookingPageEditor'
import { isClinicFeatureEnabled } from '@/lib/featurePermissions'
import { isOwnerSectionVisible } from '@/lib/clinicAccessPolicy'
import {
  DEFAULT_LAB_PERMISSIONS,
  DEFAULT_PATIENT_PRIVACY_SETTINGS,
  normalizeLabPermissions,
  normalizePatientPrivacySettings,
  type LabPermissionsConfig,
  type PatientPrivacySettings,
} from '@/lib/clinic-erp'
import { BarcodeSvg } from '@/components/clinic/lab/BarcodeSvg'
import { db } from '@/lib/firebase'
import { collection, query, where, getDocs, updateDoc, doc, addDoc } from 'firebase/firestore'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { MessageCircle } from 'lucide-react'
import { useLanguage } from '@/context/LanguageContext'
import { useSearchParams } from 'next/navigation'
import { extractCoordsFromLink, safeImageUrl } from '@/lib/mapsHelper'
import { PhoneInputWithCountry } from '@/components/ui/PhoneInputWithCountry'
import { cleanPhoneForWhatsApp } from '@/lib/countryPhoneHelper'
import { formatWeeklyScheduleSummary, syncClinicScheduleToMainBranch } from '@/lib/branchService'
import { getClinicWebsiteUrl } from '@/lib/clinicUrls'
import { MediaUploader } from '@/components/common/MediaUploader'
import { LiveViewportPreview } from '@/components/shared/LiveViewportPreview'
import { serverMessage } from '@/lib/utils'
import { Tv } from 'lucide-react'
import { DEFAULT_TV_CONFIG, mergeTvConfig, type TvConfig } from '@/lib/tv-config'
import { TvSettingsSection } from '@/components/settings/TvSettingsSection'
import { LatchedModal, ModalHeader } from '@/components/ui/modal'
import { ClinicResetCard } from '@/components/settings/ClinicResetCard'
import { HelpIconsSetting } from '@/components/common/HelpMenu'
import {
  AssistantAccountModal,
  PATIENT_PRIVACY_OPTIONS,
  visibleSectionOptions,
  type AssistantAccountDraft,
} from '@/components/settings/AssistantAccountModal'
import { confirmDialog } from '@/components/ui/confirm-dialog'

export const COLOR_PRESETS = [
  { label: 'أزرق ملكي طبي', labelEn: 'Royal Medical Blue', primary: '#087CF4', secondary: '#0284C7' },
  { label: 'كحلي وقور', labelEn: 'Prestige Navy', primary: '#0F2042', secondary: '#1E3A8A' },
  { label: 'أخضر صحي', labelEn: 'Emerald Care', primary: '#059669', secondary: '#10B981' },
  { label: 'تيل بحري', labelEn: 'Modern Teal', primary: '#0D9488', secondary: '#14B8A6' },
  { label: 'ياقوتي نقي', labelEn: 'Clinical Sapphire', primary: '#1D4ED8', secondary: '#3B82F6' },
  { label: 'عنابي راقي', labelEn: 'Burgundy Elite', primary: '#991B1B', secondary: '#DC2626' },
  { label: 'بنفسجي وقور', labelEn: 'Deep Violet', primary: '#6D28D9', secondary: '#8B5CF6' },
]

export default function ClinicSettings({ params }: { params: Promise<{ slug: string }> }) {
  const resolvedParams = use(params)
  const slug = resolvedParams.slug
  const publicClinicUrl = getClinicWebsiteUrl(slug)
  const { t, tDynamic, dir, isRtl, language } = useLanguage()

  // Deep link: /admin/settings?tab=tv opens that tab directly.
  const searchParams = useSearchParams()
  const [activeTab, setActiveTab] = useState<'profile' | 'branding' | 'booking_design' | 'queue' | 'tv' | 'services' | 'payment' | 'staff' | 'print' | 'ai' | 'security'>(() => {
    const wanted = searchParams?.get('tab') || ''
    return (['profile', 'branding', 'booking_design', 'queue', 'tv', 'services', 'payment', 'staff', 'print', 'ai', 'security'] as const).find((id) => id === wanted) || 'profile'
  })
  const [tvSettingsState, setTvSettingsState] = useState<TvConfig>(DEFAULT_TV_CONFIG)
  const [savingTvSettings, setSavingTvSettings] = useState(false)
  const [logoUrl, setLogoUrl] = useState('')
  const [thermalMonoLogoUrl, setThermalMonoLogoUrl] = useState('')
  const [slogan, setSlogan] = useState('')
  const [receiptHeaderNote, setReceiptHeaderNote] = useState('')
  const [receiptFooterNote, setReceiptFooterNote] = useState('يرجى الاحتفاظ بالإيصال للاستشارة - نتمنى لكم الشفاء العاجل')
  const [reportHeaderNote, setReportHeaderNote] = useState('')
  const [secondaryColor, setSecondaryColor] = useState('#2F80ED')
  const [supportNumbers, setSupportNumbers] = useState<any[]>([]);
  const [newDoctorEmail, setNewDoctorEmail] = useState('');
  const [currentDoctorEmailPassword, setCurrentDoctorEmailPassword] = useState('');
  const [currentDoctorPassword, setCurrentDoctorPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [isUpdatingEmail, setIsUpdatingEmail] = useState(false);
  const [newDoctorPassword, setNewDoctorPassword] = useState('');
  const [newDoctorPasswordConfirm, setNewDoctorPasswordConfirm] = useState('');
  const [currentRole, setCurrentRole] = useState('')
  const [allowDoctorEditBranding, setAllowDoctorEditBranding] = useState(true)
  const [clinic, setClinic] = useState<any>(null)

  const [clinicId, setClinicId] = useState<string | null>(null)
  const [photoUrl, setPhotoUrl] = useState('')
  const [branchImage, setBranchImage] = useState('')
  const [doctorName, setDoctorName] = useState('')
  const [doctorTitle, setDoctorTitle] = useState('د.')
  const [clinicName, setClinicName] = useState('')
  const [specialty, setSpecialty] = useState('')
  const [heroSubtitle, setHeroSubtitle] = useState('')
  const [certificationTitle, setCertificationTitle] = useState('')
  const [certificationEntity, setCertificationEntity] = useState('')
  const [experienceYears, setExperienceYears] = useState<number | string>(10)
  const [doctorRating, setDoctorRating] = useState('4.9')
  const [bookingPageConfig, setBookingPageConfig] = useState<BookingPageConfig>(DEFAULT_BOOKING_PAGE_CONFIG)
  const [showLivePreview, setShowLivePreview] = useState(true)
  // The screen tab has its own TV preview, so the booking-page preview steps aside there.
  const bookingPreviewOn = showLivePreview && activeTab !== 'tv'
  const [isMobilePreviewOpen, setIsMobilePreviewOpen] = useState(false)
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'tablet' | 'mobile'>('desktop')
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const mobileIframeRef = useRef<HTMLIFrameElement>(null)
  const [iframeKey, setIframeKey] = useState(0)
  
  useEffect(() => {
    setCurrentRole(localStorage.getItem('clinic_role') || 'doctor');
    const fetchSupport = async () => {
      const snap = await getDocs(query(collection(db, 'platformSettings')));
      if (!snap.empty) {
        setSupportNumbers(snap.docs[0].data().supportNumbers || []);
      }
    }
    fetchSupport();
  }, [])
  const [primaryColor, setPrimaryColor] = useState('#087CF4')
  const [averageVisitTime, setAverageVisitTime] = useState<number>(15)
  const [maxDailyBookings, setMaxDailyBookings] = useState<number>(0)
  const [allowPatientMedicalView, setAllowPatientMedicalView] = useState(false)
  const [hidePrices, setHidePrices] = useState(false)
  const [weeklySchedule, setWeeklySchedule] = useState([
    { day: 'السبت', isOpen: true, start: '09:00', end: '22:00', id: 'saturday' },
    { day: 'الأحد', isOpen: true, start: '09:00', end: '22:00', id: 'sunday' },
    { day: 'الاثنين', isOpen: true, start: '09:00', end: '22:00', id: 'monday' },
    { day: 'الثلاثاء', isOpen: true, start: '09:00', end: '22:00', id: 'tuesday' },
    { day: 'الأربعاء', isOpen: true, start: '09:00', end: '22:00', id: 'wednesday' },
    { day: 'الخميس', isOpen: true, start: '09:00', end: '22:00', id: 'thursday' },
    { day: 'الجمعة', isOpen: false, start: '09:00', end: '22:00', id: 'friday' }
  ])
  const [queueNormal, setQueueNormal] = useState(2)
  const [queueConsult, setQueueConsult] = useState(1)
  const [queueUrgent, setQueueUrgent] = useState(0)
  const [queuePattern, setQueuePattern] = useState<Array<{ serviceId: string; serviceName?: string; quota: number }>>([])
  const [selectedServiceToAdd, setSelectedServiceToAdd] = useState<string>('')
  const [bookingAvailability, setBookingAvailability] = useState<'all_days' | 'today_only'>('all_days')

  // Contacts & Location
  const [address, setAddress] = useState('')
  const [doctorPhone, setDoctorPhone] = useState('')
  const [clinicPhone, setClinicPhone] = useState('')
  const [mapsLink, setMapsLink] = useState('')
  const [latitude, setLatitude] = useState<string>('')
  const [longitude, setLongitude] = useState<string>('')
  const [phones, setPhones] = useState<string[]>([''])
  // One note per number, same index as phones (e.g. "للطوارئ فقط").
  const [phoneNotes, setPhoneNotes] = useState<string[]>([''])
  const loadPhoneEntries = (src: any) => {
    const entries = readClinicPhoneEntries(src)
    setPhones(entries.length ? entries.map((e) => e.phone) : [''])
    setPhoneNotes(entries.length ? entries.map((e) => e.note) : [''])
  }
  const phoneEntriesPayload = () => phones
    .map((phone, i) => ({ phone: String(phone || '').trim(), note: String(phoneNotes[i] || '').trim() }))
    .filter((e) => e.phone)

  // Services
  // No made-up default services: the clinic's own list only.
  const [services, setServices] = useState<any[]>([])
  const [newServiceName, setNewServiceName] = useState('')
  const [newServicePrice, setNewServicePrice] = useState<number>(200)
  // Internal services (injection, ECG, dressing...) added during the visit,
  // paid on the way out (doctor panel + reception).
  const [internalServices, setInternalServices] = useState<InternalServiceDef[]>([])
  const [newInternalName, setNewInternalName] = useState('')
  const [newInternalPrice, setNewInternalPrice] = useState<string>('')

  // Payment
  const [isCashEnabled, setIsCashEnabled] = useState(true)
  const [onlinePaymentEnabled, setOnlinePaymentEnabled] = useState(false)
  const [walletNumber, setWalletNumber] = useState('')
  const [instapayHandle, setInstapayHandle] = useState('')

  // Assistants & Permissions
  const [assistants, setAssistants] = useState<any[]>([])
  const [newAssistantName, setNewAssistantName] = useState('')
  const [newAssistantEmail, setNewAssistantEmail] = useState('')
  const [newAssistantPassword, setNewAssistantPassword] = useState('')
  const [newAssistantBranchId, setNewAssistantBranchId] = useState('')
  const [branches, setBranches] = useState<any[]>([])
  const [assistantPermissions, setAssistantPermissions] = useState<string[]>(['appointments'])
  const [editingAssistant, setEditingAssistant] = useState<AssistantAccountDraft | null>(null)
  const [savingAssistants, setSavingAssistants] = useState(false)
  const [patientPrivacy, setPatientPrivacy] = useState<PatientPrivacySettings>(DEFAULT_PATIENT_PRIVACY_SETTINGS)

  // Dedicated Lab & Radiology Portal Accounts (Doctor-created username & password)
  const [labAccounts, setLabAccounts] = useState<any[]>([])
  const [newLabName, setNewLabName] = useState('')
  const [newLabIdentifier, setNewLabIdentifier] = useState('')
  const [newLabPassword, setNewLabPassword] = useState('')
  const [newLabBranchId, setNewLabBranchId] = useState('')
  const [savingLabAccount, setSavingLabAccount] = useState(false)
  const [labPermissions, setLabPermissions] = useState<LabPermissionsConfig>(DEFAULT_LAB_PERMISSIONS)
  const [patientCodeType, setPatientCodeType] = useState<'qr' | 'barcode'>('qr')

  // AI Config & Toggle
  const [aiEnabled, setAiEnabled] = useState(true)
  const [aiInstructions, setAiInstructions] = useState(
    'أنت مساعد ذكي لعيادة طبية. مهمتك الإجابة على استفسارات المرضى باختصار ولطف بناءً على مواعيد وخدمات العيادة.'
  )

  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)

  const [aiLockedByOwner, setAiLockedByOwner] = useState(false)

  // New Toggles Phase 1
  const [isClinicOpen, setIsClinicOpen] = useState(true)
  const [showPrices, setShowPrices] = useState(true)
  const [isWalletEnabled, setIsWalletEnabled] = useState(false)
  const [isInstapayEnabled, setIsInstapayEnabled] = useState(false)
  const [regularPerUrgent, setRegularPerUrgent] = useState<number>(2)
  const [urgentPerRegular, setUrgentPerRegular] = useState<number>(1)

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/private-settings`, {
          cache: 'no-store', credentials: 'same-origin',
        })
        const result = await res.json().catch(() => ({}))
        if (!res.ok || !result.clinic) throw new Error(serverMessage(result.error, isRtl) || (isRtl ? 'تعذر تحميل إعدادات العيادة' : 'Unable to load clinic settings'))
        {
          const data = result.clinic
          setClinicId(data.id)
          setClinic(data)
          setPhotoUrl(data.heroImage || '')
          setBranchImage(data.branchImage || '')
          setClinicName(data.clinicName || '')
          setDoctorName(data.doctorName || '')
          setDoctorTitle(data.doctorTitle || 'د.')
          setSpecialty(data.specialty || '')
          setHeroSubtitle(data.heroSubtitle || '')
          setCertificationTitle(data.certificationTitle || '')
          setCertificationEntity(data.certificationEntity || '')
          setExperienceYears(data.experienceYears !== undefined ? data.experienceYears : 10)
          setDoctorRating(data.doctorRating || '4.9')
          setLogoUrl(data.logoUrl || '')
          setThermalMonoLogoUrl(data.thermalMonoLogoUrl || '')
          setSlogan(data.slogan || '')
          setReceiptHeaderNote(data.receiptHeaderNote || '')
          if (data.receiptFooterNote) setReceiptFooterNote(data.receiptFooterNote)
          setReportHeaderNote(data.reportHeaderNote || '')
          setSecondaryColor(data.secondaryColor || '#02CFF3')
          setPrimaryColor(data.primaryColor || '#087CF4')
          if (data.bookingPageConfig) {
            setBookingPageConfig(normalizeBookingPageConfig(data.bookingPageConfig))
          } else {
            setBookingPageConfig(normalizeBookingPageConfig({
              heroHeadline: data.clinicName || '',
              heroSubtitle: data.heroSubtitle || '',
              primaryColor: data.primaryColor || '#087CF4',
              secondaryColor: data.secondaryColor || '#02CFF3',
              doctorTitle: data.doctorTitle || 'د.',
              doctorName: data.doctorName || '',
              specialty: data.specialty || '',
            }))
          }
          setAssistantPermissions(data.assistantPermissions || ['appointments'])
          setAverageVisitTime(data.averageVisitTime || 15)
          setMaxDailyBookings(data.maxDailyBookings || 0)
          if (data.weeklySchedule && Array.isArray(data.weeklySchedule)) {
            setWeeklySchedule(data.weeklySchedule)
          }
          setAllowPatientMedicalView(data.allowPatientMedicalView !== false)
          setHidePrices(data.hidePrices === true)
          setAllowDoctorEditBranding(data.allowDoctorEditBranding !== false)
          setBookingAvailability(
            data.bookingAvailability || (data.allowFutureBookings === false ? 'today_only' : 'all_days')
          )
        
          setAddress(data.clinicAddress || data.address || '')
          setDoctorPhone(data.doctorPhone || '')
          setClinicPhone(data.clinicPhone || (data.clinicPhones?.[0] || ''))
          setMapsLink(data.mapsLink || '')
          setLatitude(data.latitude ? String(data.latitude) : '')
          setLongitude(data.longitude ? String(data.longitude) : '')
          loadPhoneEntries(data)
          setAiEnabled(data.aiEnabled !== false)
          setAiLockedByOwner(data.aiLockedByOwner === true)
          setAiInstructions(data.aiInstructions || aiInstructions)
          setOnlinePaymentEnabled(data.onlinePaymentEnabled || false)
          setWalletNumber(data.walletNumber || '')
          setInstapayHandle(data.instapayHandle || '')
          setIsCashEnabled(data.isCashEnabled !== false) // default true
          setIsClinicOpen(data.isClinicOpen !== false) // default true
          setShowPrices(data.showPrices !== false && data.hidePrices !== true) // default true
          setIsWalletEnabled(data.isWalletEnabled || false)
          setIsInstapayEnabled(data.isInstapayEnabled || false)
          setQueueNormal(data.queueNormal ?? 3)
          setQueueConsult(data.queueConsult ?? 2)
          setQueueUrgent(data.queueUrgent ?? 0)
          if (data.patientPrivacy) {
            setPatientPrivacy(normalizePatientPrivacySettings(data.patientPrivacy))
          }
          if (data.labPermissions) {
            setLabPermissions(normalizeLabPermissions(data.labPermissions))
          }
          if (data.patientCodeType === 'barcode' || data.patientCodeType === 'qr') {
            setPatientCodeType(data.patientCodeType)
          }
          if (data.tvSettings) {
            setTvSettingsState((prev) => mergeTvConfig(prev, data.tvSettings))
          }

          const loadedServices = (data.services && data.services.length > 0) ? data.services : services
          if (Array.isArray(data.queuePattern) && data.queuePattern.length > 0) {
            setQueuePattern(data.queuePattern)
          } else {
            // Intelligent migration from legacy 3 settings into service-bound queuePattern
            const initialPattern: Array<{ serviceId: string; serviceName?: string; quota: number }> = []
            const urg = loadedServices.find((s: any) => s.isUrgent || s.name?.includes('مستعجل') || String(s.id) === '3')
            const nrm = loadedServices.find((s: any) => s.name?.includes('عادي') || s.name?.includes('عام') || String(s.id) === '1')
            const cns = loadedServices.find((s: any) => s.name?.includes('استشارة') || String(s.id) === '2')

            if (urg) {
              initialPattern.push({ serviceId: String(urg.id), serviceName: urg.name, quota: Number(data.queueUrgent ?? 0) })
            }
            if (nrm) {
              initialPattern.push({ serviceId: String(nrm.id), serviceName: nrm.name, quota: Number(data.queueNormal ?? 3) })
            }
            if (cns) {
              initialPattern.push({ serviceId: String(cns.id), serviceName: cns.name, quota: Number(data.queueConsult ?? 2) })
            }

            if (initialPattern.length === 0 && loadedServices.length > 0) {
              loadedServices.forEach((s: any, idx: number) => {
                initialPattern.push({ serviceId: String(s.id), serviceName: s.name, quota: idx === 0 ? 3 : 2 })
              })
            }
            setQueuePattern(initialPattern)
          }
          
          setAssistants(data.assistants || [])
          setLabAccounts(data.labAccounts || [])
          if (data.services && data.services.length > 0) {
            setServices(data.services)
          }
          setInternalServices(normalizeInternalServices(data.internalServices))

          // Fetch clinic branches for assistant assignment
          try {
            const bQ = query(collection(db, 'branches'), where('clinicId', '==', data.id))
            const bSnap = await getDocs(bQ)
            const bList = bSnap.docs.map(d => ({ id: d.id, ...d.data() })).filter((b: any) => !b.isArchived)
            setBranches(bList)
            if (bList.length > 0) {
              setNewAssistantBranchId(bList[0].id)
              setNewLabBranchId(bList[0].id)
            }
          } catch (bErr) {
            console.warn('Error fetching branches in settings:', bErr)
          }
        }
      } catch (err) {
        toast.error((isRtl ? 'حدث خطأ أثناء تحميل الإعدادات' : 'Something went wrong while loading settings'))
      } finally {
        setIsLoading(false)
      }
    }
    fetchSettings()
  }, [slug])

  const canEditBranding = isClinicFeatureEnabled(clinic, 'branding') && allowDoctorEditBranding !== false
  const canUseAi = isClinicFeatureEnabled(clinic, 'ai') && !aiLockedByOwner
  // Lab closed for this clinic -> no lab accounts, lab permissions or lab wording anywhere in settings.
  const isLabEnabled = isClinicFeatureEnabled(clinic, 'lab')


  const handleSave = async () => {
    if (!isCashEnabled && (!onlinePaymentEnabled || (!isWalletEnabled && !isInstapayEnabled))) {
      toast.error(t('no_payment_methods_warning', 'يجب تفعيل طريقة دفع واحدة على الأقل (كاش بالعيادة، أو إنستاباي، أو المحفظة الإلكترونية) لإتاحة الحجز للمرضى.'))
      return
    }

    setIsSaving(true)
    try {
      const rawPayload = {
        clinicName: clinicName || '',
        doctorName: doctorName || '',
        doctorTitle: doctorTitle || 'د.',
        specialty: specialty || '',
        heroSubtitle: heroSubtitle || '',
        certificationTitle: certificationTitle || '',
        certificationEntity: certificationEntity || '',
        heroImage: photoUrl || '',
        branchImage: branchImage || '',
        experienceYears: Number(experienceYears) || 10,
        doctorRating: doctorRating || '4.9',
        bookingPageConfig: {
          ...bookingPageConfig,
          primaryColor: primaryColor || bookingPageConfig.primaryColor,
          secondaryColor: secondaryColor || bookingPageConfig.secondaryColor,
        },
        ...(canEditBranding ? {
          logoUrl: logoUrl || '',
          thermalMonoLogoUrl: thermalMonoLogoUrl || '',
          slogan: slogan || '',
          receiptHeaderNote: receiptHeaderNote || '',
          receiptFooterNote: receiptFooterNote || '',
          reportHeaderNote: reportHeaderNote || '',
          secondaryColor: secondaryColor || '#02CFF3',
          primaryColor: primaryColor || '#087CF4',
        } : {}),
        services: services || [],
        internalServices: normalizeInternalServices(internalServices),
        assistantPermissions: assistantPermissions || [],
        averageVisitTime: Number(averageVisitTime) || 15,
        maxDailyBookings: Number(maxDailyBookings) || 0,
        bookingAvailability,
        allowFutureBookings: bookingAvailability !== 'today_only',
        allowPatientMedicalView,
        hidePrices: !showPrices,
        weeklySchedule,
        workingHours: formatWeeklyScheduleSummary(weeklySchedule, isRtl),
        clinicAddress: address || '',
        address: address || '',
        clinicPhone: phones[0] || '',
        doctorPhone: doctorPhone || '',
        mapsLink: mapsLink || '',
        latitude: latitude ? parseFloat(latitude) : undefined,
        longitude: longitude ? parseFloat(longitude) : undefined,
        clinicPhones: phones.filter(p => typeof p === 'string' && p.trim() !== ''),
        clinicPhoneEntries: phoneEntriesPayload(),
        onlinePaymentEnabled: Boolean(onlinePaymentEnabled),
        walletNumber: walletNumber || '',
        instapayHandle: instapayHandle || '',
        isCashEnabled: Boolean(isCashEnabled),
        showPrices,
        
        isWalletEnabled,
        isInstapayEnabled,
        queueNormal: Number(queueNormal) ?? 3,
        queueConsult: Number(queueConsult) ?? 2,
        queueUrgent: Number(queueUrgent) ?? 0,
        queuePattern: queuePattern.map(p => ({
          serviceId: String(p.serviceId),
          serviceName: p.serviceName || '',
          quota: Math.max(0, Number(p.quota) || 0)
        })),
        
        assistants: assistants || [],
        labAccounts: labAccounts || [],
        labPermissions,
        patientCodeType,
        patientPrivacy,
        tvSettings: tvSettingsState,
        updatedAt: new Date().toISOString()
      }

      // Remove undefined values to prevent Firebase error
      const payload = Object.fromEntries(
        Object.entries(rawPayload).filter(([_, v]) => v !== undefined)
      )

      if (!clinicId) {
        toast.error((isRtl ? 'لا يمكن إنشاء عيادة جديدة من حساب الطبيب. إنشاء العيادات وتفعيلها متاح حصرياً من لوحة تحكم المالك.' : 'A new clinic can\'t be created from a doctor account. Clinics are created and activated only from the owner dashboard.'))
        setIsSaving(false)
        return
      }

      // Save via authenticated server API endpoint.
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}))
        throw new Error(serverMessage(errorData.error, isRtl) || (isRtl ? 'فشل حفظ الإعدادات' : 'Failed to save settings'))
      }
      const saved = await res.json()
      if (saved.requiresSessionRefresh) {
        window.location.reload()
        return
      }

      await syncClinicScheduleToMainBranch(
        clinicId,
        weeklySchedule,
        formatWeeklyScheduleSummary(weeklySchedule, isRtl),
        {
          address: address || '',
          mapsLink: mapsLink || '',
          latitude: latitude ? parseFloat(latitude) : undefined,
          longitude: longitude ? parseFloat(longitude) : undefined,
          phone: phones[0] || '',
          maxDailyBookings: Number(maxDailyBookings) || 0
        }
      )
      toast.success((isRtl ? 'تم حفظ كافة إعدادات العيادة بنجاح وتطبيقها فورياً' : 'All clinic settings saved and applied'));
    } catch (err: any) {
      console.error('Save Error:', err)
      toast.error((isRtl ? 'حدث خطأ أثناء الحفظ: ' : 'Error while saving: ') + (err.message || ''))
    } finally {
      setIsSaving(false)
    }
  }

  const addService = () => {
    if (!newServiceName.trim()) return toast.error((isRtl ? 'يرجى كتابة اسم الخدمة' : 'Please enter the service name'))
    const newS = {
      id: String(Date.now()),
      name: newServiceName,
      price: Number(newServicePrice) || 0
    }
    setServices([...services, newS])
    setNewServiceName('')
    setNewServicePrice(200)
    toast.success((isRtl ? 'تمت إضافة الخدمة' : 'Service added'))
  }

  const addInternalService = () => {
    const name = newInternalName.trim()
    if (!name) return toast.error(isRtl ? 'اكتب اسم الخدمة الداخلية' : 'Enter the internal service name')
    setInternalServices((prev) => [...prev, { id: `int_${Date.now()}`, name, price: Math.max(0, Number(newInternalPrice) || 0), isActive: true }])
    setNewInternalName('')
    setNewInternalPrice('')
  }

  const removeService = (id: string) => {
    setServices(services.filter(s => s.id !== id))
    toast.info((isRtl ? 'تمت إزالة الخدمة' : 'Service removed'))
  }

  /**
   * Assistant accounts are saved on their own (like lab accounts) so adding,
   * editing or removing one takes effect right away, without the page-wide
   * save button. Passwords are sent once and never kept in the page.
   */
  const persistAssistants = async (nextAccounts: any[]) => {
    setSavingAssistants(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assistants: nextAccounts }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر حفظ حساب المساعد' : 'Could not save the assistant account'))
        return false
      }
      setAssistants(nextAccounts.map(({ password, ...rest }) => rest))
      if (data.requiresSessionRefresh) {
        // A login changed, so every staff session (this one included) got a
        // new credentials version; reload to pick up the refreshed session.
        setTimeout(() => window.location.reload(), 1200)
      }
      return true
    } catch {
      toast.error(isRtl ? 'تعذر الاتصال بالخادم' : 'Could not reach the server')
      return false
    } finally {
      setSavingAssistants(false)
    }
  }

  const assistantIdentity = (a: any) => String(a?.email || a?.username || '').trim().toLowerCase()

  const addAssistant = async () => {
    const identifier = newAssistantEmail.trim().toLowerCase()
    if (!identifier || !newAssistantPassword.trim()) {
      return toast.error((isRtl ? 'يرجى إدخال البريد الإلكتروني وكلمة المرور' : 'Please enter the email and password'))
    }
    if (newAssistantPassword.trim().length < 6) {
      return toast.error(isRtl ? 'كلمة المرور لازم تكون 6 حروف على الأقل' : 'Password must be at least 6 characters')
    }
    const isEmail = identifier.includes('@')
    if (isEmail ? !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier) : !/^[a-z0-9._-]{3,32}$/.test(identifier)) {
      return toast.error(isRtl ? 'اكتب بريد صحيح أو اسم مستخدم إنجليزي من 3 لـ 32 حرف' : 'Enter a valid email or a 3-32 character English username')
    }
    if (assistants.some((a) => assistantIdentity(a) === identifier)) {
      return toast.error(isRtl ? 'اسم الدخول ده مستخدم لحساب تاني' : 'That login is already used by another account')
    }
    const targetBranch = branches.find(b => b.id === newAssistantBranchId) || branches[0]
    const newAss = {
      id: String(Date.now()),
      name: newAssistantName.trim() || 'مساعد العيادة',
      email: isEmail ? identifier : '',
      username: isEmail ? '' : identifier,
      password: newAssistantPassword.trim(),
      branchId: targetBranch?.id || 'main',
      branchName: targetBranch?.name || 'الفرع الرئيسي',
      isActive: true,
    }
    const ok = await persistAssistants([...assistants, newAss])
    if (!ok) return
    setNewAssistantEmail('')
    setNewAssistantPassword('')
    setNewAssistantName('')
    toast.success(isRtl ? `تمت إضافة المساعد وتخصيصه لـ (${newAss.branchName})` : `Assistant added and assigned to (${newAss.branchName})`)
  }

  const saveEditedAssistant = async (next: AssistantAccountDraft) => {
    const list = assistants.map((a) => (a.id === next.id ? next : a))
    const ok = await persistAssistants(list)
    if (ok) toast.success(isRtl ? 'تم حفظ تعديلات حساب المساعد' : 'Assistant account updated')
    return ok
  }

  const removeAssistant = async (id: string) => {
    const target = assistants.find((a) => a.id === id)
    const confirmed = await confirmDialog({
      title: isRtl ? 'حذف حساب المساعد؟' : 'Delete assistant account?',
      description: isRtl
        ? `${target?.name || ''} مش هيقدر يدخل تاني بالحساب ده.`
        : `${target?.name || ''} will no longer be able to sign in with this account.`,
      tone: 'danger',
      confirmLabel: isRtl ? 'حذف' : 'Delete',
    })
    if (!confirmed) return
    const ok = await persistAssistants(assistants.filter(a => a.id !== id))
    if (ok) toast.info(isRtl ? 'تم حذف حساب المساعد' : 'Assistant account deleted')
  }

  const persistLabAccounts = async (nextAccounts: any[]) => {
    setSavingLabAccount(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ labAccounts: nextAccounts }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'تعذر حفظ حساب المعمل')
        return false
      }
      setLabAccounts(nextAccounts.map(({ password, ...rest }) => rest))
      if (data.requiresSessionRefresh) setTimeout(() => window.location.reload(), 1200)
      return true
    } catch {
      toast.error('تعذر الاتصال بالخادم لحفظ حساب المعمل')
      return false
    } finally {
      setSavingLabAccount(false)
    }
  }

  const addLabAccount = async () => {
    const identifier = newLabIdentifier.trim().toLowerCase()
    const pwd = newLabPassword.trim()
    if (!identifier || !pwd) {
      return toast.error('يرجى إدخال اسم المستخدم (أو البريد) وكلمة المرور للمعمل')
    }
    if (pwd.length < 6) {
      return toast.error('كلمة المرور يجب أن تكون 6 أحرف على الأقل')
    }
    const isEmail = identifier.includes('@')
    if (isEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier)) {
      return toast.error('صيغة البريد الإلكتروني غير صالحة')
    }
    if (!isEmail && !/^[a-z0-9._-]{3,32}$/.test(identifier)) {
      return toast.error('اسم المستخدم يجب أن يكون 3-32 حرفاً إنجليزياً أو أرقاماً أو (. _ -)')
    }
    const targetBranch = branches.find(b => b.id === newLabBranchId) || branches[0]
    const nextAcc = {
      id: `lab_${Date.now()}`,
      name: newLabName.trim() || 'مسؤول المعمل والأشعة',
      email: isEmail ? identifier : '',
      username: isEmail ? '' : identifier,
      password: pwd,
      branchId: targetBranch?.id || 'main',
      branchName: targetBranch?.name || 'الفرع الرئيسي',
      isActive: true,
    }
    const nextList = [...labAccounts, nextAcc]
    const ok = await persistLabAccounts(nextList)
    if (ok) {
      setNewLabName('')
      setNewLabIdentifier('')
      setNewLabPassword('')
      toast.success(`تم إنشاء وتفعيل حساب المعمل (${identifier}) بنجاح!`)
    }
  }

  const removeLabAccount = async (id: string) => {
    const nextList = labAccounts.filter(l => l.id !== id)
    const ok = await persistLabAccounts(nextList)
    if (ok) toast.info('تم حذف حساب المعمل')
  }

  const togglePermission = (permId: string) => {
    if (assistantPermissions.includes(permId)) {
      setAssistantPermissions(assistantPermissions.filter(p => p !== permId))
    } else {
      setAssistantPermissions([...assistantPermissions, permId])
    }
  }

  const baseTabs = [
    { id: 'security', label: t('tab_security', 'الأمان والحساب'), icon: Lock },
    { id: 'profile', label: t('tab_profile', 'الهوية والبيانات'), icon: Building2 },
    ...(canEditBranding ? [
      { id: 'branding', label: t('tab_branding', 'هوية العيادة والطباعة'), icon: Printer },
      { id: 'booking_design', label: t('tab_booking_design', 'تصميم صفحة الحجز'), icon: Palette }
    ] : []),
    { id: 'queue', label: t('tab_queue', 'المواعيد والدور'), icon: Clock },
    ...((!clinic || isClinicFeatureEnabled(clinic, 'tvScreen')) ? [
      { id: 'tv', label: t('tab_tv', 'إعدادات شاشة النداء'), icon: Tv }
    ] : []),
    { id: 'services', label: t('tab_services', 'الخدمات والأسعار'), icon: ShieldCheck },
    { id: 'payment', label: t('tab_payment', 'طرق الدفع'), icon: Wallet },
    { id: 'staff', label: t('tab_staff', 'المساعدين والصلاحيات'), icon: Users }
  ]
  
  const tabs = !canUseAi
    ? baseTabs
    : [...baseTabs, { id: 'ai', label: t('tab_ai', 'المساعد الذكي (AI Chatbot)'), icon: Bot }]

  useEffect(() => {
    if (!clinic || isOwnerSectionVisible(clinic, `settings.${activeTab}`)) return
    const firstVisible = tabs.find((item) =>
      (item.id !== 'security' || currentRole === 'doctor') &&
      isOwnerSectionVisible(clinic, `settings.${item.id}`)
    )
    if (firstVisible) setActiveTab(firstVisible.id as typeof activeTab)
  }, [clinic?.hiddenSections, activeTab, currentRole, canUseAi, canEditBranding])

  const previewClinicData = useMemo(() => {
    return {
      id: clinicId,
      slug,
      clinicName: clinicName || (isRtl ? 'عيادة الطبيب' : 'Doctor Clinic'),
      doctorName: doctorName || (isRtl ? 'د. أحمد عبد العزيز' : 'Dr. Ahmed Abdel Aziz'),
      doctorTitle: doctorTitle || 'د.',
      specialty: specialty || (isRtl ? 'استشاري الطب التخصصي' : 'Consultant Physician'),
      heroSubtitle: heroSubtitle || '',
      certificationTitle: certificationTitle || '',
      certificationEntity: certificationEntity || '',
      experienceYears: Number(experienceYears) || 10,
      doctorRating: doctorRating || '4.9',
      heroImage: safeImageUrl(photoUrl),
      branchImage: safeImageUrl(branchImage),
      logoUrl: safeImageUrl(logoUrl),
      primaryColor: primaryColor || '#087CF4',
      secondaryColor: secondaryColor || '#02CFF3',
      clinicPhone: phones[0] || '',
      clinicPhones: phones.filter((p) => typeof p === 'string' && p.trim() !== ''),
      clinicPhoneEntries: phoneEntriesPayload(),
      clinicAddress: address || '',
      mapsLink: mapsLink || '',
      latitude: latitude ? parseFloat(latitude) : undefined,
      longitude: longitude ? parseFloat(longitude) : undefined,
      isClinicOpen: isClinicOpen !== false,
      showPrices: showPrices !== false,
      hidePrices: !showPrices,
      weeklySchedule: weeklySchedule || [],
      averageVisitTime: averageVisitTime || 15,
      services: services || [],
      aiEnabled: aiEnabled,
      bookingPageConfig: {
        ...bookingPageConfig,
        primaryColor: primaryColor || bookingPageConfig.primaryColor,
        secondaryColor: secondaryColor || bookingPageConfig.secondaryColor,
        isClinicOpen: isClinicOpen !== false,
        showPrices: showPrices !== false,
      }
    }
  }, [
    clinicId,
    slug,
    clinicName,
    doctorName,
    doctorTitle,
    specialty,
    heroSubtitle,
    certificationTitle,
    certificationEntity,
    experienceYears,
    doctorRating,
    photoUrl,
    branchImage,
    logoUrl,
    primaryColor,
    secondaryColor,
    phones,
    phoneNotes,
    address,
    mapsLink,
    latitude,
    longitude,
    isClinicOpen,
    showPrices,
    weeklySchedule,
    averageVisitTime,
    services,
    aiEnabled,
    bookingPageConfig,
    isRtl
  ])

  // Real-time synchronization of live edits to preview iframe
  useEffect(() => {
    if (typeof window === 'undefined' || !slug) return
    try {
      localStorage.setItem(`clinic_live_preview_${slug}`, JSON.stringify(previewClinicData))
    } catch (e) {}

    const payload = {
      type: 'CLINIC_PREVIEW_UPDATE',
      data: previewClinicData
    }

    if (iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage(payload, '*')
    }
    if (mobileIframeRef.current?.contentWindow) {
      mobileIframeRef.current.contentWindow.postMessage(payload, '*')
    }
  }, [previewClinicData, slug])

  // Respond immediately when preview iframe finishes loading or announces readiness
  useEffect(() => {
    const handlePreviewReady = (e: MessageEvent) => {
      if (e.data?.type === 'CLINIC_PREVIEW_READY') {
        const payload = {
          type: 'CLINIC_PREVIEW_UPDATE',
          data: previewClinicData
        }
        if (iframeRef.current?.contentWindow) {
          iframeRef.current.contentWindow.postMessage(payload, '*')
        }
        if (mobileIframeRef.current?.contentWindow) {
          mobileIframeRef.current.contentWindow.postMessage(payload, '*')
        }
      }
    }
    window.addEventListener('message', handlePreviewReady)
    return () => window.removeEventListener('message', handlePreviewReady)
  }, [previewClinicData])

  const handleIframeLoad = () => {
    const payload = {
      type: 'CLINIC_PREVIEW_UPDATE',
      data: previewClinicData
    }
    if (iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage(payload, '*')
    }
    if (mobileIframeRef.current?.contentWindow) {
      mobileIframeRef.current.contentWindow.postMessage(payload, '*')
    }
  }

  const handleDiscardChanges = () => {
    if (!clinic) return
    setDoctorName(clinic.doctorName || '')
    setDoctorTitle(clinic.doctorTitle || 'د.')
    setClinicName(clinic.clinicName || '')
    setSpecialty(clinic.specialty || '')
    setHeroSubtitle(clinic.heroSubtitle || '')
    setCertificationTitle(clinic.certificationTitle || '')
    setCertificationEntity(clinic.certificationEntity || '')
    setExperienceYears(clinic.experienceYears ?? 10)
    setDoctorRating(clinic.doctorRating || '4.9')
    setPhotoUrl(clinic.heroImage || clinic.doctorPhoto || '')
    setBranchImage(clinic.branchImage || '')
    setLogoUrl(clinic.logoUrl || '')
    setPrimaryColor(clinic.primaryColor || '#087CF4')
    setSecondaryColor(clinic.secondaryColor || '#02CFF3')
    if (clinic.bookingPageConfig) {
      setBookingPageConfig(normalizeBookingPageConfig(clinic.bookingPageConfig))
    } else {
      setBookingPageConfig(DEFAULT_BOOKING_PAGE_CONFIG)
    }
    setAddress(clinic.clinicAddress || clinic.address || '')
    setClinicPhone(clinic.clinicPhone || (clinic.clinicPhones?.[0] || ''))
    loadPhoneEntries(clinic)
    setMapsLink(clinic.mapsLink || '')
    setIsClinicOpen(clinic.isClinicOpen !== false)
    setShowPrices(clinic.showPrices !== false && clinic.hidePrices !== true)
    setHidePrices(clinic.hidePrices === true)
    if (Array.isArray(clinic.weeklySchedule)) setWeeklySchedule(clinic.weeklySchedule)
    if (Array.isArray(clinic.services)) setServices(clinic.services)
    if (Array.isArray(clinic.internalServices)) setInternalServices(normalizeInternalServices(clinic.internalServices))
    setAverageVisitTime(clinic.averageVisitTime || 15)
    setMaxDailyBookings(clinic.maxDailyBookings || 0)

    toast.info(t('reverted_to_saved', 'تم التراجع عن التعديلات المؤقتة وإعادة المعاينة لآخر بيانات محفوظة'))
  }

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-7xl mx-auto" dir={dir}>
      
      {/* 1. Header with Title, Discard and Global Save CTA */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-black text-foreground flex items-center gap-2">
            <Settings className="w-6 h-6 text-primary" />
            {t('nav_settings', 'إعدادات العيادة المتقدمة')}
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            {t('settings_subtitle', 'تخصيص الهوية البصرية، أسعار الخدمات، المساعدين، وبوابات الدفع الإلكتروني')}
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <Button
            type="button"
            variant="outline"
            onClick={() => setShowLivePreview((prev) => !prev)}
            className={`h-10 px-4 font-bold border-border rounded-xl text-xs hover:bg-muted transition-colors cursor-pointer hidden items-center gap-1.5 ${activeTab === 'tv' ? '' : 'lg:flex'}`}
            title={(isRtl ? 'إظهار أو إخفاء لوحة المعاينة الحية لصفحة الحجز' : 'Show or hide the live booking page preview')}
          >
            {showLivePreview ? <EyeOff className="w-3.5 h-3.5 text-muted-foreground" /> : <Eye className="w-3.5 h-3.5 text-primary" />}
            <span>{showLivePreview ? t('hide_live_preview', 'إخفاء المعاينة الحية') : t('show_live_preview', 'إظهار المعاينة الحية')}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            onClick={handleDiscardChanges}
            disabled={isSaving}
            className="h-10 px-4 font-bold border-border rounded-xl text-xs hover:bg-muted transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRtl ? 'ml-1.5' : 'mr-1.5'}`} />
            {t('discard_changes', 'تراجع عن التعديلات')}
          </Button>

          <Button
            data-tour="settings-save"
            onClick={handleSave}
            disabled={isSaving}
            className="h-10 px-6 font-bold yalla-gradient-btn text-white rounded-xl text-xs shadow-md cursor-pointer"
          >
            <Save className={`w-4 h-4 ${isRtl ? 'ml-1.5' : 'mr-1.5'}`} />
            {isSaving ? t('saving', 'جاري الحفظ...') : t('save_changes', 'حفظ التعديلات')}
          </Button>
        </div>
      </div>

      {/* 2. Structured Settings Tabs */}
      <div className="flex flex-wrap border-b border-border gap-1.5 sm:gap-2 pb-1">
        {tabs.filter(tab =>
          (tab.id !== 'security' || currentRole === 'doctor') &&
          isOwnerSectionVisible(clinic, `settings.${tab.id}`)
        ).map((tab) => {
          const Icon = tab.icon
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              data-tour={`settings-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex items-center gap-2 py-2.5 px-3.5 border-b-2 font-bold text-xs transition-colors cursor-pointer ${
                isActive
                  ? 'border-primary text-primary bg-card rounded-t-xl shadow-2xs'
                  : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/40 rounded-t-xl'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>

      {/* 3. Main Responsive Workspace: Right Editor Column + Left Sticky Live Preview */}
      <div className={`transition-all duration-300 ${bookingPreviewOn ? 'grid lg:grid-cols-12 gap-6 items-start' : activeTab === 'tv' ? 'w-full' : 'max-w-4xl mx-auto'}`}>
        
        {/* Editor Form Column */}
        <div className={bookingPreviewOn ? 'lg:col-span-7 space-y-6 min-w-0' : 'w-full space-y-6'}>

      {/* TAB SECURITY */}
      {activeTab === 'security' && currentRole === 'doctor' && isOwnerSectionVisible(clinic, 'settings.security') && (
        <div className="space-y-6 max-w-2xl">
          {/* Change Password Card */}
          <div className="yalla-card p-6 space-y-5 border border-border shadow-xs">
            <div className="pb-3 border-b border-border">
              <h3 className="font-bold text-sm text-foreground flex items-center gap-2">
                <Lock className="w-4 h-4 text-primary" />
                <span>{t('change_password_title', 'تغيير كلمة المرور الخاصة بالطبيب')}</span>
              </h3>
              <p className="text-xs text-muted-foreground mt-1">
                {t('change_password_desc', 'قم بتأكيد كلمة المرور الحالية لتعيين كلمة مرور جديدة لحسابك.')}
              </p>
            </div>
            <div className="space-y-4 pt-1">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-foreground">{t('current_doctor_password', 'كلمة المرور الحالية')}</Label>
                <PasswordInput
                  value={currentDoctorPassword}
                  onChange={e => setCurrentDoctorPassword(e.target.value)}
                  placeholder="••••••••"
                  className="h-10 text-xs rounded-xl text-left"
                  dir="ltr"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-foreground">{t('new_doctor_password', 'كلمة المرور الجديدة (6 خانات على الأقل)')}</Label>
                <PasswordInput
                  value={newDoctorPassword}
                  onChange={e => setNewDoctorPassword(e.target.value)}
                  placeholder="••••••••"
                  className="h-10 text-xs rounded-xl text-left"
                  dir="ltr"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-foreground">{t('confirm_new_password', 'تأكيد كلمة المرور الجديدة')}</Label>
                <PasswordInput
                  value={newDoctorPasswordConfirm}
                  onChange={e => setNewDoctorPasswordConfirm(e.target.value)}
                  placeholder="••••••••"
                  className="h-10 text-xs rounded-xl text-left"
                  dir="ltr"
                />
                {newDoctorPassword && newDoctorPasswordConfirm && newDoctorPassword !== newDoctorPasswordConfirm && (
                  <p className="text-[0.6875rem] font-bold text-rose-500">{t('passwords_not_matching', (isRtl ? 'كلمتا المرور غير متطابقتين' : 'The passwords don\'t match'))}</p>
                )}
              </div>
              <Button
                type="button"
                disabled={isChangingPassword || !currentDoctorPassword || !newDoctorPassword || newDoctorPassword !== newDoctorPasswordConfirm}
                onClick={async () => {
                  if (!currentDoctorPassword) return toast.error((isRtl ? 'يرجى إدخال كلمة المرور الحالية' : 'Please enter your current password'))
                  if (!newDoctorPassword) return toast.error((isRtl ? 'يرجى إدخال كلمة المرور الجديدة' : 'Please enter a new password'))
                  if (newDoctorPassword.length < 6) return toast.error((isRtl ? 'يجب ألا تقل كلمة المرور الجديدة عن 6 خانات' : 'The new password must be at least 6 characters'))
                  if (newDoctorPassword !== newDoctorPasswordConfirm) return toast.error((isRtl ? 'كلمتا المرور غير متطابقتين' : 'The passwords don\'t match'))

                  setIsChangingPassword(true)
                  try {
                    const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/change-password`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        currentPassword: currentDoctorPassword,
                        newPassword: newDoctorPassword
                      })
                    })
                    const data = await res.json()
                    if (!res.ok) {
                      throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'فشل في تغيير كلمة المرور' : 'Failed to change the password'))
                    }
                    toast.success((isRtl ? 'تم تحديث كلمة المرور بنجاح!' : 'Password updated!'))
                    setCurrentDoctorPassword('')
                    setNewDoctorPassword('')
                    setNewDoctorPasswordConfirm('')
                    window.location.reload()
                  } catch (e: any) {
                    toast.error(e.message || (isRtl ? 'حدث خطأ أثناء تغيير كلمة المرور' : 'Something went wrong while changing the password'))
                  } finally {
                    setIsChangingPassword(false)
                  }
                }}
                className="w-full sm:w-auto h-10 px-5 yalla-gradient-btn text-white font-bold rounded-xl text-xs cursor-pointer"
              >
                {isChangingPassword ? (isRtl ? 'جاري التحديث...' : 'Updating...') : (isRtl ? 'تحديث كلمة المرور' : 'Update password')}
              </Button>
            </div>
          </div>

          {/* Change Email Card */}
          <div className="yalla-card p-6 space-y-5 border border-border shadow-xs">
            <div className="pb-3 border-b border-border">
              <h3 className="font-bold text-sm text-foreground">{t('new_doctor_email_title', 'البريد الإلكتروني لحساب الطبيب')}</h3>
              <p className="text-xs text-muted-foreground">{t('new_doctor_email_desc', 'البريد المستخدم في تسجيل الدخول واستلام الإشعارات.')}</p>
            </div>
            <div className="space-y-4 pt-1">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-foreground">{t('new_doctor_email', 'البريد الإلكتروني الجديد')}</Label>
                <Input
                  type="email"
                  value={newDoctorEmail}
                  onChange={e => setNewDoctorEmail(e.target.value)}
                  placeholder={clinic?.doctorEmail || "doctor@clinic.com"}
                  className="h-10 text-xs rounded-xl text-left"
                  dir="ltr"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-foreground">{isRtl ? 'كلمة المرور الحالية لتأكيد تغيير البريد' : 'Current password to confirm the email change'}</Label>
                <PasswordInput
                  value={currentDoctorEmailPassword}
                  onChange={e => setCurrentDoctorEmailPassword(e.target.value)}
                  autoComplete="current-password"
                  className="h-10 text-xs rounded-xl text-left"
                  dir="ltr"
                />
              </div>
              <Button
                type="button"
                disabled={isUpdatingEmail || !newDoctorEmail || !currentDoctorEmailPassword || newDoctorEmail.trim().toLowerCase() === clinic?.doctorEmail?.toLowerCase()}
                onClick={async () => {
                  if (!newDoctorEmail || !newDoctorEmail.includes('@')) {
                    return toast.error((isRtl ? 'يرجى إدخال بريد إلكتروني صحيح' : 'Please enter a valid email'))
                  }
                  setIsUpdatingEmail(true)
                  try {
                    const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/change-email`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        newEmail: newDoctorEmail.trim().toLowerCase(),
                        currentPassword: currentDoctorEmailPassword
                      })
                    })
                    const data = await res.json().catch(() => ({}))
                    if (!res.ok) throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'فشل تحديث البريد' : 'Failed to update the email'))
                    toast.success((isRtl ? 'تم تحديث البريد الإلكتروني بنجاح' : 'Email updated'))
                    setClinic((prev: any) => ({ ...prev, doctorEmail: data.email }))
                    setNewDoctorEmail('')
                    setCurrentDoctorEmailPassword('')
                    window.location.reload()
                  } catch (e: any) {
                    toast.error(e.message || (isRtl ? 'خطأ في تحديث البريد' : 'Error updating the email'))
                  } finally {
                    setIsUpdatingEmail(false)
                  }
                }}
                className="w-full sm:w-auto h-10 px-5 bg-secondary text-secondary-foreground hover:bg-secondary/80 font-bold rounded-xl text-xs cursor-pointer"
              >
                {isUpdatingEmail ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'حفظ البريد الإلكتروني' : 'Save email')}
              </Button>
            </div>
          </div>

          {/* Per-user help icons switch (saved on the server) */}
          <HelpIconsSetting slug={slug} />

          {/* Danger zone: reset the clinic to a fresh start (doctor only, server-side) */}
          {isClinicFeatureEnabled(clinic, 'clinicReset') && <ClinicResetCard slug={slug} isRtl={isRtl} />}
        </div>
      )}

      
      {/* TAB BRANDING: Clinic Branding & Thermal Printing */}
      {activeTab === 'branding' && isOwnerSectionVisible(clinic, 'settings.branding') && (
        <div className="space-y-6">
          {/* Settings Form */}
          <div className="yalla-card p-6 space-y-6">
            <div className="pb-3 border-b border-border">
              <h3 className="font-bold text-base text-foreground flex items-center gap-2">
                <Palette className="w-5 h-5 text-primary" />
                {t('branding_settings_title', 'إعدادات هوية العيادة والطباعة الحرارية')}
              </h3>
              <p className="text-xs text-muted-foreground mt-1">
                {t('branding_settings_desc', 'تخصيص الشعار الملون، شعار الفواتير الحرارية 80mm أحادي اللون، ألوان الهوية، ونصوص التذييل')}
              </p>
            </div>

            {!canEditBranding && (
              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-400 text-xs flex items-start gap-3">
                <Lock className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h4 className="font-bold">{t('branding_locked_title', 'تعديل هوية العيادة مقفول')}</h4>
                  <p className="leading-relaxed opacity-90">
                    {t('branding_locked_desc', 'ميزة تخصيص الهوية البصرية (الشعارات، الألوان، ونصوص الفواتير) مقفولة في باقة اشتراك عيادتك الحالية أو تم تقييدها من قبل إدارة المنصة Super Admin. لتعديلها يرجى الترقية أو التواصل مع الدعم.')}
                  </p>
                </div>
              </div>
            )}

            <fieldset disabled={!canEditBranding} className={`space-y-6 ${!canEditBranding ? 'opacity-60 pointer-events-none' : ''}`}>
              {/* Logos Section */}
              <div hidden={!isOwnerSectionVisible(clinic, 'settings.branding.logos')} className="space-y-4">
                <h4 className="font-bold text-xs text-foreground pb-1 border-b border-border">{t('clinic_logos', 'شعارات العيادة')}</h4>

                {/* Standard Colored Logo */}
                <div className="space-y-1.5">
                  <MediaUploader
                    label={t('standard_logo_url', 'شعار العيادة الملون (Standard Color Logo)')}
                    hint={t('standard_logo_hint', 'يظهر في صفحة الحجز، التقارير المالية A4، ولوحة التحكم. الحد الأقصى 2 ميجابايت.')}
                    value={logoUrl}
                    onChange={setLogoUrl}
                    folder="logos"
                    maxSizeMB={2}
                  />
                </div>

                {/* Monochrome Thermal Receipt Logo */}
                <div className="space-y-1.5">
                  <MediaUploader
                    label={t('thermal_mono_logo_url', 'شعار الفاتورة الحرارية 80mm (أحادي اللون 1-Bit Mono)')}
                    hint={t('thermal_mono_logo_hint', 'لوجو أسود وأبيض عالي التباين بدون تدرجات رمادية للحصول على أعلى دقة طباعة على ورق 80mm الحراري. الحد الأقصى 2 ميجابايت.')}
                    value={thermalMonoLogoUrl}
                    onChange={setThermalMonoLogoUrl}
                    folder="logos"
                    maxSizeMB={2}
                  />
                </div>
              </div>

              {/* Colors Section */}
              <div hidden={!isOwnerSectionVisible(clinic, 'settings.branding.colors')} className="space-y-4 pt-2">
                <h4 className="font-bold text-xs text-foreground pb-1 border-b border-border">{t('brand_colors', 'ألوان الهوية البصرية')}</h4>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold text-muted-foreground">{t('primary_color', 'اللون الأساسي (Primary)')}</Label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={primaryColor}
                        onChange={e => setPrimaryColor(e.target.value)}
                        className="w-10 h-10 rounded-xl cursor-pointer border border-border p-0.5 bg-background shrink-0"
                      />
                      <Input
                        value={primaryColor}
                        onChange={e => setPrimaryColor(e.target.value)}
                        className="h-10 text-xs rounded-xl font-mono text-left"
                        dir="ltr"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold text-muted-foreground">{t('secondary_color', 'اللون الثانوي (Secondary)')}</Label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={secondaryColor}
                        onChange={e => setSecondaryColor(e.target.value)}
                        className="w-10 h-10 rounded-xl cursor-pointer border border-border p-0.5 bg-background shrink-0"
                      />
                      <Input
                        value={secondaryColor}
                        onChange={e => setSecondaryColor(e.target.value)}
                        className="h-10 text-xs rounded-xl font-mono text-left"
                        dir="ltr"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Slogan & Notes Section */}
              <div hidden={!isOwnerSectionVisible(clinic, 'settings.branding.texts')} className="space-y-4 pt-2">
                <h4 className="font-bold text-xs text-foreground pb-1 border-b border-border">{t('texts_and_slogans', 'النصوص والشعارات')}</h4>

                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-muted-foreground">{t('clinic_slogan', 'شعار العيادة اللفظي (Slogan / Tagline)')}</Label>
                  <Input
                    value={slogan}
                    onChange={e => setSlogan(e.target.value)}
                    placeholder={t('slogan_placeholder', 'رعايتكم أولويتنا وراحتكم هدفنا')}
                    className="h-10 text-xs rounded-xl"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-muted-foreground">{t('receipt_subtitle', 'نص رأس الفاتورة الحرارية (Receipt Subtitle)')}</Label>
                  <Input
                    value={receiptHeaderNote}
                    onChange={e => setReceiptHeaderNote(e.target.value)}
                    placeholder={t('receipt_subtitle_placeholder', 'مثال: عيادة تخصصية - استشاري جراحة')}
                    className="h-10 text-xs rounded-xl"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-muted-foreground">{t('receipt_footer_note', 'تذييل الفاتورة الحرارية (Footer Note)')}</Label>
                  <Textarea
                    value={receiptFooterNote}
                    onChange={e => setReceiptFooterNote(e.target.value)}
                    rows={2}
                    placeholder={t('receipt_footer_placeholder', 'يرجى الاحتفاظ بالإيصال للاستشارة - نتمنى لكم الشفاء العاجل')}
                    className="text-xs rounded-xl"
                  />
                </div>
              </div>
            </fieldset>
          </div>

          {/* Live Preview Side (Thermal & Brand Card) */}
          <div className="grid sm:grid-cols-2 gap-6 items-start">
            
            {/* Preview 1: Thermal Receipt 80mm Simulation */}
            <div className="yalla-card p-5 space-y-3 bg-muted/40 border border-border">
              <div className="flex items-center justify-between pb-2 border-b border-border">
                <h4 className="font-bold text-xs text-foreground flex items-center gap-1.5">
                  <Printer className="w-4 h-4 text-muted-foreground" />
                  {t('thermal_preview_title', 'معاينة الفاتورة الحرارية (80mm Thermal Preview)')}
                </h4>
                <Badge variant="outline" className="text-[0.625rem] font-mono">80mm ESC/POS</Badge>
              </div>

              {/* Thermal Paper Simulation */}
              <div className="bg-white p-5 rounded-xl shadow-xs border border-slate-200 text-center font-mono text-xs space-y-2.5 max-w-[290px] mx-auto text-slate-900" dir={dir}>
                {thermalMonoLogoUrl || logoUrl ? (
                  <img
                    src={safeImageUrl(thermalMonoLogoUrl || logoUrl)}
                    alt="Thermal Logo"
                    className="w-14 h-14 object-contain mx-auto filter grayscale contrast-200"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full border-2 border-dashed border-slate-400 flex items-center justify-center mx-auto text-[0.625rem] font-bold">
                    LOGO
                  </div>
                )}
                <div>
                  <h5 className="font-black text-sm text-[#182230]">{clinicName || t('clinic_name', 'العيادة')}</h5>
                  <p className="text-[0.625rem] text-slate-600 font-bold">{receiptHeaderNote || `${doctorTitle} ${doctorName || t('doctor', 'الطبيب')}`}</p>
                </div>

                {/* Prominent Large Queue Number At Top */}
                <div className="bg-slate-900 text-white rounded-xl py-2 px-3 text-center my-2 shadow-xs">
                  <div className="text-[0.59375rem] font-bold text-slate-300">{t('queue_ticket_label', 'رقم الدور في الكشف')}</div>
                  <div className="text-3xl font-black tracking-wider font-mono"># 3</div>
                </div>

                <div className="border-t border-dashed border-slate-400 my-2"></div>
                <div className={`text-[0.6875rem] space-y-1.5 ${isRtl ? 'text-right' : 'text-left'}`}>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{t('receipt_number', 'رقم الإيصال:')}</span>
                    <span className="font-bold font-mono">#INV-2026-0042</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{t('date', 'التاريخ:')}</span>
                    <span className="font-mono">{new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{t('patient', 'المريض:')}</span>
                    <span className="font-bold">{isRtl ? 'أحمد محمد علي' : 'Ahmed Mohamed Ali'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{t('service', 'الخدمة:')}</span>
                    <span className="font-bold">{t('normal_consultation', 'كشف عيادة عادي')}</span>
                  </div>
                  <div className="flex justify-between items-center font-black text-xs pt-1.5 border-t border-slate-200">
                    <span>{t('amount_due', 'المبلغ المطلوب:')}</span>
                    <span className="text-sm font-black text-[#087CF4]">300 {t('currency_egp', 'ج.م')}</span>
                  </div>
                  <div className="flex justify-between text-[0.625rem] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded font-bold">
                    <span>{t('payment_status', 'حالة الدفع:')}</span>
                    <span>{t('paid_in_full_check', 'تم السداد بالكامل ✓')}</span>
                  </div>
                </div>
                <div className="border-t border-dashed border-slate-400 my-2"></div>
                <p className="text-[0.625rem] text-slate-500 leading-tight">
                  {receiptFooterNote || t('receipt_footer_placeholder', 'يرجى الاحتفاظ بالإيصال للاستشارة - نتمنى لكم الشفاء العاجل')}
                </p>
              </div>
            </div>

            {/* Preview 2: Colored Digital Brand Card */}
            <div className="yalla-card p-5 space-y-3">
              <h4 className="font-bold text-xs text-foreground">{t('digital_brand_preview', 'معاينة الهوية الرقمية الملونة')}</h4>
              <div
                style={{ backgroundColor: primaryColor }}
                className="p-5 rounded-2xl text-white text-center space-y-2 shadow-md"
              >
                {logoUrl && (
                  <img
                    src={safeImageUrl(logoUrl)}
                    alt="Logo Preview"
                    className="w-12 h-12 rounded-xl object-cover bg-white p-1 mx-auto shadow-xs"
                  />
                )}
                <h4 className="font-black text-base">{clinicName || t('clinic_name', 'العيادة')}</h4>
                <p className="text-xs opacity-90">{slogan || t('slogan_placeholder', 'رعايتكم أولويتنا وراحتكم هدفنا')}</p>
                <div className="pt-2 flex justify-center gap-2">
                  <span
                    style={{ backgroundColor: secondaryColor }}
                    className="text-[0.625rem] font-bold px-3 py-1 rounded-full text-white"
                  >
                    {doctorTitle} {doctorName || t('doctor', 'الطبيب')}
                  </span>
                </div>
              </div>
            </div>

          </div>
        </div>
      )}


      {/* TAB 1: Profile & Visual Identity */}
      {activeTab === 'profile' && isOwnerSectionVisible(clinic, 'settings.profile') && (
        <div className="yalla-card p-6 sm:p-8 max-w-4xl space-y-6">
          <div className="pb-3 border-b border-border">
            <h3 className="font-bold text-base text-foreground flex items-center gap-2">
              <Building2 className="w-5 h-5 text-primary" />
              {t('general_clinic_data', 'البيانات العامة للعيادة')}
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">{t('general_clinic_desc', 'تخصيص بيانات الطبيب والعيادة التي تظهر للمرضى في الصفحة الرئيسية')}</p>
          </div>

              {/* Doctor Photo Section */}
              <div hidden={!isOwnerSectionVisible(clinic, 'settings.profile.doctor')} className="p-4 rounded-2xl bg-muted/40 border border-border space-y-3">
                <MediaUploader
                  label={t('doctor_photo_label', 'صورة الطبيب (تظهر في الواجهة الرئيسية والمعاينة الحية)')}
                  hint={t('doctor_photo_hint', 'ارفع صورة الطبيب من جهازك مباشرة (JPEG, PNG, WebP بحد أقصى 2 ميجابايت).')}
                  value={photoUrl}
                  onChange={setPhotoUrl}
                  folder="doctor_photos"
                />
              </div>

              {/* Clinic Facility / Main Branch Photo Section */}
              <div hidden={!isOwnerSectionVisible(clinic, 'settings.profile.doctor')} className="p-4 rounded-2xl bg-muted/40 border border-border space-y-3">
                <MediaUploader
                  label={t('clinic_branch_photo_label', 'صورة مبنى العيادة / الفرع الرئيسي (تظهر في شاشة حجز المريض والخرائط)')}
                  hint={isRtl ? 'ارفع صورة مبنى أو مقر العيادة الرئيسي من جهازك (JPEG, PNG, WebP بحد أقصى 2 ميجابايت).' : 'Upload a photo of the clinic building from your device (JPEG, PNG, or WebP, up to 2 MB).'}
                  value={branchImage}
                  onChange={setBranchImage}
                  folder="branch_photos"
                  maxSizeMB={2}
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-muted-foreground">{t('clinic_name', 'اسم العيادة')}</Label>
                <Input
                  value={clinicName}
                  onChange={e => setClinicName(e.target.value)}
                  placeholder={t('clinic_name', 'عيادة د. أحمد عبد العزيز')}
                  className="h-10 text-xs rounded-xl"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-muted-foreground">{t('treating_doctor_name', 'اسم الطبيب المعالج')}</Label>
                  <div className="flex gap-2">
                    <select
                      value={doctorTitle}
                      onChange={e => setDoctorTitle(e.target.value)}
                      className="h-10 text-xs rounded-xl border border-border px-2 bg-background text-foreground w-24 shrink-0"
                    >
                      <option value="د.">{tDynamic('د.')}</option>
                      <option value="أ.د.">{tDynamic('أ.د.')}</option>
                      <option value="دكتورة">{tDynamic('دكتورة')}</option>
                      <option value="استشاري">{tDynamic('استشاري')}</option>
                      <option value="طبيب">{tDynamic('طبيب')}</option>
                      <option value="">{tDynamic('بدون لقب')}</option>
                    </select>
                    <Input
                      value={doctorName}
                      onChange={e => setDoctorName(e.target.value)}
                      placeholder={t('doctor', 'أحمد عبد العزيز')}
                      className="h-10 text-xs rounded-xl flex-1"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-muted-foreground">{t('specialty_and_title', 'التخصص والمسمى')}</Label>
                  <Input
                    value={specialty}
                    onChange={e => setSpecialty(e.target.value)}
                    placeholder={t('specialty', 'استشاري الطب الباطني والجهاز الهضمي')}
                    className="h-10 text-xs rounded-xl"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-muted-foreground">{t('certification_title_label', 'اللقب / الاعتماد (يظهر على صورة الطبيب)')}</Label>
                  <Input
                    value={certificationTitle}
                    onChange={e => setCertificationTitle(e.target.value)}
                    placeholder={t('certified_doctor', 'طبيب معتمد رسمياً')}
                    className="h-10 text-xs rounded-xl"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-muted-foreground">{t('experience_years_label', 'سنوات الخبرة (تظهر في البادج العائم على الصورة)')}</Label>
                  <Input
                    type="number"
                    min={1}
                    max={60}
                    value={experienceYears}
                    onChange={e => setExperienceYears(e.target.value)}
                    placeholder="10"
                    className="h-10 text-xs rounded-xl font-bold"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-muted-foreground">{t('doctor_bio_label', 'نبذة تعريفية (تظهر للمرضى في الواجهة)')}</Label>
                <Textarea
                  value={heroSubtitle}
                  onChange={e => setHeroSubtitle(e.target.value)}
                  placeholder={(isRtl ? 'نقدم لك ولأسرتك رعاية صحية متكاملة تعتمد على أحدث التقنيات وأفضل الكوادر الطبية المتخصصة...' : 'We provide you and your family with complete healthcare using the latest technology and specialized medical staff...')}
                  className="text-xs rounded-xl h-24 leading-relaxed"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-muted-foreground">{t('system_primary_color', 'اللون الرئيسي للنظام')}</Label>
                <div className="flex items-center gap-3">
                  <input
                    type="color"
                    value={primaryColor}
                    onChange={e => setPrimaryColor(e.target.value)}
                    className="w-10 h-10 rounded-xl cursor-pointer border border-border p-0.5 bg-background shrink-0"
                  />
                  <Input
                    value={primaryColor}
                    onChange={e => setPrimaryColor(e.target.value)}
                    className="h-10 w-32 font-mono text-xs rounded-xl text-left"
                    dir="ltr"
                  />
                </div>
              </div>

              <div hidden={!isOwnerSectionVisible(clinic, 'settings.profile.prices')} className="grid sm:grid-cols-1 gap-4 pt-1">
                <div className="space-y-1.5 p-3 rounded-xl bg-muted/30 border border-border">
                  <Label className="text-xs font-bold text-muted-foreground">{t('show_prices_to_patients', 'إظهار أسعار الكشوفات للمرضى')}</Label>
                  <div className="flex items-center gap-2 pt-1">
                    <Switch checked={showPrices} onCheckedChange={setShowPrices} />
                    <span className="text-xs text-foreground font-bold">{showPrices ? t('prices_visible', 'الأسعار ظاهرة') : t('prices_hidden', 'الأسعار مخفية')}</span>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 pt-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-primary" />
                    <span>{t('detailed_clinic_address', 'عنوان العيادة التفصيلي')}</span>
                  </Label>
                  <span className="text-[0.625rem] text-muted-foreground font-medium">{isRtl ? 'يظهر للمرضى على الخريطة وصفحة الحجز والروشتة' : 'Shown to patients on the map, booking page, and prescription'}</span>
                </div>
                <Input
                  value={address}
                  onChange={e => setAddress(e.target.value)}
                  placeholder={(isRtl ? 'مثال: شارع التسعين الشمالي، التجمع الخامس، مبنى CMC الطبي، الدور الثاني، القاهرة' : 'e.g. North 90th St, Fifth Settlement, CMC Medical Building, 2nd floor, Cairo')}
                  className="h-10 text-xs rounded-xl"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5 col-span-2">
                  <Label className="text-xs font-bold text-muted-foreground">{t('doctor_phone_label', 'رقم تليفون الطبيب (شخصي)')}</Label>
                  <PhoneInputWithCountry
                    value={doctorPhone}
                    onChange={(fullNumber) => setDoctorPhone(fullNumber)}
                    size="sm"
                  />
                </div>

                <div className="space-y-1.5 col-span-2">
                  <Label className="text-xs font-bold text-muted-foreground">{t('clinic_phone_numbers', 'أرقام هواتف العيادة (للحجز والواتساب)')}</Label>
                  <div className="space-y-2">
                    {phones.map((p, idx) => (
                      <div key={idx} className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <div className="flex-1 min-w-0">
                          <PhoneInputWithCountry
                            value={p}
                            onChange={(fullNumber) => {
                              const newPhones = [...phones]
                              newPhones[idx] = fullNumber
                              setPhones(newPhones)
                            }}
                            size="sm"
                          />
                        </div>
                        <div className="flex items-center gap-2 sm:w-64">
                        <Input
                          value={phoneNotes[idx] || ''}
                          maxLength={80}
                          onChange={(e) => {
                            const next = [...phoneNotes]
                            while (next.length < phones.length) next.push('')
                            next[idx] = e.target.value
                            setPhoneNotes(next)
                          }}
                          placeholder={isRtl ? 'ملاحظة (مثال: للطوارئ فقط)' : 'Note (e.g. emergencies only)'}
                          aria-label={isRtl ? 'ملاحظة على الرقم' : 'Note for this number'}
                          className="h-10 text-xs rounded-xl flex-1"
                        />
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            setPhones(phones.filter((_, i) => i !== idx))
                            setPhoneNotes(phoneNotes.filter((_, i) => i !== idx))
                          }}
                          className="text-rose-500 hover:text-rose-600 hover:bg-rose-500/10 shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                        </div>
                      </div>
                    ))}
                    <Button
                      variant="outline"
                      onClick={() => {
                        setPhoneNotes([...phones.map((_, i) => phoneNotes[i] || ''), ''])
                        setPhones([...phones, ''])
                      }}
                      className="w-full border-dashed h-10 text-xs font-bold text-primary border-primary/30 hover:bg-primary/5 cursor-pointer"
                    >
                      <Plus className={`w-4 h-4 ${isRtl ? 'ml-2' : 'mr-2'}`} /> {t('add_another_phone', 'إضافة رقم آخر')}
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5 col-span-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-bold text-muted-foreground">{t('google_maps_link', 'رابط موقع العيادة (Google Maps)')}</Label>
                    <span className="text-[0.625rem] text-sky-500 font-bold">{isRtl ? 'استخراج تلقائي للإحداثيات 📍' : 'Auto-extract coordinates 📍'}</span>
                  </div>
                  <Input
                    value={mapsLink}
                    onChange={e => {
                      const val = e.target.value
                      setMapsLink(val)
                      const coords = extractCoordsFromLink(val)
                      if (coords) {
                        setLatitude(String(coords.lat))
                        setLongitude(String(coords.lng))
                      } else if (val.includes('maps.app.goo.gl') || val.includes('goo.gl')) {
                        fetch(`/api/resolve-maps-coords?url=${encodeURIComponent(val)}`)
                          .then((res) => res.json())
                          .then((data) => {
                            if (data.success && data.lat && data.lng) {
                              setLatitude(String(data.lat))
                              setLongitude(String(data.lng))
                              toast.success((isRtl ? 'تم استخراج إحداثيات العيادة تلقائياً من الرابط المختصر' : 'Clinic coordinates extracted from the short link'))
                            }
                          })
                          .catch(() => {})
                      }
                    }}
                    placeholder="https://maps.google.com/..."
                    className={`h-10 text-xs rounded-xl font-mono ${isRtl ? 'text-right' : 'text-left'}`}
                    dir="ltr"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 col-span-2">
                  <div className="space-y-1">
                    <Label className="text-[0.6875rem] font-bold text-muted-foreground">{isRtl ? 'Latitude (خط العرض)' : 'Latitude'}</Label>
                    <Input
                      value={latitude}
                      onChange={(e) => setLatitude(e.target.value)}
                      placeholder="30.1294"
                      className="h-10 text-xs rounded-xl font-mono"
                      dir="ltr"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[0.6875rem] font-bold text-muted-foreground">{isRtl ? 'Longitude (خط الطول)' : 'Longitude'}</Label>
                    <Input
                      value={longitude}
                      onChange={(e) => setLongitude(e.target.value)}
                      placeholder="31.2485"
                      className="h-10 text-xs rounded-xl font-mono"
                      dir="ltr"
                    />
                  </div>
                </div>
              </div>
            </div>
      )}

      {/* TAB BOOKING DESIGN: Advanced Booking Page Customization */}
      {activeTab === 'booking_design' && isOwnerSectionVisible(clinic, 'settings.booking_design') && (
        <div className="space-y-6">
          <BookingPageEditor
            value={bookingPageConfig}
            onChange={(newCfg: BookingPageConfig) => {
              setBookingPageConfig(newCfg)
              if (newCfg.primaryColor && newCfg.primaryColor !== primaryColor) {
                setPrimaryColor(newCfg.primaryColor)
              }
              if (newCfg.secondaryColor && newCfg.secondaryColor !== secondaryColor) {
                setSecondaryColor(newCfg.secondaryColor)
              }
            }}
          />
        </div>
      )}

      {/* TAB 2: Queue & Visit Duration */}
      {activeTab === 'queue' && isOwnerSectionVisible(clinic, 'settings.queue') && (
        <div className="yalla-card p-6 max-w-2xl space-y-5">
          <div className="flex items-center gap-2 pb-3 border-b border-border">
            <Clock className="w-5 h-5 text-primary" />
            <h3 className="font-bold text-sm text-foreground">{t('queue_organization_speed', 'تنظيم المواعيد وسرعة الكشف')}</h3>
          </div>

          <div className="space-y-4">
            <div className="space-y-2 pb-4 border-b border-border">
              <Label className="text-xs font-bold text-muted-foreground">
                {t('avg_visit_time_mins', 'متوسط وقت الكشف المتوقع لكل مريض (بالدقائق)')}
              </Label>
              <Input
                type="number"
                value={averageVisitTime}
                onChange={e => setAverageVisitTime(Number(e.target.value))}
                className="h-10 text-sm rounded-xl max-w-xs font-bold"
                min={3}
                max={60}
              />
              <p className="text-[0.6875rem] text-muted-foreground">
                {t('avg_visit_time_hint', 'يُستخدم لحساب الوقت التقريبي المتبقي لشاشة تتبع دور المريض الذكية تلقائياً.')}
              </p>
            </div>

            {/* Booking Availability (Today Only vs Today + Future Days) */}
            <div className="space-y-3 pb-4 border-b border-border">
              <div>
                <Label className="text-xs font-bold text-foreground block">
                  {t('booking_availability_label', 'نطاق وإتاحة مواعيد الحجز للمرضى')}
                </Label>
                <p className="text-[0.6875rem] text-muted-foreground mt-0.5">
                  {t('booking_availability_desc', 'حدد ما إذا كان الحجز متاحاً لليوم الحالي فقط أو اليوم الحالي والأيام القادمة')}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-xl">
                <div
                  onClick={() => setBookingAvailability('all_days')}
                  className={`p-3.5 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                    bookingAvailability === 'all_days'
                      ? 'border-primary bg-primary/10 shadow-xs ring-2 ring-primary/20'
                      : 'border-border bg-card hover:border-primary/50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-foreground">
                      {t('booking_all_days', 'اليوم الحالي والأيام القادمة')}
                    </span>
                    <span className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                      bookingAvailability === 'all_days' ? 'border-primary bg-primary' : 'border-muted-foreground'
                    }`}>
                      {bookingAvailability === 'all_days' && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                    </span>
                  </div>
                  <p className="text-[0.6875rem] text-muted-foreground">
                    {t('booking_all_days_desc', 'إتاحة الحجز لليوم وللأيام القادمة حتى أسبوع وفقاً لجدول العمل المعتمد')}
                  </p>
                </div>

                <div
                  onClick={() => setBookingAvailability('today_only')}
                  className={`p-3.5 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                    bookingAvailability === 'today_only'
                      ? 'border-amber-500 bg-amber-500/10 shadow-xs ring-2 ring-amber-500/20'
                      : 'border-border bg-card hover:border-amber-500/50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-foreground">
                      {t('booking_today_only', 'اليوم الحالي فقط')}
                    </span>
                    <span className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                      bookingAvailability === 'today_only' ? 'border-amber-500 bg-amber-500' : 'border-muted-foreground'
                    }`}>
                      {bookingAvailability === 'today_only' && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                    </span>
                  </div>
                  <p className="text-[0.6875rem] text-muted-foreground">
                    {t('booking_today_only_desc', 'حصر الحجز لليوم الحالي فقط ومنع المرضى من حجز أي تواريخ مستقبلية')}
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-2 pb-4 border-b border-border">
              <Label className="text-xs font-bold text-muted-foreground">
                {t('max_daily_bookings_label', 'الحد الأقصى لعدد الكشوفات يومياً')}
              </Label>
              <Input
                type="number"
                value={maxDailyBookings || ''}
                onChange={e => setMaxDailyBookings(Number(e.target.value) || 0)}
                placeholder={t('max_daily_bookings_placeholder', 'مثال: 50 (أو 0 لعدد غير محدود)')}
                className="h-10 text-sm rounded-xl max-w-xs font-bold"
                min={0}
                max={500}
              />
              <p className="text-[0.6875rem] text-muted-foreground">
                {t('max_daily_bookings_hint', 'عند اكتمال هذا العدد من الحجوزات في أي يوم، يتم إغلاق الحجز لذلك اليوم تلقائياً وإتاحة اليوم التالي للمرضى.')}
              </p>
            </div>

            <div hidden={!isOwnerSectionVisible(clinic, 'settings.queue.schedule')} className="space-y-4 pt-4 border-t border-border">
              <h4 className="font-bold text-sm text-foreground">{t('weekly_operating_hours', 'مواعيد العمل الأسبوعية')}</h4>
              <p className="text-xs text-muted-foreground">{t('weekly_operating_desc', 'تحديد أيام العمل ومواعيد استقبال المرضى')}</p>
              {services.length > 1 && (
                <p className="text-[0.6875rem] text-muted-foreground">{isRtl ? 'اضغط على خدمة تحت أي يوم لتحديد الخدمات المتاحة فيه فقط (مثال: الجمعة للطوارئ فقط). "كل الخدمات" يعني أن اليوم مفتوح لكل الخدمات.' : 'Tap a service under any day to offer only the chosen services that day (e.g. Friday for emergencies only). "All services" keeps every service open.'}</p>
              )}
              <div className="space-y-3">
                {weeklySchedule.map((day, idx) => (
                  <div key={day.id} className="p-3 bg-muted/40 border border-border rounded-xl space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3 w-32">
                      <Switch
                        checked={day.isOpen}
                        onCheckedChange={(val) => {
                          const newS = [...weeklySchedule];
                          newS[idx].isOpen = val;
                          setWeeklySchedule(newS);
                        }}
                      />
                      <span className="text-xs font-bold text-foreground">{tDynamic(day.day)}</span>
                    </div>
                    {day.isOpen && (
                      <div className="flex items-center gap-2">
                        <Input
                          type="time"
                          value={day.start}
                          onChange={(e) => {
                            const newS = [...weeklySchedule];
                            newS[idx].start = e.target.value;
                            setWeeklySchedule(newS);
                          }}
                          className="h-9 text-xs w-28"
                        />
                        <span className="text-xs text-muted-foreground">{t('to_time', 'إلى')}</span>
                        <Input
                          type="time"
                          value={day.end}
                          onChange={(e) => {
                            const newS = [...weeklySchedule];
                            newS[idx].end = e.target.value;
                            setWeeklySchedule(newS);
                          }}
                          className="h-9 text-xs w-28"
                        />
                      </div>
                    )}
                  </div>
                  {day.isOpen && (
                    <DayServicesPicker
                      services={services}
                      value={(day as any).serviceIds}
                      onChange={(ids) => setWeeklySchedule(weeklySchedule.map((d, i) => (i === idx ? { ...d, serviceIds: ids } : d)))}
                    />
                  )}
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-4 pt-4 border-t border-border">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                <div>
                  <h4 className="font-bold text-sm text-foreground flex items-center gap-2">
                    <Clock className="w-4 h-4 text-primary" />
                    <span>{t('queue_ordering_pattern', 'نظام ترتيب الأدوار (نمط الدخول الديناميكي)')}</span>
                  </h4>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {t('queue_ordering_dynamic_desc', 'اربط الأدوار بخدمات العيادة الفعلية. الحصص الموجبة تتناوب بالتتابع ضمن الدورة، والقيمة (0) تعني أولوية فورية عند الكشف التالي.')}
                  </p>
                </div>
              </div>

              {/* Add Service Rule Toolbar */}
              <div className="p-3.5 bg-muted/40 rounded-2xl border border-border flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <select
                  value={selectedServiceToAdd}
                  onChange={e => setSelectedServiceToAdd(e.target.value)}
                  className="flex-1 h-10 px-3 rounded-xl border border-border bg-background text-xs font-bold text-foreground outline-none"
                >
                  <option value="">{isRtl ? '-- اختر خدمة من خدمات العيادة لإضافتها للدورة --' : '-- Choose a clinic service to add to the cycle --'}</option>
                  {services.map(s => (
                    <option key={s.id} value={s.id}>
                      {tDynamic(s.name)} ({s.price} {isRtl ? 'ج.م' : 'EGP'}) {s.isUrgent ? (isRtl ? '— [كشف مستعجل]' : '— [Urgent]') : ''}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  onClick={() => {
                    if (!selectedServiceToAdd) {
                      toast.error((isRtl ? 'يرجى اختيار خدمة لإضافتها إلى نمط الدخول' : 'Please choose a service to add to the entry pattern'))
                      return
                    }
                    const s = services.find(x => String(x.id) === String(selectedServiceToAdd))
                    if (!s) return
                    const already = queuePattern.some(p => String(p.serviceId) === String(s.id))
                    if (already) {
                      toast.info((isRtl ? 'هذه الخدمة موجودة بالفعل في نمط الدخول' : 'This service is already in the entry pattern'))
                      return
                    }
                    const isUrg = s.isUrgent || s.name?.includes('مستعجل') || String(s.id) === '3'
                    setQueuePattern(prev => [
                      ...prev,
                      { serviceId: String(s.id), serviceName: s.name, quota: isUrg ? 0 : 2 }
                    ])
                    setSelectedServiceToAdd('')
                    toast.success(isRtl ? `تمت إضافة خدمة (${s.name}) إلى نمط الدخول بنجاح` : `Service (${s.name}) added to the entry pattern`)
                  }}
                  className="h-10 px-4 text-xs font-bold yalla-gradient-btn text-white rounded-xl shadow-xs shrink-0 flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>{isRtl ? 'إضافة للقاعدة' : 'Add to rule'}</span>
                </Button>
              </div>

              {/* Dynamic Queue Rules Table / Cards */}
              <div className="space-y-2">
                {queuePattern.length === 0 ? (
                  <div className="p-6 text-center rounded-2xl border border-dashed border-border bg-muted/20 text-muted-foreground text-xs font-medium">
                    {isRtl ? 'لم يتم تحديد نمط دخول حتى الآن. سيتم ترتيب المرضى حسب أولوية الحجز الزمني الافتراضية.' : 'No entry pattern set yet. Patients will be ordered by booking time by default.'}
                  </div>
                ) : (
                  queuePattern.map((rule, idx) => {
                    const matchedService = services.find(s => String(s.id) === String(rule.serviceId))
                    const displayName = matchedService?.name || rule.serviceName || `${isRtl ? 'خدمة' : 'Service'} #${rule.serviceId}`
                    const isImmediate = Number(rule.quota) === 0

                    return (
                      <div
                        key={rule.serviceId + '_' + idx}
                        className={`p-3 rounded-2xl border transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
                          isImmediate
                            ? 'bg-rose-500/5 border-rose-500/30'
                            : 'bg-card border-border hover:border-primary/40'
                        }`}
                      >
                        {/* Position & Name */}
                        <div className="flex items-center gap-2.5 min-w-[200px]">
                          <span className="w-6 h-6 rounded-lg bg-muted text-muted-foreground font-mono text-xs font-black flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-black text-foreground">{displayName}</span>
                              {matchedService?.price !== undefined && (
                                <span className="text-[0.625rem] text-muted-foreground font-bold font-mono">
                                  ({matchedService.price} {isRtl ? 'ج.م' : 'EGP'})
                                </span>
                              )}
                            </div>
                            <span className={`text-[0.625rem] font-bold inline-flex items-center gap-1 mt-0.5 ${
                              isImmediate ? 'text-rose-600 dark:text-rose-400' : 'text-primary'
                            }`}>
                              {isImmediate ? (
                                <>
                                  <Zap className="w-3 h-3 fill-rose-500 text-rose-500" />
                                  <span>{isRtl ? 'أولوية فورية (تدخل فوراً قبل أي خدمة أخرى)' : 'Immediate priority (enters before any other service)'}</span>
                                </>
                              ) : (
                                <>
                                  <RefreshCw className="w-3 h-3" />
                                  <span>{isRtl ? `ضمن الدورة (${rule.quota} حالات متتالية)` : `In cycle (${rule.quota} consecutive cases)`}</span>
                                </>
                              )}
                            </span>
                          </div>
                        </div>

                        {/* Quota Setting & Reorder Controls */}
                        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                          <div className="flex items-center gap-1.5 bg-muted/50 px-2 py-1 rounded-xl border border-border">
                            <Label className="text-[0.625rem] font-bold text-muted-foreground whitespace-nowrap">
                              {isRtl ? 'عدد الحالات:' : 'Cases:'}
                            </Label>
                            <Input
                              type="number"
                              min={0}
                              max={50}
                              value={rule.quota}
                              onChange={e => {
                                const val = Math.max(0, parseInt(e.target.value) || 0)
                                setQueuePattern(prev =>
                                  prev.map((item, i) => (i === idx ? { ...item, quota: val } : item))
                                )
                              }}
                              className={`h-7 w-16 text-center text-xs font-black rounded-lg ${
                                isImmediate
                                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                                  : 'bg-background font-mono'
                              }`}
                            />
                            <span className="text-[0.625rem] text-muted-foreground">
                              {isImmediate ? (isRtl ? '(0=فوري)' : '(0=immediate)') : (isRtl ? 'حالات' : 'cases')}
                            </span>
                          </div>

                          {/* Up Button */}
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            disabled={idx === 0}
                            onClick={() => {
                              if (idx === 0) return
                              setQueuePattern(prev => {
                                const next = [...prev]
                                const temp = next[idx - 1]
                                next[idx - 1] = next[idx]
                                next[idx] = temp
                                return next
                              })
                            }}
                            className="h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground disabled:opacity-30"
                            title={(isRtl ? 'تحريك لأعلى' : 'Move up')}
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </Button>

                          {/* Down Button */}
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            disabled={idx === queuePattern.length - 1}
                            onClick={() => {
                              if (idx >= queuePattern.length - 1) return
                              setQueuePattern(prev => {
                                const next = [...prev]
                                const temp = next[idx + 1]
                                next[idx + 1] = next[idx]
                                next[idx] = temp
                                return next
                              })
                            }}
                            className="h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground disabled:opacity-30"
                            title={(isRtl ? 'تحريك لأسفل' : 'Move down')}
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </Button>

                          {/* Delete Button */}
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            onClick={() => {
                              setQueuePattern(prev => prev.filter((_, i) => i !== idx))
                              toast.info(isRtl ? `تم حذف قاعدة (${displayName}) من نمط الدخول` : `Rule (${displayName}) removed from the entry pattern`)
                            }}
                            className="h-8 w-8 rounded-lg text-muted-foreground hover:text-rose-600 hover:bg-rose-500/10"
                            title={(isRtl ? 'حذف من النمط' : 'Remove from pattern')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                    )
                  })
                )}
              </div>

              {/* Live Preview of Expected Entry Sequence */}
              {queuePattern.length > 0 && (
                <div className="p-4 rounded-2xl bg-secondary/30 border border-border space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                    <Sparkles className="w-3.5 h-3.5 text-primary" />
                    <span>{isRtl ? 'المعاينة التوضيحية لتسلسل الدخول المتوقع:' : 'Preview of the expected entry sequence:'}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
                    {/* Immediate Priority Notice */}
                    {queuePattern.some(r => Number(r.quota) === 0) && (
                      <span className="px-2.5 py-1 rounded-xl bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 font-bold flex items-center gap-1">
                        <Zap className="w-3 h-3 fill-rose-500 text-rose-500" />
                        <span>
                          {isRtl ? 'أولوية فورية:' : 'Immediate priority:'}{' '}
                          {queuePattern
                            .filter(r => Number(r.quota) === 0)
                            .map(r => services.find(s => String(s.id) === String(r.serviceId))?.name || r.serviceName)
                            .join('، ')}
                        </span>
                      </span>
                    )}

                    {/* Cycle Sequence */}
                    {(() => {
                      const cycleItems = queuePattern.filter(r => Number(r.quota) > 0)
                      if (cycleItems.length === 0) return null

                      const pills: Array<{ name: string; num: number }> = []
                      cycleItems.forEach(r => {
                        const sName = services.find(s => String(s.id) === String(r.serviceId))?.name || r.serviceName || (isRtl ? 'خدمة' : 'Service')
                        for (let c = 1; c <= Math.min(Number(r.quota) || 1, 5); c++) {
                          pills.push({ name: sName, num: c })
                        }
                      })

                      return (
                        <>
                          {pills.map((p, i) => (
                            <React.Fragment key={i}>
                              <span className="px-2 py-0.5 rounded-lg bg-card border border-border font-bold text-foreground">
                                {p.name} #{p.num}
                              </span>
                              {i < pills.length - 1 && (
                                <span className="text-muted-foreground font-bold">←</span>
                              )}
                            </React.Fragment>
                          ))}
                          <span className="text-primary font-black px-1.5 py-0.5 bg-primary/10 rounded-md">
                            {isRtl ? '(ثم تتكرر الدورة 🔁)' : '(then the cycle repeats 🔁)'}
                          </span>
                        </>
                      )
                    })()}
                  </div>

                  <p className="text-[0.6875rem] text-muted-foreground pt-1">
                    * ملاحظة: يتم تجاوز أي خدمة فارغة تلقائياً بدون إيقاف الطابور، مع الحفاظ الكامل على أرقام التذاكر الثابتة للمرضى.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Services & Pricing */}
      {activeTab === 'services' && isOwnerSectionVisible(clinic, 'settings.services') && (
        <div className="yalla-card p-6 space-y-6">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-border">
            <div>
              <h3 className="font-bold text-sm text-foreground">{t('services_catalog_title', 'الخدمات والأسعار المعتمدة في العيادة')}</h3>
              <p className="text-xs text-muted-foreground">{t('services_catalog_desc', 'تظهر هذه الخدمات في نموذج حجز المرضى وشاشة دور اليوم')}</p>
            </div>
          </div>

          {/* Add New Service Form */}
          <div className="p-4 rounded-xl bg-muted/40 border border-border flex flex-col sm:flex-row gap-3 items-end">
            <div className="flex-1 space-y-1 w-full">
              <Label htmlFor="new-service-name" className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground">{t('service_name', 'اسم الخدمة')}</Label>
              <Input
                id="new-service-name"
                value={newServiceName}
                onChange={e => setNewServiceName(e.target.value)}
                placeholder={t('service_name_placeholder', 'مثال: رسم قلب، متابعة سكر')}
                className="h-10 text-xs rounded-xl bg-background"
              />
            </div>
            <div className="w-full sm:w-40 space-y-1">
              <Label htmlFor="new-service-price" className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground">{t('service_price_egp', 'السعر (ج.م)')}</Label>
              <Input
                id="new-service-price"
                type="number"
                value={newServicePrice}
                onChange={e => setNewServicePrice(Number(e.target.value))}
                className="h-10 text-xs rounded-xl bg-background"
              />
            </div>
            <Button
              onClick={addService}
              className="h-10 px-5 text-xs font-bold yalla-gradient-btn text-white rounded-xl shadow-xs"
            >
              <Plus className={`w-4 h-4 ${isRtl ? 'ml-1' : 'mr-1'}`} />
              {t('add_service', 'إضافة خدمة')}
            </Button>
          </div>

          {/* Existing Services List */}
          <div className="divide-y divide-border">
            {services.map((service) => (
              <div key={service.id} className="py-3.5 flex items-center justify-between">
                <div>
                  <h4 className="font-bold text-xs text-foreground">{tDynamic(service.name)}</h4>
                  <span className="text-xs font-black text-emerald-600 dark:text-emerald-400">{service.price} {t('currency_egp', 'ج.م')}</span>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => removeService(service.id)}
                  className="text-muted-foreground hover:text-rose-600 hover:bg-rose-500/10"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'services' && isOwnerSectionVisible(clinic, 'settings.services') && (
        <div className="yalla-card mt-5 p-6 space-y-5">
          <div className="pb-3 border-b border-border">
            <h3 className="font-bold text-sm text-foreground">{isRtl ? 'الخدمات الداخلية (أثناء الكشف)' : 'Internal services (during the visit)'}</h3>
            <p className="text-xs text-muted-foreground">
              {isRtl
                ? 'زي حقنة، رسم قلب، غيار جرح. الدكتور أو الاستقبال يضيفها للمريض، وتتحسب في الفاتورة ويدفعها وهو خارج، وتظهر في الحسابات.'
                : 'Such as an injection, ECG or dressing. The doctor or reception adds them to the visit; they are billed, paid on the way out and counted in the accounts.'}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-muted/40 border border-border flex flex-col sm:flex-row gap-3 items-end">
            <div className="flex-1 space-y-1 w-full">
              <Label className="text-xs font-bold text-muted-foreground">{isRtl ? 'اسم الخدمة' : 'Service name'}</Label>
              <Input
                value={newInternalName}
                onChange={e => setNewInternalName(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addInternalService() } }}
                placeholder={isRtl ? 'مثال: حقنة عضل' : 'e.g. IM injection'}
                className="h-10 text-xs rounded-xl bg-background"
              />
            </div>
            <div className="w-full sm:w-40 space-y-1">
              <Label className="text-xs font-bold text-muted-foreground">{isRtl ? 'السعر (ج.م)' : 'Price (EGP)'}</Label>
              <Input
                type="number"
                min={0}
                value={newInternalPrice}
                onChange={e => setNewInternalPrice(e.target.value)}
                className="h-10 text-xs rounded-xl bg-background"
              />
            </div>
            <Button onClick={addInternalService} className="h-10 px-5 text-xs font-bold yalla-gradient-btn text-white rounded-xl shadow-xs">
              <Plus className={`w-4 h-4 ${isRtl ? 'ml-1' : 'mr-1'}`} />
              {isRtl ? 'إضافة' : 'Add'}
            </Button>
          </div>
          {internalServices.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs font-bold text-muted-foreground">
              {isRtl ? 'لسه مفيش خدمات داخلية. ضيف أول خدمة فوق.' : 'No internal services yet. Add the first one above.'}
            </p>
          ) : (
            <div className="divide-y divide-border">
              {internalServices.map((svc) => (
                <div key={svc.id} className="py-3 flex items-center justify-between gap-3">
                  <Input
                    value={svc.name}
                    onChange={e => setInternalServices(prev => prev.map(x => x.id === svc.id ? { ...x, name: e.target.value } : x))}
                    className="h-9 flex-1 text-xs font-bold rounded-xl"
                  />
                  <div className="flex items-center gap-1.5">
                    <Input
                      type="number"
                      min={0}
                      value={svc.price}
                      onChange={e => setInternalServices(prev => prev.map(x => x.id === svc.id ? { ...x, price: Math.max(0, Number(e.target.value) || 0) } : x))}
                      className="h-9 w-24 text-xs font-black rounded-xl tabular-nums"
                    />
                    <span className="text-[0.6875rem] font-bold text-muted-foreground">{isRtl ? 'ج.م' : 'EGP'}</span>
                  </div>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => setInternalServices(prev => prev.filter(x => x.id !== svc.id))}
                    className="text-muted-foreground hover:text-rose-600 hover:bg-rose-500/10"
                    aria-label={isRtl ? 'حذف' : 'Remove'}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: Payment Methods */}
      {activeTab === 'payment' && isOwnerSectionVisible(clinic, 'settings.payment') && (
        <div className="yalla-card p-6 max-w-2xl space-y-6">
          <div className="pb-3 border-b border-border">
            <h3 className="font-bold text-base text-foreground">{t('payment_methods_title', 'طرق الدفع المتاحة للمرضى')}</h3>
            <p className="text-xs text-muted-foreground mt-0.5">{t('payment_methods_desc', 'تحكم في إظهار أو إخفاء طرق الدفع الثلاثة عند حجز المريض عبر الإنترنت')}</p>
          </div>

          {/* 1. Cash at Clinic (الدفع في العيادة - نقداً عند الحضور) */}
          <div className="p-4 bg-muted/30 rounded-2xl border border-border">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <Banknote className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-sm text-foreground">{t('enable_cash_payment', 'تفعيل الدفع في العيادة (نقداً عند الحضور)')}</h4>
                  <p className="text-xs text-muted-foreground">{t('cash_payment_desc', 'إتاحة خيار السداد كاش في العيادة عند وصول المريض لموعد الكشف')}</p>
                </div>
              </div>
              <Switch
                checked={isCashEnabled}
                onCheckedChange={setIsCashEnabled}
              />
            </div>
          </div>

          {/* 2 & 3. Online Payment Methods (المحفظة الإلكترونية + إنستاباي) */}
          <div className="p-4 bg-muted/30 rounded-2xl border border-border space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-border/70">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
                  <CreditCard className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-sm text-foreground">{t('enable_online_payment', 'تفعيل الدفع الإلكتروني (Online Payment)')}</h4>
                  <p className="text-xs text-muted-foreground">{t('online_payment_desc', 'إتاحة الدفع عبر محفظة إلكترونية أو انستاباي أثناء حجز المريض')}</p>
                </div>
              </div>
              <Switch
                checked={onlinePaymentEnabled}
                onCheckedChange={setOnlinePaymentEnabled}
              />
            </div>

            {onlinePaymentEnabled && (
              <div className="space-y-4 pt-1">
                {/* E-Wallet (المحفظة الإلكترونية) */}
                <div className="flex items-center justify-between p-3.5 bg-card rounded-xl border border-border">
                  <div className="flex items-center gap-3">
                    <Switch checked={isWalletEnabled} onCheckedChange={setIsWalletEnabled} />
                    <div className="flex items-center gap-2">
                      <Wallet className="w-4 h-4 text-rose-500" />
                      <p className="font-bold text-sm text-foreground">{t('enable_e_wallet', 'تفعيل الدفع بالمحفظة الإلكترونية (فودافون كاش وغيرها)')}</p>
                    </div>
                  </div>
                </div>
                {isWalletEnabled && (
                  <div className={`space-y-1.5 ${isRtl ? 'pr-12' : 'pl-12'}`}>
                    <Label className="text-xs font-bold text-muted-foreground">{t('wallet_number', 'رقم المحفظة الإلكترونية')}</Label>
                    <PhoneInputWithCountry
                      value={walletNumber}
                      onChange={(fullNumber) => setWalletNumber(fullNumber)}
                      size="sm"
                    />
                  </div>
                )}

                {/* InstaPay (إنستاباي) */}
                <div className="flex items-center justify-between p-3.5 bg-card rounded-xl border border-border">
                  <div className="flex items-center gap-3">
                    <Switch checked={isInstapayEnabled} onCheckedChange={setIsInstapayEnabled} />
                    <div className="flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-purple-500" />
                      <p className="font-bold text-sm text-foreground">{t('enable_instapay', 'تفعيل الدفع عبر إنستاباي (InstaPay)')}</p>
                    </div>
                  </div>
                </div>
                {isInstapayEnabled && (
                  <div className={`space-y-1.5 ${isRtl ? 'pr-12' : 'pl-12'}`}>
                    <Label className="text-xs font-bold text-muted-foreground">{t('instapay_handle', 'معرف إنستاباي (InstaPay Handle)')}</Label>
                    <Input
                      value={instapayHandle}
                      onChange={e => setInstapayHandle(e.target.value)}
                      placeholder="name@instapay"
                      className={`h-10 text-xs rounded-xl font-mono ${isRtl ? 'text-right' : 'text-left'}`}
                      dir="ltr"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Warning banner if all 3 payment methods are turned off */}
          {!isCashEnabled && (!onlinePaymentEnabled || (!isWalletEnabled && !isInstapayEnabled)) && (
            <div className="p-4 rounded-2xl bg-amber-500/10 border-2 border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-bold flex items-center gap-2.5">
              <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
              <span>{t('no_payment_methods_warning', 'تنبيه: تم تعطيل جميع طرق الدفع. يجب تفعيل طريقة واحدة على الأقل ليتمكن المرضى من تأكيد الحجز.')}</span>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: Staff & Permissions */}
      {activeTab === 'staff' && isOwnerSectionVisible(clinic, 'settings.staff') && (
        <div className="yalla-card p-6 space-y-6">
          <div className="pb-3 border-b border-border">
            <h3 className="font-bold text-sm text-foreground">{t('staff_accounts_permissions', 'حسابات المساعدين والصلاحيات الممنوحة')}</h3>
            <p className="text-xs text-muted-foreground">{t('staff_accounts_desc', 'إدارة حسابات الدخول لسكرتارية العيادة وتحديد الأقسام المتاحة لهم')}</p>
          </div>

          {/* Permissions Toggle Matrix (Unified Assistant Access) */}
          <div className="p-4 rounded-xl bg-muted/40 border border-border space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-black text-foreground">{isRtl ? 'الصلاحيات العامة للمساعدين' : 'Default assistant permissions'}</h4>
                <p className="text-[0.6875rem] text-muted-foreground mt-0.5">
                  {isRtl
                    ? 'بتتطبق على كل مساعد مالوش صلاحيات خاصة. تقدر تدي أي مساعد صلاحيات مختلفة من زر التعديل جنب اسمه. من غير "الحسابات" مفيش أي مبلغ فلوس هيظهر.'
                    : 'Apply to every assistant without custom permissions. Give one assistant different access from the edit button next to their name. Without "Accounts" no money amount is shown.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAssistantPermissions(['appointments', 'patients', 'accounts'])}
                  className="text-[0.6875rem] font-bold px-2.5 py-1 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 cursor-pointer"
                >
                  صلاحية استقبال قياسية
                </button>
                <button
                  type="button"
                  onClick={() => setAssistantPermissions(['appointments', 'patients', 'prescriptions', 'drugs', 'lab', 'inventory', 'accounts', 'finance'])}
                  className="text-[0.6875rem] font-bold px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 cursor-pointer"
                >
                  تحديد الكل
                </button>
              </div>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              {visibleSectionOptions(clinic).map(opt => ({ id: opt.id, label: isRtl ? opt.ar : opt.en })).map(perm => (
                <label key={perm.id} className="flex items-center gap-2 text-xs font-bold text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={assistantPermissions.includes(perm.id)}
                    onChange={() => togglePermission(perm.id)}
                    className="rounded text-primary focus:ring-primary"
                  />
                  <span>{perm.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Patient Privacy Controls for Assistants */}
          {isClinicFeatureEnabled(clinic, 'patientPrivacyControls') && (
            <div className="p-4 rounded-xl bg-amber-50/40 dark:bg-amber-950/20 border border-amber-500/30 space-y-3">
              <div>
                <h4 className="text-xs font-black text-foreground">{isRtl ? 'خصوصية بيانات المرضى للمساعدين' : 'Patient data privacy for assistants'}</h4>
                <p className="text-[0.6875rem] text-muted-foreground mt-0.5">
                  {isRtl ? 'عند إيقاف أي صلاحية، يتم حجب البيانات عن واجهة المساعد والبحث والتصدير واستجابات الخادم تلقائيًا.' : 'When a permission is off, the data is hidden from the assistant\'s screens, search, exports, and server responses.'}
                </p>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                {PATIENT_PRIVACY_OPTIONS.map((o) => ({ key: o.key, label: o.ar, labelEn: o.en, desc: o.descAr, descEn: o.descEn })).map((item) => (
                  <div key={item.key} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-card border border-border">
                    <div>
                      <div className="text-xs font-bold text-foreground">{isRtl ? item.label : item.labelEn}</div>
                      <div className="text-[0.625rem] text-muted-foreground">{isRtl ? item.desc : item.descEn}</div>
                    </div>
                    <Switch
                      checked={patientPrivacy[item.key]}
                      onCheckedChange={(val) =>
                        setPatientPrivacy((prev) => ({ ...prev, [item.key]: val }))
                      }
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Add Assistant Form */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end p-4 bg-muted/30 rounded-2xl border border-border">
            <div className="space-y-1">
              <Label className="text-xs font-bold text-muted-foreground">{t('assistant_name', 'اسم المساعد')}</Label>
              <Input
                type="text"
                value={newAssistantName}
                onChange={e => setNewAssistantName(e.target.value)}
                placeholder={(isRtl ? 'مثال: أحمد مصطفى' : 'e.g. Ahmed Mostafa')}
                className="h-10 text-xs rounded-xl"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold text-muted-foreground">{isRtl ? 'البريد أو اسم المستخدم' : 'Email or username'}</Label>
              <Input
                type="text"
                dir="ltr"
                value={newAssistantEmail}
                onChange={e => setNewAssistantEmail(e.target.value)}
                placeholder="assistant@clinic.com"
                className="h-10 text-xs rounded-xl"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold text-muted-foreground">{t('assistant_password', 'كلمة المرور')}</Label>
              <PasswordInput
                value={newAssistantPassword}
                onChange={e => setNewAssistantPassword(e.target.value)}
                placeholder="••••••••"
                className="h-10 text-xs rounded-xl"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold text-muted-foreground">{t('assistant_branch', 'الفرع المخصص للمساعد')}</Label>
              <select
                value={newAssistantBranchId}
                onChange={e => setNewAssistantBranchId(e.target.value)}
                className="w-full h-10 px-3 text-xs font-bold bg-background border border-border rounded-xl text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
              >
                {branches.length === 0 && (
                  <option value="main">{isRtl ? 'الفرع الرئيسي' : 'Main Branch'}</option>
                )}
                {branches.map(b => (
                  <option key={b.id} value={b.id}>
                    {b.name || (isRtl ? 'فرع العيادة' : 'Clinic branch')}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2 lg:col-span-4 flex justify-end pt-1">
              <Button
                onClick={addAssistant}
                disabled={savingAssistants}
                className="h-10 px-6 text-xs font-bold yalla-gradient-btn text-white rounded-xl shadow-xs"
              >
                <Plus className={`w-4 h-4 ${isRtl ? 'ml-1' : 'mr-1'}`} />
                {t('add_assistant', 'إضافة مساعد وتخصيص الفرع')}
              </Button>
            </div>
          </div>

          {/* Assistants List */}
          <div className="divide-y divide-border">
            {assistants.map((ass) => {
              const login = ass.email || ass.username || ''
              const custom = Array.isArray(ass.permissions)
              const sectionLabels = visibleSectionOptions(clinic)
                .filter((opt) => (custom ? ass.permissions : assistantPermissions).includes(opt.id))
                .map((opt) => (isRtl ? opt.ar : opt.en))
              return (
              <div key={ass.id} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-bold text-xs text-foreground">{ass.name ? `${ass.name} (${login})` : login}</p>
                    <span className="text-[0.625rem] font-bold px-2 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/20">
                      {isRtl ? 'فرع:' : 'Branch:'} {ass.branchName ? tDynamic(ass.branchName) : (isRtl ? 'الفرع الرئيسي' : 'Main Branch')}
                    </span>
                    {ass.isActive === false && (
                      <span className="text-[0.625rem] font-bold px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-600 border border-rose-500/20">
                        {isRtl ? 'موقوف' : 'Disabled'}
                      </span>
                    )}
                    <span className={`text-[0.625rem] font-bold px-2 py-0.5 rounded-md border ${custom ? 'bg-amber-500/10 text-amber-700 border-amber-500/20' : 'bg-muted text-muted-foreground border-border'}`}>
                      {custom ? (isRtl ? 'صلاحيات خاصة' : 'Custom permissions') : (isRtl ? 'الصلاحيات العامة' : 'Default permissions')}
                    </span>
                  </div>
                  <span className="text-[0.625rem] text-muted-foreground mt-0.5 block truncate">
                    {sectionLabels.length ? sectionLabels.join(isRtl ? '، ' : ', ') : (isRtl ? 'مفيش أقسام مسموحة' : 'No sections allowed')}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={savingAssistants}
                    onClick={() => setEditingAssistant({ ...ass })}
                    aria-label={isRtl ? 'تعديل حساب المساعد' : 'Edit assistant account'}
                    title={isRtl ? 'تعديل الحساب والصلاحيات' : 'Edit account & permissions'}
                    className="text-muted-foreground hover:text-primary hover:bg-primary/10"
                  >
                    <Pencil className="w-4 h-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={savingAssistants}
                    onClick={() => removeAssistant(ass.id)}
                    aria-label={isRtl ? 'حذف حساب المساعد' : 'Delete assistant account'}
                    className="text-muted-foreground hover:text-rose-600 hover:bg-rose-500/10"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
              )
            })}
            <AssistantAccountModal
              account={editingAssistant}
              branches={branches}
              clinic={clinic}
              isRtl={isRtl}
              defaultPermissions={assistantPermissions}
              defaultPrivacy={patientPrivacy}
              takenIdentities={assistants
                .filter((a) => a.id !== editingAssistant?.id)
                .flatMap((a) => [a.email, a.username].filter(Boolean).map((v: string) => v.toLowerCase()))}
              onClose={() => setEditingAssistant(null)}
              onSave={saveEditedAssistant}
            />
          </div>

          {/* Dedicated Lab & Radiology Portal Accounts */}
          <div className="pt-6 mt-6 border-t border-border space-y-4">
            {isLabEnabled && (<>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h4 className="font-black text-sm text-teal-700 dark:text-teal-400">
                  حسابات بوابة المعمل والأشعة المستقلة
                </h4>
                <p className="text-xs text-muted-foreground">
                  أنشئ اسم مستخدم وكلمة مرور خاصة بفريق المعمل والأشعة. عند الدخول من نفس صفحة تسجيل الدخول سيتم توجيههم تلقائياً إلى لوحة المعمل المستقلة.
                </p>
              </div>
              <a
                href={`/clinic/${slug}/lab`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-bold text-teal-600 hover:underline shrink-0"
              >
                فتح بوابة المعمل ↗
              </a>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-teal-500/5 p-4 rounded-xl border border-teal-500/20">
              <div className="space-y-1">
                <Label className="text-[0.6875rem] font-bold">اسم مسؤول المعمل</Label>
                <Input
                  placeholder="مثال: د. سارة (المعمل)"
                  value={newLabName}
                  onChange={(e) => setNewLabName(e.target.value)}
                  className="bg-background h-10 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[0.6875rem] font-bold">اسم المستخدم أو البريد</Label>
                <Input
                  placeholder="lab_main أو lab@clinic.com"
                  value={newLabIdentifier}
                  onChange={(e) => setNewLabIdentifier(e.target.value)}
                  className="bg-background h-10 text-xs font-mono"
                  dir="ltr"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[0.6875rem] font-bold">كلمة المرور</Label>
                <Input
                  type="password"
                  placeholder="6 أحرف على الأقل"
                  value={newLabPassword}
                  onChange={(e) => setNewLabPassword(e.target.value)}
                  className="bg-background h-10 text-xs font-mono"
                  dir="ltr"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[0.6875rem] font-bold">الفرع المخصص</Label>
                <select
                  value={newLabBranchId}
                  onChange={(e) => setNewLabBranchId(e.target.value)}
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-teal-500/20"
                >
                  {branches.length === 0 && <option value="main">الفرع الرئيسي</option>}
                  {branches.map(b => (
                    <option key={b.id} value={b.id}>
                      {b.name} {b.isMain ? '(رئيسي)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2 lg:col-span-4 flex justify-end pt-1">
                <Button
                  type="button"
                  disabled={savingLabAccount}
                  onClick={addLabAccount}
                  className="h-10 px-6 text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white rounded-xl shadow-xs cursor-pointer"
                >
                  <Plus className={`w-4 h-4 ${isRtl ? 'ml-1' : 'mr-1'}`} />
                  {savingLabAccount ? 'جاري الحفظ...' : 'إنشاء وتفعيل حساب المعمل'}
                </Button>
              </div>
            </div>

            <div className="divide-y divide-border">
              {labAccounts.length === 0 ? (
                <p className="text-xs text-muted-foreground py-2">لا توجد حسابات معمل مضافة بعد.</p>
              ) : (
                labAccounts.map((labAcc) => (
                  <div key={labAcc.id} className="py-3 flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="font-bold text-xs text-foreground">
                          {labAcc.name || 'مسؤول المعمل'} ({labAcc.username || labAcc.email})
                        </p>
                        <span className="text-[0.625rem] font-bold px-2 py-0.5 rounded-md bg-teal-500/10 text-teal-700 dark:text-teal-300 border border-teal-500/20">
                          فرع: {labAcc.branchName || 'الفرع الرئيسي'}
                        </span>
                      </div>
                      <span className="text-[0.625rem] text-muted-foreground mt-0.5 block">
                        صلاحية: بوابة المعمل والأشعة المستقلة (/clinic/{slug}/lab)
                      </span>
                    </div>
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={savingLabAccount}
                      onClick={() => removeLabAccount(labAcc.id)}
                      className="text-muted-foreground hover:text-rose-600 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                ))
              )}
            </div>

            {/* Lab Staff Full Permissions (like Assistant) */}
            <div className="pt-5 mt-5 border-t border-border space-y-4">
              <div>
                <h5 className="font-black text-xs text-foreground">صلاحيات فريق المعمل والأشعة (تحكم كامل مثل المساعد)</h5>
                <p className="text-[0.6875rem] text-muted-foreground">
                  حدد الأقسام والبيانات المسموح لحسابات المعمل بالوصول إليها (بما في ذلك إظهار أو إخفاء اسم المريض ورقم هاتفه).
                </p>
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {[
                  { key: 'showPatientName' as const, label: 'إظهار اسم المريض' },
                  { key: 'showPatientPhone' as const, label: 'إظهار رقم الهاتف' },
                  { key: 'showPatientCode' as const, label: 'إظهار كود المريض' },
                  { key: 'allowApproveResults' as const, label: 'اعتماد النتائج والتقارير' },
                ].map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-border bg-muted/30 cursor-pointer text-xs font-bold"
                  >
                    <span>{item.label}</span>
                    <input
                      type="checkbox"
                      checked={labPermissions[item.key]}
                      onChange={(e) =>
                        setLabPermissions((prev) => ({ ...prev, [item.key]: e.target.checked }))
                      }
                    />
                  </label>
                ))}
              </div>

              <div className="grid sm:grid-cols-3 lg:grid-cols-4 gap-2">
                {[
                  { id: 'orders', label: 'طلبات التحاليل' },
                  { id: 'samples', label: 'العينات ومراحل التنفيذ' },
                  { id: 'tests', label: 'نتائج التحاليل' },
                  { id: 'radiology', label: 'الأشعة والتصوير' },
                  { id: 'settings', label: 'دليل التحاليل والأسعار' },
                  { id: 'patients', label: 'سجل مرضى المعمل' },
                  { id: 'inventory', label: 'المخزون والمستلزمات' },
                  { id: 'accounts', label: 'الحسابات والفواتير' },
                  { id: 'finance', label: 'التقارير المالية' },
                  { id: 'tv', label: 'شاشة نداء المعمل' },
                  { id: 'whatsapp', label: 'رسائل الواتساب' },
                ].map((mod) => {
                  const checked = labPermissions.modules.includes(mod.id)
                  return (
                    <label
                      key={mod.id}
                      className={`flex items-center gap-2 p-2 rounded-xl border text-[0.6875rem] font-bold cursor-pointer transition ${
                        checked
                          ? 'border-primary/40 bg-primary/10 text-primary'
                          : 'border-border bg-background text-muted-foreground'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setLabPermissions((prev) => ({
                            ...prev,
                            modules: checked
                              ? prev.modules.filter((m) => m !== mod.id)
                              : [...prev.modules, mod.id],
                          }))
                        }
                      />
                      <span>{mod.label}</span>
                    </label>
                  )
                })}
              </div>
            </div>

            </>)}

            {/* Patient Code Format Setting (QR vs Barcode + Live Preview) */}
            <div className={`grid sm:grid-cols-12 gap-4 items-center ${isLabEnabled ? 'pt-5 mt-5 border-t border-border' : ''}`}>
              <div className="sm:col-span-7 space-y-2">
                <h5 className="font-black text-xs text-foreground">{isLabEnabled ? 'نظام كود المرضى (العيادة والمعمل)' : 'نظام كود المرضى'}</h5>
                <p className="text-[0.6875rem] text-muted-foreground">
                  {isLabEnabled
                    ? 'كل مريض في العيادة أو المعمل يحصل على كود رقمي فريد. اختر طريقة عرض وطباعة الكود على الملفات والتقارير والملصقات.'
                    : 'كل مريض في العيادة يحصل على كود رقمي فريد. اختر طريقة عرض وطباعة الكود على الملفات والتقارير والملصقات.'}
                </p>
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setPatientCodeType('qr')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer transition ${
                      patientCodeType === 'qr'
                        ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                        : 'bg-background text-muted-foreground border-border'
                    }`}
                  >
                    QR Code (موصى به)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPatientCodeType('barcode')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer transition ${
                      patientCodeType === 'barcode'
                        ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                        : 'bg-background text-muted-foreground border-border'
                    }`}
                  >
                    باركود طولي (Barcode)
                  </button>
                </div>
              </div>
              <div className="sm:col-span-5 rounded-2xl border border-border bg-muted/30 p-3 flex flex-col items-center justify-center gap-1.5">
                <span className="text-[0.625rem] font-bold text-muted-foreground">معاينة مباشرة لكود المريض:</span>
                <BarcodeSvg value="10005" mode={patientCodeType} height={42} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: Print Settings */}
      {activeTab === 'print' && isOwnerSectionVisible(clinic, 'settings.print') && (
        <div className="yalla-card p-6 max-w-2xl space-y-4">
          <div className="pb-3 border-b border-border">
            <h3 className="font-bold text-sm text-foreground">{t('print_settings_title', 'إعدادات ورقة الروشتة المطبوعة (A4)')}</h3>
            <p className="text-xs text-muted-foreground">{t('print_settings_desc', 'تخصيص الهامش والترويسة السفلية في الطباعة')}</p>
          </div>
          <div className="p-4 rounded-xl bg-muted/40 border border-border space-y-2 text-xs text-foreground font-medium">
            <p className="font-bold text-foreground">{t('print_format_approved', 'تنسيق الطباعة المعتمد:')}</p>
            <p>✓ {t('print_bullet_1', 'تم ضبط مقاس الطباعة القياسي A4 بما يتوافق مع جميع طابعات العيادات الحرارية والعادية.')}</p>
            <p>✓ {t('print_bullet_2', 'يتم إخفاء أزرار التحكم والقوائم الجانبية تلقائياً أثناء أمر الطباعة.')}</p>
          </div>
        </div>
      )}

      {/* TAB 7: AI Assistant */}
      {activeTab === 'tv' && (
        <TvSettingsSection
          slug={slug}
          clinic={clinic}
          tvConfig={tvSettingsState}
          branches={Array.isArray(clinic?.branches) ? clinic.branches : []}
          onChange={setTvSettingsState}
          isSaving={savingTvSettings}
          onSave={async () => {
            setSavingTvSettings(true)
            const nextCfg: TvConfig = { ...tvSettingsState, updatedAt: Date.now() }
            setTvSettingsState(nextCfg)
            try {
              if (typeof window !== 'undefined') {
                localStorage.setItem(`clinic_${slug}_tv_settings`, JSON.stringify(nextCfg))
              }
              const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/settings`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ tvSettings: nextCfg }),
              })
              if (!res.ok) {
                const err = await res.json().catch(() => ({}))
                throw new Error(err.error || 'تعذر حفظ إعدادات شاشة النداء')
              }
              toast.success('تم حفظ إعدادات شاشة النداء بنجاح')
            } catch (e: any) {
              toast.error(e?.message || 'تعذر حفظ إعدادات شاشة النداء')
            } finally {
              setSavingTvSettings(false)
            }
          }}
        />
      )}

      {activeTab === 'ai' && isOwnerSectionVisible(clinic, 'settings.ai') && (
        <div className="yalla-card p-6 max-w-3xl space-y-6 text-center">
          <div className="pb-3 border-b border-border">
            <h3 className="font-bold text-sm text-foreground flex items-center justify-center gap-2">
              <Bot className="w-5 h-5 text-primary" />
              {t('ai_chatbot_settings', 'إعدادات المساعد الذكي (AI Chatbot)')}
            </h3>
          </div>
          <div className="p-8 rounded-2xl bg-muted/40 border border-border space-y-4">
            <Bot className="w-16 h-16 text-muted-foreground/60 mx-auto" />
            <h4 className="text-lg font-black text-foreground">{t('ai_managed_by_platform', 'هذه الخاصية تدار بواسطة الإدارة')}</h4>
            <p className="text-sm text-muted-foreground font-medium">
              {t('ai_managed_desc', 'لا يمكنك تعديل إعدادات المساعد الذكي أو تفعيله بنفسك. يرجى التواصل مع فريق الدعم الفني للمنصة.')}
            </p>
            {supportNumbers.filter((n: any) => n.isActive).length > 0 ? (
              <div className="flex flex-wrap justify-center gap-3 pt-6">
                {supportNumbers.filter((n: any) => n.isActive).map((num: any, idx: number) => (
                  <a key={idx} href={`https://wa.me/${cleanPhoneForWhatsApp(num.phone)}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 px-5 py-2.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 rounded-xl font-bold text-sm hover:bg-emerald-500/20 transition-colors shadow-xs">
                    <MessageCircle className="w-4 h-4" />
                    {num.label || t('technical_support', 'الدعم الفني')} - {num.phone}
                  </a>
                ))}
              </div>
            ) : (
              <p className="text-xs text-rose-500 font-bold pt-6">{t('no_support_numbers', 'لا توجد أرقام دعم فني متاحة حالياً.')}</p>
            )}
          </div>
        </div>
      )}

        </div>

        {/* Sticky Live Preview Column (Desktop, Left side in RTL) */}
        {bookingPreviewOn && (
          <div className="hidden lg:flex lg:col-span-5 sticky top-6 max-h-[calc(100vh-3rem)] flex-col space-y-3 z-20">
            <LiveViewportPreview
              title={t('patient_live_preview', (isRtl ? 'معاينة حية حقيقية' : 'Real live preview'))}
              subtitle={(isRtl ? 'تتحدث تلقائيًا مع التعديلات — قبل الحفظ' : 'Updates live with your changes — before saving')}
              src={`/clinic/${slug}?preview=1`}
              publicUrl={publicClinicUrl}
              defaultDevice={previewDevice}
              draftPayload={previewClinicData}
              localStorageKey={`clinic_live_preview_${slug}`}
              minInlineHeight={520}
              className="flex-1 max-h-[calc(100vh-3.5rem)]"
            />
          </div>
        )}
      </div>

      {/* Mobile Floating Action Button & Full-Screen Preview Drawer */}
      <div className="lg:hidden">
        <button
          type="button"
          onClick={() => setIsMobilePreviewOpen(true)}
          className="fixed bottom-6 start-6 z-40 bg-gradient-to-r from-blue-600 to-sky-600 text-white font-black px-4 py-3 rounded-full shadow-2xl flex items-center gap-2 text-xs hover:scale-105 transition-all cursor-pointer border border-white/20"
        >
          <Sparkles className="w-4 h-4 text-amber-300 animate-pulse" />
          <span>{t('preview_booking_page', 'معاينة صفحة الحجز')}</span>
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
        </button>

        <LatchedModal value={isMobilePreviewOpen} onClose={() => setIsMobilePreviewOpen(false)} size="lg" mobile="fullscreen" dir={isRtl ? 'rtl' : 'ltr'} className="sm:h-[88vh]">{(isMobilePreviewOpen) => (<>
              <ModalHeader icon={<Eye />} title={isRtl ? 'معاينة حية لصفحة الحجز' : 'Live booking page preview'} />
              <LiveViewportPreview
                title={(isRtl ? 'معاينة صفحة الحجز الحية' : 'Live booking page preview')}
                src={`/clinic/${slug}?preview=1`}
                publicUrl={publicClinicUrl}
                defaultDevice="mobile"
                draftPayload={previewClinicData}
                localStorageKey={`clinic_live_preview_${slug}`}
                minInlineHeight={460}
                className="flex-1 rounded-none border-0 shadow-none"
              />
            </>)}</LatchedModal>
      </div>

    </div>
  )
}
