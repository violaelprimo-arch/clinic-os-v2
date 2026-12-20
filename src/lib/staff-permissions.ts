import {
  normalizeLabPermissions,
  normalizePatientPrivacySettings,
  type PatientPrivacySettings,
} from './clinic-erp'

/**
 * Sections a doctor can grant to an assistant account. Ids match the admin
 * sidebar items so one list drives the settings form, the navigation, the
 * route guards and the server checks.
 */
export const ASSISTANT_SECTION_IDS = [
  'appointments',
  'patients',
  'prescriptions',
  'drugs',
  'lab',
  'inventory',
  'accounts',
  'finance',
] as const

export type AssistantSectionId = typeof ASSISTANT_SECTION_IDS[number]

/** Sections that reveal money. Without one of them no amount is shown. */
export const MONEY_SECTION_IDS = ['accounts', 'finance'] as const

const KNOWN_SECTIONS = new Set<string>(ASSISTANT_SECTION_IDS)

export function normalizeAssistantSections(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map(String).filter((id) => KNOWN_SECTIONS.has(id)))]
}

export interface StaffAccess {
  /** Sections the account may open (doctors get every section). */
  sections: string[]
  /** Patient-data visibility for the account. */
  privacy: PatientPrivacySettings
  /** False hides every money amount on this account's screens. */
  canViewFinancials: boolean
}

const FULL_ACCESS: StaffAccess = {
  sections: [...ASSISTANT_SECTION_IDS],
  privacy: normalizePatientPrivacySettings(null),
  canViewFinancials: true,
}

/**
 * Effective access for a signed-in staff account. An assistant account that
 * has its own `permissions` / `patientPrivacy` uses them; otherwise it falls
 * back to the clinic-wide defaults. Lab accounts follow `labPermissions`.
 */
export function resolveStaffAccess(
  clinic: Record<string, any> | null | undefined,
  role: string | null | undefined,
  account?: Record<string, any> | null,
): StaffAccess {
  if (role === 'doctor' || role === 'owner') return { ...FULL_ACCESS, sections: [...FULL_ACCESS.sections] }
  const source = clinic || {}
  if (role === 'lab') {
    const lab = normalizeLabPermissions(source.labPermissions)
    return {
      sections: ['lab'],
      privacy: normalizePatientPrivacySettings({
        showPatientName: lab.showPatientName,
        showPatientPhone: lab.showPatientPhone,
        showPatientCode: lab.showPatientCode,
      }),
      canViewFinancials: lab.modules.includes('accounts') || lab.modules.includes('finance'),
    }
  }
  if (role !== 'assistant') {
    return { sections: [], privacy: normalizePatientPrivacySettings({
      showPatientName: false, showPatientPhone: false, showPatientCode: false,
      showBookingHistory: false, allowOpenMedicalFile: false, allowViewPrescriptions: false,
      allowViewLabResults: false, allowEditPatient: false,
    }), canViewFinancials: false }
  }
  const sections = Array.isArray(account?.permissions)
    ? normalizeAssistantSections(account!.permissions)
    : Array.isArray(source.assistantPermissions)
      ? normalizeAssistantSections(source.assistantPermissions)
      : ['appointments']
  const privacy = account?.patientPrivacy && typeof account.patientPrivacy === 'object'
    ? normalizePatientPrivacySettings(account.patientPrivacy)
    : normalizePatientPrivacySettings(source.patientPrivacy)
  return {
    sections,
    privacy,
    canViewFinancials: sections.some((id) => (MONEY_SECTION_IDS as readonly string[]).includes(id)),
  }
}

/**
 * Finds the assistant account a queue socket was opened for (by the account
 * key stored on the socket) so its own permissions apply to live snapshots.
 */
export function findAssistantAccountByKey(
  clinic: Record<string, any> | null | undefined,
  accountKey: string | null | undefined,
): Record<string, any> | null {
  if (!clinic || !accountKey || accountKey === 'doctor') return null
  const key = accountKey.trim().toLowerCase()
  const candidates = [
    { email: clinic.assistantEmail, username: clinic.assistantUsername, id: 'primary-assistant' },
    ...(Array.isArray(clinic.assistants) ? clinic.assistants : []),
  ]
  return (candidates.find((a: any) => a && (
    String(a.id || '').toLowerCase() === key ||
    String(a.email || '').trim().toLowerCase() === key ||
    String(a.username || '').trim().toLowerCase() === key
  )) as Record<string, any> | undefined) || null
}

/** Client helper: reads the flag the server put on the staff clinic profile. */
export function canProfileViewFinancials(clinic: Record<string, any> | null | undefined): boolean {
  if (!clinic) return false
  const role = String(clinic.staffRole || '')
  if (role === 'doctor' || role === 'owner' || role === '') return clinic.canViewFinancials !== false
  return clinic.canViewFinancials === true
}
