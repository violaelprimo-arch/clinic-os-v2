'use client'

import { ResidentialAreaSelector, ResidentialAreaValue } from '@/components/common/ResidentialAreaSelector'

import React, { useState, useEffect, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import {
  MapPin,
  Stethoscope,
  UserCheck,
  Calendar,
  ClipboardCheck,
  X,
  Check,
  ArrowLeft,
  ArrowRight,
  AlertCircle,
  Clock,
  Loader2,
  ExternalLink,
  CreditCard,
  Banknote,
  Wallet,
  Copy,
  Globe,
  MessageSquare,
  FlaskConical,
  FolderHeart
} from 'lucide-react'
import { isClinicFeatureEnabled } from '@/lib/featurePermissions'
import { motion } from 'framer-motion'
import { BarcodeSvg } from '@/components/clinic/lab/BarcodeSvg'
import { PatientAnimatedStepPanel, PatientSuccessCheckmark } from '@/components/clinic/patient/YallaPatientMotion'
import { calculatePatientLivePosition } from '@/lib/queueCalculations'
import {
  resolveEffectiveDailyLimit,
  getCairoDateString,
  parseDateSafe,
  filterAvailableDays,
  buildBookingCalendar,
  findNearestAvailableDate,
  validateBookingAvailability,
  CAPACITY_FULL_MESSAGE
} from '@/lib/bookingCapacity'
import { toast } from 'sonner'
import Link from 'next/link'
import { ClinicLogo } from '@/components/clinic/ClinicLogo'
import { getClinicUrl } from '@/lib/clinic-url'
import { openManualWhatsAppChat, formatBookingWhatsAppMessage } from '@/lib/whatsappShare'
import { PatientPushNotificationManager } from '@/components/clinic/PatientPushNotificationManager'
import { PhoneInputWithCountry } from '@/components/ui/PhoneInputWithCountry'
import {
  CountryInfo,
  DEFAULT_COUNTRY,
  validatePhoneNumber,
  parsePhoneAndCountry
} from '@/lib/countryPhoneHelper'
import { doctorDisplayName } from '@/lib/utils'
import { useLanguage } from '@/context/LanguageContext'
import { Modal } from '@/components/ui/modal'

export function BookingModal({
  clinic,
  services = [],
  branches: propBranches,
  initialService = null,
  initialBranch = null,
  onClose,
  isPreview = false
}: {
  clinic: any
  services?: any[]
  branches?: any[]
  initialService?: any
  initialBranch?: any
  onClose: () => void
  isPreview?: boolean
}) {
  const router = useRouter()
  const { isRtl, dir, tDynamic } = useLanguage()
  const currency = isRtl ? 'ج.م' : 'EGP'
  const paymentMethodLabel = (method: string) =>
    method === 'instapay' ? 'InstaPay' : method === 'wallet' ? (isRtl ? 'محفظة إلكترونية' : 'E-Wallet') : (isRtl ? 'كاش بالعيادة' : 'Cash at Clinic')
  const clinicId = clinic?.id || clinic?.slug || 'demo'
  const slug = clinic?.slug || 'zizo'

  // Price visibility setting
  const showPrices = clinic?.showPrices !== false && clinic?.hidePrices !== true
  const labBookingEnabled = isClinicFeatureEnabled(clinic, 'labBooking')
  const [bookingMode, setBookingMode] = useState<'choose' | 'clinic' | 'lab'>(
    labBookingEnabled && !initialService ? 'choose' : 'clinic'
  )
  const [labDate, setLabDate] = useState<string>(() => getCairoDateString())
  const [labTests, setLabTests] = useState<any[]>([])
  const [labTestsLoading, setLabTestsLoading] = useState(false)
  const [selectedLabTests, setSelectedLabTests] = useState<any[]>([])
  const [labBookingSubmitting, setLabBookingSubmitting] = useState(false)

  useEffect(() => {
    if (labBookingEnabled && !initialService) {
      setBookingMode((prev) => (prev === 'lab' ? 'lab' : 'choose'))
    }
  }, [labBookingEnabled, initialService])

  // Step 1: Branch, 2: Service, 3: Date & Queue Estimate, 4: Patient Info, 5: Payment, 6: Review
  const [step, setStep] = useState<number>(1)

  const fallbackMainImage =
    clinic?.branchImage ||
    clinic?.clinicPhoto ||
    '/brand/yalla-clinic/clinic-placeholder.svg'

  // Only enabled, non-archived branches may be offered for NEW patient bookings.
  // Admin screens still show closed branches for maintenance.
  const bookableBranches = (items: any[]): any[] =>
    items.filter((b: any) => b && b.isArchived !== true && b.isOpen !== false)

  const initialCandidateBranches = bookableBranches(
    Array.isArray(propBranches) && propBranches.length > 0
      ? propBranches
      : Array.isArray(clinic?.branches) ? clinic.branches : []
  ).map((b: any) => ({ ...b, image: b.image || b.imageUrl || fallbackMainImage }))

  const [branches, setBranches] = useState<any[]>(initialCandidateBranches)
  const [selectedBranch, setSelectedBranch] = useState<any>(
    initialCandidateBranches.find((b: any) => b.id === initialBranch?.id) ||
    initialCandidateBranches[0] || null
  )
  const [branchCatalogStatus, setBranchCatalogStatus] = useState<'loading' | 'ready' | 'error'>(
    isPreview ? 'ready' : 'loading'
  )

  useEffect(() => {
    if (isPreview) {
      const previewList = bookableBranches(
        Array.isArray(propBranches) ? propBranches : (clinic?.branches || [])
      ).map((b: any) => ({ ...b, image: b.image || b.imageUrl || fallbackMainImage }))
      setBranches(previewList)
      setSelectedBranch(previewList.find((b: any) => b.id === initialBranch?.id) || previewList[0] || null)
      setBranchCatalogStatus('ready')
      return
    }

    let alive = true
    setBranchCatalogStatus('loading')
    const load = async () => {
      try {
        // The canonical server API prevents cached clinic profile data from
        // falsely advertising a paused branch as available.
        const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/branches`, { cache: 'no-store' })
        if (!res.ok) throw new Error((isRtl ? 'تعذر تحميل حالات الفروع' : 'Unable to load branch status'))
        const data = await res.json()
        if (!Array.isArray(data.branches)) throw new Error((isRtl ? 'بيانات الفروع غير صالحة' : 'Invalid branch data'))
        if (!alive) return
        const list = bookableBranches(data.branches)
          .map((b: any) => ({ ...b, image: b.image || b.imageUrl || fallbackMainImage }))
        setBranches(list)
        setSelectedBranch((previous: any) =>
          list.find((b: any) => b.id === previous?.id) ||
          list.find((b: any) => b.id === initialBranch?.id) ||
          list[0] || null
        )
        setBranchCatalogStatus('ready')
      } catch (err) {
        if (!alive) return
        setBranches([])
        setSelectedBranch(null)
        setBranchCatalogStatus('error')
      }
    }
    load()
    return () => { alive = false }
  }, [slug, isPreview, initialBranch?.id, propBranches, clinic?.branches])

  const defaultServices = services?.length
    ? services
    : clinic?.services?.length
    ? clinic.services
    : [
        { id: '1', name: 'كشف عادي', price: 250, duration: '15 دقيقة' },
        { id: '2', name: 'استشارة ومتابعة', price: 150, duration: '15 دقيقة' },
        { id: '3', name: 'كشف مستعجل / طوارئ', price: 400, duration: 'فوري مباشر', isUrgent: true }
      ]

  const [selectedService, setSelectedService] = useState<any>(initialService || defaultServices[0])

  // Max daily bookings quota - unified resolution (clinic limit takes precedence over legacy branch values)
  const maxLimit = useMemo(() => {
    return resolveEffectiveDailyLimit(clinic, selectedBranch, (branches?.length || 0) > 1)
  }, [clinic, selectedBranch, branches])

  const [dailyBookingCounts, setDailyBookingCounts] = useState<Record<string, number>>({})
  const [autoForwardedNotice, setAutoForwardedNotice] = useState<string>('')
  const [selectedDate, setSelectedDate] = useState<string>('')

  // Smart Date State (Today only or forward multi-day scheduling)
  const isTodayOnly = clinic?.bookingAvailability === 'today_only' || clinic?.allowFutureBookings === false

  // Compute full calendar days with explicit status (available, full, holiday, reception_ended, paused)
  const calendarDays = useMemo(() => {
    const todayCairo = getCairoDateString()
    const maxDaysToScan = isTodayOnly ? 7 : 14
    const targetCount = isTodayOnly ? 1 : 6

    return buildBookingCalendar({
      startDateStr: todayCairo,
      maxDaysToScan,
      targetCount,
      limit: maxLimit,
      dailyCounts: dailyBookingCounts,
      clinic,
      branch: selectedBranch,
      isRtl
    })
  }, [dailyBookingCounts, maxLimit, isTodayOnly, selectedBranch, clinic, isRtl])

  const availableDays = useMemo(() => {
    return calendarDays.filter((d) => d.isSelectable)
  }, [calendarDays])

  useEffect(() => {
    if (!labBookingEnabled || !slug || isPreview) return
    let alive = true
    setLabTestsLoading(true)
    fetch(`/api/clinic/${encodeURIComponent(slug)}/lab/book`, { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (!alive) return
        setLabTests(Array.isArray(data?.tests) ? data.tests : [])
      })
      .catch(() => {
        if (alive) setLabTests([])
      })
      .finally(() => {
        if (alive) setLabTestsLoading(false)
      })
    return () => { alive = false }
  }, [labBookingEnabled, slug, isPreview])

  // Real-time synchronization of daily booking counts via scoped server API
  // (Public Firestore rules forbid direct appointment collection reads).
  useEffect(() => {
    if (!clinicId || !slug || isPreview) return
    let isCancelled = false

    const todayCairo = getCairoDateString()
    const maxDaysToScan = 14
    const candidateDays: string[] = []

    const baseDate = parseDateSafe(todayCairo)
    for (let i = 0; i < maxDaysToScan; i++) {
      const d = new Date(baseDate.getTime() + i * 86400000)
      const year = d.getUTCFullYear()
      const month = String(d.getUTCMonth() + 1).padStart(2, '0')
      const day = String(d.getUTCDate()).padStart(2, '0')
      candidateDays.push(`${year}-${month}-${day}`)
    }

    const params = new URLSearchParams({ dates: candidateDays.join(',') })
    if (selectedBranch?.id && selectedBranch.id !== 'main') {
      params.set('branchId', selectedBranch.id)
    }

    fetch(`/api/clinic/${encodeURIComponent(slug)}/queue?${params.toString()}`, {
      cache: 'no-store'
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data?.success) throw new Error('CAPACITY_UNAVAILABLE')
        return data
      })
      .then((data) => {
        if (isCancelled) return
        setDailyBookingCounts(data.dailyCounts || {})
      })
      .catch((err) => console.warn('Error fetching daily booking counts:', err))

    return () => {
      isCancelled = true
    }
  }, [clinicId, slug, isPreview, selectedBranch?.id])

  // Auto-select nearest available date and display auto-forward notice if today is unavailable
  useEffect(() => {
    if (availableDays.length > 0) {
      const todayCairo = getCairoDateString()
      const todayInfo = calendarDays.find((d) => d.iso === todayCairo)

      if (todayInfo && !todayInfo.isSelectable && availableDays[0].iso !== todayCairo) {
        if (todayInfo.status === 'full') {
          setAutoForwardedNotice((isRtl ? `اكتملت حجوزات هذا اليوم، تم اختيار أقرب يوم متاح: ${availableDays[0].label} (${availableDays[0].subLabel})` : `Today is fully booked. The nearest available day was selected: ${availableDays[0].label} (${availableDays[0].subLabel})`))
        } else if (todayInfo.status === 'reception_ended') {
          setAutoForwardedNotice((isRtl ? `انتهت مواعيد استقبال الحجوزات لهذا اليوم، تم اختيار أقرب يوم متاح: ${availableDays[0].label} (${availableDays[0].subLabel})` : `Booking hours have ended for today. The nearest available day was selected: ${availableDays[0].label} (${availableDays[0].subLabel})`))
        } else if (todayInfo.status === 'holiday') {
          setAutoForwardedNotice((isRtl ? `اليوم المحدد عطلة رسمية، تم اختيار أقرب يوم متاح: ${availableDays[0].label} (${availableDays[0].subLabel})` : `The selected day is a holiday. The nearest available day was selected: ${availableDays[0].label} (${availableDays[0].subLabel})`))
        } else if (todayInfo.status === 'paused') {
          setAutoForwardedNotice((isRtl ? `الحجز متوقف لهذا اليوم، تم اختيار أقرب يوم متاح: ${availableDays[0].label} (${availableDays[0].subLabel})` : `Booking is paused for today. The nearest available day was selected: ${availableDays[0].label} (${availableDays[0].subLabel})`))
        } else {
          setAutoForwardedNotice('')
        }
      } else {
        setAutoForwardedNotice('')
      }

      const isCurrentSelectedValid = availableDays.some((d) => d.iso === selectedDate)
      if (!isCurrentSelectedValid) {
        setSelectedDate(availableDays[0].iso)
      }
    } else {
      setSelectedDate('')
      setAutoForwardedNotice('')
    }
  }, [availableDays, calendarDays, selectedDate, isRtl])

  // Live estimated queue & wait time calculation via scoped server API
  const [estimatedQueueNumber, setEstimatedQueueNumber] = useState<number>(1)
  const [estimatedWaitMins, setEstimatedWaitMins] = useState<number>(0)
  const [isEstimating, setIsEstimating] = useState<boolean>(false)

  useEffect(() => {
    if (!selectedDate || !clinicId) return
    const dayCount = dailyBookingCounts[selectedDate] || 0
    const avgMins = Number(clinic?.averageVisitTime) || 15
    const todayCairo = getCairoDateString()

    if (isPreview || !slug || selectedDate !== todayCairo) {
      setEstimatedQueueNumber(dayCount + 1)
      setEstimatedWaitMins(dayCount * avgMins)
      setIsEstimating(false)
      return
    }

    let isCancelled = false
    setIsEstimating(true)

    const params = new URLSearchParams({ tv: '1' })
    if (selectedBranch?.id && selectedBranch.id !== 'main') {
      params.set('branchId', selectedBranch.id)
    }

    fetch(`/api/clinic/${encodeURIComponent(slug)}/queue?${params.toString()}`, {
      cache: 'no-store'
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data?.success) throw new Error('QUEUE_ESTIMATE_UNAVAILABLE')
        return data
      })
      .then((data) => {
        if (isCancelled) return
        const totalWaiting = Number(data?.totalWaiting || 0)
        const inProgressNum = Number(data?.tvQueue?.currentPatient?.queueNumber || 0)
        const maxWaitingNum = Array.isArray(data?.tvQueue?.nextWaitingPatients)
          ? data.tvQueue.nextWaitingPatients.reduce(
              (m: number, p: any) => Math.max(m, Number(p?.queueNumber || 0)),
              0
            )
          : 0
        const nextQueue = Math.max(dayCount + 1, inProgressNum + 1, maxWaitingNum + 1)
        setEstimatedQueueNumber(nextQueue)
        setEstimatedWaitMins(totalWaiting * avgMins)
      })
      .catch(() => {
        if (isCancelled) return
        setEstimatedQueueNumber(dayCount + 1)
        setEstimatedWaitMins(dayCount * avgMins)
      })
      .finally(() => {
        if (!isCancelled) setIsEstimating(false)
      })

    return () => {
      isCancelled = true
    }
  }, [clinicId, slug, isPreview, selectedDate, selectedBranch?.id, dailyBookingCounts, clinic?.averageVisitTime])

  // Patient Form State (No birthdate - only name, phone, age, gender)
  const [patientName, setPatientName] = useState<string>('')
  const [patientPhone, setPatientPhone] = useState<string>('')
  const [selectedCountry, setSelectedCountry] = useState<CountryInfo>(DEFAULT_COUNTRY)
  const [age, setAge] = useState<string>('')
  const [gender, setGender] = useState<'ذكر' | 'أنثى'>('أنثى')
  const [residence, setResidence] = useState<ResidentialAreaValue | null>(null)
  // Optional complaint the patient types while booking (doctor sees it in the case summary).
  const [complaint, setComplaint] = useState<string>('')
  const [phoneError, setPhoneError] = useState<boolean>(false)
  const [phoneErrorMsg, setPhoneErrorMsg] = useState<string>('')

  // Payment Method State
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'instapay' | 'wallet'>('cash')
  const [transferAccount, setTransferAccount] = useState<string>('')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  // On by default so the patient gets the file sign-in details; they can untick it.
  const [whatsappConsent, setWhatsappConsent] = useState(true)
  const [submitting, setSubmitting] = useState<boolean>(false)
  const [bookingSuccess, setBookingSuccess] = useState<{
    appointmentId: string
    patientCode?: string | number
    /** In-app path of the patient's own file (signed QR link). */
    patientFileUrl?: string
    bookingType?: 'clinic' | 'lab'
    queueNumber: number
    aheadCount: number
    effectivePosition?: number
    estimatedEntranceTime12H?: string
    isEstimateConfirmed?: boolean
    branchName: string
    date: string
    paymentMethod: string
    serviceName?: string
    servicePrice?: number
  } | null>(null)

  // The success ticket replaces a long form: start it from the top of the
  // sheet so the doctor header and the queue number are what the patient sees.
  useEffect(() => {
    if (!bookingSuccess) return
    const toTop = () => {
      let el = document.querySelector('[data-booking-success]')?.parentElement || null
      while (el && el !== document.body) {
        if (el.scrollTop > 0) el.scrollTo({ top: 0 })
        el = el.parentElement
      }
    }
    const raf = requestAnimationFrame(toTop)
    const t = window.setTimeout(toTop, 120)
    return () => { cancelAnimationFrame(raf); window.clearTimeout(t) }
  }, [bookingSuccess])

  const provisionalEntranceEstimate = useMemo(() => {
    if (!selectedDate) return null
    try {
      const res = calculatePatientLivePosition({
        clinic,
        branch: selectedBranch,
        bookingDateStr: selectedDate,
        targetAppointment: {
          date: selectedDate,
          serviceId: selectedService?.id,
          serviceName: selectedService?.name,
          status: 'waiting'
        },
        allTodayAppointments: [],
        isRtl
      })
      return res.estimatedEntranceTime12H
    } catch (e) {
      return null
    }
  }, [selectedDate, selectedBranch, selectedService, clinic, isRtl])

  // Auto-fill from authenticated patient session if available
  useEffect(() => {
    try {
      const raw = localStorage.getItem('patient_auth')
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed.name && !patientName) setPatientName(parsed.name)
        if (parsed.phone && !patientPhone) {
          setPatientPhone(parsed.phone)
          const p = parsePhoneAndCountry(parsed.phone)
          if (p.country) setSelectedCountry(p.country)
        }
        if (parsed.age && !age) setAge(parsed.age)
      }
    } catch (e) {
      console.warn('Could not read existing patient session:', e)
    }
  }, [])

  const validatePhoneInput = (val: string, country: CountryInfo = selectedCountry, isFinalCheck = false) => {
    const valid = validatePhoneNumber(val, country)
    const digitsOnly = val.replace(/[^0-9]/g, '')
    if (valid) {
      setPhoneError(false)
      setPhoneErrorMsg('')
    } else if (isFinalCheck || digitsOnly.length >= (country.minLength || 9)) {
      setPhoneError(true)
      setPhoneErrorMsg((isRtl ? `يرجى إدخال رقم هاتف محمول صحيح لـ ${country.nameAr} (${country.placeholder})` : `Please enter a valid mobile number for ${country.nameEn} (${country.placeholder})`))
    } else {
      setPhoneError(false)
      setPhoneErrorMsg('')
    }
    return valid
  }

  const handleCopyText = (text: string, keyName: string = 'text') => {
    if (!text) return
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text)
    }
    setCopiedKey(keyName)
    toast.success(keyName === 'amount'
      ? (isRtl ? 'تم نسخ المبلغ بنجاح ✓' : 'Amount copied ✓')
      : (isRtl ? 'تم نسخ رقم / حساب الاستلام بنجاح ✓' : 'Receiving account copied ✓'))
    setTimeout(() => setCopiedKey(null), 2000)
  }

  const handleNext = async () => {
    if (step === 1) {
      if (branchCatalogStatus !== 'ready') {
        toast.error((isRtl ? 'لم يتم التأكد من الفروع المتاحة. حاول تحديث الصفحة.' : 'Available branches could not be verified. Please refresh the page.'))
        return
      }
      if (!selectedBranch || !branches.some((b: any) => b.id === selectedBranch.id)) {
        toast.error((isRtl ? 'لا يوجد فرع مفتوح للحجز حالياً' : 'No branch is currently open for booking'))
        return
      }
      setStep(2)
      return
    }

    if (step === 2) {
      if (!selectedService && defaultServices.length > 0) {
        setSelectedService(defaultServices[0])
      }
      setStep(3)
      return
    }

    if (step === 3) {
      if (!selectedDate) {
        toast.error((isRtl ? 'يرجى اختيار يوم الحجز' : 'Please select a booking day'))
        return
      }
      const dayCount = dailyBookingCounts[selectedDate] || 0
      if (maxLimit > 0 && dayCount >= maxLimit) {
        toast.error((isRtl ? `عذراً، اكتمل الحد الأقصى لحجوزات هذا اليوم (${maxLimit} كشف). يرجى اختيار يوم آخر.` : `Sorry, this day has reached its booking limit (${maxLimit} consultations). Please choose another day.`))
        return
      }
      setStep(4)
      return
    }

    if (step === 4) {
      if (!patientName.trim()) {
        toast.error((isRtl ? 'يرجى إدخال اسم المريض بالكامل' : 'Please enter the patient\'s full name'))
        return
      }
      if (!patientPhone.trim() || !validatePhoneInput(patientPhone, selectedCountry, true)) {
        toast.error((isRtl ? `يرجى إدخال رقم هاتف محمول صحيح لـ ${selectedCountry.nameAr}` : `Please enter a valid mobile number for ${selectedCountry.nameEn}`))
        setPhoneError(true)
        return
      }
      setStep(5)
      return
    }

    if (step === 5) {
      if (paymentMethod === 'instapay') {
        if (!targetInstapayHandle) {
          toast.error((isRtl ? 'لم يتم إعداد بيانات InstaPay لهذا الفرع بالعيادة بعد. يرجى اختيار الدفع نقداً بالعيادة.' : 'InstaPay is not set up for this branch yet. Please choose cash payment at the clinic.'))
          return
        }
        if (!transferAccount.trim()) {
          toast.error((isRtl ? 'يرجى إدخال اسم الحساب أو رقم الهاتف المحول منه' : 'Please enter the account name or phone number you transferred from'))
          return
        }
      }
      if (paymentMethod === 'wallet') {
        if (!targetWalletNumber) {
          toast.error((isRtl ? 'لم يتم إعداد رقم المحفظة الإلكترونية لهذا الفرع بالعيادة بعد. يرجى اختيار الدفع نقداً بالعيادة.' : 'No e-wallet number is set up for this branch yet. Please choose cash payment at the clinic.'))
          return
        }
        if (!transferAccount.trim()) {
          toast.error((isRtl ? 'يرجى إدخال رقم المحفظة المحول منها' : 'Please enter the wallet number you transferred from'))
          return
        }
      }
      setStep(6)
      return
    }

    // STEP 6: Final Submission to Firestore
    setSubmitting(true)
    try {
      const cleanPhone = patientPhone.trim().replace(/\s+/g, '')
      const branchId = selectedBranch?.id || null
      const branchName = selectedBranch?.name || 'الفرع الرئيسي'

      // Re-check the canonical branch state immediately before booking.
      // An old browser tab must not accept a branch that the doctor has just paused.
      if (!isPreview) {
        const branchRes = await fetch(`/api/clinic/${encodeURIComponent(slug)}/branches`, { cache: 'no-store' })
        if (!branchRes.ok) throw new Error((isRtl ? 'تعذر التأكد من حالة الفرع؛ لم يتم الحجز' : 'Unable to verify branch status; the booking was not made'))
        const latest = await branchRes.json()
        if (!Array.isArray(latest.branches) || !latest.branches.some(
          (b: any) => b.id === branchId && b.isOpen !== false && b.isArchived !== true
        )) {
          setStep(1)
          setSelectedBranch(null)
          setBranches(bookableBranches(latest.branches || []))
          throw new Error((isRtl ? 'هذا الفرع أُغلق أو أُوقف الحجز فيه. اختر فرعاً آخر.' : 'This branch has closed or paused bookings. Please choose another branch.'))
        }
      }

      const serviceName = selectedService?.name || 'كشف عادي'
      const isUrgent =
        selectedService?.isUrgent ||
        serviceName.includes('مستعجل') ||
        serviceName.includes('طوارئ') ||
        String(selectedService?.id) === '3'

      const isOnlinePay = paymentMethod === 'instapay' || paymentMethod === 'wallet'
      const paymentStatus = isOnlinePay ? 'pending_verification' : 'unpaid'
      const resolvedReceiver = paymentMethod === 'instapay' ? targetInstapayHandle : paymentMethod === 'wallet' ? targetWalletNumber : null

      const newAppt = {
        clinic_id: clinicId,
        branch_id: branchId,
        branchName: branchName,
        patientName: patientName.trim(),
        phone: cleanPhone,
        age: age.trim() || null,
        gender: gender || 'أنثى',
        serviceId: selectedService?.id || '1',
        serviceName: serviceName,
        servicePrice: payableAmount,
        isUrgent,
        date: selectedDate,
        status: 'waiting',
        paymentMethod,
        paymentStatus,
        paymentDetails: transferAccount.trim() ? {
          senderAccount: transferAccount.trim(),
          expectedAmount: payableAmount,
          receiverAccount: resolvedReceiver,
          paymentMethod
        } : null,
        address: residence?.areaNameAr || null,
        city: residence?.cityNameAr || residence?.governorateNameAr || null,
        patientResidenceSnapshot: residence?.governorateId ? {
          governorateId: residence.governorateId,
          governorateNameAr: residence.governorateNameAr || '',
          governorateNameEn: residence.governorateNameEn || '',
          cityId: residence.cityId || '',
          cityNameAr: residence.cityNameAr || '',
          cityNameEn: residence.cityNameEn || '',
          areaId: residence.areaId || '',
          areaNameAr: residence.areaNameAr || '',
          areaNameEn: residence.areaNameEn || '',
          customAreaName: residence.customAreaName || null,
          source: residence.source || 'manual',
          recordedAt: new Date().toISOString()
        } : null,
        createdAt: new Date().toISOString()
      }

      // In Preview Mode: simulate success without saving real database records or charging payments
      if (isPreview) {
        setBookingSuccess({
          appointmentId: 'preview-simulated-id',
          queueNumber: 1,
          aheadCount: 0,
          effectivePosition: 1,
          estimatedEntranceTime12H: isRtl ? '10:15 ص' : '10:15 AM',
          isEstimateConfirmed: true,
          branchName: branchName,
          date: selectedDate,
          paymentMethod: paymentMethodLabel(paymentMethod)
        })
        toast.info((isRtl ? 'تمت تجربة الحجز بنجاح (وضع المعاينة) - هذا حجز افتراضي للتجربة فقط' : 'Booking simulated successfully (preview mode). This is a test booking only.'))
        setSubmitting(false)
        return
      }

      // Atomically allocate next sequential queue number and check capacity via Server API
      let newApptId = ''
      let myQueueNumber = 1
      let bookData: any = null

      try {
        const bookRes = await fetch('/api/clinic/book', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            slug,
            clinicId,
            branchId,
            branchName,
            patientName: patientName.trim(),
            patientPhone: cleanPhone,
            whatsappConsent,
            age: age.trim() || null,
            gender: gender || 'أنثى',
            serviceId: selectedService?.id || '1',
            serviceName,
            servicePrice: payableAmount,
            date: selectedDate,
            paymentMethod,
            paymentStatus,
            paymentDetails: newAppt.paymentDetails,
            residence: newAppt.patientResidenceSnapshot,
            chiefComplaint: complaint.trim() || undefined
          })
        })

        bookData = await bookRes.json().catch(() => ({}))
        if (!bookRes.ok || !bookData?.success) {
          if (bookData?.isFull || bookData?.status === 'full' || String(bookData?.error || '').includes('QUOTA_EXCEEDED')) {
            throw new Error(`QUOTA_EXCEEDED: ${bookData?.error || CAPACITY_FULL_MESSAGE}`)
          }
          throw new Error(bookData?.error || (isRtl ? 'فشل في إتمام الحجز' : 'Booking could not be completed'))
        }

        newApptId = String(bookData.appointmentId || bookData.id || bookData.appointment?.id || '')
        myQueueNumber = Number(bookData.queueNumber || bookData.appointment?.queueNumber || 1)
      } catch (serverErr: any) {
        if (serverErr?.message && !serverErr.message.includes('fetch') && !serverErr.message.includes('Network')) {
          throw serverErr
        }
        // Never bypass server-side branch, subscription and quota validation.
        // A network failure must be retried, not booked directly from the browser.
        throw new Error((isRtl ? 'تعذر الاتصال بخدمة الحجز الآمنة. تأكد من الاتصال ثم حاول مرة أخرى.' : 'Unable to reach the secure booking service. Check your connection and try again.'))
      }

      if (typeof bookData?.pushRegistrationToken === 'string' && bookData.pushRegistrationToken && newApptId) {
        try {
          localStorage.setItem(`yalla_push_claim_${newApptId}`, bookData.pushRegistrationToken)
        } catch {
          // User can still track without background notification opt-in.
        }
      }

      // Auto-login local patient session convenience cache (patient_accounts provisioned server-side by /api/clinic/book)
      try {
        localStorage.setItem(
          'patient_auth',
          JSON.stringify({
            name: patientName.trim(),
            phone: cleanPhone,
            age: age.trim(),
            gender: gender || 'أنثى',
            clinicSlug: slug,
            clinicId
          })
        )
      } catch (e) {
        console.warn('Could not write patient session:', e)
      }

      toast.success((isRtl ? `تم تأكيد الحجز بنجاح! رقم دورك: #${myQueueNumber}` : `Booking confirmed! Your queue number: #${myQueueNumber}`))

      setBookingSuccess({
        appointmentId: newApptId,
        patientCode: bookData?.patientCode || '',
        patientFileUrl: typeof bookData?.patientFileUrl === 'string' ? bookData.patientFileUrl : '',
        bookingType: 'clinic',
        queueNumber: myQueueNumber,
        aheadCount: Number(bookData?.aheadCount ?? 0),
        effectivePosition: bookData?.effectivePosition,
        estimatedEntranceTime12H: bookData?.estimatedEntranceTime12H,
        isEstimateConfirmed: bookData?.isEstimateConfirmed,
        branchName: bookData?.branchName || branchName,
        date: bookData?.date || selectedDate,
        paymentMethod: paymentMethodLabel(paymentMethod)
      })
    } catch (err: any) {
      console.error('Booking submission error:', err)
      if (err?.message?.includes('QUOTA_EXCEEDED')) {
        const branchSchedule = selectedBranch?.weeklySchedule || clinic?.weeklySchedule || []
        const nearest = findNearestAvailableDate({
          requestedDateStr: selectedDate,
          limit: maxLimit,
          dailyCounts: { [selectedDate]: maxLimit },
          schedule: branchSchedule
        })
        if (nearest && nearest.nearestDateStr) {
          setSelectedDate(nearest.nearestDateStr)
          setAutoForwardedNotice((isRtl ? `اكتملت حجوزات هذا اليوم أثناء تسجيلك، تم اختيار أقرب يوم متاح: ${nearest.formattedDate}. يرجى تأكيد الحجز.` : `This day filled up while you were booking. The nearest available day was selected: ${nearest.formattedDate}. Please confirm your booking.`))
          setStep(3)
          toast.error((isRtl ? `اكتملت حجوزات هذا اليوم. تم اختيار أقرب موعد متاح: ${nearest.formattedDate}` : `This day is fully booked. The nearest available date was selected: ${nearest.formattedDate}`))
        } else {
          toast.error(isRtl ? CAPACITY_FULL_MESSAGE : 'This day has reached its booking limit. Please choose another date.')
        }
      } else {
        toast.error(err?.message || (isRtl ? 'حدث خطأ أثناء إتمام الحجز، يرجى المحاولة ثانيةً' : 'Something went wrong while completing the booking. Please try again.'))
      }
    } finally {
      setSubmitting(false)
    }
  }

  const stepsMeta = [
    { id: 1, label: (isRtl ? 'الفرع' : 'Branch'), Icon: MapPin },
    { id: 2, label: (isRtl ? 'الخدمة' : 'Service'), Icon: Stethoscope },
    { id: 3, label: (isRtl ? 'الموعد' : 'Date'), Icon: Calendar },
    { id: 4, label: (isRtl ? 'بيانات المريض' : 'Patient'), Icon: UserCheck },
    { id: 5, label: (isRtl ? 'طريقة الدفع' : 'Payment'), Icon: CreditCard },
    { id: 6, label: (isRtl ? 'تأكيد الحجز' : 'Confirm'), Icon: ClipboardCheck }
  ]

  // Calculate payable amount and resolve receiver credentials per branch / clinic without static dummy fallbacks
  const payableAmount = Number(selectedService?.price) || 0
  const targetInstapayHandle = (selectedBranch?.instapayHandle || clinic?.instapayHandle || clinic?.instapayAccount || '').trim()
  const targetWalletNumber = (selectedBranch?.walletNumber || clinic?.walletNumber || clinic?.vodafoneCashNumber || '').trim()

  // Payment methods enabled flags
  const allowCash = clinic?.isCashEnabled !== false
  const allowOnline = clinic?.onlinePaymentEnabled === true
  const allowInstapay = Boolean(allowOnline && (clinic?.isInstapayEnabled === true || (clinic?.isInstapayEnabled === undefined && targetInstapayHandle)))
  const allowWallet = Boolean(allowOnline && (clinic?.isWalletEnabled === true || (clinic?.isWalletEnabled === undefined && targetWalletNumber)))
  const effectiveAllowCash = allowCash || (!allowInstapay && !allowWallet)
  const activeMethodsCount = (effectiveAllowCash ? 1 : 0) + (allowInstapay ? 1 : 0) + (allowWallet ? 1 : 0)

  // Align selected paymentMethod with available options
  useEffect(() => {
    if (paymentMethod === 'cash' && !effectiveAllowCash) {
      if (allowInstapay) setPaymentMethod('instapay')
      else if (allowWallet) setPaymentMethod('wallet')
    } else if (paymentMethod === 'instapay' && !allowInstapay) {
      if (effectiveAllowCash) setPaymentMethod('cash')
      else if (allowWallet) setPaymentMethod('wallet')
    } else if (paymentMethod === 'wallet' && !allowWallet) {
      if (effectiveAllowCash) setPaymentMethod('cash')
      else if (allowInstapay) setPaymentMethod('instapay')
    }
  }, [effectiveAllowCash, allowInstapay, allowWallet, paymentMethod])

  return (
    <Modal
      open
      onClose={onClose}
      showClose={false}
      size="sm"
      mobile="fullscreen"
      dir={dir}
      edge={false}
      aria-label={isRtl ? 'حجز موعد' : 'Book an appointment'}
      className="max-w-[440px] overflow-y-auto overscroll-contain border-slate-200/70 bg-[#F6F8FC] dark:border-slate-800 dark:bg-[#081526] sm:rounded-[32px]"
    >
        {/* Header: doctor identity on a navy stage */}
        <div className="relative shrink-0 overflow-hidden bg-gradient-to-b from-[#0B1E45] to-[#06132E] px-5 pb-6 pt-5 text-white">
          <div className="pointer-events-none absolute -top-16 start-[-40px] h-48 w-48 rounded-full bg-[#087CF4]/40 blur-3xl" />
          <div className="relative flex items-center justify-between">
            <img src="/brand/yalla-clinic/app-icon.webp" alt="" className="h-9 w-9 rounded-xl" />
            <button
              onClick={onClose}
              aria-label={isRtl ? 'إغلاق' : 'Close'}
              className="motion-press flex h-9 w-9 items-center justify-center rounded-full border border-white/15 text-white/80 hover:bg-white/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="relative mt-4 flex items-center gap-3.5">
            <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-b from-[#1A8BFF] to-[#0A6FE6] text-2xl font-black shadow-lg shadow-[#087CF4]/40">
              {String(clinic?.doctorName || clinic?.clinicName || 'Y').replace(/^(د\.|دكتور|Dr\.?)\s*/i, '').trim().charAt(0)}
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-xl font-black">
                {clinic?.doctorName ? doctorDisplayName(clinic.doctorName, isRtl) : (clinic?.clinicName || (isRtl ? 'حجز موعد جديد' : 'Book an appointment'))}
              </h3>
              <p className="truncate text-xs font-semibold text-white/60">
                {[clinic?.specialty ? tDynamic(clinic.specialty) : '', clinic?.doctorName ? clinic?.clinicName : ''].filter(Boolean).join(' • ')}
              </p>
              <p className="mt-0.5 text-xs font-black text-[#02CFF3]">{isRtl ? 'احجز في أقل من دقيقة' : 'Book in under a minute'}</p>
            </div>
          </div>
        </div>

        <div className="shrink-0 space-y-5 p-5 sm:p-6">
        {isPreview && (
          <div className="bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-400 rounded-2xl p-2.5 text-center text-xs font-bold">
            ⚡ {isRtl ? 'وضع المعاينة التفاعلية — تجربة الحجز محاكاة فقط ولا تنشئ سجلاً حقيقياً' : 'Interactive preview mode: bookings are simulated and no real record is created'}
          </div>
        )}


        {!bookingSuccess && bookingMode === 'choose' && labBookingEnabled && (
          <div className="space-y-3 py-2">
            <p className="text-xs font-bold text-center text-slate-600 dark:text-slate-300">
              {isRtl ? 'اختر نوع الحجز المطلوب' : 'Choose the type of booking'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setBookingMode('clinic')}
                className="p-4 rounded-2xl border-2 border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 hover:border-sky-500 transition-all text-start space-y-2 cursor-pointer"
              >
                <div className="w-14 h-14 rounded-2xl bg-[#087BFF] text-white flex items-center justify-center shrink-0 shadow-md shadow-[#087BFF]/25">
                  <Stethoscope className="w-7 h-7" />
                </div>
                <div className="text-sm font-black text-slate-900 dark:text-white">{isRtl ? 'حجز كشف بالعيادة' : 'Clinic Consultation'}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isRtl ? 'حجز موعد كشف طبي مع الطبيب ومتابعة دور العيادة' : 'Book a consultation with the doctor and follow the clinic queue'}
                </div>
              </button>
              <button
                type="button"
                onClick={() => setBookingMode('lab')}
                className="p-4 rounded-2xl border-2 border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30 hover:border-teal-500 transition-all text-start space-y-2 cursor-pointer"
              >
                <div className="w-14 h-14 rounded-2xl bg-[#0D9488] text-white flex items-center justify-center shrink-0 shadow-md shadow-[#0D9488]/25">
                  <FlaskConical className="w-7 h-7" />
                </div>
                <div className="text-sm font-black text-slate-900 dark:text-white">{isRtl ? 'حجز تحليل بالمعمل' : 'Lab Test Booking'}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isRtl ? 'حجز تحاليل طبية بطابور مستقل للمعمل وإرشادات التحضير' : 'Book lab tests with a separate lab queue and preparation instructions'}
                </div>
              </button>
            </div>
          </div>
        )}

        {!bookingSuccess && bookingMode === 'lab' && labBookingEnabled && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setBookingMode('choose')}
                className="text-xs font-bold text-slate-500 hover:text-slate-800 flex items-center gap-1 cursor-pointer"
              >
                <ArrowRight className="w-3.5 h-3.5 ltr:rotate-180" />
                {isRtl ? 'رجوع لاختيار نوع الحجز' : 'Back to booking type'}
              </button>
              <span className="text-xs font-black text-teal-700 bg-teal-50 border border-teal-200 px-2.5 py-1 rounded-full">
                {isRtl ? 'طابور المعمل المستقل' : 'Separate lab queue'}
              </span>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-black text-slate-800 dark:text-slate-200 block">
                {isRtl ? 'اختر التحاليل المطلوبة' : 'Select the required tests'}
              </label>
              {labTestsLoading ? (
                <div className="p-4 text-center text-xs text-slate-500">{isRtl ? 'جاري تحميل قائمة التحاليل...' : 'Loading lab tests...'}</div>
              ) : labTests.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 text-center">
                  {isRtl ? 'يمكنك إرسال حجز المعمل وسيتم تحديد التحاليل عند الاستقبال.' : 'You can submit the lab booking and the tests will be selected at reception.'}
                </div>
              ) : (
                <div className="max-h-44 overflow-y-auto space-y-1.5 pe-1">
                  {labTests.map((t) => {
                    const checked = selectedLabTests.some((x) => x.id === t.id)
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() =>
                          setSelectedLabTests((prev) =>
                            checked ? prev.filter((x) => x.id !== t.id) : [...prev, t]
                          )
                        }
                        className={`w-full p-2.5 rounded-xl border text-start flex items-center justify-between transition cursor-pointer ${
                          checked
                            ? 'border-teal-500 bg-teal-50/80 dark:bg-teal-950/30'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800'
                        }`}
                      >
                        <div>
                          <div className="text-xs font-bold text-slate-900 dark:text-white">{t.name}</div>
                          {t.prepInstructions && (
                            <div className="text-[10px] text-amber-700 dark:text-amber-400">
                              {isRtl ? 'تحضير:' : 'Preparation:'} {t.prepInstructions}
                            </div>
                          )}
                        </div>
                        {showPrices && (
                          <span className="text-xs font-black text-teal-700 dark:text-teal-300">
                            {Number(t.price || 0)} {currency}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">{isRtl ? 'اسم المريض' : 'Patient name'}</label>
                <input
                  type="text"
                  value={patientName}
                  onChange={(e) => setPatientName(e.target.value)}
                  placeholder={isRtl ? 'الاسم الثلاثي' : 'Full name'}
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">{isRtl ? 'رقم الهاتف' : 'Phone number'}</label>
                <input
                  type="tel"
                  value={patientPhone}
                  onChange={(e) => setPatientPhone(e.target.value)}
                  placeholder="01xxxxxxxxx"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">{isRtl ? 'التاريخ (بتوقيت القاهرة)' : 'Date (Cairo time)'}</label>
              <input
                type="date"
                value={labDate}
                min={getCairoDateString()}
                onChange={(e) => setLabDate(e.target.value || getCairoDateString())}
                className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold"
              />
            </div>

            <button
              type="button"
              disabled={labBookingSubmitting || !patientName.trim() || !patientPhone.trim()}
              onClick={async () => {
                const chosenDate = labDate || getCairoDateString()
                if (isPreview) {
                  setBookingSuccess({
                    appointmentId: 'preview-lab',
                    patientCode: 10001,
                    bookingType: 'lab',
                    queueNumber: 1,
                    aheadCount: 0,
                    branchName: selectedBranch?.name || 'الفرع الرئيسي',
                    date: chosenDate,
                    paymentMethod: 'cash',
                    serviceName: selectedLabTests.map((t) => t.name).join(' + ') || 'تحليل معملي',
                    servicePrice: selectedLabTests.reduce((s, t) => s + Number(t.price || 0), 0),
                  })
                  return
                }
                setLabBookingSubmitting(true)
                try {
                  const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab/book`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      patientName: patientName.trim(),
                      patientPhone: patientPhone.trim(),
                      branchId: selectedBranch?.id || 'main',
                      branchName: selectedBranch?.name || 'الفرع الرئيسي',
                      date: chosenDate,
                      tests: selectedLabTests.map((t) => ({
                        testId: t.id,
                        testName: t.name,
                        testCode: t.code || 'LAB',
                        price: Number(t.price || 0),
                      })),
                    }),
                  })
                  const data = await res.json().catch(() => ({}))
                  if (!res.ok || !data?.success) {
                    throw new Error(data?.error || (isRtl ? 'تعذر إتمام حجز المعمل' : 'Lab booking could not be completed'))
                  }
                  toast.success((isRtl ? `تم تأكيد حجز المعمل بنجاح! رقم دورك: #${data.labQueueNumber}` : `Lab booking confirmed! Your queue number: #${data.labQueueNumber}`))
                  setBookingSuccess({
                    appointmentId: data.order?.id || 'lab',
                    patientCode: data.patientCode || '',
                    bookingType: 'lab',
                    queueNumber: Number(data.labQueueNumber || 1),
                    aheadCount: 0,
                    branchName: selectedBranch?.name || 'الفرع الرئيسي',
                    date: data.orderDate || chosenDate,
                    paymentMethod: 'cash',
                    serviceName: selectedLabTests.map((t) => t.name).join(' + ') || 'تحليل معملي',
                    servicePrice: selectedLabTests.reduce((s, t) => s + Number(t.price || 0), 0),
                  })
                } catch (err: any) {
                  toast.error(err?.message || (isRtl ? 'حدث خطأ أثناء حجز المعمل' : 'Something went wrong while booking the lab test'))
                } finally {
                  setLabBookingSubmitting(false)
                }
              }}
              className="w-full h-11 rounded-2xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white font-black text-sm shadow-lg shadow-teal-600/20 cursor-pointer"
            >
              {labBookingSubmitting
                ? (isRtl ? 'جاري تأكيد حجز المعمل...' : 'Confirming lab booking...')
                : (isRtl ? 'تأكيد حجز المعمل' : 'Confirm Lab Booking')}
            </button>
          </div>
        )}

        {(bookingMode === 'clinic' || bookingSuccess) && (
        <>
        {/* Stepper: segmented progress */}
        {!bookingSuccess && (
          <div className="space-y-2">
            <div className="flex gap-1.5" dir={dir}>
              {stepsMeta.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  aria-label={label}
                  onClick={() => id < step && setStep(id)}
                  className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${id <= step ? 'bg-[#087CF4]' : 'bg-slate-200 dark:bg-slate-700'} ${id < step ? 'cursor-pointer' : 'cursor-default'}`}
                />
              ))}
            </div>
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
              {isRtl ? `خطوة ${step} من ${stepsMeta.length}` : `Step ${step} of ${stepsMeta.length}`}
              <span className="text-slate-400"> • </span>
              <span className="text-slate-800 dark:text-slate-200">{stepsMeta.find((x) => x.id === step)?.label}</span>
            </p>
          </div>
        )}

        {/* Step Content */}
        {bookingSuccess ? (
          <div className="yc-reveal space-y-4 text-start" data-booking-success>
            {/* 1. Confirmation */}
            <div className="flex flex-col items-center gap-2 text-center">
              <PatientSuccessCheckmark size={56} />
              <h4 className="text-xl font-black text-slate-900 dark:text-white">{isRtl ? 'تم تأكيد حجزك' : 'Your booking is confirmed'}</h4>
              <div className="flex flex-wrap items-center justify-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
                  <MapPin className="size-3.5 text-[#087CF4]" />{tDynamic(bookingSuccess.branchName)}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 tabular-nums ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
                  <Calendar className="size-3.5 text-[#087CF4]" />{bookingSuccess.date}
                </span>
              </div>
            </div>

            {/* 2. Ticket: queue number + code, then the details */}
            <div className="overflow-hidden rounded-3xl bg-white shadow-[0_10px_30px_-12px_rgba(6,26,56,0.25)] ring-1 ring-slate-200/80 dark:bg-slate-900 dark:ring-slate-800">
              <div className="flex items-center justify-between gap-4 bg-gradient-to-b from-[#0B1E45] to-[#06132E] p-5 text-white">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white/60">{isRtl ? 'رقم دورك' : 'Your queue number'}</div>
                  <div className="mt-1 font-mono text-5xl font-black leading-none tabular-nums" dir="ltr">#{bookingSuccess.queueNumber}</div>
                  <div className="mt-2 text-xs font-bold text-[#77E7FF]">
                    {bookingSuccess.aheadCount === 0
                      ? (isRtl ? 'أنت الأول في الدور' : 'You are first in line')
                      : (isRtl ? `قبلك ${bookingSuccess.aheadCount} في الدور` : `${bookingSuccess.aheadCount} ahead of you`)}
                  </div>
                </div>
                {(bookingSuccess.patientCode || bookingSuccess.appointmentId) && (
                  <div className="shrink-0 rounded-2xl bg-white p-2 [&_svg]:h-auto [&_svg]:max-w-[132px]">
                    {/* QR = signed link to the patient's own file; barcode mode keeps the plain code for desk scanners. */}
                    <BarcodeSvg
                      value={
                        clinic?.patientCodeType !== 'barcode' && bookingSuccess.patientFileUrl
                          ? getClinicUrl(slug, `/patient/open?${bookingSuccess.patientFileUrl.split('?')[1] || ''}`, clinic?.customDomain)
                          : String(bookingSuccess.patientCode || bookingSuccess.appointmentId)
                      }
                      mode={clinic?.patientCodeType === 'barcode' ? 'barcode' : 'qr'}
                      height={44}
                      showText={Boolean(bookingSuccess.patientCode) && clinic?.patientCodeType === 'barcode'}
                    />
                  </div>
                )}
              </div>
              <div className="relative h-0 border-t-2 border-dashed border-slate-200 dark:border-slate-700">
                <span className="absolute -top-3 -start-3 size-6 rounded-full bg-[#F6F8FC] dark:bg-[#081526]" />
                <span className="absolute -top-3 -end-3 size-6 rounded-full bg-[#F6F8FC] dark:bg-[#081526]" />
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 p-5 text-sm">
                <div className="min-w-0">
                  <dt className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{isRtl ? 'نوع الحجز' : 'Booking type'}</dt>
                  <dd className="mt-0.5 font-black text-slate-900 dark:text-white">
                    {bookingSuccess.bookingType === 'lab'
                      ? (isRtl ? 'معمل تحاليل' : 'Lab tests')
                      : (isRtl ? 'كشف بالعيادة' : 'Clinic visit')}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{isRtl ? 'طريقة الدفع' : 'Payment'}</dt>
                  <dd className="mt-0.5 font-black text-slate-900 dark:text-white">
                    {bookingSuccess.paymentMethod === 'cash' ? paymentMethodLabel('cash') : bookingSuccess.paymentMethod}
                  </dd>
                </div>
                {bookingSuccess.estimatedEntranceTime12H && (
                  <div className="min-w-0">
                    <dt className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{isRtl ? 'الدخول المتوقع' : 'Estimated entry'}</dt>
                    <dd className="mt-0.5 inline-flex items-center gap-1 font-black text-[#0D9488] tabular-nums">
                      <Clock className="size-3.5" />{bookingSuccess.estimatedEntranceTime12H}
                    </dd>
                  </div>
                )}
                {bookingSuccess.patientCode && clinic?.showPatientCodeInBooking !== false && (
                  <div className="min-w-0">
                    <dt className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{isRtl ? 'كود المريض' : 'Patient code'}</dt>
                    <dd className="mt-0.5 font-mono font-black text-slate-900 dark:text-white" dir="ltr">{bookingSuccess.patientCode}</dd>
                  </div>
                )}
              </dl>
            </div>

            {/* 2b. Patient file sign-in: username = code, password = mobile */}
            {bookingSuccess.patientCode && bookingSuccess.bookingType !== 'lab' && (
              <div className="rounded-2xl bg-[#087CF4]/[0.06] p-4 ring-1 ring-[#087CF4]/15 dark:bg-[#087CF4]/10">
                <div className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white">
                  <FolderHeart className="size-4 text-[#087CF4]" />
                  {isRtl ? 'اتعملك ملف طبي في العيادة' : 'Your medical file is ready'}
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <dt className="font-bold text-slate-500 dark:text-slate-400">{isRtl ? 'اسم المستخدم' : 'Username'}</dt>
                    <dd className="mt-0.5 font-mono text-base font-black tabular-nums text-slate-900 dark:text-white" dir="ltr">{bookingSuccess.patientCode}</dd>
                  </div>
                  <div>
                    <dt className="font-bold text-slate-500 dark:text-slate-400">{isRtl ? 'كلمة السر' : 'Password'}</dt>
                    <dd className="mt-0.5 font-black text-slate-900 dark:text-white">{isRtl ? 'رقم موبايلك' : 'Your mobile number'}</dd>
                  </div>
                </dl>
                <p className="mt-2 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  {isRtl ? 'امسح الـ QR أو دوس الزرار تحت عشان تفتح ملفك. متشاركش الكود مع حد.' : 'Scan the QR or tap the button below to open your file. Keep the code private.'}
                </p>
              </div>
            )}

            {/* 3. Lock-screen alerts */}
            <PatientPushNotificationManager
              clinicId={clinic?.id}
              clinicSlug={slug}
              appointmentId={bookingSuccess.appointmentId}
              patientPhone={patientPhone}
              compact
            />

            {/* 4. Next steps */}
            <div className="space-y-2.5">
              {bookingSuccess.patientCode && bookingSuccess.bookingType !== 'lab' && (
                <Link
                  href={bookingSuccess.patientFileUrl || `/clinic/${slug}/patient/login?code=${encodeURIComponent(String(bookingSuccess.patientCode))}`}
                  onClick={onClose}
                  className="motion-press flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#0B1E45] text-sm font-black text-white shadow-lg shadow-[#0B1E45]/20 transition-colors hover:bg-[#13285A] dark:bg-white dark:text-[#0B1E45] dark:hover:bg-slate-100"
                >
                  <FolderHeart className="size-4" />
                  <span>{isRtl ? 'افتح ملفي الطبي' : 'Open my medical file'}</span>
                </Link>
              )}
              <Link
                href={`/clinic/${slug}/track/${bookingSuccess.appointmentId}`}
                onClick={onClose}
                className="motion-press flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#087CF4] text-sm font-black text-white shadow-lg shadow-[#087CF4]/25 transition-colors hover:bg-[#0769D1]"
              >
                <span>{isRtl ? 'تابع دورك مباشر' : 'Track your turn live'}</span>
                <ExternalLink className="size-4" />
              </Link>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                  const trackUrl = getClinicUrl(slug, `/track/${bookingSuccess.appointmentId}`, clinic?.customDomain)
                  const clinicHomepageUrl = getClinicUrl(slug, '', clinic?.customDomain)
                  const message = formatBookingWhatsAppMessage({
                    clinicName: clinic?.clinicName || 'العيادة',
                    patientName: patientName.trim(),
                    date: bookingSuccess.date,
                    serviceName: selectedService?.name || 'كشف',
                    queueNumber: bookingSuccess.queueNumber,
                    price: selectedService?.price || 0,
                    trackUrl,
                    clinicHomepageUrl,
                  })
                  openManualWhatsAppChat({
                    phone: patientPhone,
                    message,
                  })
                }}
                  className="motion-press flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 px-2 text-xs font-black text-white transition-colors hover:bg-emerald-500 cursor-pointer"
                >
                  <MessageSquare className="size-4 shrink-0" />
                  <span className="truncate">{isRtl ? 'ابعت التفاصيل واتساب' : 'Send on WhatsApp'}</span>
                </button>
                <a
                  href={getClinicUrl(slug, '', clinic?.customDomain)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={onClose}
                  className="motion-press flex h-11 items-center justify-center gap-1.5 rounded-2xl bg-white px-2 text-xs font-black text-slate-800 ring-1 ring-slate-200 transition-colors hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-100 dark:ring-slate-700"
                >
                  <Globe className="size-4 shrink-0 text-[#087CF4]" />
                  <span className="truncate">{isRtl ? 'موقع العيادة' : 'Clinic website'}</span>
                </a>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="h-10 w-full rounded-2xl text-xs font-bold text-slate-500 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {isRtl ? 'إغلاق' : 'Close'}
              </button>
            </div>
          </div>
        ) : (
          <div className="min-h-[290px] flex flex-col justify-between">
            <PatientAnimatedStepPanel stepKey={step}>
            {/* STEP 1: BRANCH SELECTION (Using Facility Photo, never doctor portrait) */}
            {step === 1 && (
              <div className="space-y-4">
                <h4 className="text-center font-extrabold text-slate-800 dark:text-slate-100 text-sm">{isRtl ? 'اختر الفرع المناسب' : 'Choose a branch'}</h4>
                {branchCatalogStatus === 'loading' && <p className="text-center text-xs text-slate-500">{isRtl ? 'جارٍ التأكد من الفروع المتاحة...' : 'Checking available branches...'}</p>}
                {branchCatalogStatus === 'error' && <p className="text-center text-xs text-rose-600">{isRtl ? 'تعذر التأكد من حالة الفروع. أغلق نافذة الحجز وأعد المحاولة.' : 'Unable to verify branch status. Close the booking window and try again.'}</p>}
                {branchCatalogStatus === 'ready' && branches.length === 0 && <p className="text-center text-sm font-bold text-rose-600">{isRtl ? 'لا توجد فروع متاحة للحجز حالياً. تواصل مع العيادة.' : 'No branches are currently available for booking. Please contact the clinic.'}</p>}
                <div className={`grid ${branches.length === 1 ? 'grid-cols-1 max-w-[240px] mx-auto' : branches.length === 2 ? 'grid-cols-2 max-w-[360px] mx-auto' : 'grid-cols-3'} gap-2.5`}>
                  {branches.map((b: any) => {
                    const isSelected = selectedBranch?.id === b.id || selectedBranch?.name === b.name
                    const isBranchOpen = b.isOpen !== false
                    return (
                      <div
                        key={b.id || b.name}
                        onClick={() => {
                          if (!isBranchOpen) {
                            toast.error((isRtl ? 'عذراً، هذا الفرع مغلق حالياً ولا يستقبل حجوزات' : 'Sorry, this branch is currently closed and not accepting bookings'))
                            return
                          }
                          setSelectedBranch(b)
                        }}
                        className={`rounded-2xl p-2 bg-white dark:bg-slate-800 border-2 ${
                          !isBranchOpen
                            ? 'opacity-60 cursor-not-allowed border-rose-200 dark:border-rose-900/50'
                            : isSelected
                            ? 'cursor-pointer border-sky-500 shadow-md ring-2 ring-sky-400/30 hover:-translate-y-1'
                            : 'cursor-pointer border-slate-100 dark:border-slate-700 hover:-translate-y-1'
                        } flex flex-col items-center text-center relative transition-all`}
                      >
                        <div className="w-full h-20 rounded-xl overflow-hidden mb-2 bg-sky-100 dark:bg-slate-700 relative">
                          {b.image ? (
                            <img
                              src={b.image}
                              alt={tDynamic(b.name)}
                              loading="eager"
                              decoding="async"
                              className="w-full h-full object-cover transition-transform duration-300"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-sky-400">
                              <MapPin className="w-6 h-6 opacity-60" />
                            </div>
                          )}
                        </div>
                        <div className="font-black text-slate-900 dark:text-white text-[11px] leading-tight">{tDynamic(b.name)}</div>
                        <div className="text-[10px] text-slate-400 mt-0.5">{b.sub || b.address}</div>
                        <span className={`mt-2 px-2 py-0.5 rounded-full text-[9px] font-extrabold border ${
                          isBranchOpen
                            ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
                            : 'bg-rose-50 dark:bg-rose-950 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800'
                        }`}>
                          {isBranchOpen ? (isRtl ? 'متاح للحجز' : 'Open for booking') : (isRtl ? 'مغلق مؤقتاً' : 'Temporarily closed')}
                        </span>
                        {isSelected && isBranchOpen && (
                          <span className="absolute -bottom-2 -end-2 w-5 h-5 rounded-full bg-sky-600 text-white flex items-center justify-center text-[10px] shadow">
                            <Check className="w-3 h-3" />
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* STEP 2: SERVICE SELECTION (Respecting clinic hidePrices setting) */}
            {step === 2 && (
              <div className="space-y-2.5">
                <h4 className="text-center font-extrabold text-slate-800 dark:text-slate-100 text-sm">{isRtl ? 'اختر نوع الكشف أو الخدمة' : 'Choose a consultation type or service'}</h4>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {defaultServices.map((s: any) => {
                    const active = selectedService?.name === s.name || selectedService?.id === s.id
                    return (
                      <div
                        key={s.id || s.name}
                        role="radio"
                        aria-checked={active}
                        tabIndex={0}
                        onClick={() => setSelectedService(s)}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedService(s) } }}
                        className={`motion-press cursor-pointer p-4 rounded-2xl border-2 ${
                          active
                            ? 'border-[#087CF4] bg-white dark:bg-sky-950/40 shadow-md shadow-[#087CF4]/10'
                            : 'border-transparent bg-white dark:bg-slate-800 shadow-2xs'
                        } flex items-center justify-between gap-3 transition-colors hover:border-sky-300`}
                      >
                        <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${active ? 'border-[#087CF4]' : 'border-slate-300 dark:border-slate-600'}`}>
                          {active && <span className="h-2.5 w-2.5 rounded-full bg-[#087CF4]" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="font-black text-base text-slate-900 dark:text-white">
                            {tDynamic(s.name)}
                            {s.isUrgent && <span className="text-rose-600 font-black ms-1">{isRtl ? '(أولوية قصوى)' : '(Top priority)'}</span>}
                          </div>
                          {s.duration && <div className="text-[10px] text-slate-400">{isRtl ? 'المدة:' : 'Duration:'} {tDynamic(s.duration)}</div>}
                        </div>
                        {showPrices && (
                          <span className="shrink-0 font-black text-base text-slate-900 dark:text-white">
                            {s.price} <span className="text-xs text-slate-500">{currency}</span>
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* STEP 3: QUICK DATE SELECTION & MAX QUOTA CHECK */}
            {step === 3 && (
              <div className="space-y-4">
                <h4 className="text-center font-extrabold text-slate-800 dark:text-slate-100 text-sm">{isRtl ? 'اختر يوم الكشف' : 'Choose a consultation day'}</h4>

                {/* Quick Days Grid */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-200">
                      {isRtl ? 'أيام الحجز المتاحة' : 'Available booking days'}
                    </label>
                    {maxLimit > 0 && (
                      <span className="text-[10px] text-slate-400 font-bold">
                        {isRtl ? `الحد اليومي: ${maxLimit} كشوفات` : `Daily limit: ${maxLimit} consultations`}
                      </span>
                    )}
                  </div>
                  {/* Auto forward notice banner */}
                  {autoForwardedNotice && (
                    <div className="mb-3 p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-start gap-2.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                      <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                      <div>{autoForwardedNotice}</div>
                    </div>
                  )}

                  {calendarDays.length === 0 ? (
                    <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-center space-y-1.5 my-2">
                      <p className="text-xs sm:text-sm font-black text-rose-700 dark:text-rose-300">
                        {isRtl ? 'لا توجد مواعيد متاحة حاليًا' : 'No appointments are available right now'}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {isRtl ? 'اكتمل عدد الحجوزات المتاحة لجميع الأيام في فترة الحجز المسموحة. يرجى المتابعة لاحقاً أو التواصل مع العيادة.' : 'All days in the booking window are fully booked. Please check back later or contact the clinic.'}
                      </p>
                    </div>
                  ) : (
                    <div className={`grid ${calendarDays.length === 1 ? 'grid-cols-1 max-w-[220px] mx-auto' : 'grid-cols-2 sm:grid-cols-3'} gap-2.5`}>
                      {calendarDays.map((d) => {
                        const isSelected = selectedDate === d.iso
                        const isSelectable = d.isSelectable
                        return (
                          <button
                            key={d.iso}
                            type="button"
                            disabled={!isSelectable}
                            onClick={() => {
                              if (isSelectable) {
                                setSelectedDate(d.iso)
                                setAutoForwardedNotice('')
                              }
                            }}
                            className={`p-2.5 rounded-2xl border-2 text-center transition-all flex flex-col items-center justify-center relative ${
                              !isSelectable
                                ? 'opacity-65 border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800/40 cursor-not-allowed'
                                : isSelected
                                ? 'motion-press border-transparent bg-[#087CF4] text-white shadow-lg shadow-[#087CF4]/30 cursor-pointer [&_*]:!text-white'
                                : 'motion-press border-transparent bg-white dark:bg-slate-800 shadow-2xs hover:border-sky-300 cursor-pointer'
                            }`}
                          >
                            <div className="flex items-center justify-between w-full px-0.5">
                              <span className={`text-xs font-black ${isSelected ? 'text-sky-600 dark:text-sky-400' : 'text-slate-900 dark:text-white'}`}>
                                {d.label}
                              </span>
                              <span className={`text-[9px] font-black px-1.5 py-0.5 rounded-full border ${
                                d.status === 'available'
                                  ? isSelected
                                    ? 'bg-sky-500/20 text-sky-700 dark:text-sky-300 border-sky-500/30'
                                    : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                                  : d.status === 'full'
                                  ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
                                  : d.status === 'reception_ended'
                                  ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20'
                                  : 'bg-muted text-muted-foreground border-border'
                              }`}>
                                {d.statusLabel}
                              </span>
                            </div>
                            <span className="text-[10px] font-bold text-slate-400 mt-1 font-mono">
                              {d.subLabel}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                  {isTodayOnly && (
                    <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-center text-[10.5px] font-bold text-amber-700 dark:text-amber-400">
                      ⚡ {isRtl ? 'تنبيه: الحجز متاح لليوم الحالي فقط بتعليمات العيادة' : 'Note: per clinic policy, booking is available for today only'}
                    </div>
                  )}
                </div>

                {/* Live Queue & Estimated Wait Box */}
                <div className="p-3.5 rounded-2xl bg-gradient-to-r from-sky-50 to-blue-50 dark:from-[#091b34] dark:to-[#07162d] border border-sky-200 dark:border-sky-500/25 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center">
                        <Clock className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                          {selectedDate > getCairoDateString()
                            ? (isRtl ? `دورك المتوقع لتاريخ ${selectedDate}` : `Your expected turn on ${selectedDate}`)
                            : (isRtl ? 'دورك المتوقع لهذا اليوم' : 'Your expected turn today')}
                        </div>
                        <div className="text-sm font-black text-slate-900 dark:text-white font-mono">
                          {isEstimating ? (isRtl ? 'جاري الحساب...' : 'Calculating...') : (isRtl ? `دور رقم #${estimatedQueueNumber}` : `Queue #${estimatedQueueNumber}`)}
                        </div>
                      </div>
                    </div>
                    <div className="text-end">
                      <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                        {selectedDate > getCairoDateString() ? (isRtl ? 'حالة الحجز' : 'Booking status') : (isRtl ? 'الوقت التقريبي للدخول' : 'Estimated entry time')}
                      </div>
                      <div className="text-xs font-black text-sky-600 dark:text-sky-400">
                        {selectedDate > getCairoDateString()
                          ? (isRtl ? 'حجز مسبق مؤكد' : 'Advance booking confirmed')
                          : estimatedWaitMins > 0
                          ? (isRtl ? `~ ${estimatedWaitMins} دقيقة` : `~ ${estimatedWaitMins} min`)
                          : (isRtl ? 'أنت التالي بالدور' : 'You are next')}
                      </div>
                    </div>
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 border-t border-sky-100 dark:border-slate-800 pt-1.5">
                    * {isRtl ? 'يتم حساب رقم الدور والوقت فورياً وبشكل تسلسلي وفقاً للحجوزات المسجلة.' : 'Queue number and time are calculated instantly and in sequence based on existing bookings.'}
                  </p>
                </div>
              </div>
            )}

            {/* STEP 4: PATIENT FORM (Without birth date) */}
            {step === 4 && (
              <div className="space-y-3">
                <div className="text-xs font-extrabold text-sky-600 dark:text-sky-400">+ {isRtl ? 'بيانات المريض الأساسية' : 'Basic patient details'}</div>
                <div>
                  <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                    {isRtl ? 'الاسم الكامل للمريض' : 'Patient full name'} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={patientName}
                    onChange={(e) => setPatientName(e.target.value)}
                    placeholder={isRtl ? 'مثال: محمد أحمد علي' : 'e.g. Mohamed Ahmed Ali'}
                    className="w-full px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:border-sky-500 focus:bg-white outline-none text-sm font-bold text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                    {isRtl ? 'رقم الهاتف المحمول (واتساب)' : 'Mobile number (WhatsApp)'} <span className="text-rose-500">*</span>
                  </label>
                  <PhoneInputWithCountry
                    value={patientPhone}
                    onChange={(fullNumber, country, localNum) => {
                      setPatientPhone(fullNumber)
                      setSelectedCountry(country)
                      validatePhoneInput(fullNumber, country, false)
                    }}
                    hasError={phoneError}
                    errorMessage={phoneErrorMsg}
                    size="md"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                      {isRtl ? 'السن (بالسنوات)' : 'Age (years)'}
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="120"
                      value={age}
                      onChange={(e) => setAge(e.target.value)}
                      placeholder={isRtl ? 'مثال: 28' : 'e.g. 28'}
                      className="w-full px-3 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:border-sky-500 outline-none text-sm font-bold text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                      {isRtl ? 'النوع' : 'Gender'}
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setGender('ذكر')}
                        className={`py-2 rounded-xl font-extrabold text-xs transition-all cursor-pointer ${
                          gender === 'ذكر'
                            ? 'bg-sky-600 text-white shadow-md'
                            : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {isRtl ? 'ذكر' : 'Male'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setGender('أنثى')}
                        className={`py-2 rounded-xl font-extrabold text-xs transition-all cursor-pointer ${
                          gender === 'أنثى'
                            ? 'bg-sky-600 text-white shadow-md'
                            : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {isRtl ? 'أنثى' : 'Female'}
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label htmlFor="booking-complaint" className="flex items-center justify-between text-xs font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                    <span>{isRtl ? 'الشكوى أو سبب الزيارة' : 'Complaint or reason for visit'}</span>
                    <span className="text-[10px] font-bold text-slate-400">{isRtl ? 'اختياري' : 'Optional'}</span>
                  </label>
                  <textarea
                    id="booking-complaint"
                    rows={2}
                    maxLength={500}
                    value={complaint}
                    onChange={(e) => setComplaint(e.target.value)}
                    placeholder={isRtl ? 'مثال: صداع ودوخة من يومين' : 'e.g. Headache and dizziness for two days'}
                    className="w-full resize-none px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:border-sky-500 focus:bg-white dark:focus:bg-slate-800 outline-none text-sm font-semibold leading-relaxed text-slate-900 dark:text-white"
                  />
                  <p className="mt-1 text-[11px] font-semibold text-slate-400">{isRtl ? 'بتوصل للدكتور بس، عشان يكون عارف حالتك قبل ما تدخل.' : 'Only the doctor and reception see it, so the doctor knows your case before you go in.'}</p>
                </div>

                {/* Optional Residential Area */}
                <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800">
                  <ResidentialAreaSelector
                    value={residence}
                    onChange={setResidence}
                    showLocationButton={true}
                    compact={false}
                    defaultSource="manual"
                  />
                </div>
              </div>
            )}

            {/* STEP 5: PAYMENT METHODS (With Transfer Amount, Clinic Transfer Target & Sender Input) */}
            {step === 5 && (
              <div className="space-y-4">
                <div className="text-center">
                  <h4 className="font-extrabold text-slate-800 dark:text-slate-100 text-sm">{isRtl ? 'اختر طريقة الدفع' : 'Choose a payment method'}</h4>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {effectiveAllowCash && (allowInstapay || allowWallet)
                      ? (isRtl ? 'يمكنك الدفع كاش في العيادة أو إلكترونياً' : 'You can pay cash at the clinic or online')
                      : effectiveAllowCash
                      ? (isRtl ? 'الدفع نقداً عند الحضور بالعيادة' : 'Pay cash when you arrive at the clinic')
                      : (isRtl ? 'يرجى إتمام التحويل الإلكتروني لتأكيد الحجز' : 'Please complete the online transfer to confirm your booking')}
                  </p>
                </div>

                {/* Payment Methods Cards */}
                <div className={`grid ${activeMethodsCount === 3 ? 'grid-cols-3' : activeMethodsCount === 2 ? 'grid-cols-2' : 'grid-cols-1'} gap-2`}>
                  {effectiveAllowCash && (
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('cash')}
                      className={`p-3 rounded-2xl border-2 text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                        paymentMethod === 'cash'
                          ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 shadow-md ring-2 ring-emerald-400/20'
                          : 'border-slate-100 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-emerald-300'
                      }`}
                    >
                      <Banknote className="w-5 h-5 text-emerald-600 mb-1" />
                      <span className="text-xs font-black text-slate-900 dark:text-white">{isRtl ? 'كاش بالعيادة' : 'Cash at Clinic'}</span>
                      <span className="text-[9px] text-slate-400 mt-0.5">{isRtl ? 'عند الحضور' : 'On arrival'}</span>
                    </button>
                  )}

                  {allowInstapay && (
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('instapay')}
                      className={`p-3 rounded-2xl border-2 text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                        paymentMethod === 'instapay'
                          ? 'border-purple-500 bg-purple-50 dark:bg-purple-950/50 shadow-md ring-2 ring-purple-400/20'
                          : 'border-slate-100 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-purple-300'
                      }`}
                    >
                      <CreditCard className="w-5 h-5 text-purple-600 mb-1" />
                      <span className="text-xs font-black text-slate-900 dark:text-white">InstaPay</span>
                      <span className="text-[9px] text-slate-400 mt-0.5">{isRtl ? 'تحويل فوري' : 'Instant transfer'}</span>
                    </button>
                  )}

                  {allowWallet && (
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('wallet')}
                      className={`p-3 rounded-2xl border-2 text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                        paymentMethod === 'wallet'
                          ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/50 shadow-md ring-2 ring-rose-400/20'
                          : 'border-slate-100 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-rose-300'
                      }`}
                    >
                      <Wallet className="w-5 h-5 text-rose-600 mb-1" />
                      <span className="text-xs font-black text-slate-900 dark:text-white">{isRtl ? 'محفظة ذكية' : 'Mobile Wallet'}</span>
                      <span className="text-[9px] text-slate-400 mt-0.5">{isRtl ? 'كاش / محافظ' : 'Cash / wallets'}</span>
                    </button>
                  )}
                </div>

                {/* InstaPay Details Box */}
                {paymentMethod === 'instapay' && (
                  <div className="p-4 rounded-2xl bg-purple-50 dark:bg-purple-950/40 border-2 border-purple-200 dark:border-purple-800 space-y-3.5">
                    {!targetInstapayHandle ? (
                      <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-bold leading-relaxed space-y-1">
                        <p className="flex items-center gap-1.5 font-black">
                          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                          <span>{isRtl ? 'بيانات InstaPay غير متوفرة لهذا الفرع' : 'InstaPay details are not available for this branch'}</span>
                        </p>
                        <p className="text-[11px] font-medium">{isRtl ? 'لم يتم إعداد حساب InstaPay خاص بهذا الفرع بالعيادة. يرجى اختيار الدفع نقداً بالعيادة أو التواصل مع الاستقبال.' : 'No InstaPay account is set up for this branch. Please choose cash payment at the clinic or contact reception.'}</p>
                      </div>
                    ) : (
                      <>
                        {/* Prominent Transfer Notice Callout */}
                        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-purple-200 dark:border-purple-800 shadow-xs space-y-2.5">
                          <p className="text-xs sm:text-sm font-black text-purple-950 dark:text-purple-100 leading-relaxed text-center">
                            {isRtl ? 'برجاء تحويل مبلغ' : 'Please transfer'}{' '}
                            <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-purple-100 dark:bg-purple-900/60 text-purple-700 dark:text-purple-300 font-mono font-black text-sm sm:text-base">
                              {payableAmount}
                            </span>{' '}
                            {isRtl
                              ? `جنيه مصري إلى ${targetInstapayHandle.includes('@') ? 'حساب' : 'رقم'} الاستلام:`
                              : `EGP to the receiving ${targetInstapayHandle.includes('@') ? 'account' : 'number'}:`}
                          </p>
                          <div className="text-center">
                            <span className="inline-block font-mono text-base font-black text-purple-700 dark:text-purple-300 px-3 py-1 bg-purple-50 dark:bg-purple-900/40 border border-purple-200 dark:border-purple-800 rounded-xl tracking-wider select-all" dir="ltr">
                              {targetInstapayHandle}
                            </span>
                          </div>

                          {/* Quick Action Copy Buttons */}
                          <div className="flex items-center justify-center gap-2 pt-2 border-t border-purple-100 dark:border-purple-900/50">
                            <button
                              type="button"
                              onClick={() => handleCopyText(String(payableAmount), 'amount')}
                              className="px-3 py-1.5 rounded-xl bg-purple-100 hover:bg-purple-200 dark:bg-purple-900/50 text-purple-800 dark:text-purple-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>{copiedKey === 'amount' ? (isRtl ? 'تم نسخ المبلغ ✓' : 'Amount copied ✓') : (isRtl ? `نسخ المبلغ (${payableAmount} ج.م)` : `Copy amount (${payableAmount} EGP)`)}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyText(targetInstapayHandle, 'target')}
                              className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>{copiedKey === 'target' ? (isRtl ? 'تم نسخ الحساب ✓' : 'Account copied ✓') : (isRtl ? 'نسخ حساب الاستلام' : 'Copy receiving account')}</span>
                            </button>
                          </div>
                        </div>

                        <p className="text-[11px] text-purple-800 dark:text-purple-300 font-bold text-center leading-relaxed">
                          ⚠️ {isRtl ? 'تظل حالة الدفع الإلكتروني «بانتظار التأكيد» إلى أن يؤكدها الطبيب أو الموظف المختص.' : 'Online payments remain "Pending confirmation" until the doctor or authorized staff confirms them.'}
                        </p>

                        {/* Sender Account Input */}
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                            {isRtl ? 'اسم الحساب أو رقم الهاتف الذي قمت بالتحويل منه:' : 'Account name or phone number you transferred from:'} <span className="text-rose-500">*</span>
                          </label>
                          <input
                            type="text"
                            value={transferAccount}
                            onChange={(e) => setTransferAccount(e.target.value)}
                            placeholder={isRtl ? 'مثال: أحمد محمد أو 01012345678' : 'e.g. Ahmed Mohamed or 01012345678'}
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-purple-200 dark:border-purple-700 text-xs font-bold outline-none"
                          />
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* Electronic Wallet Details Box */}
                {paymentMethod === 'wallet' && (
                  <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border-2 border-rose-200 dark:border-rose-800 space-y-3.5">
                    {!targetWalletNumber ? (
                      <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-bold leading-relaxed space-y-1">
                        <p className="flex items-center gap-1.5 font-black">
                          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                          <span>{isRtl ? 'رقم المحفظة الإلكترونية غير متوفر لهذا الفرع' : 'No e-wallet number is available for this branch'}</span>
                        </p>
                        <p className="text-[11px] font-medium">{isRtl ? 'لم يتم إعداد رقم محفظة إلكترونية خاص بهذا الفرع بالعيادة. يرجى اختيار الدفع نقداً بالعيادة أو التواصل مع الاستقبال.' : 'No e-wallet number is set up for this branch. Please choose cash payment at the clinic or contact reception.'}</p>
                      </div>
                    ) : (
                      <>
                        {/* Prominent Transfer Notice Callout */}
                        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 shadow-xs space-y-2.5">
                          <p className="text-xs sm:text-sm font-black text-rose-950 dark:text-rose-100 leading-relaxed text-center">
                            {isRtl ? 'برجاء تحويل مبلغ' : 'Please transfer'}{' '}
                            <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-rose-100 dark:bg-rose-900/60 text-rose-700 dark:text-rose-300 font-mono font-black text-sm sm:text-base">
                              {payableAmount}
                            </span>{' '}
                            {isRtl ? 'جنيه مصري إلى رقم الاستلام:' : 'EGP to the receiving number:'}
                          </p>
                          <div className="text-center">
                            <span className="inline-block font-mono text-base font-black text-rose-700 dark:text-rose-300 px-3 py-1 bg-rose-50 dark:bg-rose-900/40 border border-rose-200 dark:border-rose-800 rounded-xl tracking-wider select-all" dir="ltr">
                              {targetWalletNumber}
                            </span>
                          </div>

                          {/* Quick Action Copy Buttons */}
                          <div className="flex items-center justify-center gap-2 pt-2 border-t border-rose-100 dark:border-rose-900/50">
                            <button
                              type="button"
                              onClick={() => handleCopyText(String(payableAmount), 'amount')}
                              className="px-3 py-1.5 rounded-xl bg-rose-100 hover:bg-rose-200 dark:bg-rose-900/50 text-rose-800 dark:text-rose-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>{copiedKey === 'amount' ? (isRtl ? 'تم نسخ المبلغ ✓' : 'Amount copied ✓') : (isRtl ? `نسخ المبلغ (${payableAmount} ج.م)` : `Copy amount (${payableAmount} EGP)`)}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyText(targetWalletNumber, 'target')}
                              className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>{copiedKey === 'target' ? (isRtl ? 'تم نسخ الرقم ✓' : 'Number copied ✓') : (isRtl ? 'نسخ رقم الاستلام' : 'Copy receiving number')}</span>
                            </button>
                          </div>
                        </div>

                        <p className="text-[11px] text-rose-800 dark:text-rose-300 font-bold text-center leading-relaxed">
                          ⚠️ {isRtl ? 'تظل حالة الدفع الإلكتروني «بانتظار التأكيد» إلى أن يؤكدها الطبيب أو الموظف المختص.' : 'Online payments remain "Pending confirmation" until the doctor or authorized staff confirms them.'}
                        </p>

                        {/* Sender Account Input */}
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                            {isRtl ? 'رقم المحفظة التي قمت بالتحويل منها:' : 'Wallet number you transferred from:'} <span className="text-rose-500">*</span>
                          </label>
                          <PhoneInputWithCountry
                            value={transferAccount}
                            onChange={(fullNumber) => setTransferAccount(fullNumber)}
                            size="sm"
                          />
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* STEP 6: REVIEW & CONFIRM */}
            {step === 6 && (
              <div className="space-y-3">
                <h4 className="text-center font-extrabold text-slate-800 dark:text-slate-100 text-sm">{isRtl ? 'مراجعة وتأكيد الحجز' : 'Review & confirm booking'}</h4>
                <div className="p-4 rounded-2xl bg-white dark:bg-slate-800 border border-sky-200 dark:border-slate-700 space-y-2.5 text-xs">
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-700">
                    <span className="text-slate-400">{isRtl ? 'اسم المريض:' : 'Patient name:'}</span>
                    <strong className="text-slate-900 dark:text-white">{patientName}</strong>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-700">
                    <span className="text-slate-400">{isRtl ? 'رقم الهاتف:' : 'Phone:'}</span>
                    <strong dir="ltr">{patientPhone}</strong>
                  </div>
                  {age && (
                    <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-700">
                      <span className="text-slate-400">{isRtl ? 'السن:' : 'Age:'}</span>
                      <strong>{age} {isRtl ? 'سنة' : 'years'}</strong>
                    </div>
                  )}
                  {complaint.trim() && (
                    <div className="flex justify-between gap-3 py-1 border-b border-slate-100 dark:border-slate-700">
                      <span className="shrink-0 text-slate-400">{isRtl ? 'الشكوى:' : 'Complaint:'}</span>
                      <strong className="min-w-0 text-end break-words">{complaint.trim()}</strong>
                    </div>
                  )}
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-700">
                    <span className="text-slate-400">{isRtl ? 'الفرع:' : 'Branch:'}</span>
                    <strong className="text-sky-600">{selectedBranch?.name ? tDynamic(selectedBranch.name) : (isRtl ? 'الفرع الرئيسي' : 'Main Branch')}</strong>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-700">
                    <span className="text-slate-400">{isRtl ? 'الخدمة:' : 'Service:'}</span>
                    <strong>{tDynamic(selectedService?.name)} {showPrices ? `(${selectedService?.price} ${currency})` : ''}</strong>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-700">
                    <span className="text-slate-400">{isRtl ? 'تاريخ ويوم الكشف:' : 'Consultation date:'}</span>
                    <strong>{selectedDate}</strong>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-700">
                    <span className="text-slate-400">{isRtl ? 'طريقة الدفع:' : 'Payment method:'}</span>
                    <strong className="text-emerald-600">
                      {paymentMethodLabel(paymentMethod)}
                    </strong>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-700">
                    <span className="text-slate-400">{isRtl ? 'الدور المتوقع:' : 'Expected queue number:'}</span>
                    <strong className="text-sky-600 font-mono">#{estimatedQueueNumber}</strong>
                  </div>
                  {provisionalEntranceEstimate && (
                    <div className="flex justify-between py-1">
                      <span className="text-slate-400 flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-emerald-500" />
                        {isRtl ? 'موعد الدخول المتوقع (تقديري):' : 'Estimated entry time:'}
                      </span>
                      <strong className="text-emerald-600 dark:text-emerald-400 font-mono">{provisionalEntranceEstimate}</strong>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Footer Navigation Buttons */}
            </PatientAnimatedStepPanel>
            {step === 6 && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={whatsappConsent} onChange={(event) => setWhatsappConsent(event.target.checked)} />
                {isRtl ? 'ابعتلي على واتساب تأكيد الحجز وبيانات دخول ملفي والتذكيرات' : 'Send me the booking confirmation, my file sign-in details and reminders on WhatsApp'}
              </label>
            )}
            <div className="pt-4 flex items-center justify-between gap-3 ltr:flex-row-reverse">
              <button
                type="button"
                disabled={submitting || (step === 3 && availableDays.length === 0) || (step === 6 && !selectedDate)}
                onClick={handleNext}
                className="motion-press flex-1 h-14 px-5 rounded-2xl bg-gradient-to-b from-[#1A8BFF] to-[#0A6FE6] text-white font-black text-base flex items-center justify-center gap-2 shadow-[0_14px_36px_-10px_rgba(8,124,244,0.7)] hover:brightness-110 cursor-pointer disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{isRtl ? 'جاري تأكيد الحجز...' : 'Confirming booking...'}</span>
                  </>
                ) : (
                  <>
                    <span>{step === 6 ? (isRtl ? 'تأكيد الحجز الآن' : 'Confirm Booking') : (isRtl ? 'التالي' : 'Next')}</span>
                    <ArrowLeft className="w-4 h-4 ltr:rotate-180" />
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => (step > 1 ? setStep(step - 1) : labBookingEnabled ? setBookingMode('choose') : onClose())}
                className="motion-press h-14 px-6 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold text-sm hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                {isRtl ? 'السابق' : 'Back'}
              </button>
            </div>
          </div>
        )}
        </>
        )}
        </div>
    </Modal>
  )
}
