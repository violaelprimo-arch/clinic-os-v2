import { NextRequest, NextResponse } from 'next/server'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { createClinicFirebaseCustomToken } from '@/lib/server/firebase-clinic-custom-token'
import { assertSameOrigin } from '@/lib/server/owner-access'
import { toStaffClinicProfile } from '@/lib/server/clinic-staff-profile'

export async function GET(req: NextRequest) {
  try {
    const staff = await getCurrentClinicStaff(req)
    if (!staff) return NextResponse.json({ authenticated: false }, { status: 401 })
    return NextResponse.json({ authenticated: true, user: staff.user }, {
      headers: { 'Cache-Control': 'private, no-store' },
    })
  } catch {
    return NextResponse.json({ error: 'تعذر التحقق من الجلسة مؤقتًا' }, { status: 503 })
  }
}

/** Establish the Firebase SDK identity on this origin, including clinic subdomains. */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req)
    const body = await req.json().catch(() => ({}))
    // Include the already-verified clinic profile only for the requested tenant.
    // Other callers retain the existing minimal session response.
    const clinicSlug = typeof body?.clinicSlug === 'string' ? body.clinicSlug : ''
    if (clinicSlug && !/^[a-z0-9][a-z0-9-]{0,62}$/.test(clinicSlug)) {
      return NextResponse.json({ error: 'INVALID_CLINIC_SLUG' }, { status: 400 })
    }
    const staff = await getCurrentClinicStaff(req, clinicSlug || undefined)
    if (!staff) return NextResponse.json({ authenticated: false }, { status: 401 })
    const firebaseCustomToken = await createClinicFirebaseCustomToken({
      clinicId: staff.clinicId, role: staff.user.role, accountKey: staff.accountKey,
      credentialsVersion: Number(staff.clinic.credentialsVersion || 0),
      branchId: staff.user.branchId,
    })
    return NextResponse.json({
      authenticated: true,
      user: staff.user,
      firebaseCustomToken,
      ...(clinicSlug ? {
        clinic: toStaffClinicProfile(staff.clinic, staff.clinicId, staff.user.role, staff.user.branchId, staff.access),
      } : {}),
    }, {
      headers: { 'Cache-Control': 'private, no-store' },
    })
  } catch {
    return NextResponse.json({ error: 'تعذر إنشاء جلسة Firebase. أعد المحاولة.' }, { status: 503 })
  }
}

export async function DELETE(req: NextRequest) {
  assertSameOrigin(req)
  const response = NextResponse.json({ success: true })
  const options = { httpOnly: true, secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const, path: '/', maxAge: 0 }
  if (req.nextUrl.hostname === 'yalla-clinic.com' || req.nextUrl.hostname.endsWith('.yalla-clinic.com')) {
    response.cookies.set('clinic_session', '', { ...options, domain: '.yalla-clinic.com' })
  }
  response.headers.append('Set-Cookie', `clinic_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${options.secure ? '; Secure' : ''}`)
  return response
}
