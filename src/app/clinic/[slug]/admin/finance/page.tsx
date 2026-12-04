'use client'
import { loadClinicProfile } from '@/lib/clinic-profile-client'

import { use, useState, useEffect, useMemo } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Printer, TrendingUp, Users, Wallet, CreditCard,
  Banknote, Calendar, BarChart3, PieChart, ArrowUpRight,
  FileSpreadsheet, Building2, Filter, Percent, ArrowDownRight
} from 'lucide-react'
import { toast } from 'sonner'
import { db } from '@/lib/firebase'
import { getClinicBranches } from '@/lib/branchService'
import { collection, query, where, getDocs } from 'firebase/firestore'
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
import { getCairoPeriodRange, type UnifiedFinancialReport } from '@/lib/financial-reporting'

export default function FinancePage({ params }: { params: Promise<{ slug: string }> }) {
  const resolvedParams = use(params)
  const slug = resolvedParams.slug
  const { t, tDynamic, language, dir, isRtl } = useLanguage()
  const isReadOnly = useClinicReadOnly()

  const [clinic, setClinic] = useState<any>(null)
  const [branches, setBranches] = useState<any[]>([])
  const [selectedBranchId, setSelectedBranchId] = useState<string>('all')
  const [isShiftClosingOpen, setIsShiftClosingOpen] = useState(false)

  const formatLocalYMD = (d: Date) => {
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  }

  const now = new Date()
  const firstDayOfMonth = formatLocalYMD(new Date(now.getFullYear(), now.getMonth(), 1))
  const lastDayOfMonth = formatLocalYMD(new Date(now.getFullYear(), now.getMonth() + 1, 0))

  const [fromDate, setFromDate] = useState(firstDayOfMonth)
  const [toDate, setToDate] = useState(lastDayOfMonth)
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

  // Listen to branch switcher
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('clinic_selected_branch') || 'all'
      setSelectedBranchId(saved)

      const handleBranchChanged = (e: any) => {
        const bId = e.detail?.branchId || 'all'
        setSelectedBranchId(bId)
      }
      const handlePaymentConfirmed = () => {
        generateReport()
      }
      window.addEventListener('clinic_branch_changed', handleBranchChanged)
      window.addEventListener('clinic_payment_confirmed', handlePaymentConfirmed)
      return () => {
        window.removeEventListener('clinic_branch_changed', handleBranchChanged)
        window.removeEventListener('clinic_payment_confirmed', handlePaymentConfirmed)
      }
    }
  }, [])

  // Fetch clinic details & branches
  useEffect(() => {
    const fetchClinicInfo = async () => {
      try {
        const cData = await loadClinicProfile(slug)
        if (cData) {
          setClinic(cData)

          // Fetch branches from root collection / API
          const bList = await getClinicBranches(cData.id, slug)
          setBranches(bList)
        }
      } catch (err) {
        console.error(err)
      }
    }
    fetchClinicInfo()
  }, [slug])

  // Generate Report with accurate weekly and daily timeline calculations
  const generateReport = async (overrideFrom?: string, overrideTo?: string) => {
    setIsLoading(true)
    setLoadError(null)
    try {
      const activeFrom = overrideFrom !== undefined ? overrideFrom : fromDate
      const activeTo = overrideTo !== undefined ? overrideTo : toDate

      // Try server API first (bypasses unauthenticated Firestore client rules)
      try {
        const queryParams = new URLSearchParams()
        if (activeFrom) queryParams.set('from', activeFrom)
        if (activeTo) queryParams.set('to', activeTo)
        if (selectedBranchId && selectedBranchId !== 'all') queryParams.set('branchId', selectedBranchId)

        const apiRes = await fetch(`/api/clinic/${encodeURIComponent(slug)}/finance?${queryParams.toString()}`, {
          cache: 'no-store',
          credentials: 'same-origin',
        })
        const apiData = await apiRes.json().catch(() => ({}))
        if (apiRes.ok && apiData.success && apiData.summary) {
          const s = apiData.summary
          setUnifiedReport(apiData.report || null)
            setTotals({
              revenue: Number(s.totalRevenue) || 0,
              patients: Number(s.appointmentsCount) || 0,
              collected: Number(s.collected) || 0,
              due: Number(s.due) || 0,
              discounts: Number(s.totalDiscounts) || 0,
              cash: Number(s.cash) || 0,
              instapay: Number(s.instapay) || 0,
              wallet: Number(s.wallet) || 0
            })
            if (s.erpSummary) {
              setErpSummary(s.erpSummary)
            }

            const colorPalette = ['bg-[#087CF4]', 'bg-[#02CFF3]', 'bg-amber-500', 'bg-emerald-500', 'bg-purple-500']

            if (Array.isArray(s.services)) {
              setServicesData(s.services.map((item: any, idx: number) => ({
                name: item.name,
                count: item.count,
                total: item.total,
                pct: item.pct !== undefined ? item.pct : (s.appointmentsCount > 0 ? Math.round((item.count / s.appointmentsCount) * 100) : 0),
                color: colorPalette[idx % colorPalette.length]
              })))
            } else {
              setServicesData([])
            }

            if (Array.isArray(s.payments) && s.payments.length > 0) {
              setPaymentsData(s.payments)
            } else {
              const totalColl = s.collected || 1
              const defaultPayments = [
                { name: 'ÙƒØ§Ø´ Ø¨Ø§Ù„Ø¹ÙŠØ§Ø¯Ø©', pct: Math.round(((s.cash || 0) / totalColl) * 100), color: 'bg-emerald-500', amount: s.cash || 0 },
                { name: 'Ø¥Ù†Ø³ØªØ§Ø¨Ø§ÙŠ (InstaPay)', pct: Math.round(((s.instapay || 0) / totalColl) * 100), color: 'bg-purple-600', amount: s.instapay || 0 },
                { name: 'Ù…Ø­Ø§ÙØ¸ Ø¥Ù„ÙƒØªØ±ÙˆÙ†ÙŠØ©', pct: Math.round(((s.wallet || 0) / totalColl) * 100), color: 'bg-amber-500', amount: s.wallet || 0 }
              ].filter(p => p.amount > 0)
              setPaymentsData(defaultPayments)
            }

            if (Array.isArray(s.weekly)) {
              setWeeklyData(s.weekly)
            } else {
              setWeeklyData([])
            }

            if (Array.isArray(s.timeline)) {
              setTimelineData(s.timeline)
            } else {
              setTimelineData([])
            }

            if (Array.isArray(apiData.appointments)) {
              setReport(apiData.appointments)
            } else {
              setReport([])
            }

            setLoadError(null)
            setIsLoading(false)
            return
          }
        setLoadError(apiData?.error || "تعذر تحميل التقرير المالي الموحد")
      } catch (apiErr) {
        console.error("Finance server API error:", apiErr)
        setLoadError("تعذر الاتصال بخدمة التقارير المالية")
      }
    } catch (err) {
      console.error(err)
      toast.error("حدث خطأ أثناء تحميل التقرير")
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    generateReport()
  }, [slug, selectedBranchId])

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
    generateReport(newFrom, newTo)
  }

  // Active Chart Data computed dynamically from metric & view mode
  const activeChartData = useMemo(() => {
    const rawList = chartViewMode === 'weekly' ? weeklyData : timelineData
    if (!rawList || rawList.length === 0) {
      if (chartViewMode === 'weekly') {
        const arDays = ['Ø§Ù„Ø³Ø¨Øª', 'Ø§Ù„Ø£Ø­Ø¯', 'Ø§Ù„Ø§Ø«Ù†ÙŠÙ†', 'Ø§Ù„Ø«Ù„Ø§Ø«Ø§Ø¡', 'Ø§Ù„Ø£Ø±Ø¨Ø¹Ø§Ø¡', 'Ø§Ù„Ø®Ù…ÙŠØ³', 'Ø§Ù„Ø¬Ù…Ø¹Ø©']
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
    return rawList.map(item => ({
      ...item,
      val: chartMetric === 'collected' ? (item.collected || 0) : (item.revenue || 0)
    }))
  }, [chartViewMode, chartMetric, weeklyData, timelineData])

  // Chart Statistics (Peak Day, Average, Total with clarified basis)
  const chartStats = useMemo(() => {
    if (!activeChartData || activeChartData.length === 0) {
      return { peakDay: null, average: 0, total: 0, avgLabel: 'Ù…ØªÙˆØ³Ø· ÙŠÙˆÙ…ÙŠ' }
    }
    let total = 0
    let peak = activeChartData[0]
    activeChartData.forEach(item => {
      total += item.val || 0
      if ((item.val || 0) > (peak.val || 0)) {
        peak = item
      }
    })
    const divisor = chartViewMode === 'weekly' ? 7 : Math.max(activeChartData.length, 1)
    const avg = Math.round(total / divisor)
    const avgLabel = chartViewMode === 'weekly' ? 'Ù…ØªÙˆØ³Ø· ÙŠÙˆÙ…ÙŠ Ø£Ø³Ø¨ÙˆØ¹ÙŠ' : `Ù…ØªÙˆØ³Ø· ÙŠÙˆÙ…ÙŠ (${divisor} ÙŠÙˆÙ…)`
    return { peakDay: (peak?.val || 0) > 0 ? peak : null, average: avg, total, avgLabel }
  }, [activeChartData, chartViewMode])

  // Multi-branch Breakdown calculation
  const branchBreakdown = useMemo(() => {
    if (branches.length === 0) return []
    return branches.map(b => {
      const bAppts = report.filter(a => a.branch_id === b.id || (!a.branch_id && b.isMain))
      const bRev = bAppts.reduce((sum, a) => sum + (Number(a.originalPrice || a.servicePrice) || 0), 0)
      const bColl = bAppts.reduce((sum, a) => (a.paymentStatus === 'paid' && a.status !== 'cancelled') ? sum + (Number(a.servicePrice) || 0) : sum, 0)
      const bDue = bRev - bColl
      return {
        name: b.name,
        bookingsCount: bAppts.length,
        revenue: bRev,
        collected: bColl,
        due: Math.max(0, bDue)
      }
    })
  }, [branches, report])

  // Print A4 Financial Report Handler via Isolated Iframe
  const handlePrintFinancialReport = () => {
    const selectedBranchObj = branches.find(b => b.id === selectedBranchId)
    const branchLabel = selectedBranchId === 'all' ? 'Ø¬Ù…ÙŠØ¹ Ø§Ù„ÙØ±ÙˆØ¹' : (selectedBranchObj?.name || 'Ø§Ù„ÙØ±Ø¹ Ø§Ù„Ø±Ø¦ÙŠØ³ÙŠ')

    const printData: FinancialReportPrintData = {
      clinicName: clinic?.clinicName || 'Ø¹ÙŠØ§Ø¯ØªÙ†Ø§',
      branchLabel,
      clinicAddress: clinic?.address || '',
      clinicPhone: clinic?.clinicPhone || clinic?.doctorPhone || '',
      logoUrl: clinic?.logoUrl || '',
      fromDate,
      toDate,
      generatedAtCairo: new Date().toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' }),
      generatedBy: 'Ø¥Ø¯Ø§Ø±Ø© Ø§Ù„Ø¹ÙŠØ§Ø¯Ø©',
      totals: {
        revenue: totals.revenue,
        collected: totals.collected,
        due: totals.due,
        discounts: totals.discounts,
        cash: totals.cash,
        instapay: totals.instapay,
        wallet: totals.wallet,
        patientsCount: totals.patients
      },
      transactions: report.map(a => ({
        id: a.id,
        date: a.date || '',
        patientName: a.patientName || 'Ù…Ø±ÙŠØ¶',
        phone: a.phone || '',
        branchName: a.branchName || (branches.find(b => b.id === a.branch_id)?.name) || 'Ø§Ù„ÙØ±Ø¹ Ø§Ù„Ø±Ø¦ÙŠØ³ÙŠ',
        serviceName: a.serviceName || 'ÙƒØ´Ù',
        price: Number(a.originalPrice || a.servicePrice) || 0,
        discount: a.discountAmount || 0,
        netPrice: a.netPrice || Number(a.servicePrice) || 0,
        paymentMethod: a.paymentMethod || 'cash',
        paymentStatus: a.paymentStatus || 'unpaid'
      })),
      branchesBreakdown: branchBreakdown
    }

    const html = generateFinancialReportHtml(printData)
    printHtmlViaIframe(html)
    toast.success('ØªÙ… ÙØªØ­ Ù†Ø§ÙØ°Ø© Ø·Ø¨Ø§Ø¹Ø© Ø§Ù„ØªÙ‚Ø±ÙŠØ± Ø§Ù„Ù…Ø§Ù„ÙŠ Ø§Ù„Ø´Ø§Ù…Ù„ (A4)')
  }

  // Multi-Sheet Excel Export Handler
  const handleExportExcel = async () => {
    if (report.length === 0) {
      return toast.info('Ù„Ø§ ØªÙˆØ¬Ø¯ Ø¨ÙŠØ§Ù†Ø§Øª Ù…Ø§Ù„ÙŠØ© Ù„ØªØµØ¯ÙŠØ±Ù‡Ø§')
    }
    const selectedBranchObj = branches.find(b => b.id === selectedBranchId)
    const branchLabel = selectedBranchId === 'all' ? 'Ø¬Ù…ÙŠØ¹ Ø§Ù„ÙØ±ÙˆØ¹' : (selectedBranchObj?.name || 'Ø§Ù„ÙØ±Ø¹ Ø§Ù„Ø±Ø¦ÙŠØ³ÙŠ')

    await exportComprehensiveFinancialReportExcel({
      clinicName: clinic?.clinicName || 'Ø§Ù„Ø¹ÙŠØ§Ø¯Ø©',
      branchLabel,
      fromDate,
      toDate,
      appointments: report,
      branches: branchBreakdown,
      totals: {
        revenue: totals.revenue,
        collected: totals.collected,
        due: totals.due,
        cash: totals.cash,
        instapay: totals.instapay,
        wallet: totals.wallet,
        discounts: totals.discounts,
        patientsCount: totals.patients
      }
    })
    toast.success('ØªÙ… ØªØµØ¯ÙŠØ± Ù…Ù„Ù Ø§Ù„Ø¥ÙƒØ³ÙŠÙ„ Ø§Ù„Ù…Ø§Ù„ÙŠ Ù…ØªØ¹Ø¯Ø¯ Ø§Ù„Ø£ÙˆØ±Ø§Ù‚ Ø¨Ù†Ø¬Ø§Ø­')
  }

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-7xl mx-auto" dir={dir}>
      
      {/* 1. Header Toolbar */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-black text-foreground flex items-center gap-2">
              <TrendingUp className="w-6 h-6 text-primary" />
              {t('nav_finance', 'Ø§Ù„ØªÙ‚Ø§Ø±ÙŠØ± Ø§Ù„Ù…Ø§Ù„ÙŠØ© ÙˆØ§Ù„ØªØ­Ù„ÙŠÙ„Ø§Øª')}
            </h1>
            {selectedBranchId && selectedBranchId !== 'all' && (
              <Badge variant="outline" className="text-primary bg-primary/10 border-primary/20 font-bold">
                <Building2 className={`w-3.5 h-3.5 ${isRtl ? 'ml-1' : 'mr-1'}`} />
                {tDynamic(branches.find(b => b.id === selectedBranchId)?.name) || (language === 'en' ? 'Selected Branch' : 'ÙØ±Ø¹ Ù…Ø­Ø¯Ø¯')}
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            {language === 'en' ? 'Accurate monitoring of daily and monthly revenue, branch analysis, service breakdown, and payment methods' : 'Ù…ØªØ§Ø¨Ø¹Ø© Ø¯Ù‚ÙŠÙ‚Ø© Ù„Ù„Ø¥ÙŠØ±Ø§Ø¯Ø§Øª Ø§Ù„ÙŠÙˆÙ…ÙŠØ© ÙˆØ§Ù„Ø´Ù‡Ø±ÙŠØ©ØŒ ØªØ­Ù„ÙŠÙ„ Ø§Ù„ÙØ±ÙˆØ¹ØŒ ÙˆØªÙˆØ²ÙŠØ¹ Ø§Ù„Ø®Ø¯Ù…Ø§Øª ÙˆØ·Ø±Ù‚ Ø§Ù„Ø¯ÙØ¹'}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Multi-Sheet Excel Export */}
          <Button
            variant="outline"
            onClick={handleExportExcel}
            className="h-10 text-xs font-bold border-border text-foreground hover:bg-secondary rounded-xl"
          >
            <FileSpreadsheet className={`w-4 h-4 ${isRtl ? 'ml-1.5' : 'mr-1.5'} text-emerald-500`} />
            {t('export_excel_full', 'ØªØµØ¯ÙŠØ± Ø¥ÙƒØ³ÙŠÙ„ ÙƒØ§Ù…Ù„ (.xlsx)')}
          </Button>

          {/* Professional A4 Multi-page Print via Isolated Iframe */}
          <Button
            onClick={handlePrintFinancialReport}
            className="h-10 text-xs font-bold yalla-gradient-btn rounded-xl shadow-xs"
          >
            <Printer className={`w-4 h-4 ${isRtl ? 'ml-1.5' : 'mr-1.5'}`} />
            {t('print_a4_report', 'Ø·Ø¨Ø§Ø¹Ø© ØªÙ‚Ø±ÙŠØ± A4 Ù…Ø¹ØªÙ…Ø¯')}
          </Button>
        </div>
      </div>

      {/* 2. Date & Branch Filter Bar (iOS Frosted Glass) */}
      <div className="ios-glass-card p-4 sm:p-5 border border-border/80 rounded-2xl shadow-xs space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div className="space-y-1">
            <Label className="text-xs font-bold text-muted-foreground">{t('from_date', 'Ù…Ù† ØªØ§Ø±ÙŠØ®')}</Label>
            <Input
              type="date"
              value={fromDate}
              onChange={e => setFromDate(e.target.value)}
              className="h-10 text-xs rounded-xl bg-background/80 border-border text-foreground"
            />
          </div>

          <div className="space-y-1">
            <Label className="text-xs font-bold text-muted-foreground">{t('to_date', 'Ø¥Ù„Ù‰ ØªØ§Ø±ÙŠØ®')}</Label>
            <Input
              type="date"
              value={toDate}
              onChange={e => setToDate(e.target.value)}
              className="h-10 text-xs rounded-xl bg-background/80 border-border text-foreground"
            />
          </div>

          <div className="space-y-1">
            <Label className="text-xs font-bold text-muted-foreground">{t('filter_by_branch', 'ØªØµÙÙŠØ© Ø­Ø³Ø¨ Ø§Ù„ÙØ±Ø¹')}</Label>
            <select
              value={selectedBranchId}
              onChange={e => setSelectedBranchId(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-border text-xs font-bold text-foreground bg-background/80 focus:outline-none focus:ring-2 focus:ring-primary/20"
            >
              <option value="all">{t('all_branches', 'Ø¬Ù…ÙŠØ¹ Ø§Ù„ÙØ±ÙˆØ¹')}</option>
              {branches.map(b => (
                <option key={b.id} value={b.id}>{tDynamic(b.name)} {b.isMain ? (language === 'en' ? '(Main)' : '(Ø§Ù„Ø±Ø¦ÙŠØ³ÙŠ)') : ''}</option>
              ))}
            </select>
          </div>

          <Button
            onClick={() => generateReport()}
            disabled={isLoading}
            className="w-full h-10 px-6 font-black yalla-gradient-btn rounded-xl text-xs shadow-md shadow-primary/25 cursor-pointer active:scale-95 transition-all"
          >
            {isLoading ? t('loading', 'Ø¬Ø§Ø±ÙŠ Ø§Ù„ØªØ­Ù…ÙŠÙ„...') : t('update_report', 'ØªØ­Ø¯ÙŠØ« Ø§Ù„ØªÙ‚Ø±ÙŠØ±')}
          </Button>
        </div>

        {/* Quick Date Presets Bar */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/60">
          <span className="text-[11px] font-bold text-muted-foreground ml-1 flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5 text-primary" />
            {language === 'en' ? 'Quick Range:' : 'ÙØªØ±Ø§Øª Ø³Ø±ÙŠØ¹Ø©:'}
          </span>
          {[
            { id: 'today', label: language === 'en' ? 'Today' : 'Ø§Ù„ÙŠÙˆÙ…' },
            { id: 'yesterday', label: language === 'en' ? 'Yesterday' : 'Ø£Ù…Ø³' },
            { id: 'week', label: language === 'en' ? 'Last 7 Days' : 'Ø¢Ø®Ø± 7 Ø£ÙŠØ§Ù…' },
            { id: 'month', label: language === 'en' ? 'This Month' : 'Ø§Ù„Ø´Ù‡Ø± Ø§Ù„Ø­Ø§Ù„ÙŠ' },
            { id: 'prevMonth', label: language === 'en' ? 'Last Month' : 'Ø§Ù„Ø´Ù‡Ø± Ø§Ù„Ø³Ø§Ø¨Ù‚' },
            { id: 'all', label: language === 'en' ? 'All Periods' : 'ÙƒÙ„ Ø§Ù„ÙØªØ±Ø§Øª' }
          ].map(p => (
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

      {/* 2.4 Financial Section Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { id: 'overview', label: 'Ø§Ù„Ù…Ù„Ø®Øµ Ø§Ù„Ù…Ø§Ù„ÙŠ' },
          { id: 'revenues', label: 'Ø§Ù„Ø¥ÙŠØ±Ø§Ø¯Ø§Øª ÙˆØ§Ù„ØªØ­ØµÙŠÙ„Ø§Øª' },
          { id: 'expenses', label: 'Ø§Ù„Ù…ØµØ±ÙˆÙØ§Øª' },
          { id: 'purchases', label: 'Ø§Ù„Ù…Ø´ØªØ±ÙŠØ§Øª ÙˆØ§Ù„Ù…Ø®Ø²ÙˆÙ†' },
          { id: 'lab', label: 'Ù…Ø§Ù„ÙŠØ© Ø§Ù„Ù…Ø¹Ù…Ù„' },
          { id: 'details', label: 'Ø§Ù„ØªÙ‚Ø§Ø±ÙŠØ± Ø§Ù„ØªÙØµÙŠÙ„ÙŠØ©' },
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
          <ExpensesTab slug={slug} branches={branches} />
        </div>
      )}

      {activeFinanceTab === 'purchases' && unifiedReport && (
        <div className="rounded-2xl border border-border bg-card p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-black text-foreground">Ø§Ù„Ù…Ø´ØªØ±ÙŠØ§Øª ÙˆØ§Ù„Ù…Ø®Ø²ÙˆÙ† Ø®Ù„Ø§Ù„ Ø§Ù„ÙØªØ±Ø©</h3>
            <div className="flex flex-wrap gap-2 text-xs font-bold">
              <span className="px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                Ù‚ÙŠÙ…Ø© Ø§Ù„Ù…Ø´ØªØ±ÙŠØ§Øª: {unifiedReport.summary.totalPurchasesValue.toLocaleString('ar-EG')} Ø¬.Ù…
              </span>
              <span className="px-3 py-1 rounded-lg bg-emerald-50 text-emerald-700">
                Ø§Ù„Ù…Ø¯ÙÙˆØ¹ Ù„Ù„Ù…ÙˆØ±Ø¯ÙŠÙ†: {unifiedReport.summary.paidToSuppliersTotal.toLocaleString('ar-EG')} Ø¬.Ù…
              </span>
              <span className="px-3 py-1 rounded-lg bg-amber-50 text-amber-700">
                Ù…ØªØ¨Ù‚ÙŠ Ù„Ù„Ù…ÙˆØ±Ø¯ÙŠÙ†: {unifiedReport.summary.supplierPayablesDue.toLocaleString('ar-EG')} Ø¬.Ù…
              </span>
              <span className="px-3 py-1 rounded-lg bg-sky-50 text-sky-700">
                Ù‚ÙŠÙ…Ø© Ø§Ù„Ù…Ø®Ø²ÙˆÙ† Ø§Ù„Ù…ØªØ¨Ù‚ÙŠ: {unifiedReport.summary.remainingInventoryValue.toLocaleString('ar-EG')} Ø¬.Ù…
              </span>
            </div>
          </div>
          {unifiedReport.details.purchases.length === 0 ? (
            <p className="text-xs text-muted-foreground">Ù„Ø§ ØªÙˆØ¬Ø¯ ÙÙˆØ§ØªÙŠØ± Ù…Ø´ØªØ±ÙŠØ§Øª ÙÙŠ Ù‡Ø°Ù‡ Ø§Ù„ÙØªØ±Ø©.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="bg-secondary/60 text-muted-foreground">
                  <tr>
                    <th className="p-2.5">Ø±Ù‚Ù… Ø§Ù„ÙØ§ØªÙˆØ±Ø©</th>
                    <th className="p-2.5">Ø§Ù„Ù…ÙˆØ±Ø¯</th>
                    <th className="p-2.5">Ø§Ù„Ø¥Ø¬Ù…Ø§Ù„ÙŠ</th>
                    <th className="p-2.5">Ø§Ù„Ù…Ø¯ÙÙˆØ¹</th>
                    <th className="p-2.5">Ø§Ù„Ù…ØªØ¨Ù‚ÙŠ</th>
                    <th className="p-2.5">Ø§Ù„Ø­Ø§Ù„Ø©</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {unifiedReport.details.purchases.map((p) => (
                    <tr key={p.id}>
                      <td className="p-2.5 font-mono font-bold">{p.invoiceNumber}</td>
                      <td className="p-2.5">{p.supplierName || 'â€”'}</td>
                      <td className="p-2.5 font-mono font-bold">{Number(p.totalAmount).toLocaleString('ar-EG')} Ø¬.Ù…</td>
                      <td className="p-2.5 font-mono text-emerald-600 font-bold">{Number(p.paidAmount).toLocaleString('ar-EG')} Ø¬.Ù…</td>
                      <td className="p-2.5 font-mono text-amber-600 font-bold">{Number(p.dueAmount).toLocaleString('ar-EG')} Ø¬.Ù…</td>
                      <td className="p-2.5">{p.paymentStatus === 'paid' ? 'Ù…Ø¯ÙÙˆØ¹Ø©' : p.paymentStatus === 'partial' ? 'Ø¬Ø²Ø¦ÙŠ' : 'Ø¢Ø¬Ù„'}</td>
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
          <h3 className="text-sm font-black text-foreground">Ù…Ø§Ù„ÙŠØ© Ø§Ù„Ù…Ø¹Ù…Ù„ ÙˆØ§Ù„ØªØ­Ø§Ù„ÙŠÙ„</h3>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200">
              <span className="text-muted-foreground block">Ø¥ÙŠØ±Ø§Ø¯Ø§Øª Ø§Ù„Ù…Ø¹Ù…Ù„</span>
              <strong className="text-base font-black text-teal-800">{unifiedReport.summary.labRevenue.toLocaleString('ar-EG')} Ø¬.Ù…</strong>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
              <span className="text-muted-foreground block">Ø§Ù„Ù…Ø­ØµÙ‘Ù„ Ø¨Ø§Ù„Ù…Ø¹Ù…Ù„</span>
              <strong className="text-base font-black text-emerald-700">{unifiedReport.summary.labCollected.toLocaleString('ar-EG')} Ø¬.Ù…</strong>
            </div>
            <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200">
              <span className="text-muted-foreground block">Ù…Ø¯ÙŠÙˆÙ†ÙŠØ§Øª Ø§Ù„Ù…Ø¹Ù…Ù„</span>
              <strong className="text-base font-black text-amber-700">{unifiedReport.summary.labDue.toLocaleString('ar-EG')} Ø¬.Ù…</strong>
            </div>
            <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-200">
              <span className="text-muted-foreground block">Ù…ØµØ±ÙˆÙØ§Øª Ø§Ù„Ù…Ø¹Ù…Ù„</span>
              <strong className="text-base font-black text-rose-700">{unifiedReport.departmentComparison.labExpenses.toLocaleString('ar-EG')} Ø¬.Ù…</strong>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-muted-foreground block">ØªÙƒÙ„ÙØ© Ø§Ù„Ù…Ø³ØªÙ„Ø²Ù…Ø§Øª Ø§Ù„Ù…Ø³ØªÙ‡Ù„ÙƒØ©</span>
              <strong className="text-base font-black text-slate-800">{unifiedReport.summary.inventoryConsumptionCost.toLocaleString('ar-EG')} Ø¬.Ù…</strong>
            </div>
          </div>
        </div>
      )}

      {activeFinanceTab === 'details' && unifiedReport && (
        <div className="rounded-2xl border border-border bg-card p-5 shadow-xs space-y-4">
          <h3 className="text-sm font-black text-foreground">Ø§Ù„ØªÙ‚Ø§Ø±ÙŠØ± Ø§Ù„ØªÙØµÙŠÙ„ÙŠØ© Ø­Ø³Ø¨ Ø§Ù„ØªØµÙ†ÙŠÙ ÙˆØ§Ù„ÙØ±ÙˆØ¹</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-2">
              <h4 className="font-black text-slate-700 dark:text-slate-200">ØªÙˆØ²ÙŠØ¹ Ø§Ù„Ù…ØµØ±ÙˆÙØ§Øª Ø­Ø³Ø¨ Ø§Ù„ØªØµÙ†ÙŠÙ</h4>
              {unifiedReport.expensesByCategory.length === 0 ? (
                <p className="text-muted-foreground">Ù„Ø§ ØªÙˆØ¬Ø¯ Ù…ØµØ±ÙˆÙØ§Øª ÙÙŠ Ø§Ù„ÙØªØ±Ø©.</p>
              ) : (
                unifiedReport.expensesByCategory.map((c) => (
                  <div key={c.category} className="flex items-center justify-between p-2.5 rounded-xl bg-secondary/50">
                    <span className="font-bold">{c.category} ({c.count})</span>
                    <span className="font-mono font-black">{c.amount.toLocaleString('ar-EG')} Ø¬.Ù… ({c.pct}%)</span>
                  </div>
                ))
              )}
            </div>
            <div className="space-y-2">
              <h4 className="font-black text-slate-700 dark:text-slate-200">Ù…Ù‚Ø§Ø±Ù†Ø© Ø§Ù„ÙØ±ÙˆØ¹</h4>
              {unifiedReport.branchComparison.map((b) => (
                <div key={b.branchId} className="flex items-center justify-between p-2.5 rounded-xl bg-secondary/50">
                  <span className="font-bold">{b.branchName}</span>
                  <span className="font-mono font-black">ØµØ§ÙÙŠ: {b.netCashFlow.toLocaleString('ar-EG')} Ø¬.Ù…</span>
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
              <span>Ù…Ù„Ø®Øµ Ø§Ù„ØªØ¯ÙÙ‚ Ø§Ù„Ù†Ù‚Ø¯ÙŠ ÙˆØ§Ù„Ù…ØµØ±ÙˆÙØ§Øª Ø§Ù„Ø´Ø§Ù…Ù„ (Ø§Ù„Ø¹ÙŠØ§Ø¯Ø© + Ø§Ù„Ù…Ø¹Ù…Ù„ + Ø§Ù„Ù…Ø´ØªØ±ÙŠØ§Øª)</span>
            </h3>
            {erpSummary.accountingProfit !== null && (
              <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 font-black text-xs px-3 py-1">
                Ø§Ù„Ø±Ø¨Ø­ Ø§Ù„ØªØ´ØºÙŠÙ„ÙŠ: {Number(erpSummary.accountingProfit).toLocaleString('ar-EG')} Ø¬.Ù…
              </Badge>
            )}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
            <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900 p-3">
              <span className="text-muted-foreground font-bold block">Ø¥Ø¬Ù…Ø§Ù„ÙŠ Ø§Ù„Ù…Ù‚Ø¨ÙˆØ¶Ø§Øª</span>
              <span className="text-lg font-black text-emerald-700 dark:text-emerald-300 font-mono">
                {Number(erpSummary.totalRevenueCollected || 0).toLocaleString('ar-EG')} Ø¬.Ù…
              </span>
              {erpSummary.labCollected > 0 && (
                <span className="text-[10px] text-emerald-600 block mt-0.5">
                  Ù…Ù†Ù‡Ø§ Ù…Ø¹Ù…Ù„: {Number(erpSummary.labCollected).toLocaleString('ar-EG')} Ø¬.Ù…
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setActiveFinanceTab('expenses')}
              className="text-right rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900 p-3 hover:border-amber-500 transition cursor-pointer"
            >
              <span className="text-muted-foreground font-bold block">Ø§Ù„Ù…ØµØ±ÙˆÙØ§Øª Ø§Ù„ØªØ´ØºÙŠÙ„ÙŠØ© (Ø§Ø¶ØºØ· Ù„Ù„ØªÙØ§ØµÙŠÙ„)</span>
              <span className="text-lg font-black text-amber-700 dark:text-amber-300 font-mono">
                {Number(erpSummary.manualExpensesTotal || 0).toLocaleString('ar-EG')} Ø¬.Ù…
              </span>
              <span className="text-[10px] text-amber-600 block mt-0.5">
                {unifiedReport?.summary.activeExpensesCount || 0} Ø¹Ù…Ù„ÙŠØ© Ù…Ø³Ø¬Ù„Ø©
              </span>
            </button>
            <div className="rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900 p-3">
              <span className="text-muted-foreground font-bold block">Ø¥Ø¬Ù…Ø§Ù„ÙŠ Ø§Ù„Ù…Ø¯ÙÙˆØ¹Ø§Øª Ø§Ù„Ø®Ø§Ø±Ø¬Ø©</span>
              <span className="text-lg font-black text-rose-700 dark:text-rose-300 font-mono">
                {Number(erpSummary.totalCashOutflows || 0).toLocaleString('ar-EG')} Ø¬.Ù…
              </span>
              <span className="text-[10px] text-rose-600 block mt-0.5">
                Ù…Ø´ØªØ±ÙŠØ§Øª Ù…Ø¯ÙÙˆØ¹Ø©: {Number(erpSummary.paidPurchasesOutflow || 0).toLocaleString('ar-EG')} Ø¬.Ù…
              </span>
            </div>
            <div className="rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/70 dark:border-sky-900 p-3">
              <span className="text-muted-foreground font-bold block">ØµØ§ÙÙŠ Ø§Ù„Ø­Ø±ÙƒØ© Ø§Ù„Ù†Ù‚Ø¯ÙŠØ©</span>
              <span className={`text-lg font-black font-mono ${erpSummary.netCashFlow >= 0 ? 'text-sky-700 dark:text-sky-300' : 'text-rose-600'}`}>
                {Number(erpSummary.netCashFlow || 0).toLocaleString('ar-EG')} Ø¬.Ù…
              </span>
              <span className="text-[10px] text-muted-foreground block mt-0.5">Ø§Ù„Ù…Ù‚Ø¨ÙˆØ¶Ø§Øª âˆ’ Ø§Ù„Ù…Ø±ØªØ¬Ø¹Ø§Øª âˆ’ Ø§Ù„Ù…Ø¯ÙÙˆØ¹Ø§Øª</span>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-3">
              <span className="text-muted-foreground font-bold block">Ø§Ù„Ù…Ø±ØªØ¬Ø¹Ø§Øª / Ø§Ù„Ø§Ø³ØªÙ‡Ù„Ø§Ùƒ</span>
              <span className="text-lg font-black text-slate-800 dark:text-slate-200 font-mono">
                {Number(unifiedReport?.summary.totalRefunded || 0).toLocaleString('ar-EG')} Ø¬.Ù…
              </span>
              <span className="text-[10px] text-muted-foreground block mt-0.5">
                Ø§Ø³ØªÙ‡Ù„Ø§Ùƒ Ù…Ø¹Ù…Ù„: {Number(erpSummary.inventoryConsumptionCost || 0).toLocaleString('ar-EG')} Ø¬.Ù…
              </span>
            </div>
          </div>
          {erpSummary.accountingProfitNote && (
            <p className="text-[11px] text-muted-foreground">{erpSummary.accountingProfitNote}</p>
          )}
        </div>
      )}

      {/* 3. KPI 5 Summary Cards (Neon-Ringed Glass Cards) */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {/* Card 1: Total Revenue */}
        <div className="ios-glass-card p-5 border border-primary/25 rounded-3xl shadow-sm hover:border-primary/50 hover:-translate-y-1 transition-all duration-300 relative overflow-hidden group">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-muted-foreground">{t('total_sales', 'Ø¥Ø¬Ù…Ø§Ù„ÙŠ Ø§Ù„Ù…Ø¨ÙŠØ¹Ø§Øª')}</p>
            <div className="w-8 h-8 rounded-xl bg-primary/15 text-primary flex items-center justify-center">
              <Banknote className="w-4 h-4" />
            </div>
          </div>
          <h3 className="text-2xl font-black text-foreground mt-2 font-mono">
            {totals.revenue.toLocaleString()} <span className="text-xs font-bold text-muted-foreground">{t('currency_egp', 'Ø¬.Ù…')}</span>
          </h3>
          <span className="text-[11px] font-bold text-primary mt-1 inline-block">{t('total_value', 'Ø§Ù„Ù‚ÙŠÙ…Ø© Ø§Ù„Ø¥Ø¬Ù…Ø§Ù„ÙŠØ©')}</span>
        </div>

        {/* Card 2: Operations Count */}
        <div className="ios-glass-card p-5 border border-cyan-500/25 rounded-3xl shadow-sm hover:border-cyan-500/50 hover:-translate-y-1 transition-all duration-300 relative overflow-hidden group">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-muted-foreground">{t('operations_count', 'Ø¹Ø¯Ø¯ Ø§Ù„Ø¹Ù…Ù„ÙŠØ§Øª')}</p>
            <div className="w-8 h-8 rounded-xl bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <h3 className="text-2xl font-black text-cyan-600 dark:text-cyan-400 mt-2 font-mono">{totals.patients}</h3>
          <span className="text-[11px] font-bold text-muted-foreground mt-1 inline-block">{t('registered_visit', 'Ø²ÙŠØ§Ø±Ø© Ù…Ø³Ø¬Ù„Ø©')}</span>
        </div>

        {/* Card 3: Collected */}
        <div className="ios-glass-card p-5 border border-emerald-500/25 rounded-3xl shadow-sm hover:border-emerald-500/50 hover:-translate-y-1 transition-all duration-300 relative overflow-hidden group">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-muted-foreground">{t('collected', 'ØªÙ… Ø§Ù„ØªØ­ØµÙŠÙ„')}</p>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <h3 className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-2 font-mono">
            {totals.collected.toLocaleString()} <span className="text-xs font-bold text-muted-foreground">{t('currency_egp', 'Ø¬.Ù…')}</span>
          </h3>
          <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 mt-1 inline-block">{t('received_amounts', 'Ù…Ø¨Ø§Ù„Øº Ù…Ø³ØªÙ„Ù…Ø©')}</span>
        </div>

        {/* Card 4: Due */}
        <div className="ios-glass-card p-5 border border-rose-500/25 rounded-3xl shadow-sm hover:border-rose-500/50 hover:-translate-y-1 transition-all duration-300 relative overflow-hidden group">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-muted-foreground">{t('due_or_deferred', 'Ù…Ø³ØªØ­Ù‚ / Ø¢Ø¬Ù„')}</p>
            <div className="w-8 h-8 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <CreditCard className="w-4 h-4" />
            </div>
          </div>
          <h3 className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-2 font-mono">
            {totals.due.toLocaleString()} <span className="text-xs font-bold text-muted-foreground">{t('currency_egp', 'Ø¬.Ù…')}</span>
          </h3>
          <span className="text-[11px] font-bold text-rose-500 mt-1 inline-block">{t('due_amounts', 'Ø¨Ø§Ù†ØªØ¸Ø§Ø± Ø§Ù„ØªØ­ØµÙŠÙ„')}</span>
        </div>

        {/* Card 5: Discounts */}
        <div className="ios-glass-card p-5 col-span-2 lg:col-span-1 border border-amber-500/25 rounded-3xl shadow-sm hover:border-amber-500/50 hover:-translate-y-1 transition-all duration-300 relative overflow-hidden group">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-muted-foreground">{t('total_discounts', 'Ø¥Ø¬Ù…Ø§Ù„ÙŠ Ø§Ù„Ø®ØµÙˆÙ…Ø§Øª')}</p>
            <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <Percent className="w-4 h-4" />
            </div>
          </div>
          <h3 className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-2 font-mono">
            {totals.discounts.toLocaleString()} <span className="text-xs font-bold text-muted-foreground">{t('currency_egp', 'Ø¬.Ù…')}</span>
          </h3>
          <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 mt-1 inline-block">{language === 'en' ? 'Discounts Granted' : 'Ø®ØµÙˆÙ…Ø§Øª Ù…Ù…Ù†ÙˆØ­Ø©'}</span>
        </div>
      </div>

      {/* 4. VISUAL CHARTS & BREAKDOWNS (Deep Space Navy Glassmorphic Theme) */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        
        {/* Daily / Weekly Revenue Area Curve Chart (7 cols - Matches Bottom-Right Wireframe) */}
        <div className="lg:col-span-7 ios-glass-card p-6 space-y-4 border border-border/80 rounded-3xl shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/80">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-primary/15 text-primary flex items-center justify-center">
                <BarChart3 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-black text-sm text-foreground flex items-center gap-2">
                  {t('daily_breakdown', 'Ù…Ù†Ø­Ù†Ù‰ Ø§Ù„Ø¥ÙŠØ±Ø§Ø¯Ø§Øª ÙˆØ§Ù„ØªØ­ØµÙŠÙ„')}
                </h3>
                <p className="text-[10px] text-muted-foreground">
                  {chartViewMode === 'weekly' 
                    ? (language === 'en' ? 'Weekly distribution (Sat - Fri)' : 'ØªÙˆØ²ÙŠØ¹ Ø£ÙŠØ§Ù… Ø§Ù„Ø£Ø³Ø¨ÙˆØ¹ (Ø§Ù„Ø³Ø¨Øª - Ø§Ù„Ø¬Ù…Ø¹Ø©)')
                    : (language === 'en' ? 'Daily chronological trajectory' : 'Ø§Ù„Ù…Ø³Ø§Ø± Ø§Ù„Ø²Ù…Ù†ÙŠ Ø§Ù„ÙŠÙˆÙ…ÙŠ Ø¨Ø§Ù„ØªØ§Ø±ÙŠØ®')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Peak Day Badge */}
              {chartStats.peakDay && (
                <span className="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border border-cyan-500/20 flex items-center gap-1 shadow-xs">
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  {language === 'en' ? 'Peak:' : 'Ø£Ø¹Ù„Ù‰ ÙŠÙˆÙ…:'} {chartStats.peakDay.day} ({chartStats.peakDay.val.toLocaleString()} {t('currency_egp', 'Ø¬.Ù…')})
                </span>
              )}

              {/* Average Badge */}
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-primary/10 text-primary border border-primary/20 shadow-xs">
                {language === 'en' ? 'Daily Avg:' : `${chartStats.avgLabel}:`} {chartStats.average.toLocaleString()} {t('currency_egp', 'Ø¬.Ù…')}
              </span>

              {/* View Mode Toggle */}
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
                  {language === 'en' ? 'Weekly' : 'Ø£Ø³Ø¨ÙˆØ¹ÙŠ'}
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
                  {language === 'en' ? 'Timeline' : 'Ø²Ù…Ù†ÙŠ'}
                </button>
              </div>

              {/* Metric Toggle */}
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
                  {language === 'en' ? 'Collected' : 'Ø§Ù„Ù…Ø­ØµÙ„'}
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
                  {language === 'en' ? 'Sales' : 'Ø§Ù„Ù…Ø¨ÙŠØ¹Ø§Øª'}
                </button>
              </div>
            </div>
          </div>

          {/* Error Banner when Loading/Permissions Fail */}
          {loadError && (
            <div className="p-4 my-2 rounded-2xl bg-destructive/10 border border-destructive/20 text-destructive text-center flex items-center justify-between gap-2">
              <span className="text-xs font-bold">{loadError}</span>
              <button
                type="button"
                onClick={() => generateReport()}
                className="px-3 py-1 bg-destructive text-white rounded-lg text-xs font-bold hover:bg-destructive/90 transition-all cursor-pointer"
              >
                Ø¥Ø¹Ø§Ø¯Ø© Ø§Ù„Ù…Ø­Ø§ÙˆÙ„Ø©
              </button>
            </div>
          )}

          {/* Glowing SVG Area Curve */}
          <div className="relative w-full h-64 pt-2">
            {(() => {
              const count = activeChartData.length || 7
              const maxVal = Math.max(...activeChartData.map(d => d.val || 0), 100)
              const width = 700
              const height = 190
              const paddingY = 28
              const chartH = height - paddingY * 2
              const colW = width / (count || 1)

              const points = activeChartData.map((d, i) => {
                // In RTL, column 0 (e.g. Saturday) is placed on the far right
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
                  {/* Floating Tooltip when hovering a node */}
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
                          {(hoveredNode.val || 0).toLocaleString()} <span className="text-[10px] font-bold text-slate-300">Ø¬.Ù…</span>
                        </div>
                        <div className="text-[10px] text-slate-300 mt-0.5 flex items-center justify-center gap-1.5 font-bold">
                          <span>{hoveredNode.count || 0} ÙƒØ´Ù</span>
                          <span>â€¢</span>
                          <span>Ù…Ø­ØµÙ„: {(hoveredNode.collected || 0).toLocaleString()} Ø¬.Ù…</span>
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

                    {/* Dotted Horizontal Currency Grid lines */}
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
                            {gridVal.toLocaleString()} {t('currency_egp', 'Ø¬.Ù…')}
                          </text>
                        </g>
                      )
                    })}

                    {/* Vertical Guide Line on Hover */}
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

                    {/* Area Fill */}
                    {areaD && (
                      <path d={areaD} fill="url(#financeAreaGradient)" />
                    )}

                    {/* Stroke Spline */}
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

                    {/* Point Nodes */}
                    {points.map((p, idx) => {
                      const isHovered = hoveredNode?.index === p.index
                      return (
                        <g
                          key={idx}
                          className="cursor-pointer"
                          onMouseEnter={() => setHoveredNode(p)}
                          onMouseLeave={() => setHoveredNode(null)}
                        >
                          {/* Transparent hit area */}
                          <circle cx={p.x} cy={p.y} r="18" className="fill-transparent" />
                          
                          {/* Hover ring */}
                          {isHovered && (
                            <circle
                              cx={p.x}
                              cy={p.y}
                              r="12"
                              className="fill-cyan-400/25 animate-ping"
                            />
                          )}

                          {/* Point core */}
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

                  {/* Dynamic Day / Date Columns Row */}
                  <div className="flex items-center justify-between px-1 pt-3 border-t border-border/60 gap-1.5 overflow-x-auto">
                    {activeChartData.map((item, i) => {
                      const isHovered = hoveredNode?.index === i
                      return (
                        <div
                          key={i}
                          onMouseEnter={() => {
                            const pt = points.find(p => p.index === i)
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
                            {item.count ? `${item.count} ÙƒØ´Ù` : '-'}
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

        {/* Services & Payment Breakdowns (5 cols) */}
        <div className="lg:col-span-5 space-y-6">
          
          {/* Card: Payment Methods Breakdown */}
          <div className="ios-glass-card p-5 space-y-3 border border-border/80 rounded-3xl shadow-sm">
            <div className="flex items-center justify-between pb-2 border-b border-border/80">
              <h3 className="font-black text-xs text-foreground">{t('payment_methods_distribution', 'Ø·Ø±Ù‚ Ø§Ù„Ø¯ÙØ¹ ÙˆØ§Ù„ØªØ­ØµÙŠÙ„')}</h3>
              <span className="text-[10px] font-bold text-muted-foreground">{language === 'en' ? 'Amount & Percentage' : 'Ø§Ù„Ù…Ø¨Ù„Øº ÙˆØ§Ù„Ù†Ø³Ø¨Ø©'}</span>
            </div>

            <div className="space-y-3 pt-1">
              {paymentsData.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-4">{language === 'en' ? 'No data available' : 'Ù„Ø§ ØªÙˆØ¬Ø¯ Ø¨ÙŠØ§Ù†Ø§Øª ÙƒØ§ÙÙŠØ©'}</p>
              ) : paymentsData.map((p, idx) => (
                <div key={idx} className="space-y-1">
                  <div className="flex justify-between text-xs font-bold text-foreground">
                    <span>{tDynamic(p.name)}</span>
                    <span className="text-muted-foreground font-mono">
                      {p.amount?.toLocaleString()} {t('currency_egp', 'Ø¬.Ù…')} ({p.pct}%)
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-secondary/80 overflow-hidden p-0.5">
                    <div style={{ width: `${Math.max(p.pct, 4)}%` }} className={`h-full ${p.color || 'bg-primary'} rounded-full shadow-xs`}></div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Card: Most Requested Services */}
          <div className="ios-glass-card p-5 space-y-3 border border-border/80 rounded-3xl shadow-sm">
            <div className="flex items-center justify-between pb-2 border-b border-border/80">
              <h3 className="font-black text-xs text-foreground">{t('services_distribution', 'Ø§Ù„Ø®Ø¯Ù…Ø§Øª Ø§Ù„Ø£ÙƒØ«Ø± Ø·Ù„Ø¨Ø§Ù‹')}</h3>
              <span className="text-[10px] font-bold text-muted-foreground">{language === 'en' ? 'Percentage' : 'Ø§Ù„Ù†Ø³Ø¨Ø© Ø§Ù„Ù…Ø¦ÙˆÙŠØ©'}</span>
            </div>

            <div className="space-y-2.5 pt-1">
              {servicesData.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-4">{language === 'en' ? 'No data available' : 'Ù„Ø§ ØªÙˆØ¬Ø¯ Ø¨ÙŠØ§Ù†Ø§Øª ÙƒØ§ÙÙŠØ©'}</p>
              ) : servicesData.map((s, idx) => (
                <div key={idx} className="space-y-1">
                  <div className="flex justify-between text-xs font-bold text-foreground">
                    <span>{tDynamic(s.name)}</span>
                    <span className="text-primary font-black font-mono">{s.pct}%</span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-secondary/80 overflow-hidden p-0.5">
                    <div style={{ width: `${Math.max(s.pct, 4)}%` }} className={`h-full ${s.color || 'bg-cyan-500'} rounded-full shadow-xs`}></div>
                  </div>
                </div>
              ))}
            </div>
          </div>

        </div>

      </div>

      {/* 5. BRANCHES COMPARISON TABLE (When multiple branches exist) */}
      {branchBreakdown.length > 0 && (
        <div className="ios-glass-card overflow-hidden border border-border/80 rounded-3xl shadow-sm">
          <div className="p-5 border-b border-border/80 flex items-center justify-between bg-secondary/30 backdrop-blur-sm">
            <div className="flex items-center gap-2.5">
              <Building2 className="w-5 h-5 text-primary" />
              <div>
                <h3 className="font-black text-base text-foreground">{t('branches_performance', 'Ù…Ù‚Ø§Ø±Ù†Ø© Ø£Ø¯Ø§Ø¡ Ø§Ù„ÙØ±ÙˆØ¹')}</h3>
                <p className="text-xs text-muted-foreground">{language === 'en' ? 'Distribution of bookings, revenues, and collections across clinic branches' : 'ØªÙˆØ²ÙŠØ¹ Ø§Ù„Ø­Ø¬ÙˆØ²Ø§Øª ÙˆØ§Ù„Ø¥ÙŠØ±Ø§Ø¯Ø§Øª ÙˆØ§Ù„Ù…ØªØ­ØµÙ„Ø§Øª Ø¨ÙŠÙ† ÙØ±ÙˆØ¹ Ø§Ù„Ø¹ÙŠØ§Ø¯Ø©'}</p>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className={`w-full ${isRtl ? 'text-right' : 'text-left'} text-xs`}>
              <thead className="bg-secondary/40 border-b border-border/80 text-muted-foreground font-bold select-none">
                <tr>
                  <th className="py-3 px-4">{t('branch_name', 'Ø§Ø³Ù… Ø§Ù„ÙØ±Ø¹')}</th>
                  <th className="py-3 px-4 text-center">{t('operations_count', 'Ø¹Ø¯Ø¯ Ø§Ù„Ø­Ø¬ÙˆØ²Ø§Øª')}</th>
                  <th className="py-3 px-4">{t('total_sales', 'Ø¥Ø¬Ù…Ø§Ù„ÙŠ Ø§Ù„Ù…Ø¨ÙŠØ¹Ø§Øª')}</th>
                  <th className="py-3 px-4">{t('collected', 'Ø§Ù„Ù…Ø­ØµÙ„')}</th>
                  <th className="py-3 px-4">{t('due_amounts', 'Ø§Ù„Ù…Ø³ØªØ­Ù‚')}</th>
                  <th className="py-3 px-4 text-center">{language === 'en' ? 'Collection Rate' : 'Ù†Ø³Ø¨Ø© Ø§Ù„ØªØ­ØµÙŠÙ„'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {branchBreakdown.map((b, idx) => {
                  const pct = b.revenue > 0 ? Math.round((b.collected / b.revenue) * 100) : 0
                  return (
                    <tr key={idx} className="hover:bg-secondary/30 transition-colors">
                      <td className="py-3.5 px-4 font-bold text-foreground">{tDynamic(b.name)}</td>
                      <td className="py-3.5 px-4 text-center font-bold text-foreground font-mono">{b.bookingsCount}</td>
                      <td className="py-3.5 px-4 font-black text-foreground font-mono">{b.revenue.toLocaleString()} {t('currency_egp', 'Ø¬.Ù…')}</td>
                      <td className="py-3.5 px-4 font-bold text-emerald-600 dark:text-emerald-400 font-mono">{b.collected.toLocaleString()} {t('currency_egp', 'Ø¬.Ù…')}</td>
                      <td className="py-3.5 px-4 font-bold text-rose-600 dark:text-rose-400 font-mono">{b.due.toLocaleString()} {t('currency_egp', 'Ø¬.Ù…')}</td>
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
