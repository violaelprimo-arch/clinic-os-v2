import { NextRequest, NextResponse } from 'next/server'
import { authenticateOwnerRequest } from '@/lib/server/owner-access'
import { getCircuitState, startApiTrace } from '@/lib/server/edge-resilience'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const trace = startApiTrace('api.owner.health')
  const owner = await authenticateOwnerRequest(req).catch(() => null)
  if (!owner) {
    return trace.finish(NextResponse.json({ error: 'غير مصرح' }, { status: 401 }))
  }
  return trace.finish(
    NextResponse.json(
      {
        status: 'ok',
        timestamp: new Date().toISOString(),
        circuits: {
          edge_tts: getCircuitState('edge_tts'),
        },
        runtime: 'cloudflare-workers-opennext',
      },
      { headers: { 'Cache-Control': 'no-store' } },
    ),
  )
}
