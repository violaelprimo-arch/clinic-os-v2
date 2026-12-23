/**
 * What a browser may see when a request fails unexpectedly.
 *
 * Messages written for people (Arabic) and the app's own fixed codes pass
 * through because screens rely on them. Anything else (library, network or
 * database text) is replaced, so internals never reach a visitor.
 */
export function publicErrorMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error
    ? error.message
    : typeof (error as { message?: unknown } | null)?.message === 'string'
      ? String((error as { message: string }).message)
      : ''
  if (!message || message.length > 300) return fallback
  if (/^(FIRE(BASE|STORE)|GOOGLE|CLINIC_SESSION_SECRET|CLOUDFLARE|WPSENDER|QUEUE_ROOM)/.test(message)) return fallback
  if (/^[A-Z][A-Z0-9_]{2,60}$/.test(message)) return message
  if (/[\u0600-\u06FF]/.test(message) && !/https?:|projects\/|\bat .+:\d+/.test(message)) return message
  return fallback
}
