import { NextRequest, NextResponse } from 'next/server'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { isCurrentClinicDoctor } from '@/lib/clinic-credential-policy'
import { authenticateOwnerRequest } from '@/lib/server/owner-access'
import { queryDocumentsByField, readDocument } from '@/lib/server/firebase-rest'
import { toStaffClinicProfile } from '@/lib/server/clinic-staff-profile'

export const dynamic = 'force-dynamic'


export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params
    if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(slug)) {
      return NextResponse.json({ error: 'رابط عيادة غير صالح' }, { status: 400 })
    }

    let clinic: Record<string, unknown> | null = null
    let clinicId = ''
    const staff = await getCurrentClinicStaff(req, slug)
    if (staff) {
      clinic = staff.clinic
      clinicId = staff.clinicId
    } else {
      const owner = await authenticateOwnerRequest(req).catch(() => null)
      if (!owner) return NextResponse.json({ error: 'يرجى تسجيل الدخول' }, { status: 401 })
      const found = (await queryDocumentsByField('clinics', 'slug', slug))[0]
      if (!found) {
        const tombstone = await readDocument(`slug_directory/${slug.toLowerCase()}`).catch(() => null)
        if (tombstone?.status === 'deleted') {
          return NextResponse.json({ error: 'تم حذف هذه العيادة نهائياً' }, { status: 410 })
        }
        return NextResponse.json({ error: 'العيادة غير موجودة' }, { status: 404 })
      }
      clinicId = String(found.id)
      clinic = found
    }

    if (clinic?.isDeleted === true || clinic?.status === 'deleted') {
      return NextResponse.json({ error: 'تم حذف هذه العيادة نهائياً' }, { status: 410 })
    }

    return NextResponse.json(
      {
        success: true,
        clinic: toStaffClinicProfile(clinic!, clinicId, staff ? staff.user.role : 'owner', staff?.user?.branchId, staff?.access),
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (err) {
    console.error('[staff-profile] Could not retrieve clinic profile:',
      err instanceof Error ? err.message : 'UNKNOWN')
    return NextResponse.json({ error: 'تعذر تحميل بيانات العيادة' }, { status: 503 })
  }
}
