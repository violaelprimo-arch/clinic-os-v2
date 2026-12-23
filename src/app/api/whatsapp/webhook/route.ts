import { NextRequest, NextResponse } from 'next/server'

/**
 * Meta WhatsApp Webhook Endpoint
 * Handles verification handshake (GET).
 */

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const mode = searchParams.get('hub.mode')
  const token = searchParams.get('hub.verify_token')
  const challenge = searchParams.get('hub.challenge')

  // No built-in fallback: a token committed to the repository is public.
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN || ''

  if (mode === 'subscribe' && verifyToken && token === verifyToken) {
    return new NextResponse(challenge, { status: 200 })
  }

  return NextResponse.json({ error: 'Verification token mismatch' }, { status: 403 })
}

/**
 * Meta's delivery receipts are not used (messages go through WP Sender), and
 * this route never checked Meta's signature, so it no longer changes anything.
 */
export async function POST() {
  return NextResponse.json({ error: 'Not in use' }, { status: 410 })
}
