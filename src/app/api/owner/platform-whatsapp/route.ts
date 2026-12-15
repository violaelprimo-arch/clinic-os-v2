import { NextRequest, NextResponse } from 'next/server'
import { readJson, requireOwner } from '@/lib/server/owner-access'
import {
  getPlatformWhatsAppStatus,
  linkPlatformWhatsApp,
  unlinkPlatformWhatsApp,
} from '@/lib/server/platform-whatsapp'
import { campaignFailure, noStore } from '@/lib/server/doctor-campaigns-http'

export const dynamic = 'force-dynamic'

/** Owner only: is the owner's own WhatsApp number connected to WP Sender? */
export async function GET(request: NextRequest) {
  try {
    await requireOwner(request)
    return NextResponse.json({ success: true, ...(await getPlatformWhatsAppStatus()) }, { headers: noStore })
  } catch (error) {
    return campaignFailure(error)
  }
}

/**
 * Owner only.
 *  - link: create the owner's WP Sender session automatically (or reuse the
 *    saved one) and return its QR code to scan from WhatsApp > Linked devices.
 *  - unlink: forget the saved session so another number can be linked.
 */
export async function POST(request: NextRequest) {
  try {
    const owner = await requireOwner(request)
    const body = await readJson(request, 1024)
    const action = String(body?.action || '')
    if (action === 'link') {
      const result = await linkPlatformWhatsApp(owner.email || 'owner')
      return NextResponse.json(result, { status: result.success ? 200 : 502, headers: noStore })
    }
    if (action === 'unlink') {
      await unlinkPlatformWhatsApp(owner.email || 'owner')
      return NextResponse.json({ success: true }, { headers: noStore })
    }
    return NextResponse.json({ error: 'إجراء غير معروف.' }, { status: 400, headers: noStore })
  } catch (error) {
    return campaignFailure(error)
  }
}
