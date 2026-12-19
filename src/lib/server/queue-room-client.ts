if (typeof window !== 'undefined') {
  throw new Error('SERVER_ONLY_MODULE: queue-room-client cannot be imported in client-side bundles')
}

import { getQueueRoomNamespace } from './worker-env'
import { isFirestoreQuotaError } from './firebase-rest'
import type { QueueWatermark } from '../queueSync'

export interface StoredDaySnapshotLike {
  clinicId: string
  date: string
  clinic: Record<string, any> | null
  appointments: Array<Record<string, any>>
  queueWatermark: QueueWatermark
  revision: number
  serverTime: string
  source: 'do_sqlite' | 'firestore_hydrated' | 'mutation'
}

const REGISTRY_ROOM_NAME = '__slug_index__'

async function getStubByRoomName(roomName: string): Promise<DurableObjectStub | null> {
  const ns = await getQueueRoomNamespace()
  if (!ns) return null
  if (typeof ns.getByName === 'function') {
    return ns.getByName(roomName)
  }
  const id = ns.idFromName(roomName)
  return ns.get(id)
}

export async function getClinicRoomStub(clinicId: string): Promise<DurableObjectStub | null> {
  if (!clinicId) return null
  return getStubByRoomName(`clinic:${clinicId}`)
}

async function invokeRoomRpc<T>(
  roomName: string,
  action: string,
  params: Record<string, unknown>,
): Promise<T | null> {
  const stub = await getStubByRoomName(roomName)
  if (!stub) return null
  try {
    if (typeof stub[action] === 'function') {
      return (await stub[action](params)) as T
    }
    const res = await stub.fetch('https://queue-room.internal/rpc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, params }),
    })
    if (!res.ok) {
      const txt = await res.text().catch(() => '')
      if (txt.includes('FIRESTORE_QUOTA_EXHAUSTED')) {
        const err = new Error('FIRESTORE_QUOTA_EXHAUSTED') as Error & { status?: number }
        err.status = 429
        throw err
      }
      return null
    }
    return (await res.json()) as T
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      throw error
    }
    console.warn(`[queue-room-client] RPC ${action} failed for ${roomName}:`, error)
    return null
  }
}

const SLUG_CACHE_TTL_MS = 30_000
const META_CACHE_TTL_MS = 5_000
const isolateSlugCache = new Map<string, { clinicId: string; expiresAt: number }>()
const isolateMetaCache = new Map<string, { clinic: Record<string, any>; expiresAt: number }>()

export async function resolveClinicSlugFromRoom(slug: string): Promise<string | null> {
  const cached = isolateSlugCache.get(slug)
  if (cached && cached.expiresAt > Date.now()) return cached.clinicId
  const stub = await getStubByRoomName(REGISTRY_ROOM_NAME)
  if (!stub) return null
  try {
    let clinicId: string | null = null
    if (typeof stub.resolveClinicSlug === 'function') {
      clinicId = await stub.resolveClinicSlug(slug)
    } else {
      const res = await stub.fetch('https://queue-room.internal/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'resolveClinicSlug', params: { slug } }),
      })
      if (!res.ok) return null
      const data = (await res.json()) as { clinicId?: string | null }
      clinicId = data.clinicId || null
    }
    if (clinicId) {
      isolateSlugCache.set(slug, { clinicId, expiresAt: Date.now() + SLUG_CACHE_TTL_MS })
    }
    return clinicId
  } catch {
    return null
  }
}

export async function setClinicSlugInRoom(slug: string, clinicId: string): Promise<void> {
  isolateSlugCache.set(slug, { clinicId, expiresAt: Date.now() + SLUG_CACHE_TTL_MS })
  const stub = await getStubByRoomName(REGISTRY_ROOM_NAME)
  if (!stub) return
  try {
    if (typeof stub.setClinicSlugMapping === 'function') {
      await stub.setClinicSlugMapping(slug, clinicId)
      return
    }
    await stub.fetch('https://queue-room.internal/rpc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'setClinicSlugMapping', params: { slug, clinicId } }),
    })
  } catch {}
}

export async function getClinicMetaFromRoom(
  clinicId: string,
  forceRefresh = false,
  maxAgeMs?: number,
): Promise<Record<string, any> | null> {
  if (!forceRefresh) {
    const cached = isolateMetaCache.get(clinicId)
    if (cached && cached.expiresAt > Date.now()) return cached.clinic
  }
  const result = await invokeRoomRpc<Record<string, any> | { clinic?: Record<string, any> | null } | null>(
    `clinic:${clinicId}`,
    'getClinicMeta',
    {
      clinicId,
      forceRefresh,
      ...(typeof maxAgeMs === 'number' && Number.isFinite(maxAgeMs) ? { maxAgeMs } : {}),
    },
  )
  if (!result) return null
  const clinic = 'clinic' in result && Object.keys(result).length === 1
    ? (result.clinic || null)
    : (result as Record<string, any>)
  if (clinic) {
    isolateMetaCache.set(clinicId, { clinic, expiresAt: Date.now() + META_CACHE_TTL_MS })
  }
  return clinic
}

export async function getOrHydrateDayFromRoom(
  clinicId: string,
  date: string,
  forceRehydrate = false,
): Promise<StoredDaySnapshotLike | null> {
  return invokeRoomRpc<StoredDaySnapshotLike>(`clinic:${clinicId}`, 'getOrHydrateDay', {
    clinicId,
    date,
    forceRehydrate,
  })
}

export async function getCachedDayFromRoomIfWarm(
  clinicId: string,
  date: string,
): Promise<StoredDaySnapshotLike | null> {
  return invokeRoomRpc<StoredDaySnapshotLike | null>(`clinic:${clinicId}`, 'getCachedDayIfWarm', {
    clinicId,
    date,
  })
}

export async function publishDaySnapshotToRoom(params: {
  clinicId: string
  date: string
  appointments: Array<Record<string, any>>
  clinic?: Record<string, any> | null
  commitIso?: string | null
  notifyChanged?: boolean
}): Promise<StoredDaySnapshotLike | null> {
  return invokeRoomRpc<StoredDaySnapshotLike>(
    `clinic:${params.clinicId}`,
    'publishDaySnapshot',
    params as unknown as Record<string, unknown>,
  )
}

export async function upsertAppointmentInRoom(params: {
  clinicId: string
  date?: string
  appointment: Record<string, any>
  clinic?: Record<string, any> | null
  commitIso?: string | null
  notifyChanged?: boolean
}): Promise<StoredDaySnapshotLike | null> {
  return invokeRoomRpc<StoredDaySnapshotLike>(
    `clinic:${params.clinicId}`,
    'upsertAppointment',
    params as unknown as Record<string, unknown>,
  )
}

export async function removeAppointmentFromRoom(params: {
  clinicId: string
  date: string
  appointmentId: string
  commitIso?: string | null
}): Promise<StoredDaySnapshotLike | null> {
  return invokeRoomRpc<StoredDaySnapshotLike>(
    `clinic:${params.clinicId}`,
    'removeAppointment',
    params as unknown as Record<string, unknown>,
  )
}

export async function updateClinicMetaInRoom(params: {
  clinicId: string
  clinic: Record<string, any>
  notifyChanged?: boolean
}): Promise<{ ok: boolean; closedRevokedCount: number } | null> {
  isolateMetaCache.delete(params.clinicId)
  if (typeof params.clinic?.slug === 'string') {
    isolateSlugCache.delete(params.clinic.slug)
  }
  return invokeRoomRpc<{ ok: boolean; closedRevokedCount: number }>(
    `clinic:${params.clinicId}`,
    'updateClinicMeta',
    params as unknown as Record<string, unknown>,
  )
}

export interface StoredLabDaySnapshotLike {
  clinicId: string
  date: string
  orders: Array<Record<string, any>>
  labWatermark: QueueWatermark
  labRevision: number
  serverTime: string
  source: 'do_sqlite' | 'firestore_hydrated' | 'mutation'
}

export async function getOrHydrateLabDayFromRoom(
  clinicId: string,
  date: string,
  forceRehydrate = false,
): Promise<StoredLabDaySnapshotLike | null> {
  return invokeRoomRpc<StoredLabDaySnapshotLike>(`clinic:${clinicId}`, 'getOrHydrateLabDay', {
    clinicId,
    date,
    forceRehydrate,
  })
}

export async function publishLabDaySnapshotToRoom(params: {
  clinicId: string
  date: string
  orders: Array<Record<string, any>>
  clinic?: Record<string, any> | null
  commitIso?: string | null
  notifyChanged?: boolean
}): Promise<StoredLabDaySnapshotLike | null> {
  return invokeRoomRpc<StoredLabDaySnapshotLike>(
    `clinic:${params.clinicId}`,
    'publishLabDaySnapshot',
    params as unknown as Record<string, unknown>,
  )
}

export async function upsertLabOrderInRoom(params: {
  clinicId: string
  date?: string
  order: Record<string, any>
  clinic?: Record<string, any> | null
  commitIso?: string | null
  notifyChanged?: boolean
}): Promise<StoredLabDaySnapshotLike | null> {
  return invokeRoomRpc<StoredLabDaySnapshotLike>(
    `clinic:${params.clinicId}`,
    'upsertLabOrder',
    params as unknown as Record<string, unknown>,
  )
}
