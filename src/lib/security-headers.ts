/**
 * Security headers for every page and API answer. Used by next.config.ts and
 * by the Cloudflare worker, so no response can leave without them.
 *
 * When a new outside service is added (map, video, sign-in...), add its
 * address to the matching line here, or the browser will block it.
 */
const FIREBASE_AUTH_DOMAIN = 'https://clinic-os-d2d1b.firebaseapp.com'

function contentSecurityPolicy(isDev: boolean): string {
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    // Next.js and the theme script are inline, so 'unsafe-inline' is needed.
    // Scripts from any address that is not listed here are still blocked.
    'script-src': [
      "'self'", "'unsafe-inline'", ...(isDev ? ["'unsafe-eval'"] : []),
      'https://apis.google.com', 'https://www.gstatic.com', 'https://www.youtube.com', 'https://s.ytimg.com',
      'https://static.cloudflareinsights.com',
      // Meta pixel, loaded on /join only (src/lib/meta-pixel.ts).
      'https://connect.facebook.net',
    ],
    'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com'],
    // Clinics paste their own logo, photo, video and music links.
    'img-src': ["'self'", 'data:', 'blob:', 'https:'],
    'media-src': ["'self'", 'data:', 'blob:', 'https:'],
    'connect-src': [
      "'self'", 'data:', 'blob:', 'https://*.googleapis.com', 'https://*.firebaseio.com', 'wss://*.firebaseio.com',
      'https://cloudflareinsights.com',
      'https://connect.facebook.net', 'https://www.facebook.com', ...(isDev ? ['http:', 'ws:'] : []),
    ],
    'frame-src': [
      "'self'", 'blob:', 'https://*.yalla-clinic.com', 'https://yalla-clinic.com', FIREBASE_AUTH_DOMAIN,
      'https://accounts.google.com', 'https://www.google.com', 'https://maps.google.com',
      'https://www.youtube.com', 'https://www.youtube-nocookie.com',
    ],
    'worker-src': ["'self'", 'blob:'],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'self'", 'https://yalla-clinic.com', 'https://*.yalla-clinic.com'],
  }
  return Object.entries(directives).map(([name, values]) => `${name} ${values.join(' ')}`).join('; ')
}

export function securityHeaders(isDev = false): Array<{ key: string; value: string }> {
  return [
    { key: 'Content-Security-Policy', value: contentSecurityPolicy(isDev) },
    ...(isDev ? [] : [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]),
    // Older browsers; newer ones follow frame-ancestors above.
    { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(self), payment=(), usb=(), serial=(), bluetooth=()' },
  ]
}

const APP_HOST = /(^|\.)yalla-clinic\.com$/i

/** Address to send a plain http:// visitor to, or null when already secure. */
export function httpsRedirectTarget(requestUrl: string): string | null {
  const url = new URL(requestUrl)
  if (url.protocol !== 'http:' || !APP_HOST.test(url.hostname)) return null
  url.protocol = 'https:'
  return url.href
}

/** Adds the headers a response does not already carry. */
export function withSecurityHeaders(response: Response): Response {
  // WebSocket upgrades must be passed through untouched.
  if (response.status === 101) return response
  const secured = new Response(response.body, response)
  for (const { key, value } of securityHeaders()) {
    if (!secured.headers.has(key)) secured.headers.set(key, value)
  }
  return secured
}
