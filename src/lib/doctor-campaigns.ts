/**
 * Doctor marketing campaigns (platform owner -> doctors on WhatsApp).
 *
 * Client-safe helpers shared by the owner panel and the server: message
 * variables, rendering, audience filtering and pacing rules. No secrets,
 * no Firestore access here.
 */

export type CampaignStatus = 'scheduled' | 'sending' | 'paused' | 'completed' | 'cancelled'
export type CampaignRecipientStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'skipped' | 'uncertain'
/** 'imported' = only the numbers uploaded from an Excel / CSV sheet. */
export type CampaignAudienceSource = 'clinics' | 'trial_requests' | 'both' | 'imported'
export type CampaignClinicStatusFilter = 'all' | 'active' | 'inactive' | 'expiring' | 'expired'

export interface CampaignAudienceFilters {
  source: CampaignAudienceSource
  clinicStatus: CampaignClinicStatusFilter
  /** Days ahead for the "expiring" filter. */
  expiringWithinDays: number
  /** Exact package name, empty = any package. */
  packageName: string
  /** Case-insensitive specialty contains, empty = any. */
  specialty: string
  /** Trial requests: include ones already turned into a clinic (normally deduped away). */
  includeConvertedRequests: boolean
}

export const DEFAULT_AUDIENCE_FILTERS: CampaignAudienceFilters = {
  source: 'clinics',
  clinicStatus: 'all',
  expiringWithinDays: 14,
  packageName: '',
  specialty: '',
  includeConvertedRequests: false,
}

/** One doctor that can receive a campaign message. Phone is normalised (20xxxxxxxxxx). */
export interface CampaignAudienceMember {
  /** `clinic:<id>`, `request:<id>` or `import:<phone>` */
  key: string
  source: 'clinic' | 'trial_request' | 'import'
  refId: string
  phone: string
  doctorName: string
  clinicName: string
  specialty: string
  slug: string
  packageName: string
  expirationDate: string
  isActive: boolean
}

export interface CampaignRecipient extends CampaignAudienceMember {
  status: CampaignRecipientStatus
  attempts: number
  messageId?: string
  error?: string
  claimedAt?: string
  sentAt?: string
  updatedAt?: string
}

export const CAMPAIGN_MAX_RECIPIENTS = 1000
export const CAMPAIGN_MAX_MESSAGE_LENGTH = 1500
export const CAMPAIGN_MAX_ATTEMPTS = 3
/** Quiet hours (Africa/Cairo): no campaign messages outside 09:00-21:59. */
export const CAMPAIGN_SEND_START_HOUR = 9
export const CAMPAIGN_SEND_END_HOUR = 22
/** Gap between two messages from the same WhatsApp number (ms). Random inside the range. */
export const CAMPAIGN_MIN_GAP_MS = 4000
export const CAMPAIGN_MAX_GAP_MS = 9000

export const CAMPAIGN_VARIABLES = [
  { token: '{doctor_name}', labelAr: 'اسم الطبيب', labelEn: 'Doctor name' },
  { token: '{clinic_name}', labelAr: 'اسم العيادة', labelEn: 'Clinic name' },
  { token: '{specialty}', labelAr: 'التخصص', labelEn: 'Specialty' },
  { token: '{package}', labelAr: 'الباقة', labelEn: 'Package' },
  { token: '{expiry_date}', labelAr: 'تاريخ انتهاء الاشتراك', labelEn: 'Subscription end date' },
  { token: '{clinic_link}', labelAr: 'رابط صفحة العيادة', labelEn: 'Clinic page link' },
] as const

export const CAMPAIGN_OPT_OUT_LINE_AR = 'لو مش عايز توصلك رسايل زي دي، رد بكلمة: إلغاء'
export const CAMPAIGN_OPT_OUT_LINE_EN = 'Reply STOP if you prefer not to receive messages like this.'

export interface CampaignPreset {
  id: string
  titleAr: string
  titleEn: string
  body: string
}

export const CAMPAIGN_PRESETS: CampaignPreset[] = [
  {
    id: 'new_feature_ar',
    titleAr: 'إعلان ميزة جديدة',
    titleEn: 'New feature (Arabic)',
    body: '{أهلاً|مرحباً|إزيك يا} د. {doctor_name} 👋\n\n{نزّلنا|ضفنا} ميزة جديدة في Yalla Clinic لعيادة {clinic_name}: \n\n✅ \n\nجربها دلوقتي من لوحة العيادة، ولو محتاج مساعدة إحنا معاك.',
  },
  {
    id: 'renewal_ar',
    titleAr: 'تذكير بتجديد الاشتراك',
    titleEn: 'Renewal reminder (Arabic)',
    body: '{أهلاً|مرحباً|السلام عليكم} د. {doctor_name}،\n\nاشتراك {clinic_name} في باقة {package} بينتهي يوم {expiry_date}.\n{جدّد دلوقتي|تقدر تجدد دلوقتي} عشان الحجز والروشتات والواتساب يفضلوا شغالين من غير توقف.',
  },
  {
    id: 'trial_followup_ar',
    titleAr: 'متابعة طلب التجربة',
    titleEn: 'Trial follow-up (Arabic)',
    body: '{أهلاً|مرحباً} د. {doctor_name}،\n\n{شكراً لاهتمامك|متشكرين على اهتمامك} بـ Yalla Clinic. حابين نساعدك تبدأ عيادة {clinic_name} على المنصة في دقايق.\nتحب نحدد معاك ميعاد مكالمة قصيرة؟',
  },
  {
    id: 'new_feature_en',
    titleAr: 'إعلان ميزة (إنجليزي)',
    titleEn: 'New feature (English)',
    body: '{Hello|Hi|Good day} Dr. {doctor_name} 👋\n\nWe just released something new in Yalla Clinic for {clinic_name}:\n\n✅ \n\nTry it from your clinic dashboard. We are here if you need help.',
  },
]

/** Normalise an Egyptian / international number to digits with country code (no +). */
export function normalizeCampaignPhone(phone: unknown): string {
  const digits = String(phone ?? '').replace(/\D/g, '')
  if (!digits) return ''
  if (digits.startsWith('00')) return digits.slice(2)
  if (digits.startsWith('01') && digits.length === 11) return `20${digits.slice(1)}`
  if (digits.startsWith('0') && digits.length >= 10) return `20${digits.slice(1)}`
  // Excel drops the leading zero of 01xxxxxxxxx when the cell is a number.
  if (/^1[0125]\d{8}$/.test(digits)) return `20${digits}`
  return digits
}

export function isValidCampaignPhone(phone: string): boolean {
  return /^\d{10,15}$/.test(phone)
}

/** Show 2010xxxxxxxx as 010xxxxxxxx for Egyptian numbers. */
export function displayCampaignPhone(phone: string): string {
  return /^20(1\d{9})$/.test(phone) ? `0${phone.slice(2)}` : phone
}

/** Same honorific pattern as doctorDisplayName(): messages already say "د." / "Dr.". */
const DOCTOR_PREFIX = /^\s*(?:الدكتور(?:ة)?|دكتور(?:ة)?|د\s*[./]|د(?=\s)|dr\s*\.?|doctor)\s*/i

export function stripDoctorTitle(name: string): string {
  const raw = name.trim()
  return raw.replace(DOCTOR_PREFIX, '').trim() || raw
}

export function campaignClinicLink(slug: string, origin = 'https://yalla-clinic.com'): string {
  return slug ? `${origin}/clinic/${encodeURIComponent(slug)}` : origin
}

export function formatCampaignDate(iso: string, isRtl = true): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat(isRtl ? 'ar-EG' : 'en-GB', {
    timeZone: 'Africa/Cairo', day: 'numeric', month: 'long', year: 'numeric',
  }).format(d)
}

/** Replace {variables}. Unknown tokens are left as they are so the owner notices them in preview. */
export function renderCampaignMessage(
  template: string,
  member: Pick<CampaignAudienceMember, 'doctorName' | 'clinicName' | 'specialty' | 'packageName' | 'expirationDate' | 'slug'>,
  options: { origin?: string; optOutLine?: string; seed?: string } = {},
): string {
  const values: Record<string, string> = {
    '{doctor_name}': stripDoctorTitle(member.doctorName || ''),
    '{clinic_name}': member.clinicName || '',
    '{specialty}': member.specialty || '',
    '{package}': member.packageName || '',
    '{expiry_date}': formatCampaignDate(member.expirationDate),
    '{clinic_link}': campaignClinicLink(member.slug, options.origin),
  }
  // Message variation first ({a|b|c} picks one per doctor), then the variables.
  let text = spinCampaignText(String(template || ''), options.seed ?? '')
  for (const [token, value] of Object.entries(values)) text = text.split(token).join(value)
  text = text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  if (options.optOutLine) text = `${text}\n\n${options.optOutLine}`
  return text
}

/* ------------------------------------------------------------------ */
/* Message variation (spintax)                                         */
/* ------------------------------------------------------------------ */

/**
 * Same text sent to hundreds of numbers is what gets WhatsApp numbers flagged.
 * `{أهلاً|مرحباً|إزيك}` picks one option per doctor, so the messages differ.
 * Groups can be nested. Variables such as {doctor_name} have no "|" and are
 * left alone. The choice is seeded (campaign + phone) so a retry sends the
 * same wording, and the preview can show any seed.
 */
const SPIN_GROUP = /\{([^{}]*\|[^{}]*)\}/

function seededRandom(seed: string): () => number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619) }
  return () => {
    h += 0x6D2B79F5
    let t = h
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function spinCampaignText(text: string, seed: string): string {
  const rand = seededRandom(seed || String(Math.random()))
  let out = String(text || '')
  for (let guard = 0; guard < 200; guard++) {
    const m = SPIN_GROUP.exec(out)
    if (!m) break
    const options = m[1].split('|')
    const pick = options[Math.floor(rand() * options.length)] ?? ''
    out = out.slice(0, m.index) + pick + out.slice(m.index + m[0].length)
  }
  return out
}

/** How many different wordings a template can produce (capped for display). */
export function countCampaignVariants(text: string, cap = 100000): number {
  let total = 1
  let rest = String(text || '')
  for (let guard = 0; guard < 200; guard++) {
    const m = SPIN_GROUP.exec(rest)
    if (!m) break
    total = Math.min(cap, total * m[1].split('|').length)
    rest = rest.slice(0, m.index) + 'x' + rest.slice(m.index + m[0].length)
  }
  return total
}

export const CAMPAIGN_SPIN_SNIPPETS = [
  { labelAr: 'تحية', labelEn: 'Greeting', text: '{أهلاً|مرحباً|السلام عليكم|إزيك}' },
  { labelAr: 'شكر', labelEn: 'Thanks', text: '{شكراً لوقتك|متشكرين جداً|نشكرك}' },
  { labelAr: 'ختام', labelEn: 'Sign-off', text: '{فريق Yalla Clinic|مع تحيات فريق Yalla Clinic|Yalla Clinic}' },
]

export function unknownCampaignTokens(template: string): string[] {
  const known = new Set<string>(CAMPAIGN_VARIABLES.map((v) => v.token))
  const found = String(template || '').match(/\{[a-z_]+\}/gi) || []
  return [...new Set(found.filter((t) => !known.has(t)))]
}

export function getCairoHourOf(date: Date): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', hour: 'numeric', hourCycle: 'h23' }).format(date))
}

export function isInsideCampaignSendWindow(date: Date): boolean {
  const h = getCairoHourOf(date)
  return h >= CAMPAIGN_SEND_START_HOUR && h < CAMPAIGN_SEND_END_HOUR
}

function daysUntil(iso: string, now: Date): number | null {
  if (!iso) return null
  const t = new Date(iso).getTime()
  if (!Number.isFinite(t)) return null
  return Math.ceil((t - now.getTime()) / 86_400_000)
}

/** Turn a clinics document into an audience member (null when no usable phone). */
export function clinicToAudienceMember(c: Record<string, any>): CampaignAudienceMember | null {
  const phone = normalizeCampaignPhone(c.doctorPhone || c.whatsapp || c.clinicPhone || c.phone)
  if (!isValidCampaignPhone(phone)) return null
  return {
    key: `clinic:${c.id}`,
    source: 'clinic',
    refId: String(c.id || ''),
    phone,
    doctorName: String(c.doctorName || c.ownerName || '').slice(0, 120),
    clinicName: String(c.clinicName || c.name || '').slice(0, 120),
    specialty: String(c.specialty || '').slice(0, 80),
    slug: String(c.slug || '').slice(0, 120),
    packageName: String(c.packageName || '').slice(0, 80),
    expirationDate: String(c.expirationDate || '').slice(0, 40),
    isActive: c.isActive !== false,
  }
}

export function trialRequestToAudienceMember(r: Record<string, any>): CampaignAudienceMember | null {
  const phone = normalizeCampaignPhone(r.phone || r.whatsapp)
  if (!isValidCampaignPhone(phone)) return null
  return {
    key: `request:${r.id}`,
    source: 'trial_request',
    refId: String(r.id || ''),
    phone,
    doctorName: String(r.doctorName || '').slice(0, 120),
    clinicName: String(r.clinicName || '').slice(0, 120),
    specialty: String(r.specialty || '').slice(0, 80),
    slug: '',
    packageName: '',
    expirationDate: '',
    isActive: false,
  }
}

function clinicMatches(c: Record<string, any>, f: CampaignAudienceFilters, now: Date): boolean {
  const active = c.isActive !== false
  const left = daysUntil(String(c.expirationDate || ''), now)
  switch (f.clinicStatus) {
    case 'active':
      if (!active || (left !== null && left < 0)) return false
      break
    case 'inactive':
      if (active) return false
      break
    case 'expiring':
      if (!active || left === null || left < 0 || left > Math.max(1, f.expiringWithinDays)) return false
      break
    case 'expired':
      if (left === null || left >= 0) return false
      break
  }
  if (f.packageName && String(c.packageName || '') !== f.packageName) return false
  if (f.specialty && !String(c.specialty || '').toLowerCase().includes(f.specialty.trim().toLowerCase())) return false
  return true
}

function requestMatches(r: Record<string, any>, f: CampaignAudienceFilters): boolean {
  if (!f.includeConvertedRequests && (r.status === 'clinic_created' || r.createdClinicId)) return false
  if (r.status === 'rejected' || r.status === 'spam') return false
  if (f.specialty && !String(r.specialty || '').toLowerCase().includes(f.specialty.trim().toLowerCase())) return false
  return true
}

export function sanitizeAudienceFilters(raw: unknown): CampaignAudienceFilters {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const source = ['clinics', 'trial_requests', 'both', 'imported'].includes(String(r.source)) ? (r.source as CampaignAudienceSource) : 'clinics'
  const clinicStatus = ['all', 'active', 'inactive', 'expiring', 'expired'].includes(String(r.clinicStatus))
    ? (r.clinicStatus as CampaignClinicStatusFilter)
    : 'all'
  const days = Math.round(Number(r.expiringWithinDays))
  return {
    source,
    clinicStatus,
    expiringWithinDays: Number.isFinite(days) && days >= 1 && days <= 365 ? days : 14,
    packageName: String(r.packageName || '').trim().slice(0, 80),
    specialty: String(r.specialty || '').trim().slice(0, 80),
    includeConvertedRequests: r.includeConvertedRequests === true,
  }
}

/**
 * Build the audience from raw clinic and trial-request documents.
 * Deduplicates by phone (a clinic wins over its own trial request).
 */
export function buildCampaignAudience(
  clinics: Array<Record<string, any>>,
  requests: Array<Record<string, any>>,
  filters: CampaignAudienceFilters,
  now = new Date(),
  imported: CampaignImportedContact[] = [],
): CampaignAudienceMember[] {
  const byPhone = new Map<string, CampaignAudienceMember>()
  const onlyImported = filters.source === 'imported'
  if (!onlyImported && filters.source !== 'trial_requests') {
    for (const c of clinics) {
      if (!c || c.isDeleted === true || c.deletedAt) continue
      if (!clinicMatches(c, filters, now)) continue
      const m = clinicToAudienceMember(c)
      if (m && !byPhone.has(m.phone)) byPhone.set(m.phone, m)
    }
  }
  if (!onlyImported && filters.source !== 'clinics') {
    for (const r of requests) {
      if (!r || !requestMatches(r, filters)) continue
      const m = trialRequestToAudienceMember(r)
      if (m && !byPhone.has(m.phone)) byPhone.set(m.phone, m)
    }
  }
  // Uploaded numbers come on top of the filters. A number that is already a
  // registered doctor or trial request keeps that (richer) record.
  for (const c of imported) {
    const m = importedToAudienceMember(c)
    if (m && !byPhone.has(m.phone)) byPhone.set(m.phone, m)
  }
  return [...byPhone.values()].sort((a, b) => a.doctorName.localeCompare(b.doctorName, 'ar'))
}

export interface CampaignCounts {
  total: number
  pending: number
  sending: number
  sent: number
  failed: number
  skipped: number
  uncertain: number
}

export function countCampaignRecipients(recipients: Array<Pick<CampaignRecipient, 'status'>>): CampaignCounts {
  const counts: CampaignCounts = { total: recipients.length, pending: 0, sending: 0, sent: 0, failed: 0, skipped: 0, uncertain: 0 }
  for (const r of recipients) {
    if (r.status in counts) counts[r.status as keyof Omit<CampaignCounts, 'total'>] += 1
  }
  return counts
}

/* ------------------------------------------------------------------ */
/* Excel / CSV import                                                  */
/* ------------------------------------------------------------------ */

export interface CampaignImportedContact {
  phone: string
  doctorName: string
  clinicName: string
  specialty: string
}

export const CAMPAIGN_IMPORT_TEMPLATE_HEADERS = ['الاسم', 'الموبايل', 'العيادة', 'التخصص']

export function importedToAudienceMember(c: CampaignImportedContact): CampaignAudienceMember | null {
  const phone = normalizeCampaignPhone(c.phone)
  if (!isValidCampaignPhone(phone)) return null
  return {
    key: `import:${phone}`,
    source: 'import',
    refId: phone,
    phone,
    doctorName: String(c.doctorName || '').trim().slice(0, 120),
    clinicName: String(c.clinicName || '').trim().slice(0, 120),
    specialty: String(c.specialty || '').trim().slice(0, 80),
    slug: '',
    packageName: '',
    expirationDate: '',
    isActive: false,
  }
}

/** Server-side check of uploaded contacts sent by the browser. */
export function sanitizeImportedContacts(raw: unknown): CampaignImportedContact[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: CampaignImportedContact[] = []
  for (const item of raw.slice(0, CAMPAIGN_MAX_RECIPIENTS * 2)) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    const phone = normalizeCampaignPhone(typeof r.phone === 'string' || typeof r.phone === 'number' ? r.phone : '')
    if (!isValidCampaignPhone(phone) || seen.has(phone)) continue
    seen.add(phone)
    out.push({
      phone,
      doctorName: String(r.doctorName ?? '').trim().slice(0, 120),
      clinicName: String(r.clinicName ?? '').trim().slice(0, 120),
      specialty: String(r.specialty ?? '').trim().slice(0, 80),
    })
    if (out.length >= CAMPAIGN_MAX_RECIPIENTS) break
  }
  return out
}

const HEADER_HINTS: Record<keyof CampaignImportedContact, RegExp> = {
  phone: /(موبايل|موبيل|محمول|تليفون|تلفون|هاتف|رقم|واتس|phone|mobile|whats|number|tel)/i,
  doctorName: /(اسم|الدكتور|دكتور|الطبيب|طبيب|name|doctor)/i,
  clinicName: /(عياد|مركز|مستشفى|clinic|center|hospital)/i,
  specialty: /(تخصص|specialty|speciality)/i,
}

function looksLikePhone(v: string): boolean {
  return isValidCampaignPhone(normalizeCampaignPhone(v))
}

export interface ParsedContactSheet {
  contacts: CampaignImportedContact[]
  invalidRows: number
  duplicateRows: number
  /** Header found in the sheet (false = columns were guessed from the data). */
  hasHeader: boolean
  phoneColumnFound: boolean
}

/**
 * Turn sheet rows (already read as text) into contacts. Finds the header row
 * by Arabic / English column names; without a header, the phone column is
 * the one whose cells look like phone numbers and the first text column is
 * the name.
 */
export function parseContactRows(rows: string[][]): ParsedContactSheet {
  const clean = rows
    .map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '').trim()) : []))
    .filter((r) => r.some(Boolean))
  const cols: Partial<Record<keyof CampaignImportedContact, number>> = {}
  let start = 0
  let hasHeader = false
  for (let i = 0; i < Math.min(5, clean.length); i++) {
    const row = clean[i]
    if (row.some(looksLikePhone)) continue
    const found: Partial<Record<keyof CampaignImportedContact, number>> = {}
    row.forEach((cell, idx) => {
      for (const key of ['phone', 'specialty', 'clinicName', 'doctorName'] as const) {
        if (found[key] === undefined && !Object.values(found).includes(idx) && HEADER_HINTS[key].test(cell)) found[key] = idx
      }
    })
    if (found.phone !== undefined) {
      Object.assign(cols, found)
      start = i + 1
      hasHeader = true
      break
    }
  }
  if (cols.phone === undefined) {
    const sample = clean.slice(0, 50)
    const width = Math.max(0, ...sample.map((r) => r.length))
    let best = -1
    let bestScore = 0
    for (let c = 0; c < width; c++) {
      const score = sample.filter((r) => looksLikePhone(r[c] || '')).length
      if (score > bestScore) { best = c; bestScore = score }
    }
    if (best >= 0) {
      cols.phone = best
      for (let c = 0; c < width; c++) {
        if (c !== best && sample.some((r) => /[\p{L}]/u.test(r[c] || ''))) { cols.doctorName = c; break }
      }
      start = clean[0] && !looksLikePhone(clean[0][best] || '') ? 1 : 0
    }
  }
  const result: ParsedContactSheet = { contacts: [], invalidRows: 0, duplicateRows: 0, hasHeader, phoneColumnFound: cols.phone !== undefined }
  if (cols.phone === undefined) return result
  const seen = new Set<string>()
  for (const row of clean.slice(start)) {
    const phone = normalizeCampaignPhone(row[cols.phone] || '')
    if (!isValidCampaignPhone(phone)) { result.invalidRows++; continue }
    if (seen.has(phone)) { result.duplicateRows++; continue }
    seen.add(phone)
    result.contacts.push({
      phone,
      doctorName: cols.doctorName !== undefined ? (row[cols.doctorName] || '').slice(0, 120) : '',
      clinicName: cols.clinicName !== undefined ? (row[cols.clinicName] || '').slice(0, 120) : '',
      specialty: cols.specialty !== undefined ? (row[cols.specialty] || '').slice(0, 80) : '',
    })
  }
  return result
}

/** Minimal CSV reader (quotes, commas or semicolons, CRLF). */
export function parseCsvText(text: string): string[][] {
  const src = String(text || '').replace(/^\uFEFF/, '')
  const firstLine = src.split(/\r?\n/, 1)[0] || ''
  const sep = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ','
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === sep) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += ch
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows
}
