'use client'

type ClinicProfile = Record<string, any>
type ProfileLoader = (slug: string, options?: { force?: boolean }) => Promise<ClinicProfile>
type ProfileSubscriber = {
  onChange: (clinic: ClinicProfile) => void | Promise<void>
  onError: (error: unknown) => void
}
type ProfileWatch = {
  listeners: Set<ProfileSubscriber>
  lastValue: ClinicProfile | null
  refresh: () => void
  dispose: () => void
}

// Pool subscribers per {loader, slug} while at least one component is mounted.
// Staff and public loaders never share a cache, and profiles are never written
// into localStorage or cached past the final unsubscribe.
const profileWatches = new Map<ProfileLoader, Map<string, ProfileWatch>>()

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
  onChange: (clinic: ClinicProfile) => void | Promise<void>,
  onError: (error: unknown) => void = console.error,
  load: ProfileLoader = loadClinicProfile,
) {
  const listener: ProfileSubscriber = { onChange, onError }
  let watches = profileWatches.get(load)
  if (!watches) {
    watches = new Map<string, ProfileWatch>()
    profileWatches.set(load, watches)
  }

  let watch = watches.get(slug)
  if (!watch) {
    const subscribers = new Set<ProfileSubscriber>()
    let closed = false
    let pending = false
    let lastUpdated = 0
    const session: ProfileWatch = {
      listeners: subscribers,
      lastValue: null,
      refresh: () => {
        // Avoid network churn and wake-ups on hidden/offline browser tabs.
        if (closed || pending || document.visibilityState === 'hidden' || !navigator.onLine) return
        pending = true
        void load(slug, session.lastValue ? { force: true } : undefined).then((clinic) => {
          if (closed) return
          session.lastValue = clinic
          lastUpdated = Date.now()
          for (const subscriber of subscribers) {
            void Promise.resolve().then(() => {
              if (subscribers.has(subscriber)) return subscriber.onChange(clinic)
            }).catch((error) => subscriber.onError(error))
          }
        }).catch((error) => {
          if (closed) return
          for (const subscriber of subscribers) subscriber.onError(error)
        }).finally(() => { pending = false })
      },
      dispose: () => {},
    }

    const onResume = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastUpdated > 10_000) session.refresh()
    }
    const onOnline = () => session.refresh()
    const timer = window.setInterval(session.refresh, 60_000)
    document.addEventListener('visibilitychange', onResume)
    window.addEventListener('online', onOnline)
    session.dispose = () => {
      closed = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onResume)
      window.removeEventListener('online', onOnline)
      subscribers.clear()
      session.lastValue = null
    }
    watches.set(slug, session)
    watch = session
    // Start only once, after this subscription has joined the pool below.
  }

  const activeWatch = watch
  const firstSubscriber = activeWatch.listeners.size === 0 && activeWatch.lastValue === null
  activeWatch.listeners.add(listener)
  if (activeWatch.lastValue) {
    void Promise.resolve().then(() => {
      if (activeWatch.listeners.has(listener) && activeWatch.lastValue) {
        return listener.onChange(activeWatch.lastValue)
      }
    }).catch(onError)
  } else if (firstSubscriber) {
    activeWatch.refresh()
  }

  return () => {
    activeWatch.listeners.delete(listener)
    if (activeWatch.listeners.size === 0) {
      activeWatch.dispose()
      watches.delete(slug)
      if (watches.size === 0) profileWatches.delete(load)
    }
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
  onChange: (clinic: ClinicProfile) => void | Promise<void>,
  onError: (error: unknown) => void = console.error,
) {
  return watchClinicProfile(slug, onChange, onError, loadPublicClinicProfile)
}
