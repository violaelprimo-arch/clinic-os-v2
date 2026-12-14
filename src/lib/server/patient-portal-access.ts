/**
 * Patient portal access by patient code (username) + mobile number (password).
 *
 * The mobile number is a weak secret (people share it freely), so this module
 * adds the protections the portal relies on:
 *  - per-code lockout after repeated wrong numbers,
 *  - per-IP lockout so nobody can sweep all 9,000 codes with one number,
 *  - clinic isolation: a code only exists inside its own clinic,
 *  - QR / file links carry a signed, expiring token, not just the code.
 */
import { signCompactMessage, verifyCompactMessage } from '@/lib/auth-crypto'
import {
  queryDocumentsByFields,
  readDocument,
  writeDocument,
} from '@/lib/server/firebase-rest'

export const PATIENT_FILE_LINK_PURPOSE = 'patient-file-link:v1'
/** QR / WhatsApp file links stay valid for 30 days after the booking. */
export const PATIENT_FILE_LINK_TTL_MS = 30 * 24 * 60 * 60 * 1000

export const CODE_MAX_FAILURES = 5
export const CODE_LOCK_MS = 15 * 60 * 1000
export const IP_MAX_FAILURES = 20
export const IP_WINDOW_MS = 60 * 60 * 1000

export function isValidPatientCode(code: unknown): code is string {
  return typeof code === 'string' && /^\d{4,6}$/.test(code)
}

/** Egyptian-friendly comparison form: digits only, 0-prefixed local number. */
export function normalizePortalPhone(raw: unknown): string {
  let digits = String(raw ?? '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/\D/g, '')
  if (digits.startsWith('00')) digits = digits.slice(2)
  if (digits.startsWith('20') && digits.length === 12) digits = '0' + digits.slice(2)
  if (digits.length === 10 && digits.startsWith('1')) digits = '0' + digits
  return digits
}

export function phonesMatch(a: unknown, b: unknown): boolean {
  const x = normalizePortalPhone(a)
  const y = normalizePortalPhone(b)
  return x.length >= 8 && x === y
}

/* ------------------------------------------------------------------------ */
/* Signed file link (QR)                                                     */
/* ------------------------------------------------------------------------ */

function linkMessage(clinicId: string, patientCode: string, expiresAt: number) {
  return `${clinicId}|${patientCode}|${expiresAt}`
}

/** Token format: `<expiry base36>.<22-char signature>` (kept short for the QR). */
export async function createPatientFileToken(params: {
  clinicId: string
  patientCode: string
  now?: number
  ttlMs?: number
}): Promise<string> {
  const expiresAt = Math.floor(((params.now ?? Date.now()) + (params.ttlMs ?? PATIENT_FILE_LINK_TTL_MS)) / 1000)
  const sig = await signCompactMessage(
    PATIENT_FILE_LINK_PURPOSE,
    linkMessage(params.clinicId, params.patientCode, expiresAt),
  )
  return `${expiresAt.toString(36)}.${sig}`
}

export async function verifyPatientFileToken(params: {
  clinicId: string
  patientCode: string
  token: unknown
  now?: number
}): Promise<{ valid: boolean; reason?: 'MALFORMED' | 'EXPIRED' | 'BAD_SIGNATURE' }> {
  const token = typeof params.token === 'string' ? params.token : ''
  const m = /^([0-9a-z]{1,10})\.([A-Za-z0-9_-]{22})$/.exec(token)
  if (!m) return { valid: false, reason: 'MALFORMED' }
  const expiresAt = parseInt(m[1], 36)
  if (!Number.isFinite(expiresAt)) return { valid: false, reason: 'MALFORMED' }
  const ok = await verifyCompactMessage(
    PATIENT_FILE_LINK_PURPOSE,
    linkMessage(params.clinicId, params.patientCode, expiresAt),
    m[2],
  )
  if (!ok) return { valid: false, reason: 'BAD_SIGNATURE' }
  if ((params.now ?? Date.now()) > expiresAt * 1000) return { valid: false, reason: 'EXPIRED' }
  return { valid: true }
}

export function buildPatientFilePath(slug: string, patientCode: string, token: string): string {
  return `/clinic/${encodeURIComponent(slug)}/patient/open?c=${encodeURIComponent(patientCode)}&t=${encodeURIComponent(token)}`
}

export function buildPatientLoginPath(slug: string, patientCode: string): string {
  return `/clinic/${encodeURIComponent(slug)}/patient/login?code=${encodeURIComponent(patientCode)}`
}

/* ------------------------------------------------------------------------ */
/* Lookup                                                                    */
/* ------------------------------------------------------------------------ */

export interface PortalStore {
  readDoc: (path: string) => Promise<any | null>
  writeDoc: (path: string, data: Record<string, any>, merge?: boolean) => Promise<unknown>
  queryByFields: (collection: string, filters: Record<string, string>, limit?: number) => Promise<any[]>
}

const firestorePortalStore: PortalStore = {
  readDoc: readDocument,
  writeDoc: writeDocument,
  queryByFields: queryDocumentsByFields,
}

let activeStore: PortalStore = firestorePortalStore
export function setPortalStoreForTesting(store: PortalStore | null) {
  activeStore = store || firestorePortalStore
}

export async function findClinicPatientByCode(clinicId: string, patientCode: string): Promise<any | null> {
  if (!clinicId || !isValidPatientCode(patientCode)) return null
  const rows = await activeStore.queryByFields('clinic_patients', { clinicId, patientCode }, 5)
  return rows.find((p: any) => p && p.archived !== true) || null
}

/* ------------------------------------------------------------------------ */
/* Lockout guard (persistent, so it holds across Worker isolates)            */
/* ------------------------------------------------------------------------ */

function guardId(raw: string): string {
  return raw.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 140)
}

async function hashIp(ip: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`portal-ip|${ip}`)))
  return [...digest.slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export interface GuardState {
  locked: boolean
  retryAfterSec: number
}

async function readGuard(path: string) {
  return (await activeStore.readDoc(path).catch(() => null)) || null
}

export async function getPortalLoginGuard(params: {
  clinicId: string
  patientCode: string
  ip: string
  now?: number
}): Promise<GuardState> {
  const now = params.now ?? Date.now()
  const [codeDoc, ipDoc] = await Promise.all([
    readGuard(`patient_login_guards/${guardId(`code_${params.clinicId}_${params.patientCode}`)}`),
    readGuard(`patient_login_guards/${guardId(`ip_${await hashIp(params.ip)}`)}`),
  ])
  const lockedUntil = Math.max(Number(codeDoc?.lockedUntil || 0), Number(ipDoc?.lockedUntil || 0))
  if (lockedUntil > now) {
    return { locked: true, retryAfterSec: Math.ceil((lockedUntil - now) / 1000) }
  }
  return { locked: false, retryAfterSec: 0 }
}

export async function recordPortalLoginFailure(params: {
  clinicId: string
  patientCode: string
  ip: string
  now?: number
}): Promise<GuardState> {
  const now = params.now ?? Date.now()
  const codePath = `patient_login_guards/${guardId(`code_${params.clinicId}_${params.patientCode}`)}`
  const ipPath = `patient_login_guards/${guardId(`ip_${await hashIp(params.ip)}`)}`
  const [codeDoc, ipDoc] = await Promise.all([readGuard(codePath), readGuard(ipPath)])

  const codeFailures = (Number(codeDoc?.lockedUntil || 0) > 0 && Number(codeDoc?.lockedUntil) <= now ? 0 : Number(codeDoc?.failures || 0)) + 1
  const codeLockedUntil = codeFailures >= CODE_MAX_FAILURES ? now + CODE_LOCK_MS : 0

  const ipWindowStart = Number(ipDoc?.windowStart || 0)
  const ipFresh = !ipWindowStart || now - ipWindowStart > IP_WINDOW_MS
  const ipFailures = (ipFresh ? 0 : Number(ipDoc?.failures || 0)) + 1
  const ipLockedUntil = ipFailures >= IP_MAX_FAILURES ? now + IP_WINDOW_MS : 0

  const nowIso = new Date(now).toISOString()
  await Promise.all([
    activeStore.writeDoc(codePath, {
      kind: 'code',
      clinicId: params.clinicId,
      failures: codeLockedUntil ? 0 : codeFailures,
      lockedUntil: codeLockedUntil,
      updatedAt: nowIso,
    }, true).catch(() => null),
    activeStore.writeDoc(ipPath, {
      kind: 'ip',
      failures: ipLockedUntil ? 0 : ipFailures,
      windowStart: ipFresh || ipLockedUntil ? now : ipWindowStart,
      lockedUntil: ipLockedUntil,
      updatedAt: nowIso,
    }, true).catch(() => null),
  ])

  const until = Math.max(codeLockedUntil, ipLockedUntil)
  return until ? { locked: true, retryAfterSec: Math.ceil((until - now) / 1000) } : { locked: false, retryAfterSec: 0 }
}

export async function clearPortalLoginFailures(params: { clinicId: string; patientCode: string }) {
  const codePath = `patient_login_guards/${guardId(`code_${params.clinicId}_${params.patientCode}`)}`
  await activeStore.writeDoc(codePath, { failures: 0, lockedUntil: 0, updatedAt: new Date().toISOString() }, true).catch(() => null)
}
