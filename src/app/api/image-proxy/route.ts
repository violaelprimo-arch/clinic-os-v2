import { NextRequest, NextResponse } from 'next/server'
import {
  IMAGE_PROXY_MAX_BYTES,
  normalizeImageContentType,
  resolveImageProxyTarget,
} from '@/lib/image-proxy-policy'

export const dynamic = 'force-dynamic'

function fail(message: string, status: number) {
  return new NextResponse(message, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

/**
 * Same-origin helper that lets the browser draw our stored images onto a
 * canvas. Only our own origin and Firebase Storage bucket are reachable, only
 * image responses are relayed, and no CORS header is sent, so other sites
 * cannot use it as a proxy.
 */
export async function GET(req: NextRequest) {
  const url = req.nextUrl.searchParams.get('url') || req.nextUrl.searchParams.get('image')
  if (!url) return fail('Missing url parameter', 400)

  const target = resolveImageProxyTarget(url, req.nextUrl.origin, {
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    extraHosts: process.env.IMAGE_PROXY_ALLOWED_HOSTS,
  })
  if (!target) return fail('Image source not allowed', 403)

  try {
    const res = await fetch(target.href, {
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
      headers: { Accept: 'image/*', 'User-Agent': 'ClinicOS-ImageProxy/2.0' },
    })
    if (res.status >= 300 && res.status < 400) return fail('Redirects are not allowed', 502)
    if (!res.ok) return fail('Failed to fetch image', res.status === 404 ? 404 : 502)

    const contentType = normalizeImageContentType(res.headers.get('content-type'))
    if (!contentType) return fail('Not an image', 415)

    const declared = Number(res.headers.get('content-length') || 0)
    if (declared > IMAGE_PROXY_MAX_BYTES) return fail('Image too large', 413)
    const buffer = await res.arrayBuffer()
    if (buffer.byteLength > IMAGE_PROXY_MAX_BYTES) return fail('Image too large', 413)

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Cache-Control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400',
      },
    })
  } catch {
    return fail('Proxy error', 502)
  }
}
