import 'server-only'
import { NextResponse, type NextRequest } from 'next/server'
import { ApiError, apiFailure } from './owner-access'
import { ReferralError } from './referral-service'

/** Salted hash of the caller IP (never store raw IPs). */
export async function requestIpHash(req: NextRequest): Promise<string> {
  const ip = req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || ''
  if (!ip) return ''
  const salt = process.env.OWNER_SESSION_SECRET || process.env.AUTH_SECRET || 'yalla-referrals'
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`referral:${salt}:${ip}`))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32)
}

/** Random per-browser id sent by the client in `x-yc-device`. */
export function requestDeviceId(req: NextRequest, bodyValue?: unknown): string {
  const raw = String(bodyValue || req.headers.get('x-yc-device') || '')
  return /^[A-Za-z0-9_-]{8,64}$/.test(raw) ? raw : ''
}

export function referralFailure(error: unknown) {
  if (error instanceof ReferralError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status, headers: { 'Cache-Control': 'no-store' } })
  }
  if (error instanceof ApiError) return apiFailure(error)
  return apiFailure(error)
}
