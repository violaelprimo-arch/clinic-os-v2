import { NextRequest, NextResponse } from 'next/server'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { apiFailure, assertSameOrigin, readJson } from '@/lib/server/owner-access'
import { queryDocumentsByField, readDocument, writeDocument } from '@/lib/server/firebase-rest'
import { uiPrefsUserId } from '@/lib/server/referral-store'
import { applyTourAction, isTourAction, type TourRecord } from '@/lib/onboarding/tour-state'
import { TOUR_KEYS } from '@/lib/onboarding/tours'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'private, no-store' }

/** Tour progress per user (server-side, so it follows the user across devices). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params
    const staff = await getCurrentClinicStaff(req, slug)
    if (!staff) return NextResponse.json({ error: 'سجّل الدخول الأول.' }, { status: 401, headers: NO_STORE })
    const userId = uiPrefsUserId(staff.clinicId, staff.user.role, staff.accountKey)
    const rows = await queryDocumentsByField('user_onboarding', 'user_id', userId, 50).catch(() => [])
    const tours: Record<string, TourRecord> = {}
    for (const r of rows as any[]) {
      if (TOUR_KEYS.has(String(r.tour_key))) {
        tours[String(r.tour_key)] = { status: r.status || null, skip_count: Number(r.skip_count) || 0, updated_at: r.updated_at }
      }
    }
    return NextResponse.json({ success: true, role: staff.user.role, tours }, { headers: NO_STORE })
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
    const body = (await readJson(req, 512)) as Record<string, unknown>
    const tourKey = String(body?.tourKey || '')
    if (!TOUR_KEYS.has(tourKey) || !isTourAction(body?.action)) {
      return NextResponse.json({ error: 'طلب غير صحيح.', code: 'INVALID_TOUR' }, { status: 400, headers: NO_STORE })
    }
    const userId = uiPrefsUserId(staff.clinicId, staff.user.role, staff.accountKey)
    const path = `user_onboarding/${userId}__${tourKey}`
    const prev = await readDocument(path).catch(() => null) as any
    const next = applyTourAction(prev ? { status: prev.status || null, skip_count: Number(prev.skip_count) || 0 } : null, body.action)
    await writeDocument(path, { user_id: userId, clinic_id: staff.clinicId, tour_key: tourKey, ...next })
    return NextResponse.json({ success: true, tour: next }, { headers: NO_STORE })
  } catch (error) {
    return apiFailure(error)
  }
}
