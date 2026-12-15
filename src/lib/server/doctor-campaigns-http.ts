import 'server-only'
import { NextResponse } from 'next/server'
import { apiFailure } from '@/lib/server/owner-access'
import { CampaignInputError } from '@/lib/server/doctor-campaigns'

export const noStore = { 'Cache-Control': 'private, no-store' }

export function campaignFailure(error: unknown) {
  if (error instanceof CampaignInputError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: 400, headers: noStore })
  }
  return apiFailure(error)
}
