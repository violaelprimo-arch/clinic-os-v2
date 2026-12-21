import 'server-only'
import {
  createAtomicAppointmentServer,
  queryDocumentsByFields,
  readDocument,
  writeDocument,
} from '@/lib/server/firebase-rest'
import {
  getOrHydrateDayFromRoom,
  removeAppointmentFromRoom,
  upsertAppointmentInRoom,
} from '@/lib/server/queue-room-client'
import { createServerNotification } from '@/lib/server/clinic-notifications'
import { scheduleBackgroundTask } from '@/lib/server/background-task'
import {
  handleAppointmentCancelled,
  handleAppointmentRescheduled,
} from '@/lib/server/whatsapp-scheduler'
import {
  CAPACITY_FULL_MESSAGE,
  isAppointmentActive,
  validateBookingAvailability,
  clinicServiceIdOf,
} from '@/lib/bookingCapacity'
import { resolveAppointmentFinancials } from '@/lib/financial-reporting'

export type ChangeActor = 'patient' | 'staff'

/** Statuses a patient (or reception) may still cancel or move. */
export const CHANGEABLE_STATUSES = new Set(['waiting', 'skipped', 'no_show', 'pending', ''])

export function isAppointmentChangeable(appt: Record<string, any> | null | undefined): boolean {
  if (!appt) return false
  return CHANGEABLE_STATUSES.has(String(appt.status || ''))
}

/** Money the patient already paid (or sent by transfer) that reception may have to return. */
export function refundableAmount(appt: Record<string, any>): number {
  const fin = resolveAppointmentFinancials(appt)
  if (fin.isPendingVerification) {
    return Math.max(0, Number(appt.paymentDetails?.expectedAmount ?? fin.netPrice) || 0)
  }
  return fin.paidAmt
}

function egp(value: number): string {
  return `${Math.round(value * 100) / 100} ج.م`
}

export async function cancelAppointmentWithRefund(params: {
  clinicId: string
  clinic?: Record<string, any> | null
  appointmentId: string
  appointment: Record<string, any>
  actor: ChangeActor
  actorName?: string
  reason?: string
}): Promise<Record<string, any>> {
  const { clinicId, appointmentId, appointment } = params
  const now = new Date().toISOString()
  const refund = refundableAmount(appointment)
  const patch: Record<string, unknown> = {
    status: 'cancelled',
    cancelledAt: now,
    cancelledBy: params.actor,
    cancelledByName: params.actorName || null,
    cancelReason: params.reason ? String(params.reason).slice(0, 300) : null,
    updatedAt: now,
  }
  if (refund > 0) {
    // Reception decides: return the money, then mark the refund done
    // (collect_refund in appointments/manage sets paymentStatus=refunded).
    patch.refundStatus = 'pending'
    patch.refundDueAmount = refund
  }

  await writeDocument(`appointments/${appointmentId}`, patch, true)
  const updated: Record<string, any> = { ...appointment, ...patch, id: appointmentId }

  await upsertAppointmentInRoom({
    clinicId,
    date: String(updated.date || ''),
    appointment: updated,
    clinic: params.clinic || undefined,
    commitIso: now,
    notifyChanged: true,
  }).catch(() => null)

  if (params.actor === 'patient') {
    const name = String(appointment.patientName || 'مريض')
    const ticket = appointment.queue_number ? ` (دور #${appointment.queue_number})` : ''
    await createServerNotification({
      clinicId,
      branchId: String(appointment.branch_id || appointment.branchId || '') || undefined,
      recipientType: 'staff',
      recipientTarget: clinicId,
      title: refund > 0 ? 'مريض لغى الكشف ومحتاج يسترد فلوسه' : 'مريض لغى الكشف',
      body:
        refund > 0
          ? `${name}${ticket} لغى كشف ${appointment.date || ''}. كان دافع ${egp(refund)}، رجّعله المبلغ وسجّل الاسترداد من لوحة الاستقبال.`
          : `${name}${ticket} لغى كشف ${appointment.date || ''} من صفحة متابعة الدور.`,
      type: refund > 0 ? 'refund_request' : 'appointment_cancelled',
      eventId: `patient_cancel_${appointmentId}`,
      appointmentId,
    }).catch(() => null)
  }

  scheduleBackgroundTask(() => handleAppointmentCancelled(appointmentId), 'whatsapp-appointment-cancel')
  return updated
}

export type MoveResult =
  | { ok: true; appointment: Record<string, any> }
  | { ok: false; status: number; error: string; nextAvailableDate?: string | null }

/**
 * Move an appointment to another day: checks that day is open and has room,
 * gives a fresh ticket number from that day's counter, takes it off the old
 * day's live queue and tells reception when the patient did it.
 */
export async function moveAppointmentToDate(params: {
  clinicId: string
  clinicSlug: string
  clinic: Record<string, any>
  appointmentId: string
  appointment: Record<string, any>
  newDate: string
  newTime?: string
  actor: ChangeActor
}): Promise<MoveResult> {
  const { clinicId, clinic, appointmentId, appointment, newDate } = params
  if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate)) {
    return { ok: false, status: 400, error: 'INVALID_RESCHEDULE_DATE' }
  }
  const oldDate = String(appointment.date || '')
  const branchId = String(appointment.branch_id || appointment.branchId || '')
  const branch = branchId ? await readDocument(`branches/${branchId}`).catch(() => null) : null

  const warmDay = await getOrHydrateDayFromRoom(clinicId, newDate).catch(() => null)
  const dayAppts: Array<Record<string, any>> = warmDay
    ? warmDay.appointments
    : await queryDocumentsByFields('appointments', { clinic_id: clinicId, date: newDate }, 250)
  const scoped = dayAppts.filter(
    (a) =>
      String(a.id) !== appointmentId &&
      a.date === newDate &&
      (!branchId || String(a.branch_id || a.branchId || '') === branchId),
  )
  const active = scoped.filter((a) => isAppointmentActive(a.status))

  if (newDate !== oldDate) {
    const validation = validateBookingAvailability({
      bookingDate: newDate,
      clinic,
      branch,
      hasMultipleBranches: Boolean(clinic?.branchesEnabled),
      currentActiveBookings: active.length,
      isRtl: true,
      serviceId: clinicServiceIdOf(appointment, clinic),
    })
    if (!validation.isValid) {
      return {
        ok: false,
        status: 409,
        error: validation.error || CAPACITY_FULL_MESSAGE,
        nextAvailableDate: validation.nextAvailableDate || null,
      }
    }
  }

  const now = new Date().toISOString()
  const nextTime = typeof params.newTime === 'string' ? params.newTime.trim().slice(0, 32) : ''
  const scheduleVersion = Number(appointment.scheduleVersion || 1) + 1
  const { id: _ignored, ...base } = appointment
  const moved: Record<string, any> = {
    ...base,
    date: newDate,
    status: 'waiting',
    time: nextTime || (newDate === oldDate ? appointment.time : 'حسب الدور') || 'حسب الدور',
    whatsappReminderTime: nextTime || appointment.whatsappReminderTime || null,
    whatsappHasFixedTime: Boolean(nextTime || appointment.whatsappHasFixedTime),
    scheduleVersion,
    rescheduledAt: now,
    rescheduledBy: params.actor,
    previousDate: oldDate || null,
    previousQueueNumber: appointment.queue_number ?? null,
    queueRank: null,
    queueRankedAt: null,
    attendance: null,
    postponedCount: 0,
    updatedAt: now,
  }

  let queueNumber = Number(appointment.queue_number) || 0
  if (newDate !== oldDate) {
    const observedMax = Math.max(0, ...scoped.map((a) => Number(a.queue_number) || 0))
    // The capacity was checked above; pass 0 so the counter does not block a
    // move that the validator already allowed.
    const res = await createAtomicAppointmentServer(moved, 0, active.length, observedMax, {
      existingId: appointmentId,
    })
    queueNumber = res.queueNumber
    moved.queue_number = queueNumber
  } else {
    await writeDocument(`appointments/${appointmentId}`, moved, true)
  }
  const updated: Record<string, any> = { ...moved, id: appointmentId, queue_number: queueNumber }

  if (oldDate && oldDate !== newDate) {
    await removeAppointmentFromRoom({ clinicId, date: oldDate, appointmentId, commitIso: now }).catch(() => null)
  }
  await upsertAppointmentInRoom({
    clinicId,
    date: newDate,
    appointment: updated,
    clinic,
    commitIso: now,
    notifyChanged: true,
  }).catch(() => null)

  if (params.actor === 'patient') {
    const refund = refundableAmount(appointment)
    await createServerNotification({
      clinicId,
      branchId: branchId || undefined,
      recipientType: 'staff',
      recipientTarget: clinicId,
      title: 'مريض غيّر ميعاد الكشف',
      body: `${appointment.patientName || 'مريض'} نقل كشفه من ${oldDate} إلى ${newDate} (دور جديد #${queueNumber}).${
        refund > 0 ? ` دافع ${egp(refund)} وفلوسه محسوبة على الميعاد الجديد.` : ''
      }`,
      type: 'appointment_rescheduled',
      eventId: `patient_reschedule_${appointmentId}_${scheduleVersion}`,
      appointmentId,
    }).catch(() => null)
  }

  scheduleBackgroundTask(
    () =>
      handleAppointmentRescheduled({
        clinicId,
        clinicSlug: params.clinicSlug,
        clinicName: String(clinic?.clinicName || clinic?.name || ''),
        doctorName: String(clinic?.doctorName || ''),
        branchName: String(updated.branchName || ''),
        appointmentId,
        patientName: String(updated.patientName || 'المريض'),
        patientPhone: String(updated.phone || ''),
        newDate,
        newTime: String(updated.whatsappReminderTime || updated.time || ''),
        whatsappConsent: Boolean(updated.whatsappConsent),
        whatsappConsentPreferences: updated.whatsappConsentPreferences,
        scheduleVersion,
        hasFixedTime: Boolean(updated.whatsappHasFixedTime),
        clinicDoc: clinic,
      }),
    'whatsapp-reschedule',
  )

  return { ok: true, appointment: updated }
}
