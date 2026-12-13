export interface RadiologyOrderItem {
  id: string
  name: string
  type?: 'lab' | 'radiology'
  testId?: string
  testCode?: string
  price?: number
  sampleType?: string
  region?: string
  instructions?: string
  notes?: string
  urgency?: 'routine' | 'urgent'
}

export interface PrescriptionDrugEntry {
  id?: string | number
  name: string
  dosage?: string
  duration?: string
  notes?: string
  genericName?: string
  scientificName?: string
  activeIngredient?: string
}

export interface PrescriptionVitalSigns {
  bloodPressureSystolic?: string | number
  bloodPressureDiastolic?: string | number
  heartRate?: string | number
  temperature?: string | number
  glucoseLevel?: string | number
  weightKg?: string | number
}

export interface PrescriptionDraftPayload {
  patientName: string
  patientAge?: string
  patientPhone?: string
  patientId?: string
  appointmentId?: string
  branchId?: string
  diagnosis: string
  chiefComplaint: string
  medicalHistory: string
  followUpDate: string
  instructions: string
  notes: string
  drugs: PrescriptionDrugEntry[]
  radiologyOrders: RadiologyOrderItem[]
  linkedLabTestIds?: string[]
  vitalSigns?: PrescriptionVitalSigns
  includeVitalsInPrint?: boolean
  templateMode?: 'standard' | 'custom'
  pageSize?: 'a4' | 'a5'
  showHeaderFooter?: boolean
  printBackground?: boolean
  topOffset?: number
}

export function normalizeRadiologyOrders(raw: unknown): RadiologyOrderItem[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((entry: any, idx) => {
      if (!entry || typeof entry !== 'object') return null
      const name = String(entry.name || '').trim()
      if (!name) return null
      return {
        id: String(entry.id || `rad_${idx + 1}`).trim(),
        name,
        type: entry.type === 'lab' ? 'lab' : entry.type === 'radiology' ? 'radiology' : undefined,
        testId: entry.testId ? String(entry.testId).trim() : undefined,
        testCode: entry.testCode ? String(entry.testCode).trim() : undefined,
        price: typeof entry.price === 'number' && Number.isFinite(entry.price) ? entry.price : undefined,
        sampleType: entry.sampleType ? String(entry.sampleType).trim() : undefined,
        region: String(entry.region || '').trim() || undefined,
        instructions: String(entry.instructions || '').trim() || undefined,
        notes: String(entry.notes || '').trim() || undefined,
        urgency: entry.urgency === 'urgent' ? 'urgent' : 'routine',
      } satisfies RadiologyOrderItem
    })
    .filter(Boolean) as RadiologyOrderItem[]
}

export function hasMeaningfulPrescriptionDraftContent(
  payload: Partial<PrescriptionDraftPayload> | null | undefined,
): boolean {
  if (!payload) return false
  if (String(payload.diagnosis || '').trim()) return true
  if (String(payload.chiefComplaint || '').trim()) return true
  if (String(payload.medicalHistory || '').trim()) return true
  if (String(payload.followUpDate || '').trim()) return true
  if (String(payload.instructions || '').trim()) return true
  if (String(payload.notes || '').trim()) return true
  if (Array.isArray(payload.drugs) && payload.drugs.some((d) => String(d?.name || '').trim())) return true
  if (Array.isArray(payload.radiologyOrders) && payload.radiologyOrders.some((r) => String(r?.name || '').trim())) return true
  if (Array.isArray(payload.linkedLabTestIds) && payload.linkedLabTestIds.length > 0) return true
  return false
}
