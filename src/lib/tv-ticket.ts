/**
 * The code a patient follows on the waiting-room screen: C-1001 for the
 * clinic, L-1005 for the lab. The letters are fixed; the number is the
 * patient's file code, or the turn number when the code is missing or hidden.
 */
import type { TvPrivacyDisplayMode } from './tv-config'

export type TvDestination = 'clinic' | 'lab'

export interface TvTicket {
  label: string
  /** The part after the letter. */
  number: string
  /** False when the number is a turn number. */
  isPatientCode: boolean
}

const PREFIX: Record<TvDestination, string> = { clinic: 'C', lab: 'L' }
const SPOKEN_PREFIX: Record<TvDestination, string> = { clinic: 'سي', lab: 'إل' }

/** Bumped with the redesign: settings saved before it carry old defaults the doctor never chose. */
export const TV_LAYOUT_VERSION = 2

/**
 * "Turn only" was the silent default of the old screen, so it only counts as
 * the doctor's choice when it was saved from the new settings form.
 */
export function resolveTvPrivacyMode(settings: Record<string, any> | null | undefined): TvPrivacyDisplayMode {
  const mode = settings?.displayPrivacyMode
  if (mode === 'patient_name' || mode === 'patient_code') return mode
  if (mode === 'turn_only' && settings?.layoutVersion === TV_LAYOUT_VERSION) return mode
  return settings?.showPatientName === true ? 'patient_name' : 'patient_code'
}

function turnOf(p: Record<string, any>): string {
  const raw = p.queue_number ?? p.queueNumber ?? p.labQueueNumber ?? p.turnNumber ?? p.orderNumber
  return raw === undefined || raw === null || raw === '' ? '' : String(raw)
}

export function getTvTicket(
  p: Record<string, any> | null | undefined,
  destination: TvDestination,
  mode: TvPrivacyDisplayMode,
): TvTicket | null {
  if (!p) return null
  // A masked code ("••••") has no digits, so it falls through to the turn number.
  const code = String(p.patientCode ?? '').trim().replace(/^[A-Za-z]+[-\s]*/, '')
  const isPatientCode = mode !== 'turn_only' && /\d/.test(code)
  const number = isPatientCode ? code : turnOf(p) || '1'
  return { label: `${PREFIX[destination]}-${number}`, number, isPatientCode }
}

/** What the Arabic voice says for a patient-code ticket, e.g. "سي 1001". */
export function spokenTvTicket(ticket: TvTicket, destination: TvDestination): string {
  return `${SPOKEN_PREFIX[destination]} ${ticket.number}`
}

export type TvNextItem = { destination: TvDestination; item: Record<string, any> }

/** Alternates clinic and lab so both rooms are visible; each keeps its own order. */
export function mergeTvNext(clinic: Record<string, any>[], lab: Record<string, any>[], limit: number): TvNextItem[] {
  const out: TvNextItem[] = []
  for (let i = 0; i < Math.max(clinic.length, lab.length) && out.length < limit; i++) {
    if (clinic[i]) out.push({ destination: 'clinic', item: clinic[i] })
    if (lab[i] && out.length < limit) out.push({ destination: 'lab', item: lab[i] })
  }
  return out
}

/** The most recent call is the big one; the other room moves to the small box. */
export function pickTvHero(
  clinic: Record<string, any> | null,
  lab: Record<string, any> | null,
): { hero: TvNextItem | null; other: TvNextItem | null } {
  const c: TvNextItem | null = clinic && { destination: 'clinic', item: clinic }
  const l: TvNextItem | null = lab && { destination: 'lab', item: lab }
  if (!c || !l) return { hero: c || l, other: null }
  const at = (p: Record<string, any>) => Date.parse(p.calledAt || p.startedAt || '') || 0
  return at(l.item) > at(c.item) ? { hero: l, other: c } : { hero: c, other: l }
}

type Rgb = [number, number, number]
const toHex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
const mix = (a: Rgb, b: Rgb, amount: number) => a.map((v, i) => v + (b[i] - v) * amount) as Rgb
const luminance = (c: Rgb) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function contrastWithWhite(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  return 1.05 / (luminance([n >> 16, (n >> 8) & 255, n & 255]) + 0.05)
}

/** Screen colours from the clinic colour, darkened when needed so white text stays readable from a distance. */
export function buildTvPalette(color: string | undefined, dark = false) {
  const valid = /^#[0-9a-f]{6}$/i.test(color || '') ? color! : '#087CF4'
  const n = parseInt(valid.slice(1), 16)
  const base: Rgb = [n >> 16, (n >> 8) & 255, n & 255]
  const night: Rgb = [4, 18, 43]
  const white: Rgb = [255, 255, 255]
  let panel = mix(base, night, 0.18)
  for (let i = 0; i < 12 && contrastWithWhite(toHex(panel)) < 5; i++) panel = mix(panel, night, 0.12)
  const bg = dark ? mix(night, panel, 0.12) : white
  const ink = dark ? white : mix(panel, night, 0.45)
  // The panel runs from the clinic colour into the site's own navy; the default blue gets the brand cyan as its light.
  const glow: Rgb = valid.toUpperCase() === '#087CF4' ? [2, 207, 243] : mix(base, white, 0.4)
  return {
    panelDeep: toHex(mix(panel, [6, 26, 56], 0.8)),
    glow: toHex(glow),
    accent: dark ? toHex(mix(base, white, 0.25)) : toHex(contrastWithWhite(valid) < 3 ? panel : base),
    panel: toHex(panel),
    bg: toHex(bg),
    ink: toHex(ink),
    muted: toHex(mix(ink, bg, 0.3)),
    tint: toHex(mix(bg, base, dark ? 0.16 : 0.09)),
    line: toHex(mix(bg, base, 0.28)),
  }
}
