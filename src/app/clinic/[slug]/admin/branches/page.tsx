'use client'

import { use, useEffect, useState } from 'react'
import {
  Building2, Plus, Edit, Trash2, MapPin, Phone, Clock,
  Calendar, CheckCircle2, XCircle, AlertCircle, Save, X,
  ExternalLink, Power, Archive, ShieldCheck, Image as ImageIcon, Sparkles, Lock, RefreshCw
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { toast } from 'sonner'
import { DayServicesPicker } from '@/components/settings/DayServicesPicker'
import { db } from '@/lib/firebase'
import {
  collection,
  query,
  where,
  getDocs,
  addDoc,
  updateDoc,
  doc
} from 'firebase/firestore'
import { Branch, BranchScheduleDay } from '@/types/clinic'
import { PhoneInputWithCountry } from '@/components/ui/PhoneInputWithCountry'
import { cleanPhoneForWhatsApp } from '@/lib/countryPhoneHelper'
import {
  DEFAULT_WEEKLY_SCHEDULE,
  ensureClinicHasMainBranch,
  getClinicBranches,
  checkScheduleConflicts,
  formatWeeklyScheduleSummary
} from '@/lib/branchService'
import { sanitizeAddress, isPlaceholderAddress, extractCoordsFromLink } from '@/lib/mapsHelper'
import { useLanguage } from '@/context/LanguageContext'
import { PageSkeleton } from '@/components/common/PageSkeleton'
import { serverMessage } from '@/lib/utils'
import { canDoctorEditHours } from '@/lib/clinicAccessPolicy'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { LatchedModal, ModalHeader } from '@/components/ui/modal'

const UNREGISTERED = 'main'

function clinicAsBranch(c: any): Branch {
  return {
    id: UNREGISTERED, clinicId: c.id, name: 'الفرع الرئيسي', isMain: true, isOpen: true,
    address: c.clinicAddress || c.address || '', phone: c.clinicPhone || '', mapsLink: c.mapsLink || '',
    slotDuration: c.averageVisitTime || 15, maxDailyBookings: c.maxDailyBookings || 0,
    weeklySchedule: c.weeklySchedule?.length ? c.weeklySchedule : DEFAULT_WEEKLY_SCHEDULE,
  } as Branch
}

export default function BranchesPage({ params }: { params: Promise<{ slug: string }> }) {
  const resolvedParams = use(params)
  const slug = resolvedParams.slug
  const { t, tDynamic, language, dir, isRtl } = useLanguage()

  const [clinic, setClinic] = useState<any>(null)
  const [branches, setBranches] = useState<Branch[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [currentRole, setCurrentRole] = useState<string>('doctor')

  useEffect(() => {
    setCurrentRole(localStorage.getItem('clinic_role') || 'doctor')
  }, [])

  const isOwner = currentRole === 'owner'

  // Edit / Add modal state
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingBranchId, setEditingBranchId] = useState<string | null>(null)

  // Form Fields
  const [name, setName] = useState('')
  const [governorate, setGovernorate] = useState('القاهرة')
  const [city, setCity] = useState('القاهرة')
  const [area, setArea] = useState('')
  const [address, setAddress] = useState('')
  const [mapsLink, setMapsLink] = useState('')
  const [latitude, setLatitude] = useState<string>('')
  const [longitude, setLongitude] = useState<string>('')
  const [phone, setPhone] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [image, setImage] = useState('')
  const [slotDuration, setSlotDuration] = useState<number>(15)
  const [maxDailyBookings, setMaxDailyBookings] = useState<number>(0)
  const [isOpen, setIsOpen] = useState(true)
  const [weeklySchedule, setWeeklySchedule] = useState<BranchScheduleDay[]>(DEFAULT_WEEKLY_SCHEDULE)
  const [conflicts, setConflicts] = useState<string[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isResolvingCoords, setIsResolvingCoords] = useState(false)

  const fetchClinicAndBranches = async () => {
    setIsLoading(true)
    setLoadError(null)
    try {
      // Fetch clinic data with the authenticated server route. The browser SDK
      // can no longer read /clinics directly under hardened Firestore rules.
      const clinicRes = await fetch(`/api/clinic/${encodeURIComponent(slug)}/private-settings`, {
        credentials: 'same-origin', cache: 'no-store'
      })
      const clinicData = await clinicRes.json().catch(() => ({}))
      if (!clinicRes.ok || !clinicData.clinic) {
        throw new Error(serverMessage(clinicData.error, isRtl) || (isRtl ? 'تعذر تحميل بيانات العيادة' : 'Could not load clinic data'))
      }
      setClinic(clinicData.clinic)

      // Fetch branches via server API (bypasses unauthenticated Firestore client rules)
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/branches`)
      if (res.ok) {
        const data = await res.json()
        if (Array.isArray(data.branches)) {
          // A clinic with no registered branch keeps its hours on the clinic
          // itself; it is shown here as its main branch.
          setBranches(data.branches.length > 0 ? data.branches : [clinicAsBranch(clinicData.clinic)])
          setIsLoading(false)
          return
        }
      }

      // A failed API read must not auto-create a phantom "main" branch.
      // Explicitly report the failure and keep clinic data untouched.
      throw new Error((isRtl ? 'تعذر استرجاع الفروع من الخادم؛ يرجى إعادة المحاولة' : 'Could not retrieve branches from the server; please try again'))
    } catch (err: any) {
      console.error('Error loading branches:', err)
      setLoadError(err.message || (isRtl ? 'حدث خطأ أثناء تحميل الفروع' : 'An error occurred while loading branches'))
      toast.error((isRtl ? 'حدث خطأ أثناء تحميل الفروع' : 'An error occurred while loading branches'))
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    fetchClinicAndBranches()
  }, [slug])

  // Live conflict checking whenever schedule changes
  useEffect(() => {
    if (!isModalOpen) return
    const candidate: Partial<Branch> = {
      id: editingBranchId || 'new',
      name: name || 'الفرع الجديد',
      weeklySchedule,
      isOpen
    }
    const detected = checkScheduleConflicts(branches, candidate)
    setConflicts(detected)
  }, [weeklySchedule, isOpen, name, editingBranchId, branches, isModalOpen])

  const branchesEnabled = clinic?.branchesEnabled !== false
  const canEditHours = currentRole === 'owner' || canDoctorEditHours(clinic)
  const allowDoctorCreateBranches = clinic?.allowDoctorCreateBranches !== false
  const maxBranches = typeof clinic?.maxBranches === 'number' ? clinic.maxBranches : 1
  const activeBranches = branches.filter((b) => !b.isArchived)
  const isLimitReached = activeBranches.length >= maxBranches
  const canAddBranch = false // New branch locations are registered by the platform owner only

  const openAddModal = () => {
    if (!isOwner && !allowDoctorCreateBranches) {
      toast.error(language === 'en' ? 'Adding branches is restricted by Platform Admin.' : 'إضافة الفروع مقيدة بواسطة إدارة المنصة.')
      return
    }
    if (!branchesEnabled) {
      toast.error((isRtl ? 'ميزة تعدد الفروع غير مفعلة لاشتراك عيادتكم. يرجى التواصل مع إدارة Yalla Clinic.' : 'Multi-branch is not enabled for your clinic\'s subscription. Please contact Yalla Clinic administration.'))
      return
    }
    if (isLimitReached) {
      toast.error(isRtl ? `لقد وصلت للحد الأقصى المسموح به من الفروع (${maxBranches} فرع). يرجى ترقية الباقة لإضافة فروع جديدة.` : `You have reached the maximum number of branches (${maxBranches}). Please upgrade your plan to add more.`)
      return
    }
    setEditingBranchId(null)
    setName('')
    setGovernorate('القاهرة')
    setCity('القاهرة')
    setArea('')
    setAddress('')
    setMapsLink('')
    setLatitude('')
    setLongitude('')
    setPhone(clinic?.clinicPhone || '')
    setWhatsapp(clinic?.clinicPhone || '')
    setImage('')
    setSlotDuration(15)
    setMaxDailyBookings(0)
    setIsOpen(true)
    setWeeklySchedule(DEFAULT_WEEKLY_SCHEDULE)
    setConflicts([])
    setIsModalOpen(true)
  }

  const openEditModal = (b: Branch) => {
    setEditingBranchId(b.id)
    setName(b.name || '')
    setGovernorate(b.governorate || 'القاهرة')
    setCity(b.city || 'القاهرة')
    setArea(b.area || '')
    setAddress(b.address || '')
    setMapsLink(b.mapsLink || '')
    setLatitude(b.latitude ? String(b.latitude) : '')
    setLongitude(b.longitude ? String(b.longitude) : '')
    setPhone(b.phone || '')
    setWhatsapp(b.whatsapp || '')
    setImage(b.image || '')
    setSlotDuration(b.slotDuration || 15)
    setMaxDailyBookings(b.maxDailyBookings || 0)
    setIsOpen(b.isOpen !== false)
    setWeeklySchedule(b.weeklySchedule?.length ? b.weeklySchedule : DEFAULT_WEEKLY_SCHEDULE)
    setConflicts([])
    setIsModalOpen(true)
  }

  const handleToggleScheduleDay = (index: number) => {
    setWeeklySchedule((prev) =>
      prev.map((d, i) => (i === index ? { ...d, isOpen: !d.isOpen } : d))
    )
  }

  const handleScheduleTimeChange = (index: number, field: 'start' | 'end', val: string) => {
    setWeeklySchedule((prev) =>
      prev.map((d, i) => (i === index ? { ...d, [field]: val } : d))
    )
  }

  const handleSaveBranch = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingBranchId) {
      toast.error((isRtl ? 'إضافة الفروع تتم من لوحة مالك المنصة فقط' : 'Branches can only be added from the platform owner dashboard'))
      return
    }
    if (conflicts.length > 0) {
      toast.error((isRtl ? 'يوجد تعارض بين مواعيد فروع الطبيب. يرجى تعديل المواعيد أولاً.' : 'There is a conflict between the doctor\'s branch schedules. Please adjust the schedules first.'))
      return
    }

    setIsSaving(true)
    try {
      const response = await fetch(`/api/clinic/${encodeURIComponent(slug)}/branches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          id: editingBranchId,
          slotDuration: Number(slotDuration) || 15,
          maxDailyBookings: Math.max(0, Number(maxDailyBookings) || 0),
          ...(editingBranchId === UNREGISTERED ? {} : { isOpen }),
          ...(canEditHours ? { weeklySchedule } : {}),
        })
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok || !data.success || !data.branch) {
        throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'فشل في حفظ إعدادات تشغيل الفرع' : 'Failed to save branch operating settings'))
      }
      setBranches((prev) => prev.map((b) => b.id === editingBranchId ? data.branch : b))
      await fetchClinicAndBranches()
      setIsModalOpen(false)
      toast.success((isRtl ? 'تم حفظ مواعيد الفرع وإعدادات الحجز بنجاح' : 'Branch schedule and booking settings saved'))
    } catch (error: any) {
      toast.error(error?.message || (isRtl ? 'تعذر حفظ إعدادات تشغيل الفرع' : 'Could not save branch operating settings'))
    } finally {
      setIsSaving(false)
    }
  }

  const [togglingBranchId, setTogglingBranchId] = useState<string | null>(null)

  const handleToggleStatus = async (branchId: string, currentStatus: boolean) => {
    if (togglingBranchId) return
    setTogglingBranchId(branchId)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/branches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: branchId,
          isOpen: !currentStatus
        })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success || !data.branch || data.branch.isOpen !== !currentStatus) {
        throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر تأكيد حفظ حالة الفرع' : 'Could not confirm the branch status was saved'))
      }
      // The API returns the actual persisted document ID, which may differ
      // from a legacy virtual "main" branch ID.
      setBranches((prev) =>
        prev.map((b) => b.id === branchId ? data.branch : b)
      )
      toast.success(currentStatus ? (isRtl ? 'تم إيقاف حجز الفرع مؤقتاً' : 'Branch booking paused') : (isRtl ? 'تم تفعيل حجز الفرع للعمل' : 'Branch booking enabled'))
      // Confirm persistence and replace stale legacy records.
      await fetchClinicAndBranches()
    } catch (err: any) {
      toast.error(err?.message || (isRtl ? 'حدث خطأ أثناء تعديل حالة الفرع' : 'An error occurred while changing the branch status'))
    } finally {
      setTogglingBranchId(null)
    }
  }

  const handleSetMainBranch = async (branchId: string) => {
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/branches`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ id: branchId, isMain: true }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'فشل تحديد الفرع الرئيسي' : 'Failed to set the main branch'))
      await fetchClinicAndBranches()
      toast.success((isRtl ? 'تم تحديد الفرع الرئيسي للعيادة' : 'Main branch set'))
    } catch (error: any) {
      toast.error(error?.message || (isRtl ? 'تعذر تغيير الفرع الرئيسي' : 'Could not change the main branch'))
    }
  }

  const handleArchiveBranch = async (branchId: string, isMain?: boolean) => {
    if (isMain) {
      return toast.error((isRtl ? 'لا يمكن أرشفة الفرع الرئيسي للعيادة' : 'The clinic\'s main branch cannot be archived'))
    }
    if (!(await confirmDialog({ title: (isRtl ? 'هل أنت متأكد من أرشفة هذا الفرع؟ سيتوقف استقبال الحجوزات عليه مع الاحتفاظ بسجلات المرضى والفواتير القديمة.' : 'Are you sure you want to archive this branch? It will stop accepting bookings, while patient records and past invoices are kept.'), tone: 'danger', confirmLabel: isRtl ? 'أيوه، كمّل' : 'Yes, continue' }))) {
      return
    }
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/branches?branchId=${encodeURIComponent(branchId)}`, {
        method: 'DELETE'
      })
      if (!res.ok) throw new Error('Failed to archive branch')
      setBranches((prev) => prev.filter((b) => b.id !== branchId))
      toast.success((isRtl ? 'تمت أرشفة الفرع بنجاح مع الحفاظ على كافة البيانات التاريخية' : 'Branch archived; all historical data kept'))
    } catch (err) {
      toast.error((isRtl ? 'حدث خطأ أثناء أرشفة الفرع' : 'An error occurred while archiving the branch'))
    }
  }

  const handleResolveMapsLink = async () => {
    if (!mapsLink || !mapsLink.trim()) return
    setIsResolvingCoords(true)
    try {
      const res = await fetch(`/api/resolve-maps-coords?url=${encodeURIComponent(mapsLink.trim())}`)
      if (res.ok) {
        const data = await res.json()
        if (data.lat && data.lng) {
          setLatitude(String(data.lat))
          setLongitude(String(data.lng))
          toast.success((isRtl ? 'تم استخراج إحداثيات الموقع من خرائط جوجل بنجاح' : 'Location coordinates extracted from Google Maps'))
        }
      }
    } catch (e) {
      // Keep address and link as is
    } finally {
      setIsResolvingCoords(false)
    }
  }

  if (isLoading) {
    return <PageSkeleton variant="cards" />
  }

  if (loadError) {
    return (
      <div className="p-8 max-w-lg mx-auto text-center space-y-4" dir={dir}>
        <div className="yalla-card p-6 border border-destructive/20 bg-destructive/5 space-y-3">
          <AlertCircle className="w-10 h-10 text-destructive mx-auto" />
          <h2 className="text-base font-bold text-foreground">{isRtl ? 'تعذر تحميل بيانات الفروع' : 'Could not load branch data'}</h2>
          <p className="text-xs text-muted-foreground">{loadError}</p>
          <Button onClick={fetchClinicAndBranches} className="yalla-gradient-btn text-white text-xs font-bold rounded-xl gap-2 mx-auto">
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{isRtl ? 'إعادة المحاولة' : 'Retry'}</span>
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-7xl mx-auto" dir={dir}>
      {/* Header */}
      <div data-tour="br-header" className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-black text-foreground flex items-center gap-2.5">
            <Building2 className="w-7 h-7 text-primary" />
            {isRtl ? 'الفروع والمواعيد' : 'Branches & hours'}
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            {language === 'en' ? 'Set branch working hours, visit duration, booking limits and open/close status' : 'المالك يضيف الفروع ومواقعها؛ أنت تتحكم في المواعيد ومدة الكشف والحد اليومي وفتح أو إيقاف الحجز'}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Badge
            variant="outline"
            className={`text-xs px-3 py-1.5 font-bold ${
              !branchesEnabled
                ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20'
                : isLimitReached
                ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
                : 'bg-primary/10 text-primary border-primary/20'
            }`}
          >
            {!branchesEnabled
              ? (language === 'en' ? 'Multi-branch feature not enabled' : 'ميزة تعدد الفروع غير مفعلة')
              : (language === 'en' ? `Branch Plan: ${activeBranches.length} of ${maxBranches} branches` : `باقة الفروع: ${activeBranches.length} من ${maxBranches} فروع`)}
          </Badge>

          {false && canAddBranch && (
            <Button
              onClick={openAddModal}
              className="h-10 px-4 yalla-gradient-btn text-white font-bold rounded-xl shadow-xs text-xs cursor-pointer gap-1.5"
            >
              <Plus className="w-4 h-4" />
              {t('add_new_branch', 'إضافة فرع جديد')}
            </Button>
          )}

          {!canAddBranch && (
            <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400 text-xs font-bold">
              <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>{language === 'en' ? 'New branches are registered by Platform Owner only' : 'المالك يضيف الفرع، والطبيب يحدد مواعيده ويفتح أو يوقف الحجوزات'}</span>
            </div>
          )}
        </div>
      </div>

      {!branchesEnabled && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-amber-500 shrink-0" />
            <span>
              {language === 'en' ? 'Multi-branch feature is not active on your current subscription. The main branch is operating normally.' : 'ميزة تعدد الفروع غير مفعلة في اشتراك هذه العيادة. يعمل الفرع الرئيسي حالياً بصورة طبيعية، ولطلب زيادة عدد الفروع يرجى التواصل مع إدارة Yalla Clinic.'}
            </span>
          </div>
        </div>
      )}

      {branchesEnabled && isLimitReached && (
        <div className="p-4 rounded-2xl bg-primary/10 border border-primary/20 text-primary text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-primary shrink-0" />
            <span>
              {language === 'en' ? `Maximum branch capacity reached (${activeBranches.length} of ${maxBranches} branches).` : `تم استهلاك السعة القصوى للفروع المتاحة في باقتكم (${activeBranches.length} من أصل ${maxBranches} فروع). لترقية الباقة يرجى التواصل مع إدارة Yalla Clinic.`}
            </span>
          </div>
        </div>
      )}

      {/* Branches Cards Grid */}
      {isLoading ? (
        <div className="py-20 text-center text-muted-foreground">
          <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-2" />
          {language === 'en' ? 'Loading branches...' : 'جاري تحميل الفروع...'}
        </div>
      ) : branches.length === 0 ? (
        <div className="yalla-card p-12 text-center space-y-3">
          <Building2 className="w-12 h-12 text-muted-foreground/40 mx-auto" />
          <h3 className="font-bold text-base text-foreground">{language === 'en' ? 'No branches registered' : 'لا توجد فروع مسجلة'}</h3>
          <p className="text-xs text-muted-foreground">{language === 'en' ? 'Ask Platform Owner to register the first branch location' : 'تواصل مع مالك المنصة لإضافة موقع أول فرع، وبعدها يمكنك ضبط المواعيد وتشغيل الحجز.'}</p>
        </div>
      ) : (
        <div data-tour="br-grid" className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {branches.map((b) => (
            <div
              key={b.id}
              className={`yalla-card p-5 space-y-4 transition-all shadow-xs ${
                b.isOpen ? 'border border-border hover:border-primary/40' : 'border border-rose-500/20 bg-rose-500/5'
              }`}
            >
              {/* Branch Title & Status */}
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h3 className="font-black text-base text-foreground">{tDynamic(b.name)}</h3>
                    {b.isMain && (
                      <span className="text-[0.625rem] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                        {language === 'en' ? 'Main' : 'الرئيسي'}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                    <span>{sanitizeAddress(b.address || b.city || b.area || '')}</span>
                  </p>
                </div>

                <Badge
                  className={`text-[0.625rem] font-bold px-2 py-0.5 border-none ${
                    b.isOpen ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {b.isOpen ? (language === 'en' ? 'Open for booking' : 'مفتوح للحجز') : (language === 'en' ? 'Temporarily closed' : 'مغلق مؤقتاً')}
                </Badge>
              </div>

              {/* Contact info */}
              <div className="p-3 bg-muted/40 rounded-xl space-y-1.5 text-xs text-foreground">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">{t('phone', 'الهاتف')}:</span>
                  <span className="font-mono font-bold">{b.phone}</span>
                </div>
                {b.whatsapp && (
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">WhatsApp:</span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">{b.whatsapp}</span>
                  </div>
                )}
                {b.slotDuration && (
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">{language === 'en' ? 'Slot Duration:' : 'مدة الكشف:'}</span>
                    <span>{b.slotDuration} {language === 'en' ? 'mins' : 'دقيقة'}</span>
                  </div>
                )}
                {b.maxDailyBookings ? (
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">{language === 'en' ? 'Daily Maximum:' : 'الحد الأقصى يومياً:'}</span>
                    <span>{b.maxDailyBookings} {language === 'en' ? 'exams' : 'كشف'}</span>
                  </div>
                ) : null}
              </div>

              {/* Working Days Pill Tags */}
              <div className="space-y-1">
                <span className="text-[0.6875rem] font-bold text-muted-foreground block">{language === 'en' ? 'Operating Days:' : 'أيام العمل المفتوحة:'}</span>
                <div className="flex flex-wrap gap-1">
                  {b.weeklySchedule?.filter((d) => d.isOpen).map((d) => (
                    <span
                      key={d.id}
                      className="text-[0.625rem] font-bold px-2 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/20"
                    >
                      {tDynamic(d.day)} ({d.start}-{d.end})
                    </span>
                  ))}
                </div>
              </div>

              {/* Actions Footer */}
              <div className="pt-3 border-t border-border flex items-center justify-between gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openEditModal(b)}
                  className="h-8 px-3 text-xs font-bold text-primary border-primary/20 hover:bg-primary/5 rounded-xl gap-1"
                >
                  <Edit className="w-3.5 h-3.5" />
                  {language === 'en' ? 'Hours & booking' : 'المواعيد والحجز'}
                </Button>

                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="ghost"
                    hidden={b.id === UNREGISTERED}
                    onClick={() => handleToggleStatus(b.id, b.isOpen)}
                    className={`h-8 px-2 text-xs font-bold rounded-xl gap-1 ${
                      b.isOpen ? 'text-amber-600 hover:bg-amber-500/10' : 'text-emerald-600 hover:bg-emerald-500/10'
                    }`}
                    title={b.isOpen ? (language === 'en' ? 'Pause booking' : 'إيقاف الحجز') : (language === 'en' ? 'Open booking' : 'فتح الحجز')}
                  >
                    <Power className="w-3.5 h-3.5" />
                    {b.isOpen ? (language === 'en' ? 'Pause' : 'إيقاف') : (language === 'en' ? 'Activate' : 'تفعيل')}
                  </Button>

                  {!b.isMain && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleSetMainBranch(b.id)}
                      className="h-8 px-2.5 text-[0.6875rem] font-bold rounded-xl border-primary/30 text-primary hover:bg-primary/10"
                    >
                      <Building2 className="w-3.5 h-3.5" />
                      {isRtl ? 'تعيين كرئيسي' : 'Set as Main'}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add / Edit Branch Modal */}
      <LatchedModal value={isModalOpen} onClose={() => setIsModalOpen(false)} size="lg" mobile="fullscreen" dir={dir}>{(isModalOpen) => (<>
            {/* Modal Header */}
            <ModalHeader icon={<Building2 />} title={<>{language === 'en' ? 'Branch hours and booking settings' : 'إعدادات مواعيد الفرع والحجز'}</>} />

            {/* Modal Scrollable Body */}
            <form onSubmit={handleSaveBranch} className="yc-body space-y-6">
              {/* Conflicts Alert Banner if any */}
              {conflicts.length > 0 && (
                <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-1 text-xs text-amber-700 dark:text-amber-400">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                    <span>{language === 'en' ? 'Physician scheduling conflict warning between branches:' : 'تنبيه تعارض مواعيد الطبيب بين الفروع:'}</span>
                  </div>
                  <ul className="list-disc list-inside space-y-0.5 text-[0.6875rem] pe-2">
                    {conflicts.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Only operational fields are editable by doctor. Branch
                  identity/location/phones remain under Platform Owner control. */}
              <div className="p-3 rounded-xl border border-border bg-muted/30 text-xs text-muted-foreground">
                {isRtl ? 'الفرع:' : 'Branch:'} <strong className="text-foreground">{tDynamic(name)}</strong> — {isRtl ? 'تعديل الاسم والعنوان والخريطة وأرقام التواصل من لوحة مالك المنصة.' : 'Name, address, map and contact numbers are edited from the platform owner dashboard.'}
              </div>
              <div className="space-y-3">
                <div hidden={editingBranchId === UNREGISTERED} className="flex items-center justify-between rounded-xl border border-border p-3">
                  <div>
                    <h4 className="text-xs font-bold">{isRtl ? 'استقبال الحجوزات بالفرع' : 'Accept bookings at this branch'}</h4>
                    <p className="text-[0.6875rem] text-muted-foreground">{isOpen ? (isRtl ? 'الفرع متاح للحجز بعد الحفظ' : 'The branch will be bookable after saving') : (isRtl ? 'الفرع سيختفي من خيارات الحجز الجديدة بعد الحفظ' : 'The branch will be hidden from new booking options after saving')}</p>
                  </div>
                  <Switch checked={isOpen} onCheckedChange={setIsOpen} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs font-bold">{isRtl ? 'مدة الكشف بالدقائق' : 'Visit duration (minutes)'}</Label>
                    <Input type="number" min={1} max={240} value={slotDuration}
                      onChange={(e) => setSlotDuration(Math.max(1, Number(e.target.value) || 15))}
                      className="mt-2 h-10 text-xs rounded-xl" />
                  </div>
                  <div>
                    <Label className="text-xs font-bold">{isRtl ? 'الحد اليومي للحجوزات (0 = بلا حد)' : 'Daily booking limit (0 = unlimited)'}</Label>
                    <Input type="number" min={0} value={maxDailyBookings}
                      onChange={(e) => setMaxDailyBookings(Math.max(0, Number(e.target.value) || 0))}
                      className="mt-2 h-10 text-xs rounded-xl" />
                  </div>
                </div>
              </div>

              {/* Section 3: Independent Weekly Schedule */}
              {!canEditHours && (
                <p className="rounded-xl border border-border bg-muted/40 p-3 text-xs font-bold text-muted-foreground">{isRtl ? 'تعديل المواعيد مقفول من إدارة المنصة.' : 'Editing hours is locked by the platform.'}</p>
              )}
              <fieldset disabled={!canEditHours} className="space-y-3 pt-2 border-t border-border">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black text-foreground">{language === 'en' ? 'Branch Weekly Working Schedule' : 'مواعيد عمل الفرع الأسبوعية'}</h4>
                  <span className="text-[0.6875rem] text-muted-foreground">{language === 'en' ? 'Set active days and working hours' : 'حدد الأيام وساعات البداية والنهاية'}</span>
                </div>

                <div className="space-y-2 bg-muted/40 p-3 rounded-2xl border border-border">
                  {weeklySchedule.map((d, index) => (
                    <div
                      key={d.id}
                      className={`flex flex-wrap items-start sm:items-center justify-between p-2.5 rounded-xl border gap-2 transition-all ${
                        d.isOpen ? 'bg-card border-border shadow-2xs' : 'bg-muted/30 border-border opacity-60'
                      }`}
                    >
                      <div className="flex items-center gap-3 w-32">
                        <Switch
                          checked={d.isOpen}
                          onCheckedChange={() => handleToggleScheduleDay(index)}
                        />
                        <span className="text-xs font-bold text-foreground">{tDynamic(d.day)}</span>
                      </div>

                      {d.isOpen ? (
                        <div className="flex items-center gap-2 text-xs">
                          <span className="text-muted-foreground text-[0.6875rem]">{language === 'en' ? 'From:' : 'من:'}</span>
                          <Input
                            type="time"
                            value={d.start}
                            onChange={(e) => handleScheduleTimeChange(index, 'start', e.target.value)}
                            className="h-8 w-28 text-xs rounded-lg bg-background text-center font-mono"
                          />
                          <span className="text-muted-foreground text-[0.6875rem]">{language === 'en' ? 'To:' : 'إلى:'}</span>
                          <Input
                            type="time"
                            value={d.end}
                            onChange={(e) => handleScheduleTimeChange(index, 'end', e.target.value)}
                            className="h-8 w-28 text-xs rounded-lg bg-background text-center font-mono"
                          />
                        </div>
                      ) : (
                        <span className="text-[0.6875rem] font-bold text-muted-foreground">{language === 'en' ? 'Closed / Day Off' : 'مغلق / إجازة'}</span>
                      )}
                      {d.isOpen && (
                        <DayServicesPicker
                          services={Array.isArray(clinic?.services) ? clinic.services : []}
                          value={d.serviceIds}
                          onChange={(ids) => setWeeklySchedule((prev) => prev.map((x, i) => (i === index ? { ...x, serviceIds: ids } : x)))}
                        />
                      )}
                    </div>
                  ))}
                </div>
              </fieldset>

              {/* Submit Buttons */}
              <div className="yc-footer">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsModalOpen(false)}
                  className="rounded-xl text-xs font-bold"
                >
                  {t('cancel', 'إلغاء')}
                </Button>
                <Button
                  type="submit"
                  data-primary=""
                  disabled={isSaving}
                  className="yalla-gradient-btn text-white font-bold rounded-xl text-xs px-6 shadow-xs"
                >
                  {isSaving ? t('saving', 'جاري الحفظ...') : editingBranchId ? t('save_changes', 'حفظ التعديلات') : t('add_new_branch', 'إضافة الفرع')}
                </Button>
              </div>
            </form>
          </>)}</LatchedModal>
    </div>
  )
}
