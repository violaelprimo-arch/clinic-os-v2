import 'server-only'
import type { NextRequest, NextResponse } from 'next/server'

/* ============================================================================
 * 1. EDGE RATE LIMITER (Bounded LRU Sliding Window)
 * ============================================================================ */

interface RateBucket {
  count: number
  resetAt: number
}

const MAX_RATE_BUCKETS = 5000
const rateBuckets = new Map<string, RateBucket>()

export function getClientIp(req: NextRequest | Request): string {
  const cfIp = req.headers.get('cf-connecting-ip')
  if (cfIp) return cfIp.trim()
  const forwarded = req.headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0].trim()
  return 'unknown'
}

export interface RateLimitResult {
  allowed: boolean
  limit: number
  remaining: number
  retryAfterSec: number
}

export function checkEdgeRateLimit(params: {
  key: string
  limit: number
  windowMs: number
  nowMs?: number
}): RateLimitResult {
  const now = params.nowMs ?? Date.now()
  const existing = rateBuckets.get(params.key)

  if (!existing || existing.resetAt <= now) {
    if (rateBuckets.size >= MAX_RATE_BUCKETS) {
      const oldest = rateBuckets.keys().next().value
      if (oldest) rateBuckets.delete(oldest)
    }
    rateBuckets.set(params.key, { count: 1, resetAt: now + params.windowMs })
    return {
      allowed: true,
      limit: params.limit,
      remaining: Math.max(0, params.limit - 1),
      retryAfterSec: Math.ceil(params.windowMs / 1000),
    }
  }

  existing.count += 1
  const allowed = existing.count <= params.limit
  const remaining = Math.max(0, params.limit - existing.count)
  const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000))

  return {
    allowed,
    limit: params.limit,
    remaining,
    retryAfterSec,
  }
}

export function resetEdgeRateLimitsForTesting(): void {
  rateBuckets.clear()
}

/* ============================================================================
 * 2. CIRCUIT BREAKER (Fail-Fast for External Dependencies)
 * ============================================================================ */

type CircuitState = 'closed' | 'open' | 'half_open'

interface CircuitEntry {
  state: CircuitState
  failures: number
  openedAt: number
}

const circuits = new Map<string, CircuitEntry>()

export interface CircuitBreakerOptions {
  service: string
  failureThreshold?: number
  cooldownMs?: number
}

export function getCircuitState(service: string): CircuitState {
  return circuits.get(service)?.state ?? 'closed'
}

export function resetCircuitForTesting(service?: string): void {
  if (service) circuits.delete(service)
  else circuits.clear()
}

export async function withCircuitBreaker<T>(
  options: CircuitBreakerOptions,
  fn: () => Promise<T>,
): Promise<T> {
  const threshold = options.failureThreshold ?? 4
  const cooldownMs = options.cooldownMs ?? 30_000
  const now = Date.now()

  let entry = circuits.get(options.service)
  if (!entry) {
    entry = { state: 'closed', failures: 0, openedAt: 0 }
    circuits.set(options.service, entry)
  }

  if (entry.state === 'open') {
    if (now - entry.openedAt >= cooldownMs) {
      entry.state = 'half_open'
    } else {
      throw new Error(`CIRCUIT_OPEN:${options.service}`)
    }
  }

  try {
    const result = await fn()
    entry.state = 'closed'
    entry.failures = 0
    return result
  } catch (err) {
    entry.failures += 1
    if (entry.state === 'half_open' || entry.failures >= threshold) {
      entry.state = 'open'
      entry.openedAt = now
    }
    throw err
  }
}

/* ============================================================================
 * 3. STRUCTURED OBSERVABILITY (Logs + Server-Timing)
 * ============================================================================ */

export function logStructuredEvent(
  level: 'info' | 'warn' | 'error',
  event: string,
  meta: Record<string, unknown> = {},
): void {
  const record = {
    ts: new Date().toISOString(),
    level,
    event,
    ...meta,
  }
  const line = JSON.stringify(record)
  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else console.info(line)
}

export function startApiTrace(route: string) {
  const startedAt = Date.now()
  return {
    finish<T extends NextResponse>(
      res: T,
      extra?: Record<string, unknown>,
    ): T {
      const durationMs = Math.max(0, Date.now() - startedAt)
      res.headers.set('X-Response-Time', `${durationMs}ms`)
      res.headers.set('Server-Timing', `app;dur=${durationMs}`)
      if (res.status >= 500 || durationMs > 1500) {
        logStructuredEvent(res.status >= 500 ? 'error' : 'warn', 'api.trace', {
          route,
          status: res.status,
          durationMs,
          ...extra,
        })
      }
      return res
    },
  }
}
