import {
  calculatePatientLivePosition,
  sortQueue,
} from './queueCalculations'
import { computeQueueWatermark, type QueueWatermark } from './queueSync'
import { isClinicFeatureEnabled } from './feature-flags'
import { isLabOrderAwaitingCheckIn } from './clinic-erp'
import { resolveTvPrivacyMode } from './tv-ticket'

export type QueueProjectionRole = 'staff' | 'tv' | 'patient'

export interface PublicClinicSummary {
  id: string
  slug?: string
  name?: string
  clinicName?: string
  doctorName?: string
  specialty?: string
  logoUrl?: string
  primaryColor?: string
  secondaryColor?: string
  averageVisitTime?: number
  workDays?: unknown
  bookingSchedule?: unknown
  services?: unknown
  branches?: unknown
  queueRules?: unknown
}

export function sanitizeClinicPublicSummary(
  clinic: Record<string, any> | null | undefined,
  clinicId: string,
): PublicClinicSummary | null {
  if (!clinic) return null
  return {
    id: clinicId || String(clinic.id || ''),
    slug: typeof clinic.slug === 'string' ? clinic.slug : undefined,
    name: clinic.clinicName || clinic.name,
    clinicName: clinic.clinicName || clinic.name,
    doctorName: clinic.doctorName,
    specialty: clinic.specialty,
    logoUrl: clinic.logoUrl,
    primaryColor: clinic.primaryColor,
    secondaryColor: clinic.secondaryColor,
    averageVisitTime: typeof clinic.averageVisitTime === 'number' ? clinic.averageVisitTime : undefined,
    workDays: clinic.workDays,
    workingHours: clinic.workingHours,
    weeklySchedule: clinic.weeklySchedule,
    isClinicOpen: clinic.isClinicOpen,
    bookingSchedule: clinic.bookingSchedule,
    services: clinic.services,
    branches: clinic.branches,
    queueRules: clinic.queueRules,
    tvSettings: clinic.tvSettings,
    patientPrivacy: clinic.patientPrivacy,
    labEnabled: clinic.labEnabled,
    allowLab: clinic.allowLab,
    labBookingEnabled: clinic.labBookingEnabled,
    allowLabBooking: clinic.allowLabBooking,
    dualTvEnabled: clinic.dualTvEnabled,
    allowDualTv: clinic.allowDualTv,
    allowTvScreen: clinic.allowTvScreen,
    tvLockedByOwner: clinic.tvLockedByOwner,
    packagePermissions: clinic.packagePermissions,
    featureOverrides: clinic.featureOverrides,
    platformHiddenFeatures: clinic.platformHiddenFeatures,
  } as PublicClinicSummary
}

export function filterAppointmentsForBranch<T extends Record<string, any>>(
  appointments: T[],
  branchId?: string | null,
): T[] {
  if (!branchId) return appointments
  return appointments.filter(
    (a) =>
      a.branch_id === branchId ||
      a.branchId === branchId ||
      a.branchName === branchId,
  )
}

function buildTvClinicFields(
  clinic: Record<string, any> | null | undefined,
  clinicId: string,
) {
  if (!clinic) return null
  return {
    id: clinicId,
    slug: clinic.slug,
    name: clinic.clinicName || clinic.name,
    clinicName: clinic.clinicName || clinic.name,
    doctorName: clinic.doctorName,
    specialty: clinic.specialty,
    logoUrl: clinic.logoUrl,
    primaryColor: clinic.primaryColor,
    secondaryColor: clinic.secondaryColor,
    averageVisitTime: clinic.averageVisitTime,
    workingHours: clinic.workingHours,
    weeklySchedule: clinic.weeklySchedule,
    isClinicOpen: clinic.isClinicOpen,
    branches: clinic.branches,
    tvSettings: clinic.tvSettings,
    patientPrivacy: clinic.patientPrivacy,
    labEnabled: clinic.labEnabled,
    allowLab: clinic.allowLab,
    labBookingEnabled: clinic.labBookingEnabled,
    allowLabBooking: clinic.allowLabBooking,
    dualTvEnabled: clinic.dualTvEnabled,
    allowDualTv: clinic.allowDualTv,
    allowTvScreen: clinic.allowTvScreen,
    tvLockedByOwner: clinic.tvLockedByOwner,
    packagePermissions: clinic.packagePermissions,
  }
}

export function filterLabOrdersForBranch<T extends Record<string, any>>(
  orders: T[],
  branchId?: string | null,
  clinic?: Record<string, any> | null,
): T[] {
  if (!branchId || branchId === 'all') return orders
  const mainBranchObj = Array.isArray(clinic?.branches)
    ? clinic.branches.find((b: any) => b?.isMain) || clinic.branches[0]
    : null
  const mainBranchId = mainBranchObj?.id ? String(mainBranchObj.id) : ''
  const isMainFilter = Boolean(
    branchId === 'main' || (mainBranchId && branchId === mainBranchId),
  )
  return orders.filter((o: any) => {
    if (!o) return false
    const oBranch = String(o.branchId || o.branch_id || '')
    if (oBranch === branchId) return true
    if (
      isMainFilter &&
      (!oBranch || oBranch === 'main' || (mainBranchId && oBranch === mainBranchId))
    ) {
      return true
    }
    return false
  })
}

export function buildLabQueueProjection(params: {
  clinic: Record<string, any> | null | undefined
  date: string
  branchId?: string | null
  labOrders: Array<Record<string, any>>
}) {
  const clinicData = params.clinic
  const hideTvPatientName =
    clinicData?.tvSettings?.displayPrivacyMode === 'turn_only' ||
    clinicData?.tvSettings?.displayPrivacyMode === 'patient_code' ||
    clinicData?.tvSettings?.showPatientName === false ||
    clinicData?.patientPrivacy?.showPatientName === false
  const hideTvPatientCode =
    resolveTvPrivacyMode(clinicData?.tvSettings) === 'turn_only' ||
    clinicData?.patientPrivacy?.showPatientCode === false

  const activeDayOrders = filterLabOrdersForBranch(
    params.labOrders.filter((o: any) => {
      if (!o) return false
      const oDate =
        o.orderDate || (typeof o.createdAt === 'string' ? o.createdAt.slice(0, 10) : '')
      return (
        oDate === params.date &&
        o.status !== 'cancelled' &&
        o.status !== 'approved' &&
        o.status !== 'delivered' &&
        o.status !== 'ready_for_review' &&
        o.status !== 'skipped' &&
        o.status !== 'no_show'
      )
    }),
    params.branchId,
    clinicData,
  ).sort((a: any, b: any) => {
    const urgDiff = (b.isUrgent ? 1 : 0) - (a.isUrgent ? 1 : 0)
    if (urgDiff !== 0) return urgDiff
    const prioDiff = (b.priorityNext ? 1 : 0) - (a.priorityNext ? 1 : 0)
    if (prioDiff !== 0) return prioDiff
    return Number(a.labQueueNumber || 9999) - Number(b.labQueueNumber || 9999)
  })

  // Only `sample_collected` means the patient is currently inside the lab reception/draw room.
  // Once sample collection finishes (`in_analysis`), the room is free for the next patient.
  const currentLab =
    activeDayOrders.find((o: any) => o.status === 'sample_collected') || null
  // A doctor's request that the lab has not booked yet is not in the queue.
  const waitingLab = activeDayOrders.filter(
    (o: any) =>
      (o.status === 'requested' || o.status === 'awaiting_sample' || o.status === 'pending') &&
      !isLabOrderAwaitingCheckIn(o),
  )
  const avgLabMins = Number(clinicData?.tvSettings?.avgLabMinutes) || 10

  const mapOrder = (o: any) => {
    const num = o.labQueueNumber || o.orderNumber
    return {
      id: String(o.id),
      orderNumber: o.orderNumber || '',
      labQueueNumber: num,
      patientName: hideTvPatientName ? `معمل #${num}` : o.patientName,
      patientCode: hideTvPatientCode ? '••••' : o.patientCode,
      status: o.status,
      branchId: o.branchId || null,
      branchName: o.branchName || '',
      isUrgent: Boolean(o.isUrgent),
      priorityNext: Boolean(o.priorityNext),
      testsCount: Array.isArray(o.tests) ? o.tests.length : 0,
      calledAt: o.calledAt || o.updatedAt || o.createdAt,
    }
  }

  return {
    currentLabOrder: currentLab ? mapOrder(currentLab) : null,
    nextWaitingLabOrders: waitingLab.slice(0, 10).map(mapOrder),
    totalWaitingLab: waitingLab.length,
    estimatedLabWaitMinutes: waitingLab.length * avgLabMins,
    isLabBusy: Boolean(currentLab),
  }
}

export function buildStaffQueuePayload(params: {
  clinicId: string
  date: string
  branchId?: string | null
  appointments: Array<Record<string, any>>
  serverTime: string
  queueWatermark?: QueueWatermark
  revision?: number
  notificationsChanged?: boolean
}) {
  const filtered = filterAppointmentsForBranch(params.appointments, params.branchId)
  const queueWatermark =
    params.queueWatermark || computeQueueWatermark(filtered, params.serverTime)
  return {
    role: 'staff' as const,
    clinicId: params.clinicId,
    date: params.date,
    branchId: params.branchId || null,
    serverTime: params.serverTime,
    queueWatermark,
    revision: params.revision ?? 1,
    ...(params.notificationsChanged ? { notificationsChanged: true } : {}),
    appointments: filtered,
  }
}

export function buildTvQueuePayload(params: {
  clinicId: string
  clinic: Record<string, any> | null | undefined
  date: string
  branchId?: string | null
  appointments: Array<Record<string, any>>
  labOrders?: Array<Record<string, any>>
  serverTime: string
  queueWatermark?: QueueWatermark
  labWatermark?: QueueWatermark | null
  revision?: number
  labRevision?: number
}) {
  const dayAppts = params.appointments.filter((a) => !a.date || a.date === params.date)
  const branchAppts = filterAppointmentsForBranch(dayAppts, params.branchId)
  const inProgressAppt = branchAppts.find(
    (a) => a.status === 'in_progress' || a.status === 'examining',
  )
  const waitingAppts = sortQueue(branchAppts, params.clinic || undefined)
  const queueWatermark =
    params.queueWatermark || computeQueueWatermark(branchAppts, params.serverTime)

  const currentTurn =
    (inProgressAppt?.queue_number ?? inProgressAppt?.queueNumber) ||
    ((waitingAppts[0]?.queue_number ?? waitingAppts[0]?.queueNumber) ?? 1)
  const aheadCount = waitingAppts.length
  const avgMins = Number(params.clinic?.averageVisitTime) || 15

  const labFeatureActive = Boolean(
    params.clinic &&
      (isClinicFeatureEnabled(params.clinic, 'dualTvScreen') ||
        isClinicFeatureEnabled(params.clinic, 'lab') ||
        isClinicFeatureEnabled(params.clinic, 'labBooking')),
  )

  const hideTvPatientName =
    params.clinic?.tvSettings?.displayPrivacyMode === 'turn_only' ||
    params.clinic?.tvSettings?.displayPrivacyMode === 'patient_code' ||
    params.clinic?.tvSettings?.showPatientName === false ||
    params.clinic?.patientPrivacy?.showPatientName === false
  const hideTvPatientCode =
    resolveTvPrivacyMode(params.clinic?.tvSettings) === 'turn_only' ||
    params.clinic?.patientPrivacy?.showPatientCode === false

  const labQueue =
    labFeatureActive && Array.isArray(params.labOrders)
      ? buildLabQueueProjection({
          clinic: params.clinic,
          date: params.date,
          branchId: params.branchId,
          labOrders: params.labOrders,
        })
      : !labFeatureActive
      ? null
      : undefined

  return {
    role: 'tv' as const,
    clinicId: params.clinicId,
    date: params.date,
    branchId: params.branchId || null,
    serverTime: params.serverTime,
    queueWatermark,
    ...(params.labWatermark ? { labWatermark: params.labWatermark } : {}),
    revision: params.revision ?? 1,
    ...(params.labRevision !== undefined ? { labRevision: params.labRevision } : {}),
    currentTurn,
    aheadCount,
    waitMinutes: aheadCount * avgMins,
    totalWaiting: waitingAppts.length,
    isExamining: Boolean(inProgressAppt),
    ...(labQueue !== undefined ? { labQueue } : {}),
    clinic: buildTvClinicFields(params.clinic, params.clinicId),
    tvQueue: {
      totalWaitingCount: waitingAppts.length,
      currentPatient: inProgressAppt
        ? {
            id: String(inProgressAppt.id),
            queueNumber: inProgressAppt.queue_number ?? inProgressAppt.queueNumber,
            patientName: hideTvPatientName
              ? `مريض #${inProgressAppt.queue_number ?? inProgressAppt.queueNumber}`
              : inProgressAppt.patientName,
            patientCode: hideTvPatientCode ? undefined : inProgressAppt.patientCode,
            status: inProgressAppt.status,
            calledAt: inProgressAppt.calledAt,
            startedAt: inProgressAppt.startedAt,
            branchId: inProgressAppt.branch_id || inProgressAppt.branchId || null,
            branchName: inProgressAppt.branchName || '',
            serviceId: inProgressAppt.serviceId || '',
            serviceName: inProgressAppt.serviceName || 'كشف طبي',
            isUrgent: Boolean(inProgressAppt.isUrgent),
            priorityNext: Boolean(inProgressAppt.priorityNext),
          }
        : null,
      nextWaitingPatients: waitingAppts.slice(0, 10).map((a) => ({
        id: String(a.id),
        queueNumber: a.queue_number ?? a.queueNumber,
        patientName: hideTvPatientName
          ? `مريض #${a.queue_number ?? a.queueNumber}`
          : a.patientName,
        patientCode: hideTvPatientCode ? undefined : a.patientCode,
        status: a.status || 'waiting',
        branchId: a.branch_id || a.branchId || null,
        branchName: a.branchName || '',
        serviceId: a.serviceId || '',
        serviceName: a.serviceName || 'كشف طبي',
        priorityNext: Boolean(a.priorityNext),
        isUrgent: Boolean(a.isUrgent),
        createdAt: a.createdAt || null,
        requeuedAt: a.requeuedAt || null,
      })),
    },
    currentPatientExamining: inProgressAppt
      ? {
          queueNumber: inProgressAppt.queue_number ?? inProgressAppt.queueNumber,
          label: `مريض دور #${inProgressAppt.queue_number ?? inProgressAppt.queueNumber}`,
        }
      : null,
  }
}

/**
 * Tracking screens are public (a booking id or a 4-digit code opens them), and
 * mobile + patient code together sign in to the patient file. So a tracking
 * response never carries the full mobile number, nor a code the visitor did
 * not type.
 */
export function maskTrackingPhone(phone: unknown): string {
  const digits = String(phone ?? '').replace(/\D/g, '')
  if (!digits) return ''
  if (digits.length < 7) return '•••'
  return `${digits.slice(0, 3)}${'•'.repeat(digits.length - 5)}${digits.slice(-2)}`
}

/** First name plus an initial: enough for the patient, not for a stranger. */
export function maskTrackingName(name: unknown): string {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean)
  if (parts.length < 2) return parts[0] || ''
  return `${parts[0]} ${parts[1].charAt(0)}.`
}

export function sanitizePatientAppointmentRecord(
  appt: Record<string, any>,
  queueInfo: unknown,
  todayStr: string,
) {
  const apptDate = appt.date || todayStr
  const isToday = apptDate === todayStr
  const isFuture = apptDate > todayStr
  const isPast = apptDate < todayStr

  return {
    id: String(appt.id),
    clinic_id: appt.clinic_id || appt.clinicId,
    branch_id: appt.branch_id || appt.branchId || null,
    branchId: appt.branch_id || appt.branchId || null,
    branchName: appt.branchName || 'الفرع الرئيسي',
    queue_number: appt.queue_number ?? appt.queueNumber,
    queueNumber: appt.queue_number ?? appt.queueNumber,
    calledAt: appt.calledAt,
    startedAt: appt.startedAt,
    completedAt: appt.completedAt,
    skippedAt: appt.skippedAt,
    requeuedAt: appt.requeuedAt,
    noShowAt: appt.noShowAt,
    patientName: appt.patientName,
    phone: maskTrackingPhone(appt.phone || appt.patientPhone),
    serviceId: appt.serviceId,
    serviceName: appt.serviceName || 'كشف',
    servicePrice: appt.servicePrice,
    durationMinutes: appt.durationMinutes,
    date: appt.date,
    time: appt.time || 'حسب الدور',
    status: appt.status || 'waiting',
    paymentStatus: appt.paymentStatus || 'unpaid',
    priorityNext: Boolean(appt.priorityNext),
    isUrgent: Boolean(appt.isUrgent),
    isToday,
    isFuture,
    isPast,
    queueInfo,
  }
}

export function buildPatientTrackPayload(params: {
  clinicId: string
  clinic: Record<string, any> | null | undefined
  todayStr: string
  branchId?: string | null
  targetAppointmentId: string
  targetAppointment: Record<string, any> | null | undefined
  appointments: Array<Record<string, any>>
  serverTime: string
  queueWatermark?: QueueWatermark
  revision?: number
  notificationsChanged?: boolean
}) {
  const appt =
    params.targetAppointment ||
    params.appointments.find((a) => String(a.id) === params.targetAppointmentId) ||
    null

  const effectiveBranchId =
    params.branchId || appt?.branch_id || appt?.branchId || null
  const branchTodayAppts = filterAppointmentsForBranch(
    params.appointments.filter((a) => !a.date || a.date === params.todayStr),
    effectiveBranchId,
  )
  const inProgressAppt = branchTodayAppts.find(
    (a) => a.status === 'in_progress' || a.status === 'examining',
  )
  const waitingAppts = sortQueue(branchTodayAppts, params.clinic || undefined)

  let queueInfo: any = null
  let sanitizedAppointment: Record<string, any> | null = null

  if (appt) {
    const apptDate = appt.date || params.todayStr
    const isToday = apptDate === params.todayStr
    const isFuture = apptDate > params.todayStr

    if (isToday) {
      queueInfo = calculatePatientLivePosition({
        targetAppointmentId: String(appt.id),
        targetAppointment: appt,
        allTodayAppointments: branchTodayAppts,
        clinic: params.clinic || undefined,
      })
    } else if (isFuture) {
      queueInfo = calculatePatientLivePosition({
        targetAppointmentId: String(appt.id),
        targetAppointment: appt,
        allTodayAppointments: [],
        clinic: params.clinic || undefined,
        bookingDateStr: apptDate,
      })
    } else {
      queueInfo = {
        status: appt.status === 'completed' ? 'completed' : 'past',
        statusLabel:
          appt.status === 'completed' ? 'تم الكشف الطبي بنجاح' : 'حجز سابق',
        isCurrentTurn: false,
        isNextInLine: false,
        aheadCount: 0,
        effectivePosition: 0,
        estimatedWaitMins: 0,
        formattedWaitTime: 'منتهي',
        isPast: true,
      }
    }

    sanitizedAppointment = sanitizePatientAppointmentRecord(
      appt,
      queueInfo,
      params.todayStr,
    )
  }

  const queueWatermark =
    params.queueWatermark ||
    computeQueueWatermark(
      appt ? [...branchTodayAppts, appt] : branchTodayAppts,
      params.serverTime,
    )

  const currentTurn =
    (inProgressAppt?.queue_number ?? inProgressAppt?.queueNumber) ||
    ((waitingAppts[0]?.queue_number ?? waitingAppts[0]?.queueNumber) ?? 1)
  const aheadCount = queueInfo?.aheadCount ?? waitingAppts.length
  const waitMinutes = queueInfo?.estimatedWaitMins ?? aheadCount * 15

  return {
    role: 'patient' as const,
    clinicId: params.clinicId,
    date: params.todayStr,
    branchId: effectiveBranchId,
    appointmentId: params.targetAppointmentId,
    serverTime: params.serverTime,
    queueWatermark,
    revision: params.revision ?? 1,
    ...(params.notificationsChanged ? { notificationsChanged: true } : {}),
    currentTurn,
    aheadCount,
    waitMinutes,
    totalWaiting: waitingAppts.length,
    isExamining: Boolean(inProgressAppt),
    clinic: buildTvClinicFields(params.clinic, params.clinicId),
    currentPatientExamining: inProgressAppt
      ? {
          queueNumber: inProgressAppt.queue_number ?? inProgressAppt.queueNumber,
          label: `مريض دور #${inProgressAppt.queue_number ?? inProgressAppt.queueNumber}`,
        }
      : null,
    patientQueueInfo: queueInfo,
    patientAppointment: sanitizedAppointment,
  }
}

export function calculateLabLivePosition(params: {
  targetOrder: Record<string, any> | null | undefined
  allTodayLabOrders: Array<Record<string, any>>
  clinic?: Record<string, any> | null
  todayStr: string
}) {
  const order = params.targetOrder
  if (!order) return null

  const orderDate =
    order.orderDate ||
    (typeof order.createdAt === 'string' ? order.createdAt.slice(0, 10) : params.todayStr)
  const isToday = orderDate === params.todayStr
  const isFuture = orderDate > params.todayStr
  const status = String(order.status || 'requested')
  const avgLabMins = Number(params.clinic?.tvSettings?.avgLabMinutes) || 10

  if (status === 'cancelled') {
    return {
      status: 'cancelled',
      statusLabel: 'تم إلغاء طلب التحليل',
      isCurrentTurn: false,
      isNextInLine: false,
      aheadCount: 0,
      effectivePosition: 0,
      estimatedWaitMins: 0,
      formattedWaitTime: 'ملغى',
    }
  }
  if (status === 'no_show') {
    return {
      status: 'no_show',
      statusLabel: 'تم تسجيل عدم الحضور — يرجى مراجعة الاستقبال',
      isCurrentTurn: false,
      isNextInLine: false,
      aheadCount: 0,
      effectivePosition: 0,
      estimatedWaitMins: 0,
      formattedWaitTime: 'غائب',
    }
  }
  if (status === 'skipped') {
    return {
      status: 'skipped',
      statusLabel: 'تم تخطي الدور مؤقتاً — يرجى التوجه للاستقبال',
      isCurrentTurn: false,
      isNextInLine: false,
      aheadCount: 0,
      effectivePosition: 0,
      estimatedWaitMins: 0,
      formattedWaitTime: 'مؤجل',
    }
  }
  if (status === 'delivered' || status === 'approved' || status === 'ready_for_review' || status === 'in_analysis') {
    const labelMap: Record<string, string> = {
      in_analysis: 'تم سحب العينة والتحليل قيد التنفيذ بالمعمل',
      ready_for_review: 'النتيجة جاهزة للمراجعة الطبية',
      approved: 'تم اعتماد نتيجة التحليل بنجاح',
      delivered: 'تم تسليم نتيجة التحليل',
    }
    return {
      status,
      statusLabel: labelMap[status] || 'تم سحب العينة',
      isCurrentTurn: false,
      isNextInLine: false,
      aheadCount: 0,
      effectivePosition: 0,
      estimatedWaitMins: 0,
      formattedWaitTime: 'مكتمل',
      isPast: status === 'delivered' || status === 'approved',
    }
  }
  if (status === 'sample_collected') {
    return {
      status: 'sample_collected',
      statusLabel: 'دورك الآن! برجاء التوجه إلى معمل التحاليل',
      isCurrentTurn: true,
      isNextInLine: false,
      aheadCount: 0,
      effectivePosition: 0,
      estimatedWaitMins: 0,
      formattedWaitTime: 'دورك الآن',
    }
  }
  if (isFuture) {
    return {
      status: 'upcoming',
      statusLabel: `موعد التحليل القادم (${orderDate})`,
      isCurrentTurn: false,
      isNextInLine: false,
      aheadCount: 0,
      effectivePosition: 0,
      estimatedWaitMins: 0,
      formattedWaitTime: orderDate,
      isFuture: true,
    }
  }
  if (!isToday) {
    return {
      status: 'past',
      statusLabel: 'طلب تحليل سابق',
      isCurrentTurn: false,
      isNextInLine: false,
      aheadCount: 0,
      effectivePosition: 0,
      estimatedWaitMins: 0,
      formattedWaitTime: 'منتهي',
      isPast: true,
    }
  }

  const branchFiltered = filterLabOrdersForBranch(
    params.allTodayLabOrders.filter((o: any) => {
      if (!o) return false
      const d = o.orderDate || (typeof o.createdAt === 'string' ? o.createdAt.slice(0, 10) : '')
      return (
        d === params.todayStr &&
        (o.status === 'requested' || o.status === 'awaiting_sample' || o.status === 'pending' || o.status === 'sample_collected')
      )
    }),
    order.branchId || null,
    params.clinic,
  ).sort((a: any, b: any) => {
    const aInRoom = a.status === 'sample_collected' ? 1 : 0
    const bInRoom = b.status === 'sample_collected' ? 1 : 0
    if (aInRoom !== bInRoom) return bInRoom - aInRoom
    const urgDiff = (b.isUrgent ? 1 : 0) - (a.isUrgent ? 1 : 0)
    if (urgDiff !== 0) return urgDiff
    const prioDiff = (b.priorityNext ? 1 : 0) - (a.priorityNext ? 1 : 0)
    if (prioDiff !== 0) return prioDiff
    return Number(a.labQueueNumber || 9999) - Number(b.labQueueNumber || 9999)
  })

  const idx = branchFiltered.findIndex((o) => String(o.id) === String(order.id))
  const aheadCount = idx >= 0 ? idx : 0
  const estimatedWaitMins = aheadCount * avgLabMins
  const isNextInLine = aheadCount === 1 || (aheadCount === 0 && !branchFiltered.some((o) => o.status === 'sample_collected'))

  return {
    status,
    statusLabel:
      aheadCount === 0
        ? 'أنت المريض التالي لدخول المعمل'
        : aheadCount === 1
        ? 'دورك قريب جداً — مريض واحد أمامك'
        : `في قائمة انتظار المعمل (${aheadCount} أمامك)`,
    isCurrentTurn: false,
    isNextInLine,
    aheadCount,
    effectivePosition: aheadCount + 1,
    estimatedWaitMins,
    formattedWaitTime: estimatedWaitMins <= 1 ? 'دقائق معدودة' : `${estimatedWaitMins} دقيقة`,
  }
}

export function sanitizeLabOrderForTracking(
  order: Record<string, any>,
  queueInfo: unknown,
  todayStr: string,
) {
  const orderDate =
    order.orderDate ||
    (typeof order.createdAt === 'string' ? order.createdAt.slice(0, 10) : todayStr)
  const testNames = Array.isArray(order.tests)
    ? order.tests.map((t: any) => t?.testName || t?.name).filter(Boolean)
    : []
  return {
    id: String(order.id),
    bookingType: 'lab' as const,
    orderNumber: order.orderNumber || '',
    clinic_id: order.clinicId,
    branch_id: order.branchId || 'main',
    branchId: order.branchId || 'main',
    branchName: order.branchName || 'الفرع الرئيسي',
    queue_number: order.labQueueNumber ?? 1,
    queueNumber: order.labQueueNumber ?? 1,
    labQueueNumber: order.labQueueNumber ?? 1,
    patientName: order.patientName,
    phone: maskTrackingPhone(order.patientPhone),
    serviceName: testNames.length ? `تحاليل: ${testNames.join('، ')}` : 'معمل التحاليل',
    destination: 'معمل التحاليل',
    date: orderDate,
    time: 'حسب الدور',
    status: order.status || 'requested',
    paymentStatus: order.paymentStatus || 'unpaid',
    calledAt: order.calledAt || null,
    isToday: orderDate === todayStr,
    isFuture: orderDate > todayStr,
    isPast: orderDate < todayStr,
    queueInfo,
  }
}
