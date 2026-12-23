import { NextRequest, NextResponse } from 'next/server'
import {
  isFirestoreQuotaError,
  readDocument,
  queryAllDocumentsByField,
  queryDocuments,
  queryDocumentsByField,
  queryDocumentsByFields,
} from '@/lib/server/firebase-rest'
import {
  getClinicMetaFromRoom,
  getOrHydrateDayFromRoom,
  getOrHydrateLabDayFromRoom,
  resolveClinicSlugFromRoom,
  setClinicSlugInRoom,
  updateClinicMetaInRoom,
} from '@/lib/server/queue-room-client'
import {
  buildLabQueueProjection,
  calculateLabLivePosition,
  maskTrackingName,
  maskTrackingPhone,
  sanitizeLabOrderForTracking,
} from '@/lib/queue-projections'
import { calculatePatientLivePosition, sortQueue } from '@/lib/queueCalculations'
import { getPhoneSearchVariants, normalizeTrackingPhone } from '@/lib/countryPhoneHelper'
import { computeQueueWatermark } from '@/lib/queueSync'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'
import {
  checkEdgeRateLimit,
  getClientIp,
  startApiTrace,
} from '@/lib/server/edge-resilience'
import { consumeAttempt } from '@/lib/server/attempt-guard'
import { tooManyAttempts } from '@/lib/server/login-guard'
import { recordSecurityEvent } from '@/lib/server/security-events'

/** Different phone numbers / patient codes one connection may look up per hour. */
const LOOKUP_LIMIT = 40
const recentLookups = new Map<string, number>()

async function limitPatientLookup(req: NextRequest, slug: string, term: string): Promise<NextResponse | null> {
  const ip = getClientIp(req)
  const seenKey = `${ip}|${slug}|${term}`
  const now = Date.now()
  // Refreshing the same turn is normal use; only new numbers and codes count.
  if ((recentLookups.get(seenKey) || 0) > now) return null
  const result = await consumeAttempt({ scope: 'patient-lookup', key: ip, limit: LOOKUP_LIMIT, windowMs: 60 * 60_000 })
  if (!result.allowed) {
    if (result.justLocked) recordSecurityEvent({ type: 'PATIENT_LOOKUP_LOCKED', request: req, route: 'clinic/queue' })
    return tooManyAttempts(result.retryAfterSec)
  }
  if (recentLookups.size >= 5000) recentLookups.clear()
  recentLookups.set(seenKey, now + 60 * 60_000)
  return null
}

export const dynamic = 'force-dynamic'

const noStore = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
}

// Clinic IDs are immutable per slug; caching the lookup removes a redundant
// Firestore scan on every 1s TV / patient-track poll.
const clinicIdBySlugCache = new Map<string, string>()

async function resolveClinicDoc(slug: string): Promise<{ clinicId: string; clinicData: any | null }> {
  const cachedId = clinicIdBySlugCache.get(slug) || (await resolveClinicSlugFromRoom(slug))
  if (cachedId) {
    const doDoc = await getClinicMetaFromRoom(cachedId)
    if (doDoc && (doDoc.slug === slug || doDoc.id === slug)) {
      clinicIdBySlugCache.set(slug, String(doDoc.id || cachedId))
      return { clinicId: String(doDoc.id || cachedId), clinicData: doDoc }
    }
    const cachedDoc = await readDocument(`clinics/${cachedId}`)
    if (cachedDoc && (cachedDoc.slug === slug || cachedDoc.id === slug)) {
      await updateClinicMetaInRoom({ clinicId: String(cachedDoc.id || cachedId), clinic: cachedDoc }).catch(() => null)
      return { clinicId: cachedDoc.id || cachedId, clinicData: cachedDoc }
    }
    clinicIdBySlugCache.delete(slug)
  }

  const [directDoc, bySlug] = await Promise.all([
    /^[a-zA-Z0-9_-]{1,128}$/.test(slug)
      ? readDocument(`clinics/${slug}`).catch((err) => {
          if (isFirestoreQuotaError(err)) throw err
          return null
        })
      : Promise.resolve(null),
    queryDocumentsByField('clinics', 'slug', slug, 1).catch((err) => {
      if (isFirestoreQuotaError(err)) throw err
      return []
    }),
  ])

  let clinicDoc: any =
    (bySlug && bySlug[0]) ||
    (directDoc && (directDoc.slug === slug || directDoc.id === slug) ? directDoc : null)

  if (!clinicDoc) {
    const allClinics = await queryDocuments('clinics')
    clinicDoc = allClinics.find((c: any) => c.slug === slug || c.id === slug) || null
  }

  const clinicId = clinicDoc ? String(clinicDoc.id) : slug
  if (clinicDoc) {
    if (clinicIdBySlugCache.size >= 200) {
      const oldestKey = clinicIdBySlugCache.keys().next().value
      if (oldestKey) clinicIdBySlugCache.delete(oldestKey)
    }
    clinicIdBySlugCache.set(slug, clinicId)
    await Promise.all([
      setClinicSlugInRoom(slug, clinicId).catch(() => null),
      updateClinicMetaInRoom({ clinicId, clinic: clinicDoc }).catch(() => null),
    ])
  }

  return { clinicId, clinicData: clinicDoc || null }
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const trace = startApiTrace('api.clinic.queue')
  try {
    const resolvedParams = await params
    const slug = resolvedParams.slug || 'zizo'
    const rl = checkEdgeRateLimit({
      key: `queue:${slug}:${getClientIp(req)}`,
      limit: 150,
      windowMs: 60_000,
    })
    if (!rl.allowed) {
      return trace.finish(
        NextResponse.json(
          { error: 'تم تجاوز الحد المسموح للطلبات، يرجى المحاولة بعد قليل' },
          {
            status: 429,
            headers: { ...noStore, 'Retry-After': String(rl.retryAfterSec) },
          },
        ),
      )
    }
    const { searchParams } = new URL(req.url)
    const phone = searchParams.get('phone')
    const patientCodeParam = searchParams.get('patientCode')?.trim() || ''
    const branchId = searchParams.get('branchId')
    const appointmentId = searchParams.get('appointmentId')
    if (appointmentId && !/^[A-Za-z0-9_-]{1,128}$/.test(appointmentId)) {
      return NextResponse.json({ error: 'معرف الحجز غير صالح' }, { status: 400, headers: noStore })
    }

    if (patientCodeParam && !/^\d{3,8}$/.test(patientCodeParam)) {
      return NextResponse.json({ error: 'كود المريض غير صالح' }, { status: 400, headers: noStore })
    }
    const lookupTerm = appointmentId ? '' : patientCodeParam || (phone || '').replace(/\D/g, '')
    if (lookupTerm) {
      const limited = await limitPatientLookup(req, slug, lookupTerm)
      if (limited) return trace.finish(limited)
    }

    const datesParam = searchParams.get('dates')
    const tvOnly = searchParams.get('tv') === '1' && !appointmentId && !phone
    const nowCairo = new Date()
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(nowCairo)
    const snapshotStartedAt = new Date().toISOString()

    // Warm path: read from Durable Object SQLite first (zero Firestore reads when warm).
    const cachedId = !datesParam ? (clinicIdBySlugCache.get(slug) || (await resolveClinicSlugFromRoom(slug)) || undefined) : undefined
    let clinicId = slug
    let clinicData: any = null
    let directlyRequested: any = null
    let allAppts: any[] = []

    if (cachedId) {
      const warmDay = await getOrHydrateDayFromRoom(cachedId, todayStr)
      if (warmDay && warmDay.clinic && (!warmDay.clinic.slug || warmDay.clinic.slug === slug || warmDay.clinicId === slug)) {
        clinicId = warmDay.clinicId
        clinicData = warmDay.clinic
        allAppts = warmDay.appointments
        if (appointmentId) {
          directlyRequested =
            allAppts.find((a) => String(a.id) === appointmentId) ||
            (await readDocument(`appointments/${appointmentId}`))
        }
      } else {
        const [cachedClinicDoc, directAppt, prefetchedAppts] = await Promise.all([
          readDocument(`clinics/${cachedId}`),
          appointmentId ? readDocument(`appointments/${appointmentId}`) : Promise.resolve(null),
          queryDocumentsByFields('appointments', { clinic_id: cachedId, date: todayStr }, 250),
        ])

        if (cachedClinicDoc && (cachedClinicDoc.slug === slug || cachedClinicDoc.id === slug)) {
          clinicId = String(cachedClinicDoc.id || cachedId)
          clinicData = cachedClinicDoc
          directlyRequested = directAppt
          await updateClinicMetaInRoom({ clinicId, clinic: cachedClinicDoc }).catch(() => null)
          allAppts = prefetchedAppts
        } else {
          clinicIdBySlugCache.delete(slug)
        }
      }
    }

    if (!clinicData && !allAppts.length) {
      const resolved = await resolveClinicDoc(slug)
      clinicId = resolved.clinicId
      clinicData = resolved.clinicData

      if (datesParam) {
        // Clinic/date scoped capacity rather than reading only the first 200
        // historical appointments and undercounting future bookings.
        const requestedDates = [...new Set(datesParam.split(',').map(d => d.trim()).filter(Boolean))]
        if (requestedDates.length > 14 ||
            requestedDates.some(d => !/^\d{4}-\d{2}-\d{2}$/.test(d))) {
          return NextResponse.json({ error: 'INVALID_DATE_RANGE' }, { status: 400, headers: noStore })
        }
        const results = await Promise.all(requestedDates.map(async day => {
          const roomDay = await getOrHydrateDayFromRoom(clinicId, day).catch(() => null)
          const items = roomDay
            ? roomDay.appointments
            : await queryDocumentsByFields('appointments', { clinic_id: clinicId, date: day }, 250)
          const active = items.filter((a: any) =>
            a.status !== 'cancelled' && a.status !== 'no_show' &&
            (!branchId || (a.branch_id || a.branchId) === branchId))
          return [day, active.length] as const
        }))
        return NextResponse.json({
          success: true,
          dailyCounts: Object.fromEntries(results),
          maxDailyBookings: Number(clinicData?.maxDailyBookings) || 0
        }, { headers: noStore })
      }

      const warmDay = await getOrHydrateDayFromRoom(clinicId, todayStr)
      const todayAppts = warmDay
        ? warmDay.appointments
        : await queryDocumentsByFields('appointments', { clinic_id: clinicId, date: todayStr }, 250)
      directlyRequested = appointmentId
        ? todayAppts.find(a => String(a.id) === appointmentId) || await readDocument(`appointments/${appointmentId}`)
        : null
      allAppts = todayAppts
    }

    if (appointmentId && directlyRequested &&
        ![directlyRequested.clinic_id, directlyRequested.clinicId].includes(clinicId)) {
      return NextResponse.json({ error: 'الحجز لا يتبع هذه العيادة' }, { status: 403, headers: noStore })
    }

    // If appointmentId was not found in `appointments`, check `clinic_lab_orders`
    let directlyRequestedLabOrder: any = null
    if (appointmentId && !directlyRequested) {
      const labDoc = await readDocument(`clinic_lab_orders/${appointmentId}`).catch(() => null)
      if (labDoc) {
        if (String(labDoc.clinicId || '') !== clinicId) {
          return NextResponse.json({ error: 'تذكرة المعمل لا تتبع هذه العيادة' }, { status: 403, headers: noStore })
        }
        directlyRequestedLabOrder = { ...labDoc, id: appointmentId }
      }
    }

    if (appointmentId && directlyRequested?.date && String(directlyRequested.date) !== todayStr && !phone) {
      const targetDateAppts = await queryDocumentsByFields(
        'appointments',
        { clinic_id: clinicId, date: String(directlyRequested.date) },
        250
      )
      const byId = new Map<string, any>()
      for (const a of allAppts) byId.set(String(a.id), a)
      for (const a of targetDateAppts) byId.set(String(a.id), a)
      allAppts = Array.from(byId.values())
    }

    const liveTurn = searchParams.get('view') === 'live-turn'
    const phoneKey = normalizeTrackingPhone(phone || '')
    const matchesPhone = (a: any) => Boolean(phoneKey) &&
      [a.phone, a.patientPhone].some(value => value && normalizeTrackingPhone(String(value)) === phoneKey)
    if (phoneKey && !appointmentId && (!liveTurn || !allAppts.some(a => matchesPhone(a) && a.status !== 'cancelled' && a.status !== 'no_show'))) {
      const variants = getPhoneSearchVariants(phone || '')
      const lookups = variants.flatMap(value => ['phone', 'patientPhone'].map(field =>
        queryDocumentsByFields('appointments', { clinic_id: clinicId, [field]: value }, 100)))
      const byId = new Map(allAppts.map(a => [a.id, a]))
      for (const a of (await Promise.all(lookups)).flat()) {
        if (!byId.has(a.id)) byId.set(a.id, a)
      }
      allAppts = [...byId.values()]
    }

    const clinicAppts = allAppts.filter((a: any) => a.clinic_id === clinicId || a.clinicId === clinicId)

    const allTodayAppts = clinicAppts
      .filter((a: any) => a.date === todayStr)
      .filter((a: any) => !branchId || a.branch_id === branchId || a.branchId === branchId || a.branchName === branchId)

    const inProgressAppt = allTodayAppts.find((a: any) => a.status === 'in_progress' || a.status === 'examining')
    const waitingAppts = sortQueue(allTodayAppts, clinicData)

    // 3. Handle phone / appointment / patientCode search (both Clinic Exams & Lab Orders)
    let matchingAppointments: any[] = []
    let patientQueueInfo: any = null
    // A 4-digit code can be guessed and booking ids are visible to the waiting
    // room screen, so those two never reveal the full name the clinic hides.
    const searchedByPhone = Boolean(phone) && !appointmentId
    const namesHidden = !searchedByPhone && (
      Boolean(patientCodeParam && !appointmentId) ||
      clinicData?.tvSettings?.showPatientName === false ||
      clinicData?.patientPrivacy?.showPatientName === false
    )
    const trackingName = (name: unknown) => (namesHidden ? maskTrackingName(name) : name)

    if (appointmentId || phone || patientCodeParam) {
      let matchedDocs: any[] = []

      if (appointmentId) {
        const directDoc: any = directlyRequested
        if (directDoc && (directDoc.clinic_id === clinicId || directDoc.clinicId === clinicId)) {
          matchedDocs.push({ id: appointmentId, ...directDoc })
        }
      }

      if (phone && matchedDocs.length === 0) {
        matchedDocs = clinicAppts.filter(matchesPhone)
      }

      if (patientCodeParam && !appointmentId) {
        const byCodeAppts = await queryDocumentsByFields(
          'appointments',
          { clinic_id: clinicId, patientCode: patientCodeParam },
          50,
        ).catch(() => [])
        const seen = new Set(matchedDocs.map((m) => String(m.id)))
        for (const a of byCodeAppts) {
          if (!seen.has(String(a.id))) {
            seen.add(String(a.id))
            matchedDocs.push(a)
          }
        }
      }

      // Sort matching appointments: Today's active first, then future upcoming, then past
      matchingAppointments = matchedDocs.map((appt: any) => {
        const apptDate = appt.date || todayStr
        const isToday = apptDate === todayStr
        const isFuture = apptDate > todayStr
        const isPast = apptDate < todayStr

        let queueInfo = null

        if (isToday) {
          queueInfo = calculatePatientLivePosition({
            targetAppointmentId: appt.id,
            targetAppointment: appt,
            allTodayAppointments: allTodayAppts,
            clinic: clinicData
          })
        } else if (isFuture) {
          queueInfo = calculatePatientLivePosition({
            targetAppointmentId: appt.id,
            targetAppointment: appt,
            allTodayAppointments: [],
            clinic: clinicData,
            bookingDateStr: apptDate
          })
        } else {
          // Past appointment
          queueInfo = {
            status: appt.status === 'completed' ? 'completed' : 'past',
            statusLabel: appt.status === 'completed' ? 'تم الكشف الطبي بنجاح' : 'حجز سابق',
            isCurrentTurn: false,
            isNextInLine: false,
            aheadCount: 0,
            effectivePosition: 0,
            estimatedWaitMins: 0,
            formattedWaitTime: 'منتهي',
            isPast: true
          }
        }

        return {
          id: appt.id,
          bookingType: 'clinic' as const,
          destination: 'غرفة الكشف',
          clinic_id: appt.clinic_id || appt.clinicId,
          branch_id: appt.branch_id || appt.branchId,
          queue_number: appt.queue_number ?? appt.queueNumber,
          calledAt: appt.calledAt,
          startedAt: appt.startedAt,
          patientName: trackingName(appt.patientName),
          phone: maskTrackingPhone(appt.phone || appt.patientPhone),
          serviceId: appt.serviceId,
          serviceName: appt.serviceName || 'كشف',
          branchId: appt.branch_id || appt.branchId,
          branchName: appt.branchName || 'الفرع الرئيسي',
          date: appt.date,
          time: appt.time || 'حسب الدور',
          queueNumber: appt.queue_number ?? appt.queueNumber,
          status: appt.status || 'waiting',
          paymentStatus: appt.paymentStatus || 'unpaid',
          isToday,
          isFuture,
          isPast,
          queueInfo
        }
      })

      // Also match Lab Orders (`clinic_lab_orders`) for ticket ID, phone, or patientCode
      let matchedLabDocs: any[] = []
      if (directlyRequestedLabOrder) {
        matchedLabDocs.push(directlyRequestedLabOrder)
      } else if (phone && !appointmentId) {
        const variants = getPhoneSearchVariants(phone || '')
        const labLookups = variants.map((value) =>
          queryDocumentsByFields('clinic_lab_orders', { clinicId, patientPhone: value }, 50).catch(() => []),
        )
        const byLabId = new Map<string, any>()
        for (const o of (await Promise.all(labLookups)).flat()) {
          if (o?.id && !byLabId.has(String(o.id))) byLabId.set(String(o.id), o)
        }
        matchedLabDocs = [...byLabId.values()]
      } else if (patientCodeParam && !appointmentId) {
        matchedLabDocs = await queryDocumentsByFields(
          'clinic_lab_orders',
          { clinicId, patientCode: patientCodeParam },
          50,
        ).catch(() => [])
      }

      if (matchedLabDocs.length > 0) {
        const warmLab = await getOrHydrateLabDayFromRoom(clinicId, todayStr).catch(() => null)
        const todayLabOrders = warmLab
          ? warmLab.orders
          : await queryDocumentsByFields('clinic_lab_orders', { clinicId, orderDate: todayStr }, 250).catch(() => [])
        for (const labOrd of matchedLabDocs) {
          const qInfo = calculateLabLivePosition({
            targetOrder: labOrd,
            allTodayLabOrders: todayLabOrders,
            clinic: clinicData,
            todayStr,
          })
          const tracked = sanitizeLabOrderForTracking(labOrd, qInfo, todayStr)
          matchingAppointments.push({ ...tracked, patientName: trackingName(tracked.patientName) })
        }
      }

      // Sort: active/today first, then future by date ascending, then past by date descending
      matchingAppointments.sort((a, b) => {
        if (a.isToday && !b.isToday) return -1
        if (!a.isToday && b.isToday) return 1
        if (a.isFuture && b.isFuture) {
          return new Date(a.date).getTime() - new Date(b.date).getTime()
        }
        if (a.isFuture && !b.isFuture) return -1
        if (!a.isFuture && b.isFuture) return 1
        return new Date(b.date).getTime() - new Date(a.date).getTime()
      })

      if (appointmentId) {
        const specific = matchingAppointments.find((a) => a.id === appointmentId)
        if (specific) patientQueueInfo = specific.queueInfo
      } else if (matchingAppointments.length > 0) {
        patientQueueInfo = matchingAppointments[0].queueInfo
      }
    }

    if (liveTurn) {
      return NextResponse.json({ success: true, matchingAppointments }, { headers: noStore })
    }

    const currentTurn =
      (inProgressAppt?.queue_number ?? inProgressAppt?.queueNumber) ||
      ((waitingAppts[0]?.queue_number ?? waitingAppts[0]?.queueNumber) ?? 1)
    const aheadCount = patientQueueInfo?.aheadCount ?? waitingAppts.length
    const waitMinutes = patientQueueInfo?.estimatedWaitMins ?? (aheadCount * 15)

    const queueWatermark = computeQueueWatermark(
      directlyRequested ? [...allTodayAppts, { id: appointmentId, ...directlyRequested }] : allTodayAppts,
      snapshotStartedAt
    )

    const hideTvPatientName =
      clinicData?.tvSettings?.showPatientName === false ||
      clinicData?.patientPrivacy?.showPatientName === false

    let labQueue: any = null
    let labWatermark: any = null
    if (tvOnly && clinicData && (isClinicFeatureEnabled(clinicData, 'dualTvScreen') || isClinicFeatureEnabled(clinicData, 'lab') || isClinicFeatureEnabled(clinicData, 'labBooking'))) {
      const warmLab = await getOrHydrateLabDayFromRoom(clinicId, todayStr).catch(() => null)
      const labOrders = warmLab
        ? warmLab.orders
        : await queryDocumentsByFields('clinic_lab_orders', { clinicId, orderDate: todayStr }, 250).catch(() => [])
      labWatermark = warmLab?.labWatermark || computeQueueWatermark(labOrders, snapshotStartedAt)
      labQueue = buildLabQueueProjection({
        clinic: clinicData,
        date: todayStr,
        branchId,
        labOrders,
      })
    }

    return NextResponse.json({
      success: true,
      serverTime: new Date().toISOString(),
      queueWatermark,
      ...(labWatermark ? { labWatermark } : {}),
      currentTurn,
      aheadCount,
      waitMinutes,
      totalWaiting: waitingAppts.length,
      isExamining: Boolean(inProgressAppt),
      labQueue,
      clinic: clinicData ? {
        id: clinicId,
        name: clinicData.clinicName || clinicData.name,
        doctorName: clinicData.doctorName,
        specialty: clinicData.specialty,
        logoUrl: clinicData.logoUrl,
        primaryColor: clinicData.primaryColor,
        secondaryColor: clinicData.secondaryColor
      } : null,
      tvQueue: {
        currentPatient: inProgressAppt ? {
          id: inProgressAppt.id,
          queueNumber: inProgressAppt.queue_number ?? inProgressAppt.queueNumber,
          patientName: hideTvPatientName
            ? `مريض #${inProgressAppt.queue_number ?? inProgressAppt.queueNumber}`
            : inProgressAppt.patientName,
          patientCode: clinicData?.patientPrivacy?.showPatientCode === false ? undefined : inProgressAppt.patientCode,
          status: inProgressAppt.status,
          calledAt: inProgressAppt.calledAt,
          startedAt: inProgressAppt.startedAt,
          branchId: inProgressAppt.branch_id || inProgressAppt.branchId || null,
          branchName: inProgressAppt.branchName || '',
          serviceId: inProgressAppt.serviceId || '',
          serviceName: inProgressAppt.serviceName || 'كشف طبي'
        } : null,
        nextWaitingPatients: waitingAppts.slice(0, 10).map((a: any) => ({
          id: a.id,
          queueNumber: a.queue_number ?? a.queueNumber,
          patientName: hideTvPatientName
            ? `مريض #${a.queue_number ?? a.queueNumber}`
            : a.patientName,
          patientCode: clinicData?.patientPrivacy?.showPatientCode === false ? undefined : a.patientCode,
          status: a.status || 'waiting',
          branchId: a.branch_id || a.branchId || null,
          branchName: a.branchName || '',
          serviceId: a.serviceId || '',
          serviceName: a.serviceName || 'كشف طبي',
          priorityNext: Boolean(a.priorityNext),
          isUrgent: Boolean(a.isUrgent),
          createdAt: a.createdAt || null,
          requeuedAt: a.requeuedAt || null,
        }))
      },
      currentPatientExamining: inProgressAppt
        ? {
            queueNumber: inProgressAppt.queue_number,
            label: `مريض دور #${inProgressAppt.queue_number}`
          }
        : null,
      patientQueueInfo,
      patientAppointment: matchingAppointments[0] || null,
      matchingAppointments
    }, { headers: noStore })
  } catch (error: any) {
    console.error('Queue API error:', error)
    const isQuota = isFirestoreQuotaError(error)
    return NextResponse.json(
      { error: isQuota ? 'الخدمة مزدحمة مؤقتاً (تجاوز حد القراءة)، يرجى المحاولة بعد قليل' : 'حدث خطأ في الخادم أثناء جلب بيانات الانتظار' },
      { status: isQuota ? 503 : 500, headers: noStore }
    )
  }
}
