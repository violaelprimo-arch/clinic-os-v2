import { NextRequest, NextResponse } from 'next/server'
import { queryDocumentsByField, readDocument } from '@/lib/server/firebase-rest'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'
import { isClinicSuspended } from '@/lib/clinicAccessPolicy'
import { allocateOrGetClinicPatientServer, createLabOrderServer } from '@/lib/server/erp-store'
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

    if (!isClinicFeatureEnabled(clinic, 'labBooking')) {
      return NextResponse.json({ error: 'حجز المعمل غير متاح حاليًا لهذه العيادة' }, { status: 403, headers: noStore })
    }

    const patientName = String(body.patientName || '').trim()
    const patientPhone = String(body.patientPhone || '').trim()
    if (!patientName || !patientPhone) {
      return NextResponse.json({ error: 'اسم المريض ورقم الهاتف مطلوبان' }, { status: 400, headers: noStore })
    }

    const patient = await allocateOrGetClinicPatientServer({
      clinicId: clinic.id,
      name: patientName,
      phone: patientPhone,
      age: body.age,
      gender: body.gender,
    })

    const order = await createLabOrderServer({
      clinicId: clinic.id,
      branchId: body.branchId || 'main',
      branchName: body.branchName || '',
      patientId: patient.id,
      patientName: patient.name,
      patientPhone: patient.phone,
      tests: Array.isArray(body.tests) ? body.tests : [],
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
        patientCode: patient.patientCode,
        labQueueNumber: order.labQueueNumber,
        orderNumber: order.orderNumber,
        orderDate: order.orderDate,
        order,
      },
      { headers: noStore },
    )
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'تعذر إتمام حجز المعمل' }, { status: 500, headers: noStore })
  }
}
