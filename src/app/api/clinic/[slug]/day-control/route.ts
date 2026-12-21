import { NextRequest, NextResponse } from 'next/server'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { sameOriginMutation } from '@/lib/server/push-access'
import {
  isFirestoreQuotaError,
  queryDocumentsByFields,
  readDocument,
  writeDocument,
} from '@/lib/server/firebase-rest'
import { fetchBranchesForClinic } from '@/lib/server/clinic-branches'
import { getOrHydrateDayFromRoom } from '@/lib/server/queue-room-client'
import { sendWpSenderMessage } from '@/lib/server/wp-sender'
import { getCairoDateString } from '@/lib/bookingCapacity'
import { buildShiftWhatsAppMessage, computeShiftMetrics } from '@/lib/shift-report'
import { withIdempotency } from '@/lib/server/idempotency'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'private, no-store, no-cache, must-revalidate' }
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/

type Staff = NonNullable<Awaited<ReturnType<typeof getCurrentClinicStaff>>>

/** Branches this staff member may act on for the selected branch filter. */
async function resolveBranches(staff: Staff, slug: string, requested: string): Promise<Array<Record<string, any>>> {
  const all = (await fetchBranchesForClinic(staff.clinicId, slug)) as unknown as Array<Record<string, any>>
  const locked = staff.user.role === 'assistant' && staff.user.branchId ? String(staff.user.branchId) : ''
  if (locked) return all.filter((b) => String(b.id) === locked)
  if (!requested || requested === 'all') return all
  return all.filter((b) => String(b.id) === requested)
}

function withDate(list: unknown, date: string, closed: boolean): string[] {
  const today = getCairoDateString()
  const keep = (Array.isArray(list) ? list : []).filter(
    (d): d is string => typeof d === 'string' && DATE_RE.test(d) && d >= today && d !== date,
  )
  return (closed ? [...keep, date] : keep).sort().slice(-30)
}

async function setBookingClosed(branches: Array<Record<string, any>>, date: string, closed: boolean, actor: string) {
  const now = new Date().toISOString()
  await Promise.all(
    branches.map((b) =>
      writeDocument(
        `branches/${b.id}`,
        {
          bookingClosedDates: withDate(b.bookingClosedDates, date, closed),
          bookingClosedUpdatedAt: now,
          bookingClosedUpdatedBy: actor,
        },
        true,
      ),
    ),
  )
}

/**
 * GET: is booking closed for this date (per branch) and was the drawer closed.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params
    const staff = await getCurrentClinicStaff(req, slug)
    if (!staff || staff.user.role === 'lab') {
      return NextResponse.json({ error: 'STAFF_SESSION_REQUIRED' }, { status: 401, headers: noStore })
    }
    const date = req.nextUrl.searchParams.get('date') || getCairoDateString()
    if (!DATE_RE.test(date)) return NextResponse.json({ error: 'INVALID_DATE' }, { status: 400, headers: noStore })
    const branches = await resolveBranches(staff, slug, req.nextUrl.searchParams.get('branchId') || 'all')
    const closedBranchIds = branches
      .filter((b) => Array.isArray(b.bookingClosedDates) && b.bookingClosedDates.includes(date))
      .map((b) => String(b.id))
    const shifts = await Promise.all(
      branches.map((b) => readDocument(`shift_closings/${staff.clinicId}_${b.id}_${date}`).catch(() => null)),
    )
    return NextResponse.json({
      success: true,
      date,
      bookingClosed: branches.length > 0 && closedBranchIds.length === branches.length,
      closedBranchIds,
      shiftClosed: shifts.some(Boolean),
      lastShift: shifts.filter(Boolean).sort((a: any, b: any) => String(b?.closedAt).localeCompare(String(a?.closedAt)))[0] || null,
    }, { headers: noStore })
  } catch (err) {
    const isQuota = isFirestoreQuotaError(err)
    console.error('[day-control GET] Failed:', isQuota ? 'QUOTA_EXHAUSTED' : err)
    return NextResponse.json({ error: isQuota ? 'FIRESTORE_QUOTA_EXHAUSTED' : 'DAY_CONTROL_FAILED' }, { status: isQuota ? 503 : 500, headers: noStore })
  }
}

/**
 * POST actions:
 * - close_booking / reopen_booking: "إغلاق الحجز اليوم" — no more bookings for
 *   the date; patients are offered the next open day.
 * - close_shift: save the cash-drawer closing, close booking for the day and
 *   send the report on WhatsApp to the doctor's personal number from the
 *   clinic's own linked number.
 */
async function handlePOST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    if (!sameOriginMutation(req)) {
      return NextResponse.json({ error: 'INVALID_ORIGIN' }, { status: 403, headers: noStore })
    }
    const { slug } = await params
    const staff = await getCurrentClinicStaff(req, slug)
    if (!staff || staff.user.role === 'lab') {
      return NextResponse.json({ error: 'STAFF_SESSION_REQUIRED' }, { status: 401, headers: noStore })
    }
    const body = await req.json().catch(() => ({}))
    const action = String(body?.action || '')
    const date = typeof body?.date === 'string' && DATE_RE.test(body.date) ? body.date : getCairoDateString()
    const requestedBranch = typeof body?.branchId === 'string' && (body.branchId === 'all' || ID_RE.test(body.branchId)) ? body.branchId : 'all'
    const actor = String(staff.user.name || (staff.user.role === 'doctor' ? 'الدكتور' : 'الاستقبال'))

    if (date < getCairoDateString()) {
      return NextResponse.json({ error: 'PAST_DATE' }, { status: 400, headers: noStore })
    }
    const branches = await resolveBranches(staff, slug, requestedBranch)
    if (!branches.length) {
      return NextResponse.json({ error: 'BRANCH_NOT_FOUND' }, { status: 404, headers: noStore })
    }

    if (action === 'close_booking' || action === 'reopen_booking') {
      await setBookingClosed(branches, date, action === 'close_booking', actor)
      return NextResponse.json({ success: true, date, bookingClosed: action === 'close_booking', branchIds: branches.map((b) => b.id) }, { headers: noStore })
    }

    if (action !== 'close_shift') {
      return NextResponse.json({ error: 'INVALID_ACTION' }, { status: 400, headers: noStore })
    }

    const branchIds = new Set(branches.map((b) => String(b.id)))
    const warm = await getOrHydrateDayFromRoom(staff.clinicId, date).catch(() => null)
    const dayAppts: Array<Record<string, any>> = warm
      ? warm.appointments
      : await queryDocumentsByFields('appointments', { clinic_id: staff.clinicId, date }, 300)
    const allBranches = requestedBranch === 'all' && !(staff.user.role === 'assistant' && staff.user.branchId)
    const scoped = dayAppts.filter(
      (a) => a.date === date && (allBranches || branchIds.has(String(a.branch_id || a.branchId || ''))),
    )

    const pettyExpenses = Math.max(0, Math.min(10_000_000, Number(body?.pettyExpenses) || 0))
    const metrics = computeShiftMetrics(scoped, pettyExpenses)
    const staffName = String(body?.staffName || actor).trim().slice(0, 80) || actor
    const expenseNotes = String(body?.expenseNotes || '').trim().slice(0, 500)
    const closingNotes = String(body?.closingNotes || '').trim().slice(0, 500)
    const branchName = allBranches || branches.length > 1
      ? 'كل الفروع'
      : String(branches[0]?.name || 'الفرع الرئيسي')
    const now = new Date()
    const time = new Intl.DateTimeFormat('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Africa/Cairo' }).format(now)
    const message = buildShiftWhatsAppMessage({
      clinicName: String(staff.clinic?.clinicName || staff.clinic?.name || ''),
      branchName,
      date,
      time,
      staffName,
      metrics,
      expenseNotes,
      closingNotes,
    })

    // 1. Save the closing (one per branch/day; a second close overwrites it).
    const record = {
      clinicId: staff.clinicId,
      date,
      branchIds: [...branchIds],
      branchName,
      staffName,
      closedBy: actor,
      closedByRole: staff.user.role,
      closedAt: now.toISOString(),
      metrics,
      expenseNotes,
      closingNotes,
    }
    await Promise.all(
      [...branchIds].map((id) => writeDocument(`shift_closings/${staff.clinicId}_${id}_${date}`, { ...record, branchId: id }, true)),
    )

    // 2. End the day: no more bookings for it.
    await setBookingClosed(branches, date, true, actor)

    // 3. WhatsApp the doctor's personal number from the clinic's linked number.
    const doctorPhone = String(staff.clinic?.doctorPhone || staff.clinic?.doctorWhatsapp || '').trim()
    let whatsapp: { sent: boolean; reason?: string } = { sent: false, reason: 'NO_DOCTOR_PHONE' }
    if (doctorPhone.replace(/\D/g, '').length >= 10) {
      const cfg = await readDocument(`clinic_whatsapp_configs/${staff.clinicId}`).catch(() => null)
      if (!cfg?.sessionId) {
        whatsapp = { sent: false, reason: 'WHATSAPP_NOT_LINKED' }
      } else {
        const res = await sendWpSenderMessage({
          clinicId: staff.clinicId,
          phone: doctorPhone,
          message,
          idempotencyKey: `shift_close_${staff.clinicId}_${[...branchIds].sort().join('-')}_${date}_${Math.floor(Date.now() / 60_000)}`,
          persistedSessionStatus: typeof cfg.sessionStatus === 'string' ? cfg.sessionStatus : undefined,
          persistedConfig: {
            clinicId: staff.clinicId,
            sessionId: typeof cfg.sessionId === 'string' ? cfg.sessionId : null,
            senderNumber: typeof cfg.senderNumber === 'string' ? cfg.senderNumber : null,
          },
        }).catch(() => null)
        whatsapp = res?.ok ? { sent: true } : { sent: false, reason: res?.errorClass || res?.error || 'SEND_FAILED' }
      }
    }
    await Promise.all(
      [...branchIds].map((id) =>
        writeDocument(`shift_closings/${staff.clinicId}_${id}_${date}`, { whatsappSent: whatsapp.sent, whatsappReason: whatsapp.reason || null }, true).catch(() => null),
      ),
    )

    return NextResponse.json({
      success: true,
      date,
      metrics,
      bookingClosed: true,
      whatsapp,
      // Lets the screen fall back to opening WhatsApp by hand.
      message: whatsapp.sent ? undefined : message,
      doctorPhone: whatsapp.sent ? undefined : doctorPhone || undefined,
    }, { headers: noStore })
  } catch (err) {
    const isQuota = isFirestoreQuotaError(err)
    console.error('[day-control POST] Failed:', isQuota ? 'QUOTA_EXHAUSTED' : err)
    return NextResponse.json({ error: isQuota ? 'FIRESTORE_QUOTA_EXHAUSTED' : 'DAY_CONTROL_FAILED' }, { status: isQuota ? 503 : 500, headers: noStore })
  }
}

export const POST = withIdempotency('day-control:POST', handlePOST)
