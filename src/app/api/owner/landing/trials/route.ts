import { NextRequest, NextResponse } from 'next/server'
import { deleteDocument, queryDocuments, writeDocument } from '@/lib/server/firebase-rest'
import {
  ApiError,
  apiFailure,
  readJson,
  requireOwner,
} from '@/lib/server/owner-access'

const VALID_STATUSES = [
  'new',
  'reviewing',
  'approved',
  'rejected',
  'clinic_created',
  'contacted',
  'activated'
]

export async function GET(request: NextRequest) {
  try {
    await requireOwner(request)
    const requests = await queryDocuments('trial_requests')
    return NextResponse.json(
      { requests },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    return apiFailure(error)
  }
}

export async function PATCH(request: NextRequest) {
  try {
    await requireOwner(request)
    const data = await readJson(request)
    if (
      typeof data.id !== 'string' ||
      !/^[\w-]{1,100}$/.test(data.id)
    ) {
      throw new ApiError(400, 'INVALID_TRIAL', 'معرف الطلب غير صالح.')
    }

    const updates: Record<string, unknown> = {
      updatedAt: new Date().toISOString()
    }

    if (data.status) {
      if (!VALID_STATUSES.includes(data.status)) {
        throw new ApiError(400, 'INVALID_STATUS', 'حالة الطلب غير صالحة.')
      }
      updates.status = data.status
    }

    if (typeof data.internalNotes === 'string') {
      updates.internalNotes = data.internalNotes
    }

    if (typeof data.rejectionReason === 'string') {
      updates.rejectionReason = data.rejectionReason
    }

    if (typeof data.createdClinicId === 'string') {
      updates.createdClinicId = data.createdClinicId
    }

    if (typeof data.createdClinicSlug === 'string') {
      updates.createdClinicSlug = data.createdClinicSlug
    }

    await writeDocument(
      'trial_requests/' + data.id,
      updates,
      true,
    )

    return NextResponse.json({ success: true, updates })
  } catch (error) {
    return apiFailure(error)
  }
}

/**
 * Delete join requests (owner only). Body: { ids: string[] } (max 100).
 * Removes the trial_requests documents only; a clinic created from a request is not affected.
 */
export async function DELETE(request: NextRequest) {
  try {
    await requireOwner(request)
    const data = await readJson(request)
    const ids: unknown[] = Array.isArray(data.ids) ? data.ids : typeof data.id === 'string' ? [data.id] : []
    if (
      ids.length === 0 ||
      ids.length > 100 ||
      !ids.every((id) => typeof id === 'string' && /^[\w-]{1,100}$/.test(id))
    ) {
      throw new ApiError(400, 'INVALID_TRIAL', 'معرف الطلب غير صالح.')
    }

    const deleted: string[] = []
    const failed: string[] = []
    for (const id of new Set(ids as string[])) {
      try {
        await deleteDocument(`trial_requests/${id}`)
        deleted.push(id)
      } catch (error) {
        console.error('[owner/trials] delete failed', id, error)
        failed.push(id)
      }
    }

    return NextResponse.json({ ok: failed.length === 0, deleted, failed })
  } catch (error) {
    return apiFailure(error)
  }
}
