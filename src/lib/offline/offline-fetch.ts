import {
  browserLooksOffline,
  enqueueOutbox,
  isNetworkError,
  newIdempotencyKey,
  reportNetworkDown,
} from './outbox'

export const QUEUED_HEADER = 'X-Yalla-Queued'

export interface OfflineMutationLabel {
  /** Short machine name of the change, e.g. "booking" or "prescription". */
  kind: string
  /** What staff will read in the pending list, in Arabic and English. */
  labelAr: string
  labelEn: string
  /**
   * Same id = the newer change replaces the older one still waiting (e.g. an
   * auto-saved draft). Defaults to the request's idempotency key.
   */
  outboxId?: string
  /** Queue straight away without trying the network (caller knows it is offline). */
  queueOnly?: boolean
}

function headersToRecord(headers: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  if (!headers) return out
  new Headers(headers).forEach((value, key) => { out[key] = value })
  return out
}

function queuedResponse(idempotencyKey: string): Response {
  return new Response(
    JSON.stringify({ success: true, queued: true, offline: true, idempotencyKey }),
    { status: 202, headers: { 'Content-Type': 'application/json', [QUEUED_HEADER]: '1' } },
  )
}

/** True when the change was saved on this device and will be sent later. */
export function isQueuedResponse(res: Response | null | undefined): boolean {
  return Boolean(res && res.headers.get(QUEUED_HEADER) === '1')
}

/**
 * Sends a clinic change. If the internet is down (or the request cannot leave
 * the device) the change is saved in the offline outbox and a 202 response
 * with `{ success: true, queued: true }` is returned, so the screen can carry
 * on. Every attempt carries an idempotency key, so the later replay is safe.
 *
 * Only JSON/text bodies can be queued; anything else is sent as normal.
 */
export async function offlineMutation(
  url: string,
  init: RequestInit,
  label: OfflineMutationLabel,
): Promise<Response> {
  const headers = headersToRecord(init.headers)
  if (!Object.keys(headers).some((key) => key.toLowerCase() === 'x-idempotency-key')) {
    headers['X-Idempotency-Key'] = newIdempotencyKey()
  }
  const idempotencyKey = headers['X-Idempotency-Key'] || headers['x-idempotency-key']
  const body = init.body ?? null
  const queueable = body === null || typeof body === 'string'
  const method = (init.method || 'GET').toUpperCase()

  const enqueue = async () => {
    await enqueueOutbox({
      id: label.outboxId || idempotencyKey,
      url,
      method,
      headers,
      body: body as string | null,
      kind: label.kind,
      labelAr: label.labelAr,
      labelEn: label.labelEn,
    })
    return queuedResponse(idempotencyKey)
  }

  if (queueable && (browserLooksOffline() || label.queueOnly)) {
    try { return await enqueue() } catch { /* fall through to a real attempt */ }
  }

  try {
    return await fetch(url, { ...init, headers, credentials: init.credentials ?? 'same-origin' })
  } catch (error) {
    if (isNetworkError(error)) reportNetworkDown()
    if (queueable && isNetworkError(error)) {
      try { return await enqueue() } catch { /* IndexedDB unavailable */ }
    }
    throw error
  }
}
