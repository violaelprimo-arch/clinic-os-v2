import { NextRequest, NextResponse } from 'next/server'
import { readJson, requireOwner } from '@/lib/server/owner-access'
import { previewCampaignAudience } from '@/lib/server/doctor-campaigns'
import { sanitizeAudienceFilters, sanitizeImportedContacts } from '@/lib/doctor-campaigns'
import { campaignFailure, noStore } from '@/lib/server/doctor-campaigns-http'

export const dynamic = 'force-dynamic'

/** Owner only: who would receive a campaign with these filters. */
export async function POST(request: NextRequest) {
  try {
    await requireOwner(request)
    const body = await readJson(request, 256 * 1024)
    const audience = await previewCampaignAudience(sanitizeAudienceFilters(body?.filters), sanitizeImportedContacts(body?.imported))
    return NextResponse.json({ success: true, audience }, { headers: noStore })
  } catch (error) {
    return campaignFailure(error)
  }
}
