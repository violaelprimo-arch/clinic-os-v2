import { NextRequest, NextResponse } from 'next/server'
import { ApiError, apiFailure, readJson, requireOwner } from '@/lib/server/owner-access'
import { createDocument, readDocument, writeDocument } from '@/lib/server/firebase-rest'
import { getPlatformWhatsAppStatus, sendFromPlatformNumber } from '@/lib/server/platform-whatsapp'
import { readLandingConfig } from '@/lib/server/landing-store'
import { isValidCampaignPhone, normalizeCampaignPhone } from '@/lib/doctor-campaigns'
import { DEFAULT_WELCOME_TEMPLATE, WELCOME_MAX_LENGTH, unknownWelcomeTokens } from '@/lib/doctor-welcome'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'private, no-store' }
/** Server-only collection (default-deny rules). */
const DOC_PATH = 'platform_whatsapp/doctor_welcome'

/** Owner only: the saved welcome text, and whether it can be sent and answered. */
export async function GET(request: NextRequest) {
  try {
    await requireOwner(request)
    const [saved, sender, landing] = await Promise.all([
      readDocument(DOC_PATH),
      getPlatformWhatsAppStatus().catch(() => null),
      readLandingConfig().catch(() => null),
    ])
    return NextResponse.json({
      success: true,
      template: typeof saved?.template === 'string' && saved.template.trim() ? saved.template : DEFAULT_WELCOME_TEMPLATE,
      senderConnected: sender?.connected === true,
      reviewsOpen: !landing || (landing.visibility.showFeedback && landing.visibility.allowClientFeedbackSubmission),
    }, { headers: NO_STORE })
  } catch (error) {
    return apiFailure(error)
  }
}

/** Owner only: save the welcome text. */
export async function PUT(request: NextRequest) {
  try {
    const owner = await requireOwner(request)
    const body = (await readJson(request, 16384)) as Record<string, unknown>
    const template = typeof body?.template === 'string' ? body.template.trim() : ''
    if (!template || template.length > WELCOME_MAX_LENGTH) {
      throw new ApiError(400, 'INVALID_MESSAGE', 'نص الرسالة فاضي أو طويل جداً.')
    }
    if (unknownWelcomeTokens(template).length) {
      throw new ApiError(400, 'UNKNOWN_VARIABLE', 'في متغير مش معروف في الرسالة.')
    }
    await writeDocument(DOC_PATH, { template, updatedAt: new Date().toISOString(), updatedBy: owner.email || 'owner' }, true)
    return NextResponse.json({ success: true, template }, { headers: NO_STORE })
  } catch (error) {
    return apiFailure(error)
  }
}

/**
 * Owner only: send the confirmed message to the doctor from the owner's
 * number. The text holds the doctor's password, so it is never stored or
 * logged; only the time of sending is kept on the clinic.
 */
export async function POST(request: NextRequest) {
  try {
    const owner = await requireOwner(request)
    const body = (await readJson(request, 16384)) as Record<string, unknown>
    const clinicId = String(body?.clinicId || '')
    const phone = normalizeCampaignPhone(body?.phone)
    const message = typeof body?.message === 'string' ? body.message.trim() : ''
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(clinicId)) throw new ApiError(400, 'INVALID_CLINIC', 'العيادة غير صالحة.')
    if (!isValidCampaignPhone(phone)) throw new ApiError(400, 'INVALID_PHONE', 'رقم واتساب الدكتور مش صحيح.')
    // Filled-in values make the text longer than the template.
    if (!message || message.length > WELCOME_MAX_LENGTH * 2) throw new ApiError(400, 'INVALID_MESSAGE', 'نص الرسالة فاضي أو طويل جداً.')
    if (!(await readDocument(`clinics/${clinicId}`))) throw new ApiError(404, 'CLINIC_NOT_FOUND', 'العيادة غير موجودة.')

    const result = await sendFromPlatformNumber({
      phone, message, idempotencyKey: `doctor_welcome_${clinicId}_${phone}_${Math.floor(Date.now() / 60_000)}`,
    })
    if (!result.ok) {
      const notLinked = ['disconnected', 'not_configured', 'disabled', 'live_disabled'].includes(String(result.errorClass))
      throw notLinked
        ? new ApiError(409, 'SENDER_NOT_CONNECTED', 'رقمك الأساسي للإرسال مش متصل. اربطه من حملات واتساب للأطباء.')
        : new ApiError(502, 'SEND_FAILED', 'الرسالة ما اتبعتتش. راجع الرقم وحاول تاني.')
    }
    const now = new Date().toISOString()
    await Promise.allSettled([
      writeDocument(`clinics/${clinicId}`, { welcomeSentAt: now }, true),
      createDocument('audit_logs', {
        action: 'DOCTOR_WELCOME_SENT', clinicId, actorName: owner.email || 'owner', actorRole: 'owner', details: {}, timestamp: now,
      }),
    ])
    return NextResponse.json({ success: true }, { headers: NO_STORE })
  } catch (error) {
    return apiFailure(error)
  }
}
