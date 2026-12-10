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
  FlaskConical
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
    'https://images.unsplash.com/photo-1519494026892-80bbd2d6fd0d?q=80&w=600&auto=format&fit=crop'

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
        if (!res.ok) throw new Error('تعذر تحميل حالات الفروع')
        const data = await res.json()
        if (!Array.isArray(data.branches)) throw new Error('بيانات الفروع غير صالحة')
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
      isRtl: true
    })
  }, [dailyBookingCounts, maxLimit, isTodayOnly, selectedBranch, clinic])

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
          setAutoForwardedNotice(`اكتملت حجوزات هذا اليوم، تم اختيار أقرب يوم متاح: ${availableDays[0].label} (${availableDays[0].subLabel})`)
        } else if (todayInfo.status === 'reception_ended') {
          setAutoForwardedNotice(`انتهت مواعيد استقبال الحجوزات لهذا اليوم، تم اختيار أقرب يوم متاح: ${availableDays[0].label} (${availableDays[0].subLabel})`)
        } else if (todayInfo.status === 'holiday') {
          setAutoForwardedNotice(`اليوم المحدد عطلة رسمية، تم اختيار أقرب يوم متاح: ${availableDays[0].label} (${availableDays[0].subLabel})`)
        } else if (todayInfo.status === 'paused') {
          setAutoForwardedNotice(`الحجز متوقف لهذا اليوم، تم اختيار أقرب يوم متاح: ${availableDays[0].label} (${availableDays[0].subLabel})`)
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
  }, [availableDays, calendarDays, selectedDate])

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
  const [phoneError, setPhoneError] = useState<boolean>(false)
  const [phoneErrorMsg, setPhoneErrorMsg] = useState<string>('')

  // Payment Method State
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'instapay' | 'wallet'>('cash')
  const [transferAccount, setTransferAccount] = useState<string>('')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const [whatsappConsent, setWhatsappConsent] = useState(false)
  const [submitting, setSubmitting] = useState<boolean>(false)
  const [bookingSuccess, setBookingSuccess] = useState<{
    appointmentId: string
    patientCode?: string | number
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
        isRtl: true
      })
      return res.estimatedEntranceTime12H
    } catch (e) {
      return null
    }
  }, [selectedDate, selectedBranch, selectedService, clinic])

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
      setPhoneErrorMsg(`يرجى إدخال رقم هاتف محمول صحيح لـ ${country.nameAr} (${country.placeholder})`)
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
    toast.success(keyName === 'amount' ? 'تم نسخ المبلغ بنجاح ✓' : 'تم نسخ رقم / حساب الاستلام بنجاح ✓')
    setTimeout(() => setCopiedKey(null), 2000)
  }

  const handleNext = async () => {
    if (step === 1) {
      if (branchCatalogStatus !== 'ready') {
        toast.error('لم يتم التأكد من الفروع المتاحة. حاول تحديث الصفحة.')
        return
      }
      if (!selectedBranch || !branches.some((b: any) => b.id === selectedBranch.id)) {
        toast.error('لا يوجد فرع مفتوح للحجز حالياً')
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
        toast.error('يرجى اختيار يوم الحجز')
        return
      }
      const dayCount = dailyBookingCounts[selectedDate] || 0
      if (maxLimit > 0 && dayCount >= maxLimit) {
        toast.error(`عذراً، اكتمل الحد الأقصى لحجوزات هذا اليوم (${maxLimit} كشف). يرجى اختيار يوم آخر.`)
        return
      }
      setStep(4)
      return
    }

    if (step === 4) {
      if (!patientName.trim()) {
        toast.error('يرجى إدخال اسم المريض بالكامل')
        return
      }
      if (!patientPhone.trim() || !validatePhoneInput(patientPhone, selectedCountry, true)) {
        toast.error(`يرجى إدخال رقم هاتف محمول صحيح لـ ${selectedCountry.nameAr}`)
        setPhoneError(true)
        return
      }
      setStep(5)
      return
    }

    if (step === 5) {
      if (paymentMethod === 'instapay') {
        if (!targetInstapayHandle) {
          toast.error('لم يتم إعداد بيانات InstaPay لهذا الفرع بالعيادة بعد. يرجى اختيار الدفع نقداً بالعيادة.')
          return
        }
        if (!transferAccount.trim()) {
          toast.error('يرجى إدخال اسم الحساب أو رقم الهاتف المحول منه')
          return
        }
      }
      if (paymentMethod === 'wallet') {
        if (!targetWalletNumber) {
          toast.error('لم يتم إعداد رقم المحفظة الإلكترونية لهذا الفرع بالعيادة بعد. يرجى اختيار الدفع نقداً بالعيادة.')
          return
        }
        if (!transferAccount.trim()) {
          toast.error('يرجى إدخال رقم المحفظة المحول منها')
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
        if (!branchRes.ok) throw new Error('تعذر التأكد من حالة الفرع؛ لم يتم الحجز')
        const latest = await branchRes.json()
        if (!Array.isArray(latest.branches) || !latest.branches.some(
          (b: any) => b.id === branchId && b.isOpen !== false && b.isArchived !== true
        )) {
          setStep(1)
          setSelectedBranch(null)
          setBranches(bookableBranches(latest.branches || []))
          throw new Error('هذا الفرع أُغلق أو أُوقف الحجز فيه. اختر فرعاً آخر.')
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
          estimatedEntranceTime12H: '10:15 ص',
          isEstimateConfirmed: true,
          branchName: branchName,
          date: selectedDate,
          paymentMethod: paymentMethod === 'cash' ? 'كاش بالعيادة' : paymentMethod === 'instapay' ? 'InstaPay' : 'محفظة إلكترونية'
        })
        toast.info('تمت تجربة الحجز بنجاح (وضع المعاينة) - هذا حجز افتراضي للتجربة فقط')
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
            residence: newAppt.patientResidenceSnapshot
          })
        })

        bookData = await bookRes.json().catch(() => ({}))
        if (!bookRes.ok || !bookData?.success) {
          if (bookData?.isFull || bookData?.status === 'full' || String(bookData?.error || '').includes('QUOTA_EXCEEDED')) {
            throw new Error(`QUOTA_EXCEEDED: ${bookData?.error || CAPACITY_FULL_MESSAGE}`)
          }
          throw new Error(bookData?.error || 'فشل في إتمام الحجز')
        }

        newApptId = String(bookData.appointmentId || bookData.id || bookData.appointment?.id || '')
        myQueueNumber = Number(bookData.queueNumber || bookData.appointment?.queueNumber || 1)
      } catch (serverErr: any) {
        if (serverErr?.message && !serverErr.message.includes('fetch') && !serverErr.message.includes('Network')) {
          throw serverErr
        }
        // Never bypass server-side branch, subscription and quota validation.
        // A network failure must be retried, not booked directly from the browser.
        throw new Error('تعذر الاتصال بخدمة الحجز الآمنة. تأكد من الاتصال ثم حاول مرة أخرى.')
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

      toast.success(`تم تأكيد الحجز بنجاح! رقم دورك: #${myQueueNumber}`)

      setBookingSuccess({
        appointmentId: newApptId,
        patientCode: bookData?.patientCode || '',
        bookingType: 'clinic',
        queueNumber: myQueueNumber,
        aheadCount: Number(bookData?.aheadCount ?? 0),
        effectivePosition: bookData?.effectivePosition,
        estimatedEntranceTime12H: bookData?.estimatedEntranceTime12H,
        isEstimateConfirmed: bookData?.isEstimateConfirmed,
        branchName: bookData?.branchName || branchName,
        date: bookData?.date || selectedDate,
        paymentMethod: paymentMethod === 'cash' ? 'كاش بالعيادة' : paymentMethod === 'instapay' ? 'InstaPay' : 'محفظة إلكترونية'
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
          setAutoForwardedNotice(`اكتملت حجوزات هذا اليوم أثناء تسجيلك، تم اختيار أقرب يوم متاح: ${nearest.formattedDate}. يرجى تأكيد الحجز.`)
          setStep(3)
          toast.error(`اكتملت حجوزات هذا اليوم. تم اختيار أقرب موعد متاح: ${nearest.formattedDate}`)
        } else {
          toast.error(CAPACITY_FULL_MESSAGE)
        }
      } else {
        toast.error(err?.message || 'حدث خطأ أثناء إتمام الحجز، يرجى المحاولة ثانيةً')
      }
    } finally {
      setSubmitting(false)
    }
  }

  const stepsMeta = [
    { id: 1, label: 'الفرع', Icon: MapPin },
    { id: 2, label: 'الخدمة', Icon: Stethoscope },
    { id: 3, label: 'الموعد', Icon: Calendar },
    { id: 4, label: 'بيانات المريض', Icon: UserCheck },
    { id: 5, label: 'طريقة الدفع', Icon: CreditCard },
    { id: 6, label: 'تأكيد الحجز', Icon: ClipboardCheck }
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
    <div dir="rtl" className="fixed inset-0 z-50 bg-[#082544]/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="w-full max-w-2xl bg-gradient-to-b from-white via-[#F1F7FC]/60 to-white dark:from-[#081526] dark:to-[#050d1a] rounded-[32px] p-5 sm:p-8 shadow-2xl border border-[#087BFF]/20 dark:border-slate-800 space-y-5 my-auto">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div dir="ltr" className="shrink-0">
            <ClinicLogo size="md" variant="auto" />
          </div>
          <div className="text-center hidden sm:block">
            <h3 className="text-lg font-black text-[#082544] dark:text-white">حجز موعد إلكتروني</h3>
            {clinic?.clinicName && (
              <p className="text-[11px] font-bold text-[#087BFF]">{clinic.clinicName}</p>
            )}
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center hover:bg-rose-50 hover:text-rose-500 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isPreview && (
          <div className="bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-400 rounded-2xl p-2.5 text-center text-xs font-bold">
            ⚡ وضع المعاينة التفاعلية — تجربة الحجز محاكاة فقط ولا تنشئ سجلاً حقيقياً
          </div>
        )}

        <div className="text-center sm:hidden">
          <h3 className="text-xl font-black text-[#082544] dark:text-white">حجز موعد إلكتروني</h3>
          {clinic?.clinicName && (
            <p className="text-xs font-bold text-[#087BFF] mt-0.5">{clinic.clinicName}</p>
          )}
        </div>

        {!bookingSuccess && bookingMode === 'choose' && labBookingEnabled && (
          <div className="space-y-4 py-2" dir="rtl">
            <div className="text-center space-y-1">
              <h4 className="text-base font-black text-[#082544] dark:text-white">
                ما نوع الخدمة التي ترغب في حجزها؟
              </h4>
              <p className="text-xs text-muted-foreground">
                احجز زيارتك الطبية أو فحوصات المعمل بسهولة وسرعة
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => setBookingMode('clinic')}
                className="p-5 rounded-3xl border-2 border-[#087BFF]/25 bg-gradient-to-br from-[#F1F7FC] to-white dark:from-sky-950/30 dark:to-slate-900 hover:border-[#087BFF] hover:shadow-lg transition-all text-right flex items-center gap-4 cursor-pointer"
              >
                <div className="w-14 h-14 rounded-2xl bg-[#087BFF] text-white flex items-center justify-center shrink-0 shadow-md shadow-[#087BFF]/25">
                  <Stethoscope className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <div className="text-base font-black text-[#082544] dark:text-white">زيارة عيادة</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    حجز موعد كشف طبي مع الطبيب ومتابعة دور العيادة
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setBookingMode('lab')}
                className="p-5 rounded-3xl border-2 border-[#0D9488]/25 bg-gradient-to-br from-teal-50/70 to-white dark:from-teal-950/30 dark:to-slate-900 hover:border-[#0D9488] hover:shadow-lg transition-all text-right flex items-center gap-4 cursor-pointer"
              >
                <div className="w-14 h-14 rounded-2xl bg-[#0D9488] text-white flex items-center justify-center shrink-0 shadow-md shadow-[#0D9488]/25">
                  <FlaskConical className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <div className="text-base font-black text-[#082544] dark:text-white">خدمة المختبر</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    حجز تحاليل طبية بطابور مستقل للمعمل وإرشادات التحضير
                  </div>
                </div>
              </button>
            </div>
          </div>
        )}

        {!bookingSuccess && bookingMode === 'lab' && labBookingEnabled && (
          <div className="space-y-4" dir="rtl">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setBookingMode('choose')}
                className="text-xs font-bold text-slate-500 hover:text-slate-800 flex items-center gap-1 cursor-pointer"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                رجوع لاختيار نوع الحجز
              </button>
              <span className="text-xs font-black text-teal-700 bg-teal-50 border border-teal-200 px-2.5 py-1 rounded-full">
                طابور المعمل المستقل
              </span>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-black text-slate-800 dark:text-slate-200 block">
                اختر التحاليل المطلوبة
              </label>
              {labTestsLoading ? (
                <div className="p-4 text-center text-xs text-slate-500">جاري تحميل قائمة التحاليل...</div>
              ) : labTests.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 text-center">
                  يمكنك إرسال حجز المعمل وسيتم تحديد التحاليل عند الاستقبال.
                </div>
              ) : (
                <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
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
                        className={`w-full p-2.5 rounded-xl border text-right flex items-center justify-between transition cursor-pointer ${
                          checked
                            ? 'border-teal-500 bg-teal-50/80 dark:bg-teal-950/30'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800'
                        }`}
                      >
                        <div>
                          <div className="text-xs font-bold text-slate-900 dark:text-white">{t.name}</div>
                          {t.prepInstructions && (
                            <div className="text-[10px] text-amber-700 dark:text-amber-400">
                              تحضير: {t.prepInstructions}
                            </div>
                          )}
                        </div>
                        {showPrices && (
                          <span className="text-xs font-black text-teal-700 dark:text-teal-300">
                            {Number(t.price || 0)} ج.م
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
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">اسم المريض</label>
                <input
                  type="text"
                  value={patientName}
                  onChange={(e) => setPatientName(e.target.value)}
                  placeholder="الاسم الثلاثي"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">رقم الهاتف</label>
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
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">التاريخ (بتوقيت القاهرة)</label>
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
                    throw new Error(data?.error || 'تعذر إتمام حجز المعمل')
                  }
                  toast.success(`تم تأكيد حجز المعمل بنجاح! رقم دورك: #${data.labQueueNumber}`)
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
                  toast.error(err?.message || 'حدث خطأ أثناء حجز المعمل')
                } finally {
                  setLabBookingSubmitting(false)
                }
              }}
              className="w-full h-11 rounded-2xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white font-black text-sm shadow-lg shadow-teal-600/20 cursor-pointer"
            >
              {labBookingSubmitting ? 'جاري تأكيد حجز المعمل...' : 'تأكيد حجز المعمل'}
            </button>
          </div>
        )}

        {(bookingMode === 'clinic' || bookingSuccess) && (
        <>
        {/* 6-Step Animated Stepper */}
        <div className="flex items-center justify-between relative px-1">
          <div className="absolute top-4 left-6 right-6 h-0.5 bg-slate-200 dark:bg-slate-700 -z-0 overflow-hidden">
            <motion.div
              className="h-full bg-gradient-to-l from-[#087BFF] to-[#0D9488]"
              initial={false}
              animate={{ width: `${Math.min(100, Math.max(0, ((step - 1) / Math.max(1, stepsMeta.length - 1)) * 100))}%` }}
              transition={{ duration: 0.3, ease: 'easeOut' }}
            />
          </div>
          {stepsMeta.map(({ id, label, Icon }) => {
            const active = step === id
            const done = step > id
            return (
              <button
                key={id}
                type="button"
                onClick={() => id < step && setStep(id)}
                className="relative z-10 flex flex-col items-center gap-1 cursor-pointer"
              >
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-xs transition-all ${
                    done
                      ? 'bg-emerald-500 text-white shadow'
                      : active
                      ? 'bg-sky-600 text-white shadow-lg ring-4 ring-sky-500/20'
                      : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-400'
                  }`}
                >
                  {done ? <Check className="w-3.5 h-3.5" /> : <Icon className="w-3.5 h-3.5" />}
                </div>
                <span className={`text-[9px] font-bold ${active ? 'text-sky-600 dark:text-sky-400 font-extrabold' : 'text-slate-400'}`}>
                  {label}
                </span>
              </button>
            )
          })}
        </div>

        {/* Step Content */}
        {bookingSuccess ? (
          <div className="p-5 rounded-3xl bg-gradient-to-b from-emerald-50 to-[#F1F7FC] dark:from-emerald-950/40 dark:to-[#081526] border border-emerald-200 dark:border-emerald-800 text-center space-y-4">
            <div className="flex justify-center">
              <PatientSuccessCheckmark size={60} />
            </div>
            <div>
              <span className="inline-block px-3 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px] font-black mb-1">
                تذكرة حجز رقمية معتمدة
              </span>
              <h4 className="text-lg font-black text-[#082544] dark:text-white">تم تأكيد حجزك بنجاح!</h4>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                فرع: <strong>{bookingSuccess.branchName}</strong> • {bookingSuccess.date}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900/90 border border-dashed border-[#087BFF]/30 space-y-2.5 shadow-xs">
              <div className="flex items-center justify-center gap-2 flex-wrap">
                <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${bookingSuccess.bookingType === 'lab' ? 'bg-[#0D9488]/15 text-[#0D9488]' : 'bg-[#087BFF]/15 text-[#087BFF]'}`}>
                  نوع الحجز: {bookingSuccess.bookingType === 'lab' ? 'معمل تحاليل' : 'كشف بالعيادة'}
                </span>
                {bookingSuccess.patientCode && clinic?.showPatientCodeInBooking !== false && (
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-black font-mono">
                    كود المريض: {bookingSuccess.patientCode}
                  </span>
                )}
              </div>
              <div className="text-xs font-bold text-slate-500">رقم دورك المعتمد</div>
              <div className="text-4xl font-black text-[#087BFF] font-mono">
                #{bookingSuccess.queueNumber}
              </div>
              {(bookingSuccess.patientCode || bookingSuccess.appointmentId) && (
                <div className="flex justify-center py-1">
                  <BarcodeSvg
                    value={String(bookingSuccess.patientCode || bookingSuccess.appointmentId)}
                    mode={clinic?.patientCodeType === 'barcode' ? 'barcode' : 'qr'}
                    height={34}
                  />
                </div>
              )}
              <div className="text-[11px] text-slate-400">
                {bookingSuccess.aheadCount === 0
                  ? 'أنت الأول في قائمة الانتظار لهذا اليوم'
                  : `يوجد ${bookingSuccess.aheadCount} في قائمة الانتظار أمامك`}
              </div>
              {bookingSuccess.estimatedEntranceTime12H && (
                <div className="text-xs font-black text-[#0D9488] pt-1 border-t border-slate-100 dark:border-slate-800 flex items-center justify-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  <span>موعد الدخول المتوقع (تقديري): {bookingSuccess.estimatedEntranceTime12H}</span>
                </div>
              )}
              <div className="text-[11px] font-bold text-[#087BFF] pt-1 border-t border-slate-100 dark:border-slate-800">
                طريقة الدفع: {bookingSuccess.paymentMethod}
              </div>
            </div>

            {/* Real Web Push Notification Activation */}
            <PatientPushNotificationManager
              clinicId={clinic?.id}
              clinicSlug={slug}
              appointmentId={bookingSuccess.appointmentId}
              patientPhone={patientPhone}
              compact
            />

            <div className="space-y-2 pt-2">
              {/* Link 1: Track live queue */}
              <Link
                href={`/clinic/${slug}/track/${bookingSuccess.appointmentId}`}
                onClick={onClose}
                className="w-full py-3 rounded-2xl bg-gradient-to-r from-[#0066dc] to-[#00a8e8] text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow-lg hover:shadow-xl transition-all"
              >
                <span>متابعة وتتبع الدور المباشر</span>
                <ExternalLink className="w-4 h-4" />
              </Link>

              {/* Link 2: Clinic Public Homepage & Booking (Title: موقع العيادة والحجز) */}
              <a
                href={getClinicUrl(slug, '', clinic?.customDomain)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onClose}
                className="w-full py-2.5 rounded-2xl bg-white dark:bg-slate-800 border border-sky-200 dark:border-slate-700 text-sky-700 dark:text-sky-300 font-bold text-xs hover:bg-sky-50 flex items-center justify-center gap-1.5 transition-colors"
              >
                <Globe className="w-4 h-4" />
                <span>موقع العيادة والحجز</span>
              </a>

              {/* WhatsApp Share Button */}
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
                className="w-full py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md shadow-emerald-600/20 transition-all cursor-pointer"
              >
                <MessageSquare className="w-4 h-4" />
                <span>إرسال تفاصيل الحجز للمريض عبر واتساب</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="w-full py-2 rounded-2xl bg-slate-100 dark:bg-slate-800/60 text-slate-500 font-bold text-xs hover:bg-slate-200 transition-colors cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        ) : (
          <div className="min-h-[290px] flex flex-col justify-between">
            <PatientAnimatedStepPanel stepKey={step}>
            {/* STEP 1: BRANCH SELECTION (Using Facility Photo, never doctor portrait) */}
            {step === 1 && (
              <div className="space-y-4">
                <h4 className="text-center font-extrabold text-slate-800 dark:text-slate-100 text-sm">اختر الفرع المناسب</h4>
                {branchCatalogStatus === 'loading' && <p className="text-center text-xs text-slate-500">جارٍ التأكد من الفروع المتاحة...</p>}
                {branchCatalogStatus === 'error' && <p className="text-center text-xs text-rose-600">تعذر التأكد من حالة الفروع. أغلق نافذة الحجز وأعد المحاولة.</p>}
                {branchCatalogStatus === 'ready' && branches.length === 0 && <p className="text-center text-sm font-bold text-rose-600">لا توجد فروع متاحة للحجز حالياً. تواصل مع العيادة.</p>}
                <div className={`grid ${branches.length === 1 ? 'grid-cols-1 max-w-[240px] mx-auto' : branches.length === 2 ? 'grid-cols-2 max-w-[360px] mx-auto' : 'grid-cols-3'} gap-2.5`}>
                  {branches.map((b: any) => {
                    const isSelected = selectedBranch?.id === b.id || selectedBranch?.name === b.name
                    const isBranchOpen = b.isOpen !== false
                    return (
                      <div
                        key={b.id || b.name}
                        onClick={() => {
                          if (!isBranchOpen) {
                            toast.error('عذراً، هذا الفرع مغلق حالياً ولا يستقبل حجوزات')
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
                              alt={b.name}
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
                        <div className="font-black text-slate-900 dark:text-white text-[11px] leading-tight">{b.name}</div>
                        <div className="text-[10px] text-slate-400 mt-0.5">{b.sub || b.address}</div>
                        <span className={`mt-2 px-2 py-0.5 rounded-full text-[9px] font-extrabold border ${
                          isBranchOpen
                            ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
                            : 'bg-rose-50 dark:bg-rose-950 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800'
                        }`}>
                          {isBranchOpen ? 'متاح للحجز' : 'مغلق مؤقتاً'}
                        </span>
                        {isSelected && isBranchOpen && (
                          <span className="absolute -bottom-2 -right-2 w-5 h-5 rounded-full bg-sky-600 text-white flex items-center justify-center text-[10px] shadow">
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
                <h4 className="text-center font-extrabold text-slate-800 dark:text-slate-100 text-sm">اختر نوع الكشف أو الخدمة</h4>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {defaultServices.map((s: any) => {
                    const active = selectedService?.name === s.name || selectedService?.id === s.id
                    return (
                      <div
                        key={s.id || s.name}
                        onClick={() => setSelectedService(s)}
                        className={`cursor-pointer p-3.5 rounded-2xl border-2 ${
                          active
                            ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/40'
                            : 'border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-800'
                        } flex items-center justify-between transition-all hover:border-sky-400`}
                      >
                        <div>
                          <div className="font-extrabold text-xs text-slate-900 dark:text-white">
                            {s.name}
                            {s.isUrgent && <span className="text-rose-600 font-black mr-1">(أولوية قصوى)</span>}
                          </div>
                          {s.duration && <div className="text-[10px] text-slate-400">المدة: {s.duration}</div>}
                        </div>
                        {showPrices && (
                          <span className="font-extrabold text-xs text-sky-600 dark:text-sky-400">
                            {s.price} ج.م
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
                <h4 className="text-center font-extrabold text-slate-800 dark:text-slate-100 text-sm">اختر يوم الكشف</h4>

                {/* Quick Days Grid */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-200">
                      أيام الحجز المتاحة
                    </label>
                    {maxLimit > 0 && (
                      <span className="text-[10px] text-slate-400 font-bold">
                        الحد اليومي: {maxLimit} كشوفات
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
                        لا توجد مواعيد متاحة حاليًا
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        اكتمل عدد الحجوزات المتاحة لجميع الأيام في فترة الحجز المسموحة. يرجى المتابعة لاحقاً أو التواصل مع العيادة.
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
                                ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/60 shadow-md ring-2 ring-sky-400/20 cursor-pointer'
                                : 'border-slate-100 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-sky-300 cursor-pointer'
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
                      ⚡ تنبيه: الحجز متاح لليوم الحالي فقط بتعليمات العيادة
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
                          {selectedDate > getCairoDateString() ? `دورك المتوقع لتاريخ ${selectedDate}` : 'دورك المتوقع لهذا اليوم'}
                        </div>
                        <div className="text-sm font-black text-slate-900 dark:text-white font-mono">
                          {isEstimating ? 'جاري الحساب...' : `دور رقم #${estimatedQueueNumber}`}
                        </div>
                      </div>
                    </div>
                    <div className="text-left">
                      <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                        {selectedDate > getCairoDateString() ? 'حالة الحجز' : 'الوقت التقريبي للدخول'}
                      </div>
                      <div className="text-xs font-black text-sky-600 dark:text-sky-400">
                        {selectedDate > getCairoDateString()
                          ? 'حجز مسبق مؤكد'
                          : estimatedWaitMins > 0
                          ? `~ ${estimatedWaitMins} دقيقة`
                          : 'أنت التالي بالدور'}
                      </div>
                    </div>
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 border-t border-sky-100 dark:border-slate-800 pt-1.5">
                    * يتم حساب رقم الدور والوقت فورياً وبشكل تسلسلي وفقاً للحجوزات المسجلة.
                  </p>
                </div>
              </div>
            )}

            {/* STEP 4: PATIENT FORM (Without birth date) */}
            {step === 4 && (
              <div className="space-y-3">
                <div className="text-xs font-extrabold text-sky-600 dark:text-sky-400">+ بيانات المريض الأساسية</div>
                <div>
                  <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                    الاسم الكامل للمريض <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={patientName}
                    onChange={(e) => setPatientName(e.target.value)}
                    placeholder="مثال: محمد أحمد علي"
                    className="w-full px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:border-sky-500 focus:bg-white outline-none text-sm font-bold text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                    رقم الهاتف المحمول (واتساب) <span className="text-rose-500">*</span>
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
                      السن (بالسنوات)
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="120"
                      value={age}
                      onChange={(e) => setAge(e.target.value)}
                      placeholder="مثال: 28"
                      className="w-full px-3 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:border-sky-500 outline-none text-sm font-bold text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-200 mb-1">
                      النوع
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
                        ذكر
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
                        أنثى
                      </button>
                    </div>
                  </div>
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
                  <h4 className="font-extrabold text-slate-800 dark:text-slate-100 text-sm">اختر طريقة الدفع</h4>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {effectiveAllowCash && (allowInstapay || allowWallet)
                      ? 'يمكنك الدفع كاش في العيادة أو إلكترونياً'
                      : effectiveAllowCash
                      ? 'الدفع نقداً عند الحضور بالعيادة'
                      : 'يرجى إتمام التحويل الإلكتروني لتأكيد الحجز'}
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
                      <span className="text-xs font-black text-slate-900 dark:text-white">كاش بالعيادة</span>
                      <span className="text-[9px] text-slate-400 mt-0.5">عند الحضور</span>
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
                      <span className="text-[9px] text-slate-400 mt-0.5">تحويل فوري</span>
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
                      <span className="text-xs font-black text-slate-900 dark:text-white">محفظة ذكية</span>
                      <span className="text-[9px] text-slate-400 mt-0.5">كاش / محافظ</span>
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
                          <span>بيانات InstaPay غير متوفرة لهذا الفرع</span>
                        </p>
                        <p className="text-[11px] font-medium">لم يتم إعداد حساب InstaPay خاص بهذا الفرع بالعيادة. يرجى اختيار الدفع نقداً بالعيادة أو التواصل مع الاستقبال.</p>
                      </div>
                    ) : (
                      <>
                        {/* Prominent Transfer Notice Callout */}
                        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-purple-200 dark:border-purple-800 shadow-xs space-y-2.5">
                          <p className="text-xs sm:text-sm font-black text-purple-950 dark:text-purple-100 leading-relaxed text-center">
                            برجاء تحويل مبلغ{' '}
                            <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-purple-100 dark:bg-purple-900/60 text-purple-700 dark:text-purple-300 font-mono font-black text-sm sm:text-base">
                              {payableAmount}
                            </span>{' '}
                            جنيه مصري إلى {targetInstapayHandle.includes('@') ? 'حساب' : 'رقم'} الاستلام:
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
                              <span>{copiedKey === 'amount' ? 'تم نسخ المبلغ ✓' : `نسخ المبلغ (${payableAmount} ج.م)`}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyText(targetInstapayHandle, 'target')}
                              className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>{copiedKey === 'target' ? 'تم نسخ الحساب ✓' : 'نسخ حساب الاستلام'}</span>
                            </button>
                          </div>
                        </div>

                        <p className="text-[11px] text-purple-800 dark:text-purple-300 font-bold text-center leading-relaxed">
                          ⚠️ تظل حالة الدفع الإلكتروني «بانتظار التأكيد» إلى أن يؤكدها الطبيب أو الموظف المختص.
                        </p>

                        {/* Sender Account Input */}
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                            اسم الحساب أو رقم الهاتف الذي قمت بالتحويل منه: <span className="text-rose-500">*</span>
                          </label>
                          <input
                            type="text"
                            value={transferAccount}
                            onChange={(e) => setTransferAccount(e.target.value)}
                            placeholder="مثال: أحمد محمد أو 01012345678"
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
                          <span>رقم المحفظة الإلكترونية غير متوفر لهذا الفرع</span>
                        </p>
                        <p className="text-[11px] font-medium">لم يتم إعداد رقم محفظة إلكترونية خاص بهذا الفرع بالعيادة. يرجى اختيار الدفع نقداً بالعيادة أو التواصل مع الاستقبال.</p>
                      </div>
                    ) : (
                      <>
                        {/* Prominent Transfer Notice Callout */}
                        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 shadow-xs space-y-2.5">
                          <p className="text-xs sm:text-sm font-black text-rose-950 dark:text-rose-100 leading-relaxed text-center">
                            برجاء تحويل مبلغ{' '}
                            <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-rose-100 dark:bg-rose-900/60 text-rose-700 dark:text-rose-300 font-mono font-black text-sm sm:text-base">
                              {payableAmount}
                            </span>{' '}
                            جنيه مصري إلى رقم الاستلام:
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
                              <span>{copiedKey === 'amount' ? 'تم نسخ المبلغ ✓' : `نسخ المبلغ (${payableAmount} ج.م)`}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyText(targetWalletNumber, 'target')}
                              className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>{copiedKey === 'target' ? 'تم نسخ الرقم ✓' : 'نسخ رقم الاستلام'}</span>
                            </button>
                          </div>
                        </div>

                        <p className="text-[11px] text-rose-800 dark:text-rose-300 font-bold text-center leading-relaxed">
                          ⚠️ تظل حالة الدفع الإلكتروني «بانتظار التأكيد» إلى أن يؤكدها الطبيب أو الموظف المختص.
                        </p>

                        {/* Sender Account Input */}
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                            رقم المحفظة التي قمت بالتحويل منها: <span className="text-rose-500">*</span>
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
                <h4 className="text-center font-extrabold text-slate-800 dark:text-slate-100 text-sm">مراجعة وتأكيد الحجز</h4>
                <div className="p-4 rounded-2xl bg-white dark:bg-slate-800 border border-sky-200 dark:border-slate-700 space-y-2.5 text-xs">
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-700">
                    <span className="text-slate-400">اسم المريض:</span>
                    <strong className="text-slate-900 dark:text-white">{patientName}</strong>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-700">
                    <span className="text-slate-400">رقم الهاتف:</span>
                    <strong dir="ltr">{patientPhone}</strong>
                  </div>
                  {age && (
                    <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-700">
                      <span className="text-slate-400">السن:</span>
                      <strong>{age} سنة</strong>
                    </div>
                  )}
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-700">
                    <span className="text-slate-400">الفرع:</span>
                    <strong className="text-sky-600">{selectedBranch?.name || 'الفرع الرئيسي'}</strong>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-700">
                    <span className="text-slate-400">الخدمة:</span>
                    <strong>{selectedService?.name} {showPrices ? `(${selectedService?.price} ج.م)` : ''}</strong>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-700">
                    <span className="text-slate-400">تاريخ ويوم الكشف:</span>
                    <strong>{selectedDate}</strong>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-700">
                    <span className="text-slate-400">طريقة الدفع:</span>
                    <strong className="text-emerald-600">
                      {paymentMethod === 'cash' ? 'كاش في العيادة' : paymentMethod === 'instapay' ? 'InstaPay' : 'محفظة إلكترونية'}
                    </strong>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-700">
                    <span className="text-slate-400">الدور المتوقع:</span>
                    <strong className="text-sky-600 font-mono">#{estimatedQueueNumber}</strong>
                  </div>
                  {provisionalEntranceEstimate && (
                    <div className="flex justify-between py-1">
                      <span className="text-slate-400 flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-emerald-500" />
                        موعد الدخول المتوقع (تقديري):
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
                أوافق على استلام تأكيد الحجز والتذكيرات عبر واتساب
              </label>
            )}
            <div className="pt-4 flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={submitting || (step === 3 && availableDays.length === 0) || (step === 6 && !selectedDate)}
                onClick={handleNext}
                className="flex-1 py-3.5 px-5 rounded-full bg-gradient-to-r from-[#0066dc] to-[#00a8e8] text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg hover:opacity-95 transition-all cursor-pointer disabled:opacity-70"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جاري تأكيد الحجز...</span>
                  </>
                ) : (
                  <>
                    <span>{step === 6 ? 'تأكيد الحجز الآن' : 'التالي'}</span>
                    <ArrowLeft className="w-4 h-4" />
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => (step > 1 ? setStep(step - 1) : labBookingEnabled ? setBookingMode('choose') : onClose())}
                className="py-3.5 px-6 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold text-sm hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                السابق
              </button>
            </div>
          </div>
        )}
        </>
        )}
      </div>
    </div>
  )
}
