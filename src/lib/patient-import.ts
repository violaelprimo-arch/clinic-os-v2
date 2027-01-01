import { normalizeSearchText } from '@/lib/clinic-erp'
import { formatToE164, normalizePhoneDigits } from '@/lib/countryPhoneHelper'

/**
 * Reads a clinic's old patient list (Excel / CSV rows) into clean rows.
 * Pure: used by the browser for the preview and by the server to check
 * every row again before saving.
 */
export interface PatientImportRow {
  name: string
  /** +201012345678, the same form the booking screens store. */
  phone: string
  age: string
  birthDate: string
  gender: '' | 'ذكر' | 'أنثى'
  /** File number in the clinic's old notebook or program. */
  previousFileNumber: string
  notes: string
}

export type ImportColumn = 'name' | 'phone' | 'age' | 'birthDate' | 'gender' | 'previousFileNumber' | 'notes'
export type ImportProblem = 'name' | 'phone'

export interface ParsedPatientSheet {
  rows: PatientImportRow[]
  /** Sheet row numbers (1-based, as Excel shows them) that cannot be saved. */
  rejected: Array<{ row: number; problem: ImportProblem }>
  duplicates: number
  missingColumns: ImportProblem[]
}

/** Rows sent to the server in one request. */
export const IMPORT_BATCH_SIZE = 100
export const IMPORT_MAX_ROWS = 10_000

const HEADERS: Record<ImportColumn, string[]> = {
  name: ['اسم المريض', 'الاسم', 'اسم', 'المريض', 'الاسم بالكامل', 'name', 'patient name', 'full name', 'patient'],
  phone: ['رقم الهاتف', 'الهاتف', 'رقم الموبايل', 'الموبايل', 'موبايل', 'تليفون', 'التليفون', 'رقم التليفون', 'هاتف', 'phone', 'mobile', 'phone number', 'mobile number', 'tel'],
  age: ['السن', 'العمر', 'سن', 'عمر', 'age'],
  birthDate: ['تاريخ الميلاد', 'الميلاد', 'birth date', 'birthdate', 'date of birth', 'dob'],
  gender: ['النوع', 'الجنس', 'gender', 'sex'],
  previousFileNumber: ['رقم الملف', 'رقم الملف القديم', 'كود المريض', 'كود', 'رقم المريض', 'file number', 'file no', 'patient code', 'code'],
  notes: ['ملاحظات', 'الملاحظات', 'التشخيص', 'التاريخ المرضي', 'notes', 'diagnosis', 'history'],
}

const headerKey = (v: unknown) => normalizeSearchText(String(v ?? '')).replace(/[:*_./\\-]+/g, ' ').replace(/\s+/g, ' ').trim()
const HEADER_LOOKUP = new Map<string, ImportColumn>(
  (Object.entries(HEADERS) as Array<[ImportColumn, string[]]>).flatMap(([col, names]) => names.map((n) => [headerKey(n), col] as const)),
)

const text = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

/** Accepts local, international and "Excel dropped the zero" numbers. */
export function normalizeImportPhone(raw: unknown): string {
  // A cell may hold two numbers ("010... / 011..."): the first one is used.
  const first = normalizePhoneDigits(String(raw ?? '')).split(/[/\\,،;|\n]|\s-\s/)[0].replace(/^'/, '').trim()
  const plus = first.startsWith('+') || first.startsWith('00')
  const digits = first.replace(/\D/g, '').replace(/^00/, '')
  if (!plus && /^0?1[0125]\d{8}$/.test(digits)) return formatToE164(digits)
  if (/^20/.test(digits)) return /^201[0125]\d{8}$/.test(digits) ? `+${digits}` : ''
  if (plus && /^[1-9]\d{8,14}$/.test(digits)) return `+${digits}`
  return ''
}

export function normalizeImportAge(raw: unknown): string {
  const m = normalizePhoneDigits(String(raw ?? '')).match(/^\s*(\d{1,3})(?:\.0+)?(?=\s|$)/)
  return m && Number(m[1]) <= 120 ? String(Number(m[1])) : ''
}

export function normalizeImportDate(raw: unknown): string {
  const s = normalizePhoneDigits(String(raw ?? '')).trim()
  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/)
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : dmy ? [dmy[3], dmy[2], dmy[1]] : ['', '', '']
  if (!y) return ''
  const out = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  const t = new Date(`${out}T00:00:00Z`)
  return !Number.isNaN(t.valueOf()) && t.toISOString().slice(0, 10) === out && Number(y) >= 1900 && t.valueOf() <= Date.now() ? out : ''
}

function normalizeImportGender(raw: unknown): PatientImportRow['gender'] {
  const g = normalizeSearchText(String(raw ?? ''))
  if (['ذكر', 'ولد', 'رجل', 'male', 'm'].includes(g)) return 'ذكر'
  if (['انثي', 'بنت', 'سيده', 'female', 'f'].includes(g)) return 'أنثى'
  return ''
}

/** Same rule on the browser and the server; null when the row cannot be saved. */
export function cleanImportRow(raw: Partial<Record<ImportColumn, unknown>>): { row: PatientImportRow } | { problem: ImportProblem } {
  const name = text(raw.name, 120)
  if (name.length < 2 || !/\p{L}/u.test(name)) return { problem: 'name' }
  const phone = normalizeImportPhone(raw.phone)
  if (!phone) return { problem: 'phone' }
  return {
    row: {
      name,
      phone,
      age: normalizeImportAge(raw.age),
      birthDate: normalizeImportDate(raw.birthDate),
      gender: normalizeImportGender(raw.gender),
      previousFileNumber: text(raw.previousFileNumber, 40),
      notes: String(raw.notes ?? '').trim().slice(0, 1000),
    },
  }
}

/** One person = phone + name, so a family can share one mobile. */
export function importPatientKey(name: unknown, phone: unknown): string {
  return `${normalizePhoneDigits(String(phone ?? '')).replace(/\D/g, '').slice(-10)}|${normalizeSearchText(String(name ?? ''))}`
}

export function parsePatientSheet(sheet: string[][]): ParsedPatientSheet {
  const out: ParsedPatientSheet = { rows: [], rejected: [], duplicates: 0, missingColumns: [] }
  // The header may sit under a title row, so the first ten rows are checked.
  let headerAt = -1
  let cols: Partial<Record<ImportColumn, number>> = {}
  for (let i = 0; i < Math.min(10, sheet.length); i++) {
    const found: Partial<Record<ImportColumn, number>> = {}
    ;(sheet[i] || []).forEach((cell, c) => {
      const col = HEADER_LOOKUP.get(headerKey(cell))
      if (col && found[col] === undefined) found[col] = c
    })
    if (Object.keys(found).length > Object.keys(cols).length) { cols = found; headerAt = i }
  }
  if (cols.name === undefined) out.missingColumns.push('name')
  if (cols.phone === undefined) out.missingColumns.push('phone')
  if (out.missingColumns.length) return out

  const seen = new Set<string>()
  for (let i = headerAt + 1; i < sheet.length; i++) {
    const cells = sheet[i] || []
    if (!cells.some((c) => String(c ?? '').trim())) continue
    const raw: Partial<Record<ImportColumn, unknown>> = {}
    for (const [col, at] of Object.entries(cols) as Array<[ImportColumn, number]>) raw[col] = cells[at]
    const clean = cleanImportRow(raw)
    if ('problem' in clean) { out.rejected.push({ row: i + 1, problem: clean.problem }); continue }
    const key = importPatientKey(clean.row.name, clean.row.phone)
    if (seen.has(key)) { out.duplicates++; continue }
    seen.add(key)
    out.rows.push(clean.row)
  }
  return out
}
