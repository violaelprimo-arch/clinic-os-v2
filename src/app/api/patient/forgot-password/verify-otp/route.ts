import { NextRequest, NextResponse } from 'next/server'
import { hashPassword, verifyPassword } from '@/lib/auth-crypto'
import { queryDocumentsByField, readDocument, writeDocument } from '@/lib/server/firebase-rest'

function normalizePhone(p: string): string {
  return String(p || '').replace(/\D/g, '').replace(/^20/, '0')
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const { slug, phone, otp, newPassword } = body as {
      slug?: string
      phone?: string
      otp?: string
      newPassword?: string
    }

    if (!slug || !phone || !otp || !newPassword) {
      return NextResponse.json({ error: 'يرجى إدخال جميع الحقول المطلوبة' }, { status: 400 })
    }

    const cleanOtp = String(otp).trim()
    if (!/^\d{6}$/.test(cleanOtp)) {
      return NextResponse.json({ error: 'كود التحقق يجب أن يكون 6 أرقام' }, { status: 400 })
    }

    if (String(newPassword).length < 6) {
      return NextResponse.json({ error: 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل' }, { status: 400 })
    }

    const cleanPhone = String(phone).trim().replace(/\s+/g, '')
    const normalizedInputPhone = normalizePhone(cleanPhone)

    const clinics = await queryDocumentsByField('clinics', 'slug', String(slug))
    if (clinics.length !== 1) {
      return NextResponse.json({ error: 'العيادة غير موجودة' }, { status: 404 })
    }
    const clinicId = String(clinics[0].id)

    const otpDocId = `${clinicId}_${normalizedInputPhone}`
    const otpDoc = await readDocument(`patient_password_otps/${otpDocId}`).catch(() => null)

    if (!otpDoc || otpDoc.used === true) {
      return NextResponse.json({ error: 'كود التحقق غير صالح أو مستخدم بالفعل' }, { status: 400 })
    }

    if (Date.now() > Number(otpDoc.expiresAt || 0)) {
      return NextResponse.json({ error: 'انتهت صلاحية كود التحقق، يرجى طلب كود جديد' }, { status: 400 })
    }

    const attempts = Number(otpDoc.attempts || 0)
    if (attempts >= 5) {
      return NextResponse.json({ error: 'تم تجاوز الحد الأقصى للمحاولات، يرجى طلب كود جديد' }, { status: 429 })
    }

    const validOtp = await verifyPassword(cleanOtp, String(otpDoc.otpHash || ''))
    if (!validOtp) {
      await writeDocument(
        `patient_password_otps/${otpDocId}`,
        { attempts: attempts + 1 },
        true,
      ).catch(() => {})
      return NextResponse.json({ error: 'كود التحقق غير صحيح' }, { status: 401 })
    }

    const newHash = await hashPassword(String(newPassword))
    const patientId = String(otpDoc.patientId || '')
    if (!patientId) {
      return NextResponse.json({ error: 'تعذر تحديد حساب المريض' }, { status: 404 })
    }

    await Promise.all([
      writeDocument(
        `patient_accounts/${patientId}`,
        {
          passwordHash: newHash,
          password: '',
          updatedAt: new Date().toISOString(),
        },
        true,
      ),
      writeDocument(
        `patient_password_otps/${otpDocId}`,
        {
          used: true,
          usedAt: new Date().toISOString(),
        },
        true,
      ),
    ])

    return NextResponse.json({
      success: true,
      message: 'تم تغيير كلمة المرور بنجاح، يمكنك تسجيل الدخول الآن',
    })
  } catch (err) {
    console.error('[patient/forgot-password/verify-otp] error:', err)
    return NextResponse.json({ error: 'تعذر تحديث كلمة المرور' }, { status: 500 })
  }
}
