import { browserLooksOffline } from './outbox'

export type LocalWriteResult = 'synced' | 'pending'

/**
 * Client Firestore writes are applied to the local cache at once and kept in
 * IndexedDB until the server confirms them, but the returned promise only
 * resolves on that confirmation. Offline it would hang the button forever,
 * so wait briefly and then report "pending": Firestore uploads it by itself
 * when the connection returns. A later server rejection is still logged.
 */
export function settleLocalWrite(write: Promise<unknown>, waitMs = 4000): Promise<LocalWriteResult> {
  const confirmed = write.then(() => 'synced' as const)
  confirmed.catch((error) => {
    console.warn('[offline] Firestore write was rejected after sync:', error instanceof Error ? error.message : error)
  })
  if (browserLooksOffline()) return Promise.resolve('pending')
  return Promise.race([
    confirmed,
    new Promise<LocalWriteResult>((resolve) => setTimeout(() => resolve('pending'), waitMs)),
  ])
}
