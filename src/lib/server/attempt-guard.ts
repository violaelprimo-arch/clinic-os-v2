/**
 * Persistent attempt counters (login lockout, OTP limits, lookup limits).
 *
 * The per-isolate limiter in edge-resilience.ts forgets everything when a
 * Worker isolate restarts and is not shared between Cloudflare locations, so
 * it cannot stop password guessing on its own. These counters live in
 * Firestore (`security_guards`, no client rule = server only).
 *
 * An attempt is counted BEFORE the secret is checked, using optimistic
 * versioning, so parallel guesses cannot slip under the limit.
 */
import {
  createDocument,
  deleteDocument,
  patchDocumentAtVersion,
  readVersionedDocument,
} from '@/lib/server/firebase-rest'

export interface GuardRule {
  /** What is limited, e.g. "login-account". */
  scope: string
  /** Who is limited. Hashed before storage: never stored in clear text. */
  key: string
  limit: number
  windowMs: number
}

export interface GuardResult {
  allowed: boolean
  retryAfterSec: number
  /** True only for the attempt that crossed the limit: log / alert once. */
  justLocked: boolean
}

export interface GuardCounter {
  count: number
  resetAt: number
}

export interface GuardStore {
  read: (id: string) => Promise<GuardCounter | null>
  /** Adds one and returns the new counter; null when it could not be saved. */
  bump: (id: string, windowMs: number, now: number) => Promise<GuardCounter | null>
  clear: (id: string) => Promise<void>
}

const COLLECTION = 'security_guards'
const MAX_TRIES = 5

function toCounter(data: Record<string, unknown>): GuardCounter {
  return { count: Number(data.count) || 0, resetAt: Number(data.resetAt) || 0 }
}

const firestoreGuardStore: GuardStore = {
  async read(id) {
    const doc = await readVersionedDocument(`${COLLECTION}/${id}`)
    return doc ? toCounter(doc.data as Record<string, unknown>) : null
  },
  async bump(id, windowMs, now) {
    for (let i = 0; i < MAX_TRIES; i++) {
      const doc = await readVersionedDocument(`${COLLECTION}/${id}`)
      const prior = doc ? toCounter(doc.data as Record<string, unknown>) : null
      const next = prior && prior.resetAt > now
        ? { count: prior.count + 1, resetAt: prior.resetAt }
        : { count: 1, resetAt: now + windowMs }
      const fields = { ...next, expiresAt: new Date(next.resetAt) }
      if (doc) {
        if (await patchDocumentAtVersion(`${COLLECTION}/${id}`, doc.updateTime, fields)) return next
        continue
      }
      try {
        await createDocument(COLLECTION, fields, id)
        return next
      } catch (error) {
        // createDocument reports "already exists" as RATE_LIMITED: another
        // parallel attempt created the counter first, so read it again.
        if (!(error instanceof Error) || error.message !== 'RATE_LIMITED') throw error
      }
    }
    return null
  },
  async clear(id) {
    await deleteDocument(`${COLLECTION}/${id}`)
  },
}

let activeStore: GuardStore = firestoreGuardStore
export function setGuardStoreForTesting(store: GuardStore | null) {
  activeStore = store || firestoreGuardStore
}

export async function hashIdentifier(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`yalla-guard|${value}`)))
  return [...digest.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function guardId(rule: Pick<GuardRule, 'scope' | 'key'>): Promise<string> {
  return `${rule.scope}_${await hashIdentifier(`${rule.scope}|${rule.key}`)}`
}

const retryAfter = (resetAt: number, now: number) => Math.max(1, Math.ceil((resetAt - now) / 1000))

/** Is any of these counters already at its limit? Does not count an attempt. */
export async function checkGuards(rules: GuardRule[], now = Date.now()): Promise<GuardResult> {
  const counters = await Promise.all(rules.map(async (rule) => activeStore.read(await guardId(rule))))
  let retryAfterSec = 0
  counters.forEach((counter, i) => {
    if (counter && counter.resetAt > now && counter.count >= rules[i].limit) {
      retryAfterSec = Math.max(retryAfterSec, retryAfter(counter.resetAt, now))
    }
  })
  return { allowed: retryAfterSec === 0, retryAfterSec, justLocked: false }
}

/** Counts one attempt. `limit` attempts are allowed inside the window. */
export async function consumeAttempt(rule: GuardRule, now = Date.now()): Promise<GuardResult> {
  const counter = await activeStore.bump(await guardId(rule), rule.windowMs, now)
  // Heavy contention on one counter only happens with parallel guessing.
  if (!counter) return { allowed: false, retryAfterSec: 10, justLocked: false }
  return {
    allowed: counter.count <= rule.limit,
    retryAfterSec: retryAfter(counter.resetAt, now),
    justLocked: counter.count === rule.limit + 1,
  }
}

export async function clearGuards(rules: Array<Pick<GuardRule, 'scope' | 'key'>>): Promise<void> {
  await Promise.all(rules.map(async (rule) => activeStore.clear(await guardId(rule)).catch(() => undefined)))
}
