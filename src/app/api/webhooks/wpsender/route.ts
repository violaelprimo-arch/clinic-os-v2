import { NextRequest, NextResponse } from 'next/server'
import { readDocument, queryDocumentsByField } from '@/lib/server/firebase-rest'
import { checkWpSenderSessionHealth } from '@/lib/server/wp-sender'
import { recordSecurityEvent } from '@/lib/server/security-events'
import { checkEdgeRateLimit, getClientIp } from '@/lib/server/edge-resilience'
import { tooManyAttempts } from '@/lib/server/login-guard'
import { handleWpSenderWebhookEvent } from '@/lib/server/whatsapp-scheduler'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

function constantTimeEquals(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

const CONNECTED_EVENTS = ['connected', 'ready', 'authenticated', 'session_connected']
const DISCONNECTED_EVENTS = ['disconnected', 'logged_out', 'session_disconnected', 'qr_required', 'closed']

/**
 * Until WPSENDER_WEBHOOK_SECRET is configured, a session event is only a hint:
 * the real state is read from WP Sender with our own key before it is saved.
 */
async function isSessionEventTrue(clinicId: string, sessionId: string, connected: boolean): Promise<boolean> {
  const config = clinicId
    ? await readDocument(`clinic_whatsapp_configs/${clinicId}`)
    : (await queryDocumentsByField('clinic_whatsapp_configs', 'sessionId', sessionId, 1))[0]
  if (!config) return false
  const health = await checkWpSenderSessionHealth(String(config.id), {
    persistedConfig: {
      clinicId: String(config.id),
      sessionId: typeof config.sessionId === 'string' ? config.sessionId : null,
      senderNumber: typeof config.senderNumber === 'string' ? config.senderNumber : null,
    },
  })
  return health.connected === connected
}

export async function POST(req: NextRequest) {
  const limit = checkEdgeRateLimit({ key: `wpsender-hook:${getClientIp(req)}`, limit: 300, windowMs: 60_000 })
  if (!limit.allowed) return tooManyAttempts(limit.retryAfterSec)
  const configuredSecret = (process.env.WPSENDER_WEBHOOK_SECRET || '').trim()
  if (configuredSecret) {
    const provided =
      req.headers.get('x-webhook-secret') ||
      req.headers.get('x-wp-sender-secret') ||
      req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() ||
      req.nextUrl.searchParams.get('secret') ||
      ''
    if (!constantTimeEquals(provided, configuredSecret)) {
      recordSecurityEvent({ type: 'WEBHOOK_REJECTED', request: req, route: 'webhooks/wpsender' })
      return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 403, headers: noStore })
    }
  }

  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400, headers: noStore })
  }

  const payload = (body.data && typeof body.data === 'object' ? { ...body.data, event: body.event || body.data.event } : body) as Record<string, any>
  if (!configuredSecret) {
    const status = String(payload.status || payload.event || '').toLowerCase()
    const connected = CONNECTED_EVENTS.includes(status)
    if (connected || DISCONNECTED_EVENTS.includes(status)) {
      const clinicId = String(payload.clinic_id || payload.clinicId || '')
      const sessionId = String(payload.session_id || payload.sessionId || '')
      const known = clinicId ? /^[A-Za-z0-9_-]{1,128}$/.test(clinicId) : Boolean(sessionId)
      if (!known || !(await isSessionEventTrue(clinicId, sessionId, connected).catch(() => false))) {
        return NextResponse.json({ success: true, updated: 0, action: 'unverified_ignored' }, { headers: noStore })
      }
    }
  }
  const res = await handleWpSenderWebhookEvent({
    event: payload.event ? String(payload.event) : undefined,
    status: payload.status ? String(payload.status) : undefined,
    messageId: payload.message_id || payload.messageId ? String(payload.message_id || payload.messageId) : undefined,
    sessionId: payload.session_id || payload.sessionId ? String(payload.session_id || payload.sessionId) : undefined,
    clinicId: payload.clinic_id || payload.clinicId ? String(payload.clinic_id || payload.clinicId) : undefined,
    timestamp: payload.timestamp ? String(payload.timestamp) : undefined,
    error: payload.error ? String(payload.error) : undefined,
  })

  return NextResponse.json({ success: true, ...res }, { headers: noStore })
}
