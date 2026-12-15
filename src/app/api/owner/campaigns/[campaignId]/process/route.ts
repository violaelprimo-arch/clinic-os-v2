import { NextRequest, NextResponse } from 'next/server'
import { requireOwner } from '@/lib/server/owner-access'
import { isValidCampaignId, processDoctorCampaign } from '@/lib/server/doctor-campaigns'
import { campaignFailure, noStore } from '@/lib/server/doctor-campaigns-http'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ campaignId: string }> }

/**
 * Owner only: send the next few messages while the campaigns screen is open.
 * The 5-minute cron keeps going in the background, so closing the page is fine.
 */
export async function POST(request: NextRequest, { params }: Ctx) {
  try {
    await requireOwner(request)
    const { campaignId } = await params
    if (!isValidCampaignId(campaignId)) {
      return NextResponse.json({ error: 'الحملة غير موجودة.' }, { status: 404, headers: noStore })
    }
    const result = await processDoctorCampaign(campaignId, { maxMessages: 2, budgetMs: 20_000, triggeredBy: 'owner' })
    return NextResponse.json({ success: true, ...result }, { headers: noStore })
  } catch (error) {
    return campaignFailure(error)
  }
}
