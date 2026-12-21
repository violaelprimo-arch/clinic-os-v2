'use client'
import { loadClinicProfile } from '@/lib/clinic-profile-client'

import { use, useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Printer, TrendingUp, Wallet,
  Banknote, Calendar, BarChart3, ArrowUpRight,
  FileSpreadsheet, Building2, Percent, AlertTriangle, Pencil, Trash2,
  LayoutDashboard, CalendarDays, Receipt, ShoppingCart, FlaskConical,
} from 'lucide-react'
import { FinanceOverview, type FinancePreviousPeriod, type FinanceTabId } from '@/components/clinic/finance/FinanceOverview'
import { RevenueLedger } from '@/components/clinic/finance/RevenueLedger'
import { DailyLedger } from '@/components/clinic/finance/DailyLedger'
import { BarList, KpiTile, SectionCard, formatMoney } from '@/components/clinic/finance/FinanceUi'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { RevenueEditModal, PurchaseEditModal, callFinanceEntriesApi } from '@/components/clinic/FinanceEntryModals'
import { toast } from 'sonner'
import { getClinicBranches } from '@/lib/branchService'
import {
  printHtmlViaIframe,
  generateFinancialReportHtml,
  FinancialReportPrintData
} from '@/lib/printService'
import { exportComprehensiveFinancialReportExcel } from '@/lib/excelExport'
import { ShiftClosingModal } from '@/components/clinic/ShiftClosingModal'
import { useLanguage } from '@/context/LanguageContext'
import { useClinicReadOnly } from '@/context/ClinicAccessContext'
import { ExpensesTab } from '@/components/clinic/ExpensesTab'
import {
  getCairoPeriodRange,
  resolveAppointmentFinancials,
  resolveExpenseDateYmd,
  type UnifiedFinancialReport,
} from '@/lib/financial-reporting'
import { isClinicFeatureEnabled } from '@/lib/featurePermissions'
import { EXPENSE_CATEGORY_LABELS, EXPENSE_CATEGORY_LABELS_EN } from '@/lib/clinic-erp'
import { subscribeClinicQueueSignal } from '@/lib/queueSync'

const FINANCE_TAB_IDS: FinanceTabId[] = ['overview', 'revenues', 'daily', 'expenses', 'purchases', 'lab', 'branches']

export default function FinancePage({ params }: { params: Promise<{ slug: string }> }) {
  const resolvedParams = use(params)
  const slug = resolvedParams.slug
  const { t, tDynamic, language, dir, isRtl } = useLanguage()
  const numLocale = isRtl ? 'ar-EG' : 'en-US'
  const currency = isRtl ? 'ج.م' : 'EGP'
  const isReadOnly = useClinicReadOnly()

  const [clinic, setClinic] = useState<any>(null)
  const [branches, setBranches] = useState<any[]>([])
  const [selectedBranchId, setSelectedBranchId] = useState<string>(() =>
    typeof window !== 'undefined' ? localStorage.getItem('clinic_selected_branch') || 'all' : 'all',
  )
  const [isShiftClosingOpen, setIsShiftClosingOpen] = useState(false)

  const initialRange = useMemo(() => getCairoPeriodRange('this_month'), [])
  const [fromDate, setFromDate] = useState(initialRange.from)
  const [toDate, setToDate] = useState(initialRange.to)
  const [report, setReport] = useState<any[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [weeklyData, setWeeklyData] = useState<any[]>([])
  const [timelineData, setTimelineData] = useState<any[]>([])
  const [chartViewMode, setChartViewMode] = useState<'weekly' | 'timeline'>('weekly')
  const [chartMetric, setChartMetric] = useState<'collected' | 'revenue'>('collected')
  const [hoveredNode, setHoveredNode] = useState<any | null>(null)
  const [erpSummary, setErpSummary] = useState<any>(null)
  const [unifiedReport, setUnifiedReport] = useState<UnifiedFinancialReport | null>(null)
  const [previousPeriod, setPreviousPeriod] = useState<FinancePreviousPeriod | null>(null)
  const [activeFinanceTab, setActiveFinanceTab] = useState<FinanceTabId>(() => {
    if (typeof window === 'undefined') return 'overview'
    const fromUrl = new URLSearchParams(window.location.search).get('tab')
    return FINANCE_TAB_IDS.includes(fromUrl as FinanceTabId) ? (fromUrl as FinanceTabId) : 'overview'
  })
  // Keep the open section in the URL (?tab=) so refresh and shared links land on it.
  const selectFinanceTab = useCallback((tab: FinanceTabId) => {
    setActiveFinanceTab(tab)
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      if (tab === 'overview') url.searchParams.delete('tab')
      else url.searchParams.set('tab', tab)
      window.history.replaceState(window.history.state, '', url.toString())
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }, [])

  const [totals, setTotals] = useState({
    revenue: 0,
    patients: 0,
    collected: 0,
    due: 0,
    discounts: 0,
    cash: 0,
    instapay: 0,
    wallet: 0
  })

  const abortRef = useRef<AbortController | null>(null)
  const reqSeqRef = useRef(0)

  const isDoctor = useMemo(() => {
    if (clinic?.staffRole === 'doctor' || clinic?.staffRole === 'owner') return true
    if (typeof window !== 'undefined') {
      return localStorage.getItem('clinic_role') === 'doctor'
    }
    return false
  }, [clinic])

  const labEnabled = useMemo(() => isClinicFeatureEnabled(clinic, 'lab'), [clinic])
  const canManageEntries = isDoctor && !isReadOnly
  const expenseCategoryLabel = useCallback(
    (category: string) => {
      const labels = (isRtl ? EXPENSE_CATEGORY_LABELS : EXPENSE_CATEGORY_LABELS_EN) as Record<string, string>
      return labels[category] || labels.other || category
    },
    [isRtl],
  )
  const [editingRevenue, setEditingRevenue] = useState<Record<string, any> | null>(null)
  const [editingPurchase, setEditingPurchase] = useState<Record<string, any> | null>(null)
  const [entryBusy, setEntryBusy] = useState(false)

  // Fetch clinic details & branches
  useEffect(() => {
    let cancelled = false
    const fetchClinicInfo = async () => {
      try {
        const cData = await loadClinicProfile(slug)
        if (!cancelled && cData) {
          setClinic(cData)
          const bList = await getClinicBranches(cData.id, slug)
          if (!cancelled) setBranches(bList)
        }
      } catch (err) {
        console.error(err)
      }
    }
    void fetchClinicInfo()
    return () => {
      cancelled = true
    }
  }, [slug])

  // Generate authoritative unified report from backend with race protection
  const generateReport = useCallback(async (overrideFrom?: string, overrideTo?: string) => {
    if (abortRef.current) abortRef.current.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const seq = ++reqSeqRef.current

    setIsLoading(true)
    setLoadError(null)
    try {
      const activeFrom = overrideFrom !== undefined ? overrideFrom : fromDate
      const activeTo = overrideTo !== undefined ? overrideTo : toDate

      const queryParams = new URLSearchParams()
      if (activeFrom) queryParams.set('from', activeFrom)
      if (activeTo) queryParams.set('to', activeTo)
      if (selectedBranchId && selectedBranchId !== 'all') queryParams.set('branchId', selectedBranchId)

      const apiRes = await fetch(`/api/clinic/${encodeURIComponent(slug)}/finance?${queryParams.toString()}`, {
        cache: 'no-store',
        credentials: 'same-origin',
        signal: controller.signal,
      })
      const apiData = await apiRes.json().catch(() => ({}))
      if (seq !== reqSeqRef.current) return

      if (apiRes.ok && apiData.success && apiData.summary) {
        const s = apiData.summary
        setUnifiedReport(apiData.report || null)
        setPreviousPeriod(apiData.previous || null)
        setTotals({
          revenue: Number(s.totalRevenue) || 0,
          patients: Number(s.appointmentsCount) || 0,
          collected: Number(s.totalCollected ?? s.collected) || 0,
          due: Number(s.receivablesDue ?? s.due) || 0,
          discounts: Number(s.totalDiscounts) || 0,
          cash: Number(s.cash) || 0,
          instapay: Number(s.instapay) || 0,
          wallet: Number(s.wallet) || 0,
        })
        setErpSummary(s.erpSummary || null)

        setWeeklyData(Array.isArray(s.weekly) ? s.weekly : [])
        setTimelineData(Array.isArray(s.timeline) ? s.timeline : [])
        setReport(Array.isArray(apiData.appointments) ? apiData.appointments : [])
        setLoadError(null)
      } else {
        setLoadError(apiData?.error || (isRtl ? 'تعذر تحميل التقرير المالي الموحد' : 'Unable to load the unified financial report'))
      }
    } catch (apiErr: any) {
      if (apiErr?.name === 'AbortError') return
      console.error('Finance server API error:', apiErr)
      if (seq === reqSeqRef.current) {
        setLoadError((isRtl ? 'تعذر الاتصال بخدمة التقارير المالية' : 'Unable to reach the financial reports service'))
      }
    } finally {
      if (seq === reqSeqRef.current) {
        setIsLoading(false)
      }
    }
  }, [slug, fromDate, toDate, selectedBranchId, isRtl])

  const latestGenerateRef = useRef(generateReport)
  useEffect(() => {
    latestGenerateRef.current = generateReport
  }, [generateReport])

  // Listen to branch switcher + live ERP / payment events
  useEffect(() => {
    if (typeof window === 'undefined') return

    const handleBranchChanged = (e: any) => {
      const bId = e.detail?.branchId || 'all'
      setSelectedBranchId(bId)
    }
    const handleLiveRefresh = () => {
      void latestGenerateRef.current()
    }
    window.addEventListener('clinic_branch_changed', handleBranchChanged)
    window.addEventListener('clinic_payment_confirmed', handleLiveRefresh)
    window.addEventListener('clinic_erp_updated', handleLiveRefresh)
    const unsubSignal = subscribeClinicQueueSignal(slug, handleLiveRefresh)
    return () => {
      window.removeEventListener('clinic_branch_changed', handleBranchChanged)
      window.removeEventListener('clinic_payment_confirmed', handleLiveRefresh)
      window.removeEventListener('clinic_erp_updated', handleLiveRefresh)
      unsubSignal()
    }
  }, [slug])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void generateReport()
    }, 0)
    return () => {
      window.clearTimeout(timer)
      abortRef.current?.abort()
    }
  }, [generateReport])

  const refreshAfterEntryChange = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('clinic_erp_updated', { detail: { type: 'finance' } }))
    } else {
      void generateReport()
    }
  }

  /** Remove revenue rows from the reports (the visits themselves stay). */
  const handleRemoveRevenues = async (rows: any[]) => {
    if (!canManageEntries || entryBusy || rows.length === 0) return
    const many = rows.length > 1
    const ok = await confirmDialog({
      tone: 'danger',
      title: many
        ? (isRtl ? `حذف كل عمليات الإيراد في الفترة دي (${rows.length})؟` : `Delete all ${rows.length} revenue entries in this period?`)
        : (isRtl ? `حذف عملية ${rows[0].patientName || ''}؟` : `Delete the entry for ${rows[0].patientName || 'this patient'}?`),
      description: isRtl
        ? 'المبالغ هتتشال من كل التقارير والخزينة. الكشف نفسه هيفضل في سجل المريض.'
        : 'The amounts leave every report and the cash totals. The visit itself stays in the patient record.',
      ...(many ? { requireText: isRtl ? 'حذف الكل' : 'DELETE ALL' } : {}),
      confirmLabel: isRtl ? 'احذف' : 'Delete',
    })
    if (!ok) return
    setEntryBusy(true)
    try {
      const res = await callFinanceEntriesApi(slug, { action: 'remove_revenues', ids: rows.map((r) => r.id) }, isRtl)
      toast.success(isRtl ? `تم حذف ${res.count ?? rows.length} عملية` : `${res.count ?? rows.length} entries deleted`)
      refreshAfterEntryChange()
    } catch (err: any) {
      toast.error(err?.message)
    } finally {
      setEntryBusy(false)
    }
  }

  /** Delete purchase invoices: stock is returned and linked expenses removed. */
  const handleDeletePurchases = async (rows: any[]) => {
    if (!canManageEntries || entryBusy || rows.length === 0) return
    const many = rows.length > 1
    const ok = await confirmDialog({
      tone: 'danger',
      title: many
        ? (isRtl ? `حذف كل فواتير المشتريات في الفترة دي (${rows.length})؟` : `Delete all ${rows.length} purchase invoices in this period?`)
        : (isRtl ? `حذف فاتورة المشتريات ${rows[0].invoiceNumber || ''}؟` : `Delete purchase invoice ${rows[0].invoiceNumber || ''}?`),
      description: isRtl
        ? 'الكميات اللي دخلت المخزون بالفاتورة هتتخصم تاني، والمصروفات المرتبطة بيها هتتمسح.'
        : 'Stock added by the invoice is taken back out and its linked expenses are deleted.',
      ...(many ? { requireText: isRtl ? 'حذف الكل' : 'DELETE ALL' } : {}),
      confirmLabel: isRtl ? 'احذف' : 'Delete',
    })
    if (!ok) return
    setEntryBusy(true)
    try {
      const res = await callFinanceEntriesApi(slug, { action: 'delete_purchases', ids: rows.map((r) => r.id) }, isRtl)
      toast.success(isRtl ? `تم حذف ${res.count ?? rows.length} فاتورة` : `${res.count ?? rows.length} invoices deleted`)
      refreshAfterEntryChange()
    } catch (err: any) {
      toast.error(err?.message)
    } finally {
      setEntryBusy(false)
    }
  }

  // Quick Preset Date Ranges (unified Africa/Cairo boundaries)
  const handlePreset = (preset: 'today' | 'yesterday' | 'week' | 'month' | 'prevMonth' | 'all') => {
    const mapPreset =
      preset === 'week'
        ? 'last_7_days'
        : preset === 'month'
        ? 'this_month'
        : preset === 'prevMonth'
        ? 'prev_month'
        : preset
    const { from: newFrom, to: newTo } = getCairoPeriodRange(mapPreset)
    setFromDate(newFrom)
    setToDate(newTo)
    void generateReport(newFrom, newTo)
  }

  // Active Chart Data computed dynamically from metric & view mode
  const activeChartData = useMemo(() => {
    const rawList = chartViewMode === 'weekly' ? weeklyData : timelineData
    if (!rawList || rawList.length === 0) {
      if (chartViewMode === 'weekly') {
        const arDays = isRtl
          ? ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة']
          : ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri']
        return arDays.map((d, i) => ({
          key: `empty-${i}`,
          day: d,
          collected: 0,
          revenue: 0,
          count: 0,
          val: 0
        }))
      }
      return []
    }
    return rawList.map((item) => ({
      ...item,
      val: chartMetric === 'collected' ? (item.collected || 0) : (item.revenue || 0)
    }))
  }, [chartViewMode, chartMetric, weeklyData, timelineData, isRtl])

  // Chart Statistics (Peak Day, Average, Total with clarified basis)
  const chartStats = useMemo(() => {
    if (!activeChartData || activeChartData.length === 0) {
      return { peakDay: null, average: 0, total: 0, avgLabel: (isRtl ? 'متوسط يومي' : 'Daily average') }
    }
    let total = 0
    let peak = activeChartData[0]
    activeChartData.forEach((item) => {
      total += item.val || 0
      if ((item.val || 0) > (peak.val || 0)) {
        peak = item
      }
    })
    const divisor = chartViewMode === 'weekly' ? 7 : Math.max(activeChartData.length, 1)
    const avg = Math.round(total / divisor)
    const avgLabel = chartViewMode === 'weekly' ? (isRtl ? 'متوسط يومي أسبوعي' : 'Weekly daily average') : (isRtl ? `متوسط يومي (${divisor} يوم)` : `Daily average (${divisor} days)`)
    return { peakDay: (peak?.val || 0) > 0 ? peak : null, average: avg, total, avgLabel }
  }, [activeChartData, chartViewMode, isRtl])

  // Authoritative multi-branch breakdown from UnifiedFinancialReport
  const branchBreakdown = useMemo(() => {
    if (unifiedReport?.branchComparison && unifiedReport.branchComparison.length > 0) {
      return unifiedReport.branchComparison.map((b) => ({
        branchId: b.branchId,
        name: b.branchName,
        bookingsCount: b.count,
        revenue: b.revenue,
        collected: b.collected,
        due: Math.max(0, Number((b.revenue - b.collected).toFixed(2))),
        refunded: b.refunded,
        expenses: b.totalOutflows,
        netCashFlow: b.netCashFlow,
      }))
    }
    return []
  }, [unifiedReport])

  // Print A4 Financial Report Handler via Isolated Iframe
  const handlePrintFinancialReport = () => {
    const selectedBranchObj = branches.find((b) => b.id === selectedBranchId)
    const branchLabel = selectedBranchId === 'all' ? 'جميع الفروع' : (selectedBranchObj?.name || 'الفرع الرئيسي')
    const operatingExpensesTotal =
      unifiedReport?.summary.operatingExpensesTotal ?? erpSummary?.manualExpensesTotal ?? 0
    const paidPurchases =
      unifiedReport?.summary.paidToSuppliersTotal ?? erpSummary?.paidPurchasesOutflow ?? 0
    const totalRefunded = unifiedReport?.summary.totalRefunded ?? 0
    const netCashFlow =
      unifiedReport?.summary.netCashFlow ??
      Number((totals.collected - totalRefunded - operatingExpensesTotal - paidPurchases).toFixed(2))

    const activeExpensesList = (unifiedReport?.details.expenses || []).filter((e) => e.status !== 'cancelled')

    const printData: FinancialReportPrintData = {
      clinicName: clinic?.clinicName || 'عيادتنا',
      branchLabel,
      clinicAddress: clinic?.address || '',
      clinicPhone: clinic?.clinicPhone || clinic?.doctorPhone || '',
      logoUrl: clinic?.logoUrl || '',
      fromDate,
      toDate,
      generatedAtCairo: new Date().toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' }),
      generatedBy: 'إدارة العيادة',
      totals: {
        revenue: totals.revenue,
        collected: totals.collected,
        due: totals.due,
        discounts: totals.discounts,
        cash: totals.cash,
        instapay: totals.instapay,
        wallet: totals.wallet,
        expenses: operatingExpensesTotal,
        paidPurchases,
        refunded: totalRefunded,
        netProfit: netCashFlow,
        labCollected: unifiedReport?.summary.labCollected || 0,
        patientsCount: totals.patients
      },
      transactions: report.map((a) => {
        const fin = resolveAppointmentFinancials(a)
        return {
          id: a.id,
          date: a.date || '',
          patientName: a.patientName || 'مريض',
          phone: a.phone || '',
          branchName: a.branchName || (branches.find((b) => b.id === (a.branch_id || a.branchId))?.name) || 'الفرع الرئيسي',
          serviceName: a.serviceName || 'كشف',
          price: fin.grossPrice,
          discount: fin.discount,
          netPrice: fin.netPrice,
          paidAmount: fin.paidAmt,
          dueAmount: fin.dueAmt,
          paymentMethod: a.paymentMethod || 'cash',
          paymentStatus: fin.effectivePaymentStatus
        }
      }),
      expensesSummaryList: activeExpensesList.map((e) => ({
        description: e.description,
        category: EXPENSE_CATEGORY_LABELS[e.category] || e.category,
        amount: e.amount,
        date: resolveExpenseDateYmd(e) || e.expenseDate || '',
        isPaid: e.isPaid !== false,
      })),
      branchesBreakdown: branchBreakdown
    }

    const html = generateFinancialReportHtml(printData)
    printHtmlViaIframe(html, 'a4')
    toast.success((isRtl ? 'تم فتح نافذة طباعة التقرير المالي الشامل (A4)' : 'Opened print window for the full financial report (A4)'))
  }

  // Multi-Sheet Excel Export Handler
  const handleExportExcel = async () => {
    const expensesList = unifiedReport?.details.expenses || []
    const purchasesList = unifiedReport?.details.purchases || []
    const labOrdersList = unifiedReport?.details.labOrders || []
    if (report.length === 0 && expensesList.length === 0 && purchasesList.length === 0 && labOrdersList.length === 0) {
      return toast.info((isRtl ? 'لا توجد بيانات مالية لتصديرها' : 'No financial data to export'))
    }
    const selectedBranchObj = branches.find((b) => b.id === selectedBranchId)
    const branchLabel = selectedBranchId === 'all' ? 'جميع الفروع' : (selectedBranchObj?.name || 'الفرع الرئيسي')

    await exportComprehensiveFinancialReportExcel({
      clinicName: clinic?.clinicName || 'العيادة',
      branchLabel,
      fromDate,
      toDate,
      appointments: report,
      expenses: expensesList,
      purchases: purchasesList,
      labOrders: labOrdersList,
      branches: unifiedReport?.branchComparison || branchBreakdown,
      totals: {
        revenue: totals.revenue,
        collected: totals.collected,
        due: totals.due,
        cash: totals.cash,
        instapay: totals.instapay,
        wallet: totals.wallet,
        discounts: totals.discounts,
        patientsCount: totals.patients,
        expensesTotal: unifiedReport?.summary.operatingExpensesTotal ?? erpSummary?.manualExpensesTotal ?? 0,
        paidToSuppliersTotal: unifiedReport?.summary.paidToSuppliersTotal ?? erpSummary?.paidPurchasesOutflow ?? 0,
        totalCashOutflows: unifiedReport?.summary.totalCashOutflows ?? erpSummary?.totalCashOutflows ?? 0,
        totalRefunded: unifiedReport?.summary.totalRefunded ?? 0,
        labRevenue: unifiedReport?.summary.labRevenue ?? 0,
        labCollected: unifiedReport?.summary.labCollected ?? 0,
        labDue: unifiedReport?.summary.labDue ?? 0,
        netProfit: unifiedReport?.summary.netCashFlow ?? erpSummary?.netCashFlow ?? 0,
      }
    })
    toast.success((isRtl ? 'تم تصدير ملف الإكسيل المالي متعدد الأوراق بنجاح' : 'Multi-sheet financial Excel file exported'))
  }

  const financeTabs: Array<{ id: FinanceTabId; label: string; icon: typeof LayoutDashboard; badge?: number }> = [
    { id: 'overview', label: isRtl ? 'الملخص' : 'Summary', icon: LayoutDashboard },
    { id: 'revenues', label: isRtl ? 'الإيرادات' : 'Revenue', icon: Receipt, badge: report.length },
    { id: 'daily', label: isRtl ? 'اليومية' : 'Daily journal', icon: CalendarDays },
    { id: 'expenses', label: isRtl ? 'المصروفات' : 'Expenses', icon: Wallet, badge: unifiedReport?.summary.activeExpensesCount },
    { id: 'purchases', label: isRtl ? 'المشتريات والمخزون' : 'Purchases & stock', icon: ShoppingCart, badge: unifiedReport?.summary.purchasesCount },
    ...(labEnabled ? [{ id: 'lab' as const, label: isRtl ? 'المعمل' : 'Lab', icon: FlaskConical, badge: unifiedReport?.summary.labOrdersCount }] : []),
    ...(branches.length > 1 ? [{ id: 'branches' as const, label: isRtl ? 'الفروع' : 'Branches', icon: Building2 }] : []),
  ]

  const effectiveFinanceTab: FinanceTabId = financeTabs.some((tab) => tab.id === activeFinanceTab) ? activeFinanceTab : 'overview'

  return (
    <div className="p-4 md:p-8 space-y-5 max-w-7xl mx-auto" dir={dir}>

      {/* 1. Header Toolbar */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-black text-foreground flex items-center gap-2">
              <TrendingUp className="w-6 h-6 text-primary" />
              {t('nav_finance', 'التقارير المالية والتحليلات')}
            </h1>
            {selectedBranchId && selectedBranchId !== 'all' && (
              <Badge variant="outline" className="text-primary bg-primary/10 border-primary/20 font-bold">
                <Building2 className={`w-3.5 h-3.5 ${isRtl ? 'ml-1' : 'mr-1'}`} />
                {tDynamic(branches.find((b) => b.id === selectedBranchId)?.name) || (language === 'en' ? 'Selected Branch' : 'فرع محدد')}
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            {language === 'en'
              ? 'Accurate monitoring of daily and monthly revenue, branch analysis, service breakdown, and payment methods'
              : 'متابعة دقيقة للإيرادات اليومية والشهرية، تحليل الفروع، وتوزيع الخدمات وطرق الدفع'}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            onClick={handleExportExcel}
            className="h-10 text-xs font-bold border-border text-foreground hover:bg-secondary rounded-xl"
          >
            <FileSpreadsheet className={`w-4 h-4 ${isRtl ? 'ml-1.5' : 'mr-1.5'} text-emerald-500`} />
            {t('export_excel_full', 'تصدير إكسيل كامل (.xlsx)')}
          </Button>

          <Button
            onClick={handlePrintFinancialReport}
            className="h-10 text-xs font-bold yalla-gradient-btn rounded-xl shadow-xs"
          >
            <Printer className={`w-4 h-4 ${isRtl ? 'ml-1.5' : 'mr-1.5'}`} />
            {t('print_a4_report', 'طباعة تقرير A4 معتمد')}
          </Button>
        </div>
      </div>

      {/* 2. Date & Branch Filter Bar (iOS Frosted Glass) */}
      <div data-tour="fin-filters" className="ios-glass-card p-4 sm:p-5 border border-border/80 rounded-2xl shadow-xs space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div className="space-y-1">
            <Label className="text-xs font-bold text-muted-foreground">{t('from_date', 'من تاريخ')}</Label>
            <Input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-10 text-xs rounded-xl bg-background/80 border-border text-foreground"
            />
          </div>

          <div className="space-y-1">
            <Label className="text-xs font-bold text-muted-foreground">{t('to_date', 'إلى تاريخ')}</Label>
            <Input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-10 text-xs rounded-xl bg-background/80 border-border text-foreground"
            />
          </div>

          <div className="space-y-1">
            <Label className="text-xs font-bold text-muted-foreground">{t('filter_by_branch', 'تصفية حسب الفرع')}</Label>
            <select
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-border text-xs font-bold text-foreground bg-background/80 focus:outline-none focus:ring-2 focus:ring-primary/20"
            >
              <option value="all">{t('all_branches', 'جميع الفروع')}</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {tDynamic(b.name)} {b.isMain ? (language === 'en' ? '(Main)' : '(الرئيسي)') : ''}
                </option>
              ))}
            </select>
          </div>

          <Button
            onClick={() => generateReport()}
            disabled={isLoading}
            className="w-full h-10 px-6 font-black yalla-gradient-btn rounded-xl text-xs shadow-md shadow-primary/25 cursor-pointer active:scale-95 transition-all"
          >
            {isLoading ? t('loading', 'جاري التحميل...') : t('update_report', 'تحديث التقرير')}
          </Button>
        </div>

        {/* Quick Date Presets Bar */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/60">
          <span className="text-[0.6875rem] font-bold text-muted-foreground ml-1 flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5 text-primary" />
            {language === 'en' ? 'Quick Range:' : 'فترات سريعة:'}
          </span>
          {[
            { id: 'today', label: language === 'en' ? 'Today' : 'اليوم' },
            { id: 'yesterday', label: language === 'en' ? 'Yesterday' : 'أمس' },
            { id: 'week', label: language === 'en' ? 'Last 7 Days' : 'آخر 7 أيام' },
            { id: 'month', label: language === 'en' ? 'This Month' : 'الشهر الحالي' },
            { id: 'prevMonth', label: language === 'en' ? 'Last Month' : 'الشهر السابق' },
            { id: 'all', label: language === 'en' ? 'All Periods' : 'كل الفترات' }
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => handlePreset(p.id as any)}
              className="px-2.5 py-1 text-[0.6875rem] font-bold rounded-xl bg-secondary/80 hover:bg-primary/15 hover:text-primary border border-border/60 transition-all cursor-pointer active:scale-95"
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Top Error Banner when Finance API fails */}
      {loadError && (
        <div className="p-4 rounded-2xl bg-destructive/10 border border-destructive/30 text-destructive flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => generateReport()}
            className="px-3.5 py-1.5 bg-destructive text-white rounded-lg text-xs font-bold hover:bg-destructive/90 transition-all cursor-pointer shrink-0"
          >
            {isRtl ? 'إعادة المحاولة' : 'Retry'}
          </button>
        </div>
      )}

      {/* 3. Section tabs */}
      <div data-tour="fin-tabs" className="sticky top-0 z-10 -mx-4 md:-mx-8 px-4 md:px-8 py-2 bg-background/85 backdrop-blur supports-[backdrop-filter]:bg-background/70">
        <div role="tablist" aria-label={isRtl ? 'أقسام التقارير المالية' : 'Financial report sections'} className="flex gap-1.5 overflow-x-auto no-scrollbar">
          {financeTabs.map((tab) => {
            const active = effectiveFinanceTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => selectFinanceTab(tab.id)}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black border transition-colors cursor-pointer ${
                  active
                    ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                    : 'bg-card text-foreground border-border hover:bg-secondary'
                }`}
              >
                <tab.icon className="w-3.5 h-3.5" />
                {tab.label}
                {tab.badge !== undefined && tab.badge > 0 && (
                  <span className={`rounded-md px-1.5 text-[0.625rem] tabular-nums ${active ? 'bg-white/20' : 'bg-secondary text-muted-foreground'}`}>{tab.badge}</span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      <div key={effectiveFinanceTab} className="motion-enter space-y-5">
      {effectiveFinanceTab === 'overview' && (
        <FinanceOverview
          report={unifiedReport}
          previous={previousPeriod}
          loading={isLoading}
          isRtl={isRtl}
          labEnabled={labEnabled}
          tDynamic={tDynamic}
          expenseCategoryLabel={expenseCategoryLabel}
          onOpenTab={selectFinanceTab}
          chart={
            <>
                <div className="ios-glass-card p-6 space-y-4 border border-border/80 rounded-3xl shadow-sm">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/80">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-xl bg-primary/15 text-primary flex items-center justify-center">
                        <BarChart3 className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="font-black text-sm text-foreground flex items-center gap-2">
                          {t('daily_breakdown', 'منحنى الإيرادات والتحصيل')}
                        </h3>
                        <p className="text-[0.625rem] text-muted-foreground">
                          {chartViewMode === 'weekly'
                            ? (language === 'en' ? 'Weekly distribution (Sat - Fri)' : 'توزيع أيام الأسبوع (السبت - الجمعة)')
                            : (language === 'en' ? 'Daily chronological trajectory' : 'المسار الزمني اليومي بالتاريخ')}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {chartStats.peakDay && (
                        <span className="text-[0.6875rem] font-bold px-2.5 py-1 rounded-xl bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20 flex items-center gap-1 shadow-xs">
                          <ArrowUpRight className="w-3.5 h-3.5" />
                          {language === 'en' ? 'Peak:' : 'أعلى يوم:'} {language === 'en' ? ((chartStats.peakDay as any).enDay || chartStats.peakDay.day) : chartStats.peakDay.day} ({chartStats.peakDay.val.toLocaleString()} {t('currency_egp', 'ج.م')})
                        </span>
                      )}

                      <span className="text-[0.6875rem] font-bold px-2.5 py-1 rounded-xl bg-primary/10 text-primary border border-primary/20 shadow-xs">
                        {language === 'en' ? 'Daily Avg:' : `${chartStats.avgLabel}:`} {chartStats.average.toLocaleString()} {t('currency_egp', 'ج.م')}
                      </span>

                      <div className="inline-flex rounded-xl p-0.5 bg-secondary/80 border border-border">
                        <button
                          type="button"
                          onClick={() => setChartViewMode('weekly')}
                          className={`px-2 py-0.5 text-[0.625rem] font-bold rounded-lg transition-all cursor-pointer ${
                            chartViewMode === 'weekly'
                              ? 'bg-primary text-primary-foreground shadow-xs'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {language === 'en' ? 'Weekly' : 'أسبوعي'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setChartViewMode('timeline')}
                          className={`px-2 py-0.5 text-[0.625rem] font-bold rounded-lg transition-all cursor-pointer ${
                            chartViewMode === 'timeline'
                              ? 'bg-primary text-primary-foreground shadow-xs'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {language === 'en' ? 'Timeline' : 'زمني'}
                        </button>
                      </div>

                      <div className="inline-flex rounded-xl p-0.5 bg-secondary/80 border border-border">
                        <button
                          type="button"
                          onClick={() => setChartMetric('collected')}
                          className={`px-2 py-0.5 text-[0.625rem] font-bold rounded-lg transition-all cursor-pointer ${
                            chartMetric === 'collected'
                              ? 'bg-emerald-600 text-white shadow-xs'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {language === 'en' ? 'Collected' : 'المحصل'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setChartMetric('revenue')}
                          className={`px-2 py-0.5 text-[0.625rem] font-bold rounded-lg transition-all cursor-pointer ${
                            chartMetric === 'revenue'
                              ? 'bg-cyan-600 text-white shadow-xs'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {language === 'en' ? 'Sales' : 'المبيعات'}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Glowing SVG Area Curve */}
                  <div className="relative w-full h-64 pt-2">
                    {(() => {
                      const count = activeChartData.length || 7
                      const maxVal = Math.max(...activeChartData.map((d) => d.val || 0), 100)
                      const width = 700
                      const height = 190
                      const paddingY = 28
                      const chartH = height - paddingY * 2
                      const colW = width / (count || 1)

                      const points = activeChartData.map((d, i) => {
                        const x = isRtl
                          ? width - (i + 0.5) * colW
                          : (i + 0.5) * colW
                        const normalizedY = maxVal > 0 ? (1 - (d.val || 0) / maxVal) : 1
                        const y = paddingY + normalizedY * chartH
                        return { x, y, ...d, index: i }
                      })

                      const sortedPoints = [...points].sort((a, b) => a.x - b.x)

                      let pathD = ''
                      let areaD = ''

                      if (sortedPoints.length > 0) {
                        pathD = `M ${sortedPoints[0].x} ${sortedPoints[0].y}`
                        for (let i = 0; i < sortedPoints.length - 1; i++) {
                          const p0 = sortedPoints[i]
                          const p1 = sortedPoints[i + 1]
                          const cp1x = p0.x + (p1.x - p0.x) / 2
                          const cp1y = p0.y
                          const cp2x = p0.x + (p1.x - p0.x) / 2
                          const cp2y = p1.y
                          pathD += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p1.x} ${p1.y}`
                        }
                        areaD = `${pathD} L ${sortedPoints[sortedPoints.length - 1].x} ${height} L ${sortedPoints[0].x} ${height} Z`
                      }

                      return (
                        <div className="relative w-full h-full flex flex-col justify-between select-none">
                          {hoveredNode && (
                            <div
                              style={{
                                left: `${(hoveredNode.x / width) * 100}%`,
                                top: `${Math.max(4, (hoveredNode.y / height) * 100 - 32)}%`
                              }}
                              className="absolute -translate-x-1/2 -translate-y-full pointer-events-none z-30 transition-all duration-150"
                            >
                              <div className="bg-slate-900/95 dark:bg-slate-950/95 backdrop-blur-2xl border border-cyan-400/50 shadow-[0_12px_32px_rgba(0,240,255,0.3)] rounded-2xl px-3.5 py-2 text-white text-center min-w-[140px]">
                                <div className="text-[0.6875rem] font-black text-cyan-400 flex items-center justify-center gap-1">
                                  <Calendar className="w-3 h-3" />
                                  {hoveredNode.day}
                                </div>
                                <div className="text-base font-black font-mono mt-0.5 text-white">
                                  {(hoveredNode.val || 0).toLocaleString()} <span className="text-[0.625rem] font-bold text-slate-300">{currency}</span>
                                </div>
                                <div className="text-[0.625rem] text-slate-300 mt-0.5 flex items-center justify-center gap-1.5 font-bold">
                                  <span>{hoveredNode.count || 0} {isRtl ? 'كشف' : 'consultations'}</span>
                                  <span>•</span>
                                  <span>{isRtl ? 'محصل:' : 'Collected:'} {(hoveredNode.collected || 0).toLocaleString()} {currency}</span>
                                </div>
                              </div>
                            </div>
                          )}

                          <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44 overflow-visible" preserveAspectRatio="none">
                            <defs>
                              <linearGradient id="financeAreaGradient" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#00F0FF" stopOpacity="0.4" />
                                <stop offset="60%" stopColor="#0066FF" stopOpacity="0.12" />
                                <stop offset="100%" stopColor="#081226" stopOpacity="0.0" />
                              </linearGradient>
                              <linearGradient id="financeStrokeGradient" x1="0" y1="0" x2="1" y2="0">
                                <stop offset="0%" stopColor="#00F0FF" />
                                <stop offset="100%" stopColor="#0066FF" />
                              </linearGradient>
                              <filter id="financeGlow" x="-20%" y="-20%" width="140%" height="140%">
                                <feGaussianBlur stdDeviation="3.5" result="glow" />
                                <feComposite in="SourceGraphic" in2="glow" operator="over" />
                              </filter>
                            </defs>

                            {[0.25, 0.5, 0.75].map((pct, idx) => {
                              const gridY = paddingY + chartH * pct
                              const gridVal = Math.round(maxVal * (1 - pct))
                              return (
                                <g key={idx}>
                                  <line
                                    x1={10}
                                    y1={gridY}
                                    x2={width - 10}
                                    y2={gridY}
                                    stroke="currentColor"
                                    className="text-border/30 dark:text-border/20"
                                    strokeDasharray="4 4"
                                    strokeWidth="1"
                                  />
                                  <text
                                    x={isRtl ? 15 : width - 15}
                                    y={gridY - 4}
                                    textAnchor={isRtl ? 'start' : 'end'}
                                    className="fill-muted-foreground/60 text-[0.5625rem] font-mono font-bold"
                                  >
                                    {gridVal.toLocaleString()} {t('currency_egp', 'ج.م')}
                                  </text>
                                </g>
                              )
                            })}

                            {hoveredNode && (
                              <line
                                x1={hoveredNode.x}
                                y1={paddingY}
                                x2={hoveredNode.x}
                                y2={height}
                                stroke="#00F0FF"
                                strokeDasharray="3 3"
                                strokeWidth="1.5"
                                className="opacity-70 animate-pulse"
                              />
                            )}

                            {areaD && <path d={areaD} fill="url(#financeAreaGradient)" />}

                            {pathD && (
                              <path
                                d={pathD}
                                fill="none"
                                stroke="url(#financeStrokeGradient)"
                                strokeWidth="3.5"
                                strokeLinecap="round"
                                filter="url(#financeGlow)"
                              />
                            )}

                            {points.map((p, idx) => {
                              const isHovered = hoveredNode?.index === p.index
                              return (
                                <g
                                  key={idx}
                                  className="cursor-pointer"
                                  onMouseEnter={() => setHoveredNode(p)}
                                  onMouseLeave={() => setHoveredNode(null)}
                                >
                                  <circle cx={p.x} cy={p.y} r="18" className="fill-transparent" />
                                  {isHovered && (
                                    <circle cx={p.x} cy={p.y} r="12" className="fill-cyan-400/25 animate-ping" />
                                  )}
                                  <circle
                                    cx={p.x}
                                    cy={p.y}
                                    r={isHovered ? 6.5 : 4.5}
                                    className={`transition-all duration-150 ${
                                      isHovered
                                        ? 'fill-cyan-400 stroke-background stroke-2 shadow-lg'
                                        : 'fill-background stroke-cyan-400 stroke-[2.5]'
                                    }`}
                                  />
                                </g>
                              )
                            })}
                          </svg>

                          <div className="flex items-center justify-between px-1 pt-3 border-t border-border/60 gap-1.5 overflow-x-auto">
                            {activeChartData.map((item, i) => {
                              const isHovered = hoveredNode?.index === i
                              return (
                                <div
                                  key={i}
                                  onMouseEnter={() => {
                                    const pt = points.find((p) => p.index === i)
                                    if (pt) setHoveredNode(pt)
                                  }}
                                  onMouseLeave={() => setHoveredNode(null)}
                                  className={`flex-1 min-w-[50px] text-center p-2 rounded-2xl transition-all cursor-pointer border ${
                                    isHovered
                                      ? 'bg-primary/15 border-primary/40 shadow-sm -translate-y-1'
                                      : 'bg-background/40 hover:bg-background/80 border-transparent'
                                  }`}
                                >
                                  <span className="text-[0.6875rem] font-bold text-muted-foreground block truncate">
                                    {tDynamic(item.day)}
                                  </span>
                                  <span className="text-[0.6875rem] font-mono font-black text-foreground block mt-0.5">
                                    {item.val ? item.val.toLocaleString() : '0'}
                                  </span>
                                  <span className="text-[0.5625rem] font-bold text-muted-foreground/80 block mt-0.5">
                                    {item.count ? `${item.count} ${isRtl ? 'كشف' : 'consultations'}` : '-'}
                                  </span>
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })()}
                  </div>
                </div>
            </>
          }
        />
      )}

      {effectiveFinanceTab === 'revenues' && (
        <>
          <RevenueLedger
            rows={report}
            report={unifiedReport}
            isRtl={isRtl}
            tDynamic={tDynamic}
            canManage={canManageEntries}
            busy={entryBusy}
            onEdit={(row) => setEditingRevenue(row)}
            onRemove={(rows) => void handleRemoveRevenues(rows)}
          />
          {unifiedReport && unifiedReport.services.length > 0 && (
            <SectionCard
              title={isRtl ? 'أداء الخدمات' : 'Service performance'}
              subtitle={isRtl ? 'كل خدمة: عدد مراتها وإيرادها والمحصّل والخصومات ومتوسط سعرها' : 'Each service: times performed, revenue, collected, discounts and average price'}
              icon={<BarChart3 className="w-4 h-4" />}
            >
              <div className="overflow-x-auto -mx-4 sm:-mx-5">
                <table className="w-full text-xs text-start min-w-[640px]">
                  <thead className="bg-secondary/60 text-muted-foreground">
                    <tr>
                      <th className="p-2.5 ps-4 sm:ps-5 text-start">{isRtl ? 'الخدمة' : 'Service'}</th>
                      <th className="p-2.5 text-center">{isRtl ? 'العدد' : 'Count'}</th>
                      <th className="p-2.5 text-start">{isRtl ? 'الإيراد' : 'Revenue'}</th>
                      <th className="p-2.5 text-start">{isRtl ? 'المحصّل' : 'Collected'}</th>
                      <th className="p-2.5 text-start">{isRtl ? 'الخصومات' : 'Discounts'}</th>
                      <th className="p-2.5 text-start">{isRtl ? 'متوسط السعر' : 'Average price'}</th>
                      <th className="p-2.5 pe-4 sm:pe-5 text-start">{isRtl ? 'نصيبها من الزيارات' : 'Share of visits'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border tabular-nums">
                    {unifiedReport.services.map((s) => (
                      <tr key={s.name} className="hover:bg-secondary/40 transition-colors">
                        <td className="p-2.5 ps-4 sm:ps-5 font-bold">{tDynamic(s.name)}</td>
                        <td className="p-2.5 text-center font-bold">{s.count}</td>
                        <td className="p-2.5 font-black">{formatMoney(s.total, isRtl)}</td>
                        <td className="p-2.5 font-bold text-emerald-600">{formatMoney(s.collected ?? 0, isRtl)}</td>
                        <td className="p-2.5 text-rose-600">{s.discount ? formatMoney(s.discount, isRtl) : '—'}</td>
                        <td className="p-2.5">{formatMoney(s.average ?? 0, isRtl)}</td>
                        <td className="p-2.5 pe-4 sm:pe-5">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-20 rounded-full bg-secondary overflow-hidden">
                              <div className="h-full bg-primary rounded-full" style={{ width: `${Math.min(100, s.pct)}%` }} />
                            </div>
                            <span className="font-bold">{s.pct}%</span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}
        </>
      )}

      {effectiveFinanceTab === 'daily' && (
        <DailyLedger timeline={unifiedReport?.timeline || []} isRtl={isRtl} />
      )}

      {effectiveFinanceTab === 'expenses' && (
        <>
          {unifiedReport && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <KpiTile label={isRtl ? 'مصروفات الفترة' : 'Expenses this period'} value={unifiedReport.summary.operatingExpensesTotal} previous={previousPeriod?.summary.operatingExpensesTotal} inverse tone="rose" icon={<Wallet className="w-4 h-4" />} isRtl={isRtl} hint={isRtl ? `${unifiedReport.summary.activeExpensesCount} بند` : `${unifiedReport.summary.activeExpensesCount} entries`} />
              <KpiTile label={isRtl ? 'المدفوع منها' : 'Paid so far'} value={unifiedReport.summary.paidOperatingExpensesTotal} previous={previousPeriod?.summary.paidOperatingExpensesTotal} inverse tone="amber" icon={<Banknote className="w-4 h-4" />} isRtl={isRtl} />
              <KpiTile label={isRtl ? 'مدفوع للموردين' : 'Paid to suppliers'} value={unifiedReport.summary.paidToSuppliersTotal} previous={previousPeriod?.summary.paidToSuppliersTotal} inverse tone="slate" icon={<Building2 className="w-4 h-4" />} isRtl={isRtl} />
              <KpiTile label={isRtl ? 'المصروفات من الإيراد %' : 'Expenses to revenue %'} value={unifiedReport.insights.expenseRatio} previous={previousPeriod?.insights.expenseRatio} inverse money={false} tone="violet" icon={<Percent className="w-4 h-4" />} isRtl={isRtl} />
            </div>
          )}
          {unifiedReport && unifiedReport.expensesByCategory.length > 0 && (
            <SectionCard title={isRtl ? 'المصروفات حسب البند' : 'Expenses by category'} icon={<BarChart3 className="w-4 h-4" />}>
              <BarList
                isRtl={isRtl}
                emptyText={isRtl ? 'مفيش مصروفات' : 'No expenses'}
                items={unifiedReport.expensesByCategory.map((c) => ({
                  key: String(c.category),
                  label: expenseCategoryLabel(String(c.category)),
                  value: c.amount,
                  tone: 'rose' as const,
                  meta: isRtl ? `${c.count} بند` : `${c.count} entries`,
                }))}
              />
            </SectionCard>
          )}
          <div className="rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-xs">
            <ExpensesTab
              slug={slug}
              branches={branches}
              isDoctor={isDoctor}
              isReadOnly={isReadOnly}
              labEnabled={labEnabled}
            />
          </div>
        </>
      )}

      {effectiveFinanceTab === 'purchases' && unifiedReport && (
        <div className="rounded-2xl border border-border bg-card p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-black text-foreground">{isRtl ? 'المشتريات والمخزون خلال الفترة' : 'Purchases & inventory in this period'}</h3>
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              {canManageEntries && unifiedReport.details.purchases.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleDeletePurchases(unifiedReport.details.purchases)}
                  disabled={entryBusy}
                  className="px-3 py-1 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-600 hover:bg-rose-500/20 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {isRtl ? 'حذف الكل' : 'Delete all'}
                </button>
              )}
              <span className="px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                {isRtl ? 'قيمة المشتريات:' : 'Purchases value:'} {unifiedReport.summary.totalPurchasesValue.toLocaleString(numLocale)} {currency}
              </span>
              <span className="px-3 py-1 rounded-lg bg-emerald-50 text-emerald-700">
                {isRtl ? 'المدفوع للموردين:' : 'Paid to suppliers:'} {unifiedReport.summary.paidToSuppliersTotal.toLocaleString(numLocale)} {currency}
              </span>
              <span className="px-3 py-1 rounded-lg bg-amber-50 text-amber-700">
                {isRtl ? 'متبقي للموردين:' : 'Due to suppliers:'} {unifiedReport.summary.supplierPayablesDue.toLocaleString(numLocale)} {currency}
              </span>
              <span className="px-3 py-1 rounded-lg bg-sky-50 text-sky-700">
                {isRtl ? 'قيمة المخزون المتبقي:' : 'Remaining inventory value:'} {unifiedReport.summary.remainingInventoryValue.toLocaleString(numLocale)} {currency}
              </span>
            </div>
          </div>
          {unifiedReport.details.purchases.length === 0 ? (
            <p className="text-xs text-muted-foreground">{isRtl ? 'لا توجد فواتير مشتريات في هذه الفترة.' : 'No purchase invoices in this period.'}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="bg-secondary/60 text-muted-foreground">
                  <tr>
                    <th className="p-2.5">{isRtl ? 'رقم الفاتورة' : 'Invoice No.'}</th>
                    <th className="p-2.5">{isRtl ? 'المورد' : 'Supplier'}</th>
                    <th className="p-2.5">{isRtl ? 'الإجمالي' : 'Total'}</th>
                    <th className="p-2.5">{isRtl ? 'المدفوع' : 'Paid'}</th>
                    <th className="p-2.5">{isRtl ? 'المتبقي' : 'Outstanding'}</th>
                    <th className="p-2.5">{isRtl ? 'الحالة' : 'Status'}</th>
                    {canManageEntries && <th className="p-2.5 text-center">{isRtl ? 'إجراء' : 'Actions'}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {unifiedReport.details.purchases.map((p) => (
                    <tr key={p.id}>
                      <td className="p-2.5 font-mono font-bold">{p.invoiceNumber}</td>
                      <td className="p-2.5">{p.supplierName || '—'}</td>
                      <td className="p-2.5 font-mono font-bold">{Number(p.totalAmount).toLocaleString(numLocale)} {currency}</td>
                      <td className="p-2.5 font-mono text-emerald-600 font-bold">{Number(p.paidAmount).toLocaleString(numLocale)} {currency}</td>
                      <td className="p-2.5 font-mono text-amber-600 font-bold">{Number(p.dueAmount).toLocaleString(numLocale)} {currency}</td>
                      <td className="p-2.5">
                        {p.status === 'returned'
                          ? (isRtl ? 'مرتجع / ملغاة' : 'Returned / cancelled')
                          : p.paymentStatus === 'paid'
                          ? (isRtl ? 'مدفوعة' : 'Paid')
                          : p.paymentStatus === 'partial'
                          ? (isRtl ? 'جزئي' : 'Partial')
                          : (isRtl ? 'آجل' : 'On credit')}
                      </td>
                      {canManageEntries && (
                        <td className="p-2.5">
                          <div className="flex items-center justify-center gap-1">
                            <button type="button" onClick={() => setEditingPurchase(p)} disabled={entryBusy} title={isRtl ? 'تعديل' : 'Edit'} aria-label={isRtl ? 'تعديل' : 'Edit'} className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-primary hover:bg-primary/10 cursor-pointer disabled:opacity-50">
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button type="button" onClick={() => handleDeletePurchases([p])} disabled={entryBusy} title={isRtl ? 'حذف' : 'Delete'} aria-label={isRtl ? 'حذف' : 'Delete'} className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-500/10 cursor-pointer disabled:opacity-50">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {effectiveFinanceTab === 'lab' && unifiedReport && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <KpiTile label={isRtl ? 'إيرادات المعمل' : 'Lab revenue'} value={unifiedReport.summary.labRevenue} previous={previousPeriod?.summary.labRevenue} tone="teal" icon={<FlaskConical className="w-4 h-4" />} isRtl={isRtl} hint={isRtl ? `${unifiedReport.summary.labOrdersCount} طلب` : `${unifiedReport.summary.labOrdersCount} orders`} />
            <KpiTile label={isRtl ? 'المحصّل بالمعمل' : 'Lab collected'} value={unifiedReport.summary.labCollected} previous={previousPeriod?.summary.labCollected} tone="emerald" icon={<Banknote className="w-4 h-4" />} isRtl={isRtl} />
            <KpiTile label={isRtl ? 'مستحقات المعمل' : 'Lab dues'} value={unifiedReport.summary.labDue} previous={previousPeriod?.summary.labDue} inverse tone="amber" icon={<AlertTriangle className="w-4 h-4" />} isRtl={isRtl} />
            <KpiTile label={isRtl ? 'مصروفات المعمل' : 'Lab expenses'} value={unifiedReport.departmentComparison.labExpenses} inverse tone="rose" icon={<Wallet className="w-4 h-4" />} isRtl={isRtl} />
            <KpiTile label={isRtl ? 'تكلفة المستلزمات المستهلكة' : 'Supplies consumed'} value={unifiedReport.summary.inventoryConsumptionCost} inverse tone="slate" icon={<Percent className="w-4 h-4" />} isRtl={isRtl} />
          </div>
          <SectionCard
            title={isRtl ? 'إيراد كل تحليل' : 'Revenue by test'}
            subtitle={isRtl ? 'عدد مرات كل تحليل وإيراده في الفترة' : 'How often each test was ordered and what it earned'}
            icon={<FlaskConical className="w-4 h-4" />}
          >
            <BarList
              isRtl={isRtl}
              emptyText={isRtl ? 'مفيش تحاليل في الفترة دي' : 'No lab tests in this period'}
              items={unifiedReport.labTests.slice(0, 15).map((lt) => ({
                key: lt.name,
                label: tDynamic(lt.name),
                value: lt.total,
                tone: 'teal' as const,
                meta: isRtl ? `${lt.count} مرة` : `${lt.count} times`,
              }))}
            />
          </SectionCard>
        </>
      )}

      {effectiveFinanceTab === 'branches' && (
        branchBreakdown.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-10">{isRtl ? 'مفيش بيانات فروع في الفترة دي' : 'No branch data in this period'}</p>
        ) : (
            <div className="ios-glass-card overflow-hidden border border-border/80 rounded-3xl shadow-sm">
              <div className="p-5 border-b border-border/80 flex items-center justify-between bg-secondary/30 backdrop-blur-sm">
                <div className="flex items-center gap-2.5">
                  <Building2 className="w-5 h-5 text-primary" />
                  <div>
                    <h3 className="font-black text-base text-foreground">{t('branches_performance', 'مقارنة أداء الفروع')}</h3>
                    <p className="text-xs text-muted-foreground">
                      {language === 'en'
                        ? 'Distribution of bookings, revenues, and collections across clinic branches'
                        : 'توزيع الحجوزات والإيرادات والمتحصلات والمصروفات بين فروع العيادة'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-xs`}>
                  <thead className="bg-secondary/40 border-b border-border/80 text-muted-foreground font-bold select-none">
                    <tr>
                      <th className="py-3 px-4">{t('branch_name', 'اسم الفرع')}</th>
                      <th className="py-3 px-4 text-center">{t('operations_count', 'عدد الحجوزات')}</th>
                      <th className="py-3 px-4">{t('total_sales', 'إجمالي المبيعات')}</th>
                      <th className="py-3 px-4">{t('collected', 'المحصل')}</th>
                      <th className="py-3 px-4">{t('due_amounts', 'المستحق')}</th>
                      <th className="py-3 px-4">{isRtl ? 'المصروفات / المرتجع' : 'Expenses / refunds'}</th>
                      <th className="py-3 px-4">{isRtl ? 'صافي التدفق' : 'Net flow'}</th>
                      <th className="py-3 px-4 text-center">{language === 'en' ? 'Collection Rate' : 'نسبة التحصيل'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {branchBreakdown.map((b, idx) => {
                      const pct = b.revenue > 0 ? Math.round((b.collected / b.revenue) * 100) : 0
                      return (
                        <tr key={idx} className="hover:bg-secondary/30 transition-colors">
                          <td className="py-3.5 px-4 font-bold text-foreground">{tDynamic(b.name)}</td>
                          <td className="py-3.5 px-4 text-center font-bold text-foreground font-mono">{b.bookingsCount}</td>
                          <td className="py-3.5 px-4 font-black text-foreground font-mono">{b.revenue.toLocaleString()} {t('currency_egp', 'ج.م')}</td>
                          <td className="py-3.5 px-4 font-bold text-emerald-600 dark:text-emerald-400 font-mono">{b.collected.toLocaleString()} {t('currency_egp', 'ج.م')}</td>
                          <td className="py-3.5 px-4 font-bold text-rose-600 dark:text-rose-400 font-mono">{b.due.toLocaleString()} {t('currency_egp', 'ج.م')}</td>
                          <td className="py-3.5 px-4 font-bold text-amber-600 dark:text-amber-400 font-mono">
                            {(b.expenses + b.refunded).toLocaleString()} {t('currency_egp', 'ج.م')}
                          </td>
                          <td className={`py-3.5 px-4 font-black font-mono ${b.netCashFlow >= 0 ? 'text-sky-600' : 'text-rose-600'}`}>
                            {b.netCashFlow.toLocaleString()} {t('currency_egp', 'ج.م')}
                          </td>
                          <td className="py-3.5 px-4 text-center">
                            <span className="inline-block px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-mono font-black border border-emerald-500/30 shadow-[0_0_8px_rgba(16,185,129,0.2)]">
                              {pct}%
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
        )
      )}
      </div>

      <RevenueEditModal slug={slug} entry={editingRevenue} isRtl={isRtl} onClose={() => setEditingRevenue(null)} onSaved={refreshAfterEntryChange} />
      <PurchaseEditModal slug={slug} entry={editingPurchase} isRtl={isRtl} onClose={() => setEditingPurchase(null)} onSaved={refreshAfterEntryChange} />

      {/* Shift Closing & Cash Reconciliation Modal */}
      {!isReadOnly && isShiftClosingOpen && (
        <ShiftClosingModal
          isOpen={true}
          onClose={() => setIsShiftClosingOpen(false)}
          clinic={clinic}
          appointments={report}
          selectedBranchId={selectedBranchId}
          branches={branches}
          selectedDate={fromDate === toDate ? fromDate : undefined}
        />
      )}
    </div>
  )
}
