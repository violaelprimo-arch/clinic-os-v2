/**
 * Asks the service worker to store every staff screen of this clinic (and the
 * data most screens start from) while the internet works, so any screen can
 * open later without internet, not only the ones already visited.
 * Runs at most every 6 hours, and again after each new deploy.
 */

const ADMIN_PAGES = [
  '', '/booking', '/doctor', '/patients', '/patients/offline-template', '/prescriptions',
  '/drugs', '/lab', '/inventory', '/expenses', '/finance', '/analytics', '/accounts',
  '/branches', '/settings', '/whatsapp', '/ai-training',
]
const LAB_PAGES = [
  '', '/orders', '/samples', '/patients', '/tests', '/radiology', '/inventory', '/finance',
  '/accounts', '/settings', '/whatsapp', '/tv',
]
const DATA_PATHS = [
  '/staff-profile', '/branches', '/settings', '/lab', '/lab?historyOnly=1', '/inventory',
  '/patients/search?limit=300',
]
const EVERY_MS = 6 * 60 * 60 * 1000
const VERSION = process.env.NEXT_PUBLIC_APP_VERSION || 'dev'

export function offlinePageList(slug: string, area: 'admin' | 'lab'): string[] {
  const base = `/clinic/${encodeURIComponent(slug)}`
  const pages = area === 'lab'
    ? LAB_PAGES.map((p) => `${base}/lab${p}`)
    : ADMIN_PAGES.map((p) => `${base}/admin${p}`)
  return [...pages, `${base}/tv`]
}

export function offlineDataList(slug: string): string[] {
  const base = `/api/clinic/${encodeURIComponent(slug)}`
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())
  return [...DATA_PATHS.map((p) => base + p), `${base}/appointments/day?date=${encodeURIComponent(today)}`]
}

export async function warmOfflineCache(slug: string, area: 'admin' | 'lab', force = false): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !slug) return
  if (navigator.onLine === false) return
  const key = `yalla_offline_warm_${slug}_${area}`
  try {
    const [version, at] = String(localStorage.getItem(key) || '').split('|')
    if (!force && version === VERSION && Date.now() - Number(at || 0) < EVERY_MS) return
  } catch { /* storage disabled: just run */ }

  const registration = await navigator.serviceWorker.ready
  const worker = registration.active
  if (!worker) return
  const result = await new Promise<{ ok?: boolean }>((resolve) => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => resolve({ ok: false }), 5 * 60 * 1000)
    channel.port1.onmessage = (event) => { clearTimeout(timer); resolve(event.data || {}) }
    worker.postMessage(
      { type: 'PRECACHE_STAFF', pages: offlinePageList(slug, area), data: offlineDataList(slug) },
      [channel.port2],
    )
  })
  if (result.ok) {
    try { localStorage.setItem(key, `${VERSION}|${Date.now()}`) } catch { /* ignore */ }
  }
}

export function clearOfflineWarmMarks() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i)
      if (k && k.startsWith('yalla_offline_warm_')) localStorage.removeItem(k)
    }
  } catch { /* ignore */ }
}
