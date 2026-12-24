import { NextRequest, NextResponse } from 'next/server'
import { ApiError, apiFailure, assertSameOrigin, readJson, requireOwner } from '@/lib/server/owner-access'
import {
  commitDocumentPatches, createDocument, listCollectionDocuments, queryDocumentsByField, readDocument, writeDocument,
} from '@/lib/server/firebase-rest'
import { updateClinicMetaInRoom } from '@/lib/server/queue-room-client'
import { scheduleBackgroundTask } from '@/lib/server/background-task'
import {
  clinicFeaturePatch, clinicOwnChoices, getOwnerFeature, isOwnerFeatureId, normalizeHiddenFeatures, planClinicPatch,
} from '@/lib/feature-registry'

export const dynamic = 'force-dynamic'
const NO_STORE = { 'Cache-Control': 'private, no-store' }
const SETTINGS = 'platformSettings/main'
type Doc = Record<string, any>

const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v)

/** The queue room keeps a copy of the clinic; owner changes must reach it too. */
async function refreshRooms(clinics: Doc[]) {
  for (let i = 0; i < clinics.length; i += 10) {
    await Promise.allSettled(clinics.slice(i, i + 10).map((clinic) =>
      updateClinicMetaInRoom({ clinicId: String(clinic.id), clinic, notifyChanged: true })))
  }
}

async function patchClinics(changes: { clinic: Doc; data: Doc }[]) {
  for (let i = 0; i < changes.length; i += 200) {
    await commitDocumentPatches(changes.slice(i, i + 200).map(({ clinic, data }) => ({ path: `clinics/${clinic.id}`, data })))
  }
  const merged = changes.map(({ clinic, data }) => ({ ...clinic, ...data }))
  if (merged.length === 1) await refreshRooms(merged)
  else if (merged.length) scheduleBackgroundTask(() => refreshRooms(merged), 'owner-features-rooms')
}

/** The WhatsApp module keeps a second copy of the owner's policy. */
async function syncWhatsAppPolicy(clinicId: string, policy: unknown) {
  if (!policy) return
  const path = `clinic_whatsapp_configs/${clinicId}`
  const config = await readDocument(path).catch(() => null)
  if (!config || JSON.stringify(config.ownerPolicy) === JSON.stringify(policy)) return
  await writeDocument(path, { ownerPolicy: policy, updatedAt: new Date().toISOString() }, true)
}

async function loadClinic(clinicId: unknown) {
  if (!isId(clinicId)) throw new ApiError(400, 'INVALID_CLINIC', 'العيادة غير صالحة.')
  const clinic = await readDocument(`clinics/${clinicId}`)
  if (!clinic) throw new ApiError(404, 'CLINIC_NOT_FOUND', 'العيادة غير موجودة.')
  return { ...clinic, id: clinicId } as Doc
}

async function audit(action: string, clinicId: string, owner: { email?: string }, details: Doc) {
  await createDocument('audit_logs', {
    action, clinicId, actorName: owner.email || 'owner', actorRole: 'owner', details, timestamp: new Date().toISOString(),
  }).catch(() => null)
}

export async function GET(request: NextRequest) {
  try {
    await requireOwner(request)
    const settings = await readDocument(SETTINGS)
    return NextResponse.json(
      { success: true, hiddenFeatures: normalizeHiddenFeatures(settings?.hiddenFeatures) },
      { headers: NO_STORE },
    )
  } catch (error) {
    return apiFailure(error)
  }
}

/**
 * scope "platform": show or hide one feature for every clinic.
 * scope "clinic":   set features for one clinic, or `reset` it to its plan.
 * scope "plan":     after a plan is edited, bring its clinics up to date while
 *                   keeping what each clinic was given on its own. With
 *                   `reset`, its clinics lose those own choices as well.
 * scope "sync":     after the editor saves a clinic, copy the platform list to
 *                   it and refresh its live copy.
 */
export async function PUT(request: NextRequest) {
  try {
    assertSameOrigin(request)
    const owner = await requireOwner(request)
    const body = (await readJson(request, 16384)) as Doc
    const now = new Date().toISOString()

    if (body?.scope === 'platform') {
      if (!isOwnerFeatureId(body.feature) || typeof body.enabled !== 'boolean') {
        throw new ApiError(400, 'INVALID_FEATURE', 'الميزة غير معروفة.')
      }
      const settings = await readDocument(SETTINGS)
      const current = normalizeHiddenFeatures(settings?.hiddenFeatures)
      const hiddenFeatures = body.enabled
        ? current.filter((id) => id !== body.feature)
        : normalizeHiddenFeatures([...current, body.feature])
      await writeDocument(SETTINGS, { hiddenFeatures, updatedAt: now, updatedBy: owner.email }, true)
      const clinics = await listCollectionDocuments('clinics', 10000)
      await patchClinics(clinics.map((clinic) => ({ clinic, data: { platformHiddenFeatures: hiddenFeatures } })))
      await audit('PLATFORM_FEATURE_CHANGED', 'platform', owner, { feature: body.feature, enabled: body.enabled, clinics: clinics.length })
      return NextResponse.json({ success: true, hiddenFeatures, clinics: clinics.length }, { headers: NO_STORE })
    }

    if (body?.scope === 'clinic') {
      const clinic = await loadClinic(body.clinicId)
      let data: Doc
      if (body.reset === true) {
        const plans = clinic.packageName ? await queryDocumentsByField('packages', 'name', String(clinic.packageName), 1) : []
        if (!plans[0]) throw new ApiError(404, 'PLAN_NOT_FOUND', 'باقة العيادة غير موجودة، اختار لها باقة الأول.')
        data = planClinicPatch(clinic, plans[0])
      } else {
        const changes = Object.fromEntries(Object.entries((body.features || {}) as Doc)
          .filter(([id, on]) => getOwnerFeature(id) && typeof on === 'boolean')) as Record<string, boolean>
        if (!Object.keys(changes).length) throw new ApiError(400, 'INVALID_FEATURE', 'الميزة غير معروفة.')
        data = clinicFeaturePatch(clinic, changes)
      }
      data.updatedAt = now
      await patchClinics([{ clinic, data }])
      await syncWhatsAppPolicy(clinic.id, data.whatsappPolicy)
      await audit('CLINIC_FEATURES_CHANGED', clinic.id, owner, body.reset === true ? { reset: true } : { features: body.features })
      return NextResponse.json({ success: true, clinic: data }, { headers: NO_STORE })
    }

    if (body?.scope === 'plan') {
      if (!isId(body.packageId)) throw new ApiError(400, 'INVALID_PLAN', 'الباقة غير صالحة.')
      const plan = await readDocument(`packages/${body.packageId}`)
      if (!plan) throw new ApiError(404, 'PLAN_NOT_FOUND', 'الباقة غير موجودة.')
      const previous = body.previous && typeof body.previous === 'object' ? (body.previous as Doc) : plan
      const names = [...new Set([String(previous.name || ''), String(plan.name || '')])].filter(Boolean)
      const found = (await Promise.all(names.map((name) => queryDocumentsByField('clinics', 'packageName', name, 2000)))).flat()
      const clinics = [...new Map(found.map((c) => [String(c.id), c])).values()]
      const changes = clinics.map((clinic) => ({
        clinic,
        data: {
          ...planClinicPatch(clinic, plan, body.reset === true ? {} : clinicOwnChoices(clinic, previous)),
          packageName: plan.name,
          aiResponsesLimit: Number(plan.aiResponsesLimit) || 100,
          updatedAt: now,
        } as Doc,
      }))
      await patchClinics(changes)
      scheduleBackgroundTask(async () => {
        for (const { clinic, data } of changes) await syncWhatsAppPolicy(String(clinic.id), data.whatsappPolicy).catch(() => null)
      }, 'owner-plan-whatsapp')
      if (body.reset === true) await audit('PLAN_APPLIED_TO_CLINICS', 'platform', owner, { plan: plan.name, clinics: clinics.length })
      return NextResponse.json({ success: true, clinics: clinics.length }, { headers: NO_STORE })
    }

    if (body?.scope === 'sync') {
      const [clinic, settings] = await Promise.all([loadClinic(body.clinicId), readDocument(SETTINGS)])
      await patchClinics([{ clinic, data: { platformHiddenFeatures: normalizeHiddenFeatures(settings?.hiddenFeatures) } }])
      await syncWhatsAppPolicy(clinic.id, clinic.whatsappPolicy)
      return NextResponse.json({ success: true }, { headers: NO_STORE })
    }

    throw new ApiError(400, 'INVALID_SCOPE', 'طلب غير صالح.')
  } catch (error) {
    return apiFailure(error)
  }
}
