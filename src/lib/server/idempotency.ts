import 'server-only'
import { NextResponse, type NextRequest } from 'next/server'
import { verifySessionToken } from '@/lib/auth-crypto'
import { hashScopeString } from '@/lib/prescription-draft'
import { readDocument, writeDocument } from './firebase-rest'

/**
 * Offline outbox support: a browser that saved a change while the internet
 * was down replays it later with the same `X-Idempotency-Key`. If the first
 * attempt actually reached us (only the response was lost), the replay must
 * not book the patient twice or advance the queue twice, so we hand back the
 * stored answer instead of running the handler again.
 *
 * Records live in the server-only `api_idempotency` collection (rules deny
 * all client access by default) and are scoped to the staff member's clinic,
 * so one clinic can never read another clinic's stored response.
 */

export const IDEMPOTENCY_HEADER = 'x-idempotency-key'
const KEY_PATTERN = /^[A-Za-z0-9_-]{16,100}$/
const MAX_STORED_BODY = 200_000
const RETENTION_MS = 14 * 24 * 60 * 60 * 1000

type RouteContext = { params: Promise<{ slug: string }> }
type RouteHandler = (req: NextRequest, ctx: RouteContext) => Promise<Response>

export function readIdempotencyKey(req: Request): string | null {
  const raw = req.headers.get(IDEMPOTENCY_HEADER)?.trim() || ''
  return KEY_PATTERN.test(raw) ? raw : null
}

export function idempotencyDocPath(clinicId: string, route: string, key: string): string {
  return `api_idempotency/${hashScopeString(`${clinicId}|${route}|${key}`)}${hashScopeString(key)}`
}

/** Only answers that settled the request are worth replaying. */
export function shouldRememberStatus(status: number): boolean {
  return status >= 200 && status < 500 && status !== 401 && status !== 403 && status !== 408 && status !== 429
}

async function sessionClinicId(req: NextRequest, slug: string): Promise<string | null> {
  const token = req.cookies.get('clinic_session')?.value ||
    req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') || ''
  if (!token) return null
  const session = await verifySessionToken(token)
  const user = session.payload
  if (!session.valid || !user || typeof user.clinicId !== 'string' || user.slug !== slug) return null
  return user.clinicId
}

/**
 * Wraps a clinic mutation route. Without the header nothing changes. The
 * wrapped handler still performs its own full staff/permission checks.
 */
export interface IdempotencyStore {
  read(path: string): Promise<Record<string, unknown> | null>
  write(path: string, data: Record<string, unknown>): Promise<void>
}

const firestoreStore: IdempotencyStore = {
  read: (path) => readDocument(path) as Promise<Record<string, unknown> | null>,
  write: (path, data) => writeDocument(path, data as Parameters<typeof writeDocument>[1]),
}

export function withIdempotency(
  route: string,
  handler: RouteHandler,
  store: IdempotencyStore = firestoreStore,
): RouteHandler {
  return async (req, ctx) => {
    const key = readIdempotencyKey(req)
    if (!key) return handler(req, ctx)

    const { slug } = await ctx.params
    const clinicId = await sessionClinicId(req, slug).catch(() => null)
    // No valid session: let the handler return its normal 401/403.
    if (!clinicId) return handler(req, ctx)

    const path = idempotencyDocPath(clinicId, route, key)
    try {
      const stored = await store.read(path)
      if (stored && stored.clinicId === clinicId && typeof stored.body === 'string') {
        let body: unknown = {}
        try { body = JSON.parse(stored.body) } catch { body = { success: true } }
        return NextResponse.json(body, {
          status: Number(stored.status) || 200,
          headers: {
            'Cache-Control': 'private, no-store',
            'X-Idempotent-Replay': '1',
          },
        })
      }
    } catch (error) {
      // A lookup failure must not block the real request.
      console.warn('[idempotency] lookup failed:', error instanceof Error ? error.message : 'UNKNOWN')
    }

    const response = await handler(req, ctx)
    if (shouldRememberStatus(response.status)) {
      try {
        let text = await response.clone().text()
        if (text.length > MAX_STORED_BODY) text = JSON.stringify({ success: response.ok, truncated: true })
        const now = Date.now()
        await store.write(path, {
          clinicId,
          route,
          status: response.status,
          body: text,
          createdAt: new Date(now).toISOString(),
          expiresAt: new Date(now + RETENTION_MS).toISOString(),
        })
      } catch (error) {
        console.warn('[idempotency] store failed:', error instanceof Error ? error.message : 'UNKNOWN')
      }
    }
    return response
  }
}
