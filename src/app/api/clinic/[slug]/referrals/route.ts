import { NextRequest, NextResponse } from 'next/server'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { assertSameOrigin, readJson } from '@/lib/server/owner-access'
import {
  createInvite, getDoctorReferralState, nudgeInvite, replaceInvite, savePersonalNote, ReferralError,
} from '@/lib/server/referral-service'
import { referralFailure, requestDeviceId, requestIpHash } from '@/lib/server/referral-http'
import { isValidToken } from '@/lib/referrals/engine'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'private, no-store' }

/** Referral invites belong to the clinic owner (doctor) only. */
async function requireDoctor(req: NextRequest, slug: string) {
  const staff = await getCurrentClinicStaff(req, slug)
  if (!staff) throw new ReferralError(401, 'LOGIN_REQUIRED', 'سجّل الدخول الأول.')
  if (staff.user.role !== 'doctor') throw new ReferralError(403, 'DOCTOR_ONLY', 'دعوات الزمالة لصاحب العيادة بس.')
  if (!isClinicFeatureEnabled(staff.clinic, 'referrals')) throw new ReferralError(403, 'FEATURE_DISABLED', 'دعوات الزمالة مش متاحة حالياً.')
  return staff
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params
    const staff = await requireDoctor(req, slug)
    const state = await getDoctorReferralState(staff.clinicId, staff.clinic, req.nextUrl.origin)
    return NextResponse.json({ success: true, ...state }, { headers: NO_STORE })
  } catch (error) {
    return referralFailure(error)
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    assertSameOrigin(req)
    const { slug } = await params
    const staff = await requireDoctor(req, slug)
    const body = (await readJson(req, 4096)) as Record<string, unknown>
    const action = String(body?.action || '')
    if (action === 'create') {
      const out = await createInvite({
        clinicId: staff.clinicId, clinic: staff.clinic, slotNo: Number(body.slotNo),
        name: String(body.name || ''), phone: String(body.phone || ''),
        ipHash: await requestIpHash(req), deviceId: requestDeviceId(req, body.deviceId),
      })
      return NextResponse.json({ success: true, ...out, link: `${req.nextUrl.origin}/i/${out.token}` }, { headers: NO_STORE })
    }
    if (action === 'nudge') {
      if (!isValidToken(body.token)) throw new ReferralError(400, 'INVALID_TOKEN', 'الدعوة مش صحيحة.')
      const out = await nudgeInvite(staff.clinicId, body.token)
      return NextResponse.json({ success: true, ...out, link: `${req.nextUrl.origin}/i/${body.token}` }, { headers: NO_STORE })
    }
    if (action === 'replace') {
      await replaceInvite(staff.clinicId, Number(body.slotNo))
      return NextResponse.json({ success: true }, { headers: NO_STORE })
    }
    if (action === 'note') {
      const note = await savePersonalNote(staff.clinicId, String(body.note || ''))
      return NextResponse.json({ success: true, note }, { headers: NO_STORE })
    }
    throw new ReferralError(400, 'UNKNOWN_ACTION', 'طلب غير معروف.')
  } catch (error) {
    return referralFailure(error)
  }
}
