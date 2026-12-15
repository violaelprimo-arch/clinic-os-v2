import { NextRequest, NextResponse } from 'next/server'
import { readJson, requireOwner } from '@/lib/server/owner-access'
import { readDocument } from '@/lib/server/firebase-rest'
import {
  CAMPAIGNS_COLLECTION,
  applyCampaignAction,
  isValidCampaignId,
  normalizeCampaignDoc,
  type CampaignAction,
} from '@/lib/server/doctor-campaigns'
import { campaignFailure, noStore } from '@/lib/server/doctor-campaigns-http'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ campaignId: string }> }

/** Owner only: one campaign with every recipient's status. */
export async function GET(request: NextRequest, { params }: Ctx) {
  try {
    await requireOwner(request)
    const { campaignId } = await params
    if (!isValidCampaignId(campaignId)) {
      return NextResponse.json({ error: 'الحملة غير موجودة.' }, { status: 404, headers: noStore })
    }
    const raw = await readDocument(`${CAMPAIGNS_COLLECTION}/${campaignId}`)
    if (!raw) return NextResponse.json({ error: 'الحملة غير موجودة.' }, { status: 404, headers: noStore })
    return NextResponse.json({ success: true, campaign: normalizeCampaignDoc({ ...raw, id: campaignId }) }, { headers: noStore })
  } catch (error) {
    return campaignFailure(error)
  }
}

const ACTIONS: CampaignAction[] = ['pause', 'resume', 'cancel', 'retry_failed', 'opt_out']

/** Owner only: pause / resume / cancel / retry failed / mark a doctor as opted out. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  try {
    await requireOwner(request)
    const { campaignId } = await params
    if (!isValidCampaignId(campaignId)) {
      return NextResponse.json({ error: 'الحملة غير موجودة.' }, { status: 404, headers: noStore })
    }
    const body = await readJson(request, 2048)
    const action = String(body?.action || '') as CampaignAction
    if (!ACTIONS.includes(action)) {
      return NextResponse.json({ error: 'إجراء غير معروف.' }, { status: 400, headers: noStore })
    }
    const campaign = await applyCampaignAction(campaignId, action, { phone: body?.phone })
    if (!campaign) return NextResponse.json({ error: 'الحملة غير موجودة.' }, { status: 404, headers: noStore })
    return NextResponse.json({ success: true, campaign }, { headers: noStore })
  } catch (error) {
    return campaignFailure(error)
  }
}
