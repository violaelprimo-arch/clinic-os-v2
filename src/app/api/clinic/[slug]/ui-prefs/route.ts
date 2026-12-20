import { NextRequest, NextResponse } from 'next/server'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { apiFailure, assertSameOrigin, readJson } from '@/lib/server/owner-access'
import {
  readReferralSettings, readUiPrefs, uiPrefsUserId, writeUiPrefs, type UserUiPrefs,
} from '@/lib/server/referral-store'
import { publicReferralSettings } from '@/lib/referrals/settings'
import { normalizeEgyptianMobile } from '@/lib/referrals/phone'
import { readDocument } from '@/lib/server/firebase-rest'
import { subscriptionBonusForClinic } from '@/lib/server/referral-service'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'private, no-store' }

const DEFAULT_SUPPORT_PHONE = '201551007018'

/** First active platform support number in wa.me form (for "renew now"). */
function firstSupportPhone(platform: Record<string, any> | null): string {
  const list = Array.isArray(platform?.supportNumbers) ? platform!.supportNumbers : []
  for (const entry of list) {
    if (entry && entry.isActive !== false) {
      const phone = normalizeEgyptianMobile(String(entry.phone || ''))
      if (phone) return phone
    }
  }
  return DEFAULT_SUPPORT_PHONE
}

/**
 * Per-user UI preferences (subscription bar collapsed, help icons), saved on
 * the server so they follow the user to every device. Any signed-in staff
 * account of this clinic may read and change only its own preferences.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params
    const staff = await getCurrentClinicStaff(req, slug)
    if (!staff) return NextResponse.json({ error: 'سجّل الدخول الأول.' }, { status: 401, headers: NO_STORE })
    const userId = uiPrefsUserId(staff.clinicId, staff.user.role, staff.accountKey)
    const [prefs, settings, platform] = await Promise.all([
      readUiPrefs(userId), readReferralSettings(), readDocument('platformSettings/main').catch(() => null),
    ])
    // Bonus days and reward VIP are shown on the doctor's subscription bar only.
    const bonus = staff.user.role === 'doctor'
      ? await subscriptionBonusForClinic(staff.clinicId, staff.clinic).catch(() => ({ bonusItems: [], vip: null }))
      : { bonusItems: [], vip: null }
    return NextResponse.json({
      success: true, prefs, settings: publicReferralSettings(settings),
      supportPhone: firstSupportPhone(platform), ...bonus,
    }, { headers: NO_STORE })
  } catch (error) {
    return apiFailure(error)
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    assertSameOrigin(req)
    const { slug } = await params
    const staff = await getCurrentClinicStaff(req, slug)
    if (!staff) return NextResponse.json({ error: 'سجّل الدخول الأول.' }, { status: 401, headers: NO_STORE })
    const body = await readJson(req, 1024) as Record<string, unknown>
    const patch: Partial<UserUiPrefs> = {}
    if (typeof body?.subscriptionBarCollapsed === 'boolean') patch.subscriptionBarCollapsed = body.subscriptionBarCollapsed
    if (typeof body?.showHelpIcons === 'boolean') patch.showHelpIcons = body.showHelpIcons
    if (!Object.keys(patch).length) {
      return NextResponse.json({ error: 'مفيش تغيير.', code: 'EMPTY_PATCH' }, { status: 400, headers: NO_STORE })
    }
    const userId = uiPrefsUserId(staff.clinicId, staff.user.role, staff.accountKey)
    const prefs = await writeUiPrefs(userId, staff.clinicId, patch)
    return NextResponse.json({ success: true, prefs }, { headers: NO_STORE })
  } catch (error) {
    return apiFailure(error)
  }
}
