/**
 * Lab identity and report design, set by the platform owner for each clinic
 * (`clinics/{id}.labSettings`). Everything is optional: an empty value means
 * "use the clinic's own", so a clinic without settings prints as before.
 * Pure data and functions: no React, no Firestore.
 */

export type LabReportMode = 'standard' | 'custom' | 'letterhead'
export type LabReportStyle = 'classic' | 'modern' | 'minimal'
export type LabReportLanguage = 'both' | 'ar' | 'en'

export interface LabReportDesign {
  /** standard = built-in design, custom = uploaded sheet, letterhead = paper that is already printed. */
  mode: LabReportMode
  templateUrl: string
  /** Free space in millimetres around the results on a custom sheet or letterhead. */
  topSpace: number
  bottomSpace: number
  sideSpace: number
  style: LabReportStyle
  /** Empty = the clinic's primary color. */
  accentColor: string
  pageSize: 'a4' | 'a5'
  language: LabReportLanguage
  showHeader: boolean
  showFooter: boolean
  showCode: boolean
  showFlags: boolean
  showImages: boolean
  showSignature: boolean
  /** The patient's previous value beside each result. */
  showPrevious: boolean
  /** QR that opens the saved result, to check the paper was not changed. */
  showVerify: boolean
  headerNote: string
  footerNote: string
  signerName: string
  signerTitle: string
  signatureUrl: string
  stampUrl: string
}

export interface LabSettings {
  name: string
  logoUrl: string
  phone: string
  address: string
  license: string
  stickerSize: 'thermal80' | 'label50x30'
  stickerShowName: boolean
  /** Message the patient on WhatsApp as soon as a result is approved. */
  autoSendResults: boolean
  /** Alert the doctor as soon as a critical result is approved. */
  criticalAlerts: boolean
  report: LabReportDesign
}

export const DEFAULT_LAB_REPORT_DESIGN: LabReportDesign = {
  mode: 'standard',
  templateUrl: '',
  topSpace: 50,
  bottomSpace: 25,
  sideSpace: 12,
  style: 'classic',
  accentColor: '',
  pageSize: 'a4',
  language: 'both',
  showHeader: true,
  showFooter: true,
  showCode: true,
  showFlags: true,
  showImages: true,
  showSignature: true,
  showPrevious: true,
  showVerify: true,
  headerNote: '',
  footerNote: '',
  signerName: '',
  signerTitle: '',
  signatureUrl: '',
  stampUrl: '',
}

export const DEFAULT_LAB_SETTINGS: LabSettings = {
  name: '',
  logoUrl: '',
  phone: '',
  address: '',
  license: '',
  stickerSize: 'thermal80',
  stickerShowName: true,
  autoSendResults: true,
  criticalAlerts: true,
  report: DEFAULT_LAB_REPORT_DESIGN,
}

const text = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '')
const url = (v: unknown) => (typeof v === 'string' && /^(https?:\/\/|\/)/.test(v.trim()) ? v.trim() : '')
const mm = (v: unknown, fallback: number, max: number) =>
  v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? fallback : Math.min(max, Math.max(0, Number(v)))
const one = <T extends string>(v: unknown, options: readonly T[], fallback: T): T =>
  options.includes(v as T) ? (v as T) : fallback

export function normalizeLabReportDesign(raw: unknown): LabReportDesign {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const d = DEFAULT_LAB_REPORT_DESIGN
  return {
    mode: one(r.mode, ['standard', 'custom', 'letterhead'], d.mode),
    templateUrl: url(r.templateUrl),
    topSpace: mm(r.topSpace, d.topSpace, 120),
    bottomSpace: mm(r.bottomSpace, d.bottomSpace, 80),
    sideSpace: mm(r.sideSpace, d.sideSpace, 40),
    style: one(r.style, ['classic', 'modern', 'minimal'], d.style),
    accentColor: /^#[0-9a-f]{6}$/i.test(String(r.accentColor || '')) ? String(r.accentColor) : '',
    pageSize: one(r.pageSize, ['a4', 'a5'], d.pageSize),
    language: one(r.language, ['both', 'ar', 'en'], d.language),
    showHeader: r.showHeader !== false,
    showFooter: r.showFooter !== false,
    showCode: r.showCode !== false,
    showFlags: r.showFlags !== false,
    showImages: r.showImages !== false,
    showSignature: r.showSignature !== false,
    showPrevious: r.showPrevious !== false,
    showVerify: r.showVerify !== false,
    headerNote: text(r.headerNote),
    footerNote: text(r.footerNote),
    signerName: text(r.signerName, 100),
    signerTitle: text(r.signerTitle, 100),
    signatureUrl: url(r.signatureUrl),
    stampUrl: url(r.stampUrl),
  }
}

export function normalizeLabSettings(raw: unknown): LabSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    name: text(r.name, 100),
    logoUrl: url(r.logoUrl),
    phone: text(r.phone, 40),
    address: text(r.address),
    license: text(r.license, 60),
    stickerSize: one(r.stickerSize, ['thermal80', 'label50x30'], 'thermal80'),
    stickerShowName: r.stickerShowName !== false,
    autoSendResults: r.autoSendResults !== false,
    criticalAlerts: r.criticalAlerts !== false,
    report: normalizeLabReportDesign(r.report),
  }
}

/** The uploaded lab sheet, or the clinic's prescription sheet when the lab has none. */
export function labSheetUrl(clinic: Record<string, any> | null | undefined, design: LabReportDesign): string {
  return design.templateUrl || url(clinic?.prescriptionTemplateUrl)
}

/** Name printed on reports, stickers and shown at the top of the lab. */
export function labDisplayName(clinic: Record<string, any> | null | undefined): string {
  return normalizeLabSettings(clinic?.labSettings).name.trim() || String(clinic?.clinicName || '')
}

export interface SizedItem {
  /** Height on paper in millimetres. */
  height: number
}

/**
 * Splits report content into pages. `tail` is the space the signature needs
 * on the last page; if it does not fit there, the last items move to a new
 * page with it so a signature never stands on an empty sheet.
 */
export function paginateReport<T extends SizedItem>(items: T[], capacity: number, tail = 0): T[][] {
  const pages: T[][] = [[]]
  let used = 0
  for (const item of items) {
    if (pages[pages.length - 1].length && used + item.height > capacity) {
      pages.push([])
      used = 0
    }
    pages[pages.length - 1].push(item)
    used += item.height
  }
  if (tail > 0 && used + tail > capacity) {
    const last = pages[pages.length - 1]
    const moved: T[] = []
    while (last.length > 1 && used + tail > capacity) {
      const item = last.pop()!
      moved.unshift(item)
      used -= item.height
    }
    if (moved.length) pages.push(moved)
  }
  return pages
}

/** Cuts long text into paragraphs that can move between pages one by one. */
export function splitReportText(value: string, maxChars = 600): string[] {
  const out: string[] = []
  for (const line of value.replace(/\r/g, '').split('\n')) {
    let rest = line
    while (rest.length > maxChars) {
      const cut = rest.lastIndexOf(' ', maxChars)
      const at = cut > maxChars / 2 ? cut : maxChars
      out.push(rest.slice(0, at))
      rest = rest.slice(at).trimStart()
    }
    out.push(rest)
  }
  while (out.length && !out[out.length - 1].trim()) out.pop()
  return out
}
