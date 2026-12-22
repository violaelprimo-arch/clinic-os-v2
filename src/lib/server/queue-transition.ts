import 'server-only'
import {
  readDocument,
  queryDocumentsByFields,
  commitDocumentPatches,
} from '@/lib/server/firebase-rest'
import { createServerNotification } from '@/lib/server/clinic-notifications'
import {
  buildPushTag,
  dispatchPatientPushNotification,
  getApproachingEventId,
  getTurnReadyEventId,
} from '@/lib/pushDispatcher'
import { computeEffectiveExamDurationMinutes } from '@/lib/examTimer'
import { getCairoDateString } from '@/lib/bookingCapacity'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'
import { sortQueue } from '@/lib/queueCalculations'
import { computeQueueWatermark, QueueWatermark } from '@/lib/queueSync'
import { buildPendingPaymentCheck, needsPaymentCheck } from '@/lib/payment-gate'
import { scheduleBackgroundTask, WaitUntilFn } from '@/lib/server/background-task'
import {
  getOrHydrateDayFromRoom,
  publishDaySnapshotToRoom,
} from '@/lib/server/queue-room-client'
import { cancelPendingAppointmentJobs, enqueueTransactionalWhatsApp, getClinicWhatsAppConfigForQueue, schedulePostVisitReview } from '@/lib/server/whatsapp-scheduler'

export type QueueTransitionAction =
  | 'start'
  | 'pause'
  | 'resume'
  | 'complete'
  | 'skip'
  | 'recall'
  | 'requeue'
  | 'no_show'

export interface QueueTransitionStaff {
  clinicId: string
  user: {
    role?: string
    branchId?: string | null
    name?: string | null
  }
}

export interface QueueTransitionDeps {
  readDocument: typeof readDocument
  queryDocumentsByFields: typeof queryDocumentsByFields
  commitDocumentPatches: typeof commitDocumentPatches
  createServerNotification: typeof createServerNotification
  dispatchPatientPushNotification: typeof dispatchPatientPushNotification
  scheduleBackgroundTask: typeof scheduleBackgroundTask
  waitUntil?: WaitUntilFn | null
  now?: () => number
  getToday?: () => string
}

const defaultDeps: QueueTransitionDeps = {
  readDocument,
  queryDocumentsByFields,
  commitDocumentPatches,
  createServerNotification,
  dispatchPatientPushNotification,
  scheduleBackgroundTask,
  now: () => Date.now(),
  getToday: getCairoDateString,
}

/** The owner can close patient notifications for a clinic; staff alerts stay. */
function withPatientAlertSwitch(deps: QueueTransitionDeps, clinic: Record<string, any> | null): QueueTransitionDeps {
  if (!clinic || isClinicFeatureEnabled(clinic, 'patientAlerts')) return deps
  const skip = async () => undefined as never
  return { ...deps, createServerNotification: skip, dispatchPatientPushNotification: skip }
}

const inClinic = (a: Record<string, any>, clinicId: string) =>
  (a.clinic_id || a.clinicId) === clinicId
const branch = (a: Record<string, any>) => String(a.branch_id || a.branchId || '')
const queueNumber = (a: Record<string, any>) => Number(a.queue_number || a.queueNumber || 0)

async function sendCalledPatient(
  clinicId: string,
  slug: string,
  appt: Record<string, any>,
  calledAction: 'start' | 'skip' | 'recall',
  calledAt: string,
  deps: QueueTransitionDeps,
) {
  const eventId = getTurnReadyEventId(appt, calledAction, calledAt)
  const tagSalt =
    calledAction === 'recall'
      ? calledAt.replace(/[^0-9]/g, '').slice(-8)
      : String(appt.requeuedAt || appt.skippedAt || appt.noShowAt || '0')
  const recipientPhone = String(appt.phone || appt.patientPhone || '').trim()
  const tasks: Promise<unknown>[] = [
    deps.dispatchPatientPushNotification({
      clinicId,
      appointmentId: String(appt.id),
      type: 'turn_ready',
      title: 'حان دورك الآن للدخول!',
      body: `رقم دورك #${queueNumber(appt)}. يرجى التوجه لغرفة الكشف.`,
      url: `/clinic/${slug}/track/${appt.id}`,
      tag: buildPushTag('turn_ready', String(appt.id), tagSalt),
      eventId,
      urgency: 'high',
      ttl: 600,
    }),
  ]
  if (recipientPhone) {
    tasks.push(
      deps.createServerNotification({
        clinicId,
        branchId: branch(appt),
        recipientType: 'patient',
        recipientTarget: recipientPhone,
        type: 'turn_ready',
        title: 'حان دورك الآن للدخول!',
        body: `رقم دورك #${queueNumber(appt)}. يرجى التوجه لغرفة الكشف.`,
        appointmentId: String(appt.id),
        eventId,
      }),
    )
  }
  await Promise.allSettled(tasks)
}

async function alertWaitingPatients(
  clinicId: string,
  slug: string,
  entries: Record<string, any>[],
  currentId: string,
  clinic: Record<string, any> | null,
  deps: QueueTransitionDeps,
) {
  const waiting = sortQueue(entries.filter((a) => a.id !== currentId), clinic)
  const batches: Promise<unknown>[] = []
  for (let i = 0; i < waiting.length && i < 5; i++) {
    const appt = waiting[i]
    const ahead = i + 1 // Includes current person in examination.
    const eventId = getApproachingEventId(appt, ahead)
    const recipientPhone = String(appt.phone || appt.patientPhone || '').trim()
    if (recipientPhone) {
      batches.push(
        deps.createServerNotification({
          clinicId,
          branchId: branch(appt),
          recipientType: 'patient',
          recipientTarget: recipientPhone,
          title: ahead === 1 ? 'أنت المريض التالي للدخول!' : `اقترب دورك: متبقي ${ahead}`,
          body: `متبقي أمامك ${ahead} في الانتظار، يرجى الاستعداد.`,
          type: 'approaching_turn',
          eventId,
          appointmentId: String(appt.id),
        }),
      )
    }
    batches.push(
      deps.dispatchPatientPushNotification({
        clinicId,
        appointmentId: String(appt.id),
        type: 'approaching_turn',
        title: ahead === 1 ? 'أنت المريض التالي للدخول!' : `اقترب دورك: متبقي ${ahead}`,
        body: 'يرجى مراجعة صفحة متابعة الدور والاستعداد للحضور.',
        url: `/clinic/${slug}/track/${appt.id}`,
        tag: buildPushTag('approaching_turn', String(appt.id), String(ahead)),
        eventId,
        urgency: 'high',
        ttl: 300,
      }),
    )
  }
  const results = await Promise.allSettled(batches)
  for (const result of results) {
    if (result.status === 'rejected') {
      console.warn(
        '[queue-transition] Notification delivery failed:',
        result.reason instanceof Error ? result.reason.message : 'UNKNOWN',
      )
    }
  }
}

export type QueueTransitionResponse =
  | {
      ok: true
      status: 200
      body: {
        success: true
        action: QueueTransitionAction
        date: string
        serverTime: string
        updatedIds: string[]
        calledId: string | null
        updatedAppointments: Record<string, any>[]
        appointments: Record<string, any>[]
        queueWatermark: QueueWatermark
        /** The doctor tried to call an unpaid patient: reception was asked instead. */
        paymentCheckRequestedId?: string | null
      }
    }
  | {
      ok: false
      status: 400 | 403 | 404 | 409 | 503
      error: string
    }

/**
 * Commit a clinic queue transition atomically, return the authoritative updated queue immediately,
 * and schedule patient Web Push + notification writes in the background without blocking UI updates.
 */
export async function executeQueueTransition(
  {
    slug,
    staff,
    appointmentId,
    action,
    allowOverrideActive = true,
  }: {
    slug: string
    staff: QueueTransitionStaff
    appointmentId: string
    action: QueueTransitionAction
    allowOverrideActive?: boolean
  },
  customDeps: Partial<QueueTransitionDeps> = {},
): Promise<QueueTransitionResponse> {
  const deps: QueueTransitionDeps = { ...defaultDeps, ...customDeps }
  const id = String(appointmentId || '')
  if (
    !/^[A-Za-z0-9_-]{1,128}$/.test(id) ||
    !(['start', 'pause', 'resume', 'complete', 'skip', 'recall', 'requeue', 'no_show'] as string[]).includes(action)
  ) {
    return { ok: false, status: 400, error: 'INVALID_QUEUE_TRANSITION' }
  }

  const nowMs = deps.now ? deps.now() : Date.now()
  const now = new Date(nowMs).toISOString()
  const today = deps.getToday ? deps.getToday() : getCairoDateString()

  const usesDefaultDataDeps =
    !customDeps.readDocument && !customDeps.queryDocumentsByFields

  // Prefer warm Durable Object SQLite snapshot so back-to-back transitions require
  // zero Firestore reads before committing the atomic write batch.
  let appt: Record<string, any> | null = null
  let records: Record<string, any>[] = []
  let clinicDoc: Record<string, any> | null = null

  const warmRoom = usesDefaultDataDeps
    ? await getOrHydrateDayFromRoom(staff.clinicId, today).catch(() => null)
    : null

  if (warmRoom) {
    records = warmRoom.appointments as Record<string, any>[]
    appt = records.find((a) => String(a.id) === id) || null
    if (!appt) {
      appt = await deps.readDocument(`appointments/${id}`)
    }
    clinicDoc = warmRoom.clinic
  } else {
    // Fallback / custom test deps path
    const loaded = await Promise.all([
      deps.readDocument(`appointments/${id}`),
      deps.queryDocumentsByFields(
        'appointments',
        { clinic_id: staff.clinicId, date: today },
        500,
      ),
      deps.readDocument(`clinics/${staff.clinicId}`).catch(() => null),
    ])
    appt = loaded[0]
    records = loaded[1] as Record<string, any>[]
    clinicDoc = loaded[2]
  }

  if (!appt || !inClinic(appt, staff.clinicId)) {
    return { ok: false, status: 404, error: 'APPOINTMENT_NOT_IN_CLINIC' }
  }
  if (!appt.date || String(appt.date) !== today) {
    return { ok: false, status: 409, error: 'QUEUE_TRANSITION_REQUIRES_TODAY' }
  }

  const sameBranch = (records as Record<string, any>[]).filter(
    (a) => branch(a) === branch(appt),
  )
  if (!sameBranch.some((a) => a.id === id)) {
    return { ok: false, status: 409, error: 'APPOINTMENT_QUEUE_UNAVAILABLE' }
  }
  if (
    staff.user.role === 'assistant' &&
    staff.user.branchId &&
    staff.user.branchId !== branch(appt)
  ) {
    return { ok: false, status: 403, error: 'BRANCH_ACCESS_DENIED' }
  }

  const currentStatus = String(appt.status || 'waiting')
  const patches: Array<{ path: string; data: Record<string, unknown> }> = []
  let called: Record<string, any> | null = null
  let calledTime = ''
  let calledAction: 'start' | 'skip' | 'recall' = 'start'

  // Doctor can't call in an unpaid patient: ask reception instead.
  const doctorActor = staff.user.role === 'doctor'
  let paymentCheckFor: Record<string, any> | null = null
  const requestPaymentCheck = (target: Record<string, any>) => {
    paymentCheckFor = target
    patches.push({
      path: `appointments/${target.id}`,
      data: { paymentCheck: buildPendingPaymentCheck(now, String(staff.user.name || 'doctor')), updatedAt: now },
    })
  }

  if (
    action === 'start' &&
    doctorActor &&
    ['waiting', 'skipped', 'no_show'].includes(currentStatus) &&
    needsPaymentCheck(appt)
  ) {
    requestPaymentCheck({ ...appt, id })
  } else if (action === 'start') {
    if (!['waiting', 'skipped', 'no_show', 'paused', 'in_progress', 'examining'].includes(currentStatus)) {
      return { ok: false, status: 409, error: 'PATIENT_NOT_AVAILABLE_FOR_CALL' }
    }
    const activeOthers = sameBranch.filter(
      (a) => a.id !== id && ['in_progress', 'examining'].includes(String(a.status)),
    )
    if (allowOverrideActive === false && activeOthers.length > 0) {
      return { ok: false, status: 409, error: 'ANOTHER_EXAM_IN_PROGRESS' }
    }
    for (const prev of activeOthers) {
      const prevDuration = computeEffectiveExamDurationMinutes(prev, nowMs)
      patches.push({
        path: `appointments/${prev.id}`,
        data: {
          status: 'completed',
          completedAt: now,
          pausedAt: null,
          updatedAt: now,
          ...(prevDuration ? { durationMinutes: prevDuration } : {}),
        },
      })
    }
    const pausedDelta =
      currentStatus === 'paused' && appt.pausedAt
        ? Math.max(0, nowMs - Date.parse(String(appt.pausedAt)))
        : 0
    const nextAccumulatedPausedMs = Math.max(
      0,
      Number(appt.accumulatedPausedMs || 0) + (Number.isFinite(pausedDelta) ? pausedDelta : 0),
    )
    patches.push({
      path: `appointments/${id}`,
      data: {
        status: 'in_progress',
        startedAt: appt.startedAt || now,
        pausedAt: null,
        ...(currentStatus === 'paused' ? { resumedAt: now } : {}),
        accumulatedPausedMs: nextAccumulatedPausedMs,
        calledAt: now,
        arrivedAt: appt.arrivedAt || now,
        paymentStatus: 'paid',
        updatedAt: now,
      },
    })
    called = { ...appt, id }
    calledTime = now
    calledAction = 'start'
  } else if (action === 'pause') {
    if (!['in_progress', 'examining'].includes(currentStatus)) {
      return { ok: false, status: 409, error: 'PATIENT_NOT_IN_EXAM' }
    }
    patches.push({
      path: `appointments/${id}`,
      data: {
        status: 'paused',
        pausedAt: now,
        accumulatedPausedMs: Math.max(0, Number(appt.accumulatedPausedMs || 0)),
        updatedAt: now,
      },
    })
  } else if (action === 'resume') {
    if (currentStatus !== 'paused') {
      return { ok: false, status: 409, error: 'PATIENT_NOT_PAUSED' }
    }
    const anotherActive = sameBranch.find(
      (a) => a.id !== id && ['in_progress', 'examining'].includes(String(a.status)),
    )
    if (anotherActive) {
      return { ok: false, status: 409, error: 'ANOTHER_EXAM_IN_PROGRESS' }
    }
    const pausedDelta = appt.pausedAt
      ? Math.max(0, nowMs - Date.parse(String(appt.pausedAt)))
      : 0
    const nextAccumulatedPausedMs = Math.max(
      0,
      Number(appt.accumulatedPausedMs || 0) + (Number.isFinite(pausedDelta) ? pausedDelta : 0),
    )
    patches.push({
      path: `appointments/${id}`,
      data: {
        status: 'in_progress',
        startedAt: appt.startedAt || now,
        pausedAt: null,
        resumedAt: now,
        accumulatedPausedMs: nextAccumulatedPausedMs,
        updatedAt: now,
      },
    })
  } else if (action === 'skip') {
    if (['completed', 'cancelled'].includes(currentStatus)) {
      return { ok: false, status: 409, error: 'PATIENT_ALREADY_FINISHED' }
    }
    patches.push({
      path: `appointments/${id}`,
      data: { status: 'skipped', skippedAt: now, priorityNext: false, updatedAt: now },
    })
    const next = sortQueue(sameBranch.filter((a) => a.id !== id), clinicDoc)[0]
    if (next && doctorActor && needsPaymentCheck(next)) {
      requestPaymentCheck(next)
    } else if (next) {
      patches.push({
        path: `appointments/${next.id}`,
        data: {
          status: 'in_progress',
          startedAt: next.startedAt || now,
          calledAt: now,
          arrivedAt: next.arrivedAt || now,
          paymentStatus: 'paid',
          priorityNext: false,
          updatedAt: now,
        },
      })
      called = next
      calledTime = now
      calledAction = 'skip'
    }
  } else if (action === 'complete') {
    if (!['in_progress', 'examining', 'paused'].includes(currentStatus)) {
      return { ok: false, status: 409, error: 'PATIENT_NOT_IN_EXAM' }
    }
    const pausedDelta =
      currentStatus === 'paused' && appt.pausedAt
        ? Math.max(0, nowMs - Date.parse(String(appt.pausedAt)))
        : 0
    const totalPausedMs = Math.max(
      0,
      Number(appt.accumulatedPausedMs || 0) + (Number.isFinite(pausedDelta) ? pausedDelta : 0),
    )
    const durationMinutes = computeEffectiveExamDurationMinutes(
      {
        status: currentStatus,
        startedAt: appt.startedAt,
        pausedAt: appt.pausedAt,
        accumulatedPausedMs: appt.accumulatedPausedMs,
      },
      nowMs,
    )
    patches.push({
      path: `appointments/${id}`,
      data: {
        status: 'completed',
        completedAt: now,
        pausedAt: null,
        accumulatedPausedMs: totalPausedMs,
        updatedAt: now,
        ...(durationMinutes ? { durationMinutes } : {}),
      },
    })
  } else if (action === 'recall') {
    if (!['in_progress', 'examining'].includes(currentStatus)) {
      return { ok: false, status: 409, error: 'PATIENT_NOT_CALLED' }
    }
    patches.push({
      path: `appointments/${id}`,
      data: { calledAt: now, updatedAt: now },
    })
    called = { ...appt, id }
    calledTime = now
    calledAction = 'recall'
  } else if (action === 'requeue') {
    if (!['skipped', 'no_show', 'waiting'].includes(currentStatus)) {
      return { ok: false, status: 409, error: 'PATIENT_CANNOT_BE_REQUEUED' }
    }
    patches.push({
      path: `appointments/${id}`,
      data: {
        status: 'waiting',
        priorityNext: true,
        requeuedAt: now,
        updatedAt: now,
      },
    })
  } else {
    if (['completed', 'cancelled'].includes(currentStatus)) {
      return { ok: false, status: 409, error: 'PATIENT_ALREADY_FINISHED' }
    }
    patches.push({
      path: `appointments/${id}`,
      data: { status: 'no_show', noShowAt: now, priorityNext: false, updatedAt: now },
    })
  }

  await deps.commitDocumentPatches(patches)

  // Materialize committed state locally in memory so the API responds immediately
  // without waiting for external FCM/Push gateways or a second Firestore query.
  const patchById = new Map<string, Record<string, unknown>>()
  for (const patch of patches) {
    const docId = patch.path.split('/').pop()
    if (docId) patchById.set(docId, patch.data)
  }

  const updatedAppointments: Record<string, any>[] = []
  const mergedRecords = (records as Record<string, any>[]).map((record) => {
    const patch = patchById.get(String(record.id))
    if (!patch) return record
    const updated = { ...record, ...patch }
    updatedAppointments.push(updated)
    return updated
  })

  const permitted = mergedRecords.filter(
    (a) =>
      inClinic(a, staff.clinicId) &&
      a.date === today &&
      (staff.user.role !== 'assistant' ||
        !staff.user.branchId ||
        branch(a) === staff.user.branchId),
  )

  const queueWatermark = computeQueueWatermark(permitted, now, now)

  if (!customDeps.commitDocumentPatches) {
    await publishDaySnapshotToRoom({
      clinicId: staff.clinicId,
      date: today,
      appointments: mergedRecords,
      commitIso: now,
      notifyChanged: Boolean(called),
    }).catch(() => null)
  }

  if (paymentCheckFor) {
    const target = paymentCheckFor as Record<string, any>
    deps.scheduleBackgroundTask(
      () =>
        deps.createServerNotification({
          clinicId: staff.clinicId,
          branchId: branch(target),
          recipientType: 'staff',
          recipientTarget: 'reception',
          type: 'payment_check',
          title: `الدكتور عاوز يدخّل #${queueNumber(target)} — ${String(target.patientName || 'المريض')}`,
          body: 'المريض ده دفع الكشف؟ أكّد الدفع من لوحة الاستقبال عشان يدخل، أو اختار «مدفعش» يتخطّى دوره.',
          appointmentId: String(target.id),
          eventId: `pay_check_${target.id}_${now.replace(/[^0-9]/g, '')}`,
        }),
      'payment-check-notify',
      deps.waitUntil,
    )
  }

  if (called) {
    const pending = sameBranch.filter(
      (a) => a.id !== called!.id && (a.status === 'waiting' || !a.status),
    )
    const calledSnapshot = called
    const patientDeps = withPatientAlertSwitch(deps, clinicDoc)
    deps.scheduleBackgroundTask(
      () =>
        Promise.allSettled([
          sendCalledPatient(staff.clinicId, slug, calledSnapshot, calledAction, calledTime, patientDeps),
          alertWaitingPatients(staff.clinicId, slug, pending, String(calledSnapshot.id), clinicDoc, patientDeps),
        ]),
      'queue-transition-notify',
      deps.waitUntil,
    )
  }

  const completedIds = patches
    .filter((p) => (p.data as Record<string, unknown>).status === 'completed')
    .map((p) => String(p.path.split('/').pop() || ''))
    .filter(Boolean)
  if (completedIds.length > 0 && !customDeps.commitDocumentPatches) {
    deps.scheduleBackgroundTask(
      () =>
        schedulePostVisitReview({
          clinicId: staff.clinicId,
          clinicSlug: slug,
          appointmentIds: completedIds,
          appointments: mergedRecords.filter((a) => completedIds.includes(String(a.id))),
          clinicDoc: clinicDoc || undefined,
        }),
      'whatsapp-post-visit-review',
      deps.waitUntil,
    )
  }
  if (['start', 'skip', 'complete', 'no_show', 'requeue'].includes(action) && usesDefaultDataDeps) {
    deps.scheduleBackgroundTask(async () => {
      const config = await getClinicWhatsAppConfigForQueue(staff.clinicId)
      if (!config || config.settings.sendQueueAlert === false) return
      const threshold = config.settings.queueAlertAhead ?? 2
      const records = mergedRecords.filter(a => inClinic(a, staff.clinicId) && branch(a) === branch(appt!) && a.date === today)
      const active = records.filter(a => ['in_progress', 'examining', 'paused'].includes(a.status)).length
      const waiting = sortQueue(records.filter(a => a.status === 'waiting'), clinicDoc)
      await Promise.allSettled(waiting.filter((_, i) => i + active <= threshold).map(a => enqueueTransactionalWhatsApp({
        clinicId: staff.clinicId, clinicSlug: slug, clinicName: String(clinicDoc?.clinicName || clinicDoc?.name || 'العيادة'),
        eventId: `clinic_${a.id}`, jobType: 'queue_alert', appointmentId: String(a.id),
        patientName: String(a.patientName || 'المريض'), patientPhone: String(a.phone || a.patientPhone || ''),
        consentRecord: a, queueNumber: String(queueNumber(a)), documentUrl: `https://yalla-clinic.com/clinic/${encodeURIComponent(slug)}/track/${encodeURIComponent(a.id)}`, clinicDoc,
      })))
    }, 'queue-whatsapp-approaching', deps.waitUntil)
  }

  if (action === 'complete' || action === 'no_show') {
    deps.scheduleBackgroundTask(
      () => cancelPendingAppointmentJobs(id, `TRANSITION_${action.toUpperCase()}`),
      'whatsapp-cancel-completed',
      deps.waitUntil,
    )
  }

  return {
    ok: true,
    status: 200,
    body: {
      success: true,
      action,
      date: today,
      serverTime: now,
      updatedIds: Array.from(patchById.keys()),
      calledId: called ? String(called.id) : null,
      updatedAppointments,
      appointments: permitted,
      queueWatermark,
      paymentCheckRequestedId: paymentCheckFor ? String((paymentCheckFor as Record<string, any>).id) : null,
    },
  }
}
