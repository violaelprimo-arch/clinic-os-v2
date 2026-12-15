import { NextRequest, NextResponse } from 'next/server'
import { readJson, requireOwner } from '@/lib/server/owner-access'
import { listCollectionDocuments, readDocument } from '@/lib/server/firebase-rest'
import {
  campaignSummary,
  createDoctorCampaign,
  listDoctorCampaigns,
  parseCreateCampaignInput,
} from '@/lib/server/doctor-campaigns'
import { campaignFailure, noStore } from '@/lib/server/doctor-campaigns-http'
import { PLATFORM_SENDER_ID, readPlatformWhatsAppDoc } from '@/lib/server/platform-whatsapp'

export const dynamic = 'force-dynamic'

/** Owner only: campaign history + the data the composer needs (senders, packages). */
export async function GET(request: NextRequest) {
  try {
    await requireOwner(request)
    const [campaigns, clinics, waConfigs, settings, platformDoc] = await Promise.all([
      listDoctorCampaigns(50),
      listCollectionDocuments('clinics', 3000),
      listCollectionDocuments('clinic_whatsapp_configs', 3000),
      readDocument('platformSettings/main').catch(() => null),
      readPlatformWhatsAppDoc(),
    ])
    const clinicById = new Map(clinics.map((c) => [String(c.id), c]))
    const senders = waConfigs
      .filter((w) => typeof w.sessionId === 'string' && w.sessionId && clinicById.has(String(w.id)))
      .map((w) => {
        const c = clinicById.get(String(w.id))!
        return {
          clinicId: String(w.id),
          clinicName: String(c.clinicName || c.name || c.slug || w.id),
          slug: String(c.slug || ''),
          sessionStatus: String(w.sessionStatus || 'unknown'),
        }
      })
    // The owner's own number comes first and is the default sender once linked.
    const platformLinked = typeof platformDoc?.sessionId === 'string' && Boolean(platformDoc.sessionId)
    if (platformLinked) {
      senders.unshift({
        clinicId: PLATFORM_SENDER_ID,
        clinicName: 'رقم المالك (Yalla Clinic)',
        slug: '',
        sessionStatus: String(platformDoc?.sessionStatus || 'unknown'),
      })
    }
    const packages = [...new Set(clinics.map((c) => String(c.packageName || '')).filter(Boolean))].sort()
    return NextResponse.json({
      success: true,
      campaigns: campaigns.map(campaignSummary),
      senders,
      packages,
      defaultSenderClinicId: platformLinked
        ? PLATFORM_SENDER_ID
        : typeof settings?.trialAlertSenderClinicId === 'string' ? settings.trialAlertSenderClinicId : '',
    }, { headers: noStore })
  } catch (error) {
    return campaignFailure(error)
  }
}

/** Owner only: create a campaign; sending starts right away or at scheduledAt. */
export async function POST(request: NextRequest) {
  try {
    const owner = await requireOwner(request)
    const body = await readJson(request, 256 * 1024)
    const input = parseCreateCampaignInput(body)
    const { campaign, excluded } = await createDoctorCampaign(input, owner.email || 'owner')
    return NextResponse.json({ success: true, campaign: campaignSummary(campaign), excluded }, { status: 201, headers: noStore })
  } catch (error) {
    return campaignFailure(error)
  }
}
