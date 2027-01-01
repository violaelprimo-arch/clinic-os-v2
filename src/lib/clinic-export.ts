import { importPatientKey } from '@/lib/patient-import'

type Doc = Record<string, any>

export interface ClinicExport {
  patients: Array<{ code: string; name: string; phone: string; age: string; birthDate: string; gender: string; visits: number; lastVisit: string; previousFileNumber: string; notes: string }>
  visits: Array<{ date: string; name: string; phone: string; service: string; branch: string; status: string; complaint: string; diagnosis: string; price: number; paymentStatus: string }>
  prescriptions: Array<{ date: string; name: string; phone: string; diagnosis: string; drugs: string; instructions: string; followUpDate: string }>
}

const s = (v: unknown) => String(v ?? '').trim()
const byDateDesc = (a: { date: string }, b: { date: string }) => b.date.localeCompare(a.date)

/** Flat, readable rows of everything a clinic needs to take with it. */
export function buildClinicExport(input: { files: Doc[]; visits: Doc[]; prescriptions: Doc[] }): ClinicExport {
  const patients = new Map<string, ClinicExport['patients'][number]>()
  for (const f of input.files) {
    if (f.archived) continue
    patients.set(importPatientKey(f.name, f.phone), {
      code: s(f.patientCode), name: s(f.name), phone: s(f.phone), age: s(f.age), birthDate: s(f.birthDate), gender: s(f.gender),
      visits: 0, lastVisit: '', previousFileNumber: s(f.previousFileNumber), notes: s(f.importedNotes),
    })
  }
  for (const v of input.visits) {
    if (!v.patientName && !v.phone) continue
    const key = importPatientKey(v.patientName, v.phone)
    const p = patients.get(key) || {
      code: s(v.patientCode), name: s(v.patientName), phone: s(v.phone), age: s(v.age), birthDate: s(v.birthDate || v.dob), gender: s(v.gender),
      visits: 0, lastVisit: '', previousFileNumber: '', notes: '',
    }
    if (v.status !== 'cancelled' && v.status !== 'no_show') {
      p.visits++
      if (s(v.date) > p.lastVisit) p.lastVisit = s(v.date)
    }
    patients.set(key, p)
  }
  return {
    patients: [...patients.values()].sort((a, b) => a.name.localeCompare(b.name, 'ar')),
    visits: input.visits.map((v) => ({
      date: s(v.date), name: s(v.patientName), phone: s(v.phone), service: s(v.serviceName), branch: s(v.branchName), status: s(v.status),
      complaint: s(v.chiefComplaint), diagnosis: s(v.diagnosis), price: Number(v.servicePrice) || 0, paymentStatus: s(v.paymentStatus),
    })).sort(byDateDesc),
    prescriptions: input.prescriptions.map((r) => ({
      date: s(r.date), name: s(r.patientName), phone: s(r.patientPhone), diagnosis: s(r.diagnosis),
      drugs: (Array.isArray(r.drugs) ? r.drugs : [])
        .map((d: Doc) => [d?.name, d?.dosage || d?.dose, d?.frequency, d?.duration, d?.notes || d?.instructions].map(s).filter(Boolean).join(' - '))
        .filter(Boolean).join('\n'),
      instructions: s(r.instructions), followUpDate: s(r.followUpDate),
    })).sort(byDateDesc),
  }
}
