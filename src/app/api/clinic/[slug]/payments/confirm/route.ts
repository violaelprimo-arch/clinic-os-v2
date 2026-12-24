import { CASH_ONLY_ERROR, isPaymentMethodAllowed } from '@/lib/payment-methods'
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { sameOriginMutation } from '@/lib/server/push-access'
import { readDocument, writeDocument } from '@/lib/server/firebase-rest'
import { resolveAppointmentFinancials } from '@/lib/financial-reporting'
import { createServerNotification } from '@/lib/server/clinic-notifications'
import { dispatchPatientPushNotification } from '@/lib/pushDispatcher'
import { enqueueTransactionalWhatsApp } from '@/lib/server/whatsapp-scheduler'
import { scheduleBackgroundTask } from '@/lib/server/background-task'
import { upsertAppointmentInRoom } from '@/lib/server/queue-room-client'
import { withIdempotency } from '@/lib/server/idempotency'
import { publicErrorMessage } from '@/lib/server/public-error'

export const dynamic = 'force-dynamic'

const noStore = {
  'Cache-Control': 'private, no-store, no-cache, must-revalidate',
}

async function handlePOST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    if (!sameOriginMutation(req)) {
      return NextResponse.json({ error: 'INVALID_ORIGIN' }, { status: 403, headers: noStore })
    }

    const { slug } = await params
    const staff = await getCurrentClinicStaff(req, slug)
    if (!staff) {
      return NextResponse.json(
        { error: 'غير مصرح بالوصول — يرجى تسجيل الدخول' },
        { status: 401, headers: noStore }
      )
    }

    const body = await req.json().catch(() => ({}))
    const appointmentId = String(body?.appointmentId || '')
    const paymentMethod = body?.paymentMethod
    const amount = body?.amount

    if (!/^[A-Za-z0-9_-]{1,128}$/.test(appointmentId)) {
      return NextResponse.json({ error: 'معرف الحجز مطلوب' }, { status: 400, headers: noStore })
    }

    if (!isPaymentMethodAllowed(staff.clinic, paymentMethod)) {
      return NextResponse.json({ error: CASH_ONLY_ERROR, code: 'CASH_ONLY' }, { status: 400, headers: noStore })
    }

    const amountGiven = amount !== undefined && amount !== null
    if (amountGiven && (!Number.isFinite(Number(amount)) || Number(amount) < 0 || Number(amount) > 1_000_000)) {
      return NextResponse.json({ error: 'المبلغ غير صحيح' }, { status: 400, headers: noStore })
    }

    const apptData = await readDocument(`appointments/${appointmentId}`)
    if (!apptData || ![apptData.clinic_id, apptData.clinicId].includes(staff.clinicId)) {
      return NextResponse.json({ error: 'الحجز غير موجود في هذه العيادة' }, { status: 404, headers: noStore })
    }

    const apptBranch = String(apptData.branch_id || apptData.branchId || '')
    if (staff.user.role === 'assistant' && staff.user.branchId && staff.user.branchId !== apptBranch) {
      return NextResponse.json({ error: 'BRANCH_ACCESS_DENIED' }, { status: 403, headers: noStore })
    }

    const actorName = String(staff.user.name || 'إدارة العيادة')
    const now = new Date().toISOString()

    const updatePayload: Record<string, unknown> = {
      paymentStatus: 'paid',
      paymentConfirmedAt: now,
      paymentConfirmedBy: actorName,
      confirmedAt: now,
      confirmedBy: actorName,
      updatedAt: now,
    }

    if (paymentMethod) {
      updatePayload.paymentMethod = String(paymentMethod).slice(0, 40)
    }
    if (amountGiven) {
      updatePayload.collectedAmount = Number(amount)
    } else if (apptData.paymentStatus === 'partial' || apptData.netTotal !== undefined) {
      // Paying on the way out: settle the whole bill (consultation + internal
      // services), not only the part that was paid before the visit.
      updatePayload.collectedAmount = resolveAppointmentFinancials({ ...apptData, paymentStatus: 'unpaid' }).netPrice
    }

    await writeDocument(`appointments/${appointmentId}`, updatePayload, true)

    const updatedAppointment: Record<string, any> = { ...apptData, ...updatePayload, id: appointmentId }
    const patientPhone = String(apptData.phone || apptData.patientPhone || '').trim()

    await upsertAppointmentInRoom({
      clinicId: staff.clinicId,
      date: String(updatedAppointment.date || ''),
      appointment: updatedAppointment,
      commitIso: now,
      notifyChanged: Boolean(patientPhone),
    }).catch(() => null)
    const clinicName = String(staff.clinic?.clinicName || staff.clinic?.name || 'العيادة')

    if (patientPhone) {
      const eventId = `pay_conf_${appointmentId}`
      const title = 'تم تأكيد استلام الدفع بنجاح'
      const bodyText = `مرحباً ${apptData.patientName || ''}، تم تأكيد دفع رسوم كشف "${apptData.serviceName || clinicName}". نتمنى لك الشفاء العاجل.`

      scheduleBackgroundTask(
        () =>
          Promise.allSettled([
            ...(apptData.paymentStatus !== 'paid' ? [enqueueTransactionalWhatsApp({
              clinicId: staff.clinicId, clinicSlug: slug, clinicName, eventId: appointmentId,
              jobType: 'payment_confirmed', appointmentId, patientName: String(apptData.patientName || ''),
              patientPhone, consentRecord: updatedAppointment, clinicDoc: staff.clinic,
              paymentAmount: String(updatedAppointment.collectedAmount ?? updatedAppointment.servicePrice ?? ''),
              paymentMethod: ({ cash: 'نقدي', instapay: 'إنستا باي', wallet: 'محفظة إلكترونية', card: 'بطاقة' } as Record<string, string>)[String(updatedAppointment.paymentMethod || 'cash')] || String(updatedAppointment.paymentMethod || 'نقدي'),
            })] : []),
            createServerNotification({
              clinicId: staff.clinicId,
              branchId: apptBranch,
              recipientType: 'patient',
              recipientTarget: patientPhone,
              type: 'payment_confirmed',
              title,
              body: bodyText,
              appointmentId,
              eventId,
            }),
            dispatchPatientPushNotification({
              clinicId: staff.clinicId,
              appointmentId,
              type: 'payment_confirmed',
              title,
              body: bodyText,
              url: `/clinic/${slug}/track/${appointmentId}`,
              eventId: `push_${eventId}`,
              urgency: 'normal',
              ttl: 3600,
            }),
          ]),
        'payment-confirm-notify'
      )
    }

    return NextResponse.json(
      {
        success: true,
        serverTime: now,
        message: 'تم تأكيد استلام الدفع بنجاح وتسجيله في الحسابات',
        appointment: updatedAppointment,
      },
      { headers: noStore }
    )
  } catch (err: any) {
    console.error('Error in payment confirm POST:', err)
    return NextResponse.json(
      { error: publicErrorMessage(err, 'فشل في تأكيد استلام الدفع، حاول مرة أخرى') },
      { status: 500, headers: noStore }
    )
  }
}

export const POST = withIdempotency('payments/confirm:POST', handlePOST)
