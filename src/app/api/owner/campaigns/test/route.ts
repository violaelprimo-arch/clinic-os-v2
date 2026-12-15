import { NextRequest, NextResponse } from 'next/server'
import { readJson, requireOwner } from '@/lib/server/owner-access'
import { readDocument } from '@/lib/server/firebase-rest'
import { sendWpSenderMessage } from '@/lib/server/wp-sender'
import { campaignMessageFor } from '@/lib/server/doctor-campaigns'
import {
  CAMPAIGN_MAX_MESSAGE_LENGTH,
  isValidCampaignPhone,
  normalizeCampaignPhone,
} from '@/lib/doctor-campaigns'
import { campaignFailure, noStore } from '@/lib/server/doctor-campaigns-http'

export const dynamic = 'force-dynamic'

/** Owner only: send the rendered message once to the owner's own number before a campaign. */
export async function POST(request: NextRequest) {
  try {
    await requireOwner(request)
    const body = await readJson(request, 8192)
    const clinicId = String(body?.senderClinicId || '').trim()
    const phone = normalizeCampaignPhone(body?.phone)
    const message = String(body?.message || '').trim()
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(clinicId)) {
      return NextResponse.json({ error: 'اختار رقم الواتساب اللي هيبعت.' }, { status: 400, headers: noStore })
    }
    if (!isValidCampaignPhone(phone)) {
      return NextResponse.json({ error: 'اكتب رقم صحيح للتجربة.' }, { status: 400, headers: noStore })
    }
    if (!message || message.length > CAMPAIGN_MAX_MESSAGE_LENGTH) {
      return NextResponse.json({ error: 'نص الرسالة فاضي أو طويل جداً.' }, { status: 400, headers: noStore })
    }
    const sample = body?.sample && typeof body.sample === 'object' ? body.sample : {}
    const text = campaignMessageFor(
      { message, includeOptOutLine: body?.includeOptOutLine !== false, optOutLanguage: body?.optOutLanguage === 'en' ? 'en' : 'ar' },
      {
        key: 'test', source: 'clinic', refId: 'test', phone,
        doctorName: String(sample.doctorName || '').slice(0, 120),
        clinicName: String(sample.clinicName || '').slice(0, 120),
        specialty: String(sample.specialty || '').slice(0, 80),
        slug: String(sample.slug || '').slice(0, 120),
        packageName: String(sample.packageName || '').slice(0, 80),
        expirationDate: String(sample.expirationDate || '').slice(0, 40),
        isActive: true,
      },
    )
    const cfg = await readDocument(`clinic_whatsapp_configs/${clinicId}`).catch(() => null)
    const result = await sendWpSenderMessage({
      clinicId,
      phone,
      message: `[تجربة] ${text}`,
      persistedSessionStatus: typeof cfg?.sessionStatus === 'string' ? cfg.sessionStatus : undefined,
      persistedConfig: {
        clinicId,
        sessionId: typeof cfg?.sessionId === 'string' ? cfg.sessionId : null,
        senderNumber: typeof cfg?.senderNumber === 'string' ? cfg.senderNumber : null,
      },
    })
    if (!result.ok) {
      return NextResponse.json({
        error: result.errorClass === 'disconnected' || result.errorClass === 'not_configured'
          ? 'رقم الإرسال مش مربوط بـ WP Sender. اربطه الأول من إدارة واتساب العيادات.'
          : 'الرسالة التجريبية ما اتبعتتش. راجع رقم الإرسال وحاول تاني.',
        code: result.errorClass || 'SEND_FAILED',
      }, { status: 502, headers: noStore })
    }
    return NextResponse.json({ success: true, mocked: result.mocked === true }, { headers: noStore })
  } catch (error) {
    return campaignFailure(error)
  }
}
