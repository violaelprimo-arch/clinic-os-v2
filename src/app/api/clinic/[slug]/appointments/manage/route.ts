import { NextRequest, NextResponse } from 'next/server'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { sameOriginMutation } from '@/lib/server/push-access'
import { isFirestoreQuotaError, readDocument, writeDocument } from '@/lib/server/firebase-rest'
import { upsertAppointmentInRoom } from '@/lib/server/queue-room-client'
import {
  handleAppointmentRescheduled,
  enqueueDocumentWhatsAppJob,
  computeDocumentContentHash,
  scheduleFollowUpReminder,
} from '@/lib/server/whatsapp-scheduler'
import { scheduleBackgroundTask } from '@/lib/server/background-task'
import { withIdempotency } from '@/lib/server/idempotency'
import { getOrHydrateDayFromRoom } from '@/lib/server/queue-room-client'
import {
  cancelAppointmentWithRefund,
  isAppointmentChangeable,
  moveAppointmentToDate,
  refundableAmount,
} from '@/lib/server/appointment-changes'
import { sortQueue } from '@/lib/queueCalculations'
import { resolveAppointmentFinancials } from '@/lib/financial-reporting'
import {
  billFields,
  computeAppointmentBill,
  hasExtendedBill,
  normalizeExtraLines,
} from '@/lib/appointment-billing'
import { answerPaymentCheck, type PaymentCheck } from '@/lib/payment-gate'
import { executeQueueTransition } from '@/lib/server/queue-transition'
import { createServerNotification } from '@/lib/server/clinic-notifications'

export const dynamic = 'force-dynamic'

const noStore = {
  'Cache-Control': 'private, no-store, no-cache, must-revalidate',
}

type ManageAction =
  | 'edit_turn'
  | 'reject_payment'
  | 'discount'
  | 'reschedule'
  | 'save_clinical_vitals'
  | 'set_complaint'
  | 'cancel'
  | 'set_attendance'
  | 'collect_refund'
  | 'set_billing'
  | 'payment_check'

const MANAGE_ACTIONS: ManageAction[] = [
  'edit_turn', 'reject_payment', 'discount', 'reschedule', 'save_clinical_vitals',
  'set_complaint', 'cancel', 'set_attendance', 'collect_refund', 'set_billing', 'payment_check',
]

/** "Didn't show up" moves the patient back this many places in the waiting line. */
const NO_SHOW_POSTPONE_PLACES = 3

/** Longest chief complaint kept on an appointment (booking form, reception, doctor). */
const MAX_COMPLAINT_LENGTH = 500

async function handlePOST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    if (!sameOriginMutation(req)) {
      return NextResponse.json({ error: 'INVALID_ORIGIN' }, { status: 403, headers: noStore })
    }

    const { slug } = await params
    const staff = await getCurrentClinicStaff(req, slug)
    if (!staff) {
      return NextResponse.json({ error: 'STAFF_SESSION_REQUIRED' }, { status: 401, headers: noStore })
    }

    const body = await req.json().catch(() => ({}))
    const appointmentId = String(body?.appointmentId || '')
    const action = String(body?.action || '') as ManageAction
    if (
      !/^[A-Za-z0-9_-]{1,128}$/.test(appointmentId) ||
      !MANAGE_ACTIONS.includes(action)
    ) {
      return NextResponse.json({ error: 'INVALID_APPOINTMENT_ACTION' }, { status: 400, headers: noStore })
    }

    const apptData = await readDocument(`appointments/${appointmentId}`)
    if (!apptData || ![apptData.clinic_id, apptData.clinicId].includes(staff.clinicId)) {
      return NextResponse.json({ error: 'APPOINTMENT_NOT_IN_CLINIC' }, { status: 404, headers: noStore })
    }

    const apptBranch = String(apptData.branch_id || apptData.branchId || '')
    if (
      staff.user.role === 'assistant' &&
      staff.user.branchId &&
      staff.user.branchId !== apptBranch
    ) {
      return NextResponse.json({ error: 'BRANCH_ACCESS_DENIED' }, { status: 403, headers: noStore })
    }

    const now = new Date().toISOString()
    const actorName = String(staff.user.name || (staff.user.role === 'doctor' ? 'الدكتور' : 'الاستقبال'))

    if (action === 'cancel') {
      if (!isAppointmentChangeable(apptData)) {
        return NextResponse.json({ error: 'APPOINTMENT_CANNOT_BE_CANCELLED' }, { status: 409, headers: noStore })
      }
      const updated = await cancelAppointmentWithRefund({
        clinicId: staff.clinicId,
        clinic: staff.clinic,
        appointmentId,
        appointment: apptData,
        actor: 'staff',
        actorName,
        reason: typeof body?.reason === 'string' ? body.reason : undefined,
      })
      return NextResponse.json({ success: true, serverTime: now, appointment: updated }, { headers: noStore })
    }

    if (action === 'reschedule' && typeof body?.newDate === 'string' && body.newDate.trim() !== String(apptData.date || '')) {
      if (!isAppointmentChangeable(apptData)) {
        return NextResponse.json({ error: 'APPOINTMENT_CANNOT_BE_CHANGED' }, { status: 409, headers: noStore })
      }
      const moved = await moveAppointmentToDate({
        clinicId: staff.clinicId,
        clinicSlug: slug,
        clinic: staff.clinic,
        appointmentId,
        appointment: apptData,
        newDate: body.newDate.trim(),
        newTime: typeof body?.newTime === 'string' ? body.newTime : undefined,
        actor: 'staff',
      })
      if (!moved.ok) {
        return NextResponse.json(
          { error: moved.error, nextAvailableDate: moved.nextAvailableDate || null },
          { status: moved.status, headers: noStore },
        )
      }
      return NextResponse.json({ success: true, serverTime: now, appointment: moved.appointment }, { headers: noStore })
    }

    if (action === 'set_attendance') {
      const attendance = body?.attendance === 'present' ? 'present' : body?.attendance === 'absent' ? 'absent' : ''
      if (!attendance) {
        return NextResponse.json({ error: 'INVALID_ATTENDANCE' }, { status: 400, headers: noStore })
      }
      if (String(apptData.status || 'waiting') !== 'waiting') {
        return NextResponse.json({ error: 'ONLY_WAITING_PATIENTS' }, { status: 409, headers: noStore })
      }
      if (attendance === 'present') {
        const patch = { attendance: 'present', arrivedAt: now, updatedAt: now }
        await writeDocument(`appointments/${appointmentId}`, patch, true)
        const updated: Record<string, any> = { ...apptData, ...patch, id: appointmentId }
        await upsertAppointmentInRoom({
          clinicId: staff.clinicId, date: String(updated.date || ''), appointment: updated, clinic: staff.clinic, commitIso: now,
        }).catch(() => null)
        return NextResponse.json({ success: true, serverTime: now, appointment: updated, appointments: [updated] }, { headers: noStore })
      }

      // Absent: postpone the turn a few places, keep the ticket number.
      const date = String(apptData.date || '')
      const day = await getOrHydrateDayFromRoom(staff.clinicId, date).catch(() => null)
      const dayAppts: Array<Record<string, any>> = day?.appointments || [apptData as Record<string, any>]
      const branch = String(apptData.branch_id || apptData.branchId || '')
      const line = sortQueue(
        dayAppts
          .map((a) => (String(a.id) === appointmentId ? { ...apptData, ...a, id: appointmentId } : a))
          .filter((a) => String(a.branch_id || a.branchId || '') === branch),
        staff.clinic,
      ).filter((a: any) => !a.priorityNext)
      const ids: string[] = line.map((a: any) => String(a.id))
      if (!ids.includes(appointmentId)) ids.push(appointmentId)
      const from = ids.indexOf(appointmentId)
      ids.splice(from, 1)
      ids.splice(Math.min(ids.length, from + NO_SHOW_POSTPONE_PLACES), 0, appointmentId)

      const byId = new Map(dayAppts.map((a) => [String(a.id), a]))
      const updatedList: Array<Record<string, any>> = []
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i]
        const isTarget = id === appointmentId
        const patch: Record<string, unknown> = { queueRank: i, queueRankedAt: now, updatedAt: now }
        if (isTarget) {
          patch.attendance = 'absent'
          patch.postponedAt = now
          patch.postponedCount = Number(apptData.postponedCount || 0) + 1
        }
        await writeDocument(`appointments/${id}`, patch, true)
        const merged = { ...(isTarget ? apptData : byId.get(id) || {}), ...patch, id }
        await upsertAppointmentInRoom({
          clinicId: staff.clinicId, date, appointment: merged, clinic: staff.clinic, commitIso: now,
        }).catch(() => null)
        updatedList.push(merged)
      }
      const target = updatedList.find((a) => a.id === appointmentId)
      return NextResponse.json({
        success: true,
        serverTime: now,
        appointment: target,
        appointments: updatedList,
        movedBy: Math.min(NO_SHOW_POSTPONE_PLACES, ids.length - 1 - from),
      }, { headers: noStore })
    }

    if (action === 'collect_refund') {
      const refund = Number(apptData.refundDueAmount || refundableAmount(apptData) || 0)
      const patch = {
        paymentStatus: 'refunded',
        refundAmount: refund,
        refundStatus: 'done',
        refundedAt: now,
        refundedBy: actorName,
        updatedAt: now,
      }
      await writeDocument(`appointments/${appointmentId}`, patch, true)
      const updated: Record<string, any> = { ...apptData, ...patch, id: appointmentId }
      await upsertAppointmentInRoom({
        clinicId: staff.clinicId, date: String(updated.date || ''), appointment: updated, clinic: staff.clinic, commitIso: now,
      }).catch(() => null)
      return NextResponse.json({ success: true, serverTime: now, appointment: updated }, { headers: noStore })
    }

    if (action === 'set_billing') {
      if (['cancelled', 'refunded'].includes(String(apptData.status || ''))) {
        return NextResponse.json({ error: 'APPOINTMENT_CLOSED' }, { status: 409, headers: noStore })
      }
      const previous = resolveAppointmentFinancials(apptData)
      const lines = normalizeExtraLines(body?.extraServices).map((l) => ({
        ...l,
        addedBy: l.addedBy || (staff.user.role === 'doctor' ? 'doctor' : 'reception'),
        addedAt: l.addedAt || now,
      }))
      const invoiceDiscount =
        body?.invoiceDiscount && Number(body.invoiceDiscount.value) > 0
          ? {
              type: body.invoiceDiscount.type === 'percentage' ? 'percentage' : 'fixed',
              value: Math.max(0, Number(body.invoiceDiscount.value) || 0),
            }
          : null
      const bill = computeAppointmentBill({ ...apptData, extraServices: lines, invoiceDiscount })
      const patch: Record<string, unknown> = { ...billFields(bill), billUpdatedAt: now, billUpdatedBy: actorName, updatedAt: now }
      // Paid before the visit and more services were added: the rest is due on exit.
      if (previous.paidAmt > 0 && bill.netTotal > previous.paidAmt) {
        patch.paymentStatus = 'partial'
        patch.collectedAmount = previous.paidAmt
      } else if (previous.paidAmt > 0) {
        patch.paymentStatus = 'paid'
        patch.collectedAmount = bill.netTotal
      }
      await writeDocument(`appointments/${appointmentId}`, patch, true)
      const updated: Record<string, any> = { ...apptData, ...patch, id: appointmentId }
      await upsertAppointmentInRoom({
        clinicId: staff.clinicId, date: String(updated.date || ''), appointment: updated, clinic: staff.clinic, commitIso: now,
      }).catch(() => null)
      return NextResponse.json({ success: true, serverTime: now, appointment: updated, bill }, { headers: noStore })
    }

    let patch: Record<string, unknown>

    if (action === 'edit_turn') {
      const nextQueue = Number(body?.queueNumber)
      if (!Number.isFinite(nextQueue) || nextQueue < 1 || nextQueue > 5000) {
        return NextResponse.json({ error: 'INVALID_QUEUE_NUMBER' }, { status: 400, headers: noStore })
      }
      const nextServiceName =
        typeof body?.serviceName === 'string' && body.serviceName.trim()
          ? body.serviceName.trim().slice(0, 120)
          : String(apptData.serviceName || 'كشف')
      patch = {
        queue_number: Math.floor(nextQueue),
        serviceName: nextServiceName,
        isUrgent: Boolean(body?.isUrgent),
        updatedAt: now,
      }
    } else if (action === 'set_complaint') {
      // Reception and doctor can both record or correct the patient's complaint.
      if (typeof body?.chiefComplaint !== 'string') {
        return NextResponse.json({ error: 'INVALID_COMPLAINT' }, { status: 400, headers: noStore })
      }
      patch = {
        chiefComplaint: body.chiefComplaint.trim().slice(0, MAX_COMPLAINT_LENGTH),
        chiefComplaintUpdatedAt: now,
        chiefComplaintUpdatedBy: staff.user.role === 'doctor' ? 'doctor' : 'reception',
        updatedAt: now,
      }
    } else if (action === 'payment_check') {
      // Reception answers the doctor's "did this patient pay?" request.
      // "paid" is only accepted after the payment itself was recorded
      // (payments/confirm), so the money always goes through one path.
      const answer = body?.answer === 'paid' ? 'paid' : body?.answer === 'unpaid' ? 'unpaid' : ''
      if (!answer) {
        return NextResponse.json({ error: 'INVALID_PAYMENT_CHECK_ANSWER' }, { status: 400, headers: noStore })
      }
      if (answer === 'paid' && String(apptData.paymentStatus || '') !== 'paid') {
        return NextResponse.json({ error: 'PAYMENT_NOT_RECORDED' }, { status: 409, headers: noStore })
      }
      const check = answerPaymentCheck(apptData.paymentCheck as Partial<PaymentCheck> | null, answer, now, String(staff.user.name || 'reception'))
      if (answer === 'paid') {
        patch = { paymentCheck: check, updatedAt: now }
      } else {
        const status = String(apptData.status || 'waiting')
        if (['completed', 'cancelled', 'in_progress', 'examining'].includes(status)) {
          return NextResponse.json({ error: 'PATIENT_ALREADY_FINISHED' }, { status: 409, headers: noStore })
        }
        patch = {
          paymentCheck: check,
          status: 'skipped',
          skippedAt: now,
          skipReason: 'unpaid',
          priorityNext: false,
          updatedAt: now,
        }
      }
    } else if (action === 'reject_payment') {
      patch = {
        paymentStatus: 'unpaid',
        paymentRejectedAt: now,
        paymentRejectedBy: String(staff.user.name || 'staff'),
        updatedAt: now,
      }
    } else if (action === 'reschedule') {
      const nextDate = typeof body?.newDate === 'string' ? body.newDate.trim() : ''
      if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
        return NextResponse.json({ error: 'INVALID_RESCHEDULE_DATE' }, { status: 400, headers: noStore })
      }
      const nextTime = typeof body?.newTime === 'string' ? body.newTime.trim().slice(0, 32) : String(apptData.time || '')
      const nextVersion = Number(apptData.scheduleVersion || 1) + 1
      patch = {
        date: nextDate,
        time: nextTime || 'حسب الدور',
        whatsappReminderTime: typeof body?.newTime === 'string' && body.newTime.trim() ? body.newTime.trim() : (apptData.whatsappReminderTime || null),
        whatsappHasFixedTime: Boolean(typeof body?.newTime === 'string' && body.newTime.trim() ? true : apptData.whatsappHasFixedTime),
        scheduleVersion: nextVersion,
        rescheduledAt: now,
        updatedAt: now,
      }
    } else if (action === 'discount') {
      const origPrice = Number(apptData.originalPrice ?? apptData.servicePrice) || 0
      const discountType = body?.discountType === 'percentage' ? 'percentage' : 'fixed'
      const rawValue = Number(body?.discountValue)
      if (!Number.isFinite(rawValue) || rawValue < 0 || rawValue > 1000000) {
        return NextResponse.json({ error: 'INVALID_DISCOUNT_VALUE' }, { status: 400, headers: noStore })
      }
      let discountAmount = 0
      let newPrice = origPrice
      if (rawValue > 0) {
        discountAmount =
          discountType === 'percentage'
            ? (origPrice * Math.min(100, rawValue)) / 100
            : rawValue
        newPrice = Math.max(0, origPrice - discountAmount)
      }
      patch = {
        originalPrice: origPrice,
        servicePrice: newPrice,
        discount:
          rawValue > 0
            ? {
                type: discountType,
                value: discountType === 'percentage' ? Math.min(100, rawValue) : rawValue,
                amount: discountAmount,
                appliedAt: now,
              }
            : null,
        updatedAt: now,
      }
      if (hasExtendedBill(apptData)) {
        Object.assign(patch, billFields(computeAppointmentBill({ ...apptData, ...patch })))
      }
    } else {
      if (staff.user.role !== 'doctor') {
        return NextResponse.json({ error: 'DOCTOR_ROLE_REQUIRED' }, { status: 403, headers: noStore })
      }
      const nextPatch: Record<string, unknown> = { updatedAt: now }
      if (body?.vitalSigns !== undefined) {
        nextPatch.vitalSigns = body.vitalSigns && typeof body.vitalSigns === 'object' ? body.vitalSigns : null
      }
      if (typeof body?.allergies === 'string') {
        nextPatch.allergies = body.allergies.trim()
      }
      if (typeof body?.chronicDiseases === 'string') {
        nextPatch.chronicDiseases = body.chronicDiseases.trim()
      }
      if (typeof body?.chiefComplaint === 'string') {
        nextPatch.chiefComplaint = body.chiefComplaint.trim().slice(0, MAX_COMPLAINT_LENGTH)
      }
      if (typeof body?.medicalHistory === 'string') {
        nextPatch.medicalHistory = body.medicalHistory.trim()
      }
      if (typeof body?.followUpDate === 'string') {
        nextPatch.followUpDate = body.followUpDate.trim()
        nextPatch.nextVisitDate = body.followUpDate.trim()
      }
      patch = nextPatch
    }

    await writeDocument(`appointments/${appointmentId}`, patch, true)
    const updatedAppointment: Record<string, any> = { ...apptData, ...patch, id: appointmentId }

    await upsertAppointmentInRoom({
      clinicId: staff.clinicId,
      date: String(updatedAppointment.date || ''),
      appointment: updatedAppointment,
      clinic: staff.clinic,
      commitIso: now,
    }).catch(() => null)

    let calledIn = false
    if (action === 'payment_check') {
      const answer = updatedAppointment.paymentCheck?.status
      // Paid: the doctor was waiting for this patient, so call them in when the room is free.
      if (answer === 'paid' && ['waiting', 'skipped', 'no_show'].includes(String(updatedAppointment.status || 'waiting'))) {
        const started = await executeQueueTransition({
          slug,
          staff: { clinicId: staff.clinicId, user: { role: 'assistant', branchId: staff.user.branchId || null, name: String(staff.user.name || '') } },
          appointmentId,
          action: 'start',
          allowOverrideActive: false,
        }).catch(() => null)
        calledIn = Boolean(started && started.ok)
      }
      scheduleBackgroundTask(
        () =>
          createServerNotification({
            clinicId: staff.clinicId,
            branchId: apptBranch,
            recipientType: 'doctor',
            recipientTarget: 'doctor',
            type: 'payment_check_answer',
            title: answer === 'paid'
              ? `#${updatedAppointment.queue_number || ''} ${String(updatedAppointment.patientName || '')} دفع${calledIn ? ' ودخل' : ''}`
              : `#${updatedAppointment.queue_number || ''} ${String(updatedAppointment.patientName || '')} مدفعش واتخطّى دوره`,
            body: answer === 'paid'
              ? (calledIn ? 'الاستقبال أكد الدفع والمريض دخل الكشف.' : 'الاستقبال أكد الدفع. تقدر تدخّله دلوقتي.')
              : 'الاستقبال قال إن المريض مدفعش، فاتخطّى دوره لحد ما يدفع.',
            appointmentId,
            eventId: `pay_check_answer_${appointmentId}_${now.replace(/[^0-9]/g, '')}`,
          }),
        'payment-check-answer-notify',
      )
    }

    if (action === 'reschedule') {
      scheduleBackgroundTask(
        () =>
          handleAppointmentRescheduled({
            clinicId: staff.clinicId,
            clinicSlug: slug,
            clinicName: String(staff.clinic?.clinicName || staff.clinic?.name || ''),
            doctorName: String(staff.clinic?.doctorName || ''),
            branchName: String(updatedAppointment.branchName || ''),
            appointmentId,
            patientName: String(updatedAppointment.patientName || 'المريض'),
            patientPhone: String(updatedAppointment.phone || ''),
            newDate: String(updatedAppointment.date || ''),
            newTime: String(updatedAppointment.whatsappReminderTime || updatedAppointment.time || ''),
            whatsappConsent: Boolean(updatedAppointment.whatsappConsent),
            whatsappConsentPreferences: updatedAppointment.whatsappConsentPreferences,
            scheduleVersion: Number(updatedAppointment.scheduleVersion || 2),
            hasFixedTime: Boolean(updatedAppointment.whatsappHasFixedTime),
            clinicDoc: staff.clinic,
          }),
        'whatsapp-reschedule',
      )
    }

    if (action === 'save_clinical_vitals' && typeof body?.followUpDate === 'string') {
      scheduleBackgroundTask(
        () =>
          scheduleFollowUpReminder({
            clinicId: staff.clinicId,
            clinicSlug: slug,
            origin: req.nextUrl.origin,
            appointmentId,
            followUpDate: String(updatedAppointment.followUpDate || ''),
            appointment: updatedAppointment,
            clinicDoc: staff.clinic,
          }),
        'whatsapp-follow-up-reminder',
      )
    }

    if (action === 'discount') {
      const existingInv = await readDocument(`invoices/${appointmentId}`).catch(() => null)
      if (existingInv) {
        const discountVal = updatedAppointment.discount?.amount || 0
        const invoiceNumber = String(existingInv.invoiceNumber || `INV-${appointmentId.slice(-6).toUpperCase()}`)
        const nextHash = await computeDocumentContentHash({
          invoiceNumber,
          patientName: String(updatedAppointment.patientName || ''),
          patientPhone: String(updatedAppointment.phone || ''),
          serviceName: String(updatedAppointment.serviceName || 'كشف طبي'),
          originalPrice: Number(updatedAppointment.originalPrice ?? updatedAppointment.servicePrice ?? 0),
          discount: Number(discountVal),
          netTotal: Number(updatedAppointment.servicePrice ?? 0),
        })
        const nextVer = Number(existingInv.version || 1) + 1
        await writeDocument(
          `invoices/${appointmentId}`,
          {
            originalPrice: Number(updatedAppointment.originalPrice ?? updatedAppointment.servicePrice ?? 0),
            netTotal: Number(updatedAppointment.servicePrice ?? 0),
            discount: updatedAppointment.discount || 0,
            version: nextVer,
            contentHash: nextHash,
            updatedAt: now,
          },
          true,
        ).catch(() => null)
        const docUrl = new URL(`/clinic/${encodeURIComponent(slug)}/invoice/${encodeURIComponent(appointmentId)}`, req.nextUrl.origin).href
        scheduleBackgroundTask(
          () =>
            enqueueDocumentWhatsAppJob({
              clinicId: staff.clinicId,
              clinicSlug: slug,
              clinicName: String(staff.clinic?.clinicName || staff.clinic?.name || ''),
              doctorName: String(staff.clinic?.doctorName || ''),
              branchName: String(updatedAppointment.branchName || ''),
              type: 'invoice',
              documentId: appointmentId,
              documentRootKey: appointmentId,
              appointmentId,
              version: nextVer,
              contentHash: nextHash,
              documentUrl: docUrl,
              patientName: String(updatedAppointment.patientName || 'المريض'),
              patientPhone: String(updatedAppointment.phone || ''),
              appointmentDate: String(updatedAppointment.date || ''),
              consentRecord: updatedAppointment,
              clinicDoc: staff.clinic,
            }),
          'whatsapp-invoice-edit',
        )
      }
    }

    return NextResponse.json(
      {
        success: true,
        serverTime: now,
        appointment: calledIn ? { ...updatedAppointment, status: 'in_progress' } : updatedAppointment,
        ...(action === 'payment_check' ? { calledIn } : {}),
      },
      { headers: noStore },
    )
  } catch (err) {
    const isQuota = isFirestoreQuotaError(err)
    console.error('[appointments/manage] Failed:', isQuota ? 'QUOTA_EXHAUSTED' : err)
    return NextResponse.json(
      { error: isQuota ? 'FIRESTORE_QUOTA_EXHAUSTED' : 'APPOINTMENT_UPDATE_FAILED' },
      { status: isQuota ? 503 : 500, headers: noStore },
    )
  }
}

export const POST = withIdempotency('appointments/manage:POST', handlePOST)
