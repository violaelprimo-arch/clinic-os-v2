'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  flushOutbox,
  listOutbox,
  NETWORK_DOWN_EVENT,
  OUTBOX_REJECTED_EVENT,
  OUTBOX_SYNCED_EVENT,
  subscribeOutbox,
  type OutboxEntry,
} from './outbox'


async function canReachServer(): Promise<boolean> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 6000)
    const res = await fetch(`/api/version?ping=${Date.now()}`, { cache: 'no-store', signal: controller.signal })
    clearTimeout(timer)
    return res.ok
  } catch {
    return false
  }
}

function subscribeOnline(callback: () => void) {
  window.addEventListener('online', callback)
  window.addEventListener('offline', callback)
  return () => {
    window.removeEventListener('online', callback)
    window.removeEventListener('offline', callback)
  }
}

export interface OfflineSyncState {
  online: boolean
  syncing: boolean
  entries: OutboxEntry[]
  pending: number
  needsLogin: number
  failed: number
  syncNow: () => void
}

/**
 * Watches the connection and sends this clinic's saved offline changes as
 * soon as the server can be reached again. Mount once per staff shell.
 */
export function useOfflineSync(slug: string): OfflineSyncState {
  const browserOnline = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine !== false,
    () => true,
  )
  const [networkDown, setNetworkDown] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [entries, setEntries] = useState<OutboxEntry[]>([])
  const backoffRef = useRef(0)

  const refresh = useCallback(async () => {
    const rows = await listOutbox()
    setEntries(rows.filter((row) => !slug || row.slug === slug))
  }, [slug])

  const syncNow = useCallback(async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    setSyncing(true)
    try {
      const result = await flushOutbox(slug || undefined)
      if (result.stoppedBy === 'network') {
        setNetworkDown(true)
        backoffRef.current = Math.min(backoffRef.current + 1, 5)
      } else {
        backoffRef.current = 0
        if (result.sent > 0 || result.stoppedBy !== undefined) setNetworkDown(false)
      }
    } finally {
      setSyncing(false)
      void refresh()
    }
  }, [refresh, slug])

  useEffect(() => {
    // First read and sync right after mount (async: IndexedDB + network).
    const initial = setTimeout(() => { void refresh(); void syncNow() }, 0)
    const unsubscribe = subscribeOutbox(() => { void refresh() })
    const onOnline = () => { void syncNow() }
    const onDown = () => setNetworkDown(true)
    const onVisible = () => { if (document.visibilityState === 'visible') void syncNow() }
    window.addEventListener('online', onOnline)
    window.addEventListener(NETWORK_DOWN_EVENT, onDown)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearTimeout(initial)
      unsubscribe()
      window.removeEventListener('online', onOnline)
      window.removeEventListener(NETWORK_DOWN_EVENT, onDown)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh, syncNow])

  const pending = entries.filter((row) => row.status === 'pending').length

  // While something waits (or the network looked dead), keep checking with a
  // gentle backoff: 15s, 30s, 45s ... up to 90s.
  useEffect(() => {
    if (!browserOnline) return
    if (!pending && !networkDown) return
    const delay = 15000 * (1 + backoffRef.current)
    const timer = setTimeout(async () => {
      if (networkDown && !pending) {
        if (await canReachServer()) setNetworkDown(false)
        else backoffRef.current = Math.min(backoffRef.current + 1, 5)
        return
      }
      void syncNow()
    }, delay)
    return () => clearTimeout(timer)
  }, [browserOnline, networkDown, pending, syncNow, entries])

  return {
    online: browserOnline && !networkDown,
    syncing,
    entries,
    pending,
    needsLogin: entries.filter((row) => row.status === 'auth').length,
    failed: entries.filter((row) => row.status === 'failed').length,
    syncNow: () => { void syncNow() },
  }
}

export { OUTBOX_SYNCED_EVENT, OUTBOX_REJECTED_EVENT }
