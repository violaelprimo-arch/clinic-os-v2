import { NextRequest, NextResponse } from 'next/server'
import { verifySessionToken } from '@/lib/auth-crypto'
import { isFirestoreQuotaError, readDocument } from '@/lib/server/firebase-rest'
import { getClinicMetaFromRoom } from '@/lib/server/queue-room-client'
import { resolveMovedSlug } from '@/lib/server/clinic-slug-directory'
import { movedClinicUrl } from '@/lib/clinic-slug'
import { isClinicSuspended, isSuspendedReadOnlyPath } from '@/lib/clinicAccessPolicy'

const MIDDLEWARE_CLINIC_TTL_MS = 60_000

async function readMiddlewareClinic(clinicId: string): Promise<Record<string, any> | null> {
  const cached = await getClinicMetaFromRoom(clinicId, false, MIDDLEWARE_CLINIC_TTL_MS).catch((err) => {
    if (isFirestoreQuotaError(err)) throw err
    return null
  })
  if (cached) return cached
  return readDocument(`clinics/${clinicId}`)
}

export const BASE_PLATFORM_DOMAINS = ['yalla-clinic.com', 'yalaa-clinic.com']

// Signed by the sender's own secret instead of a browser session.
const SERVER_TO_SERVER_PATHS = ['/api/webhooks/', '/api/whatsapp/webhook']

/**
 * CSRF guard: a page on another website cannot use a visitor's cookies to
 * change data here. Browsers always send Origin on such requests; requests
 * with no Origin and no cross-site marker come from servers, not from pages.
 */
export function isForeignMutation(req: NextRequest): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return false
  if (SERVER_TO_SERVER_PATHS.some((path) => req.nextUrl.pathname.startsWith(path))) return false
  const origin = req.headers.get('origin')
  if (!origin) return req.headers.get('sec-fetch-site') === 'cross-site'
  try {
    const { host, hostname, protocol } = new URL(origin)
    if (host === req.nextUrl.host || host === req.headers.get('host')) return false
    return protocol !== 'https:' ||
      !BASE_PLATFORM_DOMAINS.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`))
  } catch {
    return true
  }
}

async function handleAdminAuth(req: NextRequest, targetClinicSlug: string, subdomain: string | null) {
  const sessionToken = req.cookies.get('clinic_session')?.value
  let isAuthorized = false
  let clinicRecord: Record<string, unknown> | null = null

  if (sessionToken) {
    const verifyResult = await verifySessionToken(sessionToken)
    if (verifyResult.valid && verifyResult.payload) {
      const { role, slug } = verifyResult.payload
      if (role === 'owner') {
        isAuthorized = true
      } else if ((role === 'doctor' || role === 'assistant') && slug === targetClinicSlug) {
        const clinicId = verifyResult.payload.clinicId
        if (typeof clinicId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(clinicId)) {
          try {
            const record = await readMiddlewareClinic(clinicId)
            if (record && record.slug === targetClinicSlug && record.isDeleted !== true && record.status !== 'deleted') {
              isAuthorized = true
              clinicRecord = record
            }
          } catch (e) {
            console.error('Clinic status lookup unavailable', e)
          }
        }
      }
    }
  }

  if (!isAuthorized) {
    const loginUrl = subdomain
      ? new URL('/login', req.url)
      : new URL(`/clinic/${targetClinicSlug}/login`, req.url)

    const response = NextResponse.redirect(loginUrl, 307)
    response.cookies.delete('clinic_session')
    return response
  }

  if (clinicRecord && isClinicSuspended(clinicRecord)) {
    const actualPath = req.nextUrl.pathname.startsWith('/clinic/')
      ? req.nextUrl.pathname
      : `/clinic/${targetClinicSlug}${req.nextUrl.pathname}`
    // Opening لوحة اليوم must show the explicit subscription-ended screen
    // from the admin layout, not silently send the doctor to a different page.
    if (!isSuspendedReadOnlyPath(actualPath, targetClinicSlug) &&
        actualPath !== `/clinic/${targetClinicSlug}/admin`) {
      const redirectPath = subdomain
        ? '/admin/accounts?subscription=ended'
        : `/clinic/${targetClinicSlug}/admin/accounts?subscription=ended`
      return NextResponse.redirect(new URL(redirectPath, req.url), 307)
    }
  }

  if (subdomain) {
    if (req.nextUrl.pathname.startsWith(`/clinic/${subdomain}`)) {
      return NextResponse.next()
    }
    const targetPath = req.nextUrl.pathname === '/' ? `/clinic/${subdomain}` : `/clinic/${subdomain}${req.nextUrl.pathname}`
    const rewriteUrl = new URL(targetPath, req.url)
    const response = NextResponse.rewrite(rewriteUrl)
    response.headers.set('x-clinic-slug', subdomain)
    return response
  }

  return NextResponse.next()
}

/** An address the clinic used before keeps working: send it to the current one. */
async function redirectMovedClinic(req: NextRequest, subdomain: string | null, pathSlug: string | null) {
  const [subdomainTo, pathTo] = await Promise.all([
    subdomain ? resolveMovedSlug(subdomain) : null,
    pathSlug ? resolveMovedSlug(pathSlug) : null,
  ])
  if (!subdomainTo && !pathTo) return null
  const target = movedClinicUrl(req.nextUrl, req.headers.get('host') || req.nextUrl.host, {
    subdomain, subdomainTo, path: pathSlug, pathTo,
  })
  if (!target) return null
  // Temporary on purpose: the owner may give the old address back.
  const response = NextResponse.redirect(target, 307)
  response.headers.set('Cache-Control', 'no-store')
  return response
}

export async function proxy(req: NextRequest) {
  const url = req.nextUrl
  const hostname = req.headers.get('host') || ''
  const pathname = url.pathname

  // 0. Immediately drop malicious vulnerability scanner probes without invoking Next.js SSR
  const lowerPath = pathname.toLowerCase()
  if (
    lowerPath.includes('wp-') ||
    lowerPath.includes('wlwmanifest') ||
    lowerPath.includes('xmlrpc') ||
    lowerPath.endsWith('.php') ||
    lowerPath.includes('service-account') ||
    lowerPath.includes('.env') ||
    lowerPath.includes('.git')
  ) {
    return new Response('Not Found', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain',
        'Cache-Control': 'public, max-age=86400, s-maxage=86400',
      },
    })
  }

  if (pathname.startsWith('/api/') && isForeignMutation(req)) {
    return NextResponse.json({ error: 'هذا الطلب غير مسموح.', code: 'ORIGIN_REJECTED' }, { status: 403 })
  }

  // Signed-in clinic users may keep viewing historical GET data after
  // suspension, but API mutations are rejected before reaching route handlers.
  // Owner routes and the authentication/logout endpoints are independently
  // authorized and remain available.
  if (pathname.startsWith('/api/') &&
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      !pathname.startsWith('/api/auth/') &&
      !pathname.startsWith('/api/owner/')) {
    const token = req.cookies.get('clinic_session')?.value
    if (token) {
      const session = await verifySessionToken(token)
      if (session.valid && session.payload &&
          (session.payload.role === 'doctor' || session.payload.role === 'assistant' || session.payload.role === 'lab')) {
        const clinicId = session.payload.clinicId
        if (typeof clinicId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(clinicId)) {
          return NextResponse.json({ error: 'CLINIC_SESSION_INVALID' }, { status: 401 })
        }
        try {
          const clinic = await readMiddlewareClinic(clinicId)
          if (!clinic || isClinicSuspended(clinic)) {
            return NextResponse.json({
              error: 'SUBSCRIPTION_ENDED_READ_ONLY',
              message: 'الاشتراك منتهي: السجلات القديمة متاحة للقراءة فقط'
            }, { status: 403 })
          }
        } catch {
          return NextResponse.json({ error: 'CLINIC_ACCESS_CHECK_UNAVAILABLE' }, { status: 503 })
        }
      }
    }
  }

  // Screens left open on an old clinic link (waiting-room TV, booking page) keep loading data.
  if (pathname.startsWith('/api/clinic/')) {
    const moved = await redirectMovedClinic(req, null, pathname.split('/')[3] || null)
    if (moved) return moved
  }

  // 1. Skip internal assets, static files, and API routes
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api') ||
    pathname === '/landing-preview' ||
    pathname.includes('.') ||
    pathname.startsWith('/icons')
  ) {
    return NextResponse.next()
  }

  // 2. Extract subdomain
  let subdomain: string | null = null
  const cleanHost = hostname.split(':')[0].toLowerCase()

  for (const domain of BASE_PLATFORM_DOMAINS) {
    if (cleanHost.endsWith(`.${domain}`)) {
      subdomain = cleanHost.replace(`.${domain}`, '')
      break
    }
  }

  if (!subdomain && cleanHost.endsWith('.localhost')) {
    subdomain = cleanHost.replace('.localhost', '')
  }

  // 3. Platform Owner Subdomain:
  // https://owner.yalla-clinic.com/ => /owner
  // https://admin.yalla-clinic.com/ => /owner
  if (subdomain === 'owner' || subdomain === 'admin') {
    if (pathname.startsWith('/owner')) {
      return NextResponse.next()
    }
    const targetPath = pathname === '/' ? '/owner' : `/owner${pathname}`
    const rewriteUrl = new URL(targetPath, req.url)
    return NextResponse.rewrite(rewriteUrl)
  }

  // Exclude other reserved non-tenant subdomains
  if (subdomain && ['www', 'api', 'app', 'mail', 'cname'].includes(subdomain)) {
    subdomain = null
  }

  // Determine effective clinic slug and admin route check (A01 - P0 Protection)
  let targetClinicSlug: string | null = null
  let isAdminRoute = false

  if (subdomain) {
    targetClinicSlug = subdomain
    if (pathname === '/admin' || pathname.startsWith('/admin/')) {
      isAdminRoute = true
    }
  }

  if (pathname.startsWith('/clinic/')) {
    const segments = pathname.split('/')
    targetClinicSlug = segments[2] || targetClinicSlug
    if (segments[3] === 'admin') {
      isAdminRoute = true
    }
  }

  if (targetClinicSlug) {
    const moved = await redirectMovedClinic(req, subdomain, pathname.startsWith('/clinic/') ? targetClinicSlug : null)
    if (moved) return moved
  }

  // 4. SERVER-SIDE ENFORCEMENT FOR ADMIN ROUTES (A01 - P0)
  if (isAdminRoute && targetClinicSlug) {
    return handleAdminAuth(req, targetClinicSlug, subdomain)
  }

  // 5. Clinic Doctor Subdomain rewrite:
  if (subdomain) {
    if (pathname.startsWith(`/clinic/${subdomain}`)) {
      return NextResponse.next()
    }

    const targetPath = pathname === '/' ? `/clinic/${subdomain}` : `/clinic/${subdomain}${pathname}`
    const rewriteUrl = new URL(targetPath, req.url)

    const response = NextResponse.rewrite(rewriteUrl)
    response.headers.set('x-clinic-slug', subdomain)
    return response
  }

  // 6. Default: No subdomain
  return NextResponse.next()
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     */
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
}
