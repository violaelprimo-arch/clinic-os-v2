import { NextRequest, NextResponse } from 'next/server'
import { ApiError, apiFailure, readJson, requireOwner } from '@/lib/server/owner-access'
import {
  commitDocumentPatches, createDocument, listCollectionDocuments, queryDocumentsByField, readDocument,
} from '@/lib/server/firebase-rest'
import { setClinicSlugInRoom, updateClinicMetaInRoom } from '@/lib/server/queue-room-client'
import { isSlugTaken, isValidClinicSlug, normalizeSlug, slugHistoryAfterChange } from '@/lib/clinic-slug'

export const dynamic = 'force-dynamic'

/**
 * Owner changes a clinic's web address. The old address is kept in
 * slug_directory as "moved", so printed QR codes and shared prescription links
 * still arrive. Staff sessions carry the address, so they sign in again.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ clinicId: string }> }) {
  try {
    const owner = await requireOwner(request)
    const { clinicId } = await params
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(clinicId)) throw new ApiError(400, 'INVALID_CLINIC', 'العيادة غير صالحة.')
    const body = (await readJson(request, 1024)) as Record<string, unknown>
    const slug = normalizeSlug(body?.slug)
    if (!isValidClinicSlug(slug)) {
      throw new ApiError(400, 'INVALID_SLUG', 'الرابط لازم يكون حروف إنجليزي صغيرة وأرقام وشرطة، ومش من روابط المنصة.')
    }
    const clinic = await readDocument(`clinics/${clinicId}`)
    if (!clinic || clinic.isDeleted === true || clinic.status === 'deleted') {
      throw new ApiError(404, 'CLINIC_NOT_FOUND', 'العيادة غير موجودة.')
    }
    const oldSlug = String(clinic.slug || '').trim()
    if (oldSlug === slug) return NextResponse.json({ success: true, slug, changed: false })

    const clinics = (await listCollectionDocuments('clinics', 5000)) as Record<string, unknown>[]
    // Links fall back to a clinic's document id, so another clinic's id is taken too.
    if (isSlugTaken(slug, clinics, clinicId) || clinics.some((c) => c.id === slug && c.id !== clinicId)) {
      throw new ApiError(409, 'SLUG_TAKEN', 'رابط العيادة مستخدم بالفعل، اختار رابط تاني.')
    }

    const now = new Date().toISOString()
    const previousSlugs = slugHistoryAfterChange(clinic, slug)
    const change = { slug, previousSlugs, updatedAt: now }

    // Old records keyed by the link instead of the clinic id would be lost with it.
    if (oldSlug && oldSlug !== clinicId) {
      const legacy = await Promise.all([
        queryDocumentsByField('branches', 'clinicId', oldSlug, 200).then((d) => d.map((x) => ({ path: `branches/${x.id}`, data: { clinicId } }))),
        queryDocumentsByField('branches', 'clinic_id', oldSlug, 200).then((d) => d.map((x) => ({ path: `branches/${x.id}`, data: { clinic_id: clinicId } }))),
        queryDocumentsByField('notifications', 'clinicId', oldSlug, 200).then((d) => d.map((x) => ({ path: `notifications/${x.id}`, data: { clinicId } }))),
      ])
      for (const patches of legacy) await commitDocumentPatches(patches)
    }

    // One commit: the clinic never moves without its redirects.
    await commitDocumentPatches([
      { path: `clinics/${clinicId}`, data: change },
      { path: `slug_directory/${slug}`, data: { clinicId, slug, status: 'active', updatedAt: now }, upsert: true },
      ...previousSlugs.filter(isValidClinicSlug).map((old) => ({
        path: `slug_directory/${old}`, data: { clinicId, slug, status: 'moved', updatedAt: now }, upsert: true,
      })),
    ])
    await Promise.allSettled([
      setClinicSlugInRoom(slug, clinicId),
      updateClinicMetaInRoom({ clinicId, clinic: { ...clinic, ...change, id: clinicId }, notifyChanged: true }),
    ])
    await createDocument('audit_logs', {
      action: 'CLINIC_LINK_CHANGED', clinicId, actorName: owner.email || 'owner', actorRole: 'owner',
      details: { from: oldSlug, to: slug }, timestamp: now,
    }).catch(() => null)
    return NextResponse.json({ success: true, slug, previousSlugs, changed: true })
  } catch (error) {
    return apiFailure(error)
  }
}
