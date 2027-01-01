import { NextRequest, NextResponse } from 'next/server'
import { commitDocumentPatches, readDocument } from '@/lib/server/firebase-rest'
import { ApiError, apiFailure, assertSameOrigin, readJson } from '@/lib/server/owner-access'

export const dynamic = 'force-dynamic'

/**
 * Remembers, once per booking, that the patient opened the live-turn page.
 * Feeds the trial result; stores a time only. Staff previews are not counted.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    assertSameOrigin(req)
    const { slug } = await params
    const body = await readJson(req, 512) as { appointmentId?: unknown }
    const id = String(body?.appointmentId || '')
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new ApiError(400, 'INVALID_APPOINTMENT', 'الحجز غير صحيح.')
    if (!req.cookies.get('clinic_session')?.value) {
      const appointment = await readDocument(`appointments/${id}`)
      if (appointment && !appointment.trackOpenedAt) {
        const clinic = await readDocument(`clinics/${String(appointment.clinic_id || appointment.clinicId || 'none')}`)
        if (clinic?.slug === slug) {
          await commitDocumentPatches([{ path: `appointments/${id}`, data: { trackOpenedAt: new Date().toISOString() } }])
        }
      }
    }
    // Same answer for known and unknown ids.
    return NextResponse.json({ success: true }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return apiFailure(error)
  }
}
