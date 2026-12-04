'use client'

const CLINIC_PROFILE_TTL_MS = 15_000
const PUBLIC_PROFILE_TTL_MS = 30_000

const staffCache = new Map<string, { clinic: Record<string, any>; expiresAt: number }>()
const staffInFlight = new Map<string, Promise<Record<string, any>>>()

const publicCache = new Map<string, { clinic: Record<string, any>; expiresAt: number }>()
const publicInFlight = new Map<string, Promise<Record<string, any>>>()

export function primeClinicProfileCache(slug: string, clinic: Record<string, any>) {
  if (!slug || !clinic) return
  staffCache.set(slug, { clinic, expiresAt: Date.now() + CLINIC_PROFILE_TTL_MS })
}

export function invalidateClinicProfileCache(slug?: string) {
  if (!slug) {
    staffCache.clear()
    publicCache.clear()
    return
  }
  staffCache.delete(slug)
  publicCache.delete(slug)
}

export async function loadClinicProfile(
  slug: string,
  options?: { force?: boolean },
): Promise<Record<string, any>> {
  const now = Date.now()
  if (!options?.force) {
    const cached = staffCache.get(slug)
    if (cached && cached.expiresAt > now) return cached.clinic
    const pending = staffInFlight.get(slug)
    if (pending) return pending
  }

  const req = (async () => {
    const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/staff-profile`, {
      credentials: 'same-origin',
      cache: 'no-store',
    })
    const result = await res.json().catch(() => ({}))
    if (!res.ok || !result.clinic) {
      throw new Error(result.error || 'تعذر تحميل بيانات العيادة')
    }
    staffCache.set(slug, { clinic: result.clinic, expiresAt: Date.now() + CLINIC_PROFILE_TTL_MS })
    return result.clinic
  })()

  staffInFlight.set(slug, req)
  try {
    return await req
  } finally {
    staffInFlight.delete(slug)
  }
}

export function watchClinicProfile(
  slug: string,
  onChange: (clinic: Record<string, any>) => void | Promise<void>,
  onError: (error: unknown) => void = console.error,
  load = loadClinicProfile,
) {
  let cancelled = false
  let pending = false
  const update = async (force = false) => {
    if (pending) return
    pending = true
    try {
      const clinic = await load(slug, force ? { force: true } : undefined)
      if (!cancelled) await onChange(clinic)
    } catch (error) {
      if (!cancelled) onError(error)
    } finally {
      pending = false
    }
  }
  void update(false)
  const timer = window.setInterval(() => void update(true), 60000)
  return () => {
    cancelled = true
    window.clearInterval(timer)
  }
}

export async function loadPublicClinicProfile(
  slug: string,
  options?: { force?: boolean },
): Promise<Record<string, any>> {
  const now = Date.now()
  if (!options?.force) {
    const cached = publicCache.get(slug)
    if (cached && cached.expiresAt > now) return cached.clinic
    const pending = publicInFlight.get(slug)
    if (pending) return pending
  }

  const req = (async () => {
    const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/settings`, { cache: 'no-store' })
    const result = await res.json().catch(() => ({}))
    if (!res.ok || !result.clinic) {
      throw new Error(result.error || 'تعذر تحميل بيانات العيادة')
    }
    publicCache.set(slug, { clinic: result.clinic, expiresAt: Date.now() + PUBLIC_PROFILE_TTL_MS })
    return result.clinic
  })()

  publicInFlight.set(slug, req)
  try {
    return await req
  } finally {
    publicInFlight.delete(slug)
  }
}

export function watchPublicClinicProfile(
  slug: string,
  onChange: (clinic: Record<string, any>) => void | Promise<void>,
  onError: (error: unknown) => void = console.error,
) {
  return watchClinicProfile(slug, onChange, onError, loadPublicClinicProfile)
}
