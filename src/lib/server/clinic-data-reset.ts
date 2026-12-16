import 'server-only'

import {
  deleteDocumentsBatch,
  listDocumentIdsWithPrefix,
  queryAllDocumentsByField,
} from './firebase-rest'

/**
 * Server-side deletion of clinic records (one patient, all patients, or a
 * full "start fresh" reset). Every query is scoped by the clinic id taken
 * from the verified staff session, so one clinic can never touch another.
 *
 * The browser used to delete these documents itself with the Firestore SDK,
 * which the security rules deny (only the platform owner may delete), so
 * every attempt ended with "حدث خطأ أثناء المسح".
 */

export interface ClinicResetStore {
  queryAllByField: (collection: string, field: string, value: string) => Promise<Array<Record<string, any>>>
  deleteMany: (paths: string[]) => Promise<number>
  listIdsWithPrefix: (collection: string, prefix: string) => Promise<string[]>
}

const firestoreResetStore: ClinicResetStore = {
  queryAllByField: (collection, field, value) => queryAllDocumentsByField(collection, field, value),
  deleteMany: deleteDocumentsBatch,
  listIdsWithPrefix: (collection, prefix) => listDocumentIdsWithPrefix(collection, prefix),
}

let activeStore: ClinicResetStore = firestoreResetStore

/** Tests swap in an in-memory store. */
export function setClinicResetStoreForTesting(store: ClinicResetStore | null) {
  activeStore = store || firestoreResetStore
}

/** Compare phones by their last 10 digits so 010..., +2010... and 2010... match. */
export function phoneMatchKey(raw: unknown): string {
  const digits = String(raw ?? '').replace(/\D/g, '')
  if (digits.length < 6) return ''
  return digits.length > 10 ? digits.slice(-10) : digits.replace(/^0+/, '')
}

type Doc = Record<string, any> & { id: string }

/** Read every document of one clinic from a collection under both id spellings. */
async function clinicDocs(collection: string, fields: string[], clinicId: string): Promise<Doc[]> {
  const byId = new Map<string, Doc>()
  for (const field of fields) {
    const rows = await activeStore.queryAllByField(collection, field, clinicId)
    for (const row of rows) {
      const id = String(row?.id || '')
      if (!id) continue
      // Defence in depth: never delete a row that names another clinic.
      const owners = [row.clinic_id, row.clinicId].filter((v) => v !== undefined && v !== null && v !== '')
      if (owners.length && !owners.every((v) => String(v) === clinicId)) continue
      byId.set(id, { ...row, id })
    }
  }
  return Array.from(byId.values())
}

function hasPhone(row: Record<string, any>, fields: string[], keys: Set<string>): boolean {
  return fields.some((f) => {
    const k = phoneMatchKey(row[f])
    return Boolean(k) && keys.has(k)
  })
}

/** Collections that hold patient records, with the field(s) that carry the clinic id. */
const PATIENT_COLLECTIONS = {
  appointments: ['clinic_id', 'clinicId'],
  prescriptions: ['clinic_id', 'clinicId'],
  invoices: ['clinic_id', 'clinicId'],
  clinic_patients: ['clinicId', 'clinic_id'],
  patient_accounts: ['clinic_id', 'clinicId'],
  clinic_lab_orders: ['clinicId'],
  clinic_lab_results: ['clinicId'],
  whatsapp_jobs: ['clinicId'],
  notifications: ['clinicId'],
} as const

/** Business records wiped by the "start fresh" reset on top of patient data. */
const OPERATIONAL_COLLECTIONS: Record<string, string[]> = {
  clinic_expenses: ['clinicId'],
  clinic_purchases: ['clinicId'],
  clinic_suppliers: ['clinicId'],
  clinic_inventory_items: ['clinicId'],
  clinic_inventory_movements: ['clinicId'],
  notification_outbox: ['clinicId'],
  push_outbox: ['clinicId'],
  whatsapp_logs: ['clinicId'],
}

export interface ClinicDeletionResult {
  deletedByCollection: Record<string, number>
  totalDeleted: number
  /** Appointment dates (YYYY-MM-DD) whose live queue snapshot must be rebuilt. */
  affectedDates: string[]
  /** Lab order dates whose lab queue snapshot must be rebuilt. */
  affectedLabDates: string[]
}

function summarize(plan: Map<string, Set<string>>, extraDates: { appt: Set<string>; lab: Set<string> }): {
  paths: string[]
  result: Omit<ClinicDeletionResult, 'totalDeleted'>
} {
  const paths: string[] = []
  const deletedByCollection: Record<string, number> = {}
  for (const [collection, ids] of plan.entries()) {
    deletedByCollection[collection] = ids.size
    for (const id of ids) paths.push(`${collection}/${id}`)
  }
  return {
    paths,
    result: {
      deletedByCollection,
      affectedDates: Array.from(extraDates.appt).filter(Boolean).sort(),
      affectedLabDates: Array.from(extraDates.lab).filter(Boolean).sort(),
    },
  }
}

function add(plan: Map<string, Set<string>>, collection: string, id: string) {
  if (!id) return
  if (!plan.has(collection)) plan.set(collection, new Set())
  plan.get(collection)!.add(id)
}

/**
 * Plan the patient-record deletion. `phones === 'all'` selects every patient
 * of the clinic; otherwise only records that match one of the phones.
 */
async function planPatientDeletion(clinicId: string, phones: string[] | 'all') {
  const all = phones === 'all'
  const keys = new Set(all ? [] : phones.map(phoneMatchKey).filter(Boolean))
  if (!all && keys.size === 0) throw new Error('PATIENT_PHONE_REQUIRED')

  const plan = new Map<string, Set<string>>()
  const dates = { appt: new Set<string>(), lab: new Set<string>() }

  const appointments = await clinicDocs('appointments', [...PATIENT_COLLECTIONS.appointments], clinicId)
  const apptIds = new Set<string>()
  const patientIds = new Set<string>()
  for (const a of appointments) {
    if (!all && !hasPhone(a, ['phone', 'patientPhone', 'phoneNormalized'], keys)) continue
    apptIds.add(a.id)
    if (a.patientId) patientIds.add(String(a.patientId))
    if (a.date) dates.appt.add(String(a.date).slice(0, 10))
    add(plan, 'appointments', a.id)
  }

  const patientFiles = await clinicDocs('clinic_patients', [...PATIENT_COLLECTIONS.clinic_patients], clinicId)
  for (const p of patientFiles) {
    if (!all && !patientIds.has(p.id) && !hasPhone(p, ['normalizedPhone', 'phone'], keys)) continue
    patientIds.add(p.id)
    add(plan, 'clinic_patients', p.id)
  }

  const prescriptions = await clinicDocs('prescriptions', [...PATIENT_COLLECTIONS.prescriptions], clinicId)
  for (const rx of prescriptions) {
    if (
      !all &&
      !apptIds.has(String(rx.appointmentId || '')) &&
      !patientIds.has(String(rx.patientId || '')) &&
      !hasPhone(rx, ['patientPhone', 'phone'], keys)
    ) continue
    add(plan, 'prescriptions', rx.id)
  }

  const invoices = await clinicDocs('invoices', [...PATIENT_COLLECTIONS.invoices], clinicId)
  for (const inv of invoices) {
    if (
      !all &&
      !apptIds.has(inv.id) &&
      !apptIds.has(String(inv.appointmentId || '')) &&
      !hasPhone(inv, ['patientPhone', 'phone'], keys)
    ) continue
    add(plan, 'invoices', inv.id)
  }

  const accounts = await clinicDocs('patient_accounts', [...PATIENT_COLLECTIONS.patient_accounts], clinicId)
  for (const acc of accounts) {
    if (!all && !hasPhone(acc, ['phone', 'phoneNormalized'], keys)) continue
    add(plan, 'patient_accounts', acc.id)
  }

  const labOrders = await clinicDocs('clinic_lab_orders', [...PATIENT_COLLECTIONS.clinic_lab_orders], clinicId)
  const orderIds = new Set<string>()
  for (const o of labOrders) {
    if (
      !all &&
      !apptIds.has(String(o.appointmentId || '')) &&
      !patientIds.has(String(o.patientId || '')) &&
      !hasPhone(o, ['patientPhone', 'phone'], keys)
    ) continue
    orderIds.add(o.id)
    const d = String(o.orderDate || o.createdAt || '').slice(0, 10)
    if (d) dates.lab.add(d)
    add(plan, 'clinic_lab_orders', o.id)
  }

  const labResults = await clinicDocs('clinic_lab_results', [...PATIENT_COLLECTIONS.clinic_lab_results], clinicId)
  for (const r of labResults) {
    if (!all && !orderIds.has(String(r.orderId || '')) && !patientIds.has(String(r.patientId || ''))) continue
    add(plan, 'clinic_lab_results', r.id)
  }

  const jobs = await clinicDocs('whatsapp_jobs', [...PATIENT_COLLECTIONS.whatsapp_jobs], clinicId)
  for (const j of jobs) {
    if (
      !all &&
      !apptIds.has(String(j.appointmentId || '')) &&
      !hasPhone(j, ['patientPhone', 'phone', 'recipientPhone', 'to'], keys)
    ) continue
    add(plan, 'whatsapp_jobs', j.id)
  }

  const notifications = await clinicDocs('notifications', [...PATIENT_COLLECTIONS.notifications], clinicId)
  for (const n of notifications) {
    if (all ? n.recipientType !== 'patient' : !hasPhone(n, ['recipientTarget'], keys)) continue
    add(plan, 'notifications', n.id)
  }

  return { plan, dates }
}

async function execute(plan: Map<string, Set<string>>, dates: { appt: Set<string>; lab: Set<string> }, extraPaths: string[] = []) {
  const { paths, result } = summarize(plan, dates)
  const all = [...paths, ...extraPaths]
  const totalDeleted = all.length ? await activeStore.deleteMany(all) : 0
  return { ...result, totalDeleted } satisfies ClinicDeletionResult
}

/** Delete one patient (all records that share the phone) from one clinic. */
export async function deletePatientRecordsServer(params: { clinicId: string; phone: string }): Promise<ClinicDeletionResult> {
  const { plan, dates } = await planPatientDeletion(params.clinicId, [params.phone])
  if (!plan.size) throw new Error('PATIENT_NOT_FOUND')
  return execute(plan, dates)
}

const COUNTER_KEYS = /^(patient_code_4d|patient_code|inv_code|lab_order|lab_q_[A-Za-z0-9_-]+_\d{4}-\d{2}-\d{2})(_lease)?$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Counter documents are keyed `${clinicId}_...` with no clinic field, so they
 * are found by id prefix. A longer clinic id that starts with this one
 * (abc vs abc_x) would share the prefix, so only ids whose remainder has the
 * exact shape of this clinic's counters are taken.
 */
async function counterPaths(clinicId: string, branchIds: string[], which: { codes: boolean; daily: boolean }): Promise<string[]> {
  const paths: string[] = []
  const prefix = `${clinicId}_`
  if (which.codes) {
    for (const id of await activeStore.listIdsWithPrefix('clinic_counters', prefix)) {
      if (COUNTER_KEYS.test(id.slice(prefix.length))) paths.push(`clinic_counters/${id}`)
    }
  }
  if (which.daily) {
    const branchDocs = await clinicDocs('branches', ['clinic_id', 'clinicId'], clinicId)
    const branches = new Set([...branchIds, ...branchDocs.map((b) => b.id)].filter(Boolean))
    for (const id of await activeStore.listIdsWithPrefix('clinic_daily_counters', prefix)) {
      const rest = id.slice(prefix.length)
      const cut = rest.lastIndexOf('_')
      const ok = DATE_RE.test(rest) || (cut > 0 && DATE_RE.test(rest.slice(cut + 1)) && branches.has(rest.slice(0, cut)))
      if (ok) paths.push(`clinic_daily_counters/${id}`)
    }
  }
  return paths
}

/** Delete every patient of the clinic and reset patient codes and queue counters. */
export async function deleteAllPatientsServer(params: { clinicId: string; branchIds?: string[] }): Promise<ClinicDeletionResult> {
  const { plan, dates } = await planPatientDeletion(params.clinicId, 'all')
  const counters = [
    ...(await counterPaths(params.clinicId, params.branchIds || [], { codes: false, daily: true })),
    `clinic_counters/${params.clinicId}_patient_code_4d`,
    `clinic_counters/${params.clinicId}_patient_code`,
  ]
  const result = await execute(plan, dates, counters)
  result.deletedByCollection.counters = counters.length
  return result
}

/**
 * Reset the clinic to a freshly created state: every patient, visit, Rx,
 * invoice, lab order/result, expense, purchase, supplier, inventory item,
 * notification, message log and counter of this clinic is deleted.
 *
 * Kept: the clinic document itself (doctor account, login, settings,
 * subscription, staff accounts), branches, services and prices, Rx templates
 * and suggestions, lab test catalogue, WhatsApp connection and audit logs.
 */
export async function wipeClinicDataServer(params: { clinicId: string; branchIds?: string[] }): Promise<ClinicDeletionResult> {
  const { plan, dates } = await planPatientDeletion(params.clinicId, 'all')
  // Wipe also clears staff notifications, not just patient ones.
  const notifications = await clinicDocs('notifications', [...PATIENT_COLLECTIONS.notifications], params.clinicId)
  for (const n of notifications) add(plan, 'notifications', n.id)
  for (const [collection, fields] of Object.entries(OPERATIONAL_COLLECTIONS)) {
    const docs = await clinicDocs(collection, fields, params.clinicId)
    for (const d of docs) add(plan, collection, d.id)
  }
  const counters = await counterPaths(params.clinicId, params.branchIds || [], { codes: true, daily: true })
  const result = await execute(plan, dates, counters)
  result.deletedByCollection.counters = counters.length
  return result
}
