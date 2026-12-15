import { NextRequest, NextResponse } from 'next/server'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { sameOriginMutation } from '@/lib/server/push-access'
import { buildPrescriptionDraftScope } from '@/lib/prescription-draft'
import { deleteDocument, readDocument, writeDocument } from '@/lib/server/firebase-rest'
import { withIdempotency } from '@/lib/server/idempotency'

export const dynamic = 'force-dynamic'

const noStore = {
  'Cache-Control': 'private, no-store, no-cache, must-revalidate',
}

function getScopeFromSearchParams(
  req: NextRequest,
  clinicId: string,
  slug: string,
  doctorIdentifier: string,
) {
  const sp = req.nextUrl.searchParams
  return buildPrescriptionDraftScope({
    clinicId,
    slug,
    branchId: sp.get('branchId'),
    doctorIdentifier,
    patientId: sp.get('patientId'),
    patientPhone: sp.get('patientPhone'),
    appointmentId: sp.get('appointmentId'),
  })
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params
  const staff = await getCurrentClinicStaff(req, slug)
  if (!staff) {
    return NextResponse.json({ error: 'STAFF_SESSION_REQUIRED' }, { status: 401, headers: noStore })
  }
  if (staff.user.role !== 'doctor') {
    return NextResponse.json({ error: 'DOCTOR_ROLE_REQUIRED' }, { status: 403, headers: noStore })
  }

  const doctorIdentifier = String(staff.user.email || staff.user.username || staff.user.name || 'doctor')
  const scope = getScopeFromSearchParams(req, staff.clinicId, slug, doctorIdentifier)
  const existing = await readDocument(`clinic_prescription_drafts/${scope.docId}`).catch(() => null)

  if (!existing || String(existing.clinicId || '') !== staff.clinicId) {
    return NextResponse.json(
      { success: true, scopeKey: scope.scopeKey, draft: null, updatedAt: null },
      { headers: noStore },
    )
  }

  return NextResponse.json(
    {
      success: true,
      scopeKey: scope.scopeKey,
      draft: existing.payload || null,
      updatedAt: existing.updatedAt || null,
    },
    { headers: noStore },
  )
}

async function handlePUT(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  if (!sameOriginMutation(req)) {
    return NextResponse.json({ error: 'INVALID_ORIGIN' }, { status: 403, headers: noStore })
  }
  const { slug } = await params
  const staff = await getCurrentClinicStaff(req, slug)
  if (!staff) {
    return NextResponse.json({ error: 'STAFF_SESSION_REQUIRED' }, { status: 401, headers: noStore })
  }
  if (staff.user.role !== 'doctor') {
    return NextResponse.json({ error: 'DOCTOR_ROLE_REQUIRED' }, { status: 403, headers: noStore })
  }

  const body = await req.json().catch(() => ({}))
  const doctorIdentifier = String(staff.user.email || staff.user.username || staff.user.name || 'doctor')
  const scope = buildPrescriptionDraftScope({
    clinicId: staff.clinicId,
    slug,
    branchId: body.branchId,
    doctorIdentifier,
    patientId: body.patientId,
    patientPhone: body.patientPhone,
    appointmentId: body.appointmentId,
  })

  if (!body.payload || typeof body.payload !== 'object') {
    return NextResponse.json({ error: 'DRAFT_PAYLOAD_REQUIRED' }, { status: 400, headers: noStore })
  }

  const nowIso = new Date().toISOString()
  await writeDocument(
    `clinic_prescription_drafts/${scope.docId}`,
    {
      clinicId: staff.clinicId,
      slug,
      scopeKey: scope.scopeKey,
      branchId: scope.branchPart,
      patientPart: scope.patientPart,
      appointmentPart: scope.appointmentPart,
      updatedBy: doctorIdentifier,
      updatedAt: nowIso,
      payload: body.payload,
    },
    false,
  )

  return NextResponse.json(
    { success: true, scopeKey: scope.scopeKey, updatedAt: nowIso },
    { headers: noStore },
  )
}

async function handleDELETE(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  if (!sameOriginMutation(req)) {
    return NextResponse.json({ error: 'INVALID_ORIGIN' }, { status: 403, headers: noStore })
  }
  const { slug } = await params
  const staff = await getCurrentClinicStaff(req, slug)
  if (!staff) {
    return NextResponse.json({ error: 'STAFF_SESSION_REQUIRED' }, { status: 401, headers: noStore })
  }
  if (staff.user.role !== 'doctor') {
    return NextResponse.json({ error: 'DOCTOR_ROLE_REQUIRED' }, { status: 403, headers: noStore })
  }

  const doctorIdentifier = String(staff.user.email || staff.user.username || staff.user.name || 'doctor')
  const scope = getScopeFromSearchParams(req, staff.clinicId, slug, doctorIdentifier)
  const existing = await readDocument(`clinic_prescription_drafts/${scope.docId}`).catch(() => null)
  if (existing && String(existing.clinicId || '') === staff.clinicId) {
    await deleteDocument(`clinic_prescription_drafts/${scope.docId}`).catch(() => null)
  }

  return NextResponse.json({ success: true, scopeKey: scope.scopeKey }, { headers: noStore })
}

export const PUT = withIdempotency('prescriptions/drafts:PUT', handlePUT)

export const DELETE = withIdempotency('prescriptions/drafts:DELETE', handleDELETE)
