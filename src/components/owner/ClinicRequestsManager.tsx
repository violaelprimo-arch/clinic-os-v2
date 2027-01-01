'use client'

import React, { useState, useEffect, useMemo } from 'react'
import {
  AlertCircle,
  Building,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Inbox,
  MapPin,
  MessageCircle,
  Phone,
  PlusCircle,
  RefreshCw,
  Save,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react'
import { collection, onSnapshot, query, orderBy, doc, updateDoc, deleteDoc } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal, ModalHeader } from '@/components/ui/modal'
import { ActionMenu } from '@/components/common/ActionMenu'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { cleanPhoneForWhatsApp } from '@/lib/countryPhoneHelper'
import { toast } from 'sonner'
import { useLanguage } from '@/context/LanguageContext'

export interface ClinicRegistrationRequest {
  id: string
  requestNumber?: string
  doctorName: string
  clinicName: string
  specialty?: string
  phone: string
  email: string
  governorate?: string
  city?: string
  address?: string
  expectedPatientsPerDay?: string
  wantsTraining?: boolean
  wantsDataTransfer?: boolean
  notes?: string
  governorateId?: string
  areaId?: string
  mapsLink?: string
  latitude?: number | null
  longitude?: number | null
  doctorPhotoUrl?: string
  branchPhotoUrl?: string
  supportAlert?: { status?: string; delivered?: number; recipients?: number; error?: string } | null
  status: 'new' | 'reviewing' | 'approved' | 'rejected' | 'clinic_created'
  internalNotes?: string
  rejectionReason?: string
  createdClinicId?: string | null
  createdClinicSlug?: string | null
  createdAt?: string
  updatedAt?: string
}

interface ClinicRequestsManagerProps {
  onCreateClinicFromRequest: (request: ClinicRegistrationRequest) => void
}

export function ClinicRequestsManager({
  onCreateClinicFromRequest,
}: ClinicRequestsManagerProps) {
  const { isRtl, tDynamic } = useLanguage()
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [isDeleting, setIsDeleting] = useState(false)
  const [requests, setRequests] = useState<ClinicRegistrationRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'new' | 'reviewing' | 'approved' | 'rejected' | 'clinic_created'>('all')
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'week' | 'month'>('all')

  // Selected request for details modal
  const [selectedRequest, setSelectedRequest] = useState<ClinicRegistrationRequest | null>(null)
  const [isDetailsOpen, setIsDetailsOpen] = useState(false)
  const [internalNotesInput, setInternalNotesInput] = useState('')
  const [rejectionReasonInput, setRejectionReasonInput] = useState('')
  const [isSavingNotes, setIsSavingNotes] = useState(false)

  // Pagination
  const [currentPage, setCurrentPage] = useState(1)
  const pageSize = 10

  const fetchFallback = async () => {
    try {
      setLoading(true)
      setErrorMessage(null)
      const res = await fetch('/api/owner/landing/trials', {
        credentials: 'same-origin',
        cache: 'no-store',
      })
      if (!res.ok) {
        throw new Error(isRtl ? `تعذر الاتصال بالخادم (${res.status})` : `Could not reach the server (${res.status})`)
      }
      const data = await res.json()
      if (data.requests && Array.isArray(data.requests)) {
        const list: ClinicRegistrationRequest[] = data.requests.map((r: any) => ({
          id: r.id,
          requestNumber: r.requestNumber || `REQ-${(r.id || '').slice(0, 6)}`,
          doctorName: r.doctorName || 'غير محدد',
          clinicName: r.clinicName || 'غير محدد',
          specialty: r.specialty || '',
          phone: r.phone || '',
          email: r.email || '',
          governorate: r.governorate || '',
          city: r.city || '',
          address: r.address || '',
          expectedPatientsPerDay: r.expectedPatientsPerDay || '',
          wantsTraining: r.wantsTraining === true,
          wantsDataTransfer: r.wantsDataTransfer === true,
          notes: r.notes || '',
          governorateId: r.governorateId || '',
          areaId: r.areaId || '',
          mapsLink: r.mapsLink || '',
          latitude: typeof r.latitude === 'number' ? r.latitude : null,
          longitude: typeof r.longitude === 'number' ? r.longitude : null,
          doctorPhotoUrl: r.doctorPhotoUrl || '',
          branchPhotoUrl: r.branchPhotoUrl || '',
          supportAlert: r.supportAlert || null,
          status: r.status || 'new',
          internalNotes: r.internalNotes || '',
          rejectionReason: r.rejectionReason || '',
          createdClinicId: r.createdClinicId || null,
          createdClinicSlug: r.createdClinicSlug || null,
          createdAt: r.createdAt || new Date().toISOString(),
          updatedAt: r.updatedAt || new Date().toISOString(),
        }))
        setRequests(list)
      }
    } catch (e: any) {
      setErrorMessage(e.message || (isRtl ? 'تعذر جلب طلبات تسجيل العيادات' : 'Could not fetch clinic registration requests'))
    } finally {
      setLoading(false)
    }
  }

  // Real-time listener on trial_requests with fallback
  useEffect(() => {
    setLoading(true)
    setErrorMessage(null)
    const q = query(collection(db, 'trial_requests'), orderBy('createdAt', 'desc'))
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: ClinicRegistrationRequest[] = snapshot.docs.map((d) => {
          const data = d.data()
          return {
            id: d.id,
            requestNumber: data.requestNumber || `REQ-${d.id.slice(0, 6)}`,
            doctorName: data.doctorName || 'غير محدد',
            clinicName: data.clinicName || 'غير محدد',
            specialty: data.specialty || '',
            phone: data.phone || '',
            email: data.email || '',
            governorate: data.governorate || '',
            city: data.city || '',
            address: data.address || '',
            expectedPatientsPerDay: data.expectedPatientsPerDay || '',
            wantsTraining: data.wantsTraining === true,
            wantsDataTransfer: data.wantsDataTransfer === true,
            notes: data.notes || '',
            governorateId: data.governorateId || '',
            areaId: data.areaId || '',
            mapsLink: data.mapsLink || '',
            latitude: typeof data.latitude === 'number' ? data.latitude : null,
            longitude: typeof data.longitude === 'number' ? data.longitude : null,
            doctorPhotoUrl: data.doctorPhotoUrl || '',
            branchPhotoUrl: data.branchPhotoUrl || '',
            supportAlert: data.supportAlert || null,
            status: data.status || 'new',
            internalNotes: data.internalNotes || '',
            rejectionReason: data.rejectionReason || '',
            createdClinicId: data.createdClinicId || null,
            createdClinicSlug: data.createdClinicSlug || null,
            createdAt: data.createdAt || new Date().toISOString(),
            updatedAt: data.updatedAt || new Date().toISOString(),
          }
        })
        setRequests(list)
        setLoading(false)
      },
      (err) => {
        console.warn('Direct Firestore trial_requests listener failed, falling back to server API:', err)
        fetchFallback()
      }
    )

    return () => unsubscribe()
  }, [])

  // Filtered requests
  const filteredRequests = useMemo(() => {
    return requests.filter((req) => {
      // Status filter
      if (statusFilter !== 'all' && req.status !== statusFilter) {
        return false
      }

      // Date filter
      if (dateFilter !== 'all' && req.createdAt) {
        const createdDate = new Date(req.createdAt)
        const now = new Date()
        const diffMs = now.getTime() - createdDate.getTime()
        const diffDays = diffMs / (1000 * 60 * 60 * 24)

        if (dateFilter === 'today' && diffDays > 1) return false
        if (dateFilter === 'week' && diffDays > 7) return false
        if (dateFilter === 'month' && diffDays > 30) return false
      }

      // Search query (name, clinic, phone, email, request number)
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase()
        const matchName = req.doctorName.toLowerCase().includes(q)
        const matchClinic = req.clinicName.toLowerCase().includes(q)
        const matchPhone = req.phone.includes(q)
        const matchEmail = req.email.toLowerCase().includes(q)
        const matchReqNum = (req.requestNumber || '').toLowerCase().includes(q)
        const matchSpecialty = (req.specialty || '').toLowerCase().includes(q)
        if (!matchName && !matchClinic && !matchPhone && !matchEmail && !matchReqNum && !matchSpecialty) {
          return false
        }
      }

      return true
    })
  }, [requests, statusFilter, dateFilter, searchQuery])

  // Paginated requests
  const paginatedRequests = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize
    return filteredRequests.slice(startIndex, startIndex + pageSize)
  }, [filteredRequests, currentPage, pageSize])

  const totalPages = Math.max(1, Math.ceil(filteredRequests.length / pageSize))

  // Open details modal
  const handleOpenDetails = (req: ClinicRegistrationRequest) => {
    setSelectedRequest(req)
    setInternalNotesInput(req.internalNotes || '')
    setRejectionReasonInput(req.rejectionReason || '')
    setIsDetailsOpen(true)
  }

  // Save fields on a request: server API first, then the owner's Firestore client as fallback.
  // Throws when both fail so the caller never shows a fake success.
  const persistRequest = async (reqId: string, fields: Record<string, string>) => {
    let serverError = ''
    try {
      const res = await fetch('/api/owner/landing/trials', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: reqId, ...fields }),
      })
      if (res.ok) return
      serverError = `HTTP ${res.status}`
    } catch (err: any) {
      serverError = err?.message || 'network'
    }
    try {
      await updateDoc(doc(db, 'trial_requests', reqId), { ...fields, updatedAt: new Date().toISOString() })
    } catch (err: any) {
      throw new Error(err?.message || serverError)
    }
  }

  const patchLocal = (reqId: string, patch: Partial<ClinicRegistrationRequest>) => {
    setRequests((prev) => prev.map((r) => (r.id === reqId ? { ...r, ...patch } : r)))
    setSelectedRequest((prev) => (prev && prev.id === reqId ? { ...prev, ...patch } : prev))
  }

  // Update status directly
  const handleUpdateStatus = async (
    reqId: string,
    newStatus: ClinicRegistrationRequest['status'],
    rejectionReason?: string
  ) => {
    try {
      await persistRequest(reqId, {
        status: newStatus,
        ...(rejectionReason !== undefined ? { rejectionReason } : {}),
      })
      patchLocal(reqId, { status: newStatus, ...(rejectionReason !== undefined ? { rejectionReason } : {}) })
      toast.success(isRtl ? 'تم تحديث حالة الطلب' : 'Request status updated')
    } catch (err: any) {
      console.error('Update status error:', err)
      toast.error((isRtl ? 'تعذر تحديث حالة الطلب: ' : 'Could not update request status: ') + (err?.message || (isRtl ? 'خطأ غير معروف' : 'Unknown error')))
    }
  }

  // Save internal notes
  const handleSaveInternalNotes = async () => {
    if (!selectedRequest) return
    setIsSavingNotes(true)
    try {
      const fields = { internalNotes: internalNotesInput.trim(), rejectionReason: rejectionReasonInput.trim() }
      await persistRequest(selectedRequest.id, fields)
      patchLocal(selectedRequest.id, fields)
      toast.success(isRtl ? 'تم حفظ الملاحظات' : 'Notes saved')
    } catch (err: any) {
      console.error('Save notes error:', err)
      toast.error((isRtl ? 'تعذر حفظ الملاحظات: ' : 'Could not save notes: ') + (err?.message || (isRtl ? 'خطأ غير معروف' : 'Unknown error')))
    } finally {
      setIsSavingNotes(false)
    }
  }

  // Delete one or more requests (after confirmation). A clinic already created from a request is not touched.
  const handleDeleteRequests = async (ids: string[]) => {
    const targets = requests.filter((r) => ids.includes(r.id))
    if (targets.length === 0 || isDeleting) return
    const single = targets.length === 1 ? targets[0] : null
    const ok = await confirmDialog({
      title: single
        ? (isRtl ? `حذف طلب ${single.doctorName}؟` : `Delete ${single.doctorName}'s request?`)
        : (isRtl ? `حذف ${targets.length} طلبات؟` : `Delete ${targets.length} requests?`),
      description: isRtl
        ? 'الطلب هيتشال نهائياً ومش هتقدر ترجعه. لو اتعمل منه عيادة، العيادة نفسها مش هتتأثر.'
        : "This can't be undone. Any clinic already created from a request stays as it is.",
      confirmLabel: isRtl ? 'حذف' : 'Delete',
      tone: 'danger',
    })
    if (!ok) return
    setIsDeleting(true)
    const targetIds = targets.map((r) => r.id)
    let deleted: string[] = []
    try {
      const res = await fetch('/api/owner/landing/trials', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: targetIds }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && Array.isArray(data?.deleted)) deleted = data.deleted
    } catch {
      // fall back to the client SDK below
    }
    const remaining = targetIds.filter((id) => !deleted.includes(id))
    for (const id of remaining) {
      try {
        await deleteDoc(doc(db, 'trial_requests', id))
        deleted.push(id)
      } catch (err) {
        console.error('Delete request error:', err)
      }
    }
    setIsDeleting(false)
    if (deleted.length > 0) {
      setRequests((prev) => prev.filter((r) => !deleted.includes(r.id)))
      setSelectedIds((prev) => prev.filter((id) => !deleted.includes(id)))
      if (selectedRequest && deleted.includes(selectedRequest.id)) {
        setIsDetailsOpen(false)
        setSelectedRequest(null)
      }
    }
    const failed = targetIds.length - deleted.length
    if (failed === 0) {
      toast.success(deleted.length === 1 ? (isRtl ? 'تم حذف الطلب' : 'Request deleted') : (isRtl ? `تم حذف ${deleted.length} طلبات` : `${deleted.length} requests deleted`))
    } else {
      toast.error(isRtl ? `تعذر حذف ${failed} من ${targetIds.length} طلب` : `Could not delete ${failed} of ${targetIds.length} requests`)
    }
  }

  const getStatusBadge = (status: ClinicRegistrationRequest['status']) => {
    switch (status) {
      case 'new':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-[0.6875rem] font-black">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
            <span>{isRtl ? 'طلب جديد' : 'New request'}</span>
          </span>
        )
      case 'reviewing':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[0.6875rem] font-black">
            <Clock className="w-3 h-3 text-amber-500" />
            <span>{isRtl ? 'قيد المراجعة' : 'Under review'}</span>
          </span>
        )
      case 'approved':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[0.6875rem] font-black">
            <CheckCircle2 className="w-3 h-3 text-emerald-500" />
            <span>{isRtl ? 'تم القبول' : 'Accepted'}</span>
          </span>
        )
      case 'clinic_created':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 text-[0.6875rem] font-black">
            <Building className="w-3 h-3 text-purple-500" />
            <span>{isRtl ? 'تم إنشاء العيادة' : 'Clinic created'}</span>
          </span>
        )
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[0.6875rem] font-black">
            <XCircle className="w-3 h-3 text-rose-500" />
            <span>{isRtl ? 'مرفوض' : 'Rejected'}</span>
          </span>
        )
      default:
        return null
    }
  }

  // Count by status
  const counts = useMemo(() => {
    return {
      all: requests.length,
      new: requests.filter((r) => r.status === 'new').length,
      reviewing: requests.filter((r) => r.status === 'reviewing').length,
      approved: requests.filter((r) => r.status === 'approved').length,
      rejected: requests.filter((r) => r.status === 'rejected').length,
      clinic_created: requests.filter((r) => r.status === 'clinic_created').length,
    }
  }, [requests])

  const locale = isRtl ? 'ar-EG' : 'en-US'
  const relativeDate = (iso?: string) => {
    if (!iso) return '—'
    const t = new Date(iso).getTime()
    if (!Number.isFinite(t)) return '—'
    const days = Math.floor((Date.now() - t) / 86_400_000)
    if (days <= 0) return isRtl ? 'النهارده' : 'Today'
    if (days === 1) return isRtl ? 'امبارح' : 'Yesterday'
    if (days < 7) return isRtl ? `من ${days} أيام` : `${days} days ago`
    return new Date(t).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })
  }
  const initial = (name: string) => (name || '').replace(/^د\.?\s*|^dr\.?\s*/i, '').trim().charAt(0) || '؟'
  const waLink = (phone: string) => `https://wa.me/${cleanPhoneForWhatsApp(phone)}`

  const pageIds = paginatedRequests.map((r) => r.id)
  const allOnPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id))
  const toggleSelect = (id: string) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  const toggleSelectPage = () =>
    setSelectedIds((prev) => (allOnPageSelected ? prev.filter((id) => !pageIds.includes(id)) : Array.from(new Set([...prev, ...pageIds]))))

  const statusTabs = [
    { id: 'all', label: isRtl ? 'الكل' : 'All', count: counts.all },
    { id: 'new', label: isRtl ? 'جديد' : 'New', count: counts.new },
    { id: 'reviewing', label: isRtl ? 'قيد المراجعة' : 'Reviewing', count: counts.reviewing },
    { id: 'approved', label: isRtl ? 'مقبول' : 'Accepted', count: counts.approved },
    { id: 'clinic_created', label: isRtl ? 'اتعملها عيادة' : 'Clinic created', count: counts.clinic_created },
    { id: 'rejected', label: isRtl ? 'مرفوض' : 'Rejected', count: counts.rejected },
  ] as const

  const sel = selectedRequest
  const alreadyCreated = Boolean(sel && (sel.status === 'clinic_created' || sel.createdClinicId))

  return (
    <div className="space-y-4" data-owner-page="requests">
      {/* Toolbar: search, date, status */}
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-white/10 dark:bg-card">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value)
                setCurrentPage(1)
              }}
              placeholder={isRtl ? 'ابحث باسم الطبيب أو العيادة أو الهاتف أو رقم الطلب' : 'Search by doctor, clinic, phone or request number'}
              aria-label={isRtl ? 'بحث في الطلبات' : 'Search requests'}
              className="h-10 rounded-xl border-slate-200 bg-slate-50/60 ps-10 text-sm dark:border-white/10 dark:bg-white/5"
            />
          </div>
          <select
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value as typeof dateFilter)
              setCurrentPage(1)
            }}
            aria-label={isRtl ? 'تاريخ الطلب' : 'Request date'}
            className="h-10 cursor-pointer rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 dark:border-white/10 dark:bg-card dark:text-slate-200 md:w-44"
          >
            <option value="all">{isRtl ? 'كل التواريخ' : 'Any date'}</option>
            <option value="today">{isRtl ? 'آخر 24 ساعة' : 'Last 24 hours'}</option>
            <option value="week">{isRtl ? 'آخر 7 أيام' : 'Last 7 days'}</option>
            <option value="month">{isRtl ? 'آخر 30 يوم' : 'Last 30 days'}</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/5" role="tablist" aria-label={isRtl ? 'حالة الطلب' : 'Request status'}>
          {statusTabs.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={statusFilter === f.id}
              onClick={() => {
                setStatusFilter(f.id)
                setCurrentPage(1)
              }}
              className={`motion-press inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                statusFilter === f.id
                  ? 'bg-white text-[#061A38] shadow-sm dark:bg-white/15 dark:text-white'
                  : 'text-slate-500 hover:text-[#061A38] dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {f.label}
              <span className={`tabular-nums text-[0.625rem] ${f.id === 'new' && f.count > 0 ? 'rounded-full bg-rose-500 px-1.5 text-white' : 'opacity-60'}`}>{f.count}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Bulk selection bar */}
      {selectedIds.length > 0 && (
        <div className="motion-enter flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 dark:border-rose-500/30 dark:bg-rose-500/10" data-requests-bulk>
          <span className="text-sm font-bold text-rose-800 dark:text-rose-200">
            {isRtl ? `تم اختيار ${selectedIds.length} طلب` : `${selectedIds.length} selected`}
          </span>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setSelectedIds([])} className="h-9 cursor-pointer rounded-xl text-xs font-bold">
              {isRtl ? 'إلغاء الاختيار' : 'Clear selection'}
            </Button>
            <Button type="button" size="sm" onClick={() => void handleDeleteRequests(selectedIds)} disabled={isDeleting} className="h-9 cursor-pointer rounded-xl bg-rose-600 text-xs font-black text-white hover:bg-rose-700">
              <Trash2 className="size-4" />
              {isRtl ? 'حذف المحدد' : 'Delete selected'}
            </Button>
          </div>
        </div>
      )}

      {/* List */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-card">
        {loading ? (
          <div className="space-y-3 p-4" aria-busy="true">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-white/5" />
            ))}
          </div>
        ) : errorMessage ? (
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <AlertCircle className="size-8 text-rose-500" />
            <p className="text-sm font-bold text-[#061A38] dark:text-white">{errorMessage}</p>
            <Button type="button" variant="outline" onClick={() => void fetchFallback()} className="cursor-pointer rounded-xl">
              <RefreshCw className="size-4" /> {isRtl ? 'إعادة المحاولة' : 'Try again'}
            </Button>
          </div>
        ) : filteredRequests.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <span className="grid size-12 place-items-center rounded-2xl bg-[#087CF4]/10 text-[#087CF4]">
              <Inbox className="size-6" />
            </span>
            <p className="text-sm font-black text-[#061A38] dark:text-white">
              {requests.length === 0 ? (isRtl ? 'لسه مفيش طلبات انضمام' : 'No join requests yet') : (isRtl ? 'مفيش طلبات بالشروط دي' : 'No requests match these filters')}
            </p>
            <p className="max-w-sm text-xs text-slate-500">
              {requests.length === 0
                ? (isRtl ? 'الطلبات بتوصل هنا لما دكتور يملأ فورم التجربة المجانية على الموقع.' : 'Requests arrive here when a doctor fills in the free-trial form on the website.')
                : (isRtl ? 'جرّب حالة أو تاريخ تاني أو امسح البحث.' : 'Try another status or date, or clear the search.')}
            </p>
          </div>
        ) : (
          <>
          {/* Phones: one card per request */}
          <ul className="divide-y divide-slate-100 md:hidden dark:divide-white/10">
            {paginatedRequests.map((req) => {
              const created = req.status === 'clinic_created' || Boolean(req.createdClinicId)
              const checked = selectedIds.includes(req.id)
              return (
                <li key={req.id} data-request-card={req.id} className={`flex items-start gap-3 p-3 ${checked ? 'bg-[#087CF4]/5' : ''}`}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSelect(req.id)}
                    aria-label={(isRtl ? 'اختيار طلب ' : 'Select request ') + req.doctorName}
                    className="mt-3 size-4 shrink-0 cursor-pointer accent-[#087CF4]"
                  />
                  <button type="button" onClick={() => handleOpenDetails(req)} className="min-w-0 flex-1 cursor-pointer text-start">
                    <span className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5 truncate text-sm font-black text-[#061A38] dark:text-white" dir="auto">
                        {req.status === 'new' && <span className="size-2 shrink-0 rounded-full bg-[#087CF4]" />}
                        {req.doctorName}
                      </span>
                      <span className="shrink-0 text-[0.6875rem] text-slate-500">{relativeDate(req.createdAt)}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-slate-500" dir="auto">
                      {req.clinicName}
                      {req.specialty ? ` · ${tDynamic(req.specialty)}` : ''}
                    </span>
                    <span className="mt-2 flex flex-wrap items-center gap-2">
                      {getStatusBadge(req.status)}
                      <span className="font-mono text-[0.6875rem] text-slate-500" dir="ltr">{req.phone}</span>
                    </span>
                  </button>
                  <div className="flex shrink-0 flex-col items-center gap-1.5">
                    {!created && (
                      <button
                        type="button"
                        onClick={() => onCreateClinicFromRequest(req)}
                        aria-label={isRtl ? 'إنشاء عيادة' : 'Create clinic'}
                        title={isRtl ? 'إنشاء عيادة' : 'Create clinic'}
                        className="grid size-9 cursor-pointer place-items-center rounded-xl bg-[#087CF4] text-white"
                      >
                        <PlusCircle className="size-4" />
                      </button>
                    )}
                    <ActionMenu
                      label={isRtl ? 'إجراءات الطلب' : 'Request actions'}
                      items={[
                        { key: 'view', label: isRtl ? 'عرض التفاصيل' : 'View details', icon: <Eye className="size-4" />, onSelect: () => handleOpenDetails(req) },
                        { key: 'wa', label: isRtl ? 'مراسلة على واتساب' : 'Message on WhatsApp', icon: <MessageCircle className="size-4" />, href: req.phone ? waLink(req.phone) : undefined, target: '_blank', hidden: !req.phone },
                        { key: 'delete', label: isRtl ? 'حذف الطلب' : 'Delete request', icon: <Trash2 className="size-4" />, tone: 'danger', onSelect: () => void handleDeleteRequests([req.id]) },
                      ]}
                    />
                  </div>
                </li>
              )
            })}
          </ul>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[860px] text-start text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-[0.6875rem] font-bold text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-400">
                <tr>
                  <th className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      checked={allOnPageSelected}
                      onChange={toggleSelectPage}
                      aria-label={isRtl ? 'اختيار كل طلبات الصفحة' : 'Select all on this page'}
                      className="size-4 cursor-pointer accent-[#087CF4]"
                    />
                  </th>
                  <th className="px-3 py-3 text-start">{isRtl ? 'الطبيب والعيادة' : 'Doctor & clinic'}</th>
                  <th className="px-3 py-3 text-start">{isRtl ? 'التخصص والمكان' : 'Specialty & area'}</th>
                  <th className="px-3 py-3 text-start">{isRtl ? 'التواصل' : 'Contact'}</th>
                  <th className="px-3 py-3 text-start">{isRtl ? 'الحالة' : 'Status'}</th>
                  <th className="px-3 py-3 text-start">{isRtl ? 'وصل' : 'Received'}</th>
                  <th className="px-4 py-3 text-end">{isRtl ? 'إجراءات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                {paginatedRequests.map((req) => {
                  const created = req.status === 'clinic_created' || Boolean(req.createdClinicId)
                  const checked = selectedIds.includes(req.id)
                  return (
                    <tr
                      key={req.id}
                      data-request-row={req.id}
                      className={`cursor-pointer transition-colors ${checked ? 'bg-[#087CF4]/5' : req.status === 'new' ? 'bg-blue-50/40 hover:bg-slate-50 dark:bg-blue-500/5' : 'hover:bg-slate-50/70 dark:hover:bg-white/[0.03]'}`}
                      onClick={() => handleOpenDetails(req)}
                    >
                      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelect(req.id)}
                          aria-label={(isRtl ? 'اختيار طلب ' : 'Select request ') + req.doctorName}
                          className="size-4 cursor-pointer accent-[#087CF4]"
                        />
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-3">
                          {req.doctorPhotoUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={req.doctorPhotoUrl} alt="" loading="lazy" className="size-10 shrink-0 rounded-xl border border-slate-200 object-cover dark:border-white/10" />
                          ) : (
                            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#087CF4]/10 text-sm font-black text-[#087CF4]">{initial(req.doctorName)}</span>
                          )}
                          <div className="min-w-0">
                            <p className="flex items-center gap-1.5 truncate text-sm font-black text-[#061A38] dark:text-white">
                              {req.status === 'new' && <span className="size-2 shrink-0 rounded-full bg-[#087CF4]" aria-label={isRtl ? 'جديد' : 'New'} />}
                              <span dir="auto">{req.doctorName}</span>
                            </p>
                            <p className="truncate text-[0.6875rem] text-slate-500" dir="auto">{req.clinicName}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-bold text-[#061A38] dark:text-slate-200">{req.specialty ? tDynamic(req.specialty) : '—'}</p>
                        <p className="truncate text-[0.6875rem] text-slate-500">{[req.governorate, req.city].filter(Boolean).map((x) => tDynamic(String(x))).join(' · ') || '—'}</p>
                      </td>
                      <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-slate-700 dark:text-slate-200" dir="ltr">{req.phone || '—'}</span>
                          {req.phone && (
                            <a href={waLink(req.phone)} target="_blank" rel="noreferrer" title={isRtl ? 'مراسلة على واتساب' : 'Message on WhatsApp'} aria-label={isRtl ? 'مراسلة على واتساب' : 'Message on WhatsApp'} className="grid size-7 place-items-center rounded-lg bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20">
                              <MessageCircle className="size-3.5" />
                            </a>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3">{getStatusBadge(req.status)}</td>
                      <td className="px-3 py-3 text-[0.6875rem] font-medium text-slate-500" title={req.createdAt ? new Date(req.createdAt).toLocaleString(locale) : ''}>{relativeDate(req.createdAt)}</td>
                      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          {created ? (
                            <Button type="button" size="sm" variant="outline" onClick={() => handleOpenDetails(req)} className="h-8 cursor-pointer rounded-lg px-3 text-xs font-bold">
                              <Eye className="size-3.5" /> {isRtl ? 'عرض' : 'View'}
                            </Button>
                          ) : (
                            <Button type="button" size="sm" onClick={() => onCreateClinicFromRequest(req)} className="h-8 cursor-pointer rounded-lg bg-[#087CF4] px-3 text-xs font-bold text-white hover:bg-[#0769D1]">
                              <PlusCircle className="size-3.5" /> {isRtl ? 'إنشاء عيادة' : 'Create clinic'}
                            </Button>
                          )}
                          <ActionMenu
                            label={isRtl ? 'إجراءات الطلب' : 'Request actions'}
                            items={[
                              { key: 'view', label: isRtl ? 'عرض التفاصيل' : 'View details', icon: <Eye className="size-4" />, onSelect: () => handleOpenDetails(req) },
                              { key: 'review', label: isRtl ? 'قيد المراجعة' : 'Mark as reviewing', icon: <Clock className="size-4" />, onSelect: () => void handleUpdateStatus(req.id, 'reviewing'), hidden: created || req.status === 'reviewing' },
                              { key: 'approve', label: isRtl ? 'قبول' : 'Accept', icon: <CheckCircle2 className="size-4" />, tone: 'success', onSelect: () => void handleUpdateStatus(req.id, 'approved'), hidden: created || req.status === 'approved' },
                              { key: 'reject', label: isRtl ? 'رفض' : 'Reject', icon: <XCircle className="size-4" />, tone: 'warning', onSelect: () => void handleUpdateStatus(req.id, 'rejected'), hidden: created || req.status === 'rejected' },
                              { key: 'delete', label: isRtl ? 'حذف الطلب' : 'Delete request', icon: <Trash2 className="size-4" />, tone: 'danger', onSelect: () => void handleDeleteRequests([req.id]) },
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
          </>
        )}

        {/* Pagination */}
        {!loading && totalPages > 1 && (
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-xs dark:border-white/10">
            <span className="text-slate-500">
              {isRtl ? `صفحة ${currentPage} من ${totalPages} · ${filteredRequests.length} طلب` : `Page ${currentPage} of ${totalPages} · ${filteredRequests.length} requests`}
            </span>
            <div className="flex items-center gap-1.5">
              <Button type="button" variant="outline" size="sm" disabled={currentPage <= 1} onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} className="h-8 cursor-pointer rounded-lg">
                <ChevronRight className="size-4 ltr:rotate-180" /> {isRtl ? 'السابق' : 'Previous'}
              </Button>
              <Button type="button" variant="outline" size="sm" disabled={currentPage >= totalPages} onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))} className="h-8 cursor-pointer rounded-lg">
                {isRtl ? 'التالي' : 'Next'} <ChevronLeft className="size-4 ltr:rotate-180" />
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Request details */}
      <Modal open={isDetailsOpen && Boolean(sel)} onClose={() => setIsDetailsOpen(false)} size="lg" mobile="sheet" dir={isRtl ? 'rtl' : 'ltr'}>
        {sel && (
          <>
            <ModalHeader
              icon={<Inbox />}
              title={
                <span className="flex flex-wrap items-center gap-2">
                  {isRtl ? 'طلب انضمام' : 'Join request'}
                  <span className="font-mono text-sm text-[#087CF4]">{sel.requestNumber}</span>
                  {getStatusBadge(sel.status)}
                </span>
              }
              description={(isRtl ? 'وصل ' : 'Received ') + (sel.createdAt ? new Date(sel.createdAt).toLocaleString(locale) : '—')}
            />
            <div className="yc-body space-y-5" data-request-details>
              {/* Who */}
              <div className="flex items-center gap-4">
                {sel.doctorPhotoUrl ? (
                  <a href={sel.doctorPhotoUrl} target="_blank" rel="noreferrer" className="shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={sel.doctorPhotoUrl} alt={isRtl ? 'صورة الطبيب' : 'Doctor photo'} className="size-16 rounded-2xl border border-slate-200 object-cover dark:border-white/10" />
                  </a>
                ) : (
                  <span className="grid size-16 shrink-0 place-items-center rounded-2xl bg-[#087CF4]/10 text-2xl font-black text-[#087CF4]">{initial(sel.doctorName)}</span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-lg font-black text-[#061A38] dark:text-white" dir="auto">{sel.doctorName}</p>
                  <p className="truncate text-sm text-slate-500" dir="auto">
                    {sel.clinicName}
                    {sel.specialty ? ` · ${tDynamic(sel.specialty)}` : ''}
                  </p>
                </div>
              </div>

              {/* Contact shortcuts */}
              <div className="grid grid-cols-3 gap-2">
                <a href={sel.phone ? waLink(sel.phone) : undefined} target="_blank" rel="noreferrer" aria-disabled={!sel.phone} className={`flex flex-col items-center gap-1 rounded-xl border border-slate-200 py-2.5 text-xs font-bold dark:border-white/10 ${sel.phone ? 'text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-500/10' : 'pointer-events-none opacity-40'}`}>
                  <MessageCircle className="size-4" /> {isRtl ? 'واتساب' : 'WhatsApp'}
                </a>
                <a href={sel.phone ? `tel:${sel.phone}` : undefined} aria-disabled={!sel.phone} className={`flex flex-col items-center gap-1 rounded-xl border border-slate-200 py-2.5 text-xs font-bold dark:border-white/10 ${sel.phone ? 'text-[#087CF4] hover:bg-[#087CF4]/5' : 'pointer-events-none opacity-40'}`}>
                  <Phone className="size-4" /> {isRtl ? 'اتصال' : 'Call'}
                </a>
                <a href={sel.mapsLink || undefined} target="_blank" rel="noreferrer" aria-disabled={!sel.mapsLink} className={`flex flex-col items-center gap-1 rounded-xl border border-slate-200 py-2.5 text-xs font-bold dark:border-white/10 ${sel.mapsLink ? 'text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-white/5' : 'pointer-events-none opacity-40'}`}>
                  <MapPin className="size-4" /> {isRtl ? 'الموقع' : 'Location'}
                </a>
              </div>

              {/* Facts */}
              <dl className="grid grid-cols-1 gap-x-6 gap-y-3 rounded-2xl bg-slate-50 p-4 text-sm dark:bg-white/5 sm:grid-cols-2">
                {[
                  { k: isRtl ? 'الموبايل' : 'Mobile', v: sel.phone, ltr: true },
                  { k: isRtl ? 'الإيميل' : 'Email', v: sel.email, ltr: true },
                  { k: isRtl ? 'العنوان' : 'Address', v: [sel.governorate, sel.city, sel.address].filter(Boolean).map((x) => tDynamic(String(x))).join(' - ') },
                  { k: isRtl ? 'عدد الكشوفات المتوقع يومياً' : 'Expected patients per day', v: sel.expectedPatientsPerDay },
                  ...(sel.wantsTraining || sel.wantsDataTransfer ? [{
                    k: isRtl ? 'طلب مساعدة في' : 'Asked for help with',
                    v: [sel.wantsTraining ? (isRtl ? 'تدريب السكرتيرة' : 'Receptionist training') : '', sel.wantsDataTransfer ? (isRtl ? 'نقل المرضى القدام' : 'Moving old patients') : ''].filter(Boolean).join(isRtl ? ' و' : ' + '),
                  }] : []),
                ].map((f) => (
                  <div key={f.k} className="min-w-0">
                    <dt className="text-[0.6875rem] font-bold text-slate-500">{f.k}</dt>
                    <dd className={`truncate font-bold text-[#061A38] dark:text-white ${f.ltr ? 'font-mono' : ''}`} dir={f.ltr ? 'ltr' : undefined} style={f.ltr ? { textAlign: isRtl ? 'right' : 'left' } : undefined}>
                      {f.v || (isRtl ? 'غير محدد' : 'Not given')}
                    </dd>
                  </div>
                ))}
              </dl>

              {(sel.doctorPhotoUrl || sel.branchPhotoUrl) && (
                <div className="grid grid-cols-2 gap-3">
                  {[{ url: sel.doctorPhotoUrl, label: isRtl ? 'صورة الطبيب' : 'Doctor photo' }, { url: sel.branchPhotoUrl, label: isRtl ? 'صورة الفرع' : 'Branch photo' }]
                    .filter((p) => p.url)
                    .map((p) => (
                      <a key={p.label} href={p.url} target="_blank" rel="noreferrer" className="block">
                        <span className="mb-1 block text-[0.6875rem] font-bold text-slate-500">{p.label}</span>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p.url} alt={p.label} loading="lazy" className="h-32 w-full rounded-xl border border-slate-200 object-cover dark:border-white/10" />
                      </a>
                    ))}
                </div>
              )}

              {sel.notes && (
                <div>
                  <p className="mb-1 text-[0.6875rem] font-bold text-slate-500">{isRtl ? 'رسالة الطبيب' : "Doctor's message"}</p>
                  <p dir="auto" className="whitespace-pre-wrap rounded-xl border border-slate-200 p-3 text-sm leading-6 text-slate-700 dark:border-white/10 dark:text-slate-200">{sel.notes}</p>
                </div>
              )}

              {sel.supportAlert?.status && (
                <p className="text-[0.6875rem] text-slate-500">
                  {isRtl ? 'تنبيه واتساب للدعم: ' : 'WhatsApp support alert: '}
                  <span className="font-bold">
                    {sel.supportAlert.status === 'sent'
                      ? (isRtl ? `اتبعت (${sel.supportAlert.delivered ?? 0}/${sel.supportAlert.recipients ?? 0})` : `sent (${sel.supportAlert.delivered ?? 0}/${sel.supportAlert.recipients ?? 0})`)
                      : sel.supportAlert.status === 'not_configured'
                        ? (isRtl ? 'مش متظبط (اختار رقم مرسل من الإعدادات)' : 'not set up (pick a sender in settings)')
                        : (isRtl ? 'فشل' : 'failed')}
                  </span>
                </p>
              )}

              {/* Status */}
              {!alreadyCreated && (
                <div className="space-y-2">
                  <p className="text-[0.6875rem] font-bold text-slate-500">{isRtl ? 'حالة الطلب' : 'Request status'}</p>
                  <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/5 sm:grid-cols-4" role="radiogroup" aria-label={isRtl ? 'حالة الطلب' : 'Request status'}>
                    {([
                      { id: 'new', label: isRtl ? 'جديد' : 'New' },
                      { id: 'reviewing', label: isRtl ? 'قيد المراجعة' : 'Reviewing' },
                      { id: 'approved', label: isRtl ? 'مقبول' : 'Accepted' },
                      { id: 'rejected', label: isRtl ? 'مرفوض' : 'Rejected' },
                    ] as const).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        role="radio"
                        aria-checked={sel.status === s.id}
                        onClick={() => sel.status !== s.id && void handleUpdateStatus(sel.id, s.id)}
                        className={`motion-press cursor-pointer rounded-lg px-3 py-2 text-xs font-bold transition-colors ${
                          sel.status === s.id
                            ? s.id === 'rejected' ? 'bg-rose-600 text-white' : 'bg-white text-[#061A38] shadow-sm dark:bg-white/15 dark:text-white'
                            : 'text-slate-500 hover:text-[#061A38] dark:hover:text-white'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                  {sel.status === 'rejected' && (
                    <Input
                      value={rejectionReasonInput}
                      onChange={(e) => setRejectionReasonInput(e.target.value)}
                      placeholder={isRtl ? 'سبب الرفض (اختياري، للمتابعة)' : 'Rejection reason (optional, for follow-up)'}
                      className="h-10 rounded-xl text-sm"
                    />
                  )}
                </div>
              )}

              {alreadyCreated && (
                <p className="flex items-center gap-2 rounded-xl bg-purple-50 px-3 py-2.5 text-sm font-bold text-purple-800 dark:bg-purple-500/10 dark:text-purple-200">
                  <Building className="size-4" />
                  {isRtl ? 'اتعمل عيادة من الطلب ده: ' : 'A clinic was created from this request: '}
                  <span className="font-mono" dir="ltr">{sel.createdClinicSlug || sel.createdClinicId}</span>
                </p>
              )}

              {/* Internal notes */}
              <div className="space-y-2">
                <label htmlFor="req-internal-notes" className="text-[0.6875rem] font-bold text-slate-500">
                  {isRtl ? 'ملاحظاتك (مش بتظهر للطبيب)' : 'Your notes (not shown to the doctor)'}
                </label>
                <textarea
                  id="req-internal-notes"
                  value={internalNotesInput}
                  onChange={(e) => setInternalNotesInput(e.target.value)}
                  rows={3}
                  placeholder={isRtl ? 'مثلاً: كلمته الساعة 5 وهيرد بكرة' : 'e.g. Called at 5 PM, will reply tomorrow'}
                  className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm outline-none focus:border-[#087CF4] dark:border-white/10 dark:bg-white/5"
                />
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleSaveInternalNotes()}
                    disabled={isSavingNotes || (internalNotesInput.trim() === (sel.internalNotes || '') && rejectionReasonInput.trim() === (sel.rejectionReason || ''))}
                    className="h-9 cursor-pointer rounded-xl text-xs font-bold"
                  >
                    <Save className="size-3.5" />
                    {isSavingNotes ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'حفظ الملاحظات' : 'Save notes')}
                  </Button>
                </div>
              </div>
            </div>
            <div className="yc-footer flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => void handleDeleteRequests([sel.id])}
                disabled={isDeleting}
                className="cursor-pointer rounded-xl text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-500/10"
              >
                <Trash2 className="size-4" /> {isRtl ? 'حذف الطلب' : 'Delete request'}
              </Button>
              <div className="ms-auto flex items-center gap-2">
                <Button type="button" variant="outline" onClick={() => setIsDetailsOpen(false)} className="cursor-pointer rounded-xl">
                  {isRtl ? 'إغلاق' : 'Close'}
                </Button>
                {!alreadyCreated && (
                  <Button
                    type="button"
                    data-primary=""
                    onClick={() => {
                      setIsDetailsOpen(false)
                      onCreateClinicFromRequest(sel)
                    }}
                    className="cursor-pointer rounded-xl bg-[#087CF4] font-black text-white hover:bg-[#0769D1]"
                  >
                    <PlusCircle className="size-4" /> {isRtl ? 'إنشاء عيادة من الطلب' : 'Create clinic from request'}
                  </Button>
                )}
              </div>
            </div>
          </>
        )}
      </Modal>
    </div>
  )
}
