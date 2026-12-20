import { NextRequest, NextResponse } from 'next/server'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'
import { FirestoreQuotaError, queryAllDocumentsByField } from '@/lib/server/firebase-rest'
import {
  listExpensesServer,
  listInventoryItemsServer,
  listLabOrdersServer,
  listPurchasesServer,
} from '@/lib/server/erp-store'
import {
  buildUnifiedFinancialReport,
  getPreviousPeriodRange,
  matchesBranchFilter,
  resolveAppointmentFinancials,
  toCairoYmd,
} from '@/lib/financial-reporting'
import { normalizePatientPrivacySettings, redactPatientForStaff } from '@/lib/clinic-erp'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params
    const staff = await getCurrentClinicStaff(req, slug)
    if (!staff) {
      return NextResponse.json({ error: 'غير مصرح بالوصول — يرجى تسجيل الدخول' }, { status: 401, headers: noStore })
    }

    if (!isClinicFeatureEnabled(staff.clinic, 'finance')) {
      return NextResponse.json({ error: 'النظام المالي غير مفعل لهذه العيادة' }, { status: 403, headers: noStore })
    }

    // Enforce assistant financial permission on the backend
    if (staff.user.role === 'assistant') {
      const perms = Array.isArray(staff.clinic?.assistantPermissions)
        ? staff.clinic.assistantPermissions
        : []
      if (!perms.includes('finance') && !perms.includes('accounts')) {
        return NextResponse.json({ error: 'غير مصرح للمساعد بالاطلاع على التقارير المالية' }, { status: 403, headers: noStore })
      }
    }

    const { searchParams } = new URL(req.url)
    const fromDate = searchParams.get('from')
    const toDate = searchParams.get('to')
    const requestedBranchId = searchParams.get('branchId') || 'all'
    // Lock assistant to assigned branch if configured
    const branchId =
      (staff.user.role === 'assistant' || staff.user.role === 'lab') && staff.user.branchId
        ? String(staff.user.branchId)
        : requestedBranchId

    // Fail loudly if any financial collection cannot be read so partial data is never presented as complete
    const [appts1, appts2, expenses, purchases, inventoryItems, labOrders] = await Promise.all([
      queryAllDocumentsByField('appointments', 'clinic_id', staff.clinicId),
      queryAllDocumentsByField('appointments', 'clinicId', staff.clinicId),
      listExpensesServer(staff.clinicId),
      listPurchasesServer(staff.clinicId),
      listInventoryItemsServer(staff.clinicId),
      listLabOrdersServer(staff.clinicId),
    ])

    const apptMap = new Map<string, any>()
    for (const a of appts1) if (a?.id) apptMap.set(a.id, a)
    for (const a of appts2) if (a?.id) apptMap.set(a.id, a)
    const appointments = Array.from(apptMap.values())

    const branches = Array.isArray(staff.clinic?.branches) ? staff.clinic.branches : []
    const report = buildUnifiedFinancialReport({
      appointments,
      expenses,
      purchases,
      inventoryItems,
      labOrders,
      branches,
      fromDate,
      toDate,
      branchId,
    })

    // Same-length period right before this one, so every KPI can show its change.
    const previousRange = getPreviousPeriodRange(report.period.from, report.period.to)
    const previousReport = previousRange
      ? buildUnifiedFinancialReport({
          appointments,
          expenses,
          purchases,
          inventoryItems,
          labOrders,
          branches,
          fromDate: previousRange.from,
          toDate: previousRange.to,
          branchId,
        })
      : null
    const previous = previousReport
      ? { period: previousReport.period, summary: previousReport.summary, insights: previousReport.insights }
      : null

    const privacy = normalizePatientPrivacySettings(staff.clinic?.patientPrivacy)
    const periodAppointments = appointments
      .filter((a: any) => {
        if (!a || a.status === 'cancelled' || a.status === 'rejected' || a.financeRemoved === true) return false
        const ymd = toCairoYmd(a.date || a.createdAt)
        if (!ymd) return false
        if (report.period.from && ymd < report.period.from) return false
        if (report.period.to && ymd > report.period.to) return false
        if (!matchesBranchFilter(a.branchId || a.branch_id, branchId)) return false
        return true
      })
      .map((a: any) => {
        const redacted = redactPatientForStaff(a, staff.user.role, privacy)
        return {
          ...redacted,
          financials: resolveAppointmentFinancials(a),
        }
      })
      .sort((a: any, b: any) =>
        String(b.date || b.createdAt || '').localeCompare(String(a.date || a.createdAt || '')),
      )

    // Return unified report + backward-compatible summary shape
    return NextResponse.json(
      {
        success: true,
        clinicId: staff.clinicId,
        period: report.period,
        summary: {
          ...report.summary,
          collected: report.summary.clinicCollected,
          due: report.summary.clinicDue,
          cash: report.payments.find((p) => p.id === 'cash')?.amount || 0,
          instapay: report.payments.find((p) => p.id === 'instapay')?.amount || 0,
          wallet: report.payments.find((p) => p.id === 'wallet')?.amount || 0,
          services: report.services,
          payments: report.payments,
          weekly: report.weekly,
          timeline: report.timeline,
          erpSummary: {
            totalRevenueCollected: report.summary.totalCollected,
            clinicCollected: report.summary.clinicCollected,
            labCollected: report.summary.labCollected,
            totalBilled: report.summary.totalRevenue,
            totalDue: report.summary.receivablesDue,
            totalCashOutflows: report.summary.totalCashOutflows,
            manualExpensesTotal: report.summary.operatingExpensesTotal,
            paidPurchasesOutflow: report.summary.paidToSuppliersTotal,
            labExpensesOutflow: report.departmentComparison.labExpenses,
            netCashFlow: report.summary.netCashFlow,
            inventoryConsumptionCost: report.summary.inventoryConsumptionCost,
            accountingProfit: report.summary.operatingProfit,
            hasReliableCostRules: report.summary.hasReliableCostRules,
            accountingProfitNote: report.summary.operatingProfitNote,
          },
        },
        report,
        previous,
        appointments: periodAppointments,
      },
      { headers: noStore },
    )
  } catch (err: any) {
    console.error('Finance API error:', err?.message || err)
    const status = err instanceof FirestoreQuotaError ? 503 : 500
    const error =
      status === 503
        ? 'قاعدة البيانات مزدحمة مؤقتاً — يرجى المحاولة بعد لحظات'
        : 'تعذر تحميل البيانات المالية بالكامل'
    return NextResponse.json({ error }, { status, headers: noStore })
  }
}
