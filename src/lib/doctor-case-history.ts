/**
 * Pure helpers that turn a patient's past appointments and lab results into
 * the short "case history" the doctor sees at a glance: last visit, last lab
 * result and vital-sign trends. No I/O here so it can be unit-tested.
 */

export interface LastVisitSummary {
  appointmentId: string
  date: string
  diagnosis: string
  complaint: string
  drugs: string[]
}

export interface LastLabSummary {
  date: string
  testNames: string[]
  /** Abnormal rows first, e.g. "HbA1c 8.1 % ↑". Never more than 3. */
  highlights: string[]
  abnormalCount: number
  isRadiology: boolean
}

export interface VitalsPoint {
  date: string
  systolic: number | null
  diastolic: number | null
  glucose: number | null
  weight: number | null
  pulse: number | null
}

export interface CaseHistory {
  lastVisit: LastVisitSummary | null
  lastLab: LastLabSummary | null
  vitals: VitalsPoint[]
  visitsCount: number
}

export const EMPTY_CASE_HISTORY: CaseHistory = { lastVisit: null, lastLab: null, vitals: [], visitsCount: 0 }

type AnyRecord = Record<string, any>

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(String(value).replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : null
}

function drugName(d: unknown): string {
  if (!d) return ''
  if (typeof d === 'string') return d.trim()
  const r = d as AnyRecord
  return String(r.name || r.commercialName || r.drugName || '').trim()
}

/** Most recent completed visit that is not the current one. `visits` may be in any order. */
export function buildLastVisitSummary(visits: AnyRecord[], currentAppointmentId?: string | null): LastVisitSummary | null {
  const prior = visits
    .filter((v) => v && v.id !== currentAppointmentId && String(v.status || '') === 'completed')
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0]
  if (!prior) return null
  const drugs = (Array.isArray(prior.drugs) ? prior.drugs : Array.isArray(prior.prescriptionDrugs) ? prior.prescriptionDrugs : [])
    .map(drugName)
    .filter(Boolean)
  return {
    appointmentId: String(prior.id || ''),
    date: String(prior.date || ''),
    diagnosis: String(prior.diagnosis || '').trim(),
    complaint: String(prior.chiefComplaint || '').trim(),
    drugs,
  }
}

/** Oldest → newest, one point per visit that has at least one measured vital. */
export function buildVitalsSeries(visits: AnyRecord[], limit = 12): VitalsPoint[] {
  const points = visits
    .filter((v) => v && v.vitalSigns && typeof v.vitalSigns === 'object' && String(v.status || '') !== 'cancelled')
    .map((v): VitalsPoint => {
      const vs = v.vitalSigns as AnyRecord
      return {
        date: String(v.date || ''),
        systolic: num(vs.bloodPressureSystolic),
        diastolic: num(vs.bloodPressureDiastolic),
        glucose: num(vs.glucoseLevel),
        weight: num(vs.weightKg),
        pulse: num(vs.heartRate),
      }
    })
    .filter((p) => p.date && (p.systolic || p.diastolic || p.glucose || p.weight || p.pulse))
    .sort((a, b) => a.date.localeCompare(b.date))
  // One point per day: keep the last reading of a date.
  const byDate = new Map<string, VitalsPoint>()
  for (const p of points) byDate.set(p.date, p)
  return Array.from(byDate.values()).slice(-limit)
}

const FLAG_ARROW: Record<string, string> = { high: '↑', low: '↓', critical: '‼' }

export function summarizeLabResult(result: AnyRecord | null | undefined): LastLabSummary | null {
  if (!result) return null
  const rows: AnyRecord[] = Array.isArray(result.rows) ? result.rows : []
  const abnormal = rows.filter((r) => r && (r.critical || (r.flag && r.flag !== 'normal')))
  const ordered = [...abnormal, ...rows.filter((r) => !abnormal.includes(r))]
  const highlights = ordered
    .filter((r) => r && r.parameter && String(r.value ?? '').trim())
    .slice(0, 3)
    .map((r) => {
      const arrow = r.critical ? FLAG_ARROW.critical : FLAG_ARROW[String(r.flag || '')] || ''
      return `${String(r.parameter).trim()} ${String(r.value).trim()}${r.unit ? ` ${String(r.unit).trim()}` : ''}${arrow ? ` ${arrow}` : ''}`
    })
  const isRadiology = result.resultType === 'radiology'
  if (isRadiology && result.radiologyImpression) highlights.unshift(String(result.radiologyImpression).trim().slice(0, 120))
  return {
    date: String(result.approvedAt || result.issuedAt || '').slice(0, 10),
    testNames: Array.isArray(result.testNames) ? result.testNames.map(String) : [],
    highlights: highlights.slice(0, 3),
    abnormalCount: abnormal.length,
    isRadiology,
  }
}

/** Minutes, rounded; null when not computable. */
export function minutesBetween(fromIso: string | number | null | undefined, toMs: number): number | null {
  if (!fromIso) return null
  const from = typeof fromIso === 'number' ? fromIso : Date.parse(String(fromIso))
  if (!Number.isFinite(from)) return null
  return Math.max(0, Math.round((toMs - from) / 60000))
}

export interface QueuePace {
  /** Current consultation minutes over the clinic average (0 when on time). */
  overByMin: number
  waitingCount: number
  /** Expected minutes to see everyone waiting, using the average. */
  remainingMin: number
  /** Longest wait among waiting patients, in minutes. */
  longestWaitMin: number
}

export function computeQueuePace(params: {
  avgConsultMin: number
  currentElapsedMin: number | null
  waitingCreatedAt: Array<string | number | null | undefined>
  nowMs: number
}): QueuePace {
  const avg = params.avgConsultMin > 0 ? params.avgConsultMin : 12
  const waitingCount = params.waitingCreatedAt.length
  const longestWaitMin = params.waitingCreatedAt.reduce<number>((max, t) => {
    const m = minutesBetween(t ?? null, params.nowMs)
    return m !== null && m > max ? m : max
  }, 0)
  const elapsed = params.currentElapsedMin ?? 0
  const overByMin = Math.max(0, Math.round(elapsed - avg))
  const currentLeft = params.currentElapsedMin === null ? 0 : Math.max(0, avg - elapsed)
  return {
    overByMin,
    waitingCount,
    remainingMin: Math.round(currentLeft + waitingCount * avg),
    longestWaitMin,
  }
}

export interface FrequentDrug {
  name: string
  dosage: string
  duration: string
  count: number
}

/**
 * The drugs this clinic writes most, with the dose/duration used most often for
 * each, so one tap adds a complete line. Names are grouped case-insensitively.
 */
export function tallyFrequentDrugs(prescriptions: AnyRecord[], limit = 10): FrequentDrug[] {
  const byName = new Map<string, { name: string; count: number; dosages: Map<string, number>; durations: Map<string, number> }>()
  for (const rx of prescriptions) {
    const drugs = Array.isArray(rx?.drugs) ? rx.drugs : []
    for (const d of drugs) {
      const name = drugName(d)
      if (!name) continue
      const key = name.toLowerCase().replace(/\s+/g, ' ')
      const entry = byName.get(key) || { name, count: 0, dosages: new Map(), durations: new Map() }
      entry.count += 1
      const dosage = String((d as AnyRecord)?.dosage || '').trim()
      const duration = String((d as AnyRecord)?.duration || '').trim()
      if (dosage) entry.dosages.set(dosage, (entry.dosages.get(dosage) || 0) + 1)
      if (duration) entry.durations.set(duration, (entry.durations.get(duration) || 0) + 1)
      byName.set(key, entry)
    }
  }
  const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || ''
  return [...byName.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((e) => ({ name: e.name, dosage: top(e.dosages), duration: top(e.durations), count: e.count }))
}
