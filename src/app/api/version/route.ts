import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

// Lets open tabs notice that a newer deployment is live (see AppVersionGuard).
export function GET() {
  return NextResponse.json(
    { version: process.env.NEXT_PUBLIC_APP_VERSION || 'dev' },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } },
  )
}
