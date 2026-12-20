import { NextRequest, NextResponse } from 'next/server'
import { ApiError, readJson, requireOwner } from '@/lib/server/owner-access'
import {
  linkClinicFromTrialRequest, ownerReferralOverview, ownerReviewReferral, runReferralSweep,
} from '@/lib/server/referral-service'
import { referralFailure } from '@/lib/server/referral-http'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'private, no-store' }
const ID = /^[A-Za-z0-9_-]{1,128}$/

/** Owner: all invites, flagged reviews and the program report. */
export async function GET(request: NextRequest) {
  try {
    await requireOwner(request)
    return NextResponse.json({ success: true, ...(await ownerReferralOverview()) }, { headers: NO_STORE })
  } catch (error) {
    return referralFailure(error)
  }
}

export async function POST(request: NextRequest) {
  try {
    const owner = await requireOwner(request)
    const body = (await readJson(request, 2048)) as Record<string, unknown>
    if (body?.action === 'review') {
      await ownerReviewReferral(String(body.token || ''), body.approve === true, owner.email || 'owner')
      return NextResponse.json({ success: true }, { headers: NO_STORE })
    }
    if (body?.action === 'link') {
      const requestId = String(body.requestId || '')
      const clinicId = String(body.clinicId || '')
      if (!ID.test(requestId) || !ID.test(clinicId)) throw new ApiError(400, 'INVALID_IDS', 'بيانات الطلب غير صحيحة.')
      return NextResponse.json({ success: true, ...(await linkClinicFromTrialRequest(requestId, clinicId)) }, { headers: NO_STORE })
    }
    if (body?.action === 'sweep') {
      return NextResponse.json({ success: true, ...(await runReferralSweep(true)) }, { headers: NO_STORE })
    }
    throw new ApiError(400, 'UNKNOWN_ACTION', 'طلب غير معروف.')
  } catch (error) {
    return referralFailure(error)
  }
}
