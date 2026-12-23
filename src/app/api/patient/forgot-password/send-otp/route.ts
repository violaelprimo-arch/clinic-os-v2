import { NextRequest, NextResponse } from 'next/server'
import { hashPassword } from '@/lib/auth-crypto'
import { queryDocumentsByField, readDocument, writeDocument } from '@/lib/server/firebase-rest'
import { ApiError, assertSameOrigin } from '@/lib/server/owner-access'
import { limitAction } from '@/lib/server/login-guard'
import { getClientIp } from '@/lib/server/edge-resilience'
import { generateSixDigitCode, sendPatientCodeOnWhatsApp } from '@/lib/server/patient-code-delivery'

function normalizePhone(p: string): string {
  return String(p || '').replace(/\D/g, '').replace(/^20/, '0')
}

const HOUR = 60 * 60_000
// Same answer whether or not the number has an account here.
const GENERIC = 'لو الرقم مسجل في العيادة هيوصلك كود على واتساب خلال لحظات. لو موصلش، كلم استقبال العيادة.'

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req)
    const body = await req.json().catch(() => ({}))
    const { slug, phone } = body as { slug?: string; phone?: string }

    if (!slug || !phone) {
      return NextResponse.json({ error: 'يرجى إدخال رقم الهاتف' }, { status: 400 })
    }

    const cleanPhone = String(phone).trim().replace(/\s+/g, '')
    const normalizedInputPhone = normalizePhone(cleanPhone)
    if (normalizedInputPhone.length < 10) {
      return NextResponse.json({ error: 'رقم الهاتف غير صالح' }, { status: 400 })
    }

    const clinics = await queryDocumentsByField('clinics', 'slug', String(slug))
    if (clinics.length !== 1) {
      return NextResponse.json({ error: 'العيادة غير موجودة أو غير متاحة' }, { status: 404 })
    }
    const clinic = clinics[0]
    const clinicId = String(clinic.id)

    const limited = await limitAction('patient-reset-ip', getClientIp(req), 20, HOUR) ||
      await limitAction('patient-reset-send', `${clinicId}|${normalizedInputPhone}`, 5, HOUR)
    if (limited) return limited

    const variants = [
      ...new Set(
        [
          cleanPhone,
          normalizedInputPhone,
          normalizedInputPhone.startsWith('0') ? '20' + normalizedInputPhone.slice(1) : '',
          normalizedInputPhone.startsWith('0') ? '+20' + normalizedInputPhone.slice(1) : '',
        ].filter(Boolean),
      ),
    ]

    const matches = await Promise.all([
      queryDocumentsByField('patient_accounts', 'phoneNormalized', normalizedInputPhone),
      ...variants.map((p) => queryDocumentsByField('patient_accounts', 'phone', p)),
    ])

    const userDoc = matches.flat().find(
      (acc) =>
        (acc.clinic_id === clinicId || acc.clinicId === clinicId) &&
        normalizePhone(String(acc.phone || '')) === normalizedInputPhone,
    )

    if (!userDoc) {
      return NextResponse.json({ success: true, message: GENERIC })
    }

    const otpDocId = `${clinicId}_${normalizedInputPhone}`
    const existingOtp = await readDocument(`patient_password_otps/${otpDocId}`).catch(() => null)
    if (existingOtp?.lastSentAt && Date.now() - Number(existingOtp.lastSentAt) < 45_000) {
      return NextResponse.json({ success: true, message: GENERIC })
    }

    const otp = generateSixDigitCode()
    const otpHash = await hashPassword(otp)
    const expiresAt = Date.now() + 10 * 60 * 1000

    await writeDocument(
      `patient_password_otps/${otpDocId}`,
      {
        clinicId,
        patientId: userDoc.id,
        phoneNormalized: normalizedInputPhone,
        otpHash,
        expiresAt,
        attempts: 0,
        used: false,
        lastSentAt: Date.now(),
      },
      false,
    )

    const clinicName = String(clinic.clinicName || clinic.name || 'العيادة')
    const message = `كود استعادة كلمة المرور لحسابك في ${clinicName} هو: *${otp}*\nصالح لمدة 10 دقائق. لا تشارك هذا الكود مع أي شخص.`

    const sent = await sendPatientCodeOnWhatsApp({
      clinicId,
      phone: cleanPhone,
      message,
      idempotencyKey: `patient_otp_${otpDocId}_${Math.floor(Date.now() / 30_000)}`,
    })
    if (!sent) console.warn('[patient/forgot-password/send-otp] code was not delivered')

    return NextResponse.json({ success: true, message: GENERIC })
  } catch (err) {
    if (err instanceof ApiError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[patient/forgot-password/send-otp] error:', err)
    return NextResponse.json({ error: 'تعذر إرسال كود التحقق' }, { status: 500 })
  }
}
