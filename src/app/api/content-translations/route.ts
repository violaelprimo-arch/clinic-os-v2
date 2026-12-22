import { NextRequest, NextResponse } from 'next/server'
import { apiFailure, assertSameOrigin, readJson, requireOwner } from '@/lib/server/owner-access'
import { checkEdgeRateLimit, getClientIp } from '@/lib/server/edge-resilience'
import { getContentTranslations } from '@/lib/server/content-translations'
import type { ContentScope } from '@/lib/content-translation'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'private, no-store' }

function parseScope(value: unknown): ContentScope | null {
  if (value === 'landing' || value === 'owner') return { kind: value }
  const slug = typeof value === 'string' ? value.match(/^clinic:([A-Za-z0-9_-]{1,128})$/)?.[1] : null
  return slug ? { kind: 'clinic', slug } : null
}

/** English for texts already shown on that page. The owner scope needs the owner's session. */
export async function GET(request: NextRequest) {
  const limit = checkEdgeRateLimit({ key: `content-tr:${getClientIp(request)}`, limit: 40, windowMs: 60_000 })
  if (!limit.allowed) return NextResponse.json({ error: 'RATE_LIMITED' }, { status: 429, headers: NO_STORE })
  const scope = parseScope(request.nextUrl.searchParams.get('scope'))
  if (!scope) return NextResponse.json({ error: 'INVALID_SCOPE' }, { status: 400, headers: NO_STORE })
  try {
    if (scope.kind === 'owner') await requireOwner(request)
    const result = await getContentTranslations(scope)
    if (!result) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404, headers: NO_STORE })
    return NextResponse.json({ success: true, ...result }, { headers: NO_STORE })
  } catch (error) {
    return apiFailure(error)
  }
}

/** "Translate now" in platform settings: tries again without waiting for the retry time. */
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request)
    await requireOwner(request)
    const body = (await readJson(request, 512)) as Record<string, unknown>
    const scope = parseScope(body?.scope)
    if (!scope) return NextResponse.json({ error: 'INVALID_SCOPE' }, { status: 400, headers: NO_STORE })
    const result = await getContentTranslations(scope, { force: true })
    return NextResponse.json({ success: true, pending: result?.pending || 0, total: result?.entries.length || 0, status: result?.status || 'ready' }, { headers: NO_STORE })
  } catch (error) {
    return apiFailure(error)
  }
}
