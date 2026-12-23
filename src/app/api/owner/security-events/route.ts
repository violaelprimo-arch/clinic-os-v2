import { NextRequest, NextResponse } from 'next/server'
import { apiFailure, requireOwner } from '@/lib/server/owner-access'
import { queryLatestDocuments } from '@/lib/server/firebase-rest'

export const dynamic = 'force-dynamic'

/** Suspicious-activity log for the platform owner. Read only. */
export async function GET(req: NextRequest) {
  try {
    await requireOwner(req)
    const events = await queryLatestDocuments('security_events', 'createdAt', 100)
    return NextResponse.json(
      {
        events: events.map((event) => ({
          id: String(event.id || ''),
          type: String(event.type || ''),
          route: String(event.route || ''),
          clinicId: String(event.clinicId || ''),
          source: String(event.ipHash || '').slice(0, 6),
          createdAt: String(event.createdAt || ''),
        })),
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (error) {
    return apiFailure(error)
  }
}
