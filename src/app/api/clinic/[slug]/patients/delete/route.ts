import { NextRequest, NextResponse } from 'next/server'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { sameOriginMutation } from '@/lib/server/push-access'
import { FirestoreQuotaError } from '@/lib/server/firebase-rest'
import { deleteAllPatientsServer, deletePatientRecordsServer } from '@/lib/server/clinic-data-reset'
import { auditClinicDeletion, refreshQueueAfterDeletion } from '@/lib/server/clinic-data-reset-sync'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

/**
 * Doctor-only permanent deletion of one patient (every record sharing the
 * phone) or of all patients of the signed-in doctor's clinic.
 * Body: { mode: 'one', phone } | { mode: 'all', confirm: true }
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  if (!sameOriginMutation(req)) {
    return NextResponse.json({ error: 'INVALID_ORIGIN' }, { status: 403, headers: noStore })
  }
  const { slug } = await params
  const staff = await getCurrentClinicStaff(req, slug)
  if (!staff) return NextResponse.json({ error: 'STAFF_SESSION_REQUIRED' }, { status: 401, headers: noStore })
  if (staff.user.role !== 'doctor') {
    return NextResponse.json({ error: 'DOCTOR_ROLE_REQUIRED' }, { status: 403, headers: noStore })
  }

  const body = await req.json().catch(() => ({}))
  const mode = body?.mode === 'all' ? 'all' : body?.mode === 'one' ? 'one' : ''
  try {
    if (mode === 'one') {
      const phone = typeof body?.phone === 'string' ? body.phone.trim().slice(0, 40) : ''
      if (!phone) return NextResponse.json({ error: 'PATIENT_PHONE_REQUIRED' }, { status: 400, headers: noStore })
      const result = await deletePatientRecordsServer({ clinicId: staff.clinicId, phone })
      await refreshQueueAfterDeletion(staff.clinicId, result)
      await auditClinicDeletion({
        clinicId: staff.clinicId,
        action: 'PATIENT_DELETED',
        actorName: String(staff.clinic?.doctorName || 'doctor'),
        actorRole: 'doctor',
        details: { phoneTail: phone.replace(/\D/g, '').slice(-3), deleted: result.deletedByCollection },
      })
      return NextResponse.json({ success: true, deleted: result.deletedByCollection, total: result.totalDeleted }, { headers: noStore })
    }
    if (mode === 'all' && body?.confirm === true) {
      const result = await deleteAllPatientsServer({ clinicId: staff.clinicId })
      await refreshQueueAfterDeletion(staff.clinicId, result)
      await auditClinicDeletion({
        clinicId: staff.clinicId,
        action: 'ALL_PATIENTS_DELETED',
        actorName: String(staff.clinic?.doctorName || 'doctor'),
        actorRole: 'doctor',
        details: { deleted: result.deletedByCollection },
      })
      return NextResponse.json({ success: true, deleted: result.deletedByCollection, total: result.totalDeleted }, { headers: noStore })
    }
    return NextResponse.json({ error: 'INVALID_DELETE_REQUEST' }, { status: 400, headers: noStore })
  } catch (err: any) {
    if (err?.message === 'PATIENT_NOT_FOUND') {
      return NextResponse.json({ error: 'PATIENT_NOT_FOUND' }, { status: 404, headers: noStore })
    }
    console.error('Patient delete error:', err?.message || err)
    const status = err instanceof FirestoreQuotaError ? 503 : 500
    return NextResponse.json({ error: status === 503 ? 'FIRESTORE_BUSY' : 'DELETE_FAILED' }, { status, headers: noStore })
  }
}
