import { NextRequest, NextResponse } from 'next/server'
import { queryDocuments } from '@/lib/server/firebase-rest'
import { ApiError, apiFailure, assertSameOrigin, readJson, requireOwner } from '@/lib/server/owner-access'
import { readReferralSettings, writeReferralSettings } from '@/lib/server/referral-store'
import { normalizeReferralSettings } from '@/lib/referrals/settings'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'private, no-store' }

async function packageOptions() {
  const rows = await queryDocuments('packages').catch(() => [] as any[])
  return rows
    .map((p: any) => ({ id: String(p.id || ''), name: String(p.name || '') }))
    .filter((p) => p.id && p.name)
}

/** Platform owner reads every referral program value. */
export async function GET(request: NextRequest) {
  try {
    await requireOwner(request)
    const [settings, packages] = await Promise.all([readReferralSettings(), packageOptions()])
    return NextResponse.json({ success: true, settings, packages }, { headers: NO_STORE })
  } catch (error) {
    return apiFailure(error)
  }
}

/** Platform owner saves the whole settings object (validated, never partial garbage). */
export async function PUT(request: NextRequest) {
  try {
    assertSameOrigin(request)
    const owner = await requireOwner(request)
    const body = await readJson(request, 4096)
    const parsed = normalizeReferralSettings(body, true)
    if (!parsed.ok) {
      return NextResponse.json(
        { error: 'راجع قيم الإعدادات.', code: 'INVALID_SETTINGS', errors: parsed.errors },
        { status: 400, headers: NO_STORE },
      )
    }
    if (parsed.value.vipPackageId) {
      const packages = await packageOptions()
      if (!packages.some((p) => p.id === parsed.value.vipPackageId)) {
        throw new ApiError(400, 'UNKNOWN_PACKAGE', 'باقة الـVIP المختارة مش موجودة.')
      }
    }
    await writeReferralSettings(parsed.value, owner.email || 'owner')
    return NextResponse.json({ success: true, settings: parsed.value }, { headers: NO_STORE })
  } catch (error) {
    return apiFailure(error)
  }
}
