import { NextRequest, NextResponse } from 'next/server'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { sameOriginMutation } from '@/lib/server/push-access'
import { isClinicFeatureEnabled } from '@/lib/featurePermissions'
import { createDocument, queryDocumentsByField, readDocument, writeDocument } from '@/lib/server/firebase-rest'
import {
  normalizePatientPrivacySettings,
  redactPatientForStaff,
  type LabOrder,
  type LabTestDefinition,
} from '@/lib/clinic-erp'
import {
  createLabOrderServer,
  getCairoTimestampParts,
  transitionLabOrderServer,
} from '@/lib/server/erp-store'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params
  const staff = await getCurrentClinicStaff(req, slug)
  if (!staff) return NextResponse.json({ error: 'غير مصرح' }, { status: 401, headers: noStore })

  const labEnabled = isClinicFeatureEnabled(staff.clinic, 'lab')
  const { searchParams } = new URL(req.url)
  const historyOnly = searchParams.get('historyOnly') === '1'

  if (!labEnabled && !historyOnly) {
    return NextResponse.json(
      { error: 'نظام المعمل غير مفعل لهذه العيادة', labDisabled: true },
      { status: 403, headers: noStore },
    )
  }

  const [tests, orders, results] = await Promise.all([
    queryDocumentsByField('clinic_lab_tests', 'clinicId', staff.clinicId, 300).catch(() => []),
    queryDocumentsByField('clinic_lab_orders', 'clinicId', staff.clinicId, 400).catch(() => []),
    queryDocumentsByField('clinic_lab_results', 'clinicId', staff.clinicId, 400).catch(() => []),
  ])

  const privacy = normalizePatientPrivacySettings(staff.clinic?.patientPrivacy)
  const safeOrders = (orders as LabOrder[])
    .map((o) => redactPatientForStaff(o, staff.user.role, privacy))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))

  const today = getCairoTimestampParts().dateYmd
  const todayOrders = safeOrders.filter((o) => o.orderDate === today)

  const summary = {
    todayCount: todayOrders.length,
    waitingCount: todayOrders.filter((o) => o.status === 'requested' || o.status === 'awaiting_sample').length,
    inProgressCount: todayOrders.filter((o) => o.status === 'sample_collected' || o.status === 'in_analysis').length,
    readyCount: todayOrders.filter((o) => o.status === 'ready_for_review' || o.status === 'approved').length,
    completedCount: todayOrders.filter((o) => o.status === 'delivered').length,
    collectedRevenue: safeOrders.reduce((acc, o) => acc + (Number(o.paidAmount) || 0), 0),
    dueRevenue: safeOrders.reduce((acc, o) => acc + (Number(o.dueAmount) || 0), 0),
    suppliesCostTotal: safeOrders.reduce((acc, o) => acc + (Number(o.suppliesConsumptionCost) || 0), 0),
  }

  return NextResponse.json(
    {
      success: true,
      labEnabled,
      tests: tests as LabTestDefinition[],
      orders: safeOrders,
      results,
      summary,
    },
    { headers: noStore },
  )
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  if (!sameOriginMutation(req)) {
    return NextResponse.json({ error: 'طلب غير مصرح' }, { status: 403, headers: noStore })
  }

  const { slug } = await context.params
  const staff = await getCurrentClinicStaff(req, slug)
  if (!staff) return NextResponse.json({ error: 'غير مصرح' }, { status: 401, headers: noStore })

  if (!isClinicFeatureEnabled(staff.clinic, 'lab')) {
    return NextResponse.json({ error: 'نظام المعمل معطل من مالك المنصة' }, { status: 403, headers: noStore })
  }

  const body = await req.json().catch(() => ({}))
  const action = String(body?.action || '')
  const actor = String(staff.user.email || staff.user.username || staff.user.role)
  const nowIso = new Date().toISOString()

  try {
    if (action === 'upsert_test') {
      const name = String(body.name || '').trim()
      if (!name) return NextResponse.json({ error: 'اسم التحليل مطلوب' }, { status: 400, headers: noStore })
      const payload = {
        clinicId: staff.clinicId,
        name,
        code: String(body.code || `T-${Date.now().toString().slice(-4)}`).trim(),
        sampleType: String(body.sampleType || 'دم').trim(),
        price: Number(body.price || 0),
        expectedDuration: String(body.expectedDuration || '24 ساعة').trim(),
        prepInstructions: String(body.prepInstructions || '').trim(),
        requiresFasting: Boolean(body.requiresFasting),
        supplies: Array.isArray(body.supplies) ? body.supplies : [],
        isActive: body.isActive !== false,
        updatedAt: nowIso,
      }
      if (body.testId) {
        await writeDocument(`clinic_lab_tests/${body.testId}`, payload, true)
        return NextResponse.json({ success: true, id: body.testId }, { headers: noStore })
      }
      const id = await createDocument('clinic_lab_tests', { ...payload, createdAt: nowIso })
      return NextResponse.json({ success: true, id }, { headers: noStore })
    }

    if (action === 'create_order') {
      const order = await createLabOrderServer({
        clinicId: staff.clinicId,
        branchId: body.branchId || 'main',
        branchName: body.branchName || '',
        patientId: body.patientId,
        patientName: body.patientName,
        patientPhone: body.patientPhone,
        appointmentId: body.appointmentId,
        prescriptionId: body.prescriptionId,
        tests: body.tests || [],
        paymentStatus: body.paymentStatus || 'unpaid',
        paidAmount: body.paidAmount,
        paymentMethod: body.paymentMethod || 'cash',
        requestedBy: actor,
        orderDate: body.orderDate,
        assignLabQueue: body.assignLabQueue !== false,
      })
      return NextResponse.json({ success: true, order }, { headers: noStore })
    }

    if (action === 'transition_order') {
      const res = await transitionLabOrderServer({
        clinicId: staff.clinicId,
        orderId: String(body.orderId || ''),
        toStatus: body.toStatus,
        actor,
        actorRole: String(staff.user.role),
        notes: body.notes,
      })
      if (res.blockedReason) {
        return NextResponse.json({ error: res.blockedReason, blocked: true }, { status: 409, headers: noStore })
      }
      return NextResponse.json({ success: true, order: res.order }, { headers: noStore })
    }

    if (action === 'collect_payment') {
      const orderId = String(body.orderId || '').trim()
      const order = await readDocument(`clinic_lab_orders/${orderId}`)
      if (!order || order.clinicId !== staff.clinicId) {
        return NextResponse.json({ error: 'طلب التحليل غير موجود' }, { status: 404, headers: noStore })
      }
      const total = Number(order.totalPrice || 0)
      const amount = Number(body.amount ?? total)
      const isRefund = body.refund === true
      const nextPaid = isRefund ? 0 : Math.min(total, Number(order.paidAmount || 0) + Math.max(0, amount))
      const nextDue = Math.max(0, Number((total - nextPaid).toFixed(2)))
      const nextStatus = isRefund ? 'refunded' : nextDue === 0 ? 'paid' : nextPaid > 0 ? 'partial' : 'unpaid'

      await writeDocument(
        `clinic_lab_orders/${orderId}`,
        {
          paidAmount: nextPaid,
          dueAmount: nextDue,
          paymentStatus: nextStatus,
          paymentMethod: body.paymentMethod || order.paymentMethod || 'cash',
          updatedAt: nowIso,
        },
        true,
      )
      return NextResponse.json({ success: true, paidAmount: nextPaid, dueAmount: nextDue, paymentStatus: nextStatus }, { headers: noStore })
    }

    if (action === 'save_result') {
      const orderId = String(body.orderId || '').trim()
      const order = (await readDocument(`clinic_lab_orders/${orderId}`)) as LabOrder | null
      if (!order || order.clinicId !== staff.clinicId) {
        return NextResponse.json({ error: 'طلب التحليل غير موجود' }, { status: 404, headers: noStore })
      }
      const approve = Boolean(body.approve)
      if (approve && staff.user.role !== 'doctor') {
        return NextResponse.json({ error: 'اعتماد النتائج متاح للطبيب فقط' }, { status: 403, headers: noStore })
      }
      const resultId = await createDocument('clinic_lab_results', {
        clinicId: staff.clinicId,
        orderId,
        orderNumber: order.orderNumber,
        patientId: order.patientId,
        patientCode: order.patientCode || '',
        testNames: (order.tests || []).map((t) => t.testName),
        sampleCollectedAt: order.transitionHistory?.find((h) => h.toStatus === 'sample_collected')?.at || order.createdAt,
        issuedAt: nowIso,
        rows: Array.isArray(body.rows) ? body.rows : [],
        notes: String(body.notes || '').trim(),
        pdfUrl: String(body.pdfUrl || '').trim(),
        approvedBy: approve ? actor : '',
        approvedAt: approve ? nowIso : '',
      })
      await writeDocument(
        `clinic_lab_orders/${orderId}`,
        {
          resultId,
          resultPdfUrl: String(body.pdfUrl || '').trim(),
          status: approve ? 'approved' : 'ready_for_review',
          updatedAt: nowIso,
        },
        true,
      )
      return NextResponse.json({ success: true, resultId }, { headers: noStore })
    }

    return NextResponse.json({ error: 'إجراء غير معروف' }, { status: 400, headers: noStore })
  } catch (err: any) {
    const status = err?.message === 'FORBIDDEN_RESULT_APPROVAL' ? 403 : 400
    return NextResponse.json({ error: err?.message || 'تعذر تنفيذ العملية' }, { status, headers: noStore })
  }
}
