import { NextRequest, NextResponse } from 'next/server'
import { hashPassword } from '@/lib/auth-crypto'
import { queryDocumentsByField, readDocument, writeDocument } from '@/lib/server/firebase-rest'
import { sendWpSenderMessage } from '@/lib/server/wp-sender'

function normalizePhone(p: string): string {
  return String(p || '').replace(/\D/g, '').replace(/^20/, '0')
}

function generateSixDigitOtp(): string {
  const arr = new Uint32Array(1)
  crypto.getRandomValues(arr)
  return String(100000 + (arr[0] % 900000))
}

export async function POST(req: NextRequest) {
  try {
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
      return NextResponse.json(
        { error: 'لا يوجد حساب مريض مسجل بهذا الرقم في هذه العيادة' },
        { status: 404 },
      )
    }

    const otpDocId = `${clinicId}_${normalizedInputPhone}`
    const existingOtp = await readDocument(`patient_password_otps/${otpDocId}`).catch(() => null)
    if (existingOtp?.lastSentAt && Date.now() - Number(existingOtp.lastSentAt) < 45_000) {
      return NextResponse.json(
        { error: 'تم إرسال كود التحقق بالفعل، يرجى الانتظار 45 ثانية قبل إعادة الإرسال' },
        { status: 429 },
      )
    }

    const otp = generateSixDigitOtp()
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

    const waConfig = await readDocument(`clinic_whatsapp_configs/${clinicId}`).catch(() => null)
    const clinicName = String(clinic.clinicName || clinic.name || 'العيادة')
    const message = `كود استعادة كلمة المرور لحسابك في ${clinicName} هو: *${otp}*\nصالح لمدة 10 دقائق. لا تشارك هذا الكود مع أي شخص.`

    const delivery = await sendWpSenderMessage({
      clinicId,
      phone: cleanPhone,
      message,
      idempotencyKey: `patient_otp_${otpDocId}_${Math.floor(Date.now() / 30_000)}`,
      persistedSessionStatus:
        typeof waConfig?.sessionStatus === 'string' ? waConfig.sessionStatus : undefined,
      persistedConfig: waConfig
        ? {
            clinicId,
            sessionId: typeof waConfig.sessionId === 'string' ? waConfig.sessionId : undefined,
            senderNumber: typeof waConfig.senderNumber === 'string' ? waConfig.senderNumber : undefined,
          }
        : undefined,
    })

    if (!delivery.ok) {
      return NextResponse.json(
        {
          error:
            'تعذر إرسال كود التحقق عبر واتساب العيادة حالياً. تأكد من ربط جلسة واتساب العيادة أو تواصل مع الاستقبال.',
          code: delivery.error || 'WPSENDER_FAILED',
        },
        { status: 503 },
      )
    }

    return NextResponse.json({
      success: true,
      message: 'تم إرسال كود التحقق (OTP) إلى رقم الواتساب الخاص بك',
    })
  } catch (err) {
    console.error('[patient/forgot-password/send-otp] error:', err)
    return NextResponse.json({ error: 'تعذر إرسال كود التحقق' }, { status: 500 })
  }
}
