'use client'
import { loadClinicProfile } from '@/lib/clinic-profile-client'
import { isClinicFeatureEnabled } from '@/lib/featurePermissions'

import React, { use, useState, useEffect, useMemo, useRef } from 'react'
import {
  BarChart3, RefreshCw, AlertCircle, Calendar,
  Building2, Users, FileSpreadsheet, Printer, ShieldCheck
} from 'lucide-react'
import { db } from '@/lib/firebase'
import { collection, query, where, getDocs, onSnapshot, limit } from 'firebase/firestore'
import { toast } from 'sonner'
import { useLanguage } from '@/context/LanguageContext'
import { PageSkeleton } from '@/components/common/PageSkeleton'
import { EXPENSE_CATEGORY_LABELS, EXPENSE_CATEGORY_LABELS_EN } from '@/lib/clinic-erp'
import {
  DateRange,
  PeriodComparison,
  getCairoDateString,
  getPresetDateRange,
  computePreviousPeriod,
  calculateDelta,
  computeAgeDistribution,
  normalizeArea,
  normalizeDiagnosis,
  computeAttendanceMetrics,
  computeTimingMetrics,
  computePeakTimesHeatmap,
  computeDataCompleteness,
  EGYPT_AREAS_COORDINATES
} from '@/lib/analyticsService'
import { AnalyticsFiltersBar } from '@/components/clinic/analytics/AnalyticsFiltersBar'
import { AnalyticsKpiCards } from '@/components/clinic/analytics/AnalyticsKpiCards'
import { AgeDistributionCard } from '@/components/clinic/analytics/AgeDistributionCard'
import { GeographicDistributionCard, AreaDataPoint } from '@/components/clinic/analytics/GeographicDistributionCard'
import { PaymentAnalyticsCard, PaymentMethodItem } from '@/components/clinic/analytics/PaymentAnalyticsCard'
import { DiagnosisTrendsCard } from '@/components/clinic/analytics/DiagnosisTrendsCard'
import { NewVsReturningCard } from '@/components/clinic/analytics/NewVsReturningCard'
import { AttendanceNoShowCard } from '@/components/clinic/analytics/AttendanceNoShowCard'
import { PeakTimesHeatmapCard } from '@/components/clinic/analytics/PeakTimesHeatmapCard'
import { WaitingDurationCard } from '@/components/clinic/analytics/WaitingDurationCard'
import { ServicesPerformanceCard, ServicePerformanceItem } from '@/components/clinic/analytics/ServicesPerformanceCard'
import { KpiTile } from '@/components/clinic/finance/FinanceUi'
import type { FinancePreviousPeriod } from '@/components/clinic/finance/FinanceOverview'
import { FinancialAnalysisCard, FinancialAnalysisData } from '@/components/clinic/analytics/FinancialAnalysisCard'
import { BranchComparisonCard, BranchComparisonItem } from '@/components/clinic/analytics/BranchComparisonCard'
import { DataCompletenessCard } from '@/components/clinic/analytics/DataCompletenessCard'
import { exportAnalyticsToExcel, printAnalyticsReport } from '@/lib/analyticsExportHelper'
import { resolveAppointmentFinancials, type UnifiedFinancialReport } from '@/lib/financial-reporting'
import { subscribeClinicQueueSignal } from '@/lib/queueSync'

export default function AnalyticsClient({ slug }: { slug: string }) {
  const { t, language, isRtl, dir, tDynamic } = useLanguage()
  const currency = isRtl ? 'ج.م' : 'EGP'
  const numLocale = isRtl ? 'ar-EG' : 'en-US'
  const categoryLabels: Record<string, string> = isRtl ? EXPENSE_CATEGORY_LABELS : EXPENSE_CATEGORY_LABELS_EN
  const isRtlRef = useRef(isRtl)
  useEffect(() => {
    isRtlRef.current = isRtl
  }, [isRtl])

  // State: Clinic & Permissions
  const [clinic, setClinic] = useState<any>(null)
  // Lab closed for this clinic -> hide every lab figure / label (owner or package switch).
  const labEnabled = isClinicFeatureEnabled(clinic, 'lab')
  const [branches, setBranches] = useState<any[]>([])
  const [role, setRole] = useState<string>('doctor')
  const [assistantPermissions, setAssistantPermissions] = useState<string[]>([])
  const [lockedBranchId, setLockedBranchId] = useState<string | null>(null)
  const [isLoadingClinic, setIsLoadingClinic] = useState(true)

  // Filters State
  const [datePreset, setDatePreset] = useState<'today' | 'week' | 'month' | 'year' | 'custom'>('month')
  const [dateRange, setDateRange] = useState<DateRange>(() => getPresetDateRange('month'))
  const [selectedBranchId, setSelectedBranchId] = useState<string>('all')
  const [selectedServiceId, setSelectedServiceId] = useState<string>('all')
  const [comparePrevious, setComparePrevious] = useState(true)

  // Data Loading State
  const [rawAppointments, setRawAppointments] = useState<any[]>([])
  const [rawPrescriptions, setRawPrescriptions] = useState<any[]>([])
  const [unifiedFinanceReport, setUnifiedFinanceReport] = useState<UnifiedFinancialReport | null>(null)
  const [previousFinance, setPreviousFinance] = useState<FinancePreviousPeriod | null>(null)
  const [financeError, setFinanceError] = useState<string | null>(null)
  const [financeRefreshTick, setFinanceRefreshTick] = useState(0)
  const financeAbortRef = useRef<AbortController | null>(null)
  const financeReqSeqRef = useRef(0)
  const [isLoadingData, setIsLoadingData] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<string>('')
  const [heatmapMode, setHeatmapMode] = useState<'booked' | 'actual'>('booked')

  // Load User Role & Locked Branch from session
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const storedRole = localStorage.getItem('clinic_role') || 'doctor'
      setRole(storedRole)
      const locked = localStorage.getItem('clinic_locked_branch')
      if (storedRole === 'assistant' && locked) {
        setLockedBranchId(locked)
        setSelectedBranchId(locked)
      } else {
        const savedBranch = localStorage.getItem('clinic_selected_branch') || 'all'
        setSelectedBranchId(savedBranch)
      }

      const handleBranchChanged = (e: any) => {
        const bId = e.detail?.branchId || 'all'
        setSelectedBranchId(bId)
      }
      window.addEventListener('clinic_branch_changed', handleBranchChanged)
      return () => window.removeEventListener('clinic_branch_changed', handleBranchChanged)
    }
  }, [])

  // Preset Date Range Changer
  const handleSetPreset = (preset: 'today' | 'week' | 'month' | 'year' | 'custom') => {
    setDatePreset(preset)
    if (preset !== 'custom') {
      setDateRange(getPresetDateRange(preset))
    }
  }

  // Previous Period
  const comparison: PeriodComparison = useMemo(() => {
    return {
      currentPeriod: dateRange,
      previousPeriod: computePreviousPeriod(dateRange)
    }
  }, [dateRange])

  // Can user view finance?
  const canViewFinance = useMemo(() => {
    if (role === 'doctor' || role === 'owner') return true
    return assistantPermissions.includes('finance') || assistantPermissions.includes('accounts')
  }, [role, assistantPermissions])

  // 1. Fetch Clinic Profile & Branches
  useEffect(() => {
    const fetchClinic = async () => {
      try {
        const cData = await loadClinicProfile(slug)
        if (cData) {
          setClinic(cData)
          setAssistantPermissions(cData.assistantPermissions || ['appointments'])

          // Fetch branches from branches collection
          const bQ = query(
            collection(db, 'branches'),
            where('clinicId', '==', cData.id)
          )
          const bSnap = await getDocs(bQ)
          const bList = bSnap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .filter((b: any) => !b.isArchived)

          if (bList.length > 0) {
            setBranches(bList)
          } else if (Array.isArray(cData.branches) && cData.branches.length > 0) {
            setBranches(cData.branches.filter((b: any) => !b.isArchived))
          } else {
            setBranches([
              {
                id: 'main',
                name: cData.branchName || 'الفرع الرئيسي',
                isMain: true
              }
            ])
          }
        }
      } catch (err) {
        console.error('Error fetching clinic for analytics:', err)
      } finally {
        setIsLoadingClinic(false)
      }
    }
    fetchClinic()
  }, [slug])

  // 2.5 Fetch Unified Financial Report (Single Source of Truth matching /admin/finance)
  useEffect(() => {
    if (!slug) return
    const bump = () => setFinanceRefreshTick((n) => n + 1)
    window.addEventListener('clinic_payment_confirmed', bump)
    window.addEventListener('clinic_erp_updated', bump)
    const unsubSignal = subscribeClinicQueueSignal(slug, bump)
    return () => {
      window.removeEventListener('clinic_payment_confirmed', bump)
      window.removeEventListener('clinic_erp_updated', bump)
      unsubSignal()
    }
  }, [slug])

  useEffect(() => {
    if (!slug || !canViewFinance) {
      return
    }
    if (financeAbortRef.current) financeAbortRef.current.abort()
    const controller = new AbortController()
    financeAbortRef.current = controller
    const seq = ++financeReqSeqRef.current

    const params = new URLSearchParams()
    if (dateRange.from) params.set('from', dateRange.from)
    if (dateRange.to) params.set('to', dateRange.to)
    if (selectedBranchId && selectedBranchId !== 'all') params.set('branchId', selectedBranchId)

    fetch(`/api/clinic/${encodeURIComponent(slug)}/finance?${params.toString()}`, {
      cache: 'no-store',
      credentials: 'same-origin',
      signal: controller.signal,
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}))
        return { ok: res.ok, data }
      })
      .then(({ ok, data }) => {
        if (seq !== financeReqSeqRef.current) return
        if (ok && data?.success && data?.report) {
          setUnifiedFinanceReport(data.report)
          setPreviousFinance(data.previous || null)
          setFinanceError(null)
        } else {
          setFinanceError(data?.error || (isRtl ? 'تعذر مزامنة البيانات المالية الموحدة' : 'Could not sync the unified financial data'))
        }
      })
      .catch((err: any) => {
        if (err?.name === 'AbortError' || seq !== financeReqSeqRef.current) return
        setFinanceError((isRtl ? 'تعذر الاتصال بخدمة التقارير المالية' : 'Could not reach the financial reports service'))
      })

    return () => {
      controller.abort()
    }
  }, [slug, canViewFinance, dateRange.from, dateRange.to, selectedBranchId, financeRefreshTick])

  // 2. Real-time Subscription to Appointments & Prescriptions for this Clinic
  useEffect(() => {
    if (!clinic?.id) return

    setIsLoadingData(true)
    let unsubAppts: () => void = () => {}
    let unsubRx: () => void = () => {}

    try {
      const apptsQ = query(
        collection(db, 'appointments'),
        where('clinic_id', '==', clinic.id),
        limit(500)
      )
      unsubAppts = onSnapshot(
        apptsQ,
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }))
          setRawAppointments(list)
          setIsLoadingData(false)
          setLastUpdated(
            new Intl.DateTimeFormat(isRtlRef.current ? 'ar-EG' : 'en-US', {
              hour: 'numeric',
              minute: 'numeric',
              second: 'numeric',
              hour12: true,
              timeZone: 'Africa/Cairo'
            }).format(new Date())
          )
        },
        (err) => {
          console.error('Appointments snapshot error:', err)
          setIsLoadingData(false)
          toast.error((isRtl ? 'حدث خطأ أثناء تحميل بيانات المواعيد' : 'An error occurred while loading appointment data'))
        }
      )

      const rxQ = query(
        collection(db, 'prescriptions'),
        where('clinic_id', '==', clinic.id),
        limit(500)
      )
      unsubRx = onSnapshot(rxQ, (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }))
        setRawPrescriptions(list)
      })
    } catch (e) {
      console.error(e)
      setIsLoadingData(false)
    }

    return () => {
      unsubAppts()
      unsubRx()
    }
  }, [clinic?.id])

  // ==========================================================================
  // DATA FILTERING & ENGINE CALCULATIONS
  // ==========================================================================

  // Filter appointments for Current & Previous Periods
  const { currentPeriodAppts, previousPeriodAppts } = useMemo(() => {
    const isApptInBranch = (a: any) => {
      if (lockedBranchId) {
        const b = a.branch_id || a.branchId
        return b === lockedBranchId
      }
      if (!selectedBranchId || selectedBranchId === 'all') return true
      const b = a.branch_id || a.branchId
      if (b) return b === selectedBranchId
      return selectedBranchId === 'main'
    }

    const isApptInService = (a: any) => {
      if (!selectedServiceId || selectedServiceId === 'all') return true
      return a.serviceId === selectedServiceId || a.serviceName === selectedServiceId
    }

    const current: any[] = []
    const previous: any[] = []

    for (const a of rawAppointments) {
      if (!isApptInBranch(a)) continue
      if (!isApptInService(a)) continue

      const itemDate = a.date || (a.createdAt ? a.createdAt.split('T')[0] : '')
      if (!itemDate) continue

      if (itemDate >= dateRange.from && itemDate <= dateRange.to) {
        current.push(a)
      } else if (itemDate >= comparison.previousPeriod.from && itemDate <= comparison.previousPeriod.to) {
        previous.push(a)
      }
    }

    return { currentPeriodAppts: current, previousPeriodAppts: previous }
  }, [rawAppointments, dateRange, comparison.previousPeriod, selectedBranchId, selectedServiceId, lockedBranchId])

  // Completed Visits in Current Period
  const completedVisits = useMemo(() => {
    return currentPeriodAppts.filter((a) => a.status === 'completed')
  }, [currentPeriodAppts])

  const prevCompletedVisits = useMemo(() => {
    return previousPeriodAppts.filter((a) => a.status === 'completed')
  }, [previousPeriodAppts])

  // Deduplicated Unique Patients in Current Period
  const uniquePatientsList = useMemo(() => {
    // Group all current period visits by patient
    // Supports multiple family members sharing the same phone number (patientId or phone + name)
    const map = new Map<
      string,
      {
        id: string
        name: string
        phone: string
        age?: any
        dob?: string | null
        address?: string
        city?: string
        firstVisitDate: string
        firstCompletedVisit?: any
        residence?: any
      }
    >()

    // Sort visits by date ascending
    const sorted = [...currentPeriodAppts].sort((a, b) => {
      const dA = a.date || a.createdAt || ''
      const dB = b.date || b.createdAt || ''
      return dA.localeCompare(dB)
    })

    for (const a of sorted) {
      const patientKey =
        a.patientId ||
        (a.phone
          ? `${a.phone}__${(a.patientName || '').trim().toLowerCase()}`
          : a.id)
      if (!patientKey) continue

      if (!map.has(patientKey)) {
        map.set(patientKey, {
          id: patientKey,
          name: a.patientName || 'المريض',
          phone: a.phone || '',
          age: a.age || null,
          dob: a.dob || null,
          address: a.address || a.area || a.patientResidenceSnapshot?.areaNameAr || '',
          city: a.city || a.governorate || a.patientResidenceSnapshot?.cityNameAr || '',
          firstVisitDate: a.date || (a.createdAt ? a.createdAt.split('T')[0] : getCairoDateString()),
          firstCompletedVisit: a.status === 'completed' ? a : undefined,
          residence: a.patientResidenceSnapshot || a.residence || (a.address || a.city ? { address: a.address, city: a.city } : null)
        })
      } else {
        const existing = map.get(patientKey)!
        // If first completed visit is not yet recorded and this visit is completed, prioritize its historical snapshot
        if (!existing.firstCompletedVisit && a.status === 'completed') {
          existing.firstCompletedVisit = a
          if (a.patientResidenceSnapshot || a.residence) {
            existing.residence = a.patientResidenceSnapshot || a.residence
          }
        }
      }
    }

    return Array.from(map.values())
  }, [currentPeriodAppts])

  const prevUniquePatientsCount = useMemo(() => {
    const set = new Set<string>()
    for (const a of previousPeriodAppts) {
      const patientKey =
        a.patientId ||
        (a.phone
          ? `${a.phone}__${(a.patientName || '').trim().toLowerCase()}`
          : a.id)
      if (patientKey) set.add(patientKey)
    }
    return set.size
  }, [previousPeriodAppts])

  // 1. Age Distribution Analysis
  const ageAnalysis = useMemo(() => {
    return computeAgeDistribution(uniquePatientsList)
  }, [uniquePatientsList])

  // 2. Geographic Distribution Analysis
  const { geographicData, unrecordedAreaCount, unrecordedAreaPercentage, unmappedAreaCount } = useMemo(() => {
    const areaMap = new Map<string, AreaDataPoint>()
    let unrecorded = 0
    let unmapped = 0

    // Initialize map with known geocoded areas from authoritative dataset
    for (const reg of EGYPT_AREAS_COORDINATES) {
      areaMap.set(reg.id, {
        id: reg.id,
        nameAr: reg.nameAr,
        nameEn: reg.nameEn,
        governorateAr: reg.governorateAr,
        patientCount: 0,
        percentage: 0,
        isMapped: true,
        coords: { lat: reg.lat, lng: reg.lng }
      })
    }

    for (const p of uniquePatientsList) {
      // Use residence from first completed visit in period, falling back to profile residence
      const res = p.residence
      const normalized = normalizeArea(res)

      if (normalized.normalizedId === 'unrecorded') {
        unrecorded++
        continue
      }

      if (normalized.normalizedId === 'unmapped' || normalized.normalizedId === 'unmapped_custom') {
        unmapped++
        continue
      }

      const existing = areaMap.get(normalized.normalizedId)
      if (existing) {
        existing.patientCount++
      } else {
        unmapped++
      }
    }

    const totalMappedPatients = uniquePatientsList.length
    const list = Array.from(areaMap.values())
      .filter((a) => a.patientCount > 0)
      .map((a) => ({
        ...a,
        percentage: totalMappedPatients > 0 ? Math.round((a.patientCount / totalMappedPatients) * 1000) / 10 : 0
      }))
      .sort((a, b) => b.patientCount - a.patientCount)

    return {
      geographicData: list,
      unrecordedAreaCount: unrecorded,
      unrecordedAreaPercentage: totalMappedPatients > 0 ? Math.round((unrecorded / totalMappedPatients) * 1000) / 10 : 0,
      unmappedAreaCount: unmapped
    }
  }, [uniquePatientsList])

  // 3. Payment Methods & Financial Audit
  const { paymentMethods, financialSummary, totalConfirmedAmount, totalConfirmedCount } = useMemo(() => {
    const methodsConfig = [
      { id: 'cash', nameAr: 'كاش (نقدي بالعيادة)', nameEn: 'Cash', color: '#10B981' },
      { id: 'instapay', nameAr: 'انستاباي (InstaPay)', nameEn: 'InstaPay', color: '#087CF4' },
      { id: 'wallet', nameAr: 'محافظ إلكترونية (فودافون كاش)', nameEn: 'E-Wallet', color: '#8B5CF6' },
      { id: 'other', nameAr: 'وسائل أخرى / بنكية', nameEn: 'Other', color: '#F59E0B' }
    ]

    const agg: Record<string, {
      confirmedCount: number
      confirmedAmount: number
      pendingCount: number
      pendingAmount: number
      refundedCount: number
      refundedAmount: number
      patientsSet: Set<string>
    }> = {
      cash: { confirmedCount: 0, confirmedAmount: 0, pendingCount: 0, pendingAmount: 0, refundedCount: 0, refundedAmount: 0, patientsSet: new Set() },
      instapay: { confirmedCount: 0, confirmedAmount: 0, pendingCount: 0, pendingAmount: 0, refundedCount: 0, refundedAmount: 0, patientsSet: new Set() },
      wallet: { confirmedCount: 0, confirmedAmount: 0, pendingCount: 0, pendingAmount: 0, refundedCount: 0, refundedAmount: 0, patientsSet: new Set() },
      other: { confirmedCount: 0, confirmedAmount: 0, pendingCount: 0, pendingAmount: 0, refundedCount: 0, refundedAmount: 0, patientsSet: new Set() }
    }

    let totalConf = 0
    let totalConfCount = 0
    let totalPending = 0
    let totalPendingCount = 0
    let totalRef = 0
    let totalRefCount = 0
    let uncollected = 0

    for (const a of currentPeriodAppts) {
      if (a.status === 'cancelled' || a.status === 'rejected') continue

      const rawMethod = (a.paymentMethod || 'cash').toLowerCase()
      const methodKey = rawMethod.includes('insta') ? 'instapay' : rawMethod.includes('wallet') ? 'wallet' : rawMethod.includes('cash') ? 'cash' : 'other'
      const fin = resolveAppointmentFinancials(a)
      const pId = a.phone || a.id

      if (fin.effectivePaymentStatus === 'paid') {
        agg[methodKey].confirmedCount++
        agg[methodKey].confirmedAmount += fin.paidAmt
        totalConf += fin.paidAmt
        totalConfCount++
        if (pId) agg[methodKey].patientsSet.add(pId)
      } else if (fin.effectivePaymentStatus === 'partial') {
        agg[methodKey].confirmedCount++
        agg[methodKey].confirmedAmount += fin.paidAmt
        totalConf += fin.paidAmt
        totalConfCount++
        uncollected += fin.dueAmt
        if (pId) agg[methodKey].patientsSet.add(pId)
      } else if (fin.effectivePaymentStatus === 'refunded') {
        agg[methodKey].refundedCount++
        agg[methodKey].refundedAmount += fin.refundAmt
        totalRef += fin.refundAmt
        totalRefCount++
      } else if (fin.effectivePaymentStatus === 'pending_verification') {
        agg[methodKey].pendingCount++
        agg[methodKey].pendingAmount += fin.netPrice
        totalPending += fin.netPrice
        totalPendingCount++
      } else {
        // Unpaid
        uncollected += fin.dueAmt
      }
    }

    const totalPatients = Math.max(1, uniquePatientsList.length)
    const items: PaymentMethodItem[] = methodsConfig.map((m) => {
      const data = agg[m.id]
      return {
        id: m.id,
        nameAr: m.nameAr,
        nameEn: m.nameEn,
        color: m.color,
        confirmedCount: data.confirmedCount,
        confirmedAmount: data.confirmedAmount,
        uniquePatientsCount: data.patientsSet.size,
        uniquePatientsPercentage: Math.round((data.patientsSet.size / totalPatients) * 1000) / 10,
        pendingCount: data.pendingCount,
        pendingAmount: data.pendingAmount,
        refundedCount: data.refundedCount,
        refundedAmount: data.refundedAmount
      }
    })

    const uSummary = unifiedFinanceReport?.summary
    const net = uSummary ? Number((uSummary.totalCollected - uSummary.totalRefunded).toFixed(2)) : (totalConf - totalRef)
    const recordedExp = uSummary ? uSummary.totalCashOutflows : 0

    const finData: FinancialAnalysisData = {
      confirmedCollections: uSummary ? uSummary.totalCollected : totalConf,
      uncollectedDue: uSummary ? uSummary.receivablesDue : uncollected,
      refunds: uSummary ? uSummary.totalRefunded : totalRef,
      recordedExpenses: recordedExp,
      netCollections: net,
      operatingSurplus: uSummary ? uSummary.netCashFlow : (net - recordedExp),
    }

    return {
      paymentMethods: items,
      financialSummary: finData,
      totalConfirmedAmount: uSummary ? uSummary.totalCollected : totalConf,
      totalConfirmedCount: totalConfCount
    }
  }, [currentPeriodAppts, uniquePatientsList, unifiedFinanceReport])

  // Previous Period Financials
  const prevNetCollections = useMemo(() => {
    let conf = 0
    let ref = 0
    for (const a of previousPeriodAppts) {
      if (a.status === 'cancelled' || a.status === 'rejected') continue
      const fin = resolveAppointmentFinancials(a)
      conf += fin.paidAmt
      ref += fin.refundAmt
    }
    return Number((conf - ref).toFixed(2))
  }, [previousPeriodAppts])

  // 4. Diagnosis Trends
  const { diagnosesList, confirmedDiagCount, unclassifiedDiagCount } = useMemo(() => {
    const diagMap = new Map<string, { name: string; key: string; patientSet: Set<string>; isUnclassified: boolean }>()
    let confCount = 0
    let unclassCount = 0

    // Combine diagnoses from completed visits and issued prescriptions
    for (const a of completedVisits) {
      const rawDiag = a.diagnosis || (a.drugs && a.drugs.length > 0 ? 'استشارة علاجية' : null)
      const normalized = normalizeDiagnosis(rawDiag)
      const pId = a.phone || a.id

      if (normalized.isUnclassified) {
        unclassCount++
      } else {
        confCount++
      }

      if (!diagMap.has(normalized.key)) {
        diagMap.set(normalized.key, {
          name: normalized.name,
          key: normalized.key,
          patientSet: new Set(),
          isUnclassified: normalized.isUnclassified
        })
      }
      if (pId) diagMap.get(normalized.key)!.patientSet.add(pId)
    }

    const totalVisitsCount = Math.max(1, completedVisits.length)
    const list = Array.from(diagMap.values())
      .map((d) => ({
        name: d.name,
        normalizedKey: d.key,
        patientCount: d.patientSet.size,
        percentage: Math.round((d.patientSet.size / totalVisitsCount) * 1000) / 10,
        isConfirmed: !d.isUnclassified,
        isUnclassified: d.isUnclassified
      }))
      .sort((a, b) => b.patientCount - a.patientCount)

    return { diagnosesList: list, confirmedDiagCount: confCount, unclassifiedDiagCount: unclassCount }
  }, [completedVisits])

  // 5. New vs. Returning Patients
  const { newPatientsCount, newPatientsPercentage, returningPatientsCount, returningPatientsPercentage } = useMemo(() => {
    let newCount = 0
    let retCount = 0

    const periodStart = dateRange.from

    for (const p of uniquePatientsList) {
      // Check if patient had any completed visit prior to periodStart across ALL appointments
      const hadPriorVisit = rawAppointments.some((a) => {
        const pKey = a.phone || a.patientId || a.id
        if (pKey !== p.id) return false
        if (a.status !== 'completed') return false
        const vDate = a.date || (a.createdAt ? a.createdAt.split('T')[0] : '')
        return vDate && vDate < periodStart
      })

      if (hadPriorVisit) {
        retCount++
      } else {
        newCount++
      }
    }

    const total = Math.max(1, uniquePatientsList.length)
    return {
      newPatientsCount: newCount,
      newPatientsPercentage: Math.round((newCount / total) * 1000) / 10,
      returningPatientsCount: retCount,
      returningPatientsPercentage: Math.round((retCount / total) * 1000) / 10
    }
  }, [uniquePatientsList, rawAppointments, dateRange.from])

  // 6. Attendance Metrics
  const attendanceMetrics = useMemo(() => {
    return computeAttendanceMetrics(currentPeriodAppts)
  }, [currentPeriodAppts])

  const prevAttendanceMetrics = useMemo(() => {
    return computeAttendanceMetrics(previousPeriodAppts)
  }, [previousPeriodAppts])

  // 7. Timing Metrics (Waiting & Consultation)
  const timingMetrics = useMemo(() => {
    return computeTimingMetrics(completedVisits)
  }, [completedVisits])

  // 8. Peak Times Heatmap
  const { cells: heatmapCells, maxDensity: heatmapMaxDensity, peakCell: heatmapPeakCell } = useMemo(() => {
    return computePeakTimesHeatmap(currentPeriodAppts, heatmapMode)
  }, [currentPeriodAppts, heatmapMode])

  // 9. Services Performance
  const servicesPerformance = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number; rev: number; patientSet: Set<string>; isArchived: boolean }>()

    for (const a of completedVisits) {
      const sId = a.serviceId || a.serviceName || 'كشف'
      const sName = a.serviceName || 'كشف عادي'
      const price = Number(a.servicePrice) || 0
      const pId = a.phone || a.id

      if (!map.has(sId)) {
        map.set(sId, {
          id: sId,
          name: sName,
          count: 0,
          rev: 0,
          patientSet: new Set(),
          isArchived: false
        })
      }
      const entry = map.get(sId)!
      entry.count++
      entry.rev += price
      if (pId) entry.patientSet.add(pId)
    }

    return Array.from(map.values()).map((s) => ({
      id: s.id,
      name: s.name,
      completedVisitsCount: s.count,
      uniquePatientsCount: s.patientSet.size,
      totalRevenue: s.rev,
      averagePrice: s.count > 0 ? s.rev / s.count : 0,
      isArchived: s.isArchived
    }))
  }, [completedVisits])

  // 10. Multi-Branch Comparison
  const branchComparison = useMemo(() => {
    if (branches.length <= 1) return []

    return branches.map((b) => {
      const branchAppts = currentPeriodAppts.filter((a) => {
        const bId = a.branch_id || a.branchId
        if (bId) return bId === b.id
        return b.isMain
      })

      const completed = branchAppts.filter((a) => a.status === 'completed')
      const pSet = new Set(branchAppts.map((a) => a.phone || a.id).filter(Boolean))
      const unifiedBranch = unifiedFinanceReport?.branchComparison?.find((ub) => ub.branchId === b.id)
      let coll = 0
      if (unifiedBranch) {
        coll = unifiedBranch.collected
      } else {
        for (const a of branchAppts) {
          if (a.status === 'cancelled' || a.status === 'rejected') continue
          coll += resolveAppointmentFinancials(a).paidAmt
        }
      }
      const timing = computeTimingMetrics(completed)
      const att = computeAttendanceMetrics(branchAppts)

      return {
        branchId: b.id,
        branchName: b.name,
        isMain: !!b.isMain,
        completedVisits: completed.length,
        uniquePatients: pSet.size,
        confirmedCollections: Number(coll.toFixed(2)),
        avgWaitMins: timing.meanWaitingMinutes,
        attendanceRate: att.attendanceRate
      }
    })
  }, [branches, currentPeriodAppts, unifiedFinanceReport])

  // 11. Data Completeness Report
  const completenessReport = useMemo(() => {
    return computeDataCompleteness(uniquePatientsList, completedVisits)
  }, [uniquePatientsList, completedVisits])

  // Incomplete items for review dialog
  const incompletePatients = useMemo(() => {
    return uniquePatientsList
      .filter((p) => {
        const missing: string[] = []
        if (!p.dob && (p.age === undefined || p.age === null || String(p.age).trim() === '')) {
          missing.push((isRtl ? 'العمر' : 'Age'))
        }
        if (!p.city && !p.address) {
          missing.push((isRtl ? 'المنطقة السكنية' : 'Residential area'))
        }
        return missing.length > 0
      })
      .map((p) => {
        const missing: string[] = []
        if (!p.dob && (p.age === undefined || p.age === null || String(p.age).trim() === '')) {
          missing.push((isRtl ? 'العمر' : 'Age'))
        }
        if (!p.city && !p.address) {
          missing.push((isRtl ? 'المنطقة السكنية' : 'Residential area'))
        }
        return {
          id: p.id,
          name: p.name,
          phone: p.phone,
          missingFields: missing
        }
      })
  }, [uniquePatientsList, isRtl])

  const incompleteVisits = useMemo(() => {
    return completedVisits
      .filter((v) => {
        const missing: string[] = []
        if (!v.diagnosis || v.diagnosis.trim().length <= 1) {
          missing.push((isRtl ? 'التشخيص الطبي' : 'Diagnosis'))
        }
        if (!v.startedAt || !v.completedAt) {
          missing.push((isRtl ? 'توقيتات الكشف' : 'Visit timestamps'))
        }
        return missing.length > 0
      })
      .map((v) => {
        const missing: string[] = []
        if (!v.diagnosis || v.diagnosis.trim().length <= 1) {
          missing.push((isRtl ? 'التشخيص الطبي' : 'Diagnosis'))
        }
        if (!v.startedAt || !v.completedAt) {
          missing.push((isRtl ? 'توقيتات الكشف' : 'Visit timestamps'))
        }
        return {
          id: v.id,
          patientName: v.patientName || 'المريض',
          date: v.date || '',
          missingFields: missing
        }
      })
  }, [completedVisits, isRtl])

  // Metric Deltas
  const uniquePatientsDelta = useMemo(() => {
    return comparePrevious ? calculateDelta(uniquePatientsList.length, prevUniquePatientsCount) : null
  }, [comparePrevious, uniquePatientsList.length, prevUniquePatientsCount])

  const completedVisitsDelta = useMemo(() => {
    return comparePrevious ? calculateDelta(completedVisits.length, prevCompletedVisits.length) : null
  }, [comparePrevious, completedVisits.length, prevCompletedVisits.length])

  const attendanceRateDelta = useMemo(() => {
    return comparePrevious ? calculateDelta(attendanceMetrics.attendanceRate, prevAttendanceMetrics.attendanceRate) : null
  }, [comparePrevious, attendanceMetrics.attendanceRate, prevAttendanceMetrics.attendanceRate])

  const netCollectionsDelta = useMemo(() => {
    return comparePrevious ? calculateDelta(financialSummary.netCollections, prevNetCollections) : null
  }, [comparePrevious, financialSummary.netCollections, prevNetCollections])

  // ==========================================================================
  // EXPORT HANDLERS
  // ==========================================================================

  const getExportPayload = () => {
    const activeBranchName =
      selectedBranchId === 'all'
        ? 'جميع الفروع'
        : branches.find((b) => b.id === selectedBranchId)?.name || 'الفرع المحدد'

    return {
      clinic,
      branchName: activeBranchName,
      dateRange,
      comparisonRange: comparePrevious ? comparison.previousPeriod : null,
      exportTime: new Date().toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' }),
      kpis: {
        uniquePatients: uniquePatientsList.length,
        completedVisits: completedVisits.length,
        attendanceRate: attendanceMetrics.attendanceRate,
        netCollections: financialSummary.netCollections,
        meanWaitMins: timingMetrics.meanWaitingMinutes,
        meanConsultMins: timingMetrics.meanConsultationMinutes,
        completenessScore: completenessReport.overallPercentage
      },
      ageAnalysis,
      geographicData,
      unrecordedAreaCount,
      paymentMethods,
      financialSummary,
      diagnoses: diagnosesList,
      services: servicesPerformance,
      attendanceMetrics,
      timingMetrics,
      canViewFinance
    }
  }

  const handleExportExcel = async () => {
    try {
      toast.info((isRtl ? 'جاري إعداد مصنف الإكسيل المعتمد للتحليلات...' : 'Preparing the analytics Excel workbook...'))
      await exportAnalyticsToExcel(getExportPayload())
      toast.success((isRtl ? 'تم تصدير ملف الإكسيل بنجاح!' : 'Excel file exported successfully!'))
    } catch (err: any) {
      console.error(err)
      toast.error((isRtl ? 'حدث خطأ أثناء تصدير الإكسيل: ' : 'Excel export failed: ') + err.message)
    }
  }

  const handleExportPdf = () => {
    try {
      printAnalyticsReport(getExportPayload())
    } catch (err: any) {
      console.error(err)
      toast.error((isRtl ? 'حدث خطأ أثناء تحضير الطباعة: ' : 'Print preparation failed: ') + err.message)
    }
  }

  // Loading Screen
  if (isLoadingClinic) {
    return <PageSkeleton variant="dashboard" />
  }

  return (
    <div className="space-y-6 pb-16 max-w-7xl mx-auto" dir={dir}>
      {/* 1. Page Title & Action Bar */}
      <div data-tour="an-header" className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-black mb-1.5">
            <BarChart3 className="w-3.5 h-3.5" />
            <span>ClinicOS Analytics & Intelligence</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-foreground tracking-tight">
            {isRtl ? 'التحليلات والإحصائيات الطبية والتشغيلية' : 'Medical & Operational Analytics'}
          </h1>
          <p className="text-xs text-muted-foreground font-medium mt-0.5">
            {isRtl ? 'مؤشرات أداء متكاملة تدعم اتخاذ القرارات السريرية، الإدارية، والمالية الدقيقة' : 'Integrated KPIs that support precise clinical, administrative and financial decisions'}
          </p>
        </div>
      </div>

      {/* 2. Unified Filters Bar */}
      <AnalyticsFiltersBar
        datePreset={datePreset}
        setDatePreset={handleSetPreset}
        dateRange={dateRange}
        setDateRange={setDateRange}
        branches={branches}
        selectedBranchId={selectedBranchId}
        setSelectedBranchId={setSelectedBranchId}
        services={clinic?.services || []}
        selectedServiceId={selectedServiceId}
        setSelectedServiceId={setSelectedServiceId}
        comparePrevious={comparePrevious}
        setComparePrevious={setComparePrevious}
        comparison={comparison}
        isLoading={isLoadingData}
        onRefresh={() => {
          setIsLoadingData(true)
          setFinanceRefreshTick((n) => n + 1)
          setTimeout(() => setIsLoadingData(false), 400)
        }}
        onExportExcel={handleExportExcel}
        onExportPdf={handleExportPdf}
        lastUpdatedText={isRtl ? `آخر تحديث: ${lastUpdated || 'الآن'}` : `Last updated: ${lastUpdated || 'now'}`}
        isRtl={isRtl}
        language={language}
      />

      {financeError && canViewFinance && (
        <div className="p-4 rounded-2xl bg-destructive/10 border border-destructive/30 text-destructive flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{financeError} — {labEnabled
              ? (isRtl ? 'الأرقام المعروضة قد لا تشمل كل المصروفات والمعمل.' : 'The figures shown may not include all expenses and lab data.')
              : (isRtl ? 'الأرقام المعروضة قد لا تشمل كل المصروفات.' : 'The figures shown may not include all expenses.')}</span>
          </div>
          <button
            type="button"
            onClick={() => setFinanceRefreshTick((n) => n + 1)}
            className="px-3 py-1 bg-destructive text-white rounded-lg text-xs font-bold hover:bg-destructive/90 transition cursor-pointer"
          >
            {isRtl ? 'إعادة المحاولة' : 'Retry'}
          </button>
        </div>
      )}

      {/* 3. Top Core KPI Cards */}
      <AnalyticsKpiCards
        uniquePatients={uniquePatientsList.length}
        uniquePatientsDelta={uniquePatientsDelta}
        completedVisits={completedVisits.length}
        completedVisitsDelta={completedVisitsDelta}
        attendanceRate={attendanceMetrics.attendanceRate}
        attendanceRateDelta={attendanceRateDelta}
        netCollections={financialSummary.netCollections}
        netCollectionsDelta={netCollectionsDelta}
        avgWaitMins={timingMetrics.meanWaitingMinutes}
        avgConsultMins={timingMetrics.meanConsultationMinutes}
        validTimingCount={timingMetrics.validConsultationCount}
        completenessScore={completenessReport.overallPercentage}
        canViewFinance={canViewFinance}
        onOpenCompletenessModal={() => {}}
        isRtl={isRtl}
        language={language}
      />

      {/* 4. Geographic Distribution (Interactive Vector Map & Ranked Areas List) */}
      <GeographicDistributionCard
        areaData={geographicData}
        unrecordedCount={unrecordedAreaCount}
        unrecordedPercentage={unrecordedAreaPercentage}
        unmappedCount={unmappedAreaCount}
        totalPatients={uniquePatientsList.length}
        onOpenMissingLocationsModal={() => {}}
        isRtl={isRtl}
        language={language}
      />

      {/* 5. Age Distribution & Diagnosis Trends Grid (2 cols) */}
      <div data-tour="an-charts" className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Age Distribution Card */}
        <AgeDistributionCard
          ageAnalysis={ageAnalysis}
          totalPatients={uniquePatientsList.length}
          isRtl={isRtl}
          language={language}
        />

        {/* Diagnosis Trends Card */}
        <DiagnosisTrendsCard
          diagnoses={diagnosesList}
          totalClinicalVisits={completedVisits.length}
          confirmedCount={confirmedDiagCount}
          unclassifiedCount={unclassifiedDiagCount}
          isRtl={isRtl}
          language={language}
        />
      </div>

      {/* 6. Payment Methods & Financial Analysis Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Payment Analytics Card */}
        <PaymentAnalyticsCard
          methods={paymentMethods}
          totalConfirmedAmount={totalConfirmedAmount}
          totalConfirmedCount={totalConfirmedCount}
          totalPendingAmount={financialSummary.uncollectedDue}
          totalPendingCount={0}
          totalRefundedAmount={financialSummary.refunds}
          totalRefundedCount={0}
          netCollectionAmount={financialSummary.netCollections}
          totalPatientsCount={uniquePatientsList.length}
          canViewFinance={canViewFinance}
          isRtl={isRtl}
          language={language}
        />

        {/* Financial Analysis Card */}
        <FinancialAnalysisCard
          data={financialSummary}
          canViewFinance={canViewFinance}
          isRtl={isRtl}
          language={language}
        />
      </div>

      {/* 6.5 Unified Financial Trends: Expenses, Purchases, Lab vs Clinic, Branch Financials */}
      {canViewFinance && unifiedFinanceReport && (
        <div className="ios-glass-card p-6 rounded-3xl border border-border/80 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border/80">
            <div>
              <h3 className="font-black text-sm text-foreground">
                {isRtl ? 'التدفقات المالية الموحدة عبر الزمن (مطابقة لتقرير المالية)' : 'Unified Cash Flows Over Time (matches the finance report)'}
              </h3>
              <p className="text-[0.6875rem] text-muted-foreground">
                {labEnabled
                  ? (isRtl ? 'الإيرادات، المقبوضات، المصروفات التشغيلية، مدفوعات المشتريات، المعمل مقابل العيادة، ومقارنة الفروع' : 'Revenue, collections, operating expenses, purchase payments, lab vs clinic, and branch comparison')
                  : (isRtl ? 'الإيرادات، المقبوضات، المصروفات التشغيلية، مدفوعات المشتريات، ومقارنة الفروع' : 'Revenue, collections, operating expenses, purchase payments, and branch comparison')}
              </p>
            </div>
            <span className="text-xs font-black px-3 py-1 rounded-full bg-primary/10 text-primary">
              {isRtl ? 'صافي الحركة النقدية:' : 'Net cash flow:'} {unifiedFinanceReport.summary.netCashFlow.toLocaleString(numLocale)} {currency}
            </span>
          </div>

          {unifiedFinanceReport.insights && (
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
              <KpiTile label={isRtl ? 'صافي المحصّل' : 'Net collected'} value={unifiedFinanceReport.summary.totalCollected - unifiedFinanceReport.summary.totalRefunded} previous={previousFinance ? previousFinance.summary.totalCollected - previousFinance.summary.totalRefunded : null} tone="emerald" isRtl={isRtl} />
              <KpiTile label={isRtl ? 'نسبة التحصيل %' : 'Collection rate %'} value={unifiedFinanceReport.insights.collectionRate} previous={previousFinance?.insights.collectionRate} money={false} tone="primary" isRtl={isRtl} />
              <KpiTile label={isRtl ? 'متوسط قيمة الزيارة' : 'Average ticket'} value={unifiedFinanceReport.insights.averageTicket} previous={previousFinance?.insights.averageTicket} tone="sky" isRtl={isRtl} />
              <KpiTile label={isRtl ? 'متوسط التحصيل اليومي' : 'Average daily collection'} value={unifiedFinanceReport.insights.averageDailyCollected} previous={previousFinance?.insights.averageDailyCollected} tone="teal" isRtl={isRtl} />
              <KpiTile label={isRtl ? 'الخصومات من الإيراد %' : 'Discounts to revenue %'} value={unifiedFinanceReport.insights.discountRate} previous={previousFinance?.insights.discountRate} inverse money={false} tone="rose" isRtl={isRtl} />
              <KpiTile label={isRtl ? 'المصروفات من الإيراد %' : 'Expenses to revenue %'} value={unifiedFinanceReport.insights.expenseRatio} previous={previousFinance?.insights.expenseRatio} inverse money={false} tone="amber" isRtl={isRtl} />
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            {labEnabled && (
            <div className="p-4 rounded-2xl bg-secondary/40 border border-border/60 space-y-2">
              <div className="font-black text-foreground">{isRtl ? 'العيادة مقابل المعمل' : 'Clinic vs Lab'}</div>
              <div className="flex justify-between"><span>{isRtl ? 'إيراد العيادة:' : 'Clinic revenue:'}</span><strong className="font-mono">{unifiedFinanceReport.departmentComparison.clinicRevenue.toLocaleString(numLocale)} {currency}</strong></div>
              <div className="flex justify-between"><span>{isRtl ? 'تحصيل العيادة:' : 'Clinic collected:'}</span><strong className="font-mono text-emerald-600">{unifiedFinanceReport.departmentComparison.clinicCollected.toLocaleString(numLocale)} {currency}</strong></div>
              <div className="flex justify-between"><span>{isRtl ? 'إيراد المعمل:' : 'Lab revenue:'}</span><strong className="font-mono">{unifiedFinanceReport.departmentComparison.labRevenue.toLocaleString(numLocale)} {currency}</strong></div>
              <div className="flex justify-between"><span>{isRtl ? 'تحصيل المعمل:' : 'Lab collected:'}</span><strong className="font-mono text-teal-600">{unifiedFinanceReport.departmentComparison.labCollected.toLocaleString(numLocale)} {currency}</strong></div>
            </div>
            )}

            <div className="p-4 rounded-2xl bg-secondary/40 border border-border/60 space-y-2">
              <div className="font-black text-foreground">{isRtl ? 'توزيع المصروفات حسب التصنيف' : 'Expenses by Category'}</div>
              {unifiedFinanceReport.expensesByCategory.length === 0 ? (
                <p className="text-muted-foreground">{isRtl ? 'لا توجد مصروفات في هذه الفترة.' : 'No expenses in this period.'}</p>
              ) : (
                unifiedFinanceReport.expensesByCategory.slice(0, 5).map((cat) => (
                  <div key={cat.category} className="flex justify-between">
                    <span>{categoryLabels[cat.category] || cat.category} ({cat.count})</span>
                    <strong className="font-mono">{cat.amount.toLocaleString(numLocale)} {currency}</strong>
                  </div>
                ))
              )}
            </div>

            <div className="p-4 rounded-2xl bg-secondary/40 border border-border/60 space-y-2">
              <div className="font-black text-foreground">{isRtl ? 'أعلى مصادر الإيرادات' : 'Top Revenue Sources'}</div>
              {unifiedFinanceReport.topRevenueSources.length === 0 ? (
                <p className="text-muted-foreground">{isRtl ? 'لا توجد إيرادات مسجلة في هذه الفترة.' : 'No revenue recorded in this period.'}</p>
              ) : (
                unifiedFinanceReport.topRevenueSources.slice(0, 5).map((src) => (
                  <div key={`${src.source}_${src.name}`} className="flex justify-between">
                    <span className="truncate max-w-[160px]">{tDynamic(src.name)}</span>
                    <strong className="font-mono">{src.total.toLocaleString(numLocale)} {currency}</strong>
                  </div>
                ))
              )}
            </div>
          </div>

          {unifiedFinanceReport.timeline.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="bg-secondary/60 text-muted-foreground">
                  <tr>
                    <th className="p-2">{isRtl ? 'التاريخ' : 'Date'}</th>
                    <th className="p-2">{isRtl ? 'الإيرادات' : 'Revenue'}</th>
                    <th className="p-2">{isRtl ? 'المقبوضات' : 'Collections'}</th>
                    <th className="p-2">{isRtl ? 'المصروفات التشغيلية' : 'Operating Expenses'}</th>
                    <th className="p-2">{isRtl ? 'مدفوعات المشتريات' : 'Purchase Payments'}</th>
                    <th className="p-2">{isRtl ? 'صافي الحركة النقدية' : 'Net Cash Flow'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {unifiedFinanceReport.timeline.slice(-14).map((pt) => (
                    <tr key={pt.key}>
                      <td className="p-2 font-mono font-bold">{pt.date}</td>
                      <td className="p-2 font-mono">{pt.revenue.toLocaleString(numLocale)}</td>
                      <td className="p-2 font-mono text-emerald-600 font-bold">{pt.collected.toLocaleString(numLocale)}</td>
                      <td className="p-2 font-mono text-amber-600">{pt.operatingExpenses.toLocaleString(numLocale)}</td>
                      <td className="p-2 font-mono text-rose-600">{pt.purchasePayments.toLocaleString(numLocale)}</td>
                      <td className={`p-2 font-mono font-black ${pt.netCashFlow >= 0 ? 'text-sky-600' : 'text-rose-600'}`}>
                        {pt.netCashFlow.toLocaleString(numLocale)} {currency}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 7. New vs. Returning Patients & Attendance/No-Show Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* New vs Returning Patients */}
        <NewVsReturningCard
          newPatientsCount={newPatientsCount}
          newPatientsPercentage={newPatientsPercentage}
          returningPatientsCount={returningPatientsCount}
          returningPatientsPercentage={returningPatientsPercentage}
          totalPatients={uniquePatientsList.length}
          isRtl={isRtl}
          language={language}
        />

        {/* Attendance, Cancellation & No-Show */}
        <AttendanceNoShowCard
          metrics={attendanceMetrics}
          isRtl={isRtl}
          language={language}
        />
      </div>

      {/* 8. Peak Times Heatmap */}
      <PeakTimesHeatmapCard
        cells={heatmapCells}
        maxDensity={heatmapMaxDensity}
        peakCell={heatmapPeakCell}
        mode={heatmapMode}
        setMode={setHeatmapMode}
        isRtl={isRtl}
        language={language}
      />

      {/* 9. Waiting & Consultation Duration */}
      <WaitingDurationCard
        metrics={timingMetrics}
        serviceBreakdown={servicesPerformance.map((s) => ({
          serviceName: s.name,
          meanWaitMins: timingMetrics.meanWaitingMinutes,
          meanConsultMins: timingMetrics.meanConsultationMinutes,
          visitsCount: s.completedVisitsCount
        }))}
        isRtl={isRtl}
        language={language}
      />

      {/* 10. Services Performance */}
      <ServicesPerformanceCard
        services={servicesPerformance}
        totalRevenue={financialSummary.confirmedCollections}
        isRtl={isRtl}
        language={language}
      />

      {/* 11. Multi-Branch Comparison (Renders only if clinic has >= 2 branches) */}
      <BranchComparisonCard
        branches={branchComparison}
        canViewFinance={canViewFinance}
        isRtl={isRtl}
        language={language}
      />

      {/* 12. Data Completeness & Quality Audit Card */}
      <DataCompletenessCard
        report={completenessReport}
        incompletePatients={incompletePatients}
        incompleteVisits={incompleteVisits}
        slug={slug}
        isRtl={isRtl}
        language={language}
      />
    </div>
  )
}
