/**
 * Scoped prescription draft key & deterministic document ID generator.
 * Guarantees drafts never leak or mix across clinics, branches, doctors, patients, or visits.
 */

export interface PrescriptionDraftScopeInput {
  clinicId?: string | null
  slug?: string | null
  branchId?: string | null
  doctorIdentifier?: string | null
  patientId?: string | null
  patientPhone?: string | null
  appointmentId?: string | null
}

function normalizeScopePart(value: string | null | undefined, fallback: string): string {
  const cleaned = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
  return cleaned || fallback
}

function normalizePhonePart(phone: string | null | undefined): string {
  const digits = String(phone || '').replace(/\D/g, '')
  if (!digits) return ''
  return digits.slice(-10)
}

/**
 * Deterministic 64-bit FNV-1a dual-lane hex digest usable synchronously in browser,
 * Node.js tests, and Cloudflare Workers without node:crypto.
 */
export function hashScopeString(input: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i)
    h1 ^= code
    h1 = Math.imul(h1, 0x01000193) >>> 0
    h2 ^= code + ((i + 1) * 31)
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`
}

export function buildPrescriptionDraftScope(input: PrescriptionDraftScopeInput): {
  scopeKey: string
  docId: string
  clinicPart: string
  branchPart: string
  doctorPart: string
  patientPart: string
  appointmentPart: string
} {
  const clinicPart = normalizeScopePart(input.clinicId || input.slug, 'unknown_clinic')
  const branchPart = normalizeScopePart(
    input.branchId && input.branchId !== 'all' ? input.branchId : 'main',
    'main',
  )
  const doctorPart = normalizeScopePart(input.doctorIdentifier, 'primary_doctor')
  const phoneDigits = normalizePhonePart(input.patientPhone)
  const patientPart = normalizeScopePart(
    input.patientId || (phoneDigits ? `ph_${phoneDigits}` : ''),
    'unassigned_patient',
  )
  const appointmentPart = normalizeScopePart(input.appointmentId, 'standalone_visit')

  const scopeKey = [
    'rx_draft_v2',
    clinicPart,
    branchPart,
    doctorPart,
    patientPart,
    appointmentPart,
  ].join('::')

  const safeClinicPrefix = clinicPart.replace(/[^a-z0-9_-]/g, '').slice(0, 20) || 'clinic'
  const docId = `rxd_${safeClinicPrefix}_${hashScopeString(scopeKey)}`

  return {
    scopeKey,
    docId,
    clinicPart,
    branchPart,
    doctorPart,
    patientPart,
    appointmentPart,
  }
}

export function buildLabOrderIdempotencyKey(params: {
  clinicId: string
  prescriptionId?: string | null
  appointmentId?: string | null
  testIds: string[]
}): string {
  const sortedTests = [...params.testIds]
    .map((id) => String(id || '').trim())
    .filter(Boolean)
    .sort()
  const raw = [
    params.clinicId.trim(),
    String(params.prescriptionId || '').trim() || 'no_rx',
    String(params.appointmentId || '').trim() || 'no_appt',
    sortedTests.join(','),
  ].join('|')
  return `lab_rx_${hashScopeString(raw)}`
}
