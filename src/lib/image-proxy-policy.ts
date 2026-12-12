/**
 * Pure policy for /api/image-proxy. The proxy exists only so the browser can
 * draw our own stored images onto a canvas (PDF export, image framing) when
 * direct CORS fails. It must never become an open proxy for arbitrary hosts.
 */

const PLATFORM_DOMAIN = 'yalla-clinic.com'

export const IMAGE_PROXY_MAX_BYTES = 10 * 1024 * 1024

export const IMAGE_PROXY_CONTENT_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/svg+xml',
])

export interface ImageProxyPolicyEnv {
  projectId?: string
  storageBucket?: string
  extraHosts?: string
}

export function allowedStorageBuckets(env: ImageProxyPolicyEnv): Set<string> {
  const projectId = (env.projectId || 'clinic-os-d2d1b').trim()
  const buckets = new Set<string>([
    `${projectId}.firebasestorage.app`,
    `${projectId}.appspot.com`,
  ])
  if (env.storageBucket?.trim()) buckets.add(env.storageBucket.trim())
  return buckets
}

/**
 * Resolves the requested URL and returns it only when it points at an allowed
 * source: our own origin, our Firebase Storage bucket, or an explicitly
 * configured extra host. Returns null for anything else.
 */
export function resolveImageProxyTarget(
  rawUrl: string,
  requestOrigin: string,
  env: ImageProxyPolicyEnv = {},
): URL | null {
  if (!rawUrl || rawUrl.length > 4096) return null
  let target: URL
  try {
    target = new URL(rawUrl, requestOrigin)
  } catch {
    return null
  }
  if (target.username || target.password) return null

  const origin = new URL(requestOrigin)
  if (target.origin === origin.origin) {
    // Same-origin static images only; never loop back into API routes.
    return target.pathname.startsWith('/api/') ? null : target
  }

  if (target.protocol !== 'https:' || (target.port && target.port !== '443')) return null
  const host = target.hostname.toLowerCase()
  if (host === PLATFORM_DOMAIN || host.endsWith('.' + PLATFORM_DOMAIN)) {
    // Clinic subdomains serve the same app: static images only.
    return target.pathname.startsWith('/api/') ? null : target
  }
  const buckets = allowedStorageBuckets(env)

  if (host === 'firebasestorage.googleapis.com') {
    const match = /^\/v0\/b\/([^/]+)\/o\//.exec(target.pathname)
    return match && buckets.has(decodeURIComponent(match[1])) ? target : null
  }
  if (host === 'storage.googleapis.com') {
    const bucket = decodeURIComponent(target.pathname.split('/')[1] || '')
    return buckets.has(bucket) ? target : null
  }

  const extra = (env.extraHosts || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean)
  return extra.includes(host) ? target : null
}

export function normalizeImageContentType(header: string | null): string | null {
  const type = (header || '').split(';')[0].trim().toLowerCase()
  return IMAGE_PROXY_CONTENT_TYPES.has(type) ? type : null
}
