import { NextRequest, NextResponse } from 'next/server'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { queryAllDocumentsByField } from '@/lib/server/firebase-rest'
import { ApiError, apiFailure } from '@/lib/server/owner-access'
import { buildTrialReport, trialReportWindow } from '@/lib/trial-report'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'private, no-store' }

/** Doctor-only numbers for the "your trial result" card. Counts, no patient data. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { slug } = await params
    const staff = await getCurrentClinicStaff(req, slug)
    if (!staff) throw new ApiError(401, 'STAFF_SESSION_REQUIRED', 'سجّل الدخول الأول.')
    if (staff.user.role !== 'doctor') throw new ApiError(403, 'DOCTOR_ROLE_REQUIRED', 'التقرير متاح للطبيب فقط.')
    const range = trialReportWindow(staff.clinic)
    if (!range?.visible) return NextResponse.json({ success: true, report: null }, { headers: noStore })
    const [appointments, prescriptions] = await Promise.all([
      queryAllDocumentsByField('appointments', 'clinic_id', staff.clinicId),
      queryAllDocumentsByField('prescriptions', 'clinic_id', staff.clinicId),
    ])
    return NextResponse.json({ success: true, report: buildTrialReport(range, appointments, prescriptions) }, { headers: noStore })
  } catch (error) {
    return apiFailure(error)
  }
}
