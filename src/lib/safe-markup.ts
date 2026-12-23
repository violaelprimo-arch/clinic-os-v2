/** Helpers for the few places that build HTML or CSS from saved text. */

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Copy of `value` with every string escaped, for whole print-out objects. */
export function escapeHtmlDeep<T>(value: T): T {
  if (typeof value === 'string') return escapeHtml(value) as T
  if (Array.isArray(value)) return value.map((item) => escapeHtmlDeep(item)) as T
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, escapeHtmlDeep(item)]),
    ) as T
  }
  return value
}

/** A clinic color is only ever a hex value; anything else becomes `fallback`. */
export function safeHexColor(value: unknown, fallback = '#087CF4'): string {
  return typeof value === 'string' && /^#[0-9a-f]{3,8}$/i.test(value.trim()) ? value.trim() : fallback
}

/** http(s) links only; '' for javascript:, data: and broken links. */
export function safeHttpUrl(value: unknown): string {
  try {
    const url = new URL(String(value ?? '').trim())
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : ''
  } catch {
    return ''
  }
}

/** Image address for `url('...')` inside a style block (not HTML-decoded there). */
export function safeCssImageUrl(value: unknown): string {
  const url = String(value ?? '').trim()
  if (!/^(https?:\/\/|data:image\/|blob:|\/)/i.test(url)) return ''
  return url.replace(/["'()\\<>\s]/g, (char) => `%${char.charCodeAt(0).toString(16).padStart(2, '0')}`)
}
