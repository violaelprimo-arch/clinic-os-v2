/**
 * Offline outbox: clinic changes made while the internet is down are kept in
 * IndexedDB on this device and sent, in the order they were made, as soon as
 * the connection returns. Every entry carries an idempotency key, so a replay
 * of a request that had in fact reached the server is answered from the
 * server's stored result instead of being applied twice.
 */

export type OutboxStatus = 'pending' | 'auth' | 'failed'

export interface OutboxEntry {
  id: string
  createdAt: number
  url: string
  method: string
  headers: Record<string, string>
  body: string | null
  /** Clinic slug the change belongs to (from the URL). */
  slug: string
  kind: string
  labelAr: string
  labelEn: string
  status: OutboxStatus
  attempts: number
  lastError?: string
  lastAttemptAt?: number
}

export interface OutboxSyncedDetail {
  entry: OutboxEntry
  status: number
  data: unknown
}

const DB_NAME = 'yalla-offline'
const STORE = 'outbox'
const CHANGE_EVENT = 'yalla-outbox-change'
export const OUTBOX_SYNCED_EVENT = 'yalla-outbox-synced'
export const OUTBOX_REJECTED_EVENT = 'yalla-outbox-rejected'
const CHANNEL = 'yalla-outbox'
export const NETWORK_DOWN_EVENT = 'yalla-network-down'

/** Tell the sync manager a request could not leave the device. */
export function reportNetworkDown() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(NETWORK_DOWN_EVENT))
}

let dbPromise: Promise<IDBDatabase> | null = null
let channel: BroadcastChannel | null = null

function hasIndexedDb() {
  return typeof window !== 'undefined' && typeof indexedDB !== 'undefined'
}

function openDb(): Promise<IDBDatabase> {
  if (!hasIndexedDb()) return Promise.reject(new Error('INDEXEDDB_UNAVAILABLE'))
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: 'id' })
          store.createIndex('createdAt', 'createdAt')
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => { dbPromise = null; reject(req.error) }
    })
  }
  return dbPromise
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return openDb().then((db) => new Promise<T | undefined>((resolve, reject) => {
    const t = db.transaction(STORE, mode)
    const request = run(t.objectStore(STORE))
    t.oncomplete = () => resolve(request ? request.result : undefined)
    t.onerror = () => reject(t.error)
    t.onabort = () => reject(t.error)
  }))
}

function getChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null
  if (!channel) channel = new BroadcastChannel(CHANNEL)
  return channel
}

function notifyChange() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(CHANGE_EVENT))
  try { getChannel()?.postMessage('change') } catch { /* ignore */ }
}

/** Calls `listener` whenever the outbox changes in this tab or another tab. */
export function subscribeOutbox(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener(CHANGE_EVENT, listener)
  const ch = getChannel()
  const onMessage = () => listener()
  ch?.addEventListener('message', onMessage)
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener)
    ch?.removeEventListener('message', onMessage)
  }
}

export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `yc-${crypto.randomUUID()}`
  }
  return `yc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`
}

export function slugFromApiUrl(url: string): string {
  const match = /\/api\/clinic\/([^/?#]+)/.exec(url)
  if (!match) return ''
  try { return decodeURIComponent(match[1]) } catch { return match[1] }
}

export async function enqueueOutbox(entry: Omit<OutboxEntry, 'status' | 'attempts' | 'createdAt' | 'slug'> & { createdAt?: number }) {
  const full: OutboxEntry = {
    ...entry,
    createdAt: entry.createdAt ?? Date.now(),
    slug: slugFromApiUrl(entry.url),
    status: 'pending',
    attempts: 0,
  }
  await tx('readwrite', (store) => store.put(full))
  notifyChange()
  return full
}

export async function listOutbox(): Promise<OutboxEntry[]> {
  if (!hasIndexedDb()) return []
  try {
    const rows = (await tx<OutboxEntry[]>('readonly', (store) => store.getAll())) || []
    return rows.sort((a, b) => a.createdAt - b.createdAt)
  } catch {
    return []
  }
}

async function putEntry(entry: OutboxEntry) {
  await tx('readwrite', (store) => store.put(entry))
  notifyChange()
}

export async function removeOutboxEntry(id: string) {
  await tx('readwrite', (store) => store.delete(id))
  notifyChange()
}

/** Puts failed / login-needed entries back in line and syncs now. */
export async function retryOutboxEntry(id: string) {
  const rows = await listOutbox()
  const entry = rows.find((row) => row.id === id)
  if (!entry) return
  await putEntry({ ...entry, status: 'pending', lastError: undefined })
  void flushOutbox(entry.slug || undefined)
}

export function isNetworkError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const name = (error as { name?: string }).name
  if (name === 'AbortError') return false
  return name === 'TypeError' || name === 'NetworkError'
}

export function browserLooksOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

const REPLAY_TIMEOUT_MS = 45_000
let flushing: Promise<FlushResult> | null = null

export interface FlushResult { sent: number; remaining: number; stoppedBy?: 'network' | 'auth' | 'server' }

async function readJson(res: Response): Promise<unknown> {
  try { return await res.clone().json() } catch { return null }
}

function errorText(data: unknown, status: number): string {
  if (data && typeof data === 'object') {
    const err = (data as { error?: unknown; message?: unknown }).error ?? (data as { message?: unknown }).message
    if (typeof err === 'string' && err) return err.slice(0, 300)
  }
  return `HTTP_${status}`
}

async function flushInner(slug?: string): Promise<FlushResult> {
  const rows = (await listOutbox()).filter((row) =>
    row.status === 'pending' && (!slug || row.slug === slug))
  let sent = 0
  for (const entry of rows) {
    if (browserLooksOffline()) return { sent, remaining: rows.length - sent, stoppedBy: 'network' }
    let res: Response
    // A request that hangs (flaky connection) must not block the line forever.
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), REPLAY_TIMEOUT_MS)
    try {
      res = await fetch(entry.url, {
        method: entry.method,
        headers: entry.headers,
        body: entry.body,
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
      })
    } catch (error) {
      const timedOut = (error as { name?: string })?.name === 'AbortError'
      await putEntry({ ...entry, attempts: entry.attempts + 1, lastAttemptAt: Date.now(), lastError: timedOut ? 'TIMEOUT' : isNetworkError(error) ? 'NETWORK' : String(error) })
      return { sent, remaining: rows.length - sent, stoppedBy: timedOut ? 'server' : 'network' }
    } finally {
      clearTimeout(timer)
    }
    const data = await readJson(res)
    if (res.ok) {
      await removeOutboxEntry(entry.id)
      sent += 1
      window.dispatchEvent(new CustomEvent<OutboxSyncedDetail>(OUTBOX_SYNCED_EVENT, { detail: { entry, status: res.status, data } }))
      continue
    }
    if (res.status === 401 || res.status === 403) {
      // Session expired while offline: keep it until the user signs in again.
      await putEntry({ ...entry, status: 'auth', attempts: entry.attempts + 1, lastAttemptAt: Date.now(), lastError: errorText(data, res.status) })
      return { sent, remaining: rows.length - sent, stoppedBy: 'auth' }
    }
    if (res.status === 408 || res.status === 425 || res.status === 429 || res.status >= 500) {
      await putEntry({ ...entry, attempts: entry.attempts + 1, lastAttemptAt: Date.now(), lastError: errorText(data, res.status) })
      return { sent, remaining: rows.length - sent, stoppedBy: 'server' }
    }
    // The server refused this change (e.g. clinic closed, slot full). Keep it
    // visible so staff can read why and decide; the rest of the line goes on.
    const failed: OutboxEntry = { ...entry, status: 'failed', attempts: entry.attempts + 1, lastAttemptAt: Date.now(), lastError: errorText(data, res.status) }
    await putEntry(failed)
    window.dispatchEvent(new CustomEvent<OutboxSyncedDetail>(OUTBOX_REJECTED_EVENT, { detail: { entry: failed, status: res.status, data } }))
  }
  return { sent, remaining: 0 }
}

/**
 * Sends pending entries in order. Only one tab replays at a time (Web Locks),
 * so two open tabs never send the same change together. With `slug`, only
 * that clinic's changes are sent (another clinic's session would refuse them).
 */
export function flushOutbox(slug?: string): Promise<FlushResult> {
  if (!hasIndexedDb()) return Promise.resolve({ sent: 0, remaining: 0 })
  if (flushing) return flushing
  const run = async (): Promise<FlushResult> => {
    const locks = (navigator as Navigator & { locks?: LockManager }).locks
    if (locks?.request) {
      const result: FlushResult = await locks.request('yalla-outbox-flush', { ifAvailable: true }, async (lock) => {
        if (!lock) return { sent: 0, remaining: -1 }
        return flushInner(slug)
      })
      return result
    }
    return flushInner(slug)
  }
  flushing = run().finally(() => { flushing = null })
  return flushing
}

/** Removes every queued change on this device (used on explicit discard). */
export async function clearOutbox() {
  if (!hasIndexedDb()) return
  await tx('readwrite', (store) => store.clear())
  notifyChange()
}
