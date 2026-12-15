import { NextRequest, NextResponse } from 'next/server'
import { readJson, requireOwner } from '@/lib/server/owner-access'
import { readDocument } from '@/lib/server/firebase-rest'
import { checkWpSenderSessionHealth } from '@/lib/server/wp-sender'
import { campaignFailure, noStore } from '@/lib/server/doctor-campaigns-http'

export const dynamic = 'force-dynamic'

/** Owner only: is the chosen sender clinic's WhatsApp number connected to WP Sender? */
export async function POST(request: NextRequest) {
  try {
    await requireOwner(request)
    const body = await readJson(request, 1024)
    const clinicId = String(body?.clinicId || '').trim()
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(clinicId)) {
      return NextResponse.json({ error: 'عيادة الإرسال غير صالحة.' }, { status: 400, headers: noStore })
    }
    const cfg = await readDocument(`clinic_whatsapp_configs/${clinicId}`).catch(() => null)
    const health = await checkWpSenderSessionHealth(clinicId, {
      persistedStatus: typeof cfg?.sessionStatus === 'string' ? cfg.sessionStatus : undefined,
      persistedConfig: {
        clinicId,
        sessionId: typeof cfg?.sessionId === 'string' ? cfg.sessionId : null,
        senderNumber: typeof cfg?.senderNumber === 'string' ? cfg.senderNumber : null,
      },
    })
    return NextResponse.json({
      success: true,
      connected: health.connected,
      mode: health.mode,
      state: health.state,
      senderNumber: health.connected ? health.senderNumber : '',
      reason: health.reason || '',
    }, { headers: noStore })
  } catch (error) {
    return campaignFailure(error)
  }
}
