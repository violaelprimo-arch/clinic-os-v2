import { NextRequest, NextResponse } from 'next/server'
import { createSessionToken } from '@/lib/auth-crypto'
import { queryDocumentsByField } from '@/lib/server/firebase-rest'
import { checkEdgeRateLimit, getClientIp, logStructuredEvent } from '@/lib/server/edge-resilience'
import { isClinicSuspended } from '@/lib/clinicAccessPolicy'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'
import { ApiError, assertSameOrigin } from '@/lib/server/owner-access'
import { recordSecurityEvent } from '@/lib/server/security-events'
import {
  clearPortalLoginFailures,
  findClinicPatientByCode,
  getPortalLoginGuard,
  isValidPatientCode,
  phonesMatch,
  recordPortalLoginFailure,
  verifyPatientFileToken,
} from '@/lib/server/patient-portal-access'

const noStore = { 'Cache-Control': 'no-store' }
const PASSWORD_SESSION_SEC = 30 * 24 * 60 * 60
// A QR photo is easier to leak than a typed password, so its session is short.
const QR_SESSION_SEC = 12 * 60 * 60

const WRONG_CREDENTIALS = 'كود المريض أو رقم الموبايل غير صحيح'

function lockedResponse(retryAfterSec: number) {
  const minutes = Math.max(1, Math.ceil(retryAfterSec / 60))
  return NextResponse.json(
    { error: `محاولات كتير غلط. جرّب تاني بعد ${minutes} دقيقة.`, code: 'LOCKED', retryAfterSec },
    { status: 429, headers: { ...noStore, 'Retry-After': String(retryAfterSec) } },
  )
}

/**
 * Patient portal sign-in.
 *  - mode "password": username = 4-digit patient code, password = mobile number.
 *  - mode "qr": patient code + signed expiring token from the booking QR.
 */
export async function POST(req: NextRequest) {
  const ip = getClientIp(req)
  const burst = checkEdgeRateLimit({ key: `patient-code-login:${ip}`, limit: 15, windowMs: 60_000 })
  if (!burst.allowed) return lockedResponse(burst.retryAfterSec)

  try {
    assertSameOrigin(req)
    const body = await req.json().catch(() => ({}))
    const slug = typeof body.slug === 'string' ? body.slug.trim() : ''
    const mode = body.mode === 'qr' ? 'qr' : 'password'
    const patientCode = String(body.patientCode ?? '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).trim()

    if (!slug || !/^[A-Za-z0-9_-]{1,128}$/.test(slug)) {
      return NextResponse.json({ error: 'العيادة غير موجودة' }, { status: 404, headers: noStore })
    }
    if (!isValidPatientCode(patientCode)) {
      return NextResponse.json({ error: 'اكتب كود المريض (٤ أرقام)' }, { status: 400, headers: noStore })
    }
    if (mode === 'password' && !String(body.mobile ?? '').trim()) {
      return NextResponse.json({ error: 'اكتب رقم الموبايل اللي حجزت بيه' }, { status: 400, headers: noStore })
    }

    const clinics = await queryDocumentsByField('clinics', 'slug', slug, 2)
    if (clinics.length !== 1 || isClinicSuspended(clinics[0]) || !isClinicFeatureEnabled(clinics[0], 'patientPortal')) {
      return NextResponse.json({ error: 'العيادة غير موجودة أو غير متاحة' }, { status: 404, headers: noStore })
    }
    const clinicId = String(clinics[0].id)

    let patient: any = null
    if (mode === 'qr') {
      const check = await verifyPatientFileToken({ clinicId, patientCode, token: body.token })
      if (!check.valid) {
        logStructuredEvent('warn', 'patient_portal.qr_rejected', { reason: check.reason })
        return NextResponse.json(
          {
            error: check.reason === 'EXPIRED'
              ? 'الرابط ده انتهت صلاحيته. ادخل بكود المريض ورقم موبايلك.'
              : 'الرابط ده مش صالح. ادخل بكود المريض ورقم موبايلك.',
            code: check.reason === 'EXPIRED' ? 'LINK_EXPIRED' : 'LINK_INVALID',
          },
          { status: 401, headers: noStore },
        )
      }
      patient = await findClinicPatientByCode(clinicId, patientCode)
      if (!patient) {
        return NextResponse.json({ error: 'ملف المريض غير موجود', code: 'LINK_INVALID' }, { status: 404, headers: noStore })
      }
    } else {
      const guard = await getPortalLoginGuard({ clinicId, patientCode, ip })
      if (guard.locked) return lockedResponse(guard.retryAfterSec)

      patient = await findClinicPatientByCode(clinicId, patientCode)
      if (!patient || !phonesMatch(body.mobile, patient.phone || patient.normalizedPhone)) {
        const after = await recordPortalLoginFailure({ clinicId, patientCode, ip })
        logStructuredEvent('warn', 'patient_portal.login_failed', { clinicId, locked: after.locked })
        if (after.locked) recordSecurityEvent({ type: 'LOGIN_LOCKED', request: req, route: 'patient/code-login', clinicId })
        if (after.locked) return lockedResponse(after.retryAfterSec)
        return NextResponse.json({ error: WRONG_CREDENTIALS }, { status: 401, headers: noStore })
      }
      await clearPortalLoginFailures({ clinicId, patientCode })
    }

    const maxAge = mode === 'qr' ? QR_SESSION_SEC : PASSWORD_SESSION_SEC
    const phone = String(patient.phone || '')
    const name = String(patient.name || 'المريض')
    const token = await createSessionToken({
      role: 'patient',
      name,
      phone,
      clinicId,
      slug,
      patientId: String(patient.id),
      patientCode,
      expiresAt: Date.now() + maxAge * 1000,
    })

    const response = NextResponse.json(
      {
        success: true,
        patient: {
          id: String(patient.id),
          name,
          phone,
          age: patient.age ? String(patient.age) : '',
          patientCode,
          clinic_id: clinicId,
          slug,
        },
      },
      { headers: noStore },
    )
    response.cookies.set('patient_session', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge,
    })
    return response
  } catch (error: any) {
    if (error instanceof ApiError) return NextResponse.json({ error: error.message }, { status: error.status, headers: noStore })
    console.error('Patient code login error:', error?.message || error)
    return NextResponse.json({ error: 'تعذر تسجيل الدخول حاليًا، حاول مرة أخرى.' }, { status: 500, headers: noStore })
  }
}

/** Sign out: drop the HttpOnly patient session cookie. */
export async function DELETE() {
  const response = NextResponse.json({ success: true }, { headers: noStore })
  response.cookies.set('patient_session', '', {
    httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 0,
  })
  return response
}
