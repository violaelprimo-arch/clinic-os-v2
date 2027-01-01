import { CASH_ONLY_ERROR, isPaymentMethodAllowed } from '@/lib/payment-methods'
import { NextRequest, NextResponse } from 'next/server'
// firebase client SDK removed - all server operations use firebase-rest
import {
  isFirestoreQuotaError,
  readDocument,
  queryDocumentsByField,
  queryDocumentsByFields,
  writeDocument,
} from '@/lib/server/firebase-rest'
import {
  getClinicMetaFromRoom,
  getOrHydrateDayFromRoom,
  resolveClinicSlugFromRoom,
  setClinicSlugInRoom,
  updateClinicMetaInRoom,
  upsertAppointmentInRoom,
} from '@/lib/server/queue-room-client'
import { scheduleBackgroundTask } from '@/lib/server/background-task'
import { checkEdgeRateLimit, getClientIp, logStructuredEvent } from '@/lib/server/edge-resilience'
import { cleanText, isPhoneLike, isYmd, pickText, RESIDENCE_KEYS } from '@/lib/server/clean-input'
import { publicErrorMessage } from '@/lib/server/public-error'
import { ApiError, assertSameOrigin } from '@/lib/server/owner-access'
import { verifySessionToken } from '@/lib/auth-crypto'
import { canonicalizeBranches } from '@/lib/branchCanonical'

import { createServerNotification } from '@/lib/server/clinic-notifications'
import { issueBookingPushClaim } from '@/lib/server/push-access'
import { dispatchPatientPushNotification } from '@/lib/pushDispatcher'
import { createAtomicAppointmentServer } from '@/lib/server/firebase-rest'
import { allocateOrGetClinicPatientServer } from '@/lib/server/erp-store'
import { buildPatientFilePath, createPatientFileToken } from '@/lib/server/patient-portal-access'
import { scheduleAppointmentNotifications } from '@/lib/server/whatsapp-scheduler'
import { isClinicSuspended } from '@/lib/clinicAccessPolicy'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'
import { calculatePatientLivePosition } from '@/lib/queueCalculations'
import {
  resolveEffectiveDailyLimit,
  isAppointmentActive,
  getCairoDateString,
  findNearestAvailableDate,
  validateBookingAvailability,
  CAPACITY_FULL_MESSAGE
} from '@/lib/bookingCapacity'

export async function POST(req: NextRequest) {
  const rl = checkEdgeRateLimit({
    key: `book:${getClientIp(req)}`,
    limit: 25,
    windowMs: 60_000,
  })
  if (!rl.allowed) {
    logStructuredEvent('warn', 'rate_limit.book', { ip: getClientIp(req) })
    return NextResponse.json(
      { error: 'تم إرسال عدد كبير من طلبات الحجز، يرجى الانتظار قليلاً' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
    )
  }

  try {
    assertSameOrigin(req)
    const body = await req.json().catch(() => ({}))
    const {
      slug = 'zizo',
      patientName,
      patientPhone,
      serviceId = '1',
      serviceName = 'كشف عادي',
      branchId,
      date
    } = body

    if (!patientName || !patientPhone) {
      return NextResponse.json(
        { error: 'الاسم ورقم الهاتف مطلوبان لإتمام الحجز' },
        { status: 400 }
      )
    }

    const cleanPhone = String(patientPhone).replace(/\s+/g, '')
    const cleanName = cleanText(patientName, 120)
    if (cleanName.length < 2 || !isPhoneLike(cleanPhone)) {
      return NextResponse.json({ error: 'راجع اسم المريض ورقم الهاتف' }, { status: 400 })
    }
    if (date && !isYmd(date)) {
      return NextResponse.json({ error: 'تاريخ الحجز غير صالح' }, { status: 400 })
    }
    const age = cleanText(body.age, 10)
    const birthDate = isYmd(body.birthDate) ? body.birthDate : null
    const gender = cleanText(body.gender, 20)
    const time = cleanText(body.time, 30) || '10:00 AM'
    const paymentMethod = /^[a-z_]{2,30}$/.test(String(body.paymentMethod)) ? String(body.paymentMethod) : 'cash'
    const residence = pickText(body.residence, RESIDENCE_KEYS)

    // 1. Resolve clinic by clinicId or slug (DO/indexed lookup — never scan all clinics)
    let clinicId = body.clinicId
    let cData: any = null

    if (typeof clinicId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(clinicId)) {
      cData =
        (await getClinicMetaFromRoom(clinicId)) ||
        (await readDocument('clinics/' + clinicId))
    }

    if (!cData) {
      const mappedId = await resolveClinicSlugFromRoom(String(slug))
      if (mappedId) {
        cData =
          (await getClinicMetaFromRoom(mappedId)) ||
          (await readDocument('clinics/' + mappedId))
        if (cData && (cData.slug === slug || cData.id === slug)) {
          clinicId = String(cData.id || mappedId)
        } else {
          cData = null
        }
      }
    }

    if (!cData) {
      const [directSlugDoc, bySlug] = await Promise.all([
        /^[A-Za-z0-9_-]{1,128}$/.test(String(slug))
          ? readDocument('clinics/' + String(slug)).catch(() => null)
          : Promise.resolve(null),
        queryDocumentsByField('clinics', 'slug', String(slug), 1).catch(() => []),
      ])
      const found =
        (bySlug && bySlug[0]) ||
        (directSlugDoc && (directSlugDoc.slug === slug || directSlugDoc.id === slug)
          ? directSlugDoc
          : null)
      if (found) {
        clinicId = String(found.id)
        cData = found
      }
    }

    if (!cData) {
      return NextResponse.json({ error: 'العيادة غير موجودة' }, { status: 404 })
    }

    await Promise.all([
      setClinicSlugInRoom(String(cData.slug || slug), clinicId).catch(() => null),
      updateClinicMetaInRoom({ clinicId, clinic: cData }).catch(() => null),
    ])

    // 2. Check subscription consistently with doctor access and Cairo timezone.
    if (isClinicSuspended(cData)) {
      return NextResponse.json(
        { error: 'عذراً، اشتراك العيادة منتهي أو تم إيقافها من إدارة المنصة' },
        { status: 403 }
      )
    }

    // The owner can close patient self-booking; staff keep booking from inside.
    if (!isClinicFeatureEnabled(cData, 'onlineBooking')) {
      return NextResponse.json(
        { error: 'الحجز أونلاين غير متاح حالياً، برجاء التواصل مع العيادة' },
        { status: 403 }
      )
    }
    if (!isPaymentMethodAllowed(cData, paymentMethod)) {
      return NextResponse.json({ error: CASH_ONLY_ERROR, code: 'CASH_ONLY' }, { status: 400 })
    }

    // Resolve booking date in Cairo timezone
    const todayCairo = getCairoDateString()
    const bookingDate = date || todayCairo

    // Fail closed on unregistered, paused or duplicate branches.
    // A forged POST must never bypass restrictions shown in the patient UI.
    if (typeof branchId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(branchId)) {
      return NextResponse.json({ error: 'يرجى اختيار فرع مسجل ومتاح للحجز' }, { status: 400 })
    }
    const [bData, byClinicIdBranches, byClinicUnderscoreBranches] = await Promise.all([
      readDocument(`branches/${branchId}`),
      queryDocumentsByField('branches', 'clinicId', clinicId, 50).catch(() => []),
      queryDocumentsByField('branches', 'clinic_id', clinicId, 50).catch(() => []),
    ])
    if (!bData || bData.isArchived === true || bData.isOpen === false) {
      return NextResponse.json({ error: 'الفرع مغلق أو غير متاح للحجز' }, { status: 409 })
    }
    if (![bData.clinicId, bData.clinic_id].includes(clinicId)) {
      return NextResponse.json({ error: 'الفرع المحدد لا يتبع هذه العيادة' }, { status: 403 })
    }
    const clinicRegisteredBranches = [
      ...new Map(
        [...byClinicIdBranches, ...byClinicUnderscoreBranches].map((b: any) => [String(b.id), b]),
      ).values(),
    ]
    const publishedBranches = canonicalizeBranches(clinicRegisteredBranches)
    if (!publishedBranches.some((b) => b.id === branchId && b.isOpen !== false)) {
      return NextResponse.json({ error: 'يوجد سجل مكرر أو موقوف لهذا الفرع؛ يرجى تحديث الصفحة أو التواصل مع إدارة العيادة' }, { status: 409 })
    }

    // Unified resolution: clinic limit takes precedence for single clinic, sub-branch limit respected in multi-branch
    const effectiveLimit = resolveEffectiveDailyLimit(cData, bData as { maxDailyBookings?: number | string; isMain?: boolean }, Boolean(cData.branchesEnabled))

    // 3. Enforce server-side service price and reject client tampering (A05 - P1 Protection)
    let verifiedServicePrice = 0
    let verifiedServiceName = String(serviceName || 'كشف عيادة')
    let verifiedServiceId = String(serviceId || '')

    if (Array.isArray(cData.services) && cData.services.length > 0) {
      const matched = cData.services.find(
        (s: any) => String(s.id) === String(serviceId) || String(s.name).trim() === String(serviceName).trim()
      )
      if (matched) {
        verifiedServicePrice = Number(matched.price) || 0
        verifiedServiceName = matched.name || verifiedServiceName
        verifiedServiceId = String(matched.id ?? verifiedServiceId)
      } else {
        return NextResponse.json({ error: 'الخدمة المختارة غير مسجلة في العيادة' }, { status: 400 })
      }
    } else {
      return NextResponse.json({ error: 'لا توجد خدمات طبية متاحة للحجز حالياً' }, { status: 409 })
    }

    // The transfer reference is typed by the patient; the amount is not.
    const senderAccount = cleanText(body.paymentDetails?.senderAccount, 120)
    const paymentDetails = senderAccount
      ? {
          senderAccount,
          receiverAccount: cleanText(body.paymentDetails?.receiverAccount, 120) || null,
          expectedAmount: verifiedServicePrice,
          paymentMethod,
        }
      : null
    const branchName = cleanText(bData.name || bData.branchName || body.branchName, 120)

    // 4. Calculate existing active appointments for this clinic/date (DO cache first, scoped REST fallback)
    const warmDay = await getOrHydrateDayFromRoom(clinicId, bookingDate).catch(() => null)
    const allAppts = warmDay
      ? warmDay.appointments
      : await queryDocumentsByFields('appointments', { clinic_id: clinicId, date: bookingDate }, 250)
    const activeAppts = allAppts.filter((d: any) =>
      (d.clinic_id === clinicId || d.clinicId === clinicId) &&
      d.date === bookingDate &&
      isAppointmentActive(d.status)
    )

    const activeScoped = branchId && effectiveLimit > 0
      ? activeAppts.filter((d: any) => (d.branch_id || d.branchId || null) === branchId)
      : activeAppts

    // 5. Enforce full booking schedule, hours, and capacity availability
    const validation = validateBookingAvailability({
      bookingDate,
      clinic: cData,
      branch: bData,
      hasMultipleBranches: Boolean(cData.branchesEnabled),
      currentActiveBookings: activeScoped.length,
      isRtl: true,
      serviceId: verifiedServiceId
    })

    if (!validation.isValid) {
      return NextResponse.json(
        {
          error: validation.error,
          isFull: validation.status === 'full',
          status: validation.status,
          limit: validation.effectiveLimit,
          nextAvailableDate: validation.nextAvailableDate || null,
          nextAvailableFormatted: validation.nextAvailableFormatted || null
        },
        { status: 400 }
      )
    }

    // Duplicate booking protection (accidental double submit within active session)
    const cleanDigits = cleanPhone.replace(/[^0-9]/g, '')
    const existingDuplicate: any = activeAppts.find((d: any) => {
      const dPhone = String(d.phone || '').replace(/[^0-9]/g, '')
      const dName = String(d.patientName || '').trim().toLowerCase()
      const dService = String(d.serviceId || '')
      return (
        dPhone === cleanDigits &&
        dName === cleanName.toLowerCase() &&
        dService === String(serviceId) &&
        (d.status === 'waiting' || d.status === 'in_progress')
      )
    })

    if (existingDuplicate) {
      return NextResponse.json({
        success: true,
        isExisting: true,
        patientCode: '',
        patientFileUrl: '',
        returningPatient: true,
        appointmentId: existingDuplicate.id,
        queueNumber: existingDuplicate.queue_number,
        aheadCount: 0,
        date: existingDuplicate.date,
        time: existingDuplicate.time,
        branchName: existingDuplicate.branchName || branchName || 'الفرع الرئيسي',
        serviceName: existingDuplicate.serviceName || verifiedServiceName,
        servicePrice: existingDuplicate.servicePrice || verifiedServicePrice
      })
    }

    const aheadCount = activeScoped.filter(
      (d: any) => d.status === 'waiting' || !d.status
    ).length

    const isUrgent =
      String(verifiedServiceName).includes('مستعجل') ||
      String(verifiedServiceName).includes('طوارئ') ||
      String(serviceId) === '3'

    let calculatedAge = age ? String(age).trim() : ''
    if (!calculatedAge && birthDate) {
      const bYear = new Date(birthDate).getFullYear()
      const curYear = new Date().getFullYear()
      if (bYear > 1900 && bYear <= curYear) {
        calculatedAge = String(curYear - bYear)
      }
    }

    // A returning patient's code and file link open old visits, and anyone can
    // type a name and mobile here. They go to that mobile on WhatsApp only,
    // unless this browser is already signed in to the same file.
    const patientSession = await verifySessionToken(req.cookies.get('patient_session')?.value || '')
    const signedInPatientId = patientSession.valid && patientSession.payload?.role === 'patient' &&
      patientSession.payload.clinicId === clinicId ? String(patientSession.payload.patientId || '') : ''

    // Allocate or retrieve permanent numeric patient code within this clinic
    const clinicPatient = await allocateOrGetClinicPatientServer({
      clinicId,
      name: cleanName,
      phone: cleanPhone,
      age: calculatedAge || null,
      birthDate: birthDate || null,
      gender: gender || 'أنثى',
      residence: residence || null,
    }).catch((error) => {
      // Booking must still succeed, but a missing patient file has to be visible in logs.
      logStructuredEvent('error', 'booking.patient_file_failed', {
        clinicId,
        message: error instanceof Error ? error.message : String(error),
      })
      return null
    })

    const isNewPatientFile = Boolean(clinicPatient && clinicPatient.createdAt === clinicPatient.updatedAt)
    const canSeeFile = isNewPatientFile || Boolean(clinicPatient && signedInPatientId === clinicPatient.id)

    const newAppt = {
      clinic_id: clinicId,
      branch_id: branchId || null,
      branchName: branchName || 'الفرع الرئيسي',
      patientId: clinicPatient?.id || '',
      patientCode: clinicPatient?.patientCode || '',
      patientName: cleanName,
      phone: cleanPhone,
      age: calculatedAge || null,
      birthDate: birthDate || null,
      gender: gender || 'أنثى',
      serviceId: String(serviceId),
      serviceName: verifiedServiceName,
      servicePrice: verifiedServicePrice,
      isUrgent,
      date: bookingDate,
      time: String(time),
      whatsappConsent: body.whatsappConsent === true,
      whatsappConsentPreferences:
        body.whatsappConsentPreferences && typeof body.whatsappConsentPreferences === 'object'
          ? {
              booking: body.whatsappConsentPreferences.booking !== false,
              reminders: body.whatsappConsentPreferences.reminders !== false,
              documents: body.whatsappConsentPreferences.documents !== false,
            }
          : null,
      whatsappReminderTime: cleanText(body.time, 30) || validation.shifts?.[0]?.start || null,
      whatsappHasFixedTime: Boolean(body.time),
      status: 'waiting',
      paymentMethod: paymentMethod || 'cash',
      // Only clinic staff can mark a booking as paid.
      paymentStatus: 'unpaid',
      paymentDetails,
      source: 'online',
      patientResidenceSnapshot: residence || null,
      // Optional complaint typed by the patient while booking (shown to reception + doctor only).
      ...(typeof body.chiefComplaint === 'string' && body.chiefComplaint.trim()
        ? { chiefComplaint: body.chiefComplaint.trim().slice(0, 500), chiefComplaintUpdatedBy: 'patient' }
        : {}),
      createdAt: new Date().toISOString()
    }

    // 5. Atomically allocate sequential queue number and verify quota inside single transaction (A06 - P1 Concurrency)
    let newApptId: string
    let queueNumber: number

    try {
      const observedMaxQueue = Math.max(
        0,
        ...allAppts
          .filter((d: any) => (d.clinic_id === clinicId || d.clinicId === clinicId) && d.date === bookingDate)
          .filter((d: any) => !branchId || (d.branch_id || d.branchId) === branchId)
          .map((d: any) => Number(d.queue_number) || 0)
      )
      const atomicRes = await createAtomicAppointmentServer(newAppt, effectiveLimit, activeScoped.length, observedMaxQueue)
      newApptId = atomicRes.id
      queueNumber = atomicRes.queueNumber
    } catch (atomicErr: any) {
      if (atomicErr?.message?.includes('QUOTA_EXCEEDED')) {
        const nearest = findNearestAvailableDate({
          requestedDateStr: bookingDate,
          limit: effectiveLimit,
          dailyCounts: { [bookingDate]: effectiveLimit },
          schedule: bData?.weeklySchedule || cData?.weeklySchedule || [],
          serviceId: verifiedServiceId
        })
        return NextResponse.json(
          {
            error: CAPACITY_FULL_MESSAGE,
            isFull: true,
            limit: effectiveLimit,
            nextAvailableDate: nearest?.nearestDateStr || null,
            nextAvailableFormatted: nearest?.formattedDate || null
          },
          { status: 400 }
        )
      }
      throw atomicErr
    }

    const docRef = { id: newApptId }

    // Auto-create patient account if missing via direct document read (zero collection scan)
    try {
      const accId = 'patient-' + cleanPhone.replace(/\+/g, '')
      const existingAcc = await readDocument('patient_accounts/' + accId).catch(() => null)
      if (!existingAcc) {
        await writeDocument('patient_accounts/' + accId, {
          clinic_id: clinicId,
          name: cleanName,
          phone: cleanPhone,
          age: calculatedAge || '',
          createdAt: new Date().toISOString()
        }, true)
      }
    } catch (e) {
      console.warn('Patient account auto creation notice:', e)
    }

    // Persist both patient and staff notifications on the trusted server first,
    // then push the new appointment + notification ping into Durable Object.
    await Promise.allSettled([
      createServerNotification({
        clinicId, branchId, recipientTarget: clinicId,
        recipientType: 'staff', type: 'new_booking', title: 'حجز جديد',
        body: `حجز جديد برقم دور #${queueNumber} (${verifiedServiceName})`,
        eventId: `new_booking_${clinicId}_${docRef.id}`,
        appointmentId: docRef.id,
      }),
      createServerNotification({
        clinicId, branchId, recipientTarget: cleanPhone,
        recipientType: 'patient', type: 'booking_confirmed',
        title: 'تم تسجيل حجزك بنجاح',
        body: `تم تأكيد حجزك برقم دور #${queueNumber} بتاريخ ${bookingDate}.`,
        eventId: `booking_confirmed_${docRef.id}`,
        appointmentId: docRef.id,
      }),
    ])

    const committedAppointment = {
      ...newAppt,
      id: docRef.id,
      queue_number: queueNumber,
      updatedAt: newAppt.createdAt,
    }
    await upsertAppointmentInRoom({
      clinicId,
      date: bookingDate,
      appointment: committedAppointment,
      clinic: cData,
      commitIso: newAppt.createdAt,
      notifyChanged: true,
    }).catch(() => null)

    scheduleBackgroundTask(
      () =>
        Promise.allSettled([
          isClinicFeatureEnabled(cData, 'patientAlerts') && dispatchPatientPushNotification({
            type: 'booking_confirmed', clinicId, appointmentId: docRef.id,
            title: 'تم تأكيد الحجز', body: `رقم دورك #${queueNumber}.`,
            url: `/clinic/${slug}/track/${docRef.id}`,
            eventId: `booking_push_${docRef.id}`,
          }),
          dispatchPatientPushNotification({
            type: 'new_booking', clinicId, recipientType: 'staff',
            title: 'حجز جديد في العيادة',
            body: `حجز جديد برقم دور #${queueNumber}.`,
            url: `/clinic/${slug}/admin`,
            eventId: `staff_booking_push_${docRef.id}`,
          }),
        ]),
      'booking-push-fanout',
    )

    scheduleBackgroundTask(
      () =>
        scheduleAppointmentNotifications({
          id: docRef.id,
          clinicId,
          clinicSlug: slug,
          patientName: cleanName,
          patientPhone: cleanPhone,
          clinicName: cData?.clinicName || cData?.name || '',
          doctorName: cData?.doctorName || '',
          branchName: String(newAppt.branchName || ''),
          date: bookingDate,
          time,
          whatsappConsent: newAppt.whatsappConsent,
          whatsappConsentPreferences: newAppt.whatsappConsentPreferences || undefined,
          whatsappReminderTime: newAppt.whatsappReminderTime,
          whatsappHasFixedTime: newAppt.whatsappHasFixedTime,
          patientCode: newAppt.patientCode || undefined,
          clinicDoc: cData,
        }),
      'whatsapp-booking-notifications',
    )

    // A signed, appointment-scoped capability allows the booking device to
    // opt in to background push without granting access to patient records.
    let pushRegistrationToken: string | null = null
    try {
      pushRegistrationToken = await issueBookingPushClaim(clinicId, docRef.id)
    } catch (error) {
      console.warn('[booking] Push opt-in unavailable:',
        error instanceof Error ? error.message : 'UNKNOWN')
    }

    // Compute schedule-anchored queue position and entrance estimate
    const livePos = calculatePatientLivePosition({
      targetAppointment: {
        id: docRef.id,
        queue_number: queueNumber,
        date: bookingDate,
        branch_id: branchId || null,
        serviceId: serviceId ? String(serviceId) : undefined,
        serviceName: verifiedServiceName,
        status: 'waiting'
      },
      allTodayAppointments: [
        ...activeScoped.map((d: any) => ({ id: d.id, ...d })),
        {
          id: docRef.id,
          queue_number: queueNumber,
          date: bookingDate,
          branch_id: branchId || null,
          serviceId: serviceId ? String(serviceId) : undefined,
          serviceName: verifiedServiceName,
          status: 'waiting'
        }
      ],
      clinic: cData,
      branch: bData,
      bookingDateStr: bookingDate
    })

    let patientFileUrl = ''
    if (canSeeFile && clinicPatient?.patientCode && isClinicFeatureEnabled(cData, 'patientPortal')) {
      try {
        patientFileUrl = buildPatientFilePath(
          String(cData.slug || slug),
          clinicPatient.patientCode,
          await createPatientFileToken({ clinicId, patientCode: clinicPatient.patientCode }),
        )
      } catch (error) {
        console.warn('[booking] Patient file link unavailable:', error instanceof Error ? error.message : 'UNKNOWN')
      }
    }

    return NextResponse.json({
      success: true,
      appointmentId: docRef.id,
      id: docRef.id,
      bookingType: 'clinic',
      patientCode: canSeeFile ? clinicPatient?.patientCode || '' : '',
      patientFileUrl,
      returningPatient: !canSeeFile,
      pushRegistrationToken,
      queueNumber,
      aheadCount: livePos.aheadCount,
      effectivePosition: livePos.effectivePosition,
      estimatedWaitMinutes: livePos.estimatedWaitMins,
      estimatedEntranceTime12H: livePos.estimatedEntranceTime12H,
      estimatedEntranceDateTime: livePos.estimatedEntranceDateTime,
      formattedWaitTime: livePos.formattedWaitTime,
      isEstimateConfirmed: livePos.isEstimateConfirmed,
      date: bookingDate,
      time: String(time),
      branchName: branchName || 'الفرع الرئيسي',
      serviceName: verifiedServiceName,
      servicePrice: verifiedServicePrice,
      appointment: {
        id: docRef.id,
        queueNumber,
        aheadCount: livePos.aheadCount,
        date: bookingDate,
        time: String(time),
        branchName: branchName || 'الفرع الرئيسي',
        patientName: cleanName,
        servicePrice: verifiedServicePrice
      }
    })
  } catch (err: any) {
    if (err instanceof ApiError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('Error booking appointment:', err)
    const isQuota = isFirestoreQuotaError(err)
    return NextResponse.json(
      { error: isQuota ? 'الخدمة مزدحمة مؤقتاً، يرجى المحاولة بعد قليل' : publicErrorMessage(err, 'حدث خطأ أثناء حجز الموعد') },
      { status: isQuota ? 503 : 500 }
    )
  }
}
