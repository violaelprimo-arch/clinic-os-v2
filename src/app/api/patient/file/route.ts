import { NextRequest, NextResponse } from 'next/server'
import { verifySessionToken } from '@/lib/auth-crypto'
import { queryDocumentsByFields, readDocument } from '@/lib/server/firebase-rest'
import { getPhoneSearchVariants } from '@/lib/countryPhoneHelper'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'
import { getClinicMetaFromRoom } from '@/lib/server/queue-room-client'
import { normalizeSearchText } from '@/lib/clinic-erp'

const noStore = { 'Cache-Control': 'no-store' }

function byNewest(a: any, b: any) {
  return new Date(b.date || b.createdAt || 0).getTime() - new Date(a.date || a.createdAt || 0).getTime()
}

/**
 * The signed-in patient's own file: appointments/visits and released
 * prescriptions. Patient browsers have no Firestore access (rules allow clinic
 * staff only), so the portal reads through this route, scoped by the
 * HttpOnly patient_session cookie to one clinic and one patient.
 */
export async function GET(req: NextRequest) {
  const session = await verifySessionToken(req.cookies.get('patient_session')?.value || '')
  const p = session.valid ? session.payload : null
  if (!p || p.role !== 'patient' || !p.clinicId || !p.phone) {
    return NextResponse.json({ error: 'SESSION_REQUIRED' }, { status: 401, headers: noStore })
  }
  const slug = req.nextUrl.searchParams.get('slug')
  if (slug && p.slug && slug !== p.slug) {
    return NextResponse.json({ error: 'SESSION_REQUIRED' }, { status: 401, headers: noStore })
  }

  const clinicId = String(p.clinicId)
  const clinic = (await getClinicMetaFromRoom(clinicId).catch(() => null)) || (await readDocument(`clinics/${clinicId}`).catch(() => null))
  if (clinic && !isClinicFeatureEnabled(clinic, 'patientPortal')) {
    return NextResponse.json({ error: 'FEATURE_DISABLED' }, { status: 403, headers: noStore })
  }
  const phones = getPhoneSearchVariants(String(p.phone)).slice(0, 6)
  if (phones.length === 0) phones.push(String(p.phone))
  // Sessions opened with a patient code belong to one clinic patient file.
  // A phone can be shared by a family, so other members' visits stay out.
  const codeSession = Boolean(p.patientCode && p.patientId)
  const patientId = String(p.patientId || '')
  const normalizedName = normalizeSearchText(String(p.name || ''))

  try {
    const apptQueries = phones.map((phone) =>
      queryDocumentsByFields('appointments', { clinic_id: clinicId, phone }, 100).catch(() => []),
    )
    if (codeSession) {
      apptQueries.push(queryDocumentsByFields('appointments', { clinic_id: clinicId, patientId }, 100).catch(() => []))
    }
    const rxQueries = phones.map((phone) =>
      queryDocumentsByFields('prescriptions', { clinic_id: clinicId, patientPhone: phone }, 100).catch(() => []),
    )
    const [apptRows, rxRows] = await Promise.all([
      Promise.all(apptQueries).then((r) => r.flat()),
      Promise.all(rxQueries).then((r) => r.flat()),
    ])

    const appointments = [...new Map(apptRows.map((a: any) => [String(a.id), a])).values()]
      .filter((a: any) => (a.clinic_id || a.clinicId) === clinicId)
      .filter((a: any) => {
        if (!codeSession) return true
        if (a.patientId) return String(a.patientId) === patientId
        return normalizeSearchText(String(a.patientName || '')) === normalizedName
      })
      .sort(byNewest)

    const apptIds = new Set(appointments.map((a: any) => String(a.id)))
    const prescriptions = [...new Map(rxRows.map((r: any) => [String(r.id), r])).values()]
      .filter((r: any) => r.clinic_id === clinicId)
      .filter((r: any) => r.status === 'approved' || r.status === 'finalized' || !r.status)
      .filter((r: any) => {
        if (!codeSession) return true
        if (r.appointment_id) return apptIds.has(String(r.appointment_id))
        return normalizeSearchText(String(r.patientName || '')) === normalizedName
      })
      .sort(byNewest)

    return NextResponse.json(
      {
        success: true,
        patient: {
          name: String(p.name || ''),
          phone: String(p.phone || ''),
          patientCode: p.patientCode ? String(p.patientCode) : '',
          clinic_id: clinicId,
        },
        appointments,
        prescriptions,
      },
      { headers: noStore },
    )
  } catch (error: any) {
    console.error('Patient file load error:', error?.message || error)
    return NextResponse.json({ error: 'LOAD_FAILED' }, { status: 500, headers: noStore })
  }
}
