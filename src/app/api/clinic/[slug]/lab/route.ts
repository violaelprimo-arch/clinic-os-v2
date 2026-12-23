import { NextRequest, NextResponse } from 'next/server'
import { resolveStaffAccess } from '@/lib/staff-permissions'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { authenticateOwnerRequest } from '@/lib/server/owner-access'
import { sameOriginMutation } from '@/lib/server/push-access'
import { normalizeLabSettings } from '@/lib/lab-settings'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'
import { matchesBranchFilter } from '@/lib/financial-reporting'
import {
  createDocument,
  deleteDocument,
  FirestoreQuotaError,
  queryAllDocumentsByField,
  queryDocumentsByField,
  queryDocumentsByFields,
  readDocument,
  writeDocument,
} from '@/lib/server/firebase-rest'
import {
  isLabOrderAwaitingCheckIn,
  isLabOrderWaitingInQueue,
  normalizeLabPermissions,
  redactPatientForStaff,
  type LabOrder,
  type LabResultRecord,
  type LabTestDefinition,
} from '@/lib/clinic-erp'
import { criticalLabRows, isLabPackage } from '@/lib/lab-insights'
import { createServerNotification } from '@/lib/server/clinic-notifications'
import { createLabCheckToken } from '@/lib/server/lab-report-check'
import { buildLabResultWhatsAppSummary } from '@/lib/lab-result-message'
import {
  checkInLabOrderServer,
  collectLabOrderPaymentServer,
  createLabOrderServer,
  executeLabQueueActionServer,
  getCairoTimestampParts,
  settleLabPartnerServer,
  transitionLabOrderServer,
  type LabQueueAction,
} from '@/lib/server/erp-store'
import { enqueueTransactionalWhatsApp, getClinicWhatsAppConfigForQueue } from '@/lib/server/whatsapp-scheduler'
import { scheduleBackgroundTask } from '@/lib/server/background-task'
import { upsertLabOrderInRoom } from '@/lib/server/queue-room-client'
import { withIdempotency } from '@/lib/server/idempotency'
import { publicErrorMessage } from '@/lib/server/public-error'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

async function readLabConsentRecord(order: LabOrder, clinicId: string) {
  const fromAppointment = order.appointmentId ? await readDocument(`appointments/${order.appointmentId}`).catch(() => null) : null
  const consent = fromAppointment || (order.patientId ? await readDocument(`clinic_patients/${order.patientId}`).catch(() => null) : null)
  if (!consent || ![consent.clinicId, consent.clinic_id].includes(clinicId)) return null
  return consent
}

async function sendLabResultWhatsApp(params: {
  order: LabOrder
  orderId: string
  clinicId: string
  slug: string
  clinic: any
  eventId: string
  includeReport: boolean
}) {
  const consent = await readLabConsentRecord(params.order, params.clinicId)
  if (!consent) return { enqueued: false, reason: 'NO_CONSENT_RECORD' }
  let resultSummary: string | undefined
  if (params.includeReport && params.order.resultId) {
    const result = (await readDocument(`clinic_lab_results/${params.order.resultId}`).catch(() => null)) as LabResultRecord | null
    if (result && result.clinicId === params.clinicId) {
      resultSummary = buildLabResultWhatsAppSummary(params.order, result) || undefined
    }
  }
  return enqueueTransactionalWhatsApp({
    clinicId: params.clinicId, clinicSlug: params.slug, clinicName: String(params.clinic?.clinicName || params.clinic?.name || 'العيادة'),
    eventId: params.eventId, jobType: 'lab_result_ready', appointmentId: params.order.appointmentId,
    patientName: params.order.patientName, patientPhone: String(consent.phone || consent.patientPhone || params.order.patientPhone || ''),
    consentRecord: consent, labOrderId: params.orderId, clinicDoc: params.clinic,
    ...(resultSummary ? { resultSummary } : {}),
  })
}

/**
 * On approval the patient gets a WhatsApp message. A radiology report is sent
 * in full (study, findings, impression); lab results keep the short "ready" notice.
 */
function notifyApprovedLabResult(order: LabOrder, orderId: string, clinicId: string, slug: string, clinic: any) {
  // The owner can turn the automatic message off; staff then send it by hand.
  if (!normalizeLabSettings(clinic?.labSettings).autoSendResults) return
  scheduleBackgroundTask(async () => {
    const fresh = ((await readDocument(`clinic_lab_orders/${orderId}`).catch(() => null)) as LabOrder | null) || order
    await sendLabResultWhatsApp({
      order: { ...order, ...fresh },
      orderId,
      clinicId,
      slug,
      clinic,
      eventId: orderId,
      includeReport: (fresh.orderType || order.orderType) === 'radiology',
    })
  }, 'lab-result-whatsapp')
}

/**
 * Alerts the doctor in the clinic panel. The text has no patient name or value,
 * because assistants may see the same list; the details are in the patient file.
 * The same critical values never alert twice, a corrected result alerts again.
 */
async function notifyCriticalLabResult(
  order: LabOrder,
  orderId: string,
  rows: LabResultRecord['rows'],
  clinicId: string,
  clinic: any,
): Promise<boolean> {
  const critical = criticalLabRows(rows)
  if (!critical.length || !normalizeLabSettings(clinic?.labSettings).criticalAlerts) return false
  const names = critical.slice(0, 4).map((r) => r.parameter).join('، ')
  return createServerNotification({
    clinicId,
    branchId: order.branchId || undefined,
    recipientType: 'doctor',
    recipientTarget: clinicId,
    type: 'lab_critical',
    title: 'نتيجة تحليل حرجة',
    body: `مريض ${order.patientCode ? `كود ${order.patientCode}` : 'المعمل'}، طلب ${order.orderNumber}: ${names}. افتح ملف المريض وراجع النتيجة.`,
    eventId: `lab_critical_${orderId}_${critical.map((r) => `${r.parameter}=${r.value}`).join('|')}`,
  }).then(() => true).catch((err) => {
    console.error('[lab] critical alert failed:', err instanceof Error ? err.message : 'UNKNOWN')
    return false
  })
}

const cleanPartner = (body: any) => ({
  name: String(body?.name || '').trim().slice(0, 100),
  phone: String(body?.phone || '').trim().slice(0, 40),
})

async function resolveLabActor(req: NextRequest, slug: string) {
  const staff = await getCurrentClinicStaff(req, slug)
  if (staff) return staff
  const owner = await authenticateOwnerRequest(req).catch(() => null)
  if (!owner) return null
  const found = (await queryDocumentsByField('clinics', 'slug', slug, 1))[0]
    || (/^[a-zA-Z0-9_-]{1,128}$/.test(slug) ? await readDocument(`clinics/${slug}`).catch(() => null) : null)
  if (!found) return null
  return {
    user: { role: 'doctor', email: owner.email, username: 'owner', clinicId: String(found.id), slug },
    clinic: found,
    clinicId: String(found.id),
    accountKey: 'owner',
    account: null,
    access: resolveStaffAccess(found, 'owner'),
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await context.params
    const staff = await resolveLabActor(req, slug)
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

    const [tests, orders, results, partners] = await Promise.all([
      queryAllDocumentsByField('clinic_lab_tests', 'clinicId', staff.clinicId),
      queryAllDocumentsByField('clinic_lab_orders', 'clinicId', staff.clinicId),
      queryAllDocumentsByField('clinic_lab_results', 'clinicId', staff.clinicId),
      historyOnly || !isClinicFeatureEnabled(staff.clinic, 'labExternal')
        ? []
        : queryAllDocumentsByField('clinic_lab_partners', 'clinicId', staff.clinicId).catch(() => []),
    ])

    const requestedBranchId = searchParams.get('branchId') || ''
    const enforcedBranchId =
      (staff.user.role === 'assistant' || staff.user.role === 'lab') && staff.user.branchId
        ? String(staff.user.branchId)
        : requestedBranchId

    const privacy = staff.access.privacy
    const labPerms = normalizeLabPermissions(staff.clinic?.labPermissions)
    const filteredOrders = (orders as unknown as LabOrder[]).filter((o) =>
      enforcedBranchId ? matchesBranchFilter(o.branchId, enforcedBranchId) : true,
    )
    const allowedOrderIds = new Set(filteredOrders.map((o) => o.id))

    const safeOrders = filteredOrders
      .map((o) => redactPatientForStaff(o, staff.user.role, privacy, labPerms))
      .map((o) => (o.referral && !staff.access.canViewFinancials ? { ...o, referral: { ...o.referral, cost: undefined } } : o))
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))

    const safeResults = await Promise.all(results
      .filter((r: any) => !enforcedBranchId || allowedOrderIds.has(String(r.orderId || '')))
      .map(async (r: any) => ({
        ...redactPatientForStaff(r, staff.user.role, privacy, labPerms),
        // Only an approved result can be checked from its printed QR.
        ...(r.approvedAt ? { checkToken: await createLabCheckToken(staff.clinicId, String(r.id)).catch(() => undefined) } : {}),
      })))

    // Doctor workspace: only one patient's orders/results (small payload for the case summary).
    const patientIdParam = String(searchParams.get('patientId') || '').trim()
    const patientPhoneDigits = String(searchParams.get('patientPhone') || '').replace(/\D/g, '').slice(-9)
    if (patientIdParam || patientPhoneDigits.length >= 9) {
      const patientOrders = safeOrders.filter((o: any) => {
        if (patientIdParam && String(o.patientId || '') === patientIdParam) return true
        const digits = String(o.patientPhone || '').replace(/\D/g, '').slice(-9)
        return patientPhoneDigits.length >= 9 && digits === patientPhoneDigits
      })
      const ids = new Set(patientOrders.map((o: any) => String(o.id)))
      const patientResults = safeResults
        .filter((r: any) => ids.has(String(r.orderId || '')))
        .sort((a: any, b: any) => String(b.approvedAt || b.issuedAt || '').localeCompare(String(a.approvedAt || a.issuedAt || '')))
      return NextResponse.json(
        { success: true, labEnabled, orders: patientOrders.slice(0, 10), results: patientResults.slice(0, 5) },
        { headers: noStore },
      )
    }

    const today = getCairoTimestampParts().dateYmd
    const todayOrders = safeOrders.filter((o) => o.orderDate === today)

    const pageParam = Number(searchParams.get('page') || 0)
    const pageSizeParam = Math.min(100, Math.max(1, Number(searchParams.get('pageSize') || 20)))
    const totalOrders = safeOrders.length
    const totalPages = Math.max(1, Math.ceil(totalOrders / pageSizeParam))
    const currentPage = pageParam > 0 ? Math.min(pageParam, totalPages) : 1
    const pagedOrders =
      pageParam > 0
        ? safeOrders.slice((currentPage - 1) * pageSizeParam, currentPage * pageSizeParam)
        : safeOrders

    const summary = {
      todayDate: today,
      todayCount: todayOrders.length,
      waitingCount: todayOrders.filter((o) => isLabOrderWaitingInQueue(o)).length,
      awaitingCheckInCount: safeOrders.filter((o) => isLabOrderAwaitingCheckIn(o)).length,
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
        tests: tests as unknown as LabTestDefinition[],
        orders: pagedOrders,
        pagination: {
          page: currentPage,
          pageSize: pageSizeParam,
          total: totalOrders,
          totalPages,
          hasMore: currentPage < totalPages,
        },
        results: safeResults,
        partners: (partners as any[]).filter((p) => p.isActive !== false),
        summary,
      },
      { headers: noStore },
    )
  } catch (err: any) {
    console.error('Lab GET error:', err?.message || err)
    const status = err instanceof FirestoreQuotaError ? 503 : 500
    return NextResponse.json(
      { error: status === 503 ? 'قاعدة البيانات مزدحمة مؤقتاً' : 'تعذر تحميل بيانات المعمل' },
      { status, headers: noStore },
    )
  }
}

async function handlePOST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  if (!sameOriginMutation(req)) {
    return NextResponse.json({ error: 'طلب غير مصرح' }, { status: 403, headers: noStore })
  }

  const { slug } = await context.params
  const staff = await resolveLabActor(req, slug)
  if (!staff) return NextResponse.json({ error: 'غير مصرح' }, { status: 401, headers: noStore })

  if (!isClinicFeatureEnabled(staff.clinic, 'lab')) {
    return NextResponse.json({ error: 'نظام المعمل معطل من مالك المنصة' }, { status: 403, headers: noStore })
  }

  const body = await req.json().catch(() => ({}))
  const action = String(body?.action || '')
  const actor = String(staff.user.email || staff.user.username || staff.user.role)
  const nowIso = new Date().toISOString()
  const assistantBranchId =
    (staff.user.role === 'assistant' || staff.user.role === 'lab') && staff.user.branchId
      ? String(staff.user.branchId)
      : null
  const effectiveBranchId = assistantBranchId || String(body.branchId || 'main')

  try {
    if (action === 'upsert_test') {
      const name = String(body.name || '').trim()
      if (!name) return NextResponse.json({ error: 'اسم التحليل مطلوب' }, { status: 400, headers: noStore })
      // A package sells several lab tests for one price; it can't hold another package.
      const packageTestIds: string[] = Array.isArray(body.packageTestIds)
        ? Array.from(new Set<string>(body.packageTestIds.map(String).filter((id: string) => /^[A-Za-z0-9_-]{1,128}$/.test(id)))).slice(0, 40)
        : []
      if (packageTestIds.length) {
        if (!isClinicFeatureEnabled(staff.clinic, 'labPackages')) {
          return NextResponse.json({ error: 'الباقات مش مفعلة لعيادتك' }, { status: 403, headers: noStore })
        }
        const parts = await Promise.all(packageTestIds.map((id) => readDocument(`clinic_lab_tests/${id}`)))
        if (packageTestIds.length < 2 || parts.some((t: any) => !t || t.clinicId !== staff.clinicId || t.category === 'radiology' || isLabPackage(t))) {
          return NextResponse.json({ error: 'اختار تحليلين أو أكتر من دليل المعمل' }, { status: 400, headers: noStore })
        }
      }
      const payload = {
        clinicId: staff.clinicId,
        name,
        packageTestIds,
        code: String(body.code || `T-${Date.now().toString().slice(-4)}`).trim(),
        category: body.category === 'radiology' ? 'radiology' : 'lab',
        modality: String(body.modality || '').trim(),
        sampleType: String(body.sampleType || (body.category === 'radiology' ? 'أشعة' : 'دم')).trim(),
        price: Number(body.price || 0),
        expectedDuration: String(body.expectedDuration || '24 ساعة').trim(),
        prepInstructions: String(body.prepInstructions || '').trim(),
        requiresFasting: Boolean(body.requiresFasting),
        supplies: Array.isArray(body.supplies) ? body.supplies : [],
        isActive: body.isActive !== false,
        updatedAt: nowIso,
      }
      if (body.testId) {
        const existingTest = await readDocument(`clinic_lab_tests/${String(body.testId)}`)
        if (!existingTest || existingTest.clinicId !== staff.clinicId) {
          return NextResponse.json({ error: 'التحليل غير موجود' }, { status: 404, headers: noStore })
        }
        await writeDocument(`clinic_lab_tests/${body.testId}`, payload, true)
        return NextResponse.json({ success: true, id: body.testId }, { headers: noStore })
      }
      const id = await createDocument('clinic_lab_tests', { ...payload, createdAt: nowIso })
      return NextResponse.json({ success: true, id }, { headers: noStore })
    }

    if (action === 'bulk_upsert_tests') {
      const incoming = Array.isArray(body.tests) ? body.tests : []
      if (!incoming.length) {
        return NextResponse.json({ error: 'قائمة التحاليل المطلوب إضافتها فارغة' }, { status: 400, headers: noStore })
      }
      const existingTests = await queryAllDocumentsByField('clinic_lab_tests', 'clinicId', staff.clinicId)
      const existingByCode = new Map<string, any>()
      const existingByName = new Set<string>()
      for (const t of existingTests) {
        if (t.code) existingByCode.set(String(t.code).trim().toUpperCase(), t)
        if (t.name) existingByName.add(String(t.name).trim().toLowerCase())
      }

      let addedCount = 0
      let skippedCount = 0
      for (const item of incoming.slice(0, 100)) {
        const name = String(item?.name || '').trim()
        if (!name) continue
        const code = String(item?.code || `T-${Date.now().toString().slice(-4)}`).trim()
        if (existingByCode.has(code.toUpperCase()) || existingByName.has(name.toLowerCase())) {
          skippedCount += 1
          continue
        }
        const payload = {
          clinicId: staff.clinicId,
          name,
          code,
          category: item?.category === 'radiology' ? 'radiology' : 'lab',
          modality: String(item?.modality || '').trim(),
          sampleType: String(item?.sampleType || (item?.category === 'radiology' ? 'أشعة' : 'دم')).trim(),
          price: Math.max(0, Number(item?.price || 0)),
          expectedDuration: String(item?.expectedDuration || '24 ساعة').trim(),
          prepInstructions: String(item?.prepInstructions || '').trim(),
          requiresFasting: Boolean(item?.requiresFasting),
          supplies: Array.isArray(item?.supplies) ? item.supplies : [],
          isActive: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        }
        await createDocument('clinic_lab_tests', payload)
        existingByCode.set(code.toUpperCase(), payload)
        existingByName.add(name.toLowerCase())
        addedCount += 1
      }
      return NextResponse.json({ success: true, addedCount, skippedCount }, { headers: noStore })
    }

    if (action === 'delete_test') {
      const testId = String(body.testId || '').trim()
      if (!testId) return NextResponse.json({ error: 'معرف التحليل مطلوب' }, { status: 400, headers: noStore })
      const existingTest = await readDocument(`clinic_lab_tests/${testId}`)
      if (!existingTest || existingTest.clinicId !== staff.clinicId) {
        return NextResponse.json({ error: 'التحليل غير موجود' }, { status: 404, headers: noStore })
      }
      const usedIn = (await queryAllDocumentsByField('clinic_lab_tests', 'clinicId', staff.clinicId))
        .find((t: any) => isLabPackage(t) && t.packageTestIds.includes(testId))
      if (usedIn) {
        return NextResponse.json({ error: `التحليل ده جوه باقة "${usedIn.name}". شيله من الباقة الأول.` }, { status: 409, headers: noStore })
      }
      await deleteDocument(`clinic_lab_tests/${testId}`)
      return NextResponse.json({ success: true }, { headers: noStore })
    }

    const partnerActions = ['upsert_partner', 'delete_partner', 'refer_order', 'receive_referral', 'cancel_referral', 'settle_partner']
    if (partnerActions.includes(action)) {
      if (!isClinicFeatureEnabled(staff.clinic, 'labExternal')) {
        return NextResponse.json({ error: 'المعامل الخارجية مش مفعلة لعيادتك' }, { status: 403, headers: noStore })
      }
      const canSeeMoney = staff.access.canViewFinancials
      const partnerId = String(body.partnerId || '').trim()
      if (partnerId && !/^[A-Za-z0-9_-]{1,128}$/.test(partnerId)) {
        return NextResponse.json({ error: 'المعمل الخارجي مش موجود' }, { status: 404, headers: noStore })
      }
      const partner = partnerId ? await readDocument(`clinic_lab_partners/${partnerId}`) : null
      if (partnerId && (!partner || partner.clinicId !== staff.clinicId)) {
        return NextResponse.json({ error: 'المعمل الخارجي مش موجود' }, { status: 404, headers: noStore })
      }

      if (action === 'upsert_partner') {
        const data = cleanPartner(body)
        if (!data.name) return NextResponse.json({ error: 'اكتب اسم المعمل' }, { status: 400, headers: noStore })
        if (partner) {
          await writeDocument(`clinic_lab_partners/${partnerId}`, { ...data, updatedAt: nowIso }, true)
          return NextResponse.json({ success: true, id: partnerId }, { headers: noStore })
        }
        const id = await createDocument('clinic_lab_partners', { clinicId: staff.clinicId, ...data, isActive: true, createdAt: nowIso, updatedAt: nowIso })
        return NextResponse.json({ success: true, id }, { headers: noStore })
      }
      if (action === 'delete_partner') {
        if (!partner) return NextResponse.json({ error: 'المعمل الخارجي مش موجود' }, { status: 404, headers: noStore })
        // Hidden, not deleted: its old samples and what is still owed stay readable.
        await writeDocument(`clinic_lab_partners/${partnerId}`, { isActive: false, updatedAt: nowIso }, true)
        return NextResponse.json({ success: true }, { headers: noStore })
      }
      if (action === 'settle_partner') {
        if (!canSeeMoney) return NextResponse.json({ error: 'الحسابات مش متاحة لحسابك' }, { status: 403, headers: noStore })
        const orderIds = (Array.isArray(body.orderIds) ? body.orderIds : []).map(String).filter((id: string) => /^[A-Za-z0-9_-]{1,128}$/.test(id))
        const paid = await settleLabPartnerServer({
          clinicId: staff.clinicId,
          partnerId,
          orderIds,
          paymentMethod: ['cash', 'instapay', 'wallet', 'bank_transfer'].includes(body.paymentMethod) ? body.paymentMethod : 'cash',
          branchId: assistantBranchId || undefined,
          actor,
          actorRole: String(staff.user.role),
        })
        return NextResponse.json({ success: true, ...paid }, { headers: noStore })
      }

      const orderId = String(body.orderId || '').trim()
      const existing = (await readDocument(`clinic_lab_orders/${orderId}`)) as LabOrder | null
      if (!existing || existing.clinicId !== staff.clinicId) {
        return NextResponse.json({ error: 'طلب التحليل غير موجود' }, { status: 404, headers: noStore })
      }
      if (assistantBranchId && !matchesBranchFilter(existing.branchId, assistantBranchId)) {
        return NextResponse.json({ error: 'الطلب ده تبع فرع تاني' }, { status: 403, headers: noStore })
      }
      if (existing.referral?.paidAt) {
        return NextResponse.json({ error: 'الطلب ده اتحاسب مع المعمل الخارجي خلاص' }, { status: 409, headers: noStore })
      }
      if (action === 'refer_order') {
        if (!partner) return NextResponse.json({ error: 'اختار المعمل الخارجي' }, { status: 400, headers: noStore })
        if (!['sample_collected', 'in_analysis', 'ready_for_review'].includes(existing.status)) {
          return NextResponse.json({ error: 'اسحب العينة الأول، وبعدها ابعتها' }, { status: 409, headers: noStore })
        }
        await writeDocument(`clinic_lab_orders/${orderId}`, {
          referral: {
            partnerId,
            partnerName: String(partner.name),
            // Staff who can't see money don't change a cost that is already there.
            cost: canSeeMoney ? Math.max(0, Number(body.cost) || 0) : Number(existing.referral?.cost) || 0,
            note: String(body.note || '').trim().slice(0, 300),
            sentAt: (existing.referral?.partnerId === partnerId && existing.referral.sentAt) || nowIso,
            sentBy: actor,
            // Fixing the cost or note keeps it received; another lab starts over.
            receivedAt: existing.referral?.partnerId === partnerId ? existing.referral.receivedAt || '' : '',
          },
          updatedAt: nowIso,
        }, true)
        return NextResponse.json({ success: true }, { headers: noStore })
      }
      if (!existing.referral) return NextResponse.json({ error: 'الطلب ده مش مبعوت لمعمل خارجي' }, { status: 409, headers: noStore })
      await writeDocument(`clinic_lab_orders/${orderId}`, {
        referral: action === 'cancel_referral' ? null : { ...existing.referral, receivedAt: nowIso },
        updatedAt: nowIso,
      }, true)
      return NextResponse.json({ success: true }, { headers: noStore })
    }

    if (action === 'create_order') {
      const order = await createLabOrderServer({
        clinicId: staff.clinicId,
        branchId: effectiveBranchId,
        branchName: body.branchName || '',
        patientId: body.patientId,
        patientName: body.patientName,
        patientPhone: body.patientPhone,
        appointmentId: body.appointmentId,
        prescriptionId: body.prescriptionId,
        billedWithAppointment: Boolean(body.billedWithAppointment),
        tests: body.tests || [],
        invoiceDiscount: body.invoiceDiscount && typeof body.invoiceDiscount === 'object' ? body.invoiceDiscount : null,
        paymentStatus: body.paymentStatus || 'unpaid',
        paidAmount: body.paidAmount,
        paymentMethod: body.paymentMethod || 'cash',
        requestedBy: actor,
        orderDate: body.orderDate,
        assignLabQueue: body.assignLabQueue !== false,
        orderType: body.orderType === 'radiology' || body.orderType === 'mixed' ? body.orderType : 'lab',
        radiologyModality: body.radiologyModality ? String(body.radiologyModality) : undefined,
        clinicalIndication: body.clinicalIndication ? String(body.clinicalIndication) : undefined,
        idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
      })
      await upsertLabOrderInRoom({
        clinicId: staff.clinicId,
        date: order.orderDate,
        order: order as unknown as Record<string, any>,
        clinic: staff.clinic,
        notifyChanged: true,
      }).catch(() => null)
      return NextResponse.json({ success: true, order }, { headers: noStore })
    }

    if (action === 'check_in_order') {
      const orderId = String(body.orderId || '').trim()
      const existing = (await readDocument(`clinic_lab_orders/${orderId}`)) as LabOrder | null
      if (!existing || existing.clinicId !== staff.clinicId) {
        return NextResponse.json({ error: 'طلب التحليل غير موجود' }, { status: 404, headers: noStore })
      }
      if (assistantBranchId && !matchesBranchFilter(existing.branchId, assistantBranchId)) {
        return NextResponse.json({ error: 'غير مصرح بحجز طلب تحليل لفرع آخر' }, { status: 403, headers: noStore })
      }
      const res = await checkInLabOrderServer({
        clinicId: staff.clinicId,
        orderId,
        testIndexes: Array.isArray(body.testIndexes) ? body.testIndexes : undefined,
        paymentStatus: body.paymentStatus === 'paid' ? 'paid' : 'unpaid',
        paymentMethod: body.paymentMethod || 'cash',
        actor,
      })
      await upsertLabOrderInRoom({
        clinicId: staff.clinicId,
        date: res.order.orderDate,
        order: res.order as unknown as Record<string, any>,
        clinic: staff.clinic,
        notifyChanged: true,
      }).catch(() => null)
      return NextResponse.json({ success: true, order: res.order, remainderOrder: res.remainderOrder || null }, { headers: noStore })
    }

    if (action === 'send_result_whatsapp') {
      const orderId = String(body.orderId || '').trim()
      const existing = (await readDocument(`clinic_lab_orders/${orderId}`)) as LabOrder | null
      if (!existing || existing.clinicId !== staff.clinicId) {
        return NextResponse.json({ error: 'طلب التحليل غير موجود' }, { status: 404, headers: noStore })
      }
      if (assistantBranchId && !matchesBranchFilter(existing.branchId, assistantBranchId)) {
        return NextResponse.json({ error: 'غير مصرح بإرسال نتيجة لفرع آخر' }, { status: 403, headers: noStore })
      }
      if (existing.status !== 'approved' && existing.status !== 'delivered') {
        return NextResponse.json({ error: 'اعتمد النتيجة الأول قبل إرسالها للمريض', code: 'NOT_APPROVED' }, { status: 409, headers: noStore })
      }
      const sent = await sendLabResultWhatsApp({
        order: existing,
        orderId,
        clinicId: staff.clinicId,
        slug,
        clinic: staff.clinic,
        // Every manual send is its own message; the automatic one keeps the order id.
        eventId: `${orderId}_manual_${Date.now()}`,
        includeReport: true,
      })
      const outcome = String((sent as any)?.outcome || '')
      if (!sent.enqueued || !['sent', 'requeued', 'waiting_for_connection', 'uncertain'].includes(outcome)) {
        return NextResponse.json(
          { error: 'تعذر الإرسال من رقم العيادة', reason: (sent as any)?.reason || outcome || 'NOT_SENT' },
          { status: 409, headers: noStore },
        )
      }
      return NextResponse.json({ success: true, outcome }, { headers: noStore })
    }

    if (action === 'call_order' || action === 'queue_action') {
      const orderId = String(body.orderId || '').trim()
      const existing = (await readDocument(`clinic_lab_orders/${orderId}`)) as LabOrder | null
      if (!existing || existing.clinicId !== staff.clinicId) {
        return NextResponse.json({ error: 'طلب التحليل غير موجود' }, { status: 404, headers: noStore })
      }
      if (assistantBranchId && !matchesBranchFilter(existing.branchId, assistantBranchId)) {
        return NextResponse.json({ error: 'غير مصرح بنداء طلب تحليل لفرع آخر' }, { status: 403, headers: noStore })
      }
      const requestedAction: LabQueueAction =
        action === 'call_order'
          ? existing.status === 'sample_collected'
            ? 'recall'
            : 'call'
          : (String(body.queueAction || 'call') as LabQueueAction)
      const allowConcurrent =
        Boolean(staff.clinic?.tvSettings?.allowConcurrentLab) || body.allowConcurrent === true

      const res = await executeLabQueueActionServer({
        clinicId: staff.clinicId,
        orderId,
        action: requestedAction,
        actor,
        actorRole: String(staff.user.role),
        allowConcurrent,
        notes: body.notes,
      })
      if (res.blockedReason) {
        return NextResponse.json({ error: res.blockedReason, blocked: true }, { status: 409, headers: noStore })
      }
      await upsertLabOrderInRoom({
        clinicId: staff.clinicId,
        date: res.order.orderDate,
        order: res.order as unknown as Record<string, any>,
        clinic: staff.clinic,
        notifyChanged: true,
      }).catch(() => null)
      if (['call', 'skip', 'complete_sample', 'no_show', 'requeue'].includes(requestedAction)) {
        scheduleBackgroundTask(async () => {
          const config = await getClinicWhatsAppConfigForQueue(staff.clinicId)
          if (!config || config.settings.sendQueueAlert === false) return
          const orders = await queryDocumentsByFields('clinic_lab_orders', { clinicId: staff.clinicId, orderDate: res.order.orderDate }, 250)
          const same = orders.filter(o => o.clinicId === staff.clinicId && String(o.branchId || 'main') === String(res.order.branchId || 'main'))
          const active = same.filter(o => o.status === 'sample_collected').length
          const waiting = same.filter(o => ['requested', 'awaiting_sample'].includes(String(o.status))).sort((a,b) => Number(a.labQueueNumber || 9999) - Number(b.labQueueNumber || 9999))
          await Promise.allSettled(waiting.filter((_, i) => i + active <= (config.settings.queueAlertAhead ?? 2)).map(async o => {
            const consent = o.appointmentId ? await readDocument(`appointments/${o.appointmentId}`) : await readDocument(`clinic_patients/${o.patientId}`)
            if (!consent || ![consent.clinicId, consent.clinic_id].includes(staff.clinicId)) return
            await enqueueTransactionalWhatsApp({
              clinicId: staff.clinicId, clinicSlug: slug, clinicName: String(staff.clinic?.clinicName || staff.clinic?.name || 'المعمل'),
              eventId: `lab_${o.id}`, jobType: 'queue_alert', labOrderId: String(o.id), appointmentId: o.appointmentId ? String(o.appointmentId) : undefined,
              patientName: String(o.patientName || 'المريض'), patientPhone: String(consent.phone || consent.patientPhone || ''), consentRecord: consent,
              queueNumber: `L-${o.labQueueNumber}`, documentUrl: `https://yalla-clinic.com/clinic/${encodeURIComponent(slug)}/patient/login`, clinicDoc: staff.clinic,
            })
          }))
        }, 'lab-queue-whatsapp-approaching')
      }
      return NextResponse.json(
        { success: true, order: res.order },
        { headers: noStore },
      )
    }

    if (action === 'transition_order') {
      if (assistantBranchId) {
        const orderCheck = await readDocument(`clinic_lab_orders/${String(body.orderId || '')}`)
        if (orderCheck && orderCheck.clinicId === staff.clinicId && !matchesBranchFilter(String(orderCheck.branchId || ''), assistantBranchId)) {
          return NextResponse.json({ error: 'غير مصرح بتعديل طلب تحليل لفرع آخر' }, { status: 403, headers: noStore })
        }
      }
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
      await upsertLabOrderInRoom({
        clinicId: staff.clinicId,
        date: res.order.orderDate,
        order: res.order as unknown as Record<string, any>,
        clinic: staff.clinic,
        notifyChanged: true,
      }).catch(() => null)
      if (body.toStatus === 'approved' && res.order.resultId &&
          res.order.transitionHistory?.at(-1)?.fromStatus !== 'approved' &&
          res.order.transitionHistory?.at(-1)?.fromStatus !== 'delivered') {
        notifyApprovedLabResult(res.order, String(body.orderId), staff.clinicId, slug, staff.clinic)
        const approved = (await readDocument(`clinic_lab_results/${res.order.resultId}`).catch(() => null)) as LabResultRecord | null
        if (approved && approved.clinicId === staff.clinicId) {
          await notifyCriticalLabResult(res.order, String(body.orderId), approved.rows, staff.clinicId, staff.clinic)
        }
      }
      return NextResponse.json({ success: true, order: res.order }, { headers: noStore })
    }

    if (action === 'collect_payment') {
      const orderId = String(body.orderId || '').trim()
      if (assistantBranchId) {
        const orderCheck = await readDocument(`clinic_lab_orders/${orderId}`)
        if (orderCheck && orderCheck.clinicId === staff.clinicId && !matchesBranchFilter(String(orderCheck.branchId || ''), assistantBranchId)) {
          return NextResponse.json({ error: 'غير مصرح بتحصيل رسوم لفرع آخر' }, { status: 403, headers: noStore })
        }
      }
      const updated = await collectLabOrderPaymentServer({
        clinicId: staff.clinicId,
        orderId,
        amount: body.amount !== undefined ? Number(body.amount) : undefined,
        paymentMethod: body.paymentMethod,
        paidDate: body.paidDate,
        refund: body.refund === true,
        actor,
      })
      return NextResponse.json(
        {
          success: true,
          order: updated,
          paidAmount: updated.paidAmount,
          dueAmount: updated.dueAmount,
          paymentStatus: updated.paymentStatus,
        },
        { headers: noStore },
      )
    }

    if (action === 'save_result') {
      const orderId = String(body.orderId || '').trim()
      const order = (await readDocument(`clinic_lab_orders/${orderId}`)) as LabOrder | null
      if (!order || order.clinicId !== staff.clinicId) {
        return NextResponse.json({ error: 'طلب التحليل غير موجود' }, { status: 404, headers: noStore })
      }
      if (assistantBranchId && !matchesBranchFilter(order.branchId, assistantBranchId)) {
        return NextResponse.json({ error: 'غير مصرح بحفظ نتيجة تحليل لفرع آخر' }, { status: 403, headers: noStore })
      }
      const approve = Boolean(body.approve)
      if (approve && staff.user.role !== 'doctor' && staff.user.role !== 'lab') {
        return NextResponse.json({ error: 'اعتماد النتائج متاح للطبيب أو مسؤول المعمل فقط' }, { status: 403, headers: noStore })
      }
      const resultPayload = {
        clinicId: staff.clinicId,
        orderId,
        orderNumber: order.orderNumber,
        patientId: order.patientId,
        patientCode: order.patientCode || '',
        resultType: body.resultType === 'radiology' ? 'radiology' : 'lab',
        testNames: Array.isArray(body.testNames) && body.testNames.length
          ? body.testNames
          : (order.tests || []).map((t) => t.testName),
        sampleCollectedAt: order.transitionHistory?.find((h) => h.toStatus === 'sample_collected')?.at || order.createdAt,
        issuedAt: nowIso,
        rows: Array.isArray(body.rows) ? body.rows : [],
        radiologyModality: String(body.radiologyModality || order.radiologyModality || '').trim(),
        radiologyFindings: String(body.radiologyFindings || '').trim(),
        radiologyImpression: String(body.radiologyImpression || '').trim(),
        radiologyRecommendations: String(body.radiologyRecommendations || '').trim(),
        radiologyAttachments: Array.isArray(body.radiologyAttachments) ? body.radiologyAttachments : [],
        notes: String(body.notes || '').trim(),
        pdfUrl: String(body.pdfUrl || '').trim(),
        approvedBy: approve ? actor : '',
        approvedAt: approve ? nowIso : '',
      }
      let resultId = String(body.resultId || order.resultId || '').trim()
      let firstApprovedAt = approve ? nowIso : ''
      if (resultId) {
        const existingResult = await readDocument(`clinic_lab_results/${resultId}`).catch(() => null)
        if (existingResult && existingResult.clinicId === staff.clinicId) {
          firstApprovedAt = String(existingResult.firstApprovedAt || existingResult.approvedAt || firstApprovedAt)
          await writeDocument(`clinic_lab_results/${resultId}`, { ...resultPayload, firstApprovedAt }, true)
        } else {
          resultId = await createDocument('clinic_lab_results', { ...resultPayload, firstApprovedAt })
        }
      } else {
        resultId = await createDocument('clinic_lab_results', { ...resultPayload, firstApprovedAt })
      }
      // Editing a result that was already handed over keeps it delivered.
      const nextStatus = approve ? (order.status === 'delivered' ? 'delivered' : 'approved') : 'ready_for_review'
      await writeDocument(
        `clinic_lab_orders/${orderId}`,
        {
          resultId,
          resultPdfUrl: String(body.pdfUrl || '').trim(),
          status: nextStatus,
          updatedAt: nowIso,
        },
        true,
      )
      await upsertLabOrderInRoom({
        clinicId: staff.clinicId,
        date: order.orderDate,
        order: {
          ...order,
          resultId,
          resultPdfUrl: String(body.pdfUrl || '').trim(),
          status: nextStatus,
          updatedAt: nowIso,
        } as unknown as Record<string, any>,
        clinic: staff.clinic,
        notifyChanged: true,
      }).catch(() => null)
      if (approve && order.status !== 'approved' && order.status !== 'delivered') {
        notifyApprovedLabResult(order, orderId, staff.clinicId, slug, staff.clinic)
      }
      const doctorAlerted = approve && resultPayload.resultType === 'lab'
        ? await notifyCriticalLabResult(order, orderId, resultPayload.rows, staff.clinicId, staff.clinic)
        : false
      const checkToken = approve ? await createLabCheckToken(staff.clinicId, resultId).catch(() => undefined) : undefined
      return NextResponse.json({ success: true, resultId, doctorAlerted, checkToken }, { headers: noStore })
    }

    return NextResponse.json({ error: 'إجراء غير معروف' }, { status: 400, headers: noStore })
  } catch (err: any) {
    if (err?.message === 'LAB_ORDER_NOT_FOUND') {
      return NextResponse.json({ error: 'طلب التحليل غير موجود' }, { status: 404, headers: noStore })
    }
    if (err?.message === 'LAB_PARTNER_NOTHING_DUE') {
      return NextResponse.json({ error: 'مفيش مبلغ مستحق على الطلبات دي' }, { status: 409, headers: noStore })
    }
    if (err?.message === 'LAB_PARTNER_WRONG_BRANCH') {
      return NextResponse.json({ error: 'فيه طلب تبع فرع تاني' }, { status: 403, headers: noStore })
    }
    if (err?.message === 'LAB_ORDER_ALREADY_BOOKED') {
      return NextResponse.json({ error: 'الطلب ده اتحجز قبل كده في المعمل' }, { status: 409, headers: noStore })
    }
    if (err?.message === 'LAB_CHECKIN_NO_TESTS') {
      return NextResponse.json({ error: 'اختار تحليل واحد على الأقل من طلب الدكتور' }, { status: 400, headers: noStore })
    }
    const status =
      err?.message === 'FORBIDDEN_RESULT_APPROVAL'
        ? 403
        : err instanceof FirestoreQuotaError
        ? 503
        : 400
    return NextResponse.json({ error: publicErrorMessage(err, 'تعذر تنفيذ العملية') }, { status, headers: noStore })
  }
}

export const POST = withIdempotency('lab:POST', handlePOST)
