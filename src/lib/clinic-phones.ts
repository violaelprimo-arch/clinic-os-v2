/**
 * Clinic contact numbers with an optional short note per number
 * (e.g. "للطوارئ فقط"). Stored as clinic.clinicPhoneEntries; older clinics only
 * have clinicPhones / clinicPhone, which read back as entries with no note.
 */
export interface ClinicPhoneEntry {
  phone: string
  note: string
}

type ClinicLike = {
  clinicPhoneEntries?: unknown
  clinicPhones?: unknown
  clinicPhone?: unknown
} | null | undefined

export function readClinicPhoneEntries(clinic: ClinicLike): ClinicPhoneEntry[] {
  const raw = clinic?.clinicPhoneEntries
  if (Array.isArray(raw)) {
    const entries = raw
      .map((e: any) => ({ phone: String(e?.phone ?? '').trim(), note: String(e?.note ?? '').trim() }))
      .filter((e) => e.phone)
    if (entries.length > 0) return entries
  }
  const phones = Array.isArray(clinic?.clinicPhones) ? clinic.clinicPhones : []
  const list = phones.map((p) => String(p ?? '').trim()).filter(Boolean)
  if (list.length === 0 && clinic?.clinicPhone) list.push(String(clinic.clinicPhone).trim())
  return list.filter(Boolean).map((phone) => ({ phone, note: '' }))
}

const phoneKey = (p: string) => p.replace(/\D/g, '').slice(-9)

/** The note saved for this number (matched on its last 9 digits), or ''. */
export function clinicPhoneNote(clinic: ClinicLike, phone: string | null | undefined): string {
  const key = phoneKey(String(phone || ''))
  if (key.length < 6) return ''
  return readClinicPhoneEntries(clinic).find((e) => phoneKey(e.phone) === key)?.note || ''
}
