/**
 * Egyptian mobile numbers for referral invites.
 *
 * Accepts 01xxxxxxxxx, +201xxxxxxxxx, 201xxxxxxxxx and 00201xxxxxxxxx (spaces,
 * dashes, brackets and Arabic-Indic digits allowed) and always returns the
 * wa.me form 201xxxxxxxxx. Egyptian mobile prefixes are 010, 011, 012 and 015.
 */
const ARABIC_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/g

function toLatinDigits(value: string): string {
  return value.replace(ARABIC_DIGITS, (ch) => {
    const code = ch.charCodeAt(0)
    return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660)
  })
}

/** Returns 201xxxxxxxxx, or null when the value is not an Egyptian mobile. */
export function normalizeEgyptianMobile(input: unknown): string | null {
  if (typeof input !== 'string' && typeof input !== 'number') return null
  let s = toLatinDigits(String(input)).trim().replace(/[\s\-().]/g, '')
  if (!s) return null
  if (s.startsWith('+')) s = s.slice(1)
  if (!/^\d+$/.test(s)) return null
  if (s.startsWith('0020')) s = s.slice(2)
  let national: string
  if (s.startsWith('20') && s.length === 12) national = s.slice(2)
  else if (s.startsWith('0') && s.length === 11) national = s.slice(1)
  else if (s.startsWith('1') && s.length === 10) national = s
  else return null
  if (!/^1[0125]\d{8}$/.test(national)) return null
  return `20${national}`
}

export function isValidEgyptianMobile(input: unknown): boolean {
  return normalizeEgyptianMobile(input) !== null
}

/** 201xxxxxxxxx -> 01xxxxxxxxx for display. */
export function formatEgyptianMobileLocal(normalized: string): string {
  return /^20\d{10}$/.test(normalized) ? `0${normalized.slice(2)}` : normalized
}
