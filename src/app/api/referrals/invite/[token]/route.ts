import { NextRequest, NextResponse } from 'next/server'
import { getPublicInvite } from '@/lib/server/referral-service'
import { referralFailure } from '@/lib/server/referral-http'
import { readLandingConfig } from '@/lib/server/landing-store'

export const dynamic = 'force-dynamic'

/** Public invite data for /i/{token}. `?open=1` records the first open. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params
    const [invite, config] = await Promise.all([
      getPublicInvite(token, req.nextUrl.searchParams.get('open') === '1'),
      readLandingConfig().catch(() => null as any),
    ])
    return NextResponse.json({ success: true, ...invite, normalTrialDays: Number(config?.trialDaysCount) || 7 },
      { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    return referralFailure(error)
  }
}
