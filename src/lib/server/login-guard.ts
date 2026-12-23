import 'server-only'
import { NextResponse } from 'next/server'
import { getClientIp } from '@/lib/server/edge-resilience'
import { checkGuards, clearGuards, consumeAttempt, type GuardRule } from '@/lib/server/attempt-guard'
import { recordSecurityEvent } from '@/lib/server/security-events'

const MINUTE = 60_000

/** PBKDF2 hash of a random value: checked when no account matches, so a wrong
 *  username takes as long as a wrong password. */
export const DUMMY_PASSWORD_HASH =
  'pbkdf2:100000:5f1c0b7f6a3e4d2c9b8a7061524334a5:0f7a3c5d9e1b2f4860718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7'

/**
 * Temporary lockout for one sign-in form.
 *  - 5 wrong tries for the same account from the same connection: 15 minutes.
 *  - 30 wrong tries for the same account from anywhere: 15 minutes.
 *  - 30 wrong tries from one connection (any account): 1 hour.
 * A single connection cannot lock a doctor out for everybody else.
 */
export function createLoginGuard(req: Request, form: string, account: string) {
  const ip = getClientIp(req)
  const own: GuardRule = { scope: `${form}-pair`, key: `${ip}|${account}`, limit: 5, windowMs: 15 * MINUTE }
  const wide: GuardRule[] = [
    { scope: `${form}-account`, key: account, limit: 30, windowMs: 15 * MINUTE },
    { scope: `${form}-ip`, key: ip, limit: 30, windowMs: 60 * MINUTE },
  ]

  return {
    /** Call before checking the password. Returns a 429 response when locked. */
    async begin(): Promise<NextResponse | null> {
      const [shared, pair] = await Promise.all([checkGuards(wide), consumeAttempt(own)])
      if (pair.justLocked) recordSecurityEvent({ type: 'LOGIN_LOCKED', request: req, route: form })
      if (shared.allowed && pair.allowed) return null
      return tooManyAttempts(Math.max(shared.retryAfterSec, pair.allowed ? 0 : pair.retryAfterSec))
    },
    async fail(clinicId?: string): Promise<void> {
      recordSecurityEvent({ type: 'LOGIN_FAILED', request: req, route: form, clinicId })
      await Promise.all(wide.map((rule) => consumeAttempt({ ...rule })))
    },
    async succeed(): Promise<void> {
      await clearGuards([own])
    },
  }
}

export function tooManyAttempts(retryAfterSec: number): NextResponse {
  const minutes = Math.max(1, Math.ceil(retryAfterSec / 60))
  return NextResponse.json(
    { error: `محاولات كتير. جرّب تاني بعد ${minutes} دقيقة.`, code: 'LOCKED', retryAfterSec },
    { status: 429, headers: { 'Retry-After': String(retryAfterSec), 'Cache-Control': 'no-store' } },
  )
}

/** Counted limit for actions with no password (send a code, look up, submit). */
export async function limitAction(
  scope: string,
  key: string,
  limit: number,
  windowMs: number,
): Promise<NextResponse | null> {
  const result = await consumeAttempt({ scope, key, limit, windowMs })
  return result.allowed ? null : tooManyAttempts(result.retryAfterSec)
}
