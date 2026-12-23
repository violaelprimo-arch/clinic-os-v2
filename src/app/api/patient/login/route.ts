import { NextRequest, NextResponse } from 'next/server'
import { verifyPassword, hashPassword, createSessionToken } from '@/lib/auth-crypto'
import { queryDocumentsByField, writeDocument } from '@/lib/server/firebase-rest'
import { ApiError, assertSameOrigin } from '@/lib/server/owner-access'
import { createLoginGuard, DUMMY_PASSWORD_HASH } from '@/lib/server/login-guard'

// One answer for "no account", "no password yet" and "wrong password".
const WRONG_CREDENTIALS = 'رقم الهاتف أو كلمة المرور غير صحيحة. تقدر تدخل بكود المريض أو تدوس "نسيت كلمة المرور".'

function normalizePhone(p: string): string {
  return String(p || '').replace(/\D/g, '').replace(/^20/, '0')
}

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req)
    const body = await req.json().catch(() => ({}))
    const { slug = 'zizo', phone, password } = body

    if (!phone || !password || typeof password !== 'string' || password.length > 1024 || String(phone).length > 30) {
      return NextResponse.json(
        { error: 'يرجى إدخال رقم الهاتف وكلمة المرور' },
        { status: 400 }
      )
    }

    const cleanPhone = String(phone).trim().replace(/\s+/g, '')
    const normalizedInputPhone = normalizePhone(cleanPhone)

    // Resolve the actual clinic ID and fail closed on connection problems.
    const clinics = await queryDocumentsByField('clinics', 'slug', String(slug))
    if (clinics.length !== 1) {
      return NextResponse.json({ error: 'العيادة غير موجودة أو غير متاحة' }, { status: 404 })
    }
    const clinicId = String(clinics[0].id)

    const guard = createLoginGuard(req, 'patient-login', `${clinicId}|${normalizedInputPhone}`)
    const locked = await guard.begin()
    if (locked) return locked

    const variants = [...new Set([
      cleanPhone,
      normalizedInputPhone,
      normalizedInputPhone.startsWith('0') ? '20' + normalizedInputPhone.slice(1) : '',
      normalizedInputPhone.startsWith('0') ? '+20' + normalizedInputPhone.slice(1) : '',
    ].filter(Boolean))]
    const matches = await Promise.all([
      queryDocumentsByField('patient_accounts', 'phoneNormalized', normalizedInputPhone),
      ...variants.map(p => queryDocumentsByField('patient_accounts', 'phone', p)),
    ])
    const userDoc = matches.flat().find(acc => (
      (acc.clinic_id === clinicId || acc.clinicId === clinicId) &&
      normalizePhone(String(acc.phone || '')) === normalizedInputPhone
    ))

    const storedPassword = String(userDoc?.passwordHash || userDoc?.password || '').trim()
    const isMatch = await verifyPassword(password, storedPassword || DUMMY_PASSWORD_HASH)
    if (userDoc && storedPassword && isMatch) {
      await guard.succeed()

      // Automatically upgrade legacy plaintext password to secure cryptographic hash
      if (!userDoc.passwordHash) {
        const newHash = await hashPassword(String(password))
        writeDocument(`patient_accounts/${userDoc.id}`, {
          passwordHash: newHash,
          password: ''
        }, true).catch(() => {})
      }

      const patientData = {
        id: userDoc.id,
        name: userDoc.name || 'المريض',
        phone: cleanPhone,
        age: userDoc.age || '',
        clinic_id: clinicId,
        slug
      }

      const token = await createSessionToken({
        role: 'patient',
        name: String(patientData.name || 'المريض'),
        phone: cleanPhone,
        clinicId,
        slug,
        patientId: userDoc.id
      })

      const response = NextResponse.json({
        success: true,
        patient: patientData
      })

      response.cookies.set('patient_session', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 30 * 24 * 60 * 60 // 30 days
      })

      return response
    }

    // A booking record is NOT proof of phone ownership. Never create a
    // password-protected patient identity just from a previous booking name
    // and a caller-supplied phone number; that enables account hijacking.
    // Existing patients without credentials must use a verified registration
    // or recovery workflow.

    await guard.fail(clinicId)
    return NextResponse.json({ error: WRONG_CREDENTIALS }, { status: 401 })
  } catch (error: any) {
    if (error instanceof ApiError) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('Patient login API error:', error)
    return NextResponse.json(
      { error: 'تعذر تسجيل الدخول حاليًا، حاول مرة أخرى.' },
      { status: 500 }
    )
  }
}
