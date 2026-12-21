'use client'
import { loadClinicProfile } from '@/lib/clinic-profile-client'

import { motion, useReducedMotion } from 'framer-motion'
import { use, useState, useEffect, useMemo, useRef, useCallback } from 'react'
import dynamic from 'next/dynamic'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import {
  Receipt, Wallet, CreditCard, Banknote,
  Search, Printer,
  Calendar, Eye, FileSpreadsheet, X,
  ChevronLeft, ChevronRight, Pencil, Trash2, Tag, Clock3, RotateCcw, TrendingUp, ArrowUpRight
} from 'lucide-react'
import Link from 'next/link'
import { KpiTile } from '@/components/clinic/finance/FinanceUi'
import { RevenueEditModal, callFinanceEntriesApi } from '@/components/clinic/FinanceEntryModals'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { Modal, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { db } from '@/lib/firebase'
import { collection, query, where, onSnapshot, limit } from 'firebase/firestore'
import { toast } from 'sonner'
import type { InvoiceData } from '@/components/clinic/InvoiceView'
import { formatCairo12Hour } from '@/lib/queue-calculator'
import { useLanguage } from '@/context/LanguageContext'
import { useClinicReadOnly } from '@/context/ClinicAccessContext'
import { ExpensesTab } from '@/components/clinic/ExpensesTab'
import { isClinicFeatureEnabled } from '@/lib/featurePermissions'
import { EXPENSE_CATEGORY_LABELS } from '@/lib/clinic-erp'
import {
  resolveAppointmentFinancials,
  resolveExpenseDateYmd,
  toCairoYmd,
  type UnifiedFinancialReport,
} from '@/lib/financial-reporting'
import { publishClinicQueueSignal, subscribeClinicQueueSignal } from '@/lib/queueSync'
import { useSearchParams } from 'next/navigation'
import { LatchedModal } from '@/components/ui/modal'

const InvoiceView = dynamic(
  () => import('@/components/clinic/InvoiceView').then(mod => mod.InvoiceView),
  { ssr: false }
)

export default function AccountsClient({ slug }: { slug: string }) {
  const { t, tDynamic, language, dir, isRtl } = useLanguage()
  const isReadOnly = useClinicReadOnly()
  const prefersReducedMotion = useReducedMotion()

  const [clinic, setClinic] = useState<any>(null)
  const [appointments, setAppointments] = useState<any[]>([])
  const [unifiedReport, setUnifiedReport] = useState<UnifiedFinancialReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)
  const financeAbortRef = useRef<AbortController | null>(null)
  const financeSeqRef = useRef(0)
  const [methodFilter, setMethodFilter] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [search, setSearch] = useState('')
  // The accounts screen is the daily cash desk: open on today; "All" is one tap away.
  const [fromDate, setFromDate] = useState(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date()))
  const [toDate, setToDate] = useState(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date()))
  const [selectedBranchId, setSelectedBranchId] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('clinic_selected_branch') || 'all'
    }
    return 'all'
  })
  const [isProcessing, setIsProcessing] = useState(false)
  const searchParams = useSearchParams()
  const [selectedInvoice, setSelectedInvoice] = useState<InvoiceData | null>(null)
  const [accountsSubTab, setAccountsSubTab] = useState<'revenues' | 'expenses'>(
    searchParams?.get('tab') === 'expenses' ? 'expenses' : 'revenues'
  )
  const effectiveAccountsSubTab: 'revenues' | 'expenses' =
    accountsSubTab === 'expenses' && (!clinic || isClinicFeatureEnabled(clinic, 'expenses'))
      ? 'expenses'
      : 'revenues'
  const handleSelectAccountsSubTab = (nextTab: 'revenues' | 'expenses') => {
    setAccountsSubTab(nextTab)
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      if (nextTab === 'expenses') {
        url.searchParams.set('tab', 'expenses')
      } else {
        url.searchParams.delete('tab')
      }
      window.history.replaceState({}, '', url.toString())
    }
  }
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 15
  const [discountTarget, setDiscountTarget] = useState<any | null>(null)
  const [discountValue, setDiscountValue] = useState('')
  const [editingRevenue, setEditingRevenue] = useState<Record<string, any> | null>(null)

  const todayCairoStr = useMemo(() => {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())
  }, [])

  const setDatePreset = (preset: 'today' | 'week' | 'month' | 'all') => {
    setCurrentPage(1)
    if (preset === 'today') {
      setFromDate(todayCairoStr)
      setToDate(todayCairoStr)
    } else if (preset === 'week') {
      const d = new Date()
      d.setDate(d.getDate() - 7)
      const weekAgo = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d)
      setFromDate(weekAgo)
      setToDate(todayCairoStr)
    } else if (preset === 'month') {
      const d = new Date()
      const year = d.getFullYear()
      const month = String(d.getMonth() + 1).padStart(2, '0')
      setFromDate(`${year}-${month}-01`)
      setToDate(todayCairoStr)
    } else {
      setFromDate('')
      setToDate('')
    }
  }

  const isDoctor = useMemo(() => {
    if (clinic?.staffRole === 'doctor' || clinic?.staffRole === 'owner') return true
    if (typeof window !== 'undefined') {
      return localStorage.getItem('clinic_role') === 'doctor'
    }
    return false
  }, [clinic])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const bump = () => setRefreshTick((n) => n + 1)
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
    let unsubscribe: (() => void) | null = null
    let cancelled = false
    if (financeAbortRef.current) financeAbortRef.current.abort()
    const controller = new AbortController()
    financeAbortRef.current = controller
    const seq = ++financeSeqRef.current

    const fetchTransactions = async () => {
      try {
        setLoadError(null)
        const cData = clinic || (await loadClinicProfile(slug))
        if (cancelled) return
        if (!clinic) setClinic(cData)

        const params = new URLSearchParams()
        params.set('from', fromDate || '2020-01-01')
        params.set('to', toDate || '2099-12-31')
        if (selectedBranchId && selectedBranchId !== 'all') {
          params.set('branchId', selectedBranchId)
        }

        const apiRes = await fetch(`/api/clinic/${encodeURIComponent(slug)}/finance?${params.toString()}`, {
          cache: 'no-store',
          credentials: 'same-origin',
          signal: controller.signal,
        })
        const apiData = await apiRes.json().catch(() => ({}))
        if (cancelled || seq !== financeSeqRef.current) return

        if (apiRes.ok && apiData.success) {
          setUnifiedReport(apiData.report || null)
          const list = Array.isArray(apiData.appointments) ? apiData.appointments : []
          list.sort((a: any, b: any) => new Date(b.createdAt || b.date || 0).getTime() - new Date(a.createdAt || a.date || 0).getTime())
          setAppointments(list)
          setLoading(false)
          return
        }

        if (apiRes.status === 403 && cData?.id) {
          // Clinic without unified finance module: read full un-capped collection directly
          const apptQ = query(collection(db, 'appointments'), where('clinic_id', '==', cData.id), limit(500))
          unsubscribe = onSnapshot(
            apptQ,
            (snapshot) => {
              if (cancelled) return
              const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }))
              list.sort((a: any, b: any) => new Date(b.createdAt || b.date || 0).getTime() - new Date(a.createdAt || a.date || 0).getTime())
              setAppointments(list)
              setLoading(false)
            },
            () => {
              if (!cancelled) {
                setLoadError(isRtl ? 'تعذر تحميل سجل الحسابات' : 'Could not load the accounts log')
                setLoading(false)
              }
            },
          )
          return
        }

        setLoadError(apiData?.error || (isRtl ? 'تعذر تحميل البيانات المالية' : 'Could not load financial data'))
        setLoading(false)
      } catch (err: any) {
        if (err?.name === 'AbortError' || cancelled) return
        console.error(err)
        setLoadError(isRtl ? 'تعذر الاتصال بخدمة الحسابات' : 'Could not reach the accounts service')
        setLoading(false)
      }
    }
    void fetchTransactions()

    return () => {
      cancelled = true
      controller.abort()
      if (unsubscribe) unsubscribe()
    }
  }, [slug, fromDate, toDate, selectedBranchId, refreshTick])

  // Confirm payment with audit trail
  const handleConfirmPayment = async (item: any) => {
    if (!item.id || isProcessing || isReadOnly) return
    setIsProcessing(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/payments/confirm`, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentId: item.id })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'PAYMENT_CONFIRM_FAILED')
      }
      if (data.appointment) {
        setAppointments((prev) =>
          prev.map((a) => (a.id === item.id ? { ...a, ...data.appointment } : a)),
        )
      }
      toast.success(isRtl ? 'تم تأكيد استلام الدفعة بنجاح وتسجيلها في الحسابات' : 'Payment receipt confirmed and recorded in accounts')
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('clinic_payment_confirmed', { detail: { appointmentId: item.id } }))
        window.dispatchEvent(new CustomEvent('clinic_erp_updated', { detail: { type: 'payment_confirm', appointmentId: item.id } }))
      }
      publishClinicQueueSignal(slug)
    } catch {
      toast.error(isRtl ? 'خطأ في تأكيد الدفع' : 'Error confirming payment')
    } finally {
      setIsProcessing(false)
    }
  }

  // Record discount with previous price preserved
  const applyDiscount = async (item: any, discountAmount: number) => {
    if (!item.id || isProcessing || isReadOnly) return
    setIsProcessing(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/appointments/manage`, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'discount',
          appointmentId: item.id,
          discountType: 'fixed',
          discountValue: Number(discountAmount) || 0,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success || !data.appointment) {
        throw new Error(data.error || 'DISCOUNT_FAILED')
      }
      setAppointments((prev) =>
        prev.map((a) => (a.id === item.id ? { ...a, ...data.appointment } : a)),
      )
      toast.success(isRtl ? 'تم تطبيق الخصم وتحديث الإجمالي المالي' : 'Discount applied and total updated')
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('clinic_erp_updated', { detail: { type: 'discount', appointmentId: item.id } }))
      }
      publishClinicQueueSignal(slug)
    } catch {
      toast.error(isRtl ? 'خطأ في تطبيق الخصم' : 'Error applying discount')
    } finally {
      setIsProcessing(false)
    }
  }

  /** Doctor only: drop a revenue entry from every report (the visit itself stays). Same API as Financial Reports. */
  const handleRemoveRevenue = async (item: any) => {
    if (!isDoctor || isReadOnly || isProcessing) return
    const ok = await confirmDialog({
      tone: 'danger',
      title: isRtl ? `حذف عملية ${item.patientName || ''}؟` : `Delete the entry for ${item.patientName || 'this patient'}?`,
      description: isRtl
        ? 'المبلغ هيتشال من كل التقارير والخزينة. الكشف نفسه هيفضل في سجل المريض.'
        : 'The amount leaves every report and the cash totals. The visit itself stays in the patient record.',
      confirmLabel: isRtl ? 'احذف' : 'Delete',
    })
    if (!ok) return
    setIsProcessing(true)
    try {
      await callFinanceEntriesApi(slug, { action: 'remove_revenues', ids: [item.id] }, isRtl)
      setAppointments((prev) => prev.filter((a) => a.id !== item.id))
      toast.success(isRtl ? 'تم حذف العملية' : 'Entry deleted')
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('clinic_erp_updated', { detail: { type: 'finance' } }))
      }
    } catch (err: any) {
      toast.error(err?.message)
    } finally {
      setIsProcessing(false)
    }
  }

  const submitDiscount = async () => {
    const value = Number(discountValue)
    if (!discountTarget || !Number.isFinite(value) || value <= 0) {
      toast.error(isRtl ? 'اكتب قيمة خصم صحيحة' : 'Enter a valid discount amount')
      return
    }
    const target = discountTarget
    setDiscountTarget(null)
    setDiscountValue('')
    await applyDiscount(target, value)
  }

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const handleBranchChanged = (e: any) => {
        const bId = e.detail?.branchId || 'all'
        setSelectedBranchId(bId)
      }
      window.addEventListener('clinic_branch_changed', handleBranchChanged)
      return () => window.removeEventListener('clinic_branch_changed', handleBranchChanged)
    }
  }, [])

  // Filtered transactions (with search, method, status, date range, and branch)
  const filtered = useMemo(() => {
    return appointments.filter(a => {
      // Branch filter
      if (selectedBranchId && selectedBranchId !== 'all') {
        const apptBranch = a.branch_id || a.branchId
        const isMainBranchSelected = selectedBranchId === 'main' || clinic?.branches?.find((b: any) => b.isMain)?.id === selectedBranchId
        const belongsToBranch = apptBranch ? apptBranch === selectedBranchId : isMainBranchSelected
        if (!belongsToBranch) return false
      }

      const matchSearch =
        !search ||
        (a.patientName && a.patientName.includes(search)) ||
        (a.phone && a.phone.includes(search)) ||
        (a.patientCode && String(a.patientCode).includes(search))
      const matchMethod = methodFilter === 'ALL' || a.paymentMethod === methodFilter
      const fin = resolveAppointmentFinancials(a)
      const isPaid = fin.effectivePaymentStatus === 'paid'
      const matchStatus =
        statusFilter === 'ALL' ||
        (statusFilter === 'paid' && (fin.effectivePaymentStatus === 'paid' || fin.effectivePaymentStatus === 'partial')) ||
        (statusFilter === 'pending' && fin.effectivePaymentStatus !== 'paid' && fin.effectivePaymentStatus !== 'refunded')

      const itemDate = toCairoYmd(a.date || a.createdAt) || a.date || (a.createdAt ? a.createdAt.split('T')[0] : '')
      const matchFrom = !fromDate || (itemDate && itemDate >= fromDate)
      const matchTo = !toDate || (itemDate && itemDate <= toDate)

      return matchSearch && matchMethod && matchStatus && matchFrom && matchTo
    })
  }, [appointments, selectedBranchId, clinic, search, methodFilter, statusFilter, fromDate, toDate])

  // Aggregate metrics for filtered data
  const metrics = useMemo(() => {
    let collected = 0
    let pending = 0
    let refunded = 0
    let periodTotal = 0
    let cashTotal = 0
    let walletTotal = 0
    let instapayTotal = 0
    let totalDiscounts = 0

    filtered.forEach((item) => {
      if (item.status === 'cancelled' || item.status === 'rejected') return
      const fin = resolveAppointmentFinancials(item)
      totalDiscounts += fin.discount
      collected += fin.paidAmt
      pending += fin.dueAmt
      refunded += fin.refundAmt
      periodTotal += fin.netPrice

      if (fin.paidAmt > 0) {
        if (item.paymentMethod === 'wallet') walletTotal += fin.paidAmt
        else if (item.paymentMethod === 'instapay') instapayTotal += fin.paidAmt
        else cashTotal += fin.paidAmt
      }
    })

    const hasNarrowFilter = Boolean(search || methodFilter !== 'ALL' || statusFilter !== 'ALL')
    const uSum = !hasNarrowFilter ? unifiedReport?.summary : null

    return {
      collected: uSum ? uSum.clinicCollected : Number(collected.toFixed(2)),
      pending: uSum ? uSum.clinicDue : Number(pending.toFixed(2)),
      refunded: uSum ? uSum.totalRefunded : Number(refunded.toFixed(2)),
      periodTotal: uSum ? uSum.clinicRevenue : Number(periodTotal.toFixed(2)),
      transactionsCount: filtered.length,
      cashTotal: Number(cashTotal.toFixed(2)),
      walletTotal: Number(walletTotal.toFixed(2)),
      instapayTotal: Number(instapayTotal.toFixed(2)),
      totalDiscounts: uSum ? uSum.totalDiscounts : Number(totalDiscounts.toFixed(2)),
    }
  }, [filtered, unifiedReport, search, methodFilter, statusFilter])

  const [prevFilterKey, setPrevFilterKey] = useState('')
  const filterKey = `${search}|${methodFilter}|${statusFilter}|${fromDate}|${toDate}|${selectedBranchId}`
  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey)
    setCurrentPage(1)
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / itemsPerPage))
  const safeCurrentPage = Math.min(currentPage, totalPages)

  const paginatedTransactions = useMemo(() => {
    const start = (safeCurrentPage - 1) * itemsPerPage
    return filtered.slice(start, start + itemsPerPage)
  }, [filtered, safeCurrentPage, itemsPerPage])

  // Clean isolated A4 Financial Statement Print (XP-80C & A4 separation)
  const handlePrintFinancialReport = async () => {
    const { printHtmlViaIframe, generateFinancialReportHtml } = await import('@/lib/printService')
    const effectiveFrom = fromDate || (filtered.length > 0 ? filtered[filtered.length - 1].date : todayCairoStr)
    const effectiveTo = toDate || todayCairoStr

    const html = generateFinancialReportHtml({
      clinicName: clinic?.clinicName || 'Yalla Clinic',
      doctorName: clinic?.doctorName,
      branchLabel: 'جميع الفروع',
      clinicAddress: clinic?.clinicAddress,
      clinicPhone: clinic?.clinicPhone,
      logoUrl: clinic?.logoUrl,
      fromDate: effectiveFrom,
      toDate: effectiveTo,
      generatedAtCairo: new Intl.DateTimeFormat('ar-EG', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Africa/Cairo'
      }).format(new Date()),
      generatedBy: clinic?.doctorName || 'إدارة العيادة',
      totals: {
        revenue: unifiedReport?.summary.totalRevenue ?? metrics.collected + metrics.pending,
        collected: unifiedReport?.summary.totalCollected ?? metrics.collected,
        due: unifiedReport?.summary.receivablesDue ?? metrics.pending,
        discounts: unifiedReport?.summary.totalDiscounts ?? metrics.totalDiscounts,
        cash: metrics.cashTotal,
        instapay: metrics.instapayTotal,
        wallet: metrics.walletTotal,
        expenses: unifiedReport?.summary.operatingExpensesTotal ?? 0,
        paidPurchases: unifiedReport?.summary.paidToSuppliersTotal ?? 0,
        refunded: unifiedReport?.summary.totalRefunded ?? metrics.refunded ?? 0,
        netProfit: unifiedReport?.summary.netCashFlow,
        labCollected: unifiedReport?.summary.labCollected ?? 0,
        patientsCount: filtered.length
      },
      transactions: filtered.map((a) => {
        const fin = resolveAppointmentFinancials(a)
        return {
          id: a.id,
          date: a.date,
          patientName: a.patientName,
          phone: a.phone,
          branchName: a.branchName,
          serviceName: a.serviceName || 'كشف',
          price: fin.grossPrice,
          discount: fin.discount,
          netPrice: fin.netPrice,
          paidAmount: fin.paidAmt,
          dueAmount: fin.dueAmt,
          paymentMethod:
            a.paymentMethod === 'instapay'
              ? 'انستاباي'
              : a.paymentMethod === 'wallet'
              ? 'محفظة'
              : 'كاش',
          paymentStatus: fin.effectivePaymentStatus
        }
      }),
      expensesSummaryList: (unifiedReport?.details.expenses || [])
        .filter((e) => e.status !== 'cancelled')
        .map((e) => ({
          description: e.description,
          category: (EXPENSE_CATEGORY_LABELS as Record<string, string>)[e.category] || e.category,
          amount: e.amount,
          date: resolveExpenseDateYmd(e) || e.expenseDate || '',
          isPaid: e.isPaid !== false,
        })),
      branchesBreakdown: (unifiedReport?.branchComparison || []).map((b) => ({
        name: b.branchName,
        bookingsCount: b.count,
        revenue: b.revenue,
        collected: b.collected,
        due: Math.max(0, Number((b.revenue - b.collected).toFixed(2))),
        expenses: b.totalOutflows,
        netCashFlow: b.netCashFlow,
      })),
    })
    printHtmlViaIframe(html, 'a4')
  }

  // Export Formatted Multi-Sheet Excel
  const handleExportExcel = async () => {
    const expensesList = unifiedReport?.details.expenses || []
    const purchasesList = unifiedReport?.details.purchases || []
    const labOrdersList = unifiedReport?.details.labOrders || []
    if (filtered.length === 0 && expensesList.length === 0 && purchasesList.length === 0) {
      return toast.info(isRtl ? 'لا توجد معاملات لتصديرها في النطاق المحدد' : 'No transactions to export in the selected range')
    }
    const { exportComprehensiveFinancialReportExcel } = await import('@/lib/excelExport')
    const effectiveFrom = fromDate || (filtered.length > 0 ? filtered[filtered.length - 1].date : todayCairoStr)
    const effectiveTo = toDate || todayCairoStr

    await exportComprehensiveFinancialReportExcel({
      clinicName: clinic?.clinicName || 'Yalla Clinic',
      branchLabel: selectedBranchId === 'all' ? 'جميع الفروع' : (clinic?.branches?.find((b: any) => b.id === selectedBranchId)?.name || 'فرع محدد'),
      fromDate: effectiveFrom,
      toDate: effectiveTo,
      appointments: filtered,
      expenses: expensesList,
      purchases: purchasesList,
      labOrders: labOrdersList,
      branches: unifiedReport?.branchComparison || clinic?.branches || [],
      totals: {
        revenue: unifiedReport?.summary.totalRevenue ?? metrics.collected + metrics.pending,
        collected: unifiedReport?.summary.totalCollected ?? metrics.collected,
        due: unifiedReport?.summary.receivablesDue ?? metrics.pending,
        cash: metrics.cashTotal,
        instapay: metrics.instapayTotal,
        wallet: metrics.walletTotal,
        discounts: unifiedReport?.summary.totalDiscounts ?? metrics.totalDiscounts,
        patientsCount: filtered.length,
        expensesTotal: unifiedReport?.summary.operatingExpensesTotal ?? 0,
        paidToSuppliersTotal: unifiedReport?.summary.paidToSuppliersTotal ?? 0,
        totalCashOutflows: unifiedReport?.summary.totalCashOutflows ?? 0,
        totalRefunded: unifiedReport?.summary.totalRefunded ?? metrics.refunded ?? 0,
        labRevenue: unifiedReport?.summary.labRevenue ?? 0,
        labCollected: unifiedReport?.summary.labCollected ?? 0,
        labDue: unifiedReport?.summary.labDue ?? 0,
        netProfit: unifiedReport?.summary.netCashFlow,
      }
    })
    toast.success(isRtl ? 'تم تصدير التقرير المالي المنسق (Excel) بنجاح' : 'Formatted financial report (Excel) exported')
  }

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-7xl mx-auto" dir={dir}>
      
      {/* 1. Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-black text-foreground flex items-center gap-2">
            <Receipt className="w-6 h-6 text-primary" />
            {t('nav_accounts', 'الحسابات والتقارير المالية')}
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            {language === 'en' ? 'Track collections, invoices, financial records, and date-range exports' : 'متابعة التحصيل، الفواتير، التقارير المالية وتصدير الحسابات بالتاريخ'}
          </p>
        </div>

        {/* Action Buttons: Excel + PDF Export */}
        <div className="flex flex-wrap items-center gap-2">
          {(isDoctor || (Array.isArray(clinic?.assistantPermissions) && clinic.assistantPermissions.includes('finance'))) && (
            <Link
              href={`/clinic/${slug}/admin/finance`}
              className="h-10 px-3.5 text-xs font-bold rounded-xl border border-primary/30 bg-primary/10 text-primary hover:bg-primary/15 inline-flex items-center gap-1.5"
            >
              <ArrowUpRight className="w-4 h-4" />
              {isRtl ? 'التقارير المالية التفصيلية' : 'Detailed financial reports'}
            </Link>
          )}
          <Button
            variant="outline"
            onClick={handleExportExcel}
            className="h-10 text-xs font-bold border-border text-foreground hover:bg-secondary rounded-xl flex items-center gap-1.5"
          >
            <FileSpreadsheet className={`w-4 h-4 ${isRtl ? 'ml-1' : 'mr-1'} text-emerald-500`} />
            {t('export_excel', 'تصدير إكسيل (Excel)')}
          </Button>

          <Button
            variant="outline"
            onClick={handlePrintFinancialReport}
            className="h-10 text-xs font-bold border-border text-foreground hover:bg-secondary rounded-xl flex items-center gap-1.5"
          >
            <Printer className={`w-4 h-4 ${isRtl ? 'ml-1' : 'mr-1'}`} />
            {t('print_patients_report', 'طباعة تقرير مالي (A4 / PDF)')}
          </Button>
        </div>
      </div>

      {/* Sub-Tabs: Premium Interactive Navigation Cards (Revenues vs Expenses) */}
      {(isClinicFeatureEnabled(clinic, 'expenses') || isClinicFeatureEnabled(clinic, 'finance')) && (
        <div data-tour="acc-tabs" className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <motion.button
            type="button"
            whileHover={prefersReducedMotion ? undefined : { y: -2, scale: 1.006 }}
            whileTap={prefersReducedMotion ? undefined : { scale: 0.992 }}
            transition={{ duration: 0.2 }}
            onClick={() => handleSelectAccountsSubTab('revenues')}
            className={`group relative overflow-hidden rounded-2xl p-4 sm:p-5 text-start transition-all duration-200 cursor-pointer border focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
              effectiveAccountsSubTab === 'revenues'
                ? 'bg-gradient-to-br from-[#086BFA] via-[#087CF4] to-[#00A8EF] text-white border-transparent shadow-[0_12px_28px_-8px_rgba(8,107,250,0.45)]'
                : 'bg-gradient-to-br from-[#F1F7FD] via-card to-sky-50/50 dark:from-[#0E1E38] dark:via-card dark:to-[#081526] text-foreground border-border/80 hover:border-[#086BFA]/50 shadow-xs'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div
                  className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                    effectiveAccountsSubTab === 'revenues'
                      ? 'bg-white/20 text-white backdrop-blur-xs shadow-inner'
                      : 'bg-[#086BFA]/10 text-[#086BFA] dark:bg-[#087CF4]/20 dark:text-[#38BDF8]'
                  }`}
                >
                  <Receipt className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm sm:text-base font-black leading-snug truncate">
                    {language === 'en' ? 'Revenues, Invoices & Collections' : 'الإيرادات والفواتير والتحصيل'}
                  </p>
                  <p
                    className={`text-[0.6875rem] sm:text-xs mt-0.5 line-clamp-1 ${
                      effectiveAccountsSubTab === 'revenues' ? 'text-white/85' : 'text-muted-foreground'
                    }`}
                  >
                    {language === 'en'
                      ? 'Daily receipts, discounts, pending dues & ERP exports'
                      : 'متابعة المتحصلات اليومية والفواتير والخصومات وتقارير الدفع'}
                  </p>
                </div>
              </div>
              <div className="text-end shrink-0">
                <span
                  className={`inline-flex items-center px-2.5 py-1 rounded-xl text-[0.6875rem] font-black ${
                    effectiveAccountsSubTab === 'revenues'
                      ? 'bg-white/20 text-white'
                      : 'bg-[#086BFA]/10 text-[#086BFA]'
                  }`}
                >
                  {effectiveAccountsSubTab === 'revenues'
                    ? (language === 'en' ? 'Active' : 'نشط الآن')
                    : `${filtered.length} ${language === 'en' ? 'items' : 'عملية'}`}
                </span>
              </div>
            </div>
          </motion.button>

          {isClinicFeatureEnabled(clinic, 'expenses') && (
            <motion.button
              type="button"
              whileHover={prefersReducedMotion ? undefined : { y: -2, scale: 1.006 }}
              whileTap={prefersReducedMotion ? undefined : { scale: 0.992 }}
              transition={{ duration: 0.2 }}
              onClick={() => handleSelectAccountsSubTab('expenses')}
              className={`group relative overflow-hidden rounded-2xl p-4 sm:p-5 text-start transition-all duration-200 cursor-pointer border focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
                effectiveAccountsSubTab === 'expenses'
                  ? 'bg-gradient-to-br from-[#086BFA] via-[#087CF4] to-[#102B50] text-white border-transparent shadow-[0_12px_28px_-8px_rgba(8,107,250,0.45)]'
                  : 'bg-gradient-to-br from-amber-50/75 via-card to-orange-50/40 dark:from-amber-950/20 dark:via-card dark:to-orange-950/10 text-foreground border-amber-200/70 dark:border-amber-800/40 hover:border-[#086BFA]/50 shadow-xs'
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                      effectiveAccountsSubTab === 'expenses'
                        ? 'bg-white/20 text-white backdrop-blur-xs shadow-inner'
                        : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    <Wallet className="w-6 h-6" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm sm:text-base font-black leading-snug truncate">
                      {language === 'en' ? 'Clinic & Lab Expenses' : 'المصروفات'}
                    </p>
                    <p
                      className={`text-[0.6875rem] sm:text-xs mt-0.5 line-clamp-1 ${
                        effectiveAccountsSubTab === 'expenses' ? 'text-white/85' : 'text-muted-foreground'
                      }`}
                    >
                      {language === 'en'
                        ? 'Operating expenses, cash outflows & net cash flow'
                        : 'تسجيل ومراجعة مصروفات العيادة والمعمل وصافي التدفق النقدي'}
                    </p>
                  </div>
                </div>
                <div className="text-end shrink-0">
                  <span
                    className={`inline-flex items-center px-2.5 py-1 rounded-xl text-[0.6875rem] font-black ${
                      effectiveAccountsSubTab === 'expenses'
                        ? 'bg-white/20 text-white'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {effectiveAccountsSubTab === 'expenses'
                      ? (language === 'en' ? 'Active' : 'نشط الآن')
                      : `${(unifiedReport?.details.expenses || []).filter((e) => e.status !== 'cancelled').length} ${language === 'en' ? 'entries' : 'بند'}`}
                  </span>
                </div>
              </div>
            </motion.button>
          )}
        </div>
      )}

      {effectiveAccountsSubTab === 'expenses' ? (
        <ExpensesTab
          slug={slug}
          branches={clinic?.branches || []}
          isDoctor={isDoctor}
          isReadOnly={isReadOnly}
          labEnabled={isClinicFeatureEnabled(clinic, 'lab')}
        />
      ) : (
      <>
      {loadError && (
        <div className="p-4 rounded-2xl bg-destructive/10 border border-destructive/30 text-destructive flex items-center justify-between gap-3 text-xs font-bold">
          <span>{loadError}</span>
          <Button type="button" size="sm" variant="destructive" onClick={() => setRefreshTick((n) => n + 1)}>
            {isRtl ? 'إعادة المحاولة' : 'Retry'}
          </Button>
        </div>
      )}
      {/* Date Range Filter Bar */}
      <div data-tour="acc-dates" className="yalla-card p-4 space-y-3 border border-border">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-foreground">
            <Calendar className="w-4 h-4 text-primary" />
            <span>{t('filter_by_date_range', 'فرز المعاملات والتقارير بالتاريخ (من / إلى):')}</span>
          </div>

          {/* Quick presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDatePreset('all')}
              className={`px-3 py-1 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                !fromDate && !toDate ? 'yalla-gradient-btn text-white shadow-xs' : 'bg-secondary text-foreground hover:bg-secondary/80'
              }`}
            >
              {t('all_filter', 'الكل')}
            </button>
            <button
              type="button"
              onClick={() => setDatePreset('today')}
              className={`px-3 py-1 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
                fromDate === todayCairoStr && toDate === todayCairoStr ? 'yalla-gradient-btn text-white shadow-xs' : 'bg-secondary text-foreground hover:bg-secondary/80'
              }`}
            >
              {t('today_filter', 'اليوم')}
            </button>
            <button
              type="button"
              onClick={() => setDatePreset('week')}
              className="px-3 py-1 text-xs font-bold rounded-lg bg-secondary text-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
            >
              {t('last_7_days', 'آخر 7 أيام')}
            </button>
            <button
              type="button"
              onClick={() => setDatePreset('month')}
              className="px-3 py-1 text-xs font-bold rounded-lg bg-secondary text-foreground hover:bg-secondary/80 transition-colors cursor-pointer"
            >
              {t('this_month', 'هذا الشهر')}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-border items-center">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-muted-foreground shrink-0">{t('from_date', 'من تاريخ')}:</span>
            <Input
              type="date"
              value={fromDate}
              onChange={e => setFromDate(e.target.value)}
              className="h-9 text-xs bg-background border-border text-foreground rounded-xl font-mono"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-muted-foreground shrink-0">{t('to_date', 'إلى تاريخ')}:</span>
            <Input
              type="date"
              value={toDate}
              onChange={e => setToDate(e.target.value)}
              className="h-9 text-xs bg-background border-border text-foreground rounded-xl font-mono"
            />
          </div>

          {(fromDate || toDate) && (
            <div className="sm:col-span-2 flex items-center justify-end gap-2">
              <span className="text-xs text-primary font-semibold bg-primary/10 px-2.5 py-1 rounded-lg border border-primary/20">
                {t('filtered_label', 'مفلتر')}: {fromDate || (language === 'en' ? 'Start' : 'البداية')} ⬅ {toDate || (language === 'en' ? 'Today' : 'اليوم')} ({filtered.length} {language === 'en' ? 'transactions' : 'معاملة'})
              </span>
              <button
                type="button"
                onClick={() => { setFromDate(''); setToDate(''); }}
                className="h-9 px-3 text-xs font-bold text-rose-600 dark:text-rose-400 bg-rose-500/10 hover:bg-rose-500/20 rounded-xl transition-colors flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                {t('clear_filter', 'إلغاء الفرز')}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 2. KPI tiles for the selected period */}
      <div data-tour="acc-kpis" className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <KpiTile label={isRtl ? 'المحصّل فعلاً' : 'Collected'} value={metrics.collected} tone="emerald" icon={<Banknote className="w-4 h-4" />} isRtl={isRtl} loading={loading} hint={isRtl ? 'فلوس دخلت الخزنة' : 'Cash received'} />
        <KpiTile label={isRtl ? 'لسه متحصلش' : 'Awaiting collection'} value={metrics.pending} tone="amber" icon={<Clock3 className="w-4 h-4" />} isRtl={isRtl} loading={loading} onClick={() => setStatusFilter('pending')} hint={isRtl ? 'اضغط لعرضهم' : 'Tap to list them'} />
        <KpiTile label={fromDate || toDate ? (isRtl ? 'إيراد الفترة' : 'Period revenue') : (isRtl ? 'إجمالي الإيراد' : 'Total revenue')} value={metrics.periodTotal} tone="primary" icon={<TrendingUp className="w-4 h-4" />} isRtl={isRtl} loading={loading} hint={isRtl ? `${metrics.transactionsCount} معاملة` : `${metrics.transactionsCount} transactions`} />
        <KpiTile label={isRtl ? 'الخصومات' : 'Discounts'} value={metrics.totalDiscounts} tone="rose" icon={<Tag className="w-4 h-4" />} isRtl={isRtl} loading={loading} />
        <KpiTile label={isRtl ? 'المرتجع للمرضى' : 'Refunded'} value={metrics.refunded} tone="slate" icon={<RotateCcw className="w-4 h-4" />} isRtl={isRtl} loading={loading} />
      </div>

      {/* 3. Payment Methods Breakdown Pills */}
      <div className="yalla-card p-4 flex flex-wrap items-center justify-between gap-4 border border-border">
        <div className="flex items-center gap-2 text-xs font-bold text-foreground">
          <span>{t('payment_methods_distribution', 'توزيع طرق السداد الفعلي')}:</span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-bold border border-emerald-500/20">
            <Banknote className="w-4 h-4 text-emerald-500" />
            <span>{t('cash_clinic', 'كاش بالعيادة')}: {metrics.cashTotal.toLocaleString()} {t('currency_egp', 'ج.م')}</span>
          </div>

          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 text-xs font-bold border border-purple-500/20">
            <CreditCard className="w-4 h-4 text-purple-500" />
            <span>{t('instapay', 'انستاباي')}: {metrics.instapayTotal.toLocaleString()} {t('currency_egp', 'ج.م')}</span>
          </div>

          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-primary/10 text-primary text-xs font-bold border border-primary/20">
            <Wallet className="w-4 h-4 text-primary" />
            <span>{t('wallet', 'محفظة إلكترونية')}: {metrics.walletTotal.toLocaleString()} {t('currency_egp', 'ج.م')}</span>
          </div>
        </div>
      </div>

      {/* 4. Filters & Search Bar */}
      <div className="yalla-card p-4 flex flex-col sm:flex-row items-center justify-between gap-3 border border-border">
        <div className="relative w-full sm:w-80">
          <Search className={`w-4 h-4 absolute ${isRtl ? 'right-3.5' : 'left-3.5'} top-1/2 -translate-y-1/2 text-muted-foreground`} />
          <Input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={language === 'en' ? 'Search by patient name or phone...' : 'ابحث باسم المريض أو رقم الهاتف...'}
            className={`${isRtl ? 'pr-10' : 'pl-10'} h-10 text-sm bg-background border-border text-foreground rounded-xl`}
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <select
            value={methodFilter}
            onChange={e => setMethodFilter(e.target.value)}
            className="h-10 px-3 rounded-xl border border-border text-xs font-bold text-foreground bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="ALL">{t('all_methods', 'كل طرق الدفع')}</option>
            <option value="cash">{t('cash', 'كاش')}</option>
            <option value="instapay">{t('instapay', 'انستاباي')}</option>
            <option value="wallet">{t('wallet', 'محفظة إلكترونية')}</option>
          </select>

          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="h-10 px-3 rounded-xl border border-border text-xs font-bold text-foreground bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="ALL">{t('all_statuses', 'كل الحالات')}</option>
            <option value="paid">{t('paid', 'تم السداد')}</option>
            <option value="pending">{t('unpaid', 'في انتظار السداد')}</option>
          </select>
        </div>
      </div>

      {/* 5. Transactions Table */}
      <div data-tour="acc-table" className="yalla-card overflow-hidden border border-border">
        <div className="overflow-x-auto">
          <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-sm`}>
            <thead className="bg-secondary/60 border-b border-border text-muted-foreground text-xs font-bold select-none">
              <tr>
                <th className="py-3.5 px-4">{language === 'en' ? 'TRX ID' : 'رقم المعاملة'}</th>
                <th className="py-3.5 px-4">{t('patient_col', 'اسم المريض')}</th>
                <th className="py-3.5 px-4">{t('service_type', 'الخدمة')}</th>
                <th className="py-3.5 px-4">{t('date', 'التاريخ')}</th>
                <th className="py-3.5 px-4">{t('payment_method', 'طريقة الدفع')}</th>
                <th className="py-3.5 px-4 text-center">{t('price', 'المبلغ')}</th>
                <th className="py-3.5 px-4 text-center">{t('status', 'الحالة')}</th>
                <th className={`py-3.5 px-4 ${isRtl ? 'text-left' : 'text-right'}`}>{t('actions', 'إجراءات')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground">
                    {language === 'en' ? 'Loading transactions ledger...' : 'جاري تحميل سجل المعاملات...'}
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-muted-foreground">
                    {language === 'en' ? 'No transactions match your search.' : 'لا توجد معاملات مطابقة للبحث.'}
                  </td>
                </tr>
              ) : (
                paginatedTransactions.map((item, idx) => {
                  const fin = resolveAppointmentFinancials(item)
                  const isPaid = fin.effectivePaymentStatus === 'paid'
                  const isPartial = fin.effectivePaymentStatus === 'partial'
                  const isRefunded = fin.effectivePaymentStatus === 'refunded'
                  return (
                    <tr key={item.id || idx} className="hover:bg-secondary/40 transition-colors">
                      <td className="py-3.5 px-4 font-mono text-xs text-muted-foreground font-bold">
                        #{item.id ? item.id.substring(0, 6) : `TRX-${idx + 101}`}
                      </td>
                      <td className="py-3.5 px-4 font-bold text-xs text-foreground">
                        {item.patientName || (language === 'en' ? 'Patient' : 'مريض')}
                        {item.branchName && (
                          <span className="block text-[0.625rem] text-muted-foreground font-normal">
                            {language === 'en' ? `Branch: ${tDynamic(item.branchName)}` : `فرع ${item.branchName}`}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="text-[0.6875rem] font-semibold px-2 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/20">
                          {tDynamic(item.serviceName || 'كشف')}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-muted-foreground">
                        {item.date || (language === 'en' ? 'Today' : 'اليوم')}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-medium text-foreground">
                        {tDynamic(
                          item.paymentMethod === 'instapay'
                            ? 'انستاباي'
                            : item.paymentMethod === 'wallet'
                            ? 'محفظة إلكترونية'
                            : 'كاش بالعيادة'
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-center font-bold text-xs text-foreground">
                        <div>{fin.netPrice} {t('currency_egp', 'ج.م')}</div>
                        {fin.discount > 0 && (
                          <span className="text-[0.625rem] text-rose-500 block">
                            ({language === 'en' ? 'Disc. -' : 'خصم -'}{fin.discount})
                          </span>
                        )}
                        {isPartial && (
                          <span className="text-[0.625rem] text-amber-600 block">
                            {isRtl ? 'مدفوع' : 'Paid'} {fin.paidAmt} • {isRtl ? 'متبقي' : 'Due'} {fin.dueAmt}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <Badge
                          className={`text-[0.625rem] font-bold px-2.5 py-0.5 border-none ${
                            isPaid
                              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                              : isRefunded
                              ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                              : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {isPaid
                            ? t('paid', 'تم السداد')
                            : isPartial
                            ? 'مدفوع جزئياً'
                            : isRefunded
                            ? 'مسترد'
                            : t('unpaid', 'في انتظار التأكيد')}
                        </Badge>
                      </td>
                      <td className={`py-3.5 px-4 ${isRtl ? 'text-left' : 'text-right'}`}>
                        <div className={`flex items-center ${isRtl ? 'justify-end' : 'justify-end'} gap-1.5`}>
                          {/* View & Print Single Invoice */}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setSelectedInvoice({
                                invoiceNumber: item.invoiceNumber || `INV-${item.id?.slice(0, 8) || idx}`,
                                clinicName: clinic?.clinicName || 'العيادة',
                                doctorName: clinic?.doctorName,
                                branchName: item.branchName,
                                clinicAddress: clinic?.clinicAddress,
                                clinicPhone: clinic?.clinicPhone,
                                patientName: item.patientName,
                                patientPhone: item.phone,
                                date: item.date,
                                cairoTime: formatCairo12Hour(new Date(item.createdAt || Date.now())),
                                serviceName: item.serviceName || 'كشف',
                                servicePrice: fin.grossPrice,
                                discount: fin.discount,
                                netTotal: fin.netPrice,
                                paymentMethod: item.paymentMethod || 'cash',
                                paymentStatus: isPaid ? 'paid' : 'pending',
                                transferNumber: item.transferNumber,
                                appointmentId: item.id,
                                queueNumber: item.queue_number
                              })
                            }}
                            className="h-7 px-2 text-[0.6875rem] text-muted-foreground hover:text-primary gap-1"
                            title={language === 'en' ? 'View & Print Invoice' : 'عرض وطباعة الفاتورة'}
                          >
                            <Eye className="w-3.5 h-3.5" />
                            {language === 'en' ? 'Invoice' : 'فاتورة'}
                          </Button>

                          {!isPaid && !isRefunded && !isReadOnly && (
                            <>
                              <Button
                                size="sm"
                                disabled={isProcessing}
                                onClick={() => handleConfirmPayment(item)}
                                className="h-7 text-[0.6875rem] yalla-gradient-btn text-white px-2.5 rounded-lg shadow-2xs"
                              >
                                {t('confirm', 'تأكيد')}
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={isProcessing}
                                onClick={() => { setDiscountValue(''); setDiscountTarget(item) }}
                                className="h-7 text-[0.6875rem] px-2 text-rose-600 dark:text-rose-400 border-rose-500/20 hover:bg-rose-500/10 rounded-lg"
                              >
                                {language === 'en' ? 'Discount' : 'خصم'}
                              </Button>
                            </>
                          )}
                          {isDoctor && !isReadOnly && (
                            <>
                              <button type="button" onClick={() => setEditingRevenue(item)} disabled={isProcessing} title={isRtl ? 'تعديل' : 'Edit'} aria-label={isRtl ? 'تعديل' : 'Edit'} className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-primary hover:bg-primary/10 cursor-pointer disabled:opacity-50">
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button type="button" onClick={() => handleRemoveRevenue(item)} disabled={isProcessing} title={isRtl ? 'حذف' : 'Delete'} aria-label={isRtl ? 'حذف' : 'Delete'} className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-500/10 cursor-pointer disabled:opacity-50">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        {filtered.length > itemsPerPage && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 bg-secondary/30 border-t border-border select-none">
            <div className="text-xs text-muted-foreground">
              {language === 'en' ? (
                <span>Showing {(safeCurrentPage - 1) * itemsPerPage + 1} to {Math.min(safeCurrentPage * itemsPerPage, filtered.length)} of {filtered.length} transactions</span>
              ) : (
                <span>عرض {(safeCurrentPage - 1) * itemsPerPage + 1} إلى {Math.min(safeCurrentPage * itemsPerPage, filtered.length)} من إجمالي {filtered.length} معاملة</span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={safeCurrentPage <= 1}
                className="h-8 px-2.5 text-xs font-bold rounded-lg border-border"
              >
                {isRtl ? <ChevronRight className="w-3.5 h-3.5 ml-1" /> : <ChevronLeft className="w-3.5 h-3.5 mr-1" />}
                {language === 'en' ? 'Previous' : 'السابق'}
              </Button>
              <span className="text-xs font-mono font-bold px-2 text-foreground">
                {safeCurrentPage} / {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={safeCurrentPage >= totalPages}
                className="h-8 px-2.5 text-xs font-bold rounded-lg border-border"
              >
                {language === 'en' ? 'Next' : 'التالي'}
                {isRtl ? <ChevronLeft className="w-3.5 h-3.5 mr-1" /> : <ChevronRight className="w-3.5 h-3.5 ml-1" />}
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Invoice Modal for Selected Transaction */}
      <LatchedModal value={selectedInvoice} onClose={() => setSelectedInvoice(null)} size="lg" mobile="fullscreen" className="text-foreground p-6 overflow-y-auto">{(selectedInvoice) => (<>
            <InvoiceView
              invoice={selectedInvoice}
              isPatientView={false}
              slug={slug}
              onClose={() => setSelectedInvoice(null)}
            />
          </>)}</LatchedModal>

      <RevenueEditModal
        slug={slug}
        entry={editingRevenue}
        isRtl={isRtl}
        onClose={() => setEditingRevenue(null)}
        onSaved={() => {
          setRefreshTick((n) => n + 1)
          if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('clinic_erp_updated', { detail: { type: 'finance' } }))
        }}
      />

      <Modal open={Boolean(discountTarget)} onClose={() => setDiscountTarget(null)} size="xs" dir={dir}>
        {discountTarget && (
          <>
            <ModalHeader
              icon={<Tag />}
              title={isRtl ? 'خصم على العملية' : 'Discount on this entry'}
              description={`${discountTarget.patientName || ''} · ${resolveAppointmentFinancials(discountTarget).netPrice} ${isRtl ? 'ج.م' : 'EGP'}`}
            />
            <form onSubmit={(e) => { e.preventDefault(); void submitDiscount() }}>
              <div className="yc-body space-y-2">
                <Input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  autoFocus
                  required
                  dir="ltr"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  placeholder={isRtl ? 'قيمة الخصم بالجنيه' : 'Discount amount (EGP)'}
                  className="h-10 text-sm rounded-xl font-mono"
                />
              </div>
              <ModalFooter>
                <Button type="button" variant="ghost" onClick={() => setDiscountTarget(null)} className="h-10 text-xs font-bold rounded-xl">{isRtl ? 'إلغاء' : 'Cancel'}</Button>
                <Button type="submit" data-primary disabled={isProcessing} className="h-10 text-xs font-black rounded-xl">{isRtl ? 'تطبيق الخصم' : 'Apply discount'}</Button>
              </ModalFooter>
            </form>
          </>
        )}
      </Modal>

      {/* Standardized Copyright Footer */}
      <footer className="text-center text-xs text-muted-foreground pt-6 border-t border-border">
        {language === 'en' ? 'All rights reserved YallaCodeX 2026' : 'جميع الحقوق محفوظة YallaCodeX 2026'}
      </footer>
      </>
      )}
    </div>
  )
}
