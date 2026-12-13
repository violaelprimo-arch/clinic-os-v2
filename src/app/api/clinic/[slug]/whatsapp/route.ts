import { NextRequest, NextResponse } from 'next/server'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { sameOriginMutation } from '@/lib/server/push-access'
import { writeDocument } from '@/lib/server/firebase-rest'
import {
  getWpSenderConfig,
  getPublicWpSenderSummary,
  checkWpSenderSessionHealth,
  createWpSenderSession,
  getWpSenderQrCode,
  reconnectWpSenderSession,
  isMockSessionId,
} from '@/lib/server/wp-sender'
import {
  DEFAULT_WHATSAPP_SETTINGS,
  getClinicWhatsAppConfig,
  getPlatformWhatsAppDefaults,
  getPlatformWhatsAppTemplates,
  resolveEffectiveWhatsAppTemplates,
  requeueWaitingJobsForClinic,
} from '@/lib/server/whatsapp-scheduler'
import {
  messageDefaults,
  WHATSAPP_TEMPLATE_KEYS,
  normalizeTemplateText,
  validateTemplateText,
  type WhatsAppTemplateKey,
  type WhatsAppTemplateAuditEntry,
} from '@/lib/clinic-message-templates'
import { isSafeReviewUrl, resolveEffectiveWhatsAppPolicy } from '@/lib/whatsapp-policy'
import { queryDocumentsByField, queryAllDocumentsByField } from '@/lib/server/firebase-rest'
import { invalidateClinicWhatsAppConfigCache } from '@/lib/server/whatsapp-scheduler'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params
  const staff = await getCurrentClinicStaff(req, slug)
  if (!staff) return NextResponse.json({ error: 'غير مصرح' }, { status: 401, headers: noStore })

  const [doc, platformDefaults] = await Promise.all([
    getClinicWhatsAppConfig(staff.clinicId),
    getPlatformWhatsAppDefaults(),
  ])
  const policy = resolveEffectiveWhatsAppPolicy({
    platformDefaults,
    clinic: staff.clinic,
    waConfig: doc,
  })

  if (!policy.sectionVisible) {
    return NextResponse.json(
      { error: 'قسم رسائل واتساب مخفي أو معطل من مالك المنصة.', code: 'WHATSAPP_SECTION_HIDDEN' },
      { status: 403, headers: noStore },
    )
  }

  const rawSessionId = typeof doc?.sessionId === 'string' ? doc.sessionId.trim() : ''
  const hasMockSession = Boolean(rawSessionId && isMockSessionId(rawSessionId) && process.env.WPSENDER_LIVE_ENABLED === 'true')
  if (hasMockSession) {
    const nowIso = new Date().toISOString()
    await writeDocument(
      `clinic_whatsapp_configs_backup/${staff.clinicId}_${Date.now()}`,
      { clinicId: staff.clinicId, backedUpAt: nowIso, reason: 'mock_session_id_cleanup', previousConfig: doc },
      false,
    ).catch(() => {})
    await writeDocument(
      `clinic_whatsapp_configs/${staff.clinicId}`,
      { sessionId: null, senderNumber: null, connected: false, sessionStatus: 'disconnected', status: 'disconnected', updatedAt: nowIso },
      true,
    ).catch(() => {})
  }

  const persistedCfg = doc
    ? {
        clinicId: staff.clinicId,
        sessionId: hasMockSession ? null : doc.sessionId,
        senderNumber: hasMockSession ? null : doc.senderNumber,
      }
    : { clinicId: staff.clinicId, sessionId: null, senderNumber: null }
  const entry = getWpSenderConfig(staff.clinicId, persistedCfg)

  if (req.nextUrl.searchParams.get('qr') === '1') {
    if (staff.user.role !== 'doctor') {
      return NextResponse.json({ error: 'إدارة ربط الجلسة متاحة للطبيب فقط' }, { status: 403, headers: noStore })
    }
    if (!policy.serviceEnabled) {
      return NextResponse.json({ error: 'خدمة واتساب معطلة حاليًا من مالك المنصة' }, { status: 403, headers: noStore })
    }
    if (!entry || entry.mode === 'off') {
      return NextResponse.json({ error: 'الربط غير متاح لهذه العيادة حاليًا' }, { status: 404, headers: noStore })
    }
    // Reading a QR must never allocate a new provider session. Only init_session may create.
    if (!entry.sessionId) {
      return NextResponse.json({ success: false, error: 'MISSING_SESSION_ID', connected: false }, { status: 409, headers: noStore })
    }
    const qrRes = await getWpSenderQrCode(staff.clinicId, { persistedConfig: persistedCfg })
    if (qrRes.success && qrRes.sessionId && qrRes.sessionId !== entry.sessionId) {
      const nowIso = new Date().toISOString()
      await writeDocument(
        `clinic_whatsapp_configs/${staff.clinicId}`,
        {
          clinicId: staff.clinicId,
          clinicSlug: slug,
          sessionId: qrRes.sessionId,
          connected: Boolean(qrRes.connected),
          sessionStatus: qrRes.connected ? 'connected' : 'disconnected',
          status: qrRes.connected ? 'connected' : 'linking',
          updatedAt: nowIso,
        },
        true,
      ).catch(() => {})
    }
    if (qrRes.connected) {
      const nowIso = new Date().toISOString()
      await writeDocument(
        `clinic_whatsapp_configs/${staff.clinicId}`,
        {
          clinicId: staff.clinicId,
          clinicSlug: slug,
          connected: true,
          sessionStatus: 'connected',
          status: 'connected',
          ...(qrRes.senderNumber ? { senderNumber: qrRes.senderNumber } : {}),
          lastConnectedAt: nowIso,
          updatedAt: nowIso,
        },
        true,
      ).catch(() => {})
    }
    return NextResponse.json(
      {
        success: qrRes.success,
        qrCode: qrRes.qrCode || null,
        connected: Boolean(qrRes.connected),
        sessionId: qrRes.sessionId || entry.sessionId || null,
        senderNumber: qrRes.connected ? (qrRes.senderNumber || entry.senderNumber || null) : null,
        error: qrRes.error || null,
      },
      { status: qrRes.success ? 200 : 502, headers: noStore },
    )
  }

  const savedTemplates = (doc?.templates || {}) as Partial<Record<WhatsAppTemplateKey, string>>
  const platformTemplates = await getPlatformWhatsAppTemplates()
  const effectiveTemplates = resolveEffectiveWhatsAppTemplates(platformTemplates, doc, policy)
  const templateAudit = {} as Record<WhatsAppTemplateKey, WhatsAppTemplateAuditEntry>

  for (const key of WHATSAPP_TEMPLATE_KEYS) {
    const custom = savedTemplates[key]
    const existingAudit = doc?.templateAudit?.[key]
    templateAudit[key] = {
      updatedAt: existingAudit?.updatedAt || doc?.updatedAt,
      updatedBy: existingAudit?.updatedBy || doc?.updatedBy,
      updatedByRole: existingAudit?.updatedByRole,
      mode: effectiveTemplates[key] !== platformTemplates[key] ? 'custom' : 'default',
    }
  }

  // Recent delivery status summary (scoped strictly to this clinicId)
  const clinicJobs = await queryDocumentsByField('whatsapp_jobs', 'clinicId', staff.clinicId, 40, { field: 'updatedAt', direction: 'DESCENDING' }).catch(() => queryAllDocumentsByField('whatsapp_jobs', 'clinicId', staff.clinicId))
  const sortedJobs = clinicJobs
    .sort((a: any, b: any) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))
    .slice(0, 15)
    .map((j: any) => {
      const isLegacyMock =
        j.status === 'mock_sent' ||
        String(j.providerMessageId || '').startsWith('mock_') ||
        String(j.senderNumber || '').includes('201000000000')
      return {
        id: j.id,
        jobType: j.jobType,
        patientName: j.patientName,
        status: isLegacyMock ? 'mock_sent' : j.status,
        providerStatus: j.providerStatus || null,
        scheduledAt: j.scheduledAt,
        sentAt: j.sentAt || null,
        deliveredAt: j.deliveredAt || null,
        lastError: j.lastError || null,
      }
    })

  const counts = {
    queued: 0,
    waiting_for_connection: 0,
    accepted_by_provider: 0,
    sent: 0,
    delivered: 0,
    failed: 0,
    mock_sent: 0,
  }
  for (const j of clinicJobs) {
    const isLegacyMock =
      j.status === 'mock_sent' ||
      String(j.providerMessageId || '').startsWith('mock_') ||
      String(j.senderNumber || '').includes('201000000000')
    if (isLegacyMock) counts.mock_sent++
    else if (j.status === 'queued' || j.status === 'pending') counts.queued++
    else if (j.status === 'waiting_for_connection') counts.waiting_for_connection++
    else if (j.status === 'accepted_by_provider') counts.accepted_by_provider++
    else if (j.status === 'sent') counts.sent++
    else if (j.status === 'delivered' || j.status === 'read') counts.delivered++
    else if (j.status === 'failed' || j.status === 'uncertain') counts.failed++
  }

  if (req.nextUrl.searchParams.get('history') === '1') {
    return NextResponse.json({ recentJobs: sortedJobs, deliverySummary: counts }, { headers: noStore })
  }

  let resolvedSessionStatus: string = 'disconnected'
  let resolvedSenderNumber: string | null = null
  let verificationError: string | null = null

  if (entry?.mode === 'mock') {
    resolvedSessionStatus = 'mock'
    resolvedSenderNumber = entry.senderNumber || null
  } else if (entry?.mode === 'live' && entry.sessionId) {
    const health = await checkWpSenderSessionHealth(staff.clinicId, { persistedConfig: persistedCfg })
    if (health.state !== 'unknown') {
      resolvedSessionStatus = health.connected ? 'connected' : 'disconnected'
      resolvedSenderNumber = health.connected ? health.senderNumber || null : null
      const deadSession = health.reason === 'SESSION_NOT_FOUND_IN_PROVIDER'
      if (
        deadSession ||
        Boolean(doc?.connected) !== health.connected ||
        doc?.sessionStatus !== resolvedSessionStatus ||
        (health.connected && health.senderNumber && doc?.senderNumber !== health.senderNumber)
      ) {
        const nowIso = new Date().toISOString()
        await writeDocument(
          `clinic_whatsapp_configs/${staff.clinicId}`,
          {
            clinicId: staff.clinicId,
            clinicSlug: slug,
            ...(deadSession ? { sessionId: null, senderNumber: null } : {}),
            connected: health.connected,
            sessionStatus: resolvedSessionStatus,
            status: resolvedSessionStatus,
            ...(health.connected && health.senderNumber ? { senderNumber: health.senderNumber, lastConnectedAt: nowIso } : {}),
            updatedAt: nowIso,
          },
          true,
        ).catch(() => {})
      }
      if (deadSession && entry) {
        entry.sessionId = ''
      }
    } else {
      resolvedSessionStatus = 'verification_failed'
      verificationError = health.reason || 'تعذر التحقق من الاتصال'
    }
  } else {
    resolvedSessionStatus = 'disconnected'
  }

  const verifiedWaConfig = doc
    ? {
        ...doc,
        connected: resolvedSessionStatus === 'connected',
        sessionStatus: resolvedSessionStatus,
        senderNumber: resolvedSenderNumber || undefined,
      }
    : null
  const verifiedPolicy = resolveEffectiveWhatsAppPolicy({
    platformDefaults,
    clinic: staff.clinic,
    waConfig: verifiedWaConfig,
  })
  const publicSummary = getPublicWpSenderSummary(staff.clinicId, {
    clinicId: staff.clinicId,
    sessionId: entry?.sessionId || null,
    senderNumber: resolvedSenderNumber,
  })

  return NextResponse.json(
    {
      templates: effectiveTemplates,
      defaults: platformTemplates,
      templateAudit,
      settings: {
        sendBookingConfirmation: doc?.settings.sendBookingConfirmation ?? true,
        sendAppointmentReminder: doc?.settings.sendAppointmentReminder ?? true,
        sendRescheduledNotification: doc?.settings.sendRescheduledNotification ?? true,
        sendCancelledNotification: doc?.settings.sendCancelledNotification ?? true,
        sendPrescription: doc?.settings.sendPrescription !== false,
        sendInvoice: doc?.settings.sendInvoice !== false,
        sendPaymentConfirmation: doc?.settings.sendPaymentConfirmation !== false,
        sendLabResult: doc?.settings.sendLabResult !== false,
        sendQueueAlert: doc?.settings.sendQueueAlert !== false,
        queueAlertAhead: doc?.settings.queueAlertAhead ?? 2,
        sendFollowUpReminder: doc?.settings.sendFollowUpReminder === true,
        sendReviewRequest: doc?.settings.sendReviewRequest === true,
        googleReviewUrl: String(doc?.settings.googleReviewUrl || ''),
        reminders: doc?.settings.reminders || DEFAULT_WHATSAPP_SETTINGS.reminders,
      },
      policy: verifiedPolicy,
      wpSender: {
        ...publicSummary,
        senderNumber: resolvedSenderNumber,
      },
      qrReady: Boolean(entry && entry.mode !== 'off' && (entry.sessionId || entry.apiKey)),
      mode: entry?.mode || 'off',
      sessionStatus: resolvedSessionStatus,
      verificationError,
      deliverySummary: counts,
      recentJobs: sortedJobs,
    },
    { headers: noStore },
  )
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  // Queue paths cache WhatsApp opt-in settings briefly; drop it on any settings change.
  invalidateClinicWhatsAppConfigCache()
  if (!sameOriginMutation(req)) {
    return NextResponse.json({ error: 'غير مصرح' }, { status: 403, headers: noStore })
  }

  const { slug } = await context.params
  const staff = await getCurrentClinicStaff(req, slug)
  if (!staff || staff.user.role !== 'doctor') {
    return NextResponse.json({ error: 'إدارة إعدادات الواتساب متاحة للطبيب فقط' }, { status: staff ? 403 : 401, headers: noStore })
  }

  const [existingDoc, platformDefaults] = await Promise.all([
    getClinicWhatsAppConfig(staff.clinicId),
    getPlatformWhatsAppDefaults(),
  ])
  const policy = resolveEffectiveWhatsAppPolicy({
    platformDefaults,
    clinic: staff.clinic,
    waConfig: existingDoc,
  })

  if (!policy.sectionVisible) {
    return NextResponse.json(
      { error: 'قسم رسائل واتساب مخفي أو معطل من مالك المنصة.', code: 'WHATSAPP_SECTION_HIDDEN' },
      { status: 403, headers: noStore },
    )
  }

  const body = await req.json().catch(() => ({}))

  const persistedCfg = existingDoc
    ? { clinicId: staff.clinicId, sessionId: existingDoc.sessionId, senderNumber: existingDoc.senderNumber }
    : { clinicId: staff.clinicId, sessionId: null, senderNumber: null }

  // Initialize or reuse clinic's independent WP Sender session (never creates duplicates)
  if (body?.action === 'init_session') {
    if (!policy.serviceEnabled) {
      return NextResponse.json({ error: 'خدمة واتساب معطلة من مالك المنصة.' }, { status: 403, headers: noStore })
    }
    const existingSessionId = String(persistedCfg?.sessionId || '').trim()
    if (existingSessionId) {
      const health = await checkWpSenderSessionHealth(staff.clinicId, {
        persistedStatus: existingDoc?.sessionStatus,
        persistedConfig: persistedCfg,
      })
      if (health.connected) {
        const nowIso = new Date().toISOString()
        await writeDocument(
          `clinic_whatsapp_configs/${staff.clinicId}`,
          {
            clinicId: staff.clinicId,
            clinicSlug: slug,
            connected: true,
            sessionStatus: 'connected',
            status: 'connected',
            ...(health.senderNumber ? { senderNumber: health.senderNumber } : {}),
            lastConnectedAt: nowIso,
            updatedAt: nowIso,
          },
          true,
        )
        return NextResponse.json({ success: true, connected: true, sessionId: existingSessionId, senderNumber: health.senderNumber }, { headers: noStore })
      }
      if (health.reason !== 'SESSION_NOT_FOUND_IN_PROVIDER') {
        const qrRes = await getWpSenderQrCode(staff.clinicId, { persistedConfig: persistedCfg })
        if (qrRes.success) {
          return NextResponse.json(
            {
              success: true,
              connected: Boolean(qrRes.connected),
              sessionId: existingSessionId,
              senderNumber: qrRes.connected ? (qrRes.senderNumber || '') : '',
              qrCode: qrRes.qrCode || null,
              error: qrRes.error || null,
            },
            { status: 200, headers: noStore },
          )
        }
        return NextResponse.json({ success: false, connected: false, error: qrRes.error || 'WPSENDER_QR_UNAVAILABLE' }, { status: 502, headers: noStore })
      }
    }

    const created = await createWpSenderSession(staff.clinicId, body?.senderNumber ? String(body.senderNumber) : undefined, {
      sessionName: slug,
      persistedConfig: { clinicId: staff.clinicId, sessionId: null, senderNumber: null },
    })
    if (!created.success || !created.sessionId) {
      return NextResponse.json({ success: false, error: created.error || 'تعذر إنشاء جلسة واتساب' }, { status: 502, headers: noStore })
    }
    const nowIso = new Date().toISOString()
    await writeDocument(
      `clinic_whatsapp_configs/${staff.clinicId}`,
      {
        clinicId: staff.clinicId,
        clinicSlug: slug,
        sessionId: created.sessionId,
        ...(created.senderNumber ? { senderNumber: created.senderNumber } : {}),
        connected: Boolean(created.connected),
        sessionStatus: created.connected ? 'connected' : 'disconnected',
        status: created.connected ? 'connected' : 'linking',
        lastSyncAt: nowIso,
        updatedAt: nowIso,
      },
      true,
    )
    return NextResponse.json(
      {
        success: true,
        sessionId: created.sessionId,
        senderNumber: created.senderNumber || '',
        qrCode: created.qrCode || null,
        connected: Boolean(created.connected),
      },
      { headers: noStore },
    )
  }

  // Reconnect existing session via POST /whatsapp-session/{sessionId}/reconnect
  if (body?.action === 'reconnect_session') {
    if (!policy.serviceEnabled) {
      return NextResponse.json({ error: 'خدمة واتساب معطلة من مالك المنصة.' }, { status: 403, headers: noStore })
    }
    const rec = await reconnectWpSenderSession(staff.clinicId, { persistedConfig: persistedCfg })
    const nowIso = new Date().toISOString()
    if (rec.connected) {
      await writeDocument(
        `clinic_whatsapp_configs/${staff.clinicId}`,
        {
          connected: true,
          sessionStatus: 'connected',
          status: 'connected',
          ...(rec.senderNumber ? { senderNumber: rec.senderNumber } : {}),
          lastConnectedAt: nowIso,
          updatedAt: nowIso,
        },
        true,
      )
      const drained = await requeueWaitingJobsForClinic(staff.clinicId, { drainImmediately: true })
      return NextResponse.json({ success: true, connected: true, sessionId: rec.sessionId, drained }, { headers: noStore })
    }
    return NextResponse.json(
      { success: rec.success, connected: false, sessionId: rec.sessionId, qrCode: rec.qrCode || null, error: rec.error || null },
      { status: rec.success ? 200 : 502, headers: noStore },
    )
  }

  // Optional session reconnection check + waiting queue flush
  if (body?.action === 'recheck_session') {
    if (!policy.serviceEnabled) {
      return NextResponse.json({ error: 'خدمة واتساب معطلة من مالك المنصة.' }, { status: 403, headers: noStore })
    }
    const health = await checkWpSenderSessionHealth(staff.clinicId, {
      persistedStatus: existingDoc?.sessionStatus,
      persistedConfig: persistedCfg,
    })
    if (health.connected) {
      const nowIso = new Date().toISOString()
      await writeDocument(
        `clinic_whatsapp_configs/${staff.clinicId}`,
        {
          connected: true,
          sessionStatus: 'connected',
          status: 'connected',
          ...(health.senderNumber ? { senderNumber: health.senderNumber } : {}),
          lastConnectedAt: nowIso,
          updatedAt: nowIso,
        },
        true,
      )
      const drained = await requeueWaitingJobsForClinic(staff.clinicId, { drainImmediately: true })
      return NextResponse.json({ success: true, health, drained }, { headers: noStore })
    }
    await writeDocument(
      `clinic_whatsapp_configs/${staff.clinicId}`,
      { connected: false, sessionStatus: 'disconnected', disconnectedAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      true,
    )
    return NextResponse.json({ success: false, health }, { status: 200, headers: noStore })
  }

  const platformTemplates = await getPlatformWhatsAppTemplates()
  const currentEffectiveTemplates = resolveEffectiveWhatsAppTemplates(platformTemplates, existingDoc, policy)
  const existingTemplates = { ...(existingDoc?.templates || {}) } as Partial<Record<WhatsAppTemplateKey, string>>
  const existingAudit = { ...(existingDoc?.templateAudit || {}) } as Partial<Record<WhatsAppTemplateKey, WhatsAppTemplateAuditEntry>>
  const nowIso = new Date().toISOString()
  const actorName = String(staff.clinic?.doctorName || staff.user.email || 'doctor')

  // Support restoring a single template or all templates to default cleanly
  if (body?.restoreAllDefaults === true) {
    for (const key of WHATSAPP_TEMPLATE_KEYS) {
      if (currentEffectiveTemplates[key] !== platformTemplates[key] && existingDoc?.templateAudit?.[key]?.updatedByRole === 'owner') continue
      existingTemplates[key] = platformTemplates[key]
      existingAudit[key] = {
        updatedAt: nowIso,
        updatedBy: actorName,
        updatedByRole: staff.user.role,
        mode: 'default',
      }
    }
  } else if (body?.templates && typeof body.templates === 'object') {
    for (const key of WHATSAPP_TEMPLATE_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(body.templates, key)) continue
      const featKey = key === 'appointment_rescheduled' || key === 'appointment_cancelled'
        ? 'reschedule_cancel'
        : key === 'prescription_ready'
        ? 'prescription'
        : key === 'invoice_ready'
        ? 'invoice'
        : key
      const featPolicy = (policy.features as Record<string, any>)[featKey]
      if (featPolicy?.editPermission === 'read_only') {
        // Enforce Owner read-only restriction: doctor cannot override locked template
        continue
      }
      const raw = body.templates[key]
      const normalized = normalizeTemplateText(raw)
      const check = validateTemplateText(normalized)
      if (!check.valid) {
        const msg =
          check.lengthError ||
          `المتغيرات التالية غير مدعومة في قالب (${key}): ${check.unknownTokens.join('، ')}`
        return NextResponse.json({ error: msg, code: 'INVALID_TEMPLATE' }, { status: 400, headers: noStore })
      }
      if (normalized === normalizeTemplateText(currentEffectiveTemplates[key])) continue
      const isDefault = normalized === normalizeTemplateText(platformTemplates[key])
      if (existingTemplates[key] !== normalized) {
        existingAudit[key] = {
          updatedAt: nowIso,
          updatedBy: actorName,
          updatedByRole: staff.user.role,
          mode: isDefault ? 'default' : 'custom',
        }
      }
      existingTemplates[key] = normalized
    }
  }

  // Merge operational toggles ONLY within Owner-permitted bounds (Owner locks remain immutable)
  const prevSettings = existingDoc?.settings || DEFAULT_WHATSAPP_SETTINGS
  const nextSettings = {
    ...prevSettings,
    sendPaymentConfirmation: policy.features.payment_confirmed.lockedByOwner ? prevSettings.sendPaymentConfirmation : typeof body.sendPaymentConfirmation === 'boolean' ? body.sendPaymentConfirmation : prevSettings.sendPaymentConfirmation,
    sendQueueAlert: policy.features.queue_alert.lockedByOwner ? prevSettings.sendQueueAlert : typeof body.sendQueueAlert === 'boolean' ? body.sendQueueAlert : prevSettings.sendQueueAlert,
    queueAlertAhead: Math.max(1, Math.min(10, Math.round(Number(body.queueAlertAhead ?? prevSettings.queueAlertAhead) || 2))),
    sendLabResult: policy.features.lab_result_ready.lockedByOwner ? prevSettings.sendLabResult : typeof body.sendLabResult === 'boolean' ? body.sendLabResult : prevSettings.sendLabResult,
    sendBookingConfirmation: policy.features.booking_confirmation.lockedByOwner
      ? prevSettings.sendBookingConfirmation
      : typeof body.sendBookingConfirmation === 'boolean'
      ? body.sendBookingConfirmation
      : prevSettings.sendBookingConfirmation,
    sendAppointmentReminder: policy.features.appointment_reminder.lockedByOwner
      ? prevSettings.sendAppointmentReminder
      : typeof body.sendAppointmentReminder === 'boolean'
      ? body.sendAppointmentReminder
      : prevSettings.sendAppointmentReminder,
    sendRescheduledNotification: policy.features.reschedule_cancel.lockedByOwner
      ? prevSettings.sendRescheduledNotification
      : typeof body.sendRescheduledNotification === 'boolean'
      ? body.sendRescheduledNotification
      : prevSettings.sendRescheduledNotification,
    sendCancelledNotification: policy.features.reschedule_cancel.lockedByOwner
      ? prevSettings.sendCancelledNotification
      : typeof body.sendCancelledNotification === 'boolean'
      ? body.sendCancelledNotification
      : prevSettings.sendCancelledNotification,
    sendPrescription: policy.features.prescription.lockedByOwner
      ? prevSettings.sendPrescription
      : typeof body.sendPrescription === 'boolean'
      ? body.sendPrescription
      : prevSettings.sendPrescription,
    sendInvoice: policy.features.invoice.lockedByOwner
      ? prevSettings.sendInvoice
      : typeof body.sendInvoice === 'boolean'
      ? body.sendInvoice
      : prevSettings.sendInvoice,
    sendFollowUpReminder: policy.features.follow_up_reminder.lockedByOwner
      ? prevSettings.sendFollowUpReminder === true
      : typeof body.sendFollowUpReminder === 'boolean'
      ? body.sendFollowUpReminder
      : prevSettings.sendFollowUpReminder === true,
    sendReviewRequest: policy.features.post_visit_review.lockedByOwner
      ? prevSettings.sendReviewRequest === true
      : typeof body.sendReviewRequest === 'boolean'
      ? body.sendReviewRequest
      : prevSettings.sendReviewRequest === true,
    googleReviewUrl:
      typeof body.googleReviewUrl === 'string' ? body.googleReviewUrl.trim() : String(prevSettings.googleReviewUrl || ''),
  }
  if (nextSettings.googleReviewUrl && !isSafeReviewUrl(nextSettings.googleReviewUrl)) {
    return NextResponse.json(
      { error: 'رابط تقييم جوجل لازم يكون رابط https صحيح.', code: 'INVALID_REVIEW_URL' },
      { status: 400, headers: noStore },
    )
  }
  if (nextSettings.sendReviewRequest && !nextSettings.googleReviewUrl) {
    return NextResponse.json(
      { error: 'اكتب رابط تقييم العيادة على جوجل قبل تفعيل رسالة التقييم.', code: 'REVIEW_URL_REQUIRED' },
      { status: 400, headers: noStore },
    )
  }

  await writeDocument(
    `clinic_whatsapp_configs/${staff.clinicId}`,
    {
      clinicId: staff.clinicId,
      clinicSlug: slug,
      templates: existingTemplates,
      templateAudit: existingAudit,
      settings: nextSettings,
      updatedAt: nowIso,
      updatedBy: actorName,
    },
    true,
  )

  return NextResponse.json(
    {
      success: true,
      templates: resolveEffectiveWhatsAppTemplates(platformTemplates, { templates: existingTemplates, templateAudit: existingAudit }, policy),
      defaults: platformTemplates,
      templateAudit: existingAudit,
      settings: nextSettings,
    },
    { headers: noStore },
  )
}
