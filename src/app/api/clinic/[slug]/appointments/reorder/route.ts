import { NextRequest, NextResponse } from 'next/server'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { sameOriginMutation } from '@/lib/server/push-access'
import { isFirestoreQuotaError, readDocument, writeDocument } from '@/lib/server/firebase-rest'
import { upsertAppointmentInRoom } from '@/lib/server/queue-room-client'
import { withIdempotency } from '@/lib/server/idempotency'

export const dynamic = 'force-dynamic'

const noStore = {
  'Cache-Control': 'private, no-store, no-cache, must-revalidate',
}

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/

/**
 * Saves a manual order for the waiting line (reception drag & drop).
 * Ticket numbers never change; each patient gets queueRank + a shared
 * queueRankedAt batch stamp that sortQueue() applies everywhere
 * (reception, doctor, TV, patient tracking and server "call next").
 */
async function handlePOST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    if (!sameOriginMutation(req)) {
      return NextResponse.json({ error: 'INVALID_ORIGIN' }, { status: 403, headers: noStore })
    }
    const { slug } = await params
    const staff = await getCurrentClinicStaff(req, slug)
    if (!staff) {
      return NextResponse.json({ error: 'STAFF_SESSION_REQUIRED' }, { status: 401, headers: noStore })
    }

    const body = await req.json().catch(() => ({}))
    const orderedIds: string[] = Array.isArray(body?.orderedIds) ? body.orderedIds.map(String) : []
    if (
      orderedIds.length < 2 ||
      orderedIds.length > 300 ||
      new Set(orderedIds).size !== orderedIds.length ||
      !orderedIds.every((id) => ID_RE.test(id))
    ) {
      return NextResponse.json({ error: 'INVALID_ORDER' }, { status: 400, headers: noStore })
    }

    const docs = await Promise.all(orderedIds.map((id) => readDocument(`appointments/${id}`).catch(() => null)))
    const assistantBranch =
      staff.user.role === 'assistant' && staff.user.branchId ? String(staff.user.branchId) : ''

    let date = ''
    let branch: string | null = null
    for (const doc of docs) {
      if (!doc || ![doc.clinic_id, doc.clinicId].includes(staff.clinicId)) {
        return NextResponse.json({ error: 'APPOINTMENT_NOT_IN_CLINIC' }, { status: 404, headers: noStore })
      }
      const docBranch = String(doc.branch_id || doc.branchId || '')
      if (assistantBranch && assistantBranch !== docBranch) {
        return NextResponse.json({ error: 'BRANCH_ACCESS_DENIED' }, { status: 403, headers: noStore })
      }
      if (String(doc.status || 'waiting') !== 'waiting' || doc.priorityNext) {
        return NextResponse.json({ error: 'ONLY_WAITING_PATIENTS_CAN_BE_REORDERED' }, { status: 409, headers: noStore })
      }
      const docDate = String(doc.date || '')
      if (!date) date = docDate
      if (branch === null) branch = docBranch
      if (docDate !== date || docBranch !== branch) {
        return NextResponse.json({ error: 'MIXED_DAY_OR_BRANCH' }, { status: 409, headers: noStore })
      }
    }

    const now = new Date().toISOString()
    const updated: Array<Record<string, any>> = []
    for (let i = 0; i < orderedIds.length; i++) {
      const id = orderedIds[i]
      const doc = docs[i] as Record<string, any>
      const patch = { queueRank: i, queueRankedAt: now, updatedAt: now }
      await writeDocument(`appointments/${id}`, patch, true)
      const merged = { ...doc, id, ...patch }
      await upsertAppointmentInRoom({
        clinicId: staff.clinicId,
        date,
        appointment: merged,
        clinic: staff.clinic,
        commitIso: now,
      }).catch(() => null)
      updated.push(merged)
    }

    return NextResponse.json({ success: true, serverTime: now, appointments: updated }, { headers: noStore })
  } catch (err) {
    const isQuota = isFirestoreQuotaError(err)
    console.error('[appointments/reorder] Failed:', isQuota ? 'QUOTA_EXHAUSTED' : err)
    return NextResponse.json(
      { error: isQuota ? 'FIRESTORE_QUOTA_EXHAUSTED' : 'REORDER_FAILED' },
      { status: isQuota ? 503 : 500, headers: noStore },
    )
  }
}

export const POST = withIdempotency('appointments/reorder:POST', handlePOST)
