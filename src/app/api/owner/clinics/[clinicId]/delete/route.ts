import { NextRequest, NextResponse } from 'next/server'
import { authenticateOwnerRequest, assertSameOrigin } from '@/lib/server/owner-access'
import {
  readDocument,
  writeDocument,
  deleteDocument,
  queryAllDocumentsByField,
  googleAccessToken,
  getFirebaseServerCredentials,
} from '@/lib/server/firebase-rest'
import { updateClinicMetaInRoom } from '@/lib/server/queue-room-client'
import {
  inventoryClinicForDeletion,
  executeClinicDeletion,
  type ClinicDeletionAdapter,
} from '@/lib/server/clinic-deletion'

export const dynamic = 'force-dynamic'

function buildFirestoreDeletionAdapter(): ClinicDeletionAdapter {
  return {
    readDoc: (path) => readDocument(path),
    writeDoc: (path, data, merge = true) => writeDocument(path, data, merge),
    deleteDoc: (path) => deleteDocument(path),
    queryByField: (collection, field, value, limit = 1000) =>
      queryAllDocumentsByField(collection, field, value, limit),
    deleteStorageObject: async (objectPath: string) => {
      try {
        const token = await googleAccessToken('storage')
        const { project } = getFirebaseServerCredentials()
        const bucket =
          process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || `${project}.appspot.com`
        const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectPath)}`
        const res = await fetch(url, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        })
        return res.ok || res.status === 404
      } catch {
        return false
      }
    },
    invalidateCache: async (clinicId: string) => {
      await updateClinicMetaInRoom({
        clinicId,
        clinic: {
          isActive: false,
          isDeleted: true,
          status: 'deleted',
          deletedAt: new Date().toISOString(),
        },
      }).catch(() => {})
    },
  }
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ clinicId: string }> },
) {
  try {
    const owner = await authenticateOwnerRequest(req)
    if (!owner) {
      return NextResponse.json({ error: 'غير مصرح — للمالك فقط' }, { status: 401 })
    }
    const { clinicId } = await params
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(clinicId)) {
      return NextResponse.json({ error: 'معرف العيادة غير صالح' }, { status: 400 })
    }

    const jobId = req.nextUrl.searchParams.get('jobId')
    if (jobId) {
      const job = await readDocument(`clinic_deletion_jobs/${jobId}`)
      if (!job) return NextResponse.json({ error: 'المهمة غير موجودة' }, { status: 404 })
      return NextResponse.json({ success: true, job })
    }

    const adapter = buildFirestoreDeletionAdapter()
    const inventory = await inventoryClinicForDeletion(adapter, clinicId, owner.email)
    return NextResponse.json(
      { success: true, inventory },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'UNKNOWN'
    if (msg === 'CLINIC_NOT_FOUND') {
      return NextResponse.json({ error: 'العيادة غير موجودة' }, { status: 404 })
    }
    return NextResponse.json({ error: 'تعذر جرد بيانات العيادة قبل الحذف' }, { status: 500 })
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ clinicId: string }> },
) {
  try {
    assertSameOrigin(req)
    const owner = await authenticateOwnerRequest(req)
    if (!owner) {
      return NextResponse.json({ error: 'غير مصرح — للمالك فقط' }, { status: 401 })
    }
    const { clinicId } = await params
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(clinicId)) {
      return NextResponse.json({ error: 'معرف العيادة غير صالح' }, { status: 400 })
    }

    const body = await req.json().catch(() => ({}))
    const adapter = buildFirestoreDeletionAdapter()
    const job = await executeClinicDeletion(adapter, {
      clinicId,
      ownerEmail: owner.email,
      confirmSlug: String(body.confirmSlug || ''),
      confirmationToken: String(body.confirmationToken || ''),
      backupVerified: body.backupVerified === true,
      retentionAcknowledged: body.retentionAcknowledged === true,
      backupRef: typeof body.backupRef === 'string' ? body.backupRef : undefined,
      jobId: typeof body.jobId === 'string' ? body.jobId : undefined,
    })

    return NextResponse.json({ success: job.verified && job.status === 'completed', job })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'UNKNOWN'
    const clientErrors = new Set([
      'BACKUP_VERIFICATION_REQUIRED',
      'RETENTION_ACKNOWLEDGEMENT_REQUIRED',
      'CONFIRM_SLUG_MISMATCH',
      'INVALID_TOKEN_FORMAT',
      'INVALID_TOKEN_SIGNATURE',
      'CLINIC_MISMATCH',
      'OWNER_MISMATCH',
      'TOKEN_EXPIRED',
      'CLINIC_NOT_FOUND',
    ])
    const status = msg === 'CLINIC_NOT_FOUND' ? 404 : clientErrors.has(msg) ? 400 : 500
    return NextResponse.json({ error: msg }, { status })
  }
}
