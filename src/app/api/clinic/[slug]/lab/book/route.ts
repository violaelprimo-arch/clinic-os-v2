import { NextRequest, NextResponse } from 'next/server'
import { queryDocumentsByField, readDocument } from '@/lib/server/firebase-rest'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'
import { isClinicSuspended } from '@/lib/clinicAccessPolicy'
import { allocateOrGetClinicPatientServer, createLabOrderServer } from '@/lib/server/erp-store'
import { cleanText, isPhoneLike, isYmd } from '@/lib/server/clean-input'
import { publicErrorMessage } from '@/lib/server/public-error'
import { ApiError, assertSameOrigin } from '@/lib/server/owner-access'
import { upsertLabOrderInRoom } from '@/lib/server/queue-room-client'
import { checkEdgeRateLimit, getClientIp, startApiTrace } from '@/lib/server/edge-resilience'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await context.params
    const found = await queryDocumentsByField('clinics', 'slug', slug, 1).catch(() => [])
    const clinic = found[0] || (await readDocument(`clinics/${slug}`).catch(() => null))
    if (!clinic || isClinicSuspended(clinic) || !isClinicFeatureEnabled(clinic, 'onlineBooking') || !isClinicFeatureEnabled(clinic, 'labBooking')) {
      return NextResponse.json({ tests: [] }, { headers: noStore })
    }
    const rawTests = await queryDocumentsByField('clinic_lab_tests', 'clinicId', clinic.id, 200).catch(() => [])
    const tests = rawTests
      .filter((t: any) => t && t.active !== false)
      .map((t: any) => ({
        id: t.id,
        name: t.name,
        code: t.code || '',
        category: t.category || 'تحاليل طبية',
        price: Number(t.price || 0),
        prepInstructions: t.prepInstructions || '',
        sampleType: t.sampleType || '',
        estimatedDuration: t.estimatedDuration || '',
      }))
    return NextResponse.json({ tests }, { headers: noStore })
  } catch {
    return NextResponse.json({ tests: [] }, { headers: noStore })
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const trace = startApiTrace('api.clinic.lab.book')
  const rl = checkEdgeRateLimit({
    key: `lab_book:${getClientIp(req)}`,
    limit: 25,
    windowMs: 60_000,
  })
  if (!rl.allowed) {
    return trace.finish(
      NextResponse.json(
        { error: 'تم إرسال عدد كبير من طلبات حجز المعمل، يرجى الانتظار قليلاً' },
        { status: 429, headers: { ...noStore, 'Retry-After': String(rl.retryAfterSec) } },
      ),
    )
  }

  try {
    assertSameOrigin(req)
    const { slug } = await context.params
    const body = await req.json().catch(() => ({}))

    const found = await queryDocumentsByField('clinics', 'slug', slug, 1).catch(() => [])
    const clinic = found[0] || (await readDocument(`clinics/${slug}`).catch(() => null))
    if (!clinic) {
      return NextResponse.json({ error: 'العيادة غير موجودة' }, { status: 404, headers: noStore })
    }

    if (isClinicSuspended(clinic)) {
      return NextResponse.json({ error: 'العيادة متوقفة حاليًا' }, { status: 403, headers: noStore })
    }

    if (!isClinicFeatureEnabled(clinic, 'onlineBooking') || !isClinicFeatureEnabled(clinic, 'labBooking')) {
      return NextResponse.json({ error: 'حجز المعمل غير متاح حاليًا لهذه العيادة' }, { status: 403, headers: noStore })
    }

    const patientName = cleanText(body.patientName, 120)
    const patientPhone = String(body.patientPhone || '').trim()
    if (!patientName || !patientPhone) {
      return NextResponse.json({ error: 'اسم المريض ورقم الهاتف مطلوبان' }, { status: 400, headers: noStore })
    }

    if (patientName.length < 2 || !isPhoneLike(patientPhone)) {
      return NextResponse.json({ error: 'راجع اسم المريض ورقم الهاتف' }, { status: 400, headers: noStore })
    }
    if (body.date && !isYmd(body.date)) {
      return NextResponse.json({ error: 'تاريخ الحجز غير صالح' }, { status: 400, headers: noStore })
    }

    let branchId = 'main'
    let branchName = cleanText(body.branchName, 120)
    if (body.branchId && body.branchId !== 'main') {
      const branch = /^[A-Za-z0-9_-]{1,128}$/.test(String(body.branchId))
        ? await readDocument(`branches/${body.branchId}`).catch(() => null)
        : null
      if (!branch || ![branch.clinicId, branch.clinic_id].includes(clinic.id) || branch.isArchived === true) {
        return NextResponse.json({ error: 'الفرع المحدد لا يتبع هذه العيادة' }, { status: 400, headers: noStore })
      }
      branchId = String(body.branchId)
      branchName = String(branch.name || branch.branchName || branchName)
    }

    // The browser only says WHICH tests; names and prices come from the
    // clinic's own list, so a forged request cannot change what is owed.
    const requestedIds = [...new Set(
      (Array.isArray(body.tests) ? body.tests : []).map((t: any) => String(t?.testId || '')).filter(Boolean),
    )].slice(0, 40)
    const catalog = await queryDocumentsByField('clinic_lab_tests', 'clinicId', String(clinic.id), 500)
    const tests = requestedIds.map((id) => catalog.find((t: any) => String(t.id) === id && t.active !== false))
    if (!tests.length || tests.some((t) => !t)) {
      return NextResponse.json({ error: 'اختار تحليل من قائمة المعمل. القائمة ممكن تكون اتحدثت، حدّث الصفحة.' }, { status: 400, headers: noStore })
    }

    const patient = await allocateOrGetClinicPatientServer({
      clinicId: clinic.id,
      name: patientName,
      phone: patientPhone,
      age: cleanText(body.age, 10) || null,
      gender: cleanText(body.gender, 20) || null,
    })

    const order = await createLabOrderServer({
      clinicId: clinic.id,
      branchId,
      branchName,
      patientId: patient.id,
      patientName: patient.name,
      patientPhone: patient.phone,
      tests: tests.map((t: any) => ({
        testId: String(t.id),
        testName: String(t.name || ''),
        testCode: String(t.code || 'LAB'),
        price: Number(t.price || 0),
        sampleType: String(t.sampleType || ''),
        prepInstructions: String(t.prepInstructions || ''),
      })),
      paymentStatus: 'unpaid',
      requestedBy: 'patient_portal',
      orderDate: body.date,
      assignLabQueue: true,
    })

    await upsertLabOrderInRoom({
      clinicId: clinic.id,
      date: order.orderDate,
      order: order as unknown as Record<string, any>,
      clinic,
      notifyChanged: true,
    }).catch(() => null)

    return NextResponse.json(
      {
        success: true,
        bookingType: 'lab',
        // A returning patient's code is never shown to whoever typed the name.
        patientCode: patient.createdAt === patient.updatedAt ? patient.patientCode : '',
        labQueueNumber: order.labQueueNumber,
        orderNumber: order.orderNumber,
        orderDate: order.orderDate,
        order: { id: order.id, orderNumber: order.orderNumber, totalPrice: order.totalPrice },
      },
      { headers: noStore },
    )
  } catch (err: any) {
    if (err instanceof ApiError) return NextResponse.json({ error: err.message }, { status: err.status, headers: noStore })
    return NextResponse.json({ error: publicErrorMessage(err, 'تعذر إتمام حجز المعمل') }, { status: 500, headers: noStore })
  }
}
