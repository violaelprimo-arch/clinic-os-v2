'use client'

import { usePrescriptionBranches } from '@/hooks/usePrescriptionBranches'
import { prescriptionClinicDetails } from '@/lib/prescription-clinic'
import React, { useState, useEffect, useRef, useMemo } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { PatientLiveTurn } from '@/components/clinic/PatientLiveTurn'
import { BookingModal } from '@/components/clinic/BookingModal'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'
import { useLanguage } from '@/context/LanguageContext'
import { LanguageToggle } from '@/components/common/LanguageToggle'
import { A4Prescription } from '@/components/clinic/A4Prescription'
import { InvoiceView, InvoiceData } from '@/components/clinic/InvoiceView'
import { VisitDetailsModal } from '@/components/clinic/VisitDetailsModal'
import { downloadElementAsPdf } from '@/lib/pdfGenerator'
import { toast } from 'sonner'
import { motion, AnimatePresence } from 'framer-motion'
import { ClinicLocationMap } from '@/components/clinic/ClinicLocationMap'
import { ClinicLogo } from '@/components/clinic/ClinicLogo'
import { NotificationCenter } from '@/components/clinic/NotificationCenter'
import { resolveAppointmentFinancials } from '@/lib/financial-reporting'
import { CalendarCheck, FileText, Receipt, ClipboardList, Phone, Hourglass, MessageCircle, LogOut, Pill, CheckCircle2, AlertCircle, X, Download, Calendar, Building2, Stethoscope, Plus, Loader2, Eye, ShieldCheck, ExternalLink, MapPin, Navigation, Compass, ChevronLeft, Trash2, Clock, Activity, CreditCard, LayoutDashboard, Search, Filter, User, ArrowRight, TrendingUp, Sparkles, Heart } from 'lucide-react'
import { doctorDisplayName } from '@/lib/utils'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { LatchedModal, ModalHeader } from '@/components/ui/modal'

type TabType = 'overview' | 'appointments' | 'visits' | 'prescriptions' | 'invoices' | 'medical' | 'location'

export default function PatientDashboardPage() {
  const router = useRouter()
  const params = useParams()
  const slug = (params?.slug as string) || 'zizo'
  const { isRtl, dir, tDynamic } = useLanguage()
  const currency = isRtl ? 'ج.م' : 'EGP'
  const prescriptionBranches = usePrescriptionBranches(slug)

  // Patient session state
  const [patient, setPatient] = useState<{
    phone: string
    name: string
    clinic_id: string
    age?: string
    patientCode?: string
  } | null>(null)

  const [clinic, setClinic] = useState<any>(null)
  const canBook = !clinic || isClinicFeatureEnabled(clinic, 'onlineBooking')
  // Tabs the platform owner can hide in the patient portal.
  const tabFeature: Record<string, string> = {
    visits: 'portalVisits', prescriptions: 'portalPrescriptions', invoices: 'portalInvoices', medical: 'portalMedical', location: 'portalMap',
  }
  const tabOpen = (id: string) => !clinic || !tabFeature[id] || isClinicFeatureEnabled(clinic, tabFeature[id])
  const [appointments, setAppointments] = useState<any[]>([])
  const [prescriptions, setPrescriptions] = useState<any[]>([])
  const [loading, setLoading] = useState<boolean>(true)

  // Active Tab
  const [activeTab, setActiveTab] = useState<TabType>('overview')
  const [selectedBranchForMap, setSelectedBranchForMap] = useState<string | undefined>(undefined)

  // Modals state
  const [liveTurnOpen, setLiveTurnOpen] = useState<boolean>(false)
  const [selectedApptForLive, setSelectedApptForLive] = useState<any | null>(null)
  const [bookingModalOpen, setBookingModalOpen] = useState<boolean>(false)
  const [selectedRx, setSelectedRx] = useState<any | null>(null)
  const [selectedInvoice, setSelectedInvoice] = useState<InvoiceData | null>(null)
  const [selectedVisitForDetails, setSelectedVisitForDetails] = useState<any | null>(null)
  const [cancellingId, setCancellingId] = useState<string | null>(null)
  const [isDownloadingPdf, setIsDownloadingPdf] = useState<boolean>(false)

  // Filter state for visits
  const [visitDateFilter, setVisitDateFilter] = useState<string>('')
  const [visitSearchTerm, setVisitSearchTerm] = useState<string>('')

  const rxSheetRef = useRef<HTMLDivElement>(null)

  // 1. Authenticate Patient & Load Clinic
  useEffect(() => {
    let authData: any = null
    try {
      const raw = localStorage.getItem('patient_auth')
      if (raw) authData = JSON.parse(raw)
    } catch (e) {
      console.warn('Error reading patient_auth:', e)
    }

    if (!authData || !authData.phone) {
      router.push(`/clinic/${slug}/patient/login`)
      return
    }

    setPatient(authData)
    // Only read the public clinic profile: private Firestore documents carry
    // account hashes and are intentionally inaccessible from patient browsers.
    let cancelled = false
    const loadClinicProfile = async () => {
      try {
        const response = await fetch(`/api/clinic/${encodeURIComponent(slug)}/settings`, {
          cache: 'no-store',
        })
        const result = await response.json().catch(() => ({}))
        if (!cancelled && response.ok && result.clinic) setClinic(result.clinic)
      } catch (err) {
        console.warn('Could not load clinic information:', err)
      }
    }
    void loadClinicProfile()
    return () => { cancelled = true }
  }, [slug, router])

  // 2. Load the patient's own file through the server. Patient browsers have
  // no Firestore access (rules allow clinic staff only); the HttpOnly
  // patient_session cookie scopes this to one clinic and one patient.
  useEffect(() => {
    if (!patient?.phone) return
    let cancelled = false

    const loadRecords = async () => {
      try {
        const res = await fetch(`/api/patient/file?slug=${encodeURIComponent(slug)}`, {
          cache: 'no-store',
          credentials: 'same-origin',
        })
        if (res.status === 401) {
          try { localStorage.removeItem('patient_auth') } catch {}
          if (!cancelled) router.push(`/clinic/${slug}/patient/login`)
          return
        }
        const data = await res.json().catch(() => ({}))
        if (cancelled || !res.ok || !data.success) return
        setAppointments(Array.isArray(data.appointments) ? data.appointments : [])
        setPrescriptions(Array.isArray(data.prescriptions) ? data.prescriptions : [])
      } catch (err) {
        console.error('Error loading patient records:', err)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void loadRecords()
    // Keep queue status fresh while the page is open.
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadRecords()
    }, 20_000)

    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [patient?.phone, slug, router])

  // Logout Handler
  const handleLogout = () => {
    localStorage.removeItem('patient_auth')
    void fetch('/api/patient/code-login', { method: 'DELETE', credentials: 'same-origin' }).catch(() => {})
    toast.success((isRtl ? 'تم تسجيل الخروج بنجاح' : 'Signed out successfully'))
    router.push(`/clinic/${slug}/patient/login`)
  }

  // Cancel Appointment Handler
  const handleCancelAppointment = async (apptId: string) => {
    if (!(await confirmDialog({ title: (isRtl ? 'هل أنت متأكد من رغبتك في إلغاء هذا الحجز؟' : 'Are you sure you want to cancel this booking?'), tone: 'danger', confirmLabel: isRtl ? 'أيوه، كمّل' : 'Yes, continue' }))) return
    setCancellingId(apptId)
    try {
      const res = await fetch('/api/patient/appointments/cancel', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentId: apptId, slug }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'CANCELLATION_FAILED')
      }
      toast.success((isRtl ? 'تم إلغاء الموعد بنجاح' : 'Appointment cancelled successfully'))
      setAppointments((prev) =>
        prev.map((a) => (a.id === apptId ? { ...a, ...(data.appointment || {}), status: 'cancelled' } : a))
      )
    } catch (e) {
      console.error('Error cancelling appointment:', e)
      toast.error((isRtl ? 'تعذر إلغاء الحجز، يرجى التواصل مع إدارة العيادة' : 'Unable to cancel the booking. Please contact the clinic.'))
    } finally {
      setCancellingId(null)
    }
  }

  // Download Prescription as PDF
  const handleDownloadRx = async () => {
    if (!rxSheetRef.current || !selectedRx) return
    setIsDownloadingPdf(true)
    try {
      await downloadElementAsPdf(
        rxSheetRef.current,
        `Rx_${selectedRx.patientName || patient?.name || 'patient'}_${selectedRx.date || 'visit'}.pdf`,
        { format: 'a4', orientation: 'portrait' }
      )
      toast.success((isRtl ? 'تم تحميل الروشتة الطبية بصيغة PDF بنجاح' : 'Prescription downloaded as PDF'))
    } catch (e) {
      console.error(e)
      toast.error((isRtl ? 'تعذر تحميل الروشتة بصيغة PDF' : 'Unable to download the prescription as PDF'))
    } finally {
      setIsDownloadingPdf(false)
    }
  }

  // Computed data
  const upcomingAppointments = useMemo(
    () => appointments.filter((a) => a.status !== 'completed' && a.status !== 'cancelled'),
    [appointments]
  )

  const completedVisits = useMemo(
    () => appointments.filter((a) => a.status === 'completed' || a.diagnosis || a.doctorInstructions),
    [appointments]
  )

  const invoiceAppointments = useMemo(
    () => appointments.filter((a) => a.status !== 'cancelled'),
    [appointments]
  )

  // Filtered visits
  const filteredVisits = useMemo(() => {
    return completedVisits.filter((v) => {
      const matchDate = !visitDateFilter || v.date?.includes(visitDateFilter)
      const term = visitSearchTerm.trim().toLowerCase()
      const matchSearch =
        !term ||
        v.serviceName?.toLowerCase().includes(term) ||
        v.doctorName?.toLowerCase().includes(term) ||
        v.branchName?.toLowerCase().includes(term) ||
        v.diagnosis?.toLowerCase().includes(term)
      return matchDate && matchSearch
    })
  }, [completedVisits, visitDateFilter, visitSearchTerm])

  // Invoices summary metrics
  const financialMetrics = useMemo(() => {
    let totalBilled = 0
    let totalPaid = 0
    let totalPending = 0

    invoiceAppointments.forEach((appt) => {
      if (appt.status === 'cancelled' || appt.status === 'rejected') return
      const fin = resolveAppointmentFinancials(appt)
      totalBilled += fin.netPrice
      totalPaid += fin.paidAmt
      totalPending += fin.dueAmt
    })

    return { totalBilled, totalPaid, totalPending }
  }, [invoiceAppointments])

  // Helper to open invoice modal
  const handleOpenInvoiceModal = (appt: any) => {
    const fin = resolveAppointmentFinancials(appt)
    const isPaid = fin.effectivePaymentStatus === 'paid'
    const invData: InvoiceData = {
      invoiceNumber: appt.invoiceNumber || `INV-${appt.id.slice(0, 8).toUpperCase()}`,
      clinicName: clinic?.clinicName || 'العيادة الطبية',
      doctorName: appt.doctorName || clinic?.doctorName,
      branchName: appt.branchName,
      clinicAddress: clinic?.clinicAddress,
      clinicPhone: clinic?.clinicPhone,
      patientName: appt.patientName || patient?.name || 'المريض',
      patientPhone: appt.phone || patient?.phone || '',
      date: appt.date || new Date().toISOString().split('T')[0],
      serviceName: appt.serviceName || 'كشف طبي',
      servicePrice: fin.grossPrice,
      discount: fin.discount,
      netTotal: fin.netPrice,
      paymentMethod: appt.paymentMethod || 'cash',
      paymentStatus: (isPaid ? 'paid' : 'pending') as any,
      appointmentId: appt.id,
      queueNumber: appt.queue_number
    }
    setSelectedInvoice(invData)
  }

  if (loading) {
    return (
      <div dir={dir} className="min-h-screen bg-slate-50 dark:bg-[#050d1a] flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-9 h-9 animate-spin text-sky-600" />
          <span className="text-sm font-bold text-slate-600 dark:text-slate-300">
            {isRtl ? 'جاري تحميل لوحة تحكم المريض...' : 'Loading patient dashboard...'}
          </span>
        </div>
      </div>
    )
  }

  const patientName = patient?.name || (isRtl ? 'المريض' : 'Patient')
  const patientPhone = patient?.phone || ''
  const patientAge = patient?.age || appointments[0]?.age || ''
  const nextAppt = upcomingAppointments[0]
  const lastVisit = completedVisits[0]
  const lastRx = prescriptions[0]

  // Nav Items config
  const allTabs = [
    { id: 'overview', label: (isRtl ? 'لوحة التحكم' : 'Dashboard'), Icon: LayoutDashboard },
    { id: 'appointments', label: (isRtl ? 'المواعيد' : 'Appointments'), Icon: CalendarCheck, count: upcomingAppointments.length },
    { id: 'visits', label: (isRtl ? 'سجل الزيارات' : 'Visit History'), Icon: Stethoscope, count: completedVisits.length },
    { id: 'prescriptions', label: (isRtl ? 'الروشتات' : 'Prescriptions'), Icon: FileText, count: prescriptions.length },
    { id: 'invoices', label: (isRtl ? 'الفواتير' : 'Invoices'), Icon: Receipt, count: invoiceAppointments.length },
    { id: 'medical', label: (isRtl ? 'الملف الطبي' : 'Medical Profile'), Icon: ClipboardList },
    { id: 'location', label: (isRtl ? 'الخريطة والفروع' : 'Map & Branches'), Icon: MapPin }
  ]
  const navTabs = allTabs.filter((tab) => tabOpen(tab.id))

  return (
    <div dir={dir} className="min-h-screen bg-[#f8fbff] dark:bg-[#050d1a] text-slate-900 dark:text-white antialiased transition-colors">
      {/* Top Mobile & Desktop Navigation Header */}
      <header className="sticky top-0 z-30 bg-white/80 dark:bg-[#081526]/80 backdrop-blur-md border-b border-sky-100 dark:border-slate-800 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href={`/clinic/${slug}`} className="flex items-center shrink-0" dir="ltr">
              <ClinicLogo size="md" variant="auto" />
            </Link>
            <div className="hidden sm:block border-s border-slate-200 dark:border-slate-700 ps-3 ms-1">
              <h1 className="text-sm font-black text-slate-900 dark:text-white leading-tight">
                {clinic?.clinicName || (isRtl ? 'بوابة المريض الذكية' : 'Smart Patient Portal')}
              </h1>
              <p className="text-[0.6875rem] text-slate-500 dark:text-slate-400 font-medium">
                {clinic?.doctorName ? doctorDisplayName(clinic.doctorName, isRtl) : (isRtl ? 'لوحة تحكم المريض الرسمية' : 'Official Patient Dashboard')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* WhatsApp Support button */}
            <a
              href={clinic?.clinicPhone ? `https://wa.me/20${clinic.clinicPhone.replace(/^0+/, '')}` : 'https://wa.me/201551007018'}
              target="_blank"
              rel="noreferrer"
              className="h-9 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 text-xs font-bold flex items-center gap-1.5 hover:bg-emerald-100 transition-colors"
              title={(isRtl ? 'تواصل واتساب مع العيادة' : 'Contact the clinic on WhatsApp')}
            >
              <MessageCircle className="w-4 h-4" />
              <span className="hidden md:inline">{isRtl ? 'محادثة العيادة' : 'Chat with Clinic'}</span>
            </a>

            <LanguageToggle variant="icon" />

            {/* Notifications */}
            {patientPhone && (
              <NotificationCenter
                recipientTarget={patientPhone}
                recipientLabel={patientName}
                recipientType="patient"
              />
            )}

            {/* Logout button */}
            <button
              onClick={handleLogout}
              className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-900/50 border border-rose-200 dark:border-rose-800 flex items-center justify-center transition-colors cursor-pointer"
              title={(isRtl ? 'تسجيل الخروج' : 'Sign out')}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Responsive Dashboard Container (max-w-7xl) */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-28 lg:pb-12">
        <div className="lg:grid lg:grid-cols-12 lg:gap-8 lg:items-start">
          
          {/* ============================================================ */}
          {/* SIDEBAR COLUMN (lg:col-span-4 xl:col-span-3) */}
          {/* ============================================================ */}
          <aside className="lg:col-span-4 xl:col-span-3 space-y-5 mb-6 lg:mb-0">
            {/* Patient Profile Card */}
            <div className="bg-white dark:bg-[#081526] rounded-3xl p-5 shadow-sm border border-sky-100 dark:border-slate-800 space-y-4">
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 shrink-0 rounded-full bg-sky-100 dark:bg-sky-950/70 border-2 border-sky-500 flex items-center justify-center text-2xl font-black text-sky-600 dark:text-sky-400">
                  {patientName.charAt(0) || 'م'}
                </div>

                {/* Patient Name and Info */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h2 className="font-black text-slate-900 dark:text-white text-base truncate">
                      {patientName}
                    </h2>
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 text-[0.625rem] font-extrabold border border-emerald-200 dark:border-emerald-800 shrink-0 flex items-center gap-0.5">
                      <ShieldCheck className="w-3 h-3" />
                      <span>{isRtl ? 'موثق' : 'Verified'}</span>
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-1 font-mono" dir="ltr">
                    <Phone className="w-3 h-3 text-sky-500 shrink-0" />
                    <span>{patientPhone}</span>
                  </p>
                  {patient?.patientCode && (
                    <span className="inline-flex items-center gap-1 mt-1 me-1 text-[0.6875rem] font-black text-[#087CF4] bg-[#087CF4]/10 px-2 py-0.5 rounded-md">
                      <span>{isRtl ? 'كود المريض' : 'Patient code'}</span>
                      <span className="font-mono tabular-nums" dir="ltr">{patient.patientCode}</span>
                    </span>
                  )}
                  {patientAge && (
                    <span className="inline-block mt-1 text-[0.6875rem] text-slate-600 dark:text-slate-300 font-bold bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                      {patientAge} {isRtl ? 'سنة' : 'years'}
                    </span>
                  )}
                </div>
              </div>

              {/* Action buttons inside Profile Card */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-end text-xs">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="text-slate-500 dark:text-slate-400 font-bold hover:text-rose-500 cursor-pointer"
                >
                  {isRtl ? 'تبديل الحساب' : 'Switch account'}
                </button>
              </div>
            </div>

            {/* Desktop Navigation Menu (hidden on mobile, shown on lg+) */}
            <nav className="hidden lg:block bg-white dark:bg-[#081526] rounded-3xl p-3 shadow-sm border border-sky-100 dark:border-slate-800 space-y-1">
              {navTabs.map(({ id, label, Icon, count }) => {
                const active = activeTab === id
                return (
                  <button
                    key={id}
                    onClick={() => setActiveTab(id as TabType)}
                    className={`w-full py-3 px-4 rounded-2xl text-xs flex items-center justify-between transition-all cursor-pointer font-bold ${
                      active
                        ? 'bg-sky-50 dark:bg-sky-950/70 text-sky-600 dark:text-sky-300 font-black shadow-xs border-r-4 border-sky-600'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Icon className={`w-4 h-4 ${active ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'}`} />
                      <span>{label}</span>
                    </div>
                    {typeof count === 'number' && count > 0 && (
                      <span className={`px-2 py-0.5 rounded-full text-[0.625rem] font-black font-mono ${
                        active
                          ? 'bg-sky-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}>
                        {count}
                      </span>
                    )}
                  </button>
                )
              })}
            </nav>

            {/* Quick Action Button in Sidebar */}
            <div className="space-y-2">
              {canBook && (
                <button
                  type="button"
                  onClick={() => setBookingModalOpen(true)}
                  className="w-full py-4 rounded-2xl bg-[#087CF4] hover:bg-[#0769D1] text-white font-black text-sm shadow-lg shadow-[#087CF4]/20 motion-press transition-all cursor-pointer flex items-center justify-center gap-2"
                >
                  <Plus className="w-5 h-5" />
                  <span>{isRtl ? 'احجز موعدك الآن' : 'Book an appointment now'}</span>
                </button>
              )}

              {/* Clinic Fast Info Card */}
              <div className="bg-sky-50/60 dark:bg-sky-950/30 rounded-2xl p-4 border border-sky-100 dark:border-sky-800/50 space-y-2 text-xs">
                <div className="flex items-center gap-2 text-sky-700 dark:text-sky-300 font-extrabold">
                  <Building2 className="w-4 h-4" />
                  <span>{isRtl ? 'معلومات العيادة' : 'Clinic Information'}</span>
                </div>
                <p className="text-[0.6875rem] text-slate-600 dark:text-slate-300 font-medium">
                  {clinic?.clinicAddress || (isRtl ? 'العنوان متاح عبر صفحة الخريطة والفروع' : 'The address is available on the Map & Branches page')}
                </p>
                <button
                  type="button"
                  hidden={!tabOpen('location')}
                  onClick={() => setActiveTab('location')}
                  className="text-[0.6875rem] font-bold text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-1"
                >
                  <MapPin className="w-3 h-3" />
                  <span>{isRtl ? 'عرض الفروع ومواعيد العمل' : 'View branches & working hours'}</span>
                </button>
              </div>
            </div>
          </aside>

          {/* ============================================================ */}
          {/* MAIN CONTENT WORKSPACE (lg:col-span-8 xl:col-span-9) */}
          {/* ============================================================ */}
          <div className="lg:col-span-8 xl:col-span-9 space-y-6">
            
            {/* Mobile Navigation Tabs (Horizontal Scrollable Pills for <lg) */}
            <div className="lg:hidden bg-white dark:bg-[#081526] p-2 rounded-2xl shadow-sm border border-sky-100 dark:border-slate-800 overflow-x-auto no-scrollbar flex items-center gap-1.5">
              {navTabs.map(({ id, label, Icon, count }) => {
                const active = activeTab === id
                return (
                  <button
                    key={id}
                    onClick={() => setActiveTab(id as TabType)}
                    className={`shrink-0 py-2 px-3 rounded-xl text-xs flex items-center gap-1.5 transition-all cursor-pointer font-bold ${
                      active
                        ? 'bg-sky-50 dark:bg-sky-950/70 text-sky-600 dark:text-sky-300 font-black shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                    {typeof count === 'number' && count > 0 && (
                      <span className={`px-1.5 py-0.2 rounded-full text-[0.5625rem] font-mono ${
                        active ? 'bg-sky-600 text-white font-black' : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                      }`}>
                        {count}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>

            {/* Top Metric Cards / Summary Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
              <div className="bg-white dark:bg-[#081526] p-4 rounded-3xl border border-sky-100 dark:border-slate-800 shadow-sm flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-sky-100 dark:bg-sky-950/70 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                  <CalendarCheck className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white font-mono block leading-none">
                    {upcomingAppointments.length}
                  </span>
                  <span className="text-[0.625rem] sm:text-[0.6875rem] text-slate-500 dark:text-slate-400 font-bold">
                    {isRtl ? 'مواعيد قادمة' : 'Upcoming appointments'}
                  </span>
                </div>
              </div>

              <div className="bg-white dark:bg-[#081526] p-4 rounded-3xl border border-sky-100 dark:border-slate-800 shadow-sm flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-indigo-100 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <Stethoscope className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white font-mono block leading-none">
                    {completedVisits.length}
                  </span>
                  <span className="text-[0.625rem] sm:text-[0.6875rem] text-slate-500 dark:text-slate-400 font-bold">
                    {isRtl ? 'زيارات مسجلة' : 'Recorded visits'}
                  </span>
                </div>
              </div>

              <div className="bg-white dark:bg-[#081526] p-4 rounded-3xl border border-sky-100 dark:border-slate-800 shadow-sm flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white font-mono block leading-none">
                    {prescriptions.length}
                  </span>
                  <span className="text-[0.625rem] sm:text-[0.6875rem] text-slate-500 dark:text-slate-400 font-bold">
                    {isRtl ? 'روشتات معتمدة' : 'Issued prescriptions'}
                  </span>
                </div>
              </div>

              <div className="bg-white dark:bg-[#081526] p-4 rounded-3xl border border-sky-100 dark:border-slate-800 shadow-sm flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-100 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <Receipt className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-base sm:text-lg font-black text-slate-900 dark:text-white font-mono block leading-none truncate">
                    {financialMetrics.totalPaid} {currency}
                  </span>
                  <span className="text-[0.625rem] sm:text-[0.6875rem] text-slate-500 dark:text-slate-400 font-bold">
                    {isRtl ? 'إجمالي المسدد' : 'Total paid'}
                  </span>
                </div>
              </div>
            </div>

            {/* Next Upcoming Appointment & Live Queue Banner */}
            {nextAppt ? (
              <div className="p-5 sm:p-6 rounded-3xl bg-gradient-to-b from-[#0B1E45] to-[#06132E] text-white ring-1 ring-white/5 shadow-lg space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 backdrop-blur-sm text-white text-xs font-black">
                      <Hourglass className="w-3.5 h-3.5 animate-spin" />
                      <span>{isRtl ? 'موعدك القادم بالعيادة' : 'Your next clinic appointment'}</span>
                    </span>
                    <h3 className="text-base sm:text-lg font-black">
                      {tDynamic(nextAppt.serviceName) || (isRtl ? 'كشف طبي' : 'Medical Consultation')} {nextAppt.isUrgent && (isRtl ? '• مستعجل' : '• Urgent')}
                    </h3>
                    <p className="text-xs text-sky-100 flex items-center gap-2">
                      <Calendar className="w-3.5 h-3.5" />
                      <span>{nextAppt.date} {nextAppt.time ? `• ${nextAppt.time}` : ''}</span>
                      <span>•</span>
                      <Building2 className="w-3.5 h-3.5" />
                      <span>{tDynamic(nextAppt.branchName) || (isRtl ? 'الفرع الرئيسي' : 'Main Branch')}</span>
                    </p>
                  </div>

                  <div className="flex flex-col sm:items-end gap-1 shrink-0">
                    <div className="text-start sm:text-end">
                      <span className="text-[0.6875rem] text-sky-200 block">{isRtl ? 'رقم الدور' : 'Queue No.'}</span>
                      <span className="text-2xl font-black font-mono">
                        #{nextAppt.queue_number || '—'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t border-white/15 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedApptForLive(nextAppt)
                      setLiveTurnOpen(true)
                    }}
                    className="flex-1 min-w-[200px] py-2.5 px-4 rounded-xl bg-white text-sky-800 hover:bg-sky-50 font-black text-xs shadow-sm flex items-center justify-center gap-2 cursor-pointer transition-all"
                  >
                    <Hourglass className="w-4 h-4 text-sky-600" />
                    <span>{isRtl ? 'متابعة الدور وتتبع الانتظار اللحظي' : 'Track your live turn & wait time'}</span>
                  </button>

                  <button
                    type="button"
                    hidden={!tabOpen('location')}
                    onClick={() => {
                      setSelectedBranchForMap(nextAppt.branchName || 'الفرع الرئيسي')
                      setActiveTab('location')
                    }}
                    className="py-2.5 px-4 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>{isRtl ? 'خريطة الفرع' : 'Branch map'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={cancellingId === nextAppt.id}
                    onClick={() => handleCancelAppointment(nextAppt.id)}
                    className="py-2.5 px-3 rounded-xl bg-rose-500/20 hover:bg-rose-500/40 text-rose-100 font-bold text-xs transition-all cursor-pointer disabled:opacity-50"
                  >
                    {cancellingId === nextAppt.id ? (isRtl ? 'جاري الإلغاء...' : 'Cancelling...') : (isRtl ? 'إلغاء الحجز' : 'Cancel booking')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-6 rounded-3xl bg-gradient-to-b from-[#0B1E45] to-[#06132E] text-white shadow-xl flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-4 text-center sm:text-start">
                  <div className="w-14 h-14 rounded-2xl bg-white/15 backdrop-blur-md text-cyan-200 flex items-center justify-center shrink-0">
                    <Calendar className="w-7 h-7" />
                  </div>
                  <div>
                    <h3 className="font-black text-white text-base sm:text-lg">
                      {isRtl ? `أهلاً بك${patientName ? `، ${patientName}` : ''} — احجز موعدك القادم بسهولة` : `Welcome${patientName ? `, ${patientName}` : ''}. Book your next visit easily`}
                    </h3>
                    <p className="text-xs sm:text-sm text-sky-100/85 mt-0.5">
                      {isRtl ? 'يمكنك حجز كشف بالعيادة أو تحاليل بالمعمل ومتابعة دورك لحظة بلحظة' : 'Book a clinic visit or lab tests and follow your turn live'}
                    </p>
                  </div>
                </div>
                {canBook && (
                  <button
                    type="button"
                    onClick={() => setBookingModalOpen(true)}
                    className="w-full sm:w-auto px-6 py-3.5 rounded-2xl bg-white text-[#082544] hover:bg-sky-50 font-black text-sm shadow-lg transition-all cursor-pointer flex items-center justify-center gap-2 shrink-0"
                  >
                    <Plus className="w-4 h-4 text-[#087BFF]" />
                    <span>{isRtl ? 'احجز موعدك الآن' : 'Book an appointment now'}</span>
                  </button>
                )}
              </div>
            )}

            {/* TAB CONTENTS */}
            <div className="space-y-6">

              {/* TAB: OVERVIEW */}
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  {/* Large Senior-Friendly Quick Action Bento Tiles */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      ...(canBook ? [{ key: 'book', onClick: () => setBookingModalOpen(true), icon: Plus, tone: 'bg-[#087CF4] text-white', title: isRtl ? 'حجز جديد' : 'New booking', sub: isRtl ? 'كشف أو تحاليل' : 'Visit or lab tests', primary: true }] : []),
                      ...(tabOpen('prescriptions') ? [{ key: 'rx', onClick: () => setActiveTab('prescriptions'), icon: FileText, tone: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400', title: isRtl ? 'الروشتات والنتائج' : 'Prescriptions & results', sub: isRtl ? `${prescriptions.length} روشتة مسجلة` : `${prescriptions.length} on file` }] : []),
                      ...(tabOpen('visits') ? [{ key: 'visits', onClick: () => setActiveTab('visits'), icon: Stethoscope, tone: 'bg-[#02CFF3]/12 text-[#0789B0] dark:text-[#77E7FF]', title: isRtl ? 'الزيارات السابقة' : 'Past visits', sub: isRtl ? `${completedVisits.length} زيارة مكتملة` : `${completedVisits.length} completed` }] : []),
                      ...(tabOpen('invoices') ? [{ key: 'invoices', onClick: () => setActiveTab('invoices'), icon: Receipt, tone: 'bg-slate-500/10 text-slate-700 dark:text-slate-300', title: isRtl ? 'الفواتير والمدفوعات' : 'Invoices & payments', sub: isRtl ? 'سجل المدفوعات' : 'Payment history' }] : []),
                    ].map(({ key, onClick, icon: TileIcon, tone, title, sub, primary }) => (
                      <button
                        key={key}
                        type="button"
                        onClick={onClick}
                        className={`motion-press group flex min-h-[132px] flex-col justify-between gap-3 rounded-3xl border p-4 text-start transition-colors cursor-pointer ${
                          primary
                            ? 'border-transparent bg-gradient-to-b from-[#0B1E45] to-[#06132E] text-white shadow-lg shadow-[#061A38]/20'
                            : 'border-slate-200/80 bg-white hover:border-[#087CF4]/40 dark:border-slate-800 dark:bg-[#081526]'
                        }`}
                      >
                        <span className={`grid size-11 place-items-center rounded-2xl ${tone}`}>
                          <TileIcon className="size-5" />
                        </span>
                        <span>
                          <span className={`block text-sm font-black ${primary ? 'text-white' : 'text-slate-900 dark:text-white'}`}>{title}</span>
                          <span className={`mt-0.5 block text-[0.6875rem] ${primary ? 'text-white/60' : 'text-muted-foreground'}`}>{sub}</span>
                        </span>
                      </button>
                    ))}
                  </div>

                  {/* Two columns: Recent Visits & Recent Prescriptions */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Recent Visit Preview */}
                    <div hidden={!tabOpen('visits')} className="bg-white dark:bg-[#081526] rounded-3xl p-5 border border-sky-100 dark:border-slate-800 shadow-sm space-y-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 font-black text-slate-900 dark:text-white text-sm">
                          <Stethoscope className="w-4 h-4 text-sky-600" />
                          <span>{isRtl ? 'آخر زيارة للعيادة' : 'Last clinic visit'}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('visits')}
                          className="text-xs font-bold text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-0.5"
                        >
                          <span>{isRtl ? 'كل الزيارات' : 'All visits'} ({completedVisits.length})</span>
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {lastVisit ? (
                        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-700/60 space-y-3">
                          <div className="flex items-start justify-between">
                            <div>
                              <span className="text-xs font-black text-slate-900 dark:text-white block">
                                {tDynamic(lastVisit.serviceName) || (isRtl ? 'كشف طبي' : 'Medical Consultation')}
                              </span>
                              <span className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                                {lastVisit.date} • {(lastVisit.doctorName || clinic?.doctorName) ? doctorDisplayName(lastVisit.doctorName || clinic?.doctorName, isRtl) : (isRtl ? 'طبيب العيادة' : 'Clinic doctor')}
                              </span>
                            </div>
                            <span className="px-2.5 py-0.5 rounded-full text-[0.625rem] font-black bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                              {isRtl ? 'تم الكشف' : 'Completed'}
                            </span>
                          </div>

                          {lastVisit.diagnosis && (
                            <div className="p-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-xs">
                              <span className="text-[0.625rem] text-slate-400 font-bold block">{isRtl ? 'التشخيص:' : 'Diagnosis:'}</span>
                              <span className="font-bold text-slate-800 dark:text-slate-200">{lastVisit.diagnosis}</span>
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => setSelectedVisitForDetails(lastVisit)}
                            className="w-full py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-sky-600 dark:text-sky-400 border border-sky-200 dark:border-slate-700 font-bold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>{isRtl ? 'عرض تفاصيل الزيارة والتوصيات' : 'View visit details & recommendations'}</span>
                          </button>
                        </div>
                      ) : (
                        <div className="p-6 text-center text-slate-400 text-xs space-y-2">
                          <Stethoscope className="w-8 h-8 mx-auto opacity-30" />
                          <p>{isRtl ? 'لا توجد زيارات سابقة مسجلة حتى الآن' : 'No previous visits recorded yet'}</p>
                        </div>
                      )}
                    </div>

                    {/* Recent Prescription Preview */}
                    <div hidden={!tabOpen('prescriptions')} className="bg-white dark:bg-[#081526] rounded-3xl p-5 border border-sky-100 dark:border-slate-800 shadow-sm space-y-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 font-black text-slate-900 dark:text-white text-sm">
                          <FileText className="w-4 h-4 text-emerald-600" />
                          <span>{isRtl ? 'آخر روشتة معتمدة' : 'Latest prescription'}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('prescriptions')}
                          className="text-xs font-bold text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-0.5"
                        >
                          <span>{isRtl ? 'كل الروشتات' : 'All prescriptions'} ({prescriptions.length})</span>
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {lastRx ? (
                        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-700/60 space-y-3">
                          <div className="flex items-start justify-between">
                            <div>
                              <span className="text-xs font-black text-slate-900 dark:text-white block">
                                {isRtl ? `روشتة علاجية (${lastRx.drugs?.length || 0} أدوية)` : `Prescription (${lastRx.drugs?.length || 0} medications)`}
                              </span>
                              <span className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                                {lastRx.date} • {lastRx.doctorName ? doctorDisplayName(lastRx.doctorName, isRtl) : clinic?.doctorName ? doctorDisplayName(clinic.doctorName, isRtl) : (isRtl ? 'الطبيب المعالج' : 'Treating physician')}
                              </span>
                            </div>
                            <div className="w-8 h-8 rounded-xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                              <Pill className="w-4 h-4" />
                            </div>
                          </div>

                          {lastRx.drugs && lastRx.drugs.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {lastRx.drugs.slice(0, 3).map((d: any, idx: number) => (
                                <span
                                  key={idx}
                                  className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[0.625rem] font-bold text-slate-700 dark:text-slate-300"
                                >
                                  {d.name || d}
                                </span>
                              ))}
                              {lastRx.drugs.length > 3 && (
                                <span className="text-[0.625rem] text-slate-400 font-bold self-center">
                                  +{lastRx.drugs.length - 3} {isRtl ? 'المزيد' : 'more'}
                                </span>
                              )}
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => setSelectedRx(lastRx)}
                            className="w-full py-2 rounded-xl bg-[#087CF4] hover:bg-[#0769D1] text-white font-bold text-xs shadow-xs hover:opacity-95 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{isRtl ? 'عرض وتحميل الروشتة PDF' : 'View & download prescription PDF'}</span>
                          </button>
                        </div>
                      ) : (
                        <div className="p-6 text-center text-slate-400 text-xs space-y-2">
                          <FileText className="w-8 h-8 mx-auto opacity-30" />
                          <p>{isRtl ? 'لا توجد روشتات صادرة حتى الآن' : 'No prescriptions issued yet'}</p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Financial Overview Card */}
                  <div hidden={!tabOpen('invoices')} className="bg-white dark:bg-[#081526] rounded-3xl p-5 border border-sky-100 dark:border-slate-800 shadow-sm space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 font-black text-slate-900 dark:text-white text-sm">
                        <Receipt className="w-4 h-4 text-sky-600" />
                        <span>{isRtl ? 'الملخص المالي والفواتير' : 'Billing summary & invoices'}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('invoices')}
                        className="text-xs font-bold text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-0.5"
                      >
                        <span>{isRtl ? 'عرض جدول الفواتير' : 'View invoices'}</span>
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700/60">
                        <span className="text-[0.6875rem] text-slate-400 block font-bold">{isRtl ? 'إجمالي المطالبات' : 'Total billed'}</span>
                        <span className="text-lg font-black text-slate-900 dark:text-white font-mono mt-1 block">
                          {financialMetrics.totalBilled} {currency}
                        </span>
                      </div>
                      <div className="p-4 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-800/40">
                        <span className="text-[0.6875rem] text-emerald-600 dark:text-emerald-400 block font-bold">{isRtl ? 'المبالغ المسددة' : 'Amount paid'}</span>
                        <span className="text-lg font-black text-emerald-700 dark:text-emerald-300 font-mono mt-1 block">
                          {financialMetrics.totalPaid} {currency}
                        </span>
                      </div>
                      <div className="p-4 rounded-2xl bg-amber-50/60 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-800/40">
                        <span className="text-[0.6875rem] text-amber-600 dark:text-amber-400 block font-bold">{isRtl ? 'بانتظار التأكيد / متبقي' : 'Pending / outstanding'}</span>
                        <span className="text-lg font-black text-amber-700 dark:text-amber-300 font-mono mt-1 block">
                          {financialMetrics.totalPending} {currency}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB: APPOINTMENTS */}
              {activeTab === 'appointments' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-black text-slate-900 dark:text-white text-base">
                        {isRtl ? 'مواعيدي في العيادة' : 'My clinic appointments'}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {isRtl ? 'متابعة قائمة الانتظار، حجز كشف جديد، وإلغاء المواعيد' : 'Follow the queue, book a new consultation, or cancel appointments'}
                      </p>
                    </div>
                    {canBook && (
                      <button
                        type="button"
                        onClick={() => setBookingModalOpen(true)}
                        className="px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>{isRtl ? 'حجز جديد' : 'New booking'}</span>
                      </button>
                    )}
                  </div>

                  {appointments.length === 0 ? (
                    <div className="p-12 text-center bg-white dark:bg-[#081526] rounded-3xl border border-sky-100 dark:border-slate-800 space-y-3">
                      <Calendar className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto" />
                      <h4 className="font-bold text-slate-700 dark:text-slate-200 text-sm">
                        {isRtl ? 'لا توجد مواعيد مسجلة حتى الآن' : 'No appointments yet'}
                      </h4>
                      <p className="text-xs text-slate-400 max-w-sm mx-auto">
                        {isRtl ? 'احجز كشفك الآن بسهولة للاستفادة من المتابعة اللحظية للدور بدون انتظار طويل' : 'Book your consultation now and follow your turn live without a long wait'}
                      </p>
                      {canBook && (
                        <button
                          type="button"
                          onClick={() => setBookingModalOpen(true)}
                          className="px-5 py-2.5 rounded-xl bg-sky-600 text-white font-black text-xs"
                        >
                          {isRtl ? 'احجز كشفك الآن' : 'Book your consultation now'}
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {appointments.map((appt) => {
                        const todayCairo = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())
                        const isToday = appt.date === todayCairo
                        const isFuture = appt.date > todayCairo
                        const isPast = appt.date < todayCairo
                        const isWaiting = appt.status === 'waiting' || !appt.status
                        const isInProgress = appt.status === 'in_progress' && isToday
                        const isCompleted = appt.status === 'completed'
                        const isCancelled = appt.status === 'cancelled'

                        return (
                          <div
                            key={appt.id}
                            className="bg-white dark:bg-[#081526] rounded-3xl p-5 border border-sky-100 dark:border-slate-800 shadow-sm space-y-4 flex flex-col justify-between"
                          >
                            <div className="space-y-3">
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="font-black text-slate-900 dark:text-white text-sm">
                                    {tDynamic(appt.serviceName) || (isRtl ? 'كشف طبي' : 'Medical Consultation')} {appt.isUrgent && <span className="text-rose-600 font-extrabold ms-1">{isRtl ? '(مستعجل)' : '(Urgent)'}</span>}
                                  </div>
                                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                                    <Calendar className="w-3.5 h-3.5 text-sky-500" />
                                    <span>{appt.date} {appt.time ? `• ${appt.time}` : ''}</span>
                                  </div>
                                  <div className="text-[0.6875rem] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                                    <Building2 className="w-3.5 h-3.5 text-slate-400" />
                                    <span>{tDynamic(appt.branchName) || (isRtl ? 'الفرع الرئيسي' : 'Main Branch')}</span>
                                  </div>
                                </div>
                                <div className="text-end shrink-0">
                                  <span className="text-[0.625rem] text-slate-400 block">{isRtl ? 'رقم الدور' : 'Queue No.'}</span>
                                  <span className="text-xl font-black text-sky-600 dark:text-sky-400 font-mono">
                                    #{appt.queue_number || '—'}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                                <span
                                  className={`px-3 py-0.5 rounded-full text-xs font-black border ${
                                    isCompleted
                                      ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                      : isInProgress
                                      ? 'bg-emerald-500 text-white border-emerald-600 animate-pulse'
                                      : isCancelled
                                      ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                                      : 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                  }`}
                                >
                                  {isCompleted
                                    ? (isRtl ? 'تم الكشف' : 'Completed')
                                    : isInProgress
                                    ? (isRtl ? 'دورك الآن!' : 'It\'s your turn!')
                                    : isCancelled
                                    ? (isRtl ? 'ملغي' : 'Cancelled')
                                    : isFuture
                                    ? (isRtl ? `موعد قادم (${appt.date})` : `Upcoming (${appt.date})`)
                                    : (isRtl ? 'في قائمة الانتظار' : 'In the queue')}
                                </span>
                                <span className="text-xs font-mono font-bold text-slate-700 dark:text-slate-300">
                                  {appt.netTotal || appt.servicePrice || 0} {currency}
                                </span>
                              </div>
                            </div>

                            {/* Actions */}
                            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                              {(isWaiting || isInProgress) && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedApptForLive(appt)
                                      setLiveTurnOpen(true)
                                    }}
                                    className="w-full py-2.5 rounded-xl bg-[#087CF4] hover:bg-[#0769D1] text-white font-extrabold text-xs shadow-xs hover:opacity-95 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                                  >
                                    <Hourglass className="w-3.5 h-3.5" />
                                    <span>{isRtl ? 'متابعة الدور وتتبع الانتظار اللحظي' : 'Track your live turn & wait time'}</span>
                                  </button>

                                  <div className="grid grid-cols-2 gap-2">
                                    <button
                                      type="button"
                                      hidden={!tabOpen('location')}
                                      onClick={() => {
                                        setSelectedBranchForMap(appt.branchName || 'الفرع الرئيسي')
                                        setActiveTab('location')
                                      }}
                                      className="py-2 rounded-xl bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 font-bold text-xs transition-colors flex items-center justify-center gap-1 cursor-pointer"
                                    >
                                      <MapPin className="w-3.5 h-3.5" />
                                      <span>{isRtl ? 'الخريطة' : 'Map'}</span>
                                    </button>

                                    <button
                                      type="button"
                                      disabled={cancellingId === appt.id}
                                      onClick={() => handleCancelAppointment(appt.id)}
                                      className="py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 dark:text-rose-300 border border-rose-200 dark:border-rose-800 font-bold text-xs transition-colors flex items-center justify-center cursor-pointer disabled:opacity-50"
                                    >
                                      {cancellingId === appt.id ? (isRtl ? 'جاري الإلغاء...' : 'Cancelling...') : (isRtl ? 'إلغاء الحجز' : 'Cancel booking')}
                                    </button>
                                  </div>
                                </>
                              )}

                              {isCompleted && (
                                <button
                                  type="button"
                                  onClick={() => setSelectedVisitForDetails(appt)}
                                  className="w-full py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-sky-700 dark:text-sky-300 border border-slate-200 dark:border-slate-700 font-bold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>{isRtl ? 'تفاصيل الزيارة والتوصيات' : 'Visit details & recommendations'}</span>
                                </button>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* TAB: VISITS (سجل الزيارات والعيادات) */}
              {activeTab === 'visits' && (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="font-black text-slate-900 dark:text-white text-base">
                        {isRtl ? 'سجل الزيارات الطبية' : 'Medical Visit History'}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {isRtl ? 'تاريخ زياراتك للعيادة والتشخيصات والتوصيات الطبية المتاحة' : 'Your clinic visits, diagnoses, and medical recommendations'}
                      </p>
                    </div>

                    {/* Filter and Search Bar */}
                    <div className="flex items-center gap-2">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={visitSearchTerm}
                          onChange={(e) => setVisitSearchTerm(e.target.value)}
                          placeholder={(isRtl ? 'بحث بالطبيب أو الخدمة...' : 'Search by doctor or service...')}
                          className="w-44 sm:w-52 ps-8 pe-3 py-2 rounded-xl bg-white dark:bg-[#081526] border border-sky-100 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400"
                        />
                      </div>
                      <input
                        type="date"
                        value={visitDateFilter}
                        onChange={(e) => setVisitDateFilter(e.target.value)}
                        className="py-2 px-3 rounded-xl bg-white dark:bg-[#081526] border border-sky-100 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-200"
                      />
                      {(visitDateFilter || visitSearchTerm) && (
                        <button
                          type="button"
                          onClick={() => {
                            setVisitDateFilter('')
                            setVisitSearchTerm('')
                          }}
                          className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 text-xs font-bold hover:text-rose-500"
                          title={(isRtl ? 'مسح الفلتر' : 'Clear filter')}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {filteredVisits.length === 0 ? (
                    <div className="p-12 text-center bg-white dark:bg-[#081526] rounded-3xl border border-sky-100 dark:border-slate-800 space-y-3">
                      <Stethoscope className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto" />
                      <h4 className="font-bold text-slate-700 dark:text-slate-200 text-sm">
                        {completedVisits.length === 0
                          ? (isRtl ? 'لا توجد زيارات سابقة مسجلة' : 'No previous visits recorded')
                          : (isRtl ? 'لا توجد نتائج تطابق معايير البحث' : 'No results match your search')}
                      </h4>
                      <p className="text-xs text-slate-400">
                        {completedVisits.length === 0
                          ? (isRtl ? 'ستظهر هنا كافة تفاصيل زياراتك فور انتهاء الكشف وتسجيل التوصيات.' : 'Your visit details will appear here once the consultation is completed and recommendations are recorded.')
                          : (isRtl ? 'جرب تغيير التاريخ أو عبارة البحث.' : 'Try changing the date or search term.')}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {filteredVisits.map((visit) => {
                        const linkedRx = prescriptions.find(
                          (rx) => rx.appointmentId === visit.id || rx.date === visit.date
                        )
                        return (
                          <div
                            key={visit.id}
                            className="bg-white dark:bg-[#081526] rounded-3xl p-5 border border-sky-100 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-sky-300 transition-colors"
                          >
                            <div className="flex items-start gap-4">
                              <div className="w-11 h-11 rounded-2xl bg-sky-100 dark:bg-sky-950/70 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                                <Stethoscope className="w-5 h-5" />
                              </div>
                              <div className="space-y-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <h4 className="font-black text-slate-900 dark:text-white text-sm">
                                    {tDynamic(visit.serviceName) || (isRtl ? 'كشف طبي' : 'Medical Consultation')}
                                  </h4>
                                  <span className="px-2 py-0.5 rounded-full text-[0.625rem] font-black bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                                    {isRtl ? 'تم الكشف' : 'Completed'}
                                  </span>
                                </div>
                                <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                                  <span>{visit.date} {visit.time ? `• ${visit.time}` : ''}</span>
                                  <span>•</span>
                                  <span>{(visit.doctorName || clinic?.doctorName) ? doctorDisplayName(visit.doctorName || clinic?.doctorName, isRtl) : (isRtl ? 'طبيب العيادة' : 'Clinic doctor')}</span>
                                  <span>•</span>
                                  <span>{tDynamic(visit.branchName) || (isRtl ? 'الفرع الرئيسي' : 'Main Branch')}</span>
                                </p>
                                {visit.diagnosis && (
                                  <p className="text-xs text-slate-700 dark:text-slate-300 font-bold bg-sky-50 dark:bg-sky-950/40 px-2.5 py-1 rounded-lg inline-block">
                                    {isRtl ? 'التشخيص:' : 'Diagnosis:'} {visit.diagnosis}
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 sm:self-center shrink-0">
                              {linkedRx && (
                                <button
                                  type="button"
                                  onClick={() => setSelectedRx(linkedRx)}
                                  className="py-2.5 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                                  title={(isRtl ? 'عرض الروشتة المرتبطة' : 'View linked prescription')}
                                >
                                  <FileText className="w-3.5 h-3.5" />
                                  <span>{isRtl ? 'الروشتة' : 'Prescription'}</span>
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => setSelectedVisitForDetails(visit)}
                                className="py-2.5 px-4 rounded-xl bg-[#087CF4] hover:bg-[#0769D1] text-white font-extrabold text-xs shadow-xs hover:opacity-95 transition-all flex items-center gap-1.5 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>{isRtl ? 'تفاصيل الزيارة' : 'Visit details'}</span>
                              </button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* TAB: PRESCRIPTIONS */}
              {activeTab === 'prescriptions' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-black text-slate-900 dark:text-white text-base">
                        {isRtl ? 'الروشتات الطبية المعتمدة' : 'Issued Medical Prescriptions'}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {isRtl ? 'معاينة وطباعة الروشتات الرسمية بصيغة A4 معتمدة من الطبيب' : 'Preview and print official A4 prescriptions issued by your doctor'}
                      </p>
                    </div>
                  </div>

                  {prescriptions.length === 0 ? (
                    <div className="p-12 text-center bg-white dark:bg-[#081526] rounded-3xl border border-sky-100 dark:border-slate-800 space-y-3">
                      <FileText className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto" />
                      <h4 className="font-bold text-slate-700 dark:text-slate-200 text-sm">
                        {isRtl ? 'لا توجد روشتات صادرة حتى الآن' : 'No prescriptions issued yet'}
                      </h4>
                      <p className="text-xs text-slate-400">
                        {isRtl ? 'ستظهر روشتاتك المعتمدة هنا فور انتهاء الكشف الطبي مع الطبيب.' : 'Your prescriptions will appear here once your consultation with the doctor is completed.'}
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {prescriptions.map((rx) => (
                        <div
                          key={rx.id}
                          className="bg-white dark:bg-[#081526] rounded-3xl p-5 border border-sky-100 dark:border-slate-800 shadow-sm space-y-4 flex flex-col justify-between"
                        >
                          <div className="space-y-3">
                            <div className="flex items-start justify-between">
                              <div>
                                <span className="font-black text-slate-900 dark:text-white text-sm block">
                                  {rx.date || (isRtl ? 'بتاريخ الكشف' : 'On the visit date')}
                                </span>
                                <span className="text-xs text-slate-500 dark:text-slate-400">
                                  {rx.doctorName ? doctorDisplayName(rx.doctorName, isRtl) : clinic?.doctorName ? doctorDisplayName(clinic.doctorName, isRtl) : (isRtl ? 'الطبيب المعالج' : 'Treating physician')}
                                  {rx.branchName ? ` • ${rx.branchName}` : ''}
                                </span>
                              </div>
                              <div className="w-10 h-10 rounded-2xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                                <Pill className="w-5 h-5" />
                              </div>
                            </div>

                            {rx.diagnosis && (
                              <div className="bg-sky-50 dark:bg-sky-950/40 p-2.5 rounded-xl text-xs">
                                <span className="font-bold text-slate-500 dark:text-slate-400 block text-[0.625rem]">{isRtl ? 'التشخيص:' : 'Diagnosis:'}</span>
                                <span className="font-bold text-slate-800 dark:text-slate-200">{rx.diagnosis}</span>
                              </div>
                            )}

                            {rx.drugs && rx.drugs.length > 0 && (
                              <div className="space-y-1 text-xs">
                                <span className="text-[0.625rem] text-slate-400 font-bold block">
                                  {isRtl ? 'الأدوية الموصوفة' : 'Prescribed medications'} ({rx.drugs.length}):
                                </span>
                                <div className="flex flex-wrap gap-1">
                                  {rx.drugs.map((d: any, idx: number) => (
                                    <span
                                      key={idx}
                                      className="bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md text-[0.625rem] font-bold text-slate-700 dark:text-slate-300"
                                    >
                                      {d.name || d}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => setSelectedRx(rx)}
                            className="w-full py-2.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-slate-700 font-extrabold text-xs transition-all shadow-xs flex items-center justify-center gap-1.5 cursor-pointer pt-2"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>{isRtl ? 'عرض وتحميل الروشتة الرسمية PDF' : 'View & download official prescription PDF'}</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB: INVOICES (جدول للكمبيوتر وبطاقات للموبايل) */}
              {activeTab === 'invoices' && (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="font-black text-slate-900 dark:text-white text-base">
                        {isRtl ? 'الفواتير وسندات الدفع' : 'Invoices & Receipts'}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {isRtl ? 'سجل الفواتير وسندات السداد الإلكترونية المعتمدة' : 'Your official invoices and electronic payment receipts'}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-600 dark:text-slate-300 bg-white dark:bg-[#081526] px-3 py-1.5 rounded-xl border border-sky-100 dark:border-slate-800">
                        {isRtl ? 'إجمالي الفواتير:' : 'Total invoices:'} <strong className="font-mono text-sky-600">{invoiceAppointments.length}</strong>
                      </span>
                    </div>
                  </div>

                  {invoiceAppointments.length === 0 ? (
                    <div className="p-12 text-center bg-white dark:bg-[#081526] rounded-3xl border border-sky-100 dark:border-slate-800 space-y-3">
                      <Receipt className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto" />
                      <h4 className="font-bold text-slate-700 dark:text-slate-200 text-sm">
                        {isRtl ? 'لا توجد فواتير أو حجوزات مسجلة حتى الآن' : 'No invoices or bookings yet'}
                      </h4>
                      <p className="text-xs text-slate-400">
                        {isRtl ? 'تظهر الإيصالات الإلكترونية وفواتير الكشف هنا فور تأكيد أي حجز بالعيادة.' : 'Electronic receipts and consultation invoices appear here once a booking is confirmed.'}
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* DESKTOP TABLE VIEW (hidden on mobile, shown on md+) */}
                      <div className="hidden md:block bg-white dark:bg-[#081526] rounded-3xl border border-sky-100 dark:border-slate-800 shadow-sm overflow-hidden">
                        <table className="w-full text-start text-xs">
                          <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-bold">
                            <tr>
                              <th className="py-3 px-4">{isRtl ? 'رقم الفاتورة' : 'Invoice No.'}</th>
                              <th className="py-3 px-4">{isRtl ? 'التاريخ' : 'Date'}</th>
                              <th className="py-3 px-4">{isRtl ? 'الخدمة والفرع' : 'Service & branch'}</th>
                              <th className="py-3 px-4">{isRtl ? 'المبلغ' : 'Amount'}</th>
                              <th className="py-3 px-4">{isRtl ? 'الخصم' : 'Discount'}</th>
                              <th className="py-3 px-4">{isRtl ? 'الصافي (ج.م)' : 'Net (EGP)'}</th>
                              <th className="py-3 px-4">{isRtl ? 'طريقة الدفع' : 'Payment method'}</th>
                              <th className="py-3 px-4">{isRtl ? 'الحالة' : 'Status'}</th>
                              <th className="py-3 px-4 text-center">{isRtl ? 'الإجراء' : 'Action'}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
                            {invoiceAppointments.map((appt) => {
                              const fin = resolveAppointmentFinancials(appt)
                              const isPaid = fin.effectivePaymentStatus === 'paid'
                              const isPending = fin.effectivePaymentStatus === 'pending_verification'
                              const invNumber = appt.invoiceNumber || `INV-${appt.id.slice(0, 8).toUpperCase()}`
                              const price = fin.grossPrice
                              const discount = fin.discount
                              const net = fin.netPrice

                              return (
                                <tr key={appt.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                                  <td className="py-3.5 px-4 font-mono font-bold text-sky-600 dark:text-sky-400">
                                    #{invNumber}
                                  </td>
                                  <td className="py-3.5 px-4 text-slate-600 dark:text-slate-300">
                                    {appt.date}
                                  </td>
                                  <td className="py-3.5 px-4 font-bold text-slate-800 dark:text-slate-200">
                                    {tDynamic(appt.serviceName) || (isRtl ? 'كشف' : 'Consultation')} {appt.branchName ? `(${tDynamic(appt.branchName)})` : ''}
                                  </td>
                                  <td className="py-3.5 px-4 font-mono text-slate-500">
                                    {price}
                                  </td>
                                  <td className="py-3.5 px-4 font-mono text-rose-500">
                                    {discount > 0 ? `-${discount}` : '0'}
                                  </td>
                                  <td className="py-3.5 px-4 font-mono font-black text-slate-900 dark:text-white text-sm">
                                    {net} {currency}
                                  </td>
                                  <td className="py-3.5 px-4 text-slate-600 dark:text-slate-400">
                                    {appt.paymentMethod === 'instapay'
                                      ? (isRtl ? 'انستاباي' : 'InstaPay')
                                      : appt.paymentMethod === 'wallet'
                                      ? (isRtl ? 'محفظة إلكترونية' : 'E-Wallet')
                                      : (isRtl ? 'سداد نقدي' : 'Cash')}
                                  </td>
                                  <td className="py-3.5 px-4">
                                    <span
                                      className={`px-2.5 py-0.5 rounded-full text-[0.625rem] font-black inline-block ${
                                        isPaid
                                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                                          : isPending
                                          ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                                          : 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300'
                                      }`}
                                    >
                                      {isPaid ? (isRtl ? 'مدفوعة' : 'Paid') : isPending ? (isRtl ? 'بانتظار التأكيد' : 'Pending confirmation') : (isRtl ? 'غير مدفوعة' : 'Unpaid')}
                                    </span>
                                  </td>
                                  <td className="py-3.5 px-4 text-center">
                                    <button
                                      type="button"
                                      onClick={() => handleOpenInvoiceModal(appt)}
                                      className="py-1.5 px-3 rounded-lg bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 text-sky-600 dark:text-sky-300 border border-sky-200 dark:border-sky-800 font-bold text-xs transition-colors cursor-pointer"
                                    >
                                      {isRtl ? 'عرض' : 'View'}
                                    </button>
                                  </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* MOBILE CARDS VIEW (md:hidden) */}
                      <div className="md:hidden space-y-3">
                        {invoiceAppointments.map((appt) => {
                          const fin = resolveAppointmentFinancials(appt)
                          const isPaid = fin.effectivePaymentStatus === 'paid'
                          const isPending = fin.effectivePaymentStatus === 'pending_verification'
                          const invNumber = appt.invoiceNumber || `INV-${appt.id.slice(0, 8).toUpperCase()}`
                          const net = fin.netPrice

                          return (
                            <div
                              key={appt.id}
                              className="bg-white dark:bg-[#081526] rounded-3xl p-5 border border-sky-100 dark:border-slate-800 shadow-sm space-y-3"
                            >
                              <div className="flex items-start justify-between">
                                <div>
                                  <span className="font-mono font-bold text-sky-600 dark:text-sky-400 text-xs block">
                                    {isRtl ? 'فاتورة' : 'Invoice'} #{invNumber}
                                  </span>
                                  <h4 className="font-black text-slate-900 dark:text-white text-sm mt-0.5">
                                    {tDynamic(appt.serviceName) || (isRtl ? 'كشف طبي' : 'Medical Consultation')}
                                  </h4>
                                  <p className="text-xs text-slate-500 dark:text-slate-400">
                                    {appt.date} {appt.branchName ? `• ${tDynamic(appt.branchName)}` : ''}
                                  </p>
                                </div>
                                <div className="text-end">
                                  <span className="font-black text-base text-slate-900 dark:text-white font-mono block">
                                    {net} {currency}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[0.625rem] font-black inline-block mt-1 ${
                                      isPaid
                                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                                        : isPending
                                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                                        : 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300'
                                    }`}
                                  >
                                    {isPaid ? (isRtl ? 'مدفوعة' : 'Paid') : isPending ? (isRtl ? 'بانتظار التأكيد' : 'Pending confirmation') : (isRtl ? 'سداد نقدي' : 'Cash')}
                                  </span>
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => handleOpenInvoiceModal(appt)}
                                className="w-full py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-sky-700 dark:text-sky-300 border border-slate-200 dark:border-slate-700 font-extrabold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <Receipt className="w-3.5 h-3.5" />
                                <span>{isRtl ? 'عرض وطباعة الفاتورة PDF' : 'View & print invoice PDF'}</span>
                              </button>
                            </div>
                          )
                        })}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* TAB: MEDICAL PROFILE */}
              {activeTab === 'medical' && (
                <div className="space-y-4">
                  <div>
                    <h3 className="font-black text-slate-900 dark:text-white text-base">
                      {isRtl ? 'الملف الطبي والبيانات الشخصية' : 'Medical Profile & Personal Details'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isRtl ? 'معلومات المريض الأساسية وسجل التعاملات الموثق' : 'Basic patient information and verified activity record'}
                    </p>
                  </div>

                  <div className="bg-white dark:bg-[#081526] rounded-3xl p-6 border border-sky-100 dark:border-slate-800 shadow-sm space-y-5">
                    {/* Patient identity overview */}
                    <div className="flex items-center gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
                      <div className="w-16 h-16 shrink-0 rounded-full bg-sky-100 dark:bg-sky-950/70 border-2 border-sky-500 flex items-center justify-center font-black text-sky-600 text-xl">
                        {patientName.charAt(0) || 'م'}
                      </div>
                      <div>
                        <h4 className="font-black text-slate-900 dark:text-white text-base">
                          {patientName}
                        </h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5" dir="ltr">
                          {patientPhone}
                        </p>
                      </div>
                    </div>

                    {/* Detailed info grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                      <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700/60">
                        <span className="text-[0.6875rem] text-slate-400 block font-bold">{isRtl ? 'الاسم المسجل' : 'Registered name'}</span>
                        <strong className="text-slate-900 dark:text-white mt-1 block">{patientName}</strong>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700/60">
                        <span className="text-[0.6875rem] text-slate-400 block font-bold">{isRtl ? 'رقم الهاتف المعتمد' : 'Verified phone number'}</span>
                        <strong className="text-slate-900 dark:text-white font-mono mt-1 block" dir="ltr">{patientPhone}</strong>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700/60">
                        <span className="text-[0.6875rem] text-slate-400 block font-bold">{isRtl ? 'العمر / السن' : 'Age'}</span>
                        <strong className="text-slate-900 dark:text-white mt-1 block">
                          {patientAge ? `${patientAge} ${isRtl ? 'سنة' : 'years'}` : (isRtl ? 'غير محدد' : 'Not specified')}
                        </strong>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700/60">
                        <span className="text-[0.6875rem] text-slate-400 block font-bold">{isRtl ? 'العيادة التابع لها' : 'Clinic'}</span>
                        <strong className="text-sky-600 dark:text-sky-400 mt-1 block">
                          {clinic?.clinicName || (isRtl ? 'العيادة التخصصية' : 'Specialty Clinic')}
                        </strong>
                      </div>

                      {/* Residential area if present in latest appointment */}
                      {appointments[0]?.residentialArea && (
                        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700/60 sm:col-span-2">
                          <span className="text-[0.6875rem] text-slate-400 block font-bold flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-sky-500" />
                            <span>{isRtl ? 'منطقة السكن المسجلة' : 'Registered residential area'}</span>
                          </span>
                          <strong className="text-slate-900 dark:text-white mt-1 block">
                            {[
                              appointments[0].residentialArea.governorateNameAr,
                              appointments[0].residentialArea.cityNameAr,
                              appointments[0].residentialArea.areaNameAr || appointments[0].residentialArea.customAreaName
                            ]
                              .filter(Boolean)
                              .join(' — ')}
                          </strong>
                        </div>
                      )}
                    </div>

                    {/* Historical counters */}
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-3 text-center">
                      <div className="p-3 rounded-2xl bg-sky-50 dark:bg-sky-950/40">
                        <span className="text-xl font-black text-sky-600 font-mono block">
                          {appointments.length}
                        </span>
                        <span className="text-[0.625rem] text-slate-500 font-bold">{isRtl ? 'إجمالي الحجوزات' : 'Total bookings'}</span>
                      </div>
                      <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40">
                        <span className="text-xl font-black text-emerald-600 font-mono block">
                          {prescriptions.length}
                        </span>
                        <span className="text-[0.625rem] text-slate-500 font-bold">{isRtl ? 'الروشتات المصروفة' : 'Prescriptions issued'}</span>
                      </div>
                      <div className="p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40">
                        <span className="text-xl font-black text-indigo-600 font-mono block">
                          {completedVisits.length}
                        </span>
                        <span className="text-[0.625rem] text-slate-500 font-bold">{isRtl ? 'زيارات مكتملة' : 'Completed visits'}</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB: LOCATION & MAP */}
              {activeTab === 'location' && (
                <div className="space-y-4">
                  <div>
                    <h3 className="font-black text-slate-900 dark:text-white text-base">
                      {isRtl ? 'خريطة العيادة ومواقع الفروع' : 'Clinic Map & Branch Locations'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isRtl ? 'تعرف على مواقع الفروع ومواعيد العمل وخط السير عبر نظام الملاحة (GPS)' : 'Find branch locations, working hours, and directions via GPS navigation'}
                    </p>
                  </div>

                  <ClinicLocationMap
                    clinic={clinic}
                    activeBranchName={selectedBranchForMap}
                    patientUpcomingAppt={upcomingAppointments[0]}
                  />
                </div>
              )}

            </div>
          </div>
        </div>

        {/* Footer */}
        <footer className="mt-12 pt-6 pb-24 lg:pb-8 border-t border-sky-100 dark:border-slate-800/80 text-center text-xs text-slate-400 dark:text-slate-500 font-bold">
          <p>{isRtl ? '© 2026 Yalla Clinic — تشغيل وتطوير Yalla CodeX. جميع الحقوق محفوظة.' : '© 2026 Yalla Clinic — Powered by Yalla CodeX. All rights reserved.'}</p>
        </footer>
      </main>

      {/* Mobile Senior-Friendly Bottom Navigation Bar */}
      <nav
        aria-label="تنقل بوابة المريض"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-[#081526]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-2 py-1.5 flex items-center justify-around shadow-2xl"
      >
        {[
          { id: 'overview', label: 'الرئيسية', Icon: allTabs[0]?.Icon },
          { id: 'appointments', label: 'مواعيدي', Icon: allTabs[1]?.Icon },
        ].filter((tab) => tabOpen(tab.id)).map(({ id, label, Icon }) => (
          <button
            key={`mob-nav-${id}`}
            type="button"
            onClick={() => setActiveTab(id as TabType)}
            className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1.5 rounded-xl text-[0.6875rem] font-bold cursor-pointer ${
              activeTab === id ? 'text-[#087BFF] bg-[#087BFF]/10' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {Icon && <Icon className="w-5 h-5" />}
            <span>{label}</span>
          </button>
        ))}

        {canBook && (
          <button
            type="button"
            onClick={() => setBookingModalOpen(true)}
            className="-mt-5 px-4 py-2.5 rounded-2xl bg-[#087CF4] text-white font-black text-xs shadow-lg shadow-[#087CF4]/30 flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>احجز</span>
          </button>
        )}

        {[
          { id: 'prescriptions', label: 'الروشتات', Icon: allTabs[3]?.Icon },
          { id: 'medical', label: 'الملف', Icon: allTabs[5]?.Icon },
        ].filter((tab) => tabOpen(tab.id)).map(({ id, label, Icon }) => (
          <button
            key={`mob-nav-${id}`}
            type="button"
            onClick={() => setActiveTab(id as TabType)}
            className={`flex flex-col items-center justify-center gap-0.5 px-3 py-1.5 rounded-xl text-[0.6875rem] font-bold cursor-pointer ${
              activeTab === id ? 'text-[#0D9488] bg-[#0D9488]/10' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {Icon && <Icon className="w-5 h-5" />}
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {/* ============================================================ */}
      {/* MODALS */}
      {/* ============================================================ */}

      {/* 2. Visit Details Modal (Diagnosis, Recommendations, Vitals, Linked Rx/Invoice - NO private notes!) */}
      {selectedVisitForDetails && (
        <VisitDetailsModal
          visit={selectedVisitForDetails}
          clinic={clinic}
          linkedPrescription={prescriptions.find(
            (rx) => rx.appointmentId === selectedVisitForDetails.id || rx.date === selectedVisitForDetails.date
          )}
          onClose={() => setSelectedVisitForDetails(null)}
          onOpenPrescription={(rx) => setSelectedRx(rx)}
          onOpenInvoice={(v) => handleOpenInvoiceModal(v)}
        />
      )}

      {/* 3. Booking Modal */}
      {bookingModalOpen && (
        <BookingModal
          clinic={clinic}
          services={clinic?.services || []}
          onClose={() => setBookingModalOpen(false)}
        />
      )}

      {/* 4. Live Queue Turn Modal */}
      {liveTurnOpen && (
        <PatientLiveTurn
          clinic={clinic}
          patientPhone={selectedApptForLive?.phone || patientPhone}
          patientName={selectedApptForLive?.patientName || patientName}
          appointmentId={selectedApptForLive?.id}
          onClose={() => {
            setLiveTurnOpen(false)
            setSelectedApptForLive(null)
          }}
        />
      )}

      {/* 5. Prescription View Modal (A4 Print / PDF) */}
      <LatchedModal value={selectedRx} onClose={() => setSelectedRx(null)} size="lg" mobile="fullscreen" dir={dir} >{(selectedRx) => (<>
            <ModalHeader icon={<FileText />} title={<>{isRtl ? 'الروشتة الطبية الرسمية' : 'Official Medical Prescription'}</>} />
<div className="yc-body space-y-4">

            {/* Printable Rx Sheet */}
            <div ref={rxSheetRef} className="overflow-x-auto bg-white p-2 rounded-2xl">
              <A4Prescription
                clinic={{ ...clinic, ...prescriptionClinicDetails(clinic, prescriptionBranches ?? clinic?.branches, selectedRx.branch_id || selectedRx.branchId, selectedRx.branchName) }}
                patientName={selectedRx.patientName || patientName}
                age={selectedRx.patientAge || patientAge}
                date={selectedRx.date || new Date().toISOString().split('T')[0]}
                diagnosis={selectedRx.diagnosis}
                drugs={selectedRx.drugs || []}
                instructions={selectedRx.instructions}
                notes={selectedRx.notes}
                vitalSigns={selectedRx.vitalSigns}
                branchName={selectedRx.branchName}
                prescriptionNumber={selectedRx.id?.slice(0, 8)}
              />
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                disabled={isDownloadingPdf}
                onClick={handleDownloadRx}
                className="flex-1 py-3 rounded-2xl bg-[#087CF4] hover:bg-[#0769D1] text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow hover:opacity-95 transition-all cursor-pointer disabled:opacity-50"
              >
                {isDownloadingPdf ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{isRtl ? 'جاري إعداد وتحميل الـ PDF...' : 'Preparing PDF download...'}</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>{isRtl ? 'تحميل الروشتة PDF' : 'Download prescription PDF'}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setSelectedRx(null)}
                className="py-3 px-5 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-xs hover:bg-slate-200 transition-colors cursor-pointer"
              >
                {isRtl ? 'إغلاق' : 'Close'}
              </button>
            </div>
          </div></>)}</LatchedModal>

      {/* 6. Invoice View Modal (Matches Prescription Modal Exactly) */}
      <LatchedModal value={selectedInvoice} onClose={() => setSelectedInvoice(null)} size="lg" mobile="fullscreen" dir={dir} >{(selectedInvoice) => (<>
            <ModalHeader icon={<Receipt />} title={<>{isRtl ? 'فاتورة الكشف الطبي الرسمية' : 'Official Consultation Invoice'}</>} />
<div className="yc-body space-y-4">

            <InvoiceView
              invoice={selectedInvoice}
              isPatientView={true}
              slug={slug}
              onClose={() => setSelectedInvoice(null)}
            />
          </div></>)}</LatchedModal>
    </div>
  )
}
