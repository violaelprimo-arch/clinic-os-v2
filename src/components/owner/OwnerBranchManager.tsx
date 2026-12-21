'use client'

import React, { useState, useEffect, useMemo } from 'react'
import {
  Building2, Plus, Edit3, Trash2, MapPin, Phone, MessageCircle,
  Clock, Calendar, CheckCircle2, XCircle, AlertCircle, Save, X,
  ExternalLink, Power, Archive, ShieldCheck, Image as ImageIcon,
  Sparkles, RefreshCw, Check, Compass, Layers, Lock, Unlock, Eye, EyeOff
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { db } from '@/lib/firebase'
import {
  collection,
  query,
  where,
  getDocs,
  addDoc,
  updateDoc,
  doc,
  onSnapshot
} from 'firebase/firestore'
import { Branch } from '@/types/clinic'
import { mainBranchDuplicateKey } from '@/lib/branchCanonical'

import { sanitizeAddress, isPlaceholderAddress, extractCoordsFromLink } from '@/lib/mapsHelper'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription
} from '@/components/ui/dialog'
import { MediaUploader } from '@/components/common/MediaUploader'
import { useLanguage } from '@/context/LanguageContext'
import { serverMessage, doctorDisplayName } from '@/lib/utils'
import { confirmDialog } from '@/components/ui/confirm-dialog'

export function OwnerBranchManager({
  clinics,
  initialClinicId,
  onClose
}: {
  clinics: any[]
  initialClinicId?: string
  onClose?: () => void
}) {
  const { isRtl, dir, tDynamic } = useLanguage()
  const [selectedClinicId, setSelectedClinicId] = useState<string>(
    initialClinicId || clinics[0]?.id || ''
  )

  const selectedClinic = useMemo(() => {
    return clinics.find((c) => c.id === selectedClinicId || c.slug === selectedClinicId) || clinics[0] || null
  }, [clinics, selectedClinicId])

  const [branches, setBranches] = useState<Branch[]>([])
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [showArchived, setShowArchived] = useState<boolean>(false)

  // Clinic Quota & Permission Controls state
  const [branchesEnabled, setBranchesEnabled] = useState<boolean>(true)
  const [maxBranches, setMaxBranches] = useState<number>(3)
  const [isUpdatingPermissions, setIsUpdatingPermissions] = useState<boolean>(false)

  // Modal State for Add / Edit
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false)
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null)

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
  const [isMain, setIsMain] = useState<boolean>(false)

  // Interactive Coordinates Verification
  const [isResolvingCoords, setIsResolvingCoords] = useState(false)
  const [verifiedAddress, setVerifiedAddress] = useState<string | null>(null)
  const [locationVerified, setLocationVerified] = useState<boolean>(false)
  const [isSavingBranch, setIsSavingBranch] = useState(false)
  const [togglingBranchId, setTogglingBranchId] = useState<string | null>(null)

  // Synchronize permissions when clinic changes
  useEffect(() => {
    if (!selectedClinic) return
    setBranchesEnabled(selectedClinic.branchesEnabled !== false)
    setMaxBranches(
      typeof selectedClinic.maxBranches === 'number'
        ? selectedClinic.maxBranches
        : typeof selectedClinic.branchQuota === 'number'
        ? selectedClinic.branchQuota
        : 3
    )
  }, [selectedClinic])

  // Owner management shows real documents, including archived / duplicate main records.
  // The authoritative API must not be overwritten by client Firestore listeners.
  useEffect(() => {
    if (!selectedClinic?.slug) {
      setBranches([])
      setIsLoading(false)
      return
    }
    let cancelled = false
    const load = async () => {
      try {
        const res = await fetch(
          `/api/clinic/${encodeURIComponent(selectedClinic.slug)}/branches?view=management`,
          { cache: 'no-store', credentials: 'same-origin' }
        )
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !Array.isArray(data.branches)) throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'فشل تحميل الفروع' : 'Failed to load branches'))
        if (!cancelled) {
          setBranches(data.branches)
          setIsLoading(false)
        }
      } catch (error) {
        if (!cancelled) {
          console.warn('Owner branch list reload failed:', error)
          setIsLoading(false)
        }
      }
    }
    setIsLoading(true)
    void load()
    const timer = window.setInterval(() => { void load() }, 20000)
    window.addEventListener('focus', load)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      window.removeEventListener('focus', load)
    }
  }, [selectedClinic?.slug])

  const activeBranches = useMemo(() => {
    return branches.filter((b) => !b.isArchived)
  }, [branches])

  const displayedBranches = useMemo(() => {
    return showArchived ? branches : activeBranches
  }, [branches, activeBranches, showArchived])

  // Save clinic quota & doctor permission settings
  const handleSaveClinicPermissions = async () => {
    if (!selectedClinic?.id) return
    setIsUpdatingPermissions(true)
    try {
      await updateDoc(doc(db, 'clinics', selectedClinic.id), {
        branchesEnabled,
        maxBranches: Number(maxBranches) || 1,
        branchQuota: Number(maxBranches) || 1,
        allowDoctorCreateBranches: false,
        branchCreationAllowed: false,
        updatedAt: new Date().toISOString()
      })
      toast.success((isRtl ? 'تم تحديث صلاحيات وحدود فروع العيادة بنجاح' : 'Clinic branch permissions and limits updated'))
    } catch (e: any) {
      console.error(e)
      toast.error((isRtl ? 'فشل في حفظ صلاحيات العيادة: ' : 'Failed to save clinic permissions: ') + (e.message || ''))
    } finally {
      setIsUpdatingPermissions(false)
    }
  }

  // Interactive Google Maps Link Resolver
  const handleResolveMapsLink = async () => {
    if (!mapsLink.trim() && !address.trim()) {
      toast.error((isRtl ? 'يرجى إدخال رابط خرائط جوجل أو العنوان للتحقق منه' : 'Please enter a Google Maps link or address to verify'))
      return
    }

    setIsResolvingCoords(true)
    setVerifiedAddress(null)
    try {
      const param = mapsLink.trim()
        ? `url=${encodeURIComponent(mapsLink.trim())}`
        : `address=${encodeURIComponent(address.trim())}`
      const res = await fetch(`/api/resolve-maps-coords?${param}`)
      const data = await res.json()

      if (data.success && typeof data.lat === 'number' && typeof data.lng === 'number') {
        setLatitude(String(data.lat))
        setLongitude(String(data.lng))
        if (mapsLink.trim() && data.source !== 'nominatim_geocoding') {
          setLocationVerified(true)
          setVerifiedAddress(data.displayName || (isRtl ? `إحداثيات الرابط (${data.lat.toFixed(5)}, ${data.lng.toFixed(5)})` : `Link coordinates (${data.lat.toFixed(5)}, ${data.lng.toFixed(5)})`))
        } else {
          setLocationVerified(false)
          setVerifiedAddress((isRtl ? 'نتيجة بحث تقريبية؛ راجع الدبوس بنفسك قبل تأكيد الموقع' : 'Approximate search result; check the pin yourself before confirming the location'))
        }
        toast.success((isRtl ? 'تم استخراج الإحداثيات. راجع مكان الدبوس قبل الحفظ.' : 'Coordinates extracted. Check the pin location before saving.'))
      } else {
        toast.error(serverMessage(data.message, isRtl) || (isRtl ? 'تعذر استخراج إحداثيات دقيقة من الرابط. يمكنك كتابة خطوط الطول والعرض يدوياً.' : 'Could not extract precise coordinates from the link. You can enter latitude and longitude manually.'))
      }
    } catch (e: any) {
      toast.error((isRtl ? 'فشل التحقق من الرابط: ' : 'Link verification failed: ') + (e.message || ''))
    } finally {
      setIsResolvingCoords(false)
    }
  }

  const openAddModal = () => {
    setEditingBranch(null)
    setName('')
    setGovernorate(selectedClinic?.governorate || 'القاهرة')
    setCity(selectedClinic?.city || 'القاهرة')
    setArea('')
    setAddress('')
    setMapsLink('')
    setLatitude('')
    setLongitude('')
    setPhone(selectedClinic?.clinicPhone || '')
    setWhatsapp(selectedClinic?.clinicPhone || '')
    setImage('')
    setIsMain(activeBranches.length === 0)
    setVerifiedAddress(null)
    setLocationVerified(false)
    setIsModalOpen(true)
  }

  const openEditModal = (b: Branch) => {
    setEditingBranch(b)
    setName(b.name || '')
    setGovernorate(b.governorate || 'القاهرة')
    setCity(b.city || 'القاهرة')
    setArea(b.area || '')
    setAddress(b.address || '')
    setMapsLink(b.mapsLink || '')
    setLatitude(b.latitude !== undefined && b.latitude !== null ? String(b.latitude) : '')
    setLongitude(b.longitude !== undefined && b.longitude !== null ? String(b.longitude) : '')
    setPhone(b.phone || '')
    setWhatsapp(b.whatsapp || '')
    setImage(b.image || '')
    setIsMain(Boolean(b.isMain))
    setVerifiedAddress(null)
    setLocationVerified(Boolean((b as any).locationVerified && String((b as any).verifiedMapsLink || '') === String(b.mapsLink || '')))
    setIsModalOpen(true)
  }

  // Owner operations must use the authenticated API: direct Firestore writes
  // fail for virtual legacy IDs and may bypass server-side tenant checks.
  const saveBranchViaApi = async (payload: Record<string, any>) => {
    if (!selectedClinic?.slug) throw new Error((isRtl ? 'لم يتم تحديد رابط العيادة' : 'Clinic link not set'))
    const res = await fetch(`/api/clinic/${encodeURIComponent(selectedClinic.slug)}/branches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload)
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.success) throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'لم يتم حفظ بيانات الفرع' : 'Branch data was not saved'))
    return data.branch as Branch
  }

  // Owner can open or pause booking on any registered branch without
  // changing its address, schedule or historical bookings.
  const handleToggleBranchBooking = async (branch: Branch) => {
    if (branch.isArchived || togglingBranchId) return
    const nextOpen = branch.isOpen === false
    setTogglingBranchId(branch.id)
    try {
      const updated = await saveBranchViaApi({ id: branch.id, isOpen: nextOpen })
      if (updated.isOpen !== nextOpen) throw new Error((isRtl ? 'تعذر تأكيد حفظ حالة الفرع' : 'Could not confirm the branch status was saved'))
      setBranches(prev => prev.map(b => b.id === branch.id ? updated : b))
      toast.success(nextOpen ? (isRtl ? 'تم فتح الحجز في الفرع' : 'Booking opened at the branch') : (isRtl ? 'تم إيقاف حجز الفرع مؤقتًا' : 'Branch booking paused'))
    } catch (error: any) {
      toast.error(error.message || (isRtl ? 'تعذر تغيير حالة الفرع' : 'Could not change the branch status'))
    } finally {
      setTogglingBranchId(null)
    }
  }

  // Archive branch safely without deleting historical appointments
  const handleArchiveBranch = async (branch: Branch) => {
    const isCurrentlyArchived = branch.isArchived === true
    const confirmMsg = isCurrentlyArchived
      ? (isRtl ? `هل تريد استعادة فرع «${branch.name}» إلى قائمة الفروع النشطة؟` : `Restore the branch “${branch.name}” to the active branches?`)
      : (isRtl ? `هل تريد إزالة فرع «${branch.name}» من الموقع والحجز؟ سيتم أرشفته وليس حذف سجلات المرضى أو الحجوزات السابقة.` : `Remove the branch “${branch.name}” from the site and booking? It will be archived; patient records and past bookings are not deleted.`)

    if (!(await confirmDialog({ title: confirmMsg, tone: 'warning', confirmLabel: isRtl ? 'تأكيد' : 'Confirm' }))) return

    try {
      if (isCurrentlyArchived) {
        const restored = await saveBranchViaApi({ id: branch.id, isArchived: false })
        setBranches((prev) => prev.map((b) => b.id === branch.id ? restored : b))
      } else {
        if (!selectedClinic?.slug) throw new Error((isRtl ? 'لم يتم تحديد عيادة' : 'No clinic selected'))
        const res = await fetch(
          `/api/clinic/${encodeURIComponent(selectedClinic.slug)}/branches?branchId=${encodeURIComponent(branch.id)}`,
          { method: 'DELETE', credentials: 'same-origin' }
        )
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data.success) throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'فشل أرشفة الفرع' : 'Failed to archive the branch'))
        setBranches((prev) => prev.map((b) => b.id === branch.id ? { ...b, isArchived: true } : b))
      }
      toast.success(isCurrentlyArchived ? (isRtl ? 'تمت استعادة الفرع بنجاح' : 'Branch restored') : (isRtl ? 'تمت إزالة الفرع من الموقع مع الحفاظ على سجل المواعيد' : 'Branch removed from the site; appointment history kept'))
    } catch (e: any) {
      toast.error((isRtl ? 'فشل في تغيير أرشفة الفرع: ' : 'Failed to change the branch archive status: ') + e.message)
    }
  }

  // Save / Submit Branch Modal Form
  const handleSaveBranch = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      toast.error((isRtl ? 'يرجى كتابة اسم الفرع' : 'Please enter the branch name'))
      return
    }

    if (!selectedClinic?.id) {
      toast.error((isRtl ? 'لم يتم تحديد عيادة صالحة' : 'No valid clinic selected'))
      return
    }

    setIsSavingBranch(true)
    try {
      const clinicId = selectedClinic.id
      if (locationVerified && (!Number.isFinite(Number(latitude)) || !Number.isFinite(Number(longitude)) || latitude.trim() === '' || longitude.trim() === '' || Math.abs(Number(latitude)) > 90 || Math.abs(Number(longitude)) > 180)) {
        throw new Error((isRtl ? 'لا يمكن تأكيد الموقع بدون إحداثيات صحيحة لخط الطول والعرض' : 'The location cannot be confirmed without valid latitude and longitude'))
      }
      const branchPayload: any = {
        clinicId,
        clinic_id: clinicId,
        name: name.trim(),
        governorate: governorate.trim() || 'القاهرة',
        city: city.trim() || 'القاهرة',
        area: area.trim(),
        address: sanitizeAddress(address) || 'عنوان الفرع',
        mapsLink: mapsLink.trim(),
        latitude: latitude !== '' ? Number(latitude) : null,
        longitude: longitude !== '' ? Number(longitude) : null,
        locationVerified,
        verifiedMapsLink: locationVerified ? mapsLink.trim() : '',
        phone: phone.trim(),
        whatsapp: whatsapp.trim() || phone.trim(),
        image: image.trim(),
        // The Platform Owner only registers the physical location and contacts.
        // Doctor manages booking state, schedules, daily limits, and visit duration.
        isMain
      }

      if (editingBranch?.id) {
        const updated = await saveBranchViaApi({ ...branchPayload, id: editingBranch.id })
        setBranches((prev) => prev.map((b) => b.id === editingBranch.id ? updated : b))
        toast.success(isRtl ? `تم تحديث بيانات «${name}» بنجاح` : `“${name}” updated`)
      } else {
        if (activeBranches.length >= maxBranches) {
          toast.error(isRtl ? `وصلت هذه العيادة للحد الأقصى المسموح (${maxBranches} فروع). يمكنك زيادة الكوتة أولاً من الأعلى.` : `This clinic has reached its limit (${maxBranches} branches). Increase the quota above first.`)
          return
        }
        const created = await saveBranchViaApi(branchPayload)
        setBranches((prev) => [...prev, created])
        toast.success(isRtl ? `تمت إضافة فرع «${name}» بنجاح` : `Branch “${name}” added`)
      }

      setIsModalOpen(false)
    } catch (e: any) {
      console.error(e)
      toast.error((isRtl ? 'فشل في حفظ بيانات الفرع: ' : 'Failed to save branch data: ') + (e.message || ''))
    } finally {
      setIsSavingBranch(false)
    }
  }

  return (
    <div className="space-y-6 font-sans text-foreground" dir={dir}>
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-5 rounded-3xl bg-card border border-border shadow-xs">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-primary" />
            <h2 className="text-lg font-black text-foreground">{isRtl ? 'إدارة الفروع المركزية (Platform Owner Branches Manager)' : 'Central Branch Management (Platform Owner)'}</h2>
            <Badge variant="outline" className="text-[0.625rem] bg-primary/10 text-primary border-primary/20">{isRtl ? 'تحكم كامل' : 'Full control'}</Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {isRtl ? 'تسجيل مواقع الفروع وبياناتها وتحديد الحد المسموح به؛ الطبيب مسؤول عن التشغيل والمواعيد.' : 'Register branch locations and details and set the allowed limit; the doctor handles operations and schedules.'}
          </p>
        </div>

        {/* Clinic Selector Dropdown */}
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Label className="text-xs font-bold text-muted-foreground shrink-0">{isRtl ? 'اختر العيادة:' : 'Choose clinic:'}</Label>
          <select
            value={selectedClinicId}
            onChange={(e) => setSelectedClinicId(e.target.value)}
            className="h-10 px-3 rounded-xl bg-background border border-border text-xs font-bold text-foreground focus:ring-2 focus:ring-primary focus:outline-none min-w-[200px]"
          >
            {clinics.map((c) => (
              <option key={c.id} value={c.id}>
                {c.clinicName || c.name || (isRtl ? 'عيادة بدون اسم' : 'Unnamed clinic')} ({c.doctorName ? doctorDisplayName(c.doctorName, isRtl) : c.slug})
              </option>
            ))}
          </select>
          {onClose && (
            <Button type="button" variant="outline" size="sm" onClick={onClose}
              className="shrink-0 rounded-xl" aria-label={(isRtl ? 'إغلاق إدارة الفروع' : 'Close branch management')}>
              <X className="w-4 h-4" />
              {isRtl ? 'إغلاق' : 'Close'}
            </Button>
          )}
        </div>
      </div>

      {/* Clinic Permission & Quota Bar */}
      {selectedClinic && (
        <div className="p-5 rounded-3xl bg-muted/40 border border-border shadow-xs space-y-4">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 pb-3 border-b border-border/80">
            <div className="space-y-0.5">
              <h3 className="text-xs font-black text-foreground flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                {isRtl ? 'صلاحيات وسياسة فروع العيادة:' : 'Clinic branch permissions & policy:'} <span className="text-primary font-bold">{selectedClinic.clinicName}</span>
              </h3>
              <p className="text-[0.6875rem] text-muted-foreground">
                {isRtl ? 'المالك ينشئ الفروع ويحدد حصتها وبيانات مواقعها؛ الطبيب يتحكم في تشغيل كل فرع.' : 'The owner creates branches and sets their quota and locations; the doctor controls how each branch operates.'}
              </p>
            </div>

            <Button
              type="button"
              size="sm"
              onClick={handleSaveClinicPermissions}
              disabled={isUpdatingPermissions}
              className="h-9 px-4 text-xs font-bold rounded-xl bg-primary text-white hover:bg-primary/90 cursor-pointer shadow-xs"
            >
              <Save className="w-3.5 h-3.5 ml-1.5" />
              {isUpdatingPermissions ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'حفظ صلاحيات العيادة' : 'Save clinic permissions')}
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            {/* Toggle branchesEnabled */}
            <div className="p-3.5 rounded-2xl bg-card border border-border flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-xs font-bold text-foreground cursor-pointer">{isRtl ? 'تفعيل نظام الفروع' : 'Enable branch system'}</Label>
                <p className="text-[0.625rem] text-muted-foreground">{isRtl ? 'السماح بتعدد الفروع للعيادة' : 'Allow multiple branches for the clinic'}</p>
              </div>
              <Switch checked={branchesEnabled} onCheckedChange={setBranchesEnabled} />
            </div>

            {/* Quota Input */}
            <div className="p-3.5 rounded-2xl bg-card border border-border flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-xs font-bold text-foreground">{isRtl ? 'حد الفروع (Quota)' : 'Branch limit (Quota)'}</Label>
                <p className="text-[0.625rem] text-muted-foreground">{isRtl ? 'الحد الأقصى للفروع النشطة' : 'Maximum active branches'}</p>
              </div>
              <Input
                type="number"
                min={1}
                max={25}
                value={maxBranches}
                onChange={(e) => setMaxBranches(Math.max(1, parseInt(e.target.value) || 1))}
                className="w-16 h-8 text-center text-xs font-bold rounded-lg"
              />
            </div>

            <div className="p-3.5 rounded-2xl bg-card border border-border text-xs">
              <p className="font-bold">{isRtl ? 'إنشاء الفروع: مالك المنصة فقط' : 'Branch creation: platform owner only'}</p>
              <p className="mt-1 text-muted-foreground">{isRtl ? 'الطبيب مسئول عن المواعيد ومدة الكشف والحد اليومي وفتح وإيقاف الحجوزات بعد إنشاء الفرع.' : 'After a branch is created, the doctor manages hours, visit duration, daily limit and opening or pausing bookings.'}</p>
            </div>
          </div>
        </div>
      )}

      {/* Branches List Header with Add Button */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2">
          <h3 className="font-black text-sm text-foreground flex items-center gap-1.5">
            <span>{isRtl ? 'الفروع المسجلة' : 'Registered branches'} ({activeBranches.length} {isRtl ? 'من' : 'of'} {maxBranches})</span>
          </h3>
          {branches.length > activeBranches.length && (
            <button
              type="button"
              onClick={() => setShowArchived(!showArchived)}
              className="text-[0.6875rem] text-muted-foreground hover:text-foreground font-bold flex items-center gap-1 cursor-pointer"
            >
              {showArchived ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
              <span>{showArchived ? (isRtl ? 'إخفاء المؤرشفة' : 'Hide archived') : `${isRtl ? 'عرض المؤرشفة' : 'Show archived'} (${branches.length - activeBranches.length})`}</span>
            </button>
          )}
        </div>

        <Button
          type="button"
          onClick={openAddModal}
          disabled={!branchesEnabled || activeBranches.length >= maxBranches}
          className="h-10 px-4 rounded-xl text-xs font-bold bg-primary text-white hover:bg-primary/90 shadow-md cursor-pointer disabled:opacity-50"
        >
          <Plus className="w-4 h-4 ml-1.5" />
          <span>{isRtl ? 'إضافة فرع جديد للعيادة' : 'Add a new branch'}</span>
        </Button>
      </div>

      {/* Branches Grid */}
      {isLoading ? (
        <div className="p-12 text-center text-xs font-bold text-muted-foreground bg-card rounded-3xl border border-border">
          {isRtl ? 'جاري تحميل بيانات الفروع الفعلية من قاعدة البيانات...' : 'Loading branch data from the database...'}
        </div>
      ) : displayedBranches.length === 0 ? (
        <div className="p-10 text-center rounded-3xl bg-muted/30 border border-border space-y-3">
          <Building2 className="w-10 h-10 text-muted-foreground/60 mx-auto" />
          <h4 className="font-bold text-sm text-foreground">{isRtl ? 'لا توجد فروع مسجلة لهذه العيادة حتى الآن' : 'No branches registered for this clinic yet'}</h4>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto">
            {isRtl ? 'أضف اسم الفرع وموقعه وبيانات التواصل فقط؛ الطبيب يحدد المواعيد ويفعّل استقبال الحجوزات من حسابه.' : 'Add only the branch name, location and contact details; the doctor sets hours and enables bookings from their account.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {displayedBranches.map((b) => {
            const hasExactLocation = (b as any).locationVerified === true && b.latitude !== undefined && b.latitude !== null && b.longitude !== undefined && b.longitude !== null
            const duplicateKey = mainBranchDuplicateKey(b)
            const isDuplicateMain = Boolean(duplicateKey && branches.filter((item) => !item.isArchived && mainBranchDuplicateKey(item) === duplicateKey).length > 1)
            return (
              <div
                key={b.id}
                className={`p-5 rounded-3xl border bg-card flex flex-col justify-between space-y-4 shadow-sm transition-all ${
                  b.isArchived
                    ? 'border-dashed border-muted-foreground/40 bg-muted/20 opacity-70'
                    : b.isOpen === false
                    ? 'border-rose-200 dark:border-rose-900/60'
                    : 'border-border hover:shadow-md'
                }`}
              >
                <div className="space-y-3">
                  {/* Top line with badges */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <h4 className="font-black text-sm text-foreground">{tDynamic(b.name)}</h4>
                        {b.isMain && (
                          <span className="text-[0.625rem] px-1.5 py-0.5 rounded-md bg-primary/10 text-primary font-bold">
                            {isRtl ? 'رئيسي' : 'Main'}
                          </span>
                        )}
                        {isDuplicateMain && (
                          <span className="text-[0.625rem] px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-700 font-bold">
                            {isRtl ? 'فرع رئيسي مكرر' : 'Duplicate main branch'}
                          </span>
                        )}
                        {b.isArchived && (
                          <span className="text-[0.625rem] px-1.5 py-0.5 rounded-md bg-amber-500/10 text-amber-600 font-bold">
                            {isRtl ? 'مؤرشف' : 'Archived'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground font-medium">
                        {tDynamic(b.governorate || 'القاهرة')} {b.city ? `• ${tDynamic(b.city)}` : ''}
                      </p>
                    </div>

                    {/* Status switch */}
                    <span
                      className={`text-[0.625rem] font-bold px-2 py-0.5 rounded-full border ${
                        b.isOpen !== false
                          ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30'
                          : 'bg-rose-500/10 text-rose-600 border-rose-500/30'
                      }`}
                      title={(isRtl ? 'الطبيب يتحكم في فتح وإغلاق الحجوزات من لوحة عيادته' : 'The doctor opens and closes bookings from the clinic dashboard')}
                    >
                      {b.isOpen !== false ? (isRtl ? 'متاح للحجز' : 'Open for booking') : (isRtl ? 'مغلق مؤقتاً' : 'Temporarily closed')}
                    </span>
                  </div>

                  {/* Address */}
                  <div className="p-3 rounded-2xl bg-muted/40 border border-border/80 space-y-1.5 text-xs">
                    <div className="flex items-start gap-2 text-foreground">
                      <MapPin className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                      <span className="font-bold leading-relaxed">{b.address || (isRtl ? 'لم يتم تسجيل العنوان بالتفصيل' : 'Full address not recorded')}</span>
                    </div>

                    {/* Maps & Coordinates status */}
                    <div className="flex items-center justify-between text-[0.6875rem] pt-1 border-t border-border/60">
                      {hasExactLocation ? (
                        <span className="inline-flex items-center gap-1 text-emerald-600 font-bold">
                          <CheckCircle2 className="w-3 h-3" />
                          {isRtl ? 'GPS مؤكد' : 'GPS confirmed'} ({Number(b.latitude).toFixed(3)}, {Number(b.longitude).toFixed(3)})
                        </span>
                      ) : (
                        <span className="text-amber-600 font-medium">{isRtl ? 'إحداثيات GPS غير محددة بدقة' : 'GPS coordinates not set precisely'}</span>
                      )}

                      {b.mapsLink && (
                        <a
                          href={b.mapsLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary hover:underline flex items-center gap-0.5 font-bold"
                        >
                          <span>{isRtl ? 'الخريطة' : 'Map'}</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Contact info */}
                  {(b.phone || b.whatsapp) && (
                    <div className="flex items-center gap-3 text-xs font-mono text-muted-foreground px-1" dir="ltr">
                      {b.phone && (
                        <span className="flex items-center gap-1">
                          <Phone className="w-3 h-3 text-emerald-500" />
                          <span>{b.phone}</span>
                        </span>
                      )}
                      {b.whatsapp && (
                        <span className="flex items-center gap-1">
                          <MessageCircle className="w-3 h-3 text-emerald-500" />
                          <span>{b.whatsapp}</span>
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Actions bottom bar */}
                <div className="pt-3 border-t border-border flex flex-wrap items-center justify-between gap-2">
                  {!b.isArchived && (
                    <Button
                      type="button"
                      size="sm"
                      variant={b.isOpen === false ? 'default' : 'outline'}
                      disabled={togglingBranchId !== null}
                      onClick={() => handleToggleBranchBooking(b)}
                      className="h-8 px-3 rounded-xl text-xs font-bold"
                    >
                      <Power className="w-3.5 h-3.5 ml-1" />
                      {togglingBranchId === b.id ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : b.isOpen === false ? (isRtl ? 'فتح الحجز' : 'Open booking') : (isRtl ? 'إيقاف الحجز' : 'Pause booking')}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => openEditModal(b)}
                    className="h-8 px-3 rounded-xl text-xs font-bold hover:bg-muted cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5 ml-1 text-primary" />
                    {isRtl ? 'تعديل الفرع' : 'Edit branch'}
                  </Button>

                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => handleArchiveBranch(b)}
                    className={`h-8 px-2.5 rounded-xl text-xs font-bold cursor-pointer ${
                      b.isArchived
                        ? 'text-emerald-600 hover:bg-emerald-50'
                        : 'text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                    }`}
                  >
                    <Archive className="w-3.5 h-3.5 ml-1" />
                    {b.isArchived ? (isRtl ? 'استعادة الفرع' : 'Restore branch') : (isRtl ? 'حذف من الموقع' : 'Remove from site')}
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Add / Edit Branch Dialog */}
      {isModalOpen && (
        <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto p-6 rounded-3xl" dir={dir}>
            <DialogHeader className="text-right pb-3 border-b border-border">
              <DialogTitle className="text-base font-black text-foreground flex items-center gap-2">
                <Building2 className="w-5 h-5 text-primary" />
                <span>{editingBranch ? (isRtl ? `تعديل بيانات «${editingBranch.name}»` : `Edit “${editingBranch.name}”`) : (isRtl ? 'إضافة فرع جديد للعيادة' : 'Add a new branch')}</span>
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                {isRtl ? 'عيادة:' : 'Clinic:'} {selectedClinic?.clinicName} — {isRtl ? 'المالك يسجل بيانات المكان والتواصل، والطبيب يضبط المواعيد وحالة الفرع بعد ذلك.' : 'The owner records location and contact details; the doctor then sets hours and branch status.'}
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleSaveBranch} className="space-y-5 pt-3 text-xs">
              {/* Basic Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-foreground">{isRtl ? 'اسم الفرع *' : 'Branch name *'}</Label>
                  <Input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={(isRtl ? 'مثال: فرع مدينة نصر، فرع الشيخ زايد' : 'e.g. Nasr City branch, Sheikh Zayed branch')}
                    className="h-10 text-xs rounded-xl"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-foreground">{isRtl ? 'المحافظة والمدينة' : 'Governorate & city'}</Label>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      value={governorate}
                      onChange={(e) => setGovernorate(e.target.value)}
                      placeholder={(isRtl ? 'المحافظة' : 'Governorate')}
                      className="h-10 text-xs rounded-xl"
                    />
                    <Input
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder={(isRtl ? 'المدينة / المنطقة' : 'City / area')}
                      className="h-10 text-xs rounded-xl"
                    />
                  </div>
                </div>
              </div>

              {/* Address */}
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-foreground">{isRtl ? 'العنوان التفصيلي للفرع' : 'Full branch address'}</Label>
                <Input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder={(isRtl ? 'مثال: شارع التسعين الشمالي - مول الميديكال بارك - الدور الثالث - التجمع الخامس' : 'e.g. North 90th Street - Medical Park Mall - 3rd floor - Fifth Settlement')}
                  className="h-10 text-xs rounded-xl"
                />
              </div>

              {/* Google Maps & Verification */}
              <div className="p-4 rounded-2xl bg-muted/40 border border-border space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-primary" />
                    {isRtl ? 'رابط خرائط جوجل الرسمي (Google Maps URL)' : 'Official Google Maps URL'}
                  </Label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleResolveMapsLink}
                    disabled={isResolvingCoords}
                    className="h-7 px-2.5 text-[0.6875rem] font-bold rounded-lg border-primary/30 text-primary hover:bg-primary/10 cursor-pointer"
                  >
                    <Compass className="w-3 h-3 ml-1" />
                    {isResolvingCoords ? (isRtl ? 'جاري التحقق...' : 'Verifying...') : (isRtl ? 'التحقق واستخراج الإحداثيات' : 'Verify & extract coordinates')}
                  </Button>
                </div>

                <Input
                  value={mapsLink}
                  onChange={(e) => {
                    setMapsLink(e.target.value)
                    setLocationVerified(false)
                    setVerifiedAddress(null)
                  }}
                  placeholder={(isRtl ? 'https://maps.app.goo.gl/... أو https://www.google.com/maps/...' : 'https://maps.app.goo.gl/... or https://www.google.com/maps/...')}
                  className="h-10 text-xs rounded-xl font-mono text-left"
                  dir="ltr"
                />

                {verifiedAddress && (
                  <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[0.6875rem] font-bold flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>{isRtl ? 'تم التحقق وتثبيت الإحداثيات:' : 'Coordinates verified and pinned:'} {verifiedAddress}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1">
                    <Label className="text-[0.6875rem] font-bold text-muted-foreground">{isRtl ? 'خط العرض (Latitude)' : 'Latitude'}</Label>
                    <Input
                      value={latitude}
                      onChange={(e) => { setLatitude(e.target.value); setLocationVerified(false) }}
                      placeholder={(isRtl ? 'مثال: 30.05214' : 'e.g. 30.05214')}
                      className="h-9 text-xs rounded-xl font-mono text-left"
                      dir="ltr"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[0.6875rem] font-bold text-muted-foreground">{isRtl ? 'خط الطول (Longitude)' : 'Longitude'}</Label>
                    <Input
                      value={longitude}
                      onChange={(e) => { setLongitude(e.target.value); setLocationVerified(false) }}
                      placeholder={(isRtl ? 'مثال: 31.34215' : 'e.g. 31.34215')}
                      className="h-9 text-xs rounded-xl font-mono text-left"
                      dir="ltr"
                    />
                  </div>
                </div>
                <div className="flex items-start justify-between gap-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-slate-900">
                  <div className="space-y-1">
                    <Label className="text-xs font-bold">{isRtl ? 'أؤكد أن الدبوس في مكان الفرع بالضبط' : 'I confirm the pin is exactly at the branch location'}</Label>
                    <p className="text-[0.6875rem] text-slate-600">{isRtl ? 'بعد التأكد من الرابط والإحداثيات سيظهر الدبوس على صفحة المريض. لا تعتمد على البحث بالاسم وحده.' : 'After the link and coordinates are confirmed, the pin appears on the patient page. Do not rely on name search alone.'}</p>
                  </div>
                  <Switch checked={locationVerified} onCheckedChange={setLocationVerified} />
                </div>
              </div>

              {/* Contacts */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-foreground">{isRtl ? 'هاتف الفرع (للحجز)' : 'Branch phone (for booking)'}</Label>
                  <Input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="01012345678"
                    className="h-10 text-xs rounded-xl font-mono text-left"
                    dir="ltr"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-foreground">{isRtl ? 'واتساب الفرع' : 'Branch WhatsApp'}</Label>
                  <Input
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    placeholder="01012345678"
                    className="h-10 text-xs rounded-xl font-mono text-left"
                    dir="ltr"
                  />
                </div>
              </div>

              {/* Owner edits location identity only. Operational branch settings belong to the doctor. */}
              <div className="space-y-1.5">
                <MediaUploader
                  label={(isRtl ? 'صورة مبنى الفرع (رفع مباشر من الجهاز — الحد الأقصى 2 ميجابايت)' : 'Branch building photo (upload from device, max 2 MB)')}
                  value={image}
                  onChange={(url) => setImage(url)}
                  folder="branches"
                  maxSizeMB={2}
                />
              </div>
              <div className="p-3 rounded-2xl border border-sky-200 bg-sky-50/60 text-slate-700 text-xs">
                {isRtl ? 'بعد حفظ اسم الفرع وعنوانه وصورته وأرقام التواصل، يدخل الطبيب إلى «إدارة الفروع» لتحديد أيام العمل ومدة الكشف والحد اليومي وفتح أو إيقاف الحجز.' : 'After the branch name, address, photo and contact numbers are saved, the doctor goes to “Branch Management” to set working days, visit duration, daily limit, and open or pause booking.'}
              </div>

              {/* Submit / Cancel Buttons */}
              <div className="flex justify-end gap-3 pt-4 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsModalOpen(false)}
                  className="rounded-xl text-xs font-bold h-10 px-5"
                >
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </Button>
                <Button
                  type="submit"
                  disabled={isSavingBranch}
                  className="rounded-xl text-xs font-bold h-10 px-6 bg-primary text-white hover:bg-primary/90 shadow-md cursor-pointer"
                >
                  <Save className="w-4 h-4 ml-1.5" />
                  {isSavingBranch ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : editingBranch ? (isRtl ? 'حفظ تعديلات الفرع' : 'Save branch changes') : (isRtl ? 'إنشاء الفرع الآن' : 'Create branch now')}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

export default OwnerBranchManager
