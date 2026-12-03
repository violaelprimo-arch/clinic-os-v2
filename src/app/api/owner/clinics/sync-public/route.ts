import { NextRequest, NextResponse } from 'next/server'
import { readDocument } from '@/lib/server/firebase-rest'
import { setClinicSlugInRoom, updateClinicMetaInRoom } from '@/lib/server/queue-room-client'
import { ApiError, apiFailure, readJson, requireOwner } from '@/lib/server/owner-access'

export const dynamic = 'force-dynamic'

/**
 * The public /api/clinic/[slug]/settings endpoint can resolve clinic metadata
 * from a Cloudflare queue room before Firestore. Owner edits made through the
 * Firebase browser SDK therefore need to refresh that same server snapshot.
 *
 * Never trust user-supplied clinic data: re-read the saved Firestore document
 * under a verified owner session before syncing it to the room.
 */
export async function POST(req: NextRequest) {
  try {
    await requireOwner(req)
    const body = await readJson(req, 4096) as { clinicId?: unknown }
    const clinicId = typeof body?.clinicId === 'string' ? body.clinicId.trim() : ''
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(clinicId)) {
      throw new ApiError(400, 'INVALID_CLINIC_ID', 'معرف العيادة غير صحيح.')
    }
    const clinic = await readDocument(`clinics/${clinicId}`)
    if (!clinic || clinic.id !== clinicId ||
        typeof clinic.slug !== 'string' || !/^[a-z0-9-]{1,63}$/.test(clinic.slug)) {
      throw new ApiError(404, 'CLINIC_NOT_FOUND', 'تعذر العثور على بيانات العيادة المحفوظة.')
    }
    await setClinicSlugInRoom(clinic.slug, clinicId)
    const result = await updateClinicMetaInRoom({ clinicId, clinic })
    if (!result?.ok) {
      throw new ApiError(503, 'PUBLIC_PROFILE_SYNC_UNAVAILABLE',
        'تم حفظ التعديل في Firebase، لكن معاينة صفحة المرضى لم تتحدث بعد.')
    }
    return NextResponse.json({
      success: true, clinicId, slug: clinic.slug,
      updatedAt: clinic.updatedAt || null,
    }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    return apiFailure(error)
  }
}
