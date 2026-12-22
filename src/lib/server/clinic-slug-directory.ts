import { readDocument } from '@/lib/server/firebase-rest'
import { isValidClinicSlug, normalizeSlug } from '@/lib/clinic-slug'

const TTL_MS = 60_000
const MAX_ENTRIES = 2000
const cache = new Map<string, { to: string | null; expiresAt: number }>()

/**
 * The clinic's current link when `slug` is one it used before, else null.
 * A lookup failure never blocks the page: it is treated as "not moved".
 */
export async function resolveMovedSlug(value: string): Promise<string | null> {
  const slug = normalizeSlug(value)
  if (!isValidClinicSlug(slug)) return null
  const hit = cache.get(slug)
  if (hit && hit.expiresAt > Date.now()) return hit.to
  try {
    const entry = await readDocument(`slug_directory/${slug}`)
    const target = entry?.status === 'moved' ? normalizeSlug(entry.slug) : ''
    const to = target && target !== slug && isValidClinicSlug(target) ? target : null
    if (cache.size >= MAX_ENTRIES) cache.clear()
    cache.set(slug, { to, expiresAt: Date.now() + TTL_MS })
    return to
  } catch {
    return null
  }
}
