'use client'
import { loadClinicProfile } from '@/lib/clinic-profile-client'

import { use, useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Printer, TrendingUp, Users, Wallet, CreditCard,
  Banknote, Calendar, BarChart3, ArrowUpRight,
  FileSpreadsheet, Building2, Percent, AlertTriangle, Pencil, Trash2
} from 'lucide-react'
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
import { EXPENSE_CATEGORY_LABELS } from '@/lib/clinic-erp'
import { subscribeClinicQueueSignal } from '@/lib/queueSync'
import { AnimatedNumber } from '@/components/common/AnimatedNumber'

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
  const [servicesData, setServicesData] = useState<any[]>([])
  const [paymentsData, setPaymentsData] = useState<any[]>([])
  const [erpSummary, setErpSummary] = useState<any>(null)
  const [unifiedReport, setUnifiedReport] = useState<UnifiedFinancialReport | null>(null)
  const [activeFinanceTab, setActiveFinanceTab] = useState<'overview' | 'revenues' | 'expenses' | 'purchases' | 'lab' | 'details'>('overview')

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

        const colorPalette = ['bg-[#087CF4]', 'bg-[#02CFF3]', 'bg-amber-500', 'bg-emerald-500', 'bg-purple-500']

        if (Array.isArray(s.services)) {
          setServicesData(
            s.services.map((item: any, idx: number) => ({
              name: item.name,
              count: item.count,
              total: item.total,
              pct:
                item.pct !== undefined
                  ? item.pct
                  : s.appointmentsCount > 0
                  ? Math.round((item.count / s.appointmentsCount) * 100)
                  : 0,
              color: colorPalette[idx % colorPalette.length],
            })),
          )
        } else {
          setServicesData([])
        }

        if (Array.isArray(s.payments) && s.payments.length > 0) {
          setPaymentsData(s.payments)
        } else {
          const totalColl = s.totalCollected || s.collected || 1
          const defaultPayments = [
            { name: isRtl ? 'كاش بالعيادة' : 'Cash at clinic', pct: Math.round(((s.cash || 0) / totalColl) * 100), color: 'bg-emerald-500', amount: s.cash || 0 },
            { name: isRtl ? 'إنستاباي (InstaPay)' : 'InstaPay', pct: Math.round(((s.instapay || 0) / totalColl) * 100), color: 'bg-purple-600', amount: s.instapay || 0 },
            { name: isRtl ? 'محافظ إلكترونية' : 'E-wallets', pct: Math.round(((s.wallet || 0) / totalColl) * 100), color: 'bg-amber-500', amount: s.wallet || 0 },
          ].filter((p) => p.amount > 0)
          setPaymentsData(defaultPayments)
        }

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

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-7xl mx-auto" dir={dir}>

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
      <div className="ios-glass-card p-4 sm:p-5 border border-border/80 rounded-2xl shadow-xs space-y-3">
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
          <span className="text-[11px] font-bold text-muted-foreground ml-1 flex items-center gap-1">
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
              className="px-2.5 py-1 text-[11px] font-bold rounded-xl bg-secondary/80 hover:bg-primary/15 hover:text-primary border border-border/60 transition-all cursor-pointer active:scale-95"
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

      {/* 2.4 Financial Section Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: 'overview', label: (isRtl ? 'الملخص المالي' : 'Financial summary') },
          { id: 'revenues', label: (isRtl ? 'الإيرادات والتحصيلات' : 'Revenue & collections') },
          { id: 'expenses', label: (isRtl ? 'المصروفات' : 'Expenses') },
          { id: 'purchases', label: (isRtl ? 'المشتريات والمخزون' : 'Purchases & inventory') },
          { id: 'lab', label: (isRtl ? 'مالية المعمل' : 'Lab finance') },
          { id: 'details', label: (isRtl ? 'التقارير التفصيلية' : 'Detailed reports') },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveFinanceTab(tab.id as any)}
            className={`px-3.5 py-2 rounded-xl text-xs font-black border transition cursor-pointer ${
              activeFinanceTab === tab.id
                ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                : 'bg-card text-foreground border-border hover:bg-secondary'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeFinanceTab === 'expenses' && (
        <div className="rounded-2xl border border-border bg-card p-5 shadow-xs">
          <ExpensesTab
            slug={slug}
            branches={branches}
            isDoctor={isDoctor}
            isReadOnly={isReadOnly}
            labEnabled={labEnabled}
          />
        </div>
      )}

      {activeFinanceTab === 'revenues' && (
        <div className="rounded-2xl border border-border bg-card p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-black text-foreground">{isRtl ? `سجل الإيرادات والتحصيلات خلال الفترة (${report.length} حجز)` : `Revenue & collections in this period (${report.length} bookings)`}</h3>
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              {canManageEntries && report.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleRemoveRevenues(report)}
                  disabled={entryBusy}
                  className="px-3 py-1 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-600 hover:bg-rose-500/20 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {isRtl ? 'حذف الكل' : 'Delete all'}
                </button>
              )}
              <span className="px-3 py-1 rounded-lg bg-emerald-50 text-emerald-700">
                {isRtl ? 'محصل العيادة:' : 'Clinic collected:'} {(unifiedReport?.summary.clinicCollected ?? totals.collected).toLocaleString(numLocale)} {currency}
              </span>
              <span className="px-3 py-1 rounded-lg bg-rose-50 text-rose-700">
                {isRtl ? 'متبقي العيادة:' : 'Clinic outstanding:'} {(unifiedReport?.summary.clinicDue ?? totals.due).toLocaleString(numLocale)} {currency}
              </span>
            </div>
          </div>
          {report.length === 0 ? (
            <p className="text-xs text-muted-foreground">{isRtl ? 'لا توجد معاملات حجز مسجلة في هذه الفترة.' : 'No booking transactions in this period.'}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="bg-secondary/60 text-muted-foreground">
                  <tr>
                    <th className="p-2.5">{isRtl ? 'التاريخ' : 'Date'}</th>
                    <th className="p-2.5">{isRtl ? 'المريض' : 'Patient'}</th>
                    <th className="p-2.5">{isRtl ? 'الخدمة' : 'Service'}</th>
                    <th className="p-2.5">{isRtl ? 'الصافي' : 'Net'}</th>
                    <th className="p-2.5">{isRtl ? 'المدفوع' : 'Paid'}</th>
                    <th className="p-2.5">{isRtl ? 'المتبقي' : 'Outstanding'}</th>
                    <th className="p-2.5">{isRtl ? 'الحالة' : 'Status'}</th>
                    {canManageEntries && <th className="p-2.5 text-center">{isRtl ? 'إجراء' : 'Actions'}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {report.map((a) => {
                    const fin = resolveAppointmentFinancials(a)
                    return (
                      <tr key={a.id}>
                        <td className="p-2.5 font-mono" dir="ltr">{a.date || '—'}</td>
                        <td className="p-2.5 font-bold">{a.patientName || (isRtl ? 'مريض' : 'Patient')}</td>
                        <td className="p-2.5">{tDynamic(a.serviceName) || (isRtl ? 'كشف' : 'Consultation')}</td>
                        <td className="p-2.5 font-mono font-bold">{fin.netPrice.toLocaleString(numLocale)} {currency}</td>
                        <td className="p-2.5 font-mono text-emerald-600 font-bold">{fin.paidAmt.toLocaleString(numLocale)} {currency}</td>
                        <td className="p-2.5 font-mono text-amber-600 font-bold">{fin.dueAmt.toLocaleString(numLocale)} {currency}</td>
                        <td className="p-2.5">
                          <Badge variant={fin.effectivePaymentStatus === 'refunded' ? 'destructive' : 'outline'}>
                            {fin.effectivePaymentStatus === 'paid'
                              ? (isRtl ? 'مدفوع' : 'Paid')
                              : fin.effectivePaymentStatus === 'partial'
                              ? (isRtl ? 'جزئي' : 'Partial')
                              : fin.effectivePaymentStatus === 'refunded'
                              ? (isRtl ? 'مسترد' : 'Refunded')
                              : fin.effectivePaymentStatus === 'pending_verification'
                              ? (isRtl ? 'بانتظار التأكيد' : 'Pending confirmation')
                              : (isRtl ? 'غير محصل' : 'Not collected')}
                          </Badge>
                        </td>
                        {canManageEntries && (
                          <td className="p-2.5">
                            <div className="flex items-center justify-center gap-1">
                              <button type="button" onClick={() => setEditingRevenue(a)} disabled={entryBusy} title={isRtl ? 'تعديل' : 'Edit'} aria-label={isRtl ? 'تعديل' : 'Edit'} className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-primary hover:bg-primary/10 cursor-pointer disabled:opacity-50">
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button type="button" onClick={() => handleRemoveRevenues([a])} disabled={entryBusy} title={isRtl ? 'حذف' : 'Delete'} aria-label={isRtl ? 'حذف' : 'Delete'} className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-500/10 cursor-pointer disabled:opacity-50">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeFinanceTab === 'purchases' && unifiedReport && (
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

      {activeFinanceTab === 'lab' && unifiedReport && (
        <div className="rounded-2xl border border-border bg-card p-5 shadow-xs space-y-4">
          <h3 className="text-sm font-black text-foreground">{isRtl ? 'مالية المعمل والتحاليل' : 'Lab & tests finance'}</h3>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200">
              <span className="text-muted-foreground block">{isRtl ? 'إيرادات المعمل' : 'Lab revenue'}</span>
              <strong className="text-base font-black text-teal-800">{unifiedReport.summary.labRevenue.toLocaleString(numLocale)} {currency}</strong>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
              <span className="text-muted-foreground block">{isRtl ? 'المحصّل بالمعمل' : 'Lab collected'}</span>
              <strong className="text-base font-black text-emerald-700">{unifiedReport.summary.labCollected.toLocaleString(numLocale)} {currency}</strong>
            </div>
            <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200">
              <span className="text-muted-foreground block">{isRtl ? 'مديونيات المعمل' : 'Lab receivables'}</span>
              <strong className="text-base font-black text-amber-700">{unifiedReport.summary.labDue.toLocaleString(numLocale)} {currency}</strong>
            </div>
            <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-200">
              <span className="text-muted-foreground block">{isRtl ? 'مصروفات المعمل' : 'Lab expenses'}</span>
              <strong className="text-base font-black text-rose-700">{unifiedReport.departmentComparison.labExpenses.toLocaleString(numLocale)} {currency}</strong>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-muted-foreground block">{isRtl ? 'تكلفة المستلزمات المستهلكة' : 'Cost of consumed supplies'}</span>
              <strong className="text-base font-black text-slate-800">{unifiedReport.summary.inventoryConsumptionCost.toLocaleString(numLocale)} {currency}</strong>
            </div>
          </div>
        </div>
      )}

      {activeFinanceTab === 'details' && unifiedReport && (
        <div className="rounded-2xl border border-border bg-card p-5 shadow-xs space-y-4">
          <h3 className="text-sm font-black text-foreground">{isRtl ? 'التقارير التفصيلية حسب التصنيف والفروع' : 'Detailed reports by category and branch'}</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-2">
              <h4 className="font-black text-slate-700 dark:text-slate-200">{isRtl ? 'توزيع المصروفات حسب التصنيف' : 'Expenses by category'}</h4>
              {unifiedReport.expensesByCategory.length === 0 ? (
                <p className="text-muted-foreground">{isRtl ? 'لا توجد مصروفات في الفترة.' : 'No expenses in this period.'}</p>
              ) : (
                unifiedReport.expensesByCategory.map((c) => (
                  <div key={c.category} className="flex items-center justify-between p-2.5 rounded-xl bg-secondary/50">
                    <span className="font-bold">{(EXPENSE_CATEGORY_LABELS as Record<string, string>)[c.category] || c.category} ({c.count})</span>
                    <span className="font-mono font-black">{c.amount.toLocaleString(numLocale)} {currency} ({c.pct}%)</span>
                  </div>
                ))
              )}
            </div>
            <div className="space-y-2">
              <h4 className="font-black text-slate-700 dark:text-slate-200">{isRtl ? 'مقارنة الفروع' : 'Branch comparison'}</h4>
              {unifiedReport.branchComparison.map((b) => (
                <div key={b.branchId} className="flex items-center justify-between p-2.5 rounded-xl bg-secondary/50">
                  <span className="font-bold">{b.branchName}</span>
                  <span className="font-mono font-black">{isRtl ? 'صافي:' : 'Net:'} {b.netCashFlow.toLocaleString(numLocale)} {currency}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 2.5 Unified Cash Flow, Expenses & Lab Finance Summary */}
      {erpSummary && (
        <div className="rounded-2xl border border-border bg-card p-5 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-black text-foreground flex items-center gap-2">
              <Wallet className="w-4 h-4 text-primary" />
              <span>{isRtl ? 'ملخص التدفق النقدي والمصروفات الشامل (العيادة + المعمل + المشتريات)' : 'Full cash flow & expenses summary (clinic + lab + purchases)'}</span>
            </h3>
            {erpSummary.accountingProfit !== null && (
              <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 font-black text-xs px-3 py-1">
                {isRtl ? 'الربح التشغيلي:' : 'Operating profit:'} {Number(erpSummary.accountingProfit).toLocaleString(numLocale)} {currency}
              </Badge>
            )}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
            <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900 p-3">
              <span className="text-muted-foreground font-bold block">{isRtl ? 'إجمالي المقبوضات' : 'Total receipts'}</span>
              <span className="text-lg font-black text-emerald-700 dark:text-emerald-300 font-mono">
                <AnimatedNumber value={Number(erpSummary.totalRevenueCollected || 0)} suffix={` ${currency}`} />
              </span>
              {erpSummary.labCollected > 0 && (
                <span className="text-[10px] text-emerald-600 block mt-0.5">
                  {isRtl ? 'منها معمل:' : 'Of which lab:'} {Number(erpSummary.labCollected).toLocaleString(numLocale)} {currency}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setActiveFinanceTab('expenses')}
              className="text-right rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900 p-3 hover:border-amber-500 transition cursor-pointer"
            >
              <span className="text-muted-foreground font-bold block">{isRtl ? 'المصروفات التشغيلية (اضغط للتفاصيل)' : 'Operating expenses (click for details)'}</span>
              <span className="text-lg font-black text-amber-700 dark:text-amber-300 font-mono">
                <AnimatedNumber value={Number(erpSummary.manualExpensesTotal || 0)} suffix={` ${currency}`} />
              </span>
              <span className="text-[10px] text-amber-600 block mt-0.5">
                {unifiedReport?.summary.activeExpensesCount || 0} {isRtl ? 'عملية مسجلة' : 'recorded transactions'}
              </span>
            </button>
            <div className="rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900 p-3">
              <span className="text-muted-foreground font-bold block">{isRtl ? 'إجمالي المدفوعات الخارجة' : 'Total outgoing payments'}</span>
              <span className="text-lg font-black text-rose-700 dark:text-rose-300 font-mono">
                <AnimatedNumber value={Number(erpSummary.totalCashOutflows || 0)} suffix={` ${currency}`} />
              </span>
              <span className="text-[10px] text-rose-600 block mt-0.5">
                {isRtl ? 'مشتريات مدفوعة:' : 'Paid purchases:'} {Number(erpSummary.paidPurchasesOutflow || 0).toLocaleString(numLocale)} {currency}
              </span>
            </div>
            <div className="rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-900 p-3">
              <span className="text-muted-foreground font-bold block">{isRtl ? 'صافي الحركة النقدية' : 'Net cash flow'}</span>
              <span className={`text-lg font-black font-mono ${erpSummary.netCashFlow >= 0 ? 'text-sky-700 dark:text-sky-300' : 'text-rose-600'}`}>
                <AnimatedNumber value={Number(erpSummary.netCashFlow || 0)} suffix={` ${currency}`} />
              </span>
              <span className="text-[10px] text-muted-foreground block mt-0.5">{isRtl ? 'المقبوضات − المرتجعات − المدفوعات' : 'Receipts − refunds − payments'}</span>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-3">
              <span className="text-muted-foreground font-bold block">{isRtl ? 'المرتجعات / الاستهلاك' : 'Refunds / consumption'}</span>
              <span className="text-lg font-black text-slate-800 dark:text-slate-200 font-mono">
                <AnimatedNumber value={Number(unifiedReport?.summary.totalRefunded || 0)} suffix={` ${currency}`} />
              </span>
              <span className="text-[10px] text-muted-foreground block mt-0.5">
                {isRtl ? 'استهلاك معمل:' : 'Lab consumption:'} {Number(erpSummary.inventoryConsumptionCost || 0).toLocaleString(numLocale)} {currency}
              </span>
            </div>
          </div>
          {erpSummary.accountingProfitNote && (
            <p className="text-[11px] text-muted-foreground">{isRtl ? erpSummary.accountingProfitNote : (String(erpSummary.accountingProfitNote).startsWith('الربح التشغيلي')
              ? 'Operating profit = recognized revenue − refunds − operating expenses − cost of supplies actually consumed.'
              : 'Only net cash movement is available, because actual consumption cost for some lab orders or inventory items is incomplete.')}</p>
          )}
        </div>
      )}

      {/* 3. KPI 5 Summary Cards (Neon-Ringed Glass Cards) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="ios-glass-card p-5 border border-primary/25 rounded-3xl shadow-sm hover:border-primary/50 hover:-translate-y-1 transition-all duration-300 relative overflow-hidden group">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-muted-foreground">{t('total_sales', 'إجمالي المبيعات')}</p>
            <div className="w-8 h-8 rounded-xl bg-primary/15 text-primary flex items-center justify-center">
              <Banknote className="w-4 h-4" />
            </div>
          </div>
          <h3 className="text-2xl font-black text-foreground mt-2 font-mono">
            {isLoading && !unifiedReport ? (
              <span className="inline-block h-7 w-24 rounded-lg bg-muted/70 animate-pulse align-middle" />
            ) : (
              <>
                <AnimatedNumber value={totals.revenue} /> <span className="text-xs font-bold text-muted-foreground">{t('currency_egp', 'ج.م')}</span>
              </>
            )}
          </h3>
          <span className="text-[11px] font-bold text-primary mt-1 inline-block">{t('total_value', 'القيمة الإجمالية')}</span>
        </div>

        <div className="ios-glass-card p-5 border border-cyan-500/25 rounded-3xl shadow-sm hover:border-cyan-500/50 hover:-translate-y-1 transition-all duration-300 relative overflow-hidden group">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-muted-foreground">{t('operations_count', 'عدد العمليات')}</p>
            <div className="w-8 h-8 rounded-xl bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <h3 className="text-2xl font-black text-cyan-600 dark:text-cyan-400 mt-2 font-mono">
            {isLoading && !unifiedReport ? (
              <span className="inline-block h-7 w-16 rounded-lg bg-muted/70 animate-pulse align-middle" />
            ) : (
              <AnimatedNumber value={totals.patients} />
            )}
          </h3>
          <span className="text-[11px] font-bold text-muted-foreground mt-1 inline-block">{t('registered_visit', 'زيارة مسجلة')}</span>
        </div>

        <div className="ios-glass-card p-5 border border-emerald-500/25 rounded-3xl shadow-sm hover:border-emerald-500/50 hover:-translate-y-1 transition-all duration-300 relative overflow-hidden group">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-muted-foreground">{t('collected', 'تم التحصيل')}</p>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <h3 className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-2 font-mono">
            {isLoading && !unifiedReport ? (
              <span className="inline-block h-7 w-24 rounded-lg bg-muted/70 animate-pulse align-middle" />
            ) : (
              <>
                <AnimatedNumber value={totals.collected} /> <span className="text-xs font-bold text-muted-foreground">{t('currency_egp', 'ج.م')}</span>
              </>
            )}
          </h3>
          <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 mt-1 inline-block">{t('received_amounts', 'مبالغ مستلمة')}</span>
        </div>

        <div className="ios-glass-card p-5 border border-rose-500/25 rounded-3xl shadow-sm hover:border-rose-500/50 hover:-translate-y-1 transition-all duration-300 relative overflow-hidden group">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-muted-foreground">{t('due_or_deferred', 'مستحق / آجل')}</p>
            <div className="w-8 h-8 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <CreditCard className="w-4 h-4" />
            </div>
          </div>
          <h3 className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-2 font-mono">
            {isLoading && !unifiedReport ? (
              <span className="inline-block h-7 w-24 rounded-lg bg-muted/70 animate-pulse align-middle" />
            ) : (
              <>
                <AnimatedNumber value={totals.due} /> <span className="text-xs font-bold text-muted-foreground">{t('currency_egp', 'ج.م')}</span>
              </>
            )}
          </h3>
          <span className="text-[11px] font-bold text-rose-500 mt-1 inline-block">{t('due_amounts', 'بانتظار التحصيل')}</span>
        </div>

        <div className="ios-glass-card p-5 col-span-2 lg:col-span-1 border border-amber-500/25 rounded-3xl shadow-sm hover:border-amber-500/50 hover:-translate-y-1 transition-all duration-300 relative overflow-hidden group">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-muted-foreground">{t('total_discounts', 'إجمالي الخصومات')}</p>
            <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <Percent className="w-4 h-4" />
            </div>
          </div>
          <h3 className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-2 font-mono">
            {isLoading && !unifiedReport ? (
              <span className="inline-block h-7 w-24 rounded-lg bg-muted/70 animate-pulse align-middle" />
            ) : (
              <>
                <AnimatedNumber value={totals.discounts} /> <span className="text-xs font-bold text-muted-foreground">{t('currency_egp', 'ج.م')}</span>
              </>
            )}
          </h3>
          <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 mt-1 inline-block">{language === 'en' ? 'Discounts Granted' : 'خصومات ممنوحة'}</span>
        </div>
      </div>

      {/* 4. VISUAL CHARTS & BREAKDOWNS (Deep Space Navy Glassmorphic Theme) */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">

        {/* Daily / Weekly Revenue Area Curve Chart */}
        <div className="lg:col-span-7 ios-glass-card p-6 space-y-4 border border-border/80 rounded-3xl shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/80">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-primary/15 text-primary flex items-center justify-center">
                <BarChart3 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-black text-sm text-foreground flex items-center gap-2">
                  {t('daily_breakdown', 'منحنى الإيرادات والتحصيل')}
                </h3>
                <p className="text-[10px] text-muted-foreground">
                  {chartViewMode === 'weekly'
                    ? (language === 'en' ? 'Weekly distribution (Sat - Fri)' : 'توزيع أيام الأسبوع (السبت - الجمعة)')
                    : (language === 'en' ? 'Daily chronological trajectory' : 'المسار الزمني اليومي بالتاريخ')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {chartStats.peakDay && (
                <span className="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20 flex items-center gap-1 shadow-xs">
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  {language === 'en' ? 'Peak:' : 'أعلى يوم:'} {language === 'en' ? ((chartStats.peakDay as any).enDay || chartStats.peakDay.day) : chartStats.peakDay.day} ({chartStats.peakDay.val.toLocaleString()} {t('currency_egp', 'ج.م')})
                </span>
              )}

              <span className="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-primary/10 text-primary border border-primary/20 shadow-xs">
                {language === 'en' ? 'Daily Avg:' : `${chartStats.avgLabel}:`} {chartStats.average.toLocaleString()} {t('currency_egp', 'ج.م')}
              </span>

              <div className="inline-flex rounded-xl p-0.5 bg-secondary/80 border border-border">
                <button
                  type="button"
                  onClick={() => setChartViewMode('weekly')}
                  className={`px-2 py-0.5 text-[10px] font-bold rounded-lg transition-all cursor-pointer ${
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
                  className={`px-2 py-0.5 text-[10px] font-bold rounded-lg transition-all cursor-pointer ${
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
                  className={`px-2 py-0.5 text-[10px] font-bold rounded-lg transition-all cursor-pointer ${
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
                  className={`px-2 py-0.5 text-[10px] font-bold rounded-lg transition-all cursor-pointer ${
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
                        <div className="text-[11px] font-black text-cyan-400 flex items-center justify-center gap-1">
                          <Calendar className="w-3 h-3" />
                          {hoveredNode.day}
                        </div>
                        <div className="text-base font-black font-mono mt-0.5 text-white">
                          {(hoveredNode.val || 0).toLocaleString()} <span className="text-[10px] font-bold text-slate-300">{currency}</span>
                        </div>
                        <div className="text-[10px] text-slate-300 mt-0.5 flex items-center justify-center gap-1.5 font-bold">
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
                            className="fill-muted-foreground/60 text-[9px] font-mono font-bold"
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
                          <span className="text-[11px] font-bold text-muted-foreground block truncate">
                            {tDynamic(item.day)}
                          </span>
                          <span className="text-[11px] font-mono font-black text-foreground block mt-0.5">
                            {item.val ? item.val.toLocaleString() : '0'}
                          </span>
                          <span className="text-[9px] font-bold text-muted-foreground/80 block mt-0.5">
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

        {/* Services & Payment Breakdowns */}
        <div className="lg:col-span-5 space-y-6">
          <div className="ios-glass-card p-5 space-y-3 border border-border/80 rounded-3xl shadow-sm">
            <div className="flex items-center justify-between pb-2 border-b border-border/80">
              <h3 className="font-black text-xs text-foreground">{t('payment_methods_distribution', 'طرق الدفع والتحصيل')}</h3>
              <span className="text-[10px] font-bold text-muted-foreground">{language === 'en' ? 'Amount & Percentage' : 'المبلغ والنسبة'}</span>
            </div>

            <div className="space-y-3 pt-1">
              {paymentsData.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-4">{language === 'en' ? 'No data available' : 'لا توجد بيانات كافية'}</p>
              ) : paymentsData.map((p, idx) => (
                <div key={idx} className="space-y-1">
                  <div className="flex justify-between text-xs font-bold text-foreground">
                    <span>{tDynamic(p.name)}</span>
                    <span className="text-muted-foreground font-mono">
                      {p.amount?.toLocaleString()} {t('currency_egp', 'ج.م')} ({p.pct}%)
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-secondary/80 overflow-hidden p-0.5">
                    <div style={{ width: `${Math.max(p.pct, 4)}%` }} className={`h-full ${p.color || 'bg-primary'} rounded-full shadow-xs`} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="ios-glass-card p-5 space-y-3 border border-border/80 rounded-3xl shadow-sm">
            <div className="flex items-center justify-between pb-2 border-b border-border/80">
              <h3 className="font-black text-xs text-foreground">{t('services_distribution', 'الخدمات الأكثر طلباً')}</h3>
              <span className="text-[10px] font-bold text-muted-foreground">{language === 'en' ? 'Percentage' : 'النسبة المئوية'}</span>
            </div>

            <div className="space-y-2.5 pt-1">
              {servicesData.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-4">{language === 'en' ? 'No data available' : 'لا توجد بيانات كافية'}</p>
              ) : servicesData.map((s, idx) => (
                <div key={idx} className="space-y-1">
                  <div className="flex justify-between text-xs font-bold text-foreground">
                    <span>{tDynamic(s.name)}</span>
                    <span className="text-primary font-black font-mono">{s.pct}%</span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-secondary/80 overflow-hidden p-0.5">
                    <div style={{ width: `${Math.max(s.pct, 4)}%` }} className={`h-full ${s.color || 'bg-cyan-500'} rounded-full shadow-xs`} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 5. BRANCHES COMPARISON TABLE */}
      {branchBreakdown.length > 0 && (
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
      )}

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
