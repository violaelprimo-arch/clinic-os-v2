/** Rules for the clinic web address ({slug}.yalla-clinic.com). */

/** Subdomains the platform itself uses, and API folders next to /api/clinic/{slug}. */
export const RESERVED_CLINIC_SLUGS = ['owner', 'admin', 'www', 'api', 'app', 'mail', 'cname', 'book', 'demo']

type SlugClinic = { id?: unknown; slug?: unknown; previousSlugs?: unknown }

export const normalizeSlug = (value: unknown) => String(value ?? '').trim().toLowerCase()

export const previousSlugsOf = (clinic: SlugClinic | null | undefined): string[] =>
  Array.isArray(clinic?.previousSlugs) ? clinic.previousSlugs.map(normalizeSlug).filter(Boolean) : []

export function isValidClinicSlug(slug: string): boolean {
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug) && !RESERVED_CLINIC_SLUGS.includes(slug)
}

/** True when another clinic uses the link now, or used it before (it still redirects there). */
export function isSlugTaken(slug: string, clinics: SlugClinic[], exceptId?: string | null): boolean {
  return clinics.some((c) => c.id !== exceptId && (normalizeSlug(c.slug) === slug || previousSlugsOf(c).includes(slug)))
}

/** The old links that must keep leading to the clinic after it moves to `next`. */
export function slugHistoryAfterChange(clinic: SlugClinic, next: string): string[] {
  return [...new Set([...previousSlugsOf(clinic), normalizeSlug(clinic.slug)])].filter((s) => s && s !== next)
}

/** The address of a request with its old clinic link swapped for the new one; null when nothing moved. */
export function movedClinicUrl(
  url: { protocol: string; pathname: string; search: string },
  host: string,
  moves: { subdomain?: string | null; subdomainTo?: string | null; path?: string | null; pathTo?: string | null },
): string | null {
  let nextHost = host
  let pathname = url.pathname
  if (moves.subdomain && moves.subdomainTo) nextHost = moves.subdomainTo + host.slice(moves.subdomain.length)
  if (moves.path && moves.pathTo) {
    pathname = pathname.replace(/^((?:\/api)?\/clinic\/)[^/]+/, (_, prefix: string) => prefix + moves.pathTo)
  }
  if (nextHost === host && pathname === url.pathname) return null
  return `${url.protocol}//${nextHost}${pathname}${url.search}`
}
