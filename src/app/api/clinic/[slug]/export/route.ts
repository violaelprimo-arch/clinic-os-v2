import { NextRequest, NextResponse } from 'next/server'
import { buildClinicExport } from '@/lib/clinic-export'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { auditClinicDeletion as auditClinicAction } from '@/lib/server/clinic-data-reset-sync'
import { queryAllDocumentsByField } from '@/lib/server/firebase-rest'
import { ApiError, apiFailure } from '@/lib/server/owner-access'

export const dynamic = 'force-dynamic'

/** Both spellings of the clinic id exist in older records. */
async function clinicRows(collection: string, clinicId: string) {
  const sets = await Promise.all([
    queryAllDocumentsByField(collection, 'clinic_id', clinicId),
    queryAllDocumentsByField(collection, 'clinicId', clinicId),
  ])
  return [...new Map(sets.flat().map((d) => [d.id, d])).values()]
}

/**
 * Every patient file, visit and prescription of the signed-in doctor's own
 * clinic. Stays available when the subscription ends: the data is theirs.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params
    const staff = await getCurrentClinicStaff(req, slug)
    if (!staff) throw new ApiError(401, 'STAFF_SESSION_REQUIRED', 'سجّل الدخول الأول.')
    if (staff.user.role !== 'doctor') throw new ApiError(403, 'DOCTOR_ROLE_REQUIRED', 'تنزيل بيانات العيادة متاح للطبيب فقط.')
    const [files, visits, prescriptions] = await Promise.all([
      clinicRows('clinic_patients', staff.clinicId),
      clinicRows('appointments', staff.clinicId),
      clinicRows('prescriptions', staff.clinicId),
    ])
    const data = buildClinicExport({ files, visits, prescriptions })
    await auditClinicAction({
      clinicId: staff.clinicId,
      action: 'CLINIC_DATA_EXPORTED',
      actorName: String(staff.clinic?.doctorName || 'doctor'),
      actorRole: 'doctor',
      details: { patients: data.patients.length, visits: data.visits.length, prescriptions: data.prescriptions.length },
    })
    return NextResponse.json({ success: true, ...data }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    return apiFailure(error)
  }
}
