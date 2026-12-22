import { containsArabic, translateArabicToEnglish } from './arabic-to-english'

/**
 * Automatic English for what the owner and doctors write in Arabic (service
 * names, page headings, plan names…). This file only decides WHICH texts are
 * translated: public page texts and owner-written settings. Patient records,
 * visits, prescriptions, messages and join requests are never collected.
 */
export interface TranslationEntry { ar: string; en: string }
export type ContentScope = { kind: 'landing' } | { kind: 'owner' } | { kind: 'clinic'; slug: string }

export const MAX_TEXT = 700
const SKIP_KEYS = /url|image|photo|logo|link|href|email|password|phone|number|color|token|key|slug|id$|embed|video|audio/i

type Doc = Record<string, any>

export function normalizeText(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''
}

/** Doctor names are shown with and without their title; keep the bare name. */
export function bareDoctorName(value: unknown): string {
  return normalizeText(value).replace(/^(?:(?:ا?\.?أ\.?\s*)?د\s*[./]\s*|(?:ال)?دكتور[ةه]?\s+)+/u, '').trim()
}

function deepTexts(value: unknown, out: unknown[], depth = 0, key = '') {
  if (depth > 6 || SKIP_KEYS.test(key)) return
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) for (const item of value.slice(0, 200)) deepTexts(item, out, depth + 1)
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) deepTexts(v, out, depth + 1, k)
}

/** Unique Arabic texts that the built-in dictionary cannot already translate. */
export function pendingTexts(values: unknown[]): string[] {
  const out = new Set<string>()
  for (const value of values) {
    const text = normalizeText(value)
    if (!text || text.length > MAX_TEXT || !containsArabic(text)) continue
    if (containsArabic(translateArabicToEnglish(text))) out.add(text)
  }
  return [...out]
}

export function clinicContent(clinic: Doc | null | undefined, branches: Doc[] = []): unknown[] {
  if (!clinic) return []
  const out: unknown[] = [
    clinic.clinicName, clinic.name, bareDoctorName(clinic.doctorName), clinic.doctorTitle, clinic.specialty, clinic.certificationTitle,
    clinic.certificationEntity, clinic.heroTitle, clinic.heroSubtitle, clinic.badge1Title, clinic.badge1Value,
    clinic.badge2Title, clinic.badge2Value, clinic.slogan, clinic.receiptHeaderNote, clinic.receiptFooterNote,
    clinic.reportHeaderNote, clinic.clinicAddress, clinic.address, clinic.packageName,
  ]
  for (const list of [clinic.services, clinic.internalServices]) {
    if (Array.isArray(list)) for (const s of list) out.push(s?.name, s?.desc, s?.description, s?.duration)
  }
  if (Array.isArray(clinic.clinicPhoneEntries)) for (const p of clinic.clinicPhoneEntries) out.push(p?.note)
  for (const b of [...branches, ...(Array.isArray(clinic.branches) ? clinic.branches : [])]) {
    out.push(b?.name, b?.address, b?.area, b?.city, b?.governorate)
  }
  const page = clinic.bookingPageConfig
  if (page && typeof page === 'object') {
    for (const [key, value] of Object.entries(page)) if (key.endsWith('Ar')) deepTexts(value, out)
  }
  out.push(clinic.tvSettings?.tickerText)
  return out
}

export function planContent(plans: Doc[]): unknown[] {
  return plans.flatMap((p) => [p.name, p.subtitle, p.period, p.badge, p.discountBadge, ...(Array.isArray(p.features) ? p.features : [])])
}

export function landingContent(config: Doc | null | undefined): unknown[] {
  const out: unknown[] = []
  deepTexts(config, out)
  return out
}

/** Names and texts the owner panel lists for its clinics (no patients, no leads). */
export function ownerContent({ clinics, branches, plans, settings }: { clinics: Doc[]; branches: Doc[]; plans: Doc[]; settings?: Doc | null }): unknown[] {
  return [
    ...planContent(plans),
    ...clinics.flatMap((c) => [c.clinicName, bareDoctorName(c.doctorName), c.specialty, c.clinicAddress, c.packageName, c.ownerMessage]),
    ...branches.flatMap((b) => [b.name, b.address, b.area, b.city]),
    ...(Array.isArray(settings?.supportNumbers) ? settings.supportNumbers.map((n: Doc) => n?.label) : []),
  ]
}

/** Keeps only answers that belong to a requested text and really are English. */
export function acceptTranslations(requested: string[], answer: unknown): TranslationEntry[] {
  const items = (answer as { translations?: unknown })?.translations
  if (!Array.isArray(items)) return []
  const out: TranslationEntry[] = []
  for (const item of items) {
    const index = Number((item as Doc)?.i)
    const en = normalizeText((item as Doc)?.en)
    if (!Number.isInteger(index) || !requested[index] || !en || containsArabic(en) || en.length > requested[index].length * 5 + 60) continue
    out.push({ ar: requested[index], en })
  }
  return out
}

/**
 * English fields that still hold the built-in default although their Arabic
 * was rewritten would show the wrong text in English. They take the Arabic
 * value, which is then translated automatically. Typed English always stays.
 * Handles `xAr`/`xEn`, `x`/`xEn` and lists of items matched by id.
 */
export function autoEnglish<T>(value: T, defaults: unknown): T {
  if (Array.isArray(value)) {
    const byId = new Map((Array.isArray(defaults) ? defaults : []).map((d: any) => [d?.id, d]))
    return value.map((item) => (item && typeof item === 'object' && item.id !== undefined && byId.has(item.id) ? autoEnglish(item, byId.get(item.id)) : item)) as T
  }
  if (!value || typeof value !== 'object' || !defaults || typeof defaults !== 'object') return value
  const out: Doc = { ...(value as Doc) }
  const base = defaults as Doc
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  for (const key of Object.keys(out)) {
    if (key.endsWith('En')) {
      const stem = key.slice(0, -2)
      const arKey = `${stem}Ar` in out ? `${stem}Ar` : stem
      if (arKey in out && arKey in base && same(out[key], base[key]) && !same(out[arKey], base[arKey])) out[key] = out[arKey]
    } else if (Array.isArray(out[key]) && Array.isArray(base[key])) {
      out[key] = autoEnglish(out[key], base[key])
    }
  }
  if (out.english && base.english) {
    out.english = { ...out.english }
    for (const key of Object.keys(out.english)) {
      if (key in base && same(out.english[key], base.english[key]) && !same(out[key], base[key])) out.english[key] = out[key]
    }
  }
  return out as T
}

/** Which texts a page needs, from its address. */
export function scopeOfLocation(hostname: string, pathname: string): ContentScope | null {
  const host = hostname.toLowerCase()
  const inPath = pathname.match(/^\/clinic\/([A-Za-z0-9_-]{1,128})(?:\/|$)/)
  if (inPath) return { kind: 'clinic', slug: inPath[1] }
  const sub = host.endsWith('.yalla-clinic.com') ? host.slice(0, -'.yalla-clinic.com'.length) : host.endsWith('.localhost') ? host.slice(0, -'.localhost'.length) : ''
  if (sub === 'owner' || sub === 'admin' || pathname === '/owner' || pathname.startsWith('/owner/')) return { kind: 'owner' }
  if (sub && !sub.includes('.') && !['www', 'api', 'app', 'mail', 'cname'].includes(sub)) return { kind: 'clinic', slug: sub }
  return pathname === '/' || pathname === '/join' ? { kind: 'landing' } : null
}

export const scopeParam = (scope: ContentScope) => (scope.kind === 'clinic' ? `clinic:${scope.slug}` : scope.kind)
