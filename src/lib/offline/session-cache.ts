/**
 * Last verified staff session for each clinic, kept on this device so a staff
 * screen can still open when the internet is down. It is only used after the
 * session request failed to reach the server (a network error), never when
 * the server answered: a 401 still sends the user to the login page.
 *
 * It holds the same whitelisted profile the session API returns, no token.
 * Every API call made from the screen is still checked by the server once
 * the connection returns.
 */

const PREFIX = 'yalla_offline_session_'
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

export interface OfflineSessionSnapshot<U = Record<string, unknown>, C = Record<string, unknown>> {
  user: U
  clinic: C | null
  savedAt: number
}

function key(slug: string) {
  return PREFIX + String(slug || '').trim().toLowerCase()
}

export function saveOfflineSession(slug: string, user: unknown, clinic: unknown) {
  if (typeof window === 'undefined' || !slug || !user) return
  try {
    localStorage.setItem(key(slug), JSON.stringify({ user, clinic: clinic ?? null, savedAt: Date.now() }))
  } catch { /* storage full or disabled */ }
}

export function readOfflineSession<U = Record<string, unknown>, C = Record<string, unknown>>(slug: string): OfflineSessionSnapshot<U, C> | null {
  if (typeof window === 'undefined' || !slug) return null
  try {
    const raw = localStorage.getItem(key(slug))
    if (!raw) return null
    const parsed = JSON.parse(raw) as OfflineSessionSnapshot<U, C>
    if (!parsed?.user || typeof parsed.savedAt !== 'number' || Date.now() - parsed.savedAt > MAX_AGE_MS) {
      localStorage.removeItem(key(slug))
      return null
    }
    const userSlug = (parsed.user as { slug?: unknown }).slug
    if (typeof userSlug === 'string' && userSlug !== slug) return null
    return parsed
  } catch {
    return null
  }
}

export function clearOfflineSession(slug?: string) {
  if (typeof window === 'undefined') return
  try {
    if (slug) {
      localStorage.removeItem(key(slug))
      return
    }
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i)
      if (k && k.startsWith(PREFIX)) localStorage.removeItem(k)
    }
  } catch { /* ignore */ }
}

/** Cache names written by public/sw.js; keep in sync. */
export const OFFLINE_DATA_CACHE = 'yalla-offline-data-v1'
export const OFFLINE_PAGES_CACHE = 'yalla-offline-pages-v1'

/**
 * Drops cached clinic data and pages from this device (on logout), so the
 * next person on a shared reception PC cannot open them offline.
 */
export async function clearOfflineDataCache() {
  if (typeof window === 'undefined' || typeof caches === 'undefined') return
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i)
      if (k && k.startsWith('yalla_offline_warm_')) localStorage.removeItem(k)
    }
  } catch { /* ignore */ }
  try {
    await Promise.all([caches.delete(OFFLINE_DATA_CACHE), caches.delete(OFFLINE_PAGES_CACHE)])
  } catch { /* ignore */ }
}
