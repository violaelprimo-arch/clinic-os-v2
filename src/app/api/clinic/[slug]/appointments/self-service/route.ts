import { NextRequest, NextResponse } from 'next/server'
import { verifySessionToken } from '@/lib/auth-crypto'
import { sameOriginMutation } from '@/lib/server/push-access'
import { isFirestoreQuotaError, queryDocumentsByFields, readDocument } from '@/lib/server/firebase-rest'
import { getOrHydrateDayFromRoom } from '@/lib/server/queue-room-client'
import { checkEdgeRateLimit, getClientIp } from '@/lib/server/edge-resilience'
import {
  cancelAppointmentWithRefund,
  isAppointmentChangeable,
  moveAppointmentToDate,
  refundableAmount,
} from '@/lib/server/appointment-changes'
import {
  buildBookingCalendar,
  clinicServiceIdOf,
  getCairoDateString,
  isAppointmentActive,
  resolveEffectiveDailyLimit,
} from '@/lib/bookingCapacity'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'private, no-store, no-cache, must-revalidate' }
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/

/** Last 9 digits: the same for 010..., +2010... and 002010... */
function phoneKey(value: unknown): string {
  const digits = String(value || '').replace(/\D/g, '')
  return digits.length >= 8 ? digits.slice(-9) : ''
}

async function loadScoped(slug: string, appointmentId: string) {
  const appt = await readDocument(`appointments/${appointmentId}`)
  if (!appt) return null
  const clinicId = String(appt.clinic_id || appt.clinicId || '')
  const clinic = clinicId ? await readDocument(`clinics/${clinicId}`) : null
  if (!clinic || (clinic.slug !== slug && clinicId !== slug)) return null
  return { appt: appt as Record<string, any>, clinic: { ...clinic, id: clinicId } as Record<string, any>, clinicId }
}

/**
 * GET: days the patient can move this booking to (same branch, next 14 days).
 * The tracking link is the only key needed: no patient data is returned.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params
    const appointmentId = req.nextUrl.searchParams.get('appointmentId') || ''
    if (!ID_RE.test(appointmentId)) {
      return NextResponse.json({ error: 'INVALID_APPOINTMENT_ID' }, { status: 400, headers: noStore })
    }
    const rl = checkEdgeRateLimit({ key: `self-service-days:${getClientIp(req)}`, limit: 30, windowMs: 60_000 })
    if (!rl.allowed) return NextResponse.json({ error: 'RATE_LIMITED' }, { status: 429, headers: noStore })

    const scoped = await loadScoped(slug, appointmentId)
    if (!scoped) return NextResponse.json({ error: 'APPOINTMENT_NOT_FOUND' }, { status: 404, headers: noStore })
    const { appt, clinic, clinicId } = scoped
    const branchId = String(appt.branch_id || appt.branchId || '')
    const branch = (branchId ? await readDocument(`branches/${branchId}`).catch(() => null) : null) as Record<string, any> | null
    const limit = resolveEffectiveDailyLimit(clinic, branch, Boolean(clinic.branchesEnabled))

    const today = getCairoDateString()
    const dailyCounts: Record<string, number> = {}
    if (limit > 0) {
      const days = Array.from({ length: 14 }, (_, i) => getCairoDateString(new Date(Date.now() + i * 86_400_000)))
      await Promise.all(days.map(async (day) => {
        const warm = await getOrHydrateDayFromRoom(clinicId, day).catch(() => null)
        const items = warm
          ? warm.appointments
          : await queryDocumentsByFields('appointments', { clinic_id: clinicId, date: day }, 250).catch(() => [])
        dailyCounts[day] = items.filter((a: any) =>
          String(a.id) !== appointmentId && isAppointmentActive(a.status) &&
          (!branchId || String(a.branch_id || a.branchId || '') === branchId)).length
      }))
    }

    const calendar = buildBookingCalendar({
      startDateStr: today,
      maxDaysToScan: 14,
      targetCount: 14,
      limit,
      dailyCounts,
      clinic,
      branch,
      isRtl: req.nextUrl.searchParams.get('lang') !== 'en',
      serviceId: clinicServiceIdOf(appt, clinic),
    })
    return NextResponse.json({
      success: true,
      changeable: isAppointmentChangeable(appt),
      currentDate: appt.date || null,
      paidAmount: refundableAmount(appt),
      days: calendar.map((d) => ({
        date: d.dateStr,
        label: d.label,
        subLabel: d.subLabel,
        selectable: d.isSelectable && d.dateStr !== appt.date,
        statusLabel: d.statusLabel,
      })),
    }, { headers: noStore })
  } catch (err) {
    const isQuota = isFirestoreQuotaError(err)
    console.error('[appointments/self-service GET] Failed:', isQuota ? 'QUOTA_EXHAUSTED' : err)
    return NextResponse.json({ error: isQuota ? 'FIRESTORE_QUOTA_EXHAUSTED' : 'SELF_SERVICE_FAILED' }, { status: isQuota ? 503 : 500, headers: noStore })
  }
}

/**
 * POST: the patient cancels or moves their own booking from the tracking page.
 * Proof of ownership: the mobile number on the booking (or a patient session).
 * Reception gets a notification, with the amount to refund when it was paid.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    if (!sameOriginMutation(req)) {
      return NextResponse.json({ error: 'INVALID_ORIGIN' }, { status: 403, headers: noStore })
    }
    const { slug } = await params
    const rl = checkEdgeRateLimit({ key: `self-service:${getClientIp(req)}`, limit: 10, windowMs: 10 * 60_000 })
    if (!rl.allowed) return NextResponse.json({ error: 'RATE_LIMITED' }, { status: 429, headers: noStore })

    const body = await req.json().catch(() => ({}))
    const appointmentId = String(body?.appointmentId || '')
    const action = String(body?.action || '')
    if (!ID_RE.test(appointmentId) || !['cancel', 'reschedule'].includes(action)) {
      return NextResponse.json({ error: 'INVALID_REQUEST' }, { status: 400, headers: noStore })
    }

    const scoped = await loadScoped(slug, appointmentId)
    if (!scoped) return NextResponse.json({ error: 'APPOINTMENT_NOT_FOUND' }, { status: 404, headers: noStore })
    const { appt, clinic, clinicId } = scoped
    const apptPhone = phoneKey(appt.phone || appt.patientPhone)

    let authorized = Boolean(apptPhone) && phoneKey(body?.phone) === apptPhone
    if (!authorized) {
      const token = req.cookies.get('patient_session')?.value || ''
      if (token) {
        const verified = await verifySessionToken(token)
        authorized = Boolean(
          verified.valid &&
          verified.payload?.role === 'patient' &&
          String(verified.payload?.clinicId || '') === clinicId &&
          apptPhone && phoneKey(verified.payload?.phone) === apptPhone,
        )
      }
    }
    if (!authorized) {
      return NextResponse.json({ error: 'PHONE_MISMATCH' }, { status: 403, headers: noStore })
    }
    if (!isAppointmentChangeable(appt)) {
      return NextResponse.json({ error: 'APPOINTMENT_CANNOT_BE_CHANGED' }, { status: 409, headers: noStore })
    }

    if (action === 'cancel') {
      const updated = await cancelAppointmentWithRefund({
        clinicId,
        clinic,
        appointmentId,
        appointment: appt,
        actor: 'patient',
        actorName: String(appt.patientName || ''),
        reason: typeof body?.reason === 'string' ? body.reason : undefined,
      })
      return NextResponse.json({
        success: true,
        status: updated.status,
        refundDueAmount: Number(updated.refundDueAmount || 0),
      }, { headers: noStore })
    }

    const result = await moveAppointmentToDate({
      clinicId,
      clinicSlug: slug,
      clinic,
      appointmentId,
      appointment: appt,
      newDate: String(body?.newDate || ''),
      actor: 'patient',
    })
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, nextAvailableDate: result.nextAvailableDate || null },
        { status: result.status, headers: noStore },
      )
    }
    return NextResponse.json({
      success: true,
      date: result.appointment.date,
      queueNumber: result.appointment.queue_number,
    }, { headers: noStore })
  } catch (err) {
    const isQuota = isFirestoreQuotaError(err)
    console.error('[appointments/self-service POST] Failed:', isQuota ? 'QUOTA_EXHAUSTED' : err)
    return NextResponse.json({ error: isQuota ? 'FIRESTORE_QUOTA_EXHAUSTED' : 'SELF_SERVICE_FAILED' }, { status: isQuota ? 503 : 500, headers: noStore })
  }
}
