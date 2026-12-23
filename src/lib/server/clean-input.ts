/** Server-side cleaning for free text that arrives from public forms. */

/** One line of text: control characters removed, trimmed and cut to `max`. */
export function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  return String(value).replace(/[\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, max)
}

/** Keeps only the named keys, as short text. Null when nothing is left. */
export function pickText(value: unknown, keys: readonly string[], max = 160): Record<string, string> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const picked: Record<string, string> = {}
  for (const key of keys) {
    const text = cleanText((value as Record<string, unknown>)[key], max)
    if (text) picked[key] = text
  }
  return Object.keys(picked).length ? picked : null
}

/** A real calendar date written as YYYY-MM-DD. */
export function isYmd(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

export function isPhoneLike(value: unknown): boolean {
  const digits = String(value ?? '').replace(/\D/g, '')
  return digits.length >= 8 && digits.length <= 15 && String(value).length <= 25
}

export const RESIDENCE_KEYS = [
  'governorateId', 'governorateNameAr', 'governorateNameEn', 'cityId', 'cityNameAr', 'cityNameEn',
  'areaId', 'areaNameAr', 'areaNameEn', 'customAreaName', 'source', 'recordedAt',
] as const
