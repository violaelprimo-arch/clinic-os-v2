import { NextRequest, NextResponse } from 'next/server'
import { isClinicSuspended } from '@/lib/clinicAccessPolicy'
import { cleanImportRow, importPatientKey, IMPORT_BATCH_SIZE, type PatientImportRow } from '@/lib/patient-import'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { auditClinicDeletion as auditClinicAction } from '@/lib/server/clinic-data-reset-sync'
import { importClinicPatientsServer } from '@/lib/server/erp-store'
import { FirestoreQuotaError, queryDocumentsByFields } from '@/lib/server/firebase-rest'
import { ApiError, apiFailure, assertSameOrigin, readJson } from '@/lib/server/owner-access'
import { getPhoneSearchVariants, normalizePhoneDigits } from '@/lib/countryPhoneHelper'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }

async function requireDoctor(req: NextRequest, params: Promise<{ slug: string }>) {
  const { slug } = await params
  const staff = await getCurrentClinicStaff(req, slug)
  if (!staff) throw new ApiError(401, 'STAFF_SESSION_REQUIRED', 'سجّل الدخول الأول.')
  if (staff.user.role !== 'doctor') throw new ApiError(403, 'DOCTOR_ROLE_REQUIRED', 'الخطوة دي متاحة للطبيب فقط.')
  return staff
}

/** Notes and old file number that came with an imported patient. Doctor only. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const staff = await requireDoctor(req, params)
    const phone = String(req.nextUrl.searchParams.get('phone') || '').slice(0, 40)
    const name = String(req.nextUrl.searchParams.get('name') || '').slice(0, 120)
    const phones = [...new Set(getPhoneSearchVariants(phone).map((p) => normalizePhoneDigits(p).replace(/\D/g, '')))].slice(0, 4)
    const found = (await Promise.all(phones.map((normalizedPhone) =>
      queryDocumentsByFields('clinic_patients', { clinicId: staff.clinicId, normalizedPhone }, 50)))).flat()
    const key = importPatientKey(name, phone)
    const file = found.find((f: any) => !f.archived && f.importedAt && importPatientKey(f.name, f.phone) === key) as any
    return NextResponse.json({
      success: true,
      imported: file
        ? { notes: String(file.importedNotes || ''), previousFileNumber: String(file.previousFileNumber || ''), age: file.age || null, birthDate: file.birthDate || null }
        : null,
    }, { headers: noStore })
  } catch (error) {
    return apiFailure(error)
  }
}

/** Save one batch (up to 100 rows) of the clinic's old patient list. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    assertSameOrigin(req)
    const staff = await requireDoctor(req, params)
    if (isClinicSuspended(staff.clinic)) throw new ApiError(403, 'CLINIC_SUSPENDED', 'اشتراك العيادة متوقف. جدّد الاشتراك وبعدها انقل البيانات.')
    const body = await readJson(req, 512 * 1024) as { rows?: unknown }
    if (!Array.isArray(body?.rows) || !body.rows.length || body.rows.length > IMPORT_BATCH_SIZE) {
      throw new ApiError(400, 'INVALID_IMPORT', 'الملف مش مقروء. راجع الأعمدة وجرّب تاني.')
    }
    const rows: PatientImportRow[] = []
    let rejected = 0
    for (const raw of body.rows) {
      const clean = cleanImportRow((raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>)
      if ('row' in clean) rows.push(clean.row)
      else rejected++
    }
    const result = await importClinicPatientsServer(staff.clinicId, rows)
    await auditClinicAction({
      clinicId: staff.clinicId,
      action: 'PATIENTS_IMPORTED',
      actorName: String(staff.clinic?.doctorName || 'doctor'),
      actorRole: 'doctor',
      details: { ...result, rejected },
    })
    return NextResponse.json({ success: true, ...result, rejected }, { headers: noStore })
  } catch (error) {
    if (error instanceof FirestoreQuotaError || (error instanceof Error && error.message === 'IMPORT_BUSY')) {
      return NextResponse.json({ error: 'قاعدة البيانات مشغولة، جرّب تاني بعد شوية.', code: 'BUSY' }, { status: 503, headers: noStore })
    }
    return apiFailure(error)
  }
}
