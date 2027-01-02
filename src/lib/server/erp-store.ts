import 'server-only'

import {
  readDocument,
  writeDocument,
  createDocument,
  queryDocumentsByField,
  queryAllDocumentsByField,
  queryDocumentsByFields,
  acquireFirestoreLease,
  releaseFirestoreLease,
  runFirestoreTransaction,
  type FirestoreTransactionHandle,
} from './firebase-rest'
import {
  isLabOrderAwaitingCheckIn,
  normalizeSearchText,
  type ExpenseCategory,
  type InventoryStockScope,
  type ExpenseRecord,
  type InventoryItem,
  type InventoryMovement,
  type InventoryUnit,
  type LabOrder,
  type LabOrderStatus,
  type LabResultRecord,
  type LabTestDefinition,
  type PaymentMethodType,
  type PurchasePaymentEntry,
  type PurchaseRecord,
  type SupplierRecord,
} from '@/lib/clinic-erp'
import { normalizePhoneDigits } from '@/lib/countryPhoneHelper'
import { IMPORT_BATCH_SIZE, importPatientKey, type PatientImportRow } from '@/lib/patient-import'
import { expandLabPackage, isLabPackage } from '@/lib/lab-insights'
import { matchesBranchFilter, resolveExpenseDateYmd, resolvePurchaseDateYmd, toCairoYmd } from '@/lib/financial-reporting'

export interface ErpStoreAdapter {
  readDoc: (path: string) => Promise<any | null>
  writeDoc: (path: string, data: Record<string, any>, merge?: boolean) => Promise<void>
  createDoc: (collection: string, data: Record<string, any>, customId?: string) => Promise<string>
  queryByField: (collection: string, field: string, value: string, limit?: number) => Promise<any[]>
  queryAllByField?: (collection: string, field: string, value: string, pageSize?: number) => Promise<any[]>
  queryByFields: (collection: string, filters: Record<string, string>, limit?: number) => Promise<any[]>
  acquireLease: (path: string, runId: string, ttlMs: number) => Promise<boolean>
  releaseLease: (path: string, runId: string) => Promise<boolean>
  runTransaction?: <T>(work: (tx: FirestoreTransactionHandle) => Promise<T>) => Promise<T>
}

/** Firestore leases refuse anything shorter, so a smaller value never locks. */
const MIN_LEASE_MS = 60000

const firestoreErpStore: ErpStoreAdapter = {
  readDoc: readDocument,
  writeDoc: writeDocument,
  createDoc: (collection, data, customId) => createDocument(collection, data, customId),
  queryByField: queryDocumentsByField,
  queryAllByField: queryAllDocumentsByField,
  queryByFields: queryDocumentsByFields,
  acquireLease: async (path: string, runId: string, ttlMs: number) => {
    const res = await acquireFirestoreLease(path, runId, 'erp-store', ttlMs)
    return Boolean(res?.acquired)
  },
  releaseLease: releaseFirestoreLease,
  runTransaction: runFirestoreTransaction,
}

let activeStore: ErpStoreAdapter = firestoreErpStore

export function setErpStoreForTesting(store: ErpStoreAdapter | null) {
  activeStore = store || firestoreErpStore
}

export function createInMemoryErpStore(initialDocs: Record<string, any> = {}): ErpStoreAdapter & { docs: Map<string, any> } {
  const docs = new Map<string, any>()
  for (const [k, v] of Object.entries(initialDocs)) {
    docs.set(k, structuredClone(v))
  }
  const leases = new Map<string, { runId: string; expiresAt: number }>()
  let txChain = Promise.resolve()
  let seq = 1

  const adapter: ErpStoreAdapter & { docs: Map<string, any> } = {
    docs,
    async readDoc(path: string) {
      return docs.has(path) ? structuredClone(docs.get(path)) : null
    },
    async writeDoc(path: string, data: Record<string, any>, merge = false) {
      const prev = merge && docs.has(path) ? docs.get(path) : {}
      docs.set(path, { ...prev, ...structuredClone(data) })
    },
    async createDoc(collection: string, data: Record<string, any>, customId?: string) {
      const id = customId || `${collection.replace(/[^a-z0-9]/gi, '_')}_${seq++}_${Date.now()}`
      const path = `${collection}/${id}`
      if (customId && docs.has(path)) {
        throw new Error('RATE_LIMITED')
      }
      docs.set(path, { id, ...structuredClone(data) })
      return id
    },
    async queryByField(collection: string, field: string, value: string, limit = 100) {
      const out: any[] = []
      for (const [k, v] of docs.entries()) {
        if (k.startsWith(`${collection}/`) && String(v?.[field] ?? '') === String(value)) {
          out.push({ id: k.split('/')[1], ...structuredClone(v) })
          if (out.length >= limit) break
        }
      }
      return out
    },
    async queryAllByField(collection: string, field: string, value: string) {
      const out: any[] = []
      for (const [k, v] of docs.entries()) {
        if (k.startsWith(`${collection}/`) && String(v?.[field] ?? '') === String(value)) {
          out.push({ id: k.split('/')[1], ...structuredClone(v) })
        }
      }
      return out
    },
    async queryByFields(collection: string, filters: Record<string, string>, limit = 100) {
      const out: any[] = []
      for (const [k, v] of docs.entries()) {
        if (!k.startsWith(`${collection}/`)) continue
        const matches = Object.entries(filters).every(([f, val]) => String(v?.[f] ?? '') === String(val))
        if (matches) {
          out.push({ id: k.split('/')[1], ...structuredClone(v) })
          if (out.length >= limit) break
        }
      }
      return out
    },
    async acquireLease(path: string, runId: string, ttlMs: number) {
      // Same rule as the real store, so tests catch a lease it would reject.
      if (ttlMs < MIN_LEASE_MS) throw new Error('INVALID_FIRESTORE_LEASE')
      const now = Date.now()
      const existing = leases.get(path)
      if (existing && existing.expiresAt > now && existing.runId !== runId) {
        return false
      }
      leases.set(path, { runId, expiresAt: now + ttlMs })
      return true
    },
    async releaseLease(path: string, runId: string) {
      const existing = leases.get(path)
      if (existing?.runId === runId) {
        leases.delete(path)
        return true
      }
      return false
    },
    async runTransaction<T>(work: (tx: FirestoreTransactionHandle) => Promise<T>): Promise<T> {
      let result!: T
      const next = txChain.then(async () => {
        const snapshot = new Map<string, any>()
        for (const [k, v] of docs.entries()) snapshot.set(k, structuredClone(v))
        const pendingOps: Array<() => void> = []
        const tx: FirestoreTransactionHandle = {
          async readDoc(path: string) {
            return docs.has(path) ? structuredClone(docs.get(path)) : null
          },
          setDoc(path: string, data: Record<string, any>, merge = false, currentExists?: boolean) {
            pendingOps.push(() => {
              if (currentExists === false && docs.has(path)) {
                throw new Error('FIRESTORE_TRANSACTION_COMMIT_FAILED:409')
              }
              if (currentExists === true && !docs.has(path)) {
                throw new Error('FIRESTORE_TRANSACTION_COMMIT_FAILED:404')
              }
              const docId = path.split('/').pop()!
              const prev = merge && docs.has(path) ? docs.get(path) : {}
              docs.set(path, { id: docId, ...prev, ...structuredClone(data) })
            })
          },
          createOnlyDoc(collection: string, docId: string, data: Record<string, any>) {
            tx.setDoc(`${collection}/${docId}`, { id: docId, ...data }, false, false)
            return docId
          },
          deleteDoc(path: string) {
            pendingOps.push(() => {
              docs.delete(path)
            })
          },
        }
        try {
          result = await work(tx)
          for (const op of pendingOps) op()
        } catch (err) {
          docs.clear()
          for (const [k, v] of snapshot.entries()) docs.set(k, v)
          throw err
        }
      })
      txChain = next.catch(() => {})
      await next
      return result
    },
  }

  return adapter
}

export function getCairoTimestampParts(now = new Date()): {
  iso: string
  dateYmd: string
  timeHm: string
} {
  const dateYmd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(now)
  const timeHm = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now)
  return { iso: now.toISOString(), dateYmd, timeHm }
}

/* ============================================================================
 * 1. PERMANENT NUMERIC PATIENT CODE ALLOCATION
 * ============================================================================ */

export interface ClinicPatientRecord {
  id: string
  clinicId: string
  patientCode: string // Numeric-only permanent unique code (e.g. "10001")
  name: string
  normalizedName: string
  phone: string
  normalizedPhone: string
  age?: string | number | null
  birthDate?: string | null
  gender?: string | null
  residence?: any
  archived?: boolean
  createdAt: string
  updatedAt: string
}

async function nextMonotonicCounter(counterKey: string, initialFloor = 10000): Promise<number> {
  const leasePath = `clinic_counters/${counterKey}_lease`
  const counterPath = `clinic_counters/${counterKey}`
  const runId = `cnt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`

  let acquired = false
  for (let i = 0; i < 6; i++) {
    acquired = await activeStore.acquireLease(leasePath, runId, MIN_LEASE_MS).catch(() => false)
    if (acquired) break
    await new Promise((r) => setTimeout(r, 40 + i * 25))
  }

  try {
    const existing = await activeStore.readDoc(counterPath).catch(() => null)
    const currentVal = Number(existing?.lastValue || initialFloor)
    const nextVal = Math.max(initialFloor + 1, currentVal + 1)
    await activeStore.writeDoc(
      counterPath,
      {
        lastValue: nextVal,
        updatedAt: new Date().toISOString(),
      },
      true,
    )
    return nextVal
  } finally {
    if (acquired) {
      await activeStore.releaseLease(leasePath, runId).catch(() => false)
    }
  }
}

/** Patient codes are 4 digits (1001-9999) and unique inside one clinic. */
export const PATIENT_CODE_4D_FLOOR = 1000
export const PATIENT_CODE_4D_MAX = 9999
const LEGACY_PATIENT_CODE_FLOOR = 10000

async function isPatientCodeTaken(clinicId: string, patientCode: string): Promise<boolean> {
  const rows = await activeStore
    .queryByFields('clinic_patients', { clinicId, patientCode }, 1)
    .catch(() => [])
  return rows.length > 0
}

/**
 * Allocate a new permanent patient code for one clinic.
 * New patients get 4 digits from a per-clinic counter. The counter lease can
 * be lost under heavy load, so every code is checked against the clinic's
 * patients before use and skipped if another request already took it. When a
 * clinic passes 9999 patients the legacy 5-digit counter (10001+) continues,
 * so codes never repeat and never collide with older 5-digit codes.
 */
export async function allocatePatientCodeServer(clinicId: string): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const n = await nextMonotonicCounter(`${clinicId}_patient_code_4d`, PATIENT_CODE_4D_FLOOR)
    if (n > PATIENT_CODE_4D_MAX) break
    const code = String(n)
    if (!(await isPatientCodeTaken(clinicId, code))) return code
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = String(await nextMonotonicCounter(`${clinicId}_patient_code`, LEGACY_PATIENT_CODE_FLOOR))
    if (!(await isPatientCodeTaken(clinicId, code))) return code
  }
  throw new Error('PATIENT_CODE_ALLOCATION_FAILED')
}

export async function allocateOrGetClinicPatientServer(params: {
  clinicId: string
  name: string
  phone: string
  age?: string | number | null
  birthDate?: string | null
  gender?: string | null
  residence?: any
}): Promise<ClinicPatientRecord> {
  const clinicId = String(params.clinicId || '').trim()
  const cleanName = String(params.name || '').trim()
  const cleanPhone = String(params.phone || '').trim()
  const normalizedName = normalizeSearchText(cleanName)
  const normalizedPhone = normalizePhoneDigits(cleanPhone).replace(/[^0-9]/g, '')

  // 1. Check existing non-archived patient in this clinic by normalized phone + normalized name
  const candidates = await activeStore
    .queryByFields('clinic_patients', { clinicId, normalizedPhone }, 50)
    .catch(() => [])

  const matched = candidates.find(
    (p: any) => !p.archived && normalizeSearchText(p.name || p.normalizedName) === normalizedName,
  )

  const nowIso = new Date().toISOString()

  if (matched) {
    // Ensure patient has a permanent code (safe migration for legacy records)
    let patientCode = String(matched.patientCode || '').trim()
    if (!/^\d+$/.test(patientCode)) {
      patientCode = await allocatePatientCodeServer(clinicId)
    }
    const updated: ClinicPatientRecord = {
      ...matched,
      id: matched.id,
      clinicId,
      patientCode,
      name: cleanName || matched.name,
      normalizedName,
      phone: cleanPhone || matched.phone,
      normalizedPhone,
      age: params.age ?? matched.age ?? null,
      birthDate: params.birthDate ?? matched.birthDate ?? null,
      gender: params.gender ?? matched.gender ?? null,
      residence: params.residence ?? matched.residence ?? null,
      updatedAt: nowIso,
    }
    await activeStore.writeDoc(`clinic_patients/${matched.id}`, updated, true)
    return updated
  }

  // 2. Allocate a brand new 4-digit code (unique in this clinic, never reused)
  const patientCode = await allocatePatientCodeServer(clinicId)

  const newRecord: Omit<ClinicPatientRecord, 'id'> = {
    clinicId,
    patientCode,
    name: cleanName,
    normalizedName,
    phone: cleanPhone,
    normalizedPhone,
    age: params.age ?? null,
    birthDate: params.birthDate ?? null,
    gender: params.gender ?? null,
    residence: params.residence ?? null,
    archived: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  }

  const id = await activeStore.createDoc('clinic_patients', newRecord)
  return { id, ...newRecord }
}

/**
 * Save a batch of patient files brought over from the clinic's old records.
 * People who already have a file (same phone + name) are left untouched, so
 * uploading the same sheet twice is safe. Codes come from the same counters
 * as bookings; the whole block is reserved under the counter lease.
 */
export async function importClinicPatientsServer(
  clinicId: string,
  rows: PatientImportRow[],
): Promise<{ created: number; existing: number }> {
  if (!rows.length) return { created: 0, existing: 0 }
  if (rows.length > IMPORT_BATCH_SIZE) throw new Error('IMPORT_BATCH_TOO_LARGE')

  const counterPath = `clinic_counters/${clinicId}_patient_code_4d`
  const legacyPath = `clinic_counters/${clinicId}_patient_code`
  const leasePath = `${counterPath}_lease`
  const runId = `imp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  let acquired = false
  for (let i = 0; i < 12 && !acquired; i++) {
    acquired = await activeStore.acquireLease(leasePath, runId, MIN_LEASE_MS).catch(() => false)
    if (!acquired) await new Promise((r) => setTimeout(r, 100 + i * 50))
  }
  if (!acquired) throw new Error('IMPORT_BUSY')

  try {
    const files = await activeStore.queryAllByField!('clinic_patients', 'clinicId', clinicId)
    const known = new Set(files.filter((f: any) => !f.archived).map((f: any) => importPatientKey(f.name, f.phone)))
    const takenCodes = new Set(files.map((f: any) => String(f.patientCode || '')))
    const fresh: PatientImportRow[] = []
    for (const row of rows) {
      const key = importPatientKey(row.name, row.phone)
      if (known.has(key)) continue
      known.add(key)
      fresh.push(row)
    }
    if (!fresh.length) return { created: 0, existing: rows.length }

    const [counter, legacy] = await Promise.all([activeStore.readDoc(counterPath), activeStore.readDoc(legacyPath)])
    let last = Math.max(PATIENT_CODE_4D_FLOOR, Number(counter?.lastValue || 0))
    let lastLegacy = Math.max(LEGACY_PATIENT_CODE_FLOOR, Number(legacy?.lastValue || 0))
    const nextCode = () => {
      for (;;) {
        const code = String(last < PATIENT_CODE_4D_MAX ? ++last : ++lastLegacy)
        if (!takenCodes.has(code)) return code
      }
    }
    const nowIso = new Date().toISOString()
    const records = fresh.map((row) => ({
      clinicId,
      patientCode: nextCode(),
      name: row.name,
      normalizedName: normalizeSearchText(row.name),
      phone: row.phone,
      normalizedPhone: normalizePhoneDigits(row.phone).replace(/[^0-9]/g, ''),
      age: row.age || null,
      birthDate: row.birthDate || null,
      gender: row.gender || null,
      residence: null,
      archived: false,
      previousFileNumber: row.previousFileNumber,
      importedNotes: row.notes,
      importedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    }))
    // Counters and files land together, or not at all.
    await activeStore.runTransaction!(async (tx) => {
      tx.setDoc(counterPath, { lastValue: last, updatedAt: nowIso }, true)
      if (lastLegacy > LEGACY_PATIENT_CODE_FLOOR) tx.setDoc(legacyPath, { lastValue: lastLegacy, updatedAt: nowIso }, true)
      for (const record of records) tx.createOnlyDoc('clinic_patients', `imp_${crypto.randomUUID().replace(/-/g, '')}`, record)
    })
    return { created: records.length, existing: rows.length - records.length }
  } finally {
    await activeStore.releaseLease(leasePath, runId).catch(() => false)
  }
}

/* ============================================================================
 * 2. EXPENSES & ACCOUNTING CANCELLATION
 * ============================================================================ */

async function runInErpTransaction<T>(work: (tx: FirestoreTransactionHandle) => Promise<T>): Promise<T> {
  if (activeStore.runTransaction) {
    return activeStore.runTransaction(work)
  }
  return runFirestoreTransaction(work)
}

async function queryAllErpByField(collection: string, field: string, value: string): Promise<any[]> {
  if (activeStore.queryAllByField) {
    return activeStore.queryAllByField(collection, field, value, 500)
  }
  return activeStore.queryByField(collection, field, value, 10000)
}

async function makeDeterministicId(prefix: string, clinicId: string, rawKey: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${clinicId}:${rawKey}`)),
  )
  const hex = [...digest].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32)
  return `${prefix}_${hex}`
}

export async function createExpenseServer(params: {
  clinicId: string
  branchId?: string
  branchName?: string
  department?: 'clinic' | 'lab' | 'general'
  description: string
  amount: number
  category: ExpenseCategory
  expenseDate?: string
  paymentMethod: PaymentMethodType
  isPaid?: boolean
  paidAt?: string
  paidDate?: string
  idempotencyKey?: string
  notes?: string
  receiptUrl?: string
  recordedBy: string
  recordedByRole: string
  sourceType?: 'manual' | 'purchase'
  sourceId?: string
}): Promise<ExpenseRecord> {
  const ts = getCairoTimestampParts()
  const amount = Number(params.amount)
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('INVALID_EXPENSE_AMOUNT')
  }
  const description = String(params.description || '').trim()
  if (!description) {
    throw new Error('EXPENSE_DESCRIPTION_REQUIRED')
  }

  const expenseDate =
    params.expenseDate && /^\d{4}-\d{2}-\d{2}$/.test(params.expenseDate)
      ? params.expenseDate
      : ts.dateYmd

  const isPaid = params.isPaid !== false
  const paidAt = isPaid ? (params.paidAt || ts.iso) : ''
  const paidDate = isPaid
    ? params.paidDate && /^\d{4}-\d{2}-\d{2}$/.test(params.paidDate)
      ? params.paidDate
      : params.paidAt
      ? toCairoYmd(params.paidAt)
      : expenseDate
    : ''

  const docData: Omit<ExpenseRecord, 'id'> & Record<string, any> = {
    clinicId: params.clinicId,
    branchId: params.branchId || 'main',
    branchName: params.branchName || '',
    department: params.department || 'clinic',
    description,
    amount: Number(amount.toFixed(2)),
    category: params.category || 'other',
    expenseDate,
    recordedAt: ts.iso,
    createdAt: ts.iso,
    updatedAt: ts.iso,
    paidAt,
    paidDate,
    isPaid,
    recordedTimeCairo: ts.timeHm,
    paymentMethod: params.paymentMethod || 'cash',
    idempotencyKey: params.idempotencyKey || '',
    notes: params.notes ? String(params.notes).trim() : '',
    receiptUrl: params.receiptUrl ? String(params.receiptUrl).trim() : '',
    recordedBy: params.recordedBy,
    recordedByRole: params.recordedByRole,
    sourceType: params.sourceType || 'manual',
    sourceId: params.sourceId || '',
    status: 'active',
    editHistory: [],
  }

  if (params.idempotencyKey) {
    const expId = await makeDeterministicId('exp', params.clinicId, params.idempotencyKey)
    return runInErpTransaction(async (tx) => {
      const existing = await tx.readDoc(`clinic_expenses/${expId}`)
      if (existing) return existing as unknown as ExpenseRecord
      tx.createOnlyDoc('clinic_expenses', expId, docData)
      return { id: expId, ...docData } as ExpenseRecord
    })
  }

  const id = await activeStore.createDoc('clinic_expenses', docData)
  return { id, ...docData } as ExpenseRecord
}

export async function updateExpenseServer(params: {
  clinicId: string
  expenseId: string
  editedBy: string
  description?: string
  amount?: number
  category?: ExpenseCategory
  expenseDate?: string
  paymentMethod?: PaymentMethodType
  isPaid?: boolean
  paidDate?: string
  notes?: string
}): Promise<ExpenseRecord> {
  const existing = (await activeStore.readDoc(`clinic_expenses/${params.expenseId}`)) as ExpenseRecord | null
  if (!existing || existing.clinicId !== params.clinicId) {
    throw new Error('EXPENSE_NOT_FOUND')
  }
  if (existing.status === 'cancelled') {
    throw new Error('CANNOT_EDIT_CANCELLED_EXPENSE')
  }

  const ts = getCairoTimestampParts()
  const prevHistory = Array.isArray(existing.editHistory) ? existing.editHistory : []
  const historyEntry = {
    editedAt: ts.iso,
    editedBy: params.editedBy,
    previousAmount: existing.amount,
    previousDescription: existing.description,
    previousCategory: existing.category,
    previousDate: existing.expenseDate,
    previousPaymentMethod: existing.paymentMethod,
  }

  const nextAmount =
    params.amount !== undefined ? Number(params.amount) : existing.amount
  if (!Number.isFinite(nextAmount) || nextAmount <= 0) {
    throw new Error('INVALID_EXPENSE_AMOUNT')
  }

  const nextExpenseDate =
    params.expenseDate && /^\d{4}-\d{2}-\d{2}$/.test(params.expenseDate)
      ? params.expenseDate
      : existing.expenseDate
  const nextIsPaid = params.isPaid !== undefined ? params.isPaid : existing.isPaid !== false
  const nextPaidDate = nextIsPaid
    ? params.paidDate && /^\d{4}-\d{2}-\d{2}$/.test(params.paidDate)
      ? params.paidDate
      : existing.paidDate || ts.dateYmd
    : ''
  const nextPaidAt = nextIsPaid ? existing.paidAt || ts.iso : ''

  const updated: ExpenseRecord & Record<string, any> = {
    ...existing,
    id: params.expenseId,
    description: params.description !== undefined ? String(params.description).trim() : existing.description,
    amount: Number(nextAmount.toFixed(2)),
    category: params.category || existing.category,
    expenseDate: nextExpenseDate,
    isPaid: nextIsPaid,
    paidDate: nextPaidDate,
    paidAt: nextPaidAt,
    paymentMethod: params.paymentMethod || existing.paymentMethod,
    updatedAt: ts.iso,
    notes: params.notes !== undefined ? String(params.notes).trim() : existing.notes,
    editHistory: [...prevHistory, historyEntry],
  }

  await activeStore.writeDoc(`clinic_expenses/${params.expenseId}`, updated, true)
  return updated
}

export async function cancelExpenseServer(params: {
  clinicId: string
  expenseId: string
  cancelledBy: string
  reason?: string
}): Promise<ExpenseRecord> {
  const existing = (await activeStore.readDoc(`clinic_expenses/${params.expenseId}`)) as ExpenseRecord | null
  if (!existing || existing.clinicId !== params.clinicId) {
    throw new Error('EXPENSE_NOT_FOUND')
  }
  if (existing.status === 'cancelled') {
    return { ...existing, id: params.expenseId }
  }

  const ts = getCairoTimestampParts()
  const cancelled: ExpenseRecord = {
    ...existing,
    id: params.expenseId,
    status: 'cancelled',
    cancelledAt: ts.iso,
    cancelledBy: params.cancelledBy,
    cancelReason: params.reason || 'إلغاء محاسبي',
    updatedAt: ts.iso,
  }

  await activeStore.writeDoc(`clinic_expenses/${params.expenseId}`, cancelled, true)
  return cancelled
}

export async function listExpensesServer(clinicId: string): Promise<ExpenseRecord[]> {
  const rows = await queryAllErpByField('clinic_expenses', 'clinicId', clinicId)
  return rows
    .map((r: any) => ({
      ...r,
      expenseDate: resolveExpenseDateYmd(r) || r.expenseDate || '',
    }))
    .sort((a: any, b: any) =>
      String(b.expenseDate || b.recordedAt || b.createdAt || '').localeCompare(
        String(a.expenseDate || a.recordedAt || a.createdAt || ''),
      ),
    )
}

export async function listPurchasesServer(clinicId: string): Promise<PurchaseRecord[]> {
  const rows = await queryAllErpByField('clinic_purchases', 'clinicId', clinicId)
  return rows
    .map((r: any) => ({
      ...r,
      purchaseDate: resolvePurchaseDateYmd(r) || r.purchaseDate || '',
    }))
    .sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
}

export async function listInventoryItemsServer(clinicId: string): Promise<InventoryItem[]> {
  return queryAllErpByField('clinic_inventory_items', 'clinicId', clinicId)
}

export async function listLabOrdersServer(clinicId: string): Promise<LabOrder[]> {
  return queryAllErpByField('clinic_lab_orders', 'clinicId', clinicId)
}

/* ============================================================================
 * 3. INVENTORY, PURCHASES & ATOMIC LAB SUPPLY CONSUMPTION
 * ============================================================================ */

export async function upsertInventoryItemServer(params: {
  clinicId: string
  itemId?: string
  branchId?: string
  name: string
  internalCode?: string
  category?: string
  unit: InventoryUnit
  quantity?: number
  minQuantity?: number
  lastPurchasePrice?: number
  supplierId?: string
  supplierName?: string
  expiryDate?: string
  batchNumber?: string
  notes?: string
  stockScope?: InventoryStockScope
}): Promise<InventoryItem> {
  const cleanName = String(params.name || '').trim()
  if (!cleanName) throw new Error('ITEM_NAME_REQUIRED')
  const nowIso = new Date().toISOString()

  if (params.itemId) {
    const existing = await activeStore.readDoc(`clinic_inventory_items/${params.itemId}`)
    if (!existing || existing.clinicId !== params.clinicId) {
      throw new Error('ITEM_NOT_FOUND')
    }
    const updated: InventoryItem = {
      ...existing,
      id: params.itemId,
      branchId: params.branchId ?? existing.branchId ?? 'main',
      name: cleanName,
      internalCode: params.internalCode ?? existing.internalCode,
      category: params.category ?? existing.category ?? 'مستلزمات عامة',
      unit: params.unit || existing.unit,
      quantity: params.quantity !== undefined ? Number(params.quantity) : existing.quantity,
      minQuantity: params.minQuantity !== undefined ? Number(params.minQuantity) : existing.minQuantity,
      lastPurchasePrice:
        params.lastPurchasePrice !== undefined ? Number(params.lastPurchasePrice) : existing.lastPurchasePrice,
      supplierId: params.supplierId ?? existing.supplierId,
      supplierName: params.supplierName ?? existing.supplierName,
      expiryDate: params.expiryDate ?? existing.expiryDate,
      batchNumber: params.batchNumber ?? existing.batchNumber,
      notes: params.notes ?? existing.notes,
      ...(params.stockScope || existing.stockScope ? { stockScope: params.stockScope || existing.stockScope } : {}),
      updatedAt: nowIso,
    }
    await activeStore.writeDoc(`clinic_inventory_items/${params.itemId}`, updated, true)
    return updated
  }

  // Prevent duplicate item with exact same normalized name & unit within same clinic
  const existingItems = await queryAllErpByField('clinic_inventory_items', 'clinicId', params.clinicId)
  const normNew = normalizeSearchText(cleanName)
  // The clinic and the lab keep separate stock, so the same name may exist once in each.
  const sameScope = (i: any) => !params.stockScope || !i.stockScope || i.stockScope === params.stockScope
  const dup = existingItems.find(
    (i: any) => i.status !== 'inactive' && sameScope(i) && normalizeSearchText(i.name) === normNew && i.unit === params.unit,
  )
  if (dup) {
    throw new Error('DUPLICATE_INVENTORY_ITEM')
  }

  const seq = await nextMonotonicCounter(`${params.clinicId}_inv_code`, 1000)
  const internalCode = params.internalCode?.trim() || `INV-${seq}`

  const newItem: Omit<InventoryItem, 'id'> = {
    clinicId: params.clinicId,
    branchId: params.branchId || 'main',
    name: cleanName,
    internalCode,
    category: params.category || 'مستلزمات عامة',
    unit: params.unit || 'piece',
    quantity: Number(params.quantity || 0),
    minQuantity: Number(params.minQuantity || 5),
    lastPurchasePrice: Number(params.lastPurchasePrice || 0),
    supplierId: params.supplierId || '',
    supplierName: params.supplierName || '',
    expiryDate: params.expiryDate || '',
    batchNumber: params.batchNumber || '',
    status: 'active',
    notes: params.notes || '',
    usageCount: 0,
    stockScope: params.stockScope || 'clinic',
    createdAt: nowIso,
    updatedAt: nowIso,
  }

  const id = await activeStore.createDoc('clinic_inventory_items', newItem)
  return { id, ...newItem }
}

export async function createPurchaseServer(params: {
  clinicId: string
  branchId?: string
  branchName?: string
  supplierId?: string
  supplierName?: string
  invoiceNumber?: string
  items: Array<{
    itemId?: string
    itemName: string
    unit: InventoryUnit
    category?: string
    quantity: number
    unitPrice: number
    expiryDate?: string
    batchNumber?: string
  }>
  paymentStatus: 'paid' | 'partial' | 'on_credit'
  paidAmount?: number
  paymentMethod: PaymentMethodType
  received?: boolean
  purchaseDate?: string
  paidDate?: string
  idempotencyKey?: string
  notes?: string
  createdBy: string
  createdByRole: string
  stockScope?: InventoryStockScope
}): Promise<{ purchase: PurchaseRecord; expense: ExpenseRecord | null; deduplicated: boolean }> {
  if (!Array.isArray(params.items) || params.items.length === 0) {
    throw new Error('EMPTY_PURCHASE_ITEMS')
  }

  for (const line of params.items) {
    const qty = Number(line.quantity)
    const unitPrice = Number(line.unitPrice)
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0) {
      throw new Error('INVALID_PURCHASE_LINE')
    }
  }

  const ts = getCairoTimestampParts()
  const purchaseDate =
    params.purchaseDate && /^\d{4}-\d{2}-\d{2}$/.test(params.purchaseDate)
      ? params.purchaseDate
      : ts.dateYmd
  const paidDate =
    params.paidDate && /^\d{4}-\d{2}-\d{2}$/.test(params.paidDate)
      ? params.paidDate
      : purchaseDate

  // Pre-resolve or pre-create missing new catalog items before opening the atomic transaction
  // (so all inventory updates, movement logs, expense creation & purchase doc commit together).
  const existingCatalog = await queryAllErpByField('clinic_inventory_items', 'clinicId', params.clinicId)
  const resolvedLineItemIds: Array<{ itemId: string; line: (typeof params.items)[number] }> = []

  for (const line of params.items) {
    let targetId = line.itemId ? String(line.itemId).trim() : ''
    if (!targetId) {
      const found = existingCatalog.find(
        (i: any) =>
          (!params.stockScope || !i.stockScope || i.stockScope === params.stockScope) &&
          normalizeSearchText(i.name) === normalizeSearchText(line.itemName) &&
          i.unit === line.unit,
      )
      if (found) {
        targetId = found.id
      } else {
        const createdItem = await upsertInventoryItemServer({
          clinicId: params.clinicId,
          branchId: params.branchId,
          name: line.itemName,
          category: line.category || 'مستلزمات طبية',
          unit: line.unit,
          quantity: 0,
          lastPurchasePrice: Number(line.unitPrice),
          supplierId: params.supplierId,
          supplierName: params.supplierName,
          expiryDate: line.expiryDate,
          batchNumber: line.batchNumber,
          stockScope: params.stockScope,
        })
        targetId = createdItem.id
        existingCatalog.push(createdItem)
      }
    }
    resolvedLineItemIds.push({ itemId: targetId, line })
  }

  const deterministicPurchaseId = params.idempotencyKey
    ? await makeDeterministicId('pur', params.clinicId, params.idempotencyKey)
    : `pur_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`

  return runInErpTransaction(async (tx) => {
    const existingPurchase = (await tx.readDoc(
      `clinic_purchases/${deterministicPurchaseId}`,
    )) as PurchaseRecord | null
    if (existingPurchase) {
      const linkedExp = existingPurchase.expenseId
        ? ((await tx.readDoc(`clinic_expenses/${existingPurchase.expenseId}`)) as ExpenseRecord | null)
        : null
      return { purchase: existingPurchase, expense: linkedExp, deduplicated: true }
    }

    // Also guard legacy records queried by idempotencyKey if created before deterministic IDs
    if (params.idempotencyKey) {
      const legacyDup = await activeStore
        .queryByFields('clinic_purchases', { clinicId: params.clinicId, idempotencyKey: params.idempotencyKey }, 1)
      if (legacyDup[0]) {
        const p = legacyDup[0] as PurchaseRecord
        const linkedExp = p.expenseId ? ((await tx.readDoc(`clinic_expenses/${p.expenseId}`)) as ExpenseRecord | null) : null
        return { purchase: p, expense: linkedExp, deduplicated: true }
      }
    }

    // Read all target inventory items atomically before applying any write
    const itemDocs = new Map<string, InventoryItem>()
    for (const { itemId, line } of resolvedLineItemIds) {
      if (!itemDocs.has(itemId)) {
        const doc = (await tx.readDoc(`clinic_inventory_items/${itemId}`)) as InventoryItem | null
        if (!doc || doc.clinicId !== params.clinicId) {
          throw new Error(`INVENTORY_ITEM_NOT_FOUND:${itemId || line.itemName}`)
        }
        itemDocs.set(itemId, doc)
      }
    }

    const received = params.received !== false
    const resolvedItems: PurchaseRecord['items'] = []
    let totalAmount = 0

    for (const { itemId, line } of resolvedLineItemIds) {
      const qty = Number(line.quantity)
      const unitPrice = Number(line.unitPrice)
      const lineTotal = Number((qty * unitPrice).toFixed(2))
      totalAmount += lineTotal

      const itemDoc = itemDocs.get(itemId)!
      if (received) {
        const prevQty = Number(itemDoc.quantity || 0)
        const newQty = Number((prevQty + qty).toFixed(3))
        const updatedItem: InventoryItem = {
          ...itemDoc,
          quantity: newQty,
          lastPurchasePrice: unitPrice,
          supplierId: params.supplierId || itemDoc.supplierId || '',
          supplierName: params.supplierName || itemDoc.supplierName || '',
          expiryDate: line.expiryDate || itemDoc.expiryDate || '',
          batchNumber: line.batchNumber || itemDoc.batchNumber || '',
          usageCount: Number(itemDoc.usageCount || 0) + 1,
          updatedAt: ts.iso,
        }
        itemDocs.set(itemId, updatedItem)

        tx.setDoc(
          `clinic_inventory_items/${itemId}`,
          {
            quantity: newQty,
            lastPurchasePrice: unitPrice,
            supplierId: updatedItem.supplierId,
            supplierName: updatedItem.supplierName,
            expiryDate: updatedItem.expiryDate,
            batchNumber: updatedItem.batchNumber,
            usageCount: updatedItem.usageCount,
            updatedAt: ts.iso,
          },
          true,
          true,
        )

        const mvId = `mv_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
        tx.createOnlyDoc('clinic_inventory_movements', mvId, {
          clinicId: params.clinicId,
          branchId: params.branchId || 'main',
          itemId: itemDoc.id,
          itemName: itemDoc.name,
          type: 'purchase_in',
          quantityDelta: qty,
          previousQty: prevQty,
          newQty,
          unitCost: unitPrice,
          totalCost: lineTotal,
          referenceType: 'purchase',
          referenceId: deterministicPurchaseId,
          ...(params.stockScope ? { stockScope: params.stockScope } : {}),
          notes: params.invoiceNumber || '',
          createdBy: params.createdBy,
          createdAt: ts.iso,
        })
      }

      resolvedItems.push({
        itemId: itemDoc.id,
        itemName: itemDoc.name,
        unit: line.unit,
        quantity: qty,
        unitPrice,
        totalPrice: lineTotal,
        expiryDate: line.expiryDate,
        batchNumber: line.batchNumber,
      })
    }

    totalAmount = Number(totalAmount.toFixed(2))
    const paidAmount =
      params.paymentStatus === 'paid'
        ? totalAmount
        : params.paymentStatus === 'on_credit'
        ? 0
        : Number(Math.min(totalAmount, Math.max(0, Number(params.paidAmount || 0))).toFixed(2))
    const dueAmount = Number(Math.max(0, totalAmount - paidAmount).toFixed(2))

    let createdExpense: ExpenseRecord | null = null
    const paymentHistory: PurchasePaymentEntry[] = []

    if (paidAmount > 0) {
      const expId = `${deterministicPurchaseId}_exp_0`
      const itemSummary = resolvedItems.map((i) => `${i.itemName} (${i.quantity})`).join('، ')
      const expPayload: Omit<ExpenseRecord, 'id'> = {
        clinicId: params.clinicId,
        branchId: params.branchId || 'main',
        branchName: params.branchName || '',
        department: params.stockScope === 'lab' ? 'lab' : 'general',
        description: `${params.stockScope === 'lab' ? 'مشتريات مخزون المعمل' : 'مشتريات مخزون'}: ${itemSummary}${params.supplierName ? ` — المورد: ${params.supplierName}` : ''}`,
        amount: paidAmount,
        category: 'purchases',
        expenseDate: purchaseDate,
        recordedAt: ts.iso,
        createdAt: ts.iso,
        updatedAt: ts.iso,
        paidAt: ts.iso,
        paidDate,
        isPaid: true,
        recordedTimeCairo: ts.timeHm,
        paymentMethod: params.paymentMethod || 'cash',
        idempotencyKey: params.idempotencyKey ? `${params.idempotencyKey}_exp` : '',
        notes: params.notes ? String(params.notes).trim() : '',
        receiptUrl: '',
        recordedBy: params.createdBy,
        recordedByRole: params.createdByRole || 'doctor',
        sourceType: 'purchase',
        sourceId: deterministicPurchaseId,
        status: 'active',
        editHistory: [],
      }
      tx.createOnlyDoc('clinic_expenses', expId, expPayload)
      createdExpense = { id: expId, ...expPayload }
      paymentHistory.push({
        id: `${deterministicPurchaseId}_pay_0`,
        amount: paidAmount,
        paymentMethod: params.paymentMethod || 'cash',
        paidAt: ts.iso,
        paidDate,
        expenseId: expId,
        recordedBy: params.createdBy,
        notes: 'دفعة عند إنشاء الفاتورة',
        idempotencyKey: params.idempotencyKey || undefined,
      })
    }

    const purchaseData: Omit<PurchaseRecord, 'id'> = {
      clinicId: params.clinicId,
      branchId: params.branchId || 'main',
      supplierId: params.supplierId || '',
      supplierName: params.supplierName || '',
      invoiceNumber: params.invoiceNumber || `PUR-${Date.now()}`,
      items: resolvedItems,
      totalAmount,
      paidAmount,
      dueAmount,
      paymentStatus: dueAmount === 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'on_credit',
      paymentMethod: params.paymentMethod || 'cash',
      received,
      purchaseDate,
      receivedAt: received ? ts.iso : '',
      paidAt: paidAmount > 0 ? ts.iso : '',
      expenseId: createdExpense?.id || '',
      paymentHistory,
      status: 'completed',
      idempotencyKey: params.idempotencyKey || '',
      notes: params.notes || '',
      ...(params.stockScope ? { stockScope: params.stockScope } : {}),
      createdBy: params.createdBy,
      createdAt: ts.iso,
      updatedAt: ts.iso,
    }

    tx.createOnlyDoc('clinic_purchases', deterministicPurchaseId, purchaseData)
    return {
      purchase: { id: deterministicPurchaseId, ...purchaseData },
      expense: createdExpense,
      deduplicated: false,
    }
  })
}

export async function recordPurchasePaymentServer(params: {
  clinicId: string
  purchaseId: string
  amount: number
  paymentMethod: PaymentMethodType
  paidDate?: string
  notes?: string
  idempotencyKey?: string
  recordedBy: string
  recordedByRole: string
}): Promise<{ purchase: PurchaseRecord; expense: ExpenseRecord | null; deduplicated: boolean }> {
  const payAmount = Number(params.amount)
  if (!Number.isFinite(payAmount) || payAmount <= 0) {
    throw new Error('INVALID_PAYMENT_AMOUNT')
  }
  const ts = getCairoTimestampParts()
  const paidDate =
    params.paidDate && /^\d{4}-\d{2}-\d{2}$/.test(params.paidDate)
      ? params.paidDate
      : ts.dateYmd

  const payExpenseId = params.idempotencyKey
    ? await makeDeterministicId('purpay_exp', params.clinicId, `${params.purchaseId}_${params.idempotencyKey}`)
    : `exp_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`

  return runInErpTransaction(async (tx) => {
    const purchase = (await tx.readDoc(`clinic_purchases/${params.purchaseId}`)) as PurchaseRecord | null
    if (!purchase || purchase.clinicId !== params.clinicId) {
      throw new Error('PURCHASE_NOT_FOUND')
    }
    if (purchase.status !== 'completed') {
      throw new Error('CANNOT_PAY_CANCELLED_PURCHASE')
    }

    const history = Array.isArray(purchase.paymentHistory) ? [...purchase.paymentHistory] : []
    if (params.idempotencyKey) {
      const dup = history.find((h) => h.idempotencyKey === params.idempotencyKey)
      if (dup) {
        const existingExp = dup.expenseId
          ? ((await tx.readDoc(`clinic_expenses/${dup.expenseId}`)) as ExpenseRecord | null)
          : null
        return { purchase: { ...purchase, id: params.purchaseId }, expense: existingExp, deduplicated: true }
      }
      const existingExpById = (await tx.readDoc(`clinic_expenses/${payExpenseId}`)) as ExpenseRecord | null
      if (existingExpById) {
        return { purchase: { ...purchase, id: params.purchaseId }, expense: existingExpById, deduplicated: true }
      }
    }

    const currentDue = Number(
      (purchase.dueAmount !== undefined ? purchase.dueAmount : Number(purchase.totalAmount) - Number(purchase.paidAmount || 0)).toFixed(2),
    )
    if (currentDue <= 0) {
      throw new Error('PURCHASE_ALREADY_FULLY_PAID')
    }
    const appliedAmount = Number(Math.min(currentDue, payAmount).toFixed(2))
    const nextPaid = Number((Number(purchase.paidAmount || 0) + appliedAmount).toFixed(2))
    const nextDue = Number(Math.max(0, Number(purchase.totalAmount) - nextPaid).toFixed(2))
    const nextStatus: PurchaseRecord['paymentStatus'] = nextDue === 0 ? 'paid' : 'partial'

    const expPayload: Omit<ExpenseRecord, 'id'> = {
      clinicId: params.clinicId,
      branchId: purchase.branchId || 'main',
      branchName: '',
      department: purchase.stockScope === 'lab' ? 'lab' : 'general',
      description: `سداد فاتورة مشتريات ${purchase.invoiceNumber || purchase.id}${purchase.supplierName ? ` — المورد: ${purchase.supplierName}` : ''}`,
      amount: appliedAmount,
      category: 'purchases',
      expenseDate: paidDate,
      recordedAt: ts.iso,
      createdAt: ts.iso,
      updatedAt: ts.iso,
      paidAt: ts.iso,
      paidDate,
      isPaid: true,
      recordedTimeCairo: ts.timeHm,
      paymentMethod: params.paymentMethod || purchase.paymentMethod || 'cash',
      idempotencyKey: params.idempotencyKey ? `${params.purchaseId}_${params.idempotencyKey}` : '',
      notes: params.notes ? String(params.notes).trim() : '',
      receiptUrl: '',
      recordedBy: params.recordedBy,
      recordedByRole: params.recordedByRole || 'doctor',
      sourceType: 'purchase',
      sourceId: params.purchaseId,
      status: 'active',
      editHistory: [],
    }

    tx.createOnlyDoc('clinic_expenses', payExpenseId, expPayload)

    const payEntry: PurchasePaymentEntry = {
      id: `pay_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
      amount: appliedAmount,
      paymentMethod: params.paymentMethod || purchase.paymentMethod || 'cash',
      paidAt: ts.iso,
      paidDate,
      expenseId: payExpenseId,
      recordedBy: params.recordedBy,
      notes: params.notes ? String(params.notes).trim() : '',
      ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : {}),
    }
    history.push(payEntry)

    const updatedPurchase: PurchaseRecord = {
      ...purchase,
      id: params.purchaseId,
      paidAmount: nextPaid,
      dueAmount: nextDue,
      paymentStatus: nextStatus,
      paidAt: ts.iso,
      expenseId: purchase.expenseId || payExpenseId,
      paymentHistory: history,
      updatedAt: ts.iso,
    }

    tx.setDoc(`clinic_purchases/${params.purchaseId}`, updatedPurchase as Record<string, any>, true, true)
    return {
      purchase: updatedPurchase,
      expense: { id: payExpenseId, ...expPayload },
      deduplicated: false,
    }
  })
}

export async function reversePurchaseServer(params: {
  clinicId: string
  purchaseId: string
  cancelledBy: string
  reason?: string
}): Promise<PurchaseRecord> {
  return runInErpTransaction(async (tx) => {
    const purchase = (await tx.readDoc(`clinic_purchases/${params.purchaseId}`)) as PurchaseRecord | null
    if (!purchase || purchase.clinicId !== params.clinicId) {
      throw new Error('PURCHASE_NOT_FOUND')
    }
    if (purchase.status !== 'completed') {
      return { ...purchase, id: params.purchaseId }
    }

    const nowIso = new Date().toISOString()

    // Read all affected inventory items & linked expenses first inside transaction
    const itemMap = new Map<string, InventoryItem>()
    if (purchase.received) {
      for (const line of purchase.items || []) {
        if (!itemMap.has(line.itemId)) {
          const item = (await tx.readDoc(`clinic_inventory_items/${line.itemId}`)) as InventoryItem | null
          if (item) itemMap.set(line.itemId, item)
        }
      }
    }

    const expenseIds = new Set<string>()
    if (purchase.expenseId) expenseIds.add(purchase.expenseId)
    for (const h of purchase.paymentHistory || []) {
      if (h.expenseId) expenseIds.add(h.expenseId)
    }
    const expenseDocs = new Map<string, ExpenseRecord>()
    for (const eid of expenseIds) {
      const exp = (await tx.readDoc(`clinic_expenses/${eid}`)) as ExpenseRecord | null
      if (exp && exp.clinicId === params.clinicId && exp.status !== 'cancelled') {
        expenseDocs.set(eid, exp)
      }
    }

    if (purchase.received) {
      for (const line of purchase.items || []) {
        const item = itemMap.get(line.itemId)
        if (!item) continue
        const prevQty = Number(item.quantity || 0)
        const newQty = Math.max(0, Number((prevQty - line.quantity).toFixed(3)))
        itemMap.set(line.itemId, { ...item, quantity: newQty })
        tx.setDoc(
          `clinic_inventory_items/${line.itemId}`,
          { quantity: newQty, updatedAt: nowIso },
          true,
          true,
        )
        const mvId = `mv_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
        tx.createOnlyDoc('clinic_inventory_movements', mvId, {
          clinicId: params.clinicId,
          branchId: purchase.branchId || 'main',
          itemId: line.itemId,
          itemName: line.itemName,
          type: 'purchase_return',
          quantityDelta: -line.quantity,
          previousQty: prevQty,
          newQty,
          unitCost: line.unitPrice,
          totalCost: line.totalPrice,
          referenceType: 'purchase',
          referenceId: params.purchaseId,
          notes: params.reason || 'مرتجع / إلغاء فاتورة مشتريات',
          createdBy: params.cancelledBy,
          createdAt: nowIso,
        })
      }
    }

    for (const [eid, exp] of expenseDocs.entries()) {
      tx.setDoc(
        `clinic_expenses/${eid}`,
        {
          ...exp,
          id: eid,
          status: 'cancelled',
          cancelledAt: nowIso,
          cancelledBy: params.cancelledBy,
          cancelReason: params.reason || 'إلغاء / مرتجع فاتورة مشتريات',
          updatedAt: nowIso,
        },
        true,
        true,
      )
    }

    const updated: PurchaseRecord = {
      ...purchase,
      id: params.purchaseId,
      status: 'returned',
      updatedAt: nowIso,
    }
    tx.setDoc(`clinic_purchases/${params.purchaseId}`, updated as Record<string, any>, true, true)
    return updated
  })
}

/* ============================================================================
 * 4. LABORATORY ORDERS, TRANSITIONS, CONSUMPTION & RESULTS
 * ============================================================================ */

export async function consumeLabSuppliesForOrderServer(params: {
  clinicId: string
  orderId: string
  actor: string
}): Promise<{ consumed: boolean; totalCost: number; blockedReason?: string }> {
  return runInErpTransaction(async (tx) => {
    const order = (await tx.readDoc(`clinic_lab_orders/${params.orderId}`)) as LabOrder | null
    if (!order || order.clinicId !== params.clinicId) {
      throw new Error('LAB_ORDER_NOT_FOUND')
    }
    if (order.suppliesConsumed) {
      return { consumed: false, totalCost: Number(order.suppliesConsumptionCost || 0) }
    }

    const today = getCairoTimestampParts().dateYmd
    const nowIso = new Date().toISOString()

    // Read all test definitions and referenced inventory items inside the atomic transaction
    const requiredByItem = new Map<string, number>()
    for (const t of order.tests || []) {
      const testDef = (await tx.readDoc(`clinic_lab_tests/${t.testId}`)) as LabTestDefinition | null
      if (!testDef?.supplies?.length) continue
      for (const sup of testDef.supplies) {
        const qty = Number(sup.quantity || 0)
        if (qty <= 0) continue
        requiredByItem.set(sup.itemId, (requiredByItem.get(sup.itemId) || 0) + qty)
      }
    }

    const deductions: Array<{ item: InventoryItem; qty: number }> = []
    for (const [itemId, qty] of requiredByItem.entries()) {
      const item = (await tx.readDoc(`clinic_inventory_items/${itemId}`)) as InventoryItem | null
      if (!item || item.clinicId !== params.clinicId) continue
      if (item.expiryDate && item.expiryDate < today) {
        return {
          consumed: false,
          totalCost: 0,
          blockedReason: `الصنف «${item.name}» منتهي الصلاحية (${item.expiryDate}) — لا يمكن استخدامه في التحليل.`,
        }
      }
      if (Number(item.quantity || 0) < qty) {
        return {
          consumed: false,
          totalCost: 0,
          blockedReason: `الكمية المتاحة من «${item.name}» غير كافية في المخزون.`,
        }
      }
      deductions.push({ item, qty })
    }

    let totalCost = 0
    for (const { item, qty } of deductions) {
      const prevQty = Number(item.quantity || 0)
      const newQty = Number((prevQty - qty).toFixed(3))
      const lineCost = Number((qty * Number(item.lastPurchasePrice || 0)).toFixed(2))
      totalCost += lineCost

      tx.setDoc(
        `clinic_inventory_items/${item.id}`,
        { quantity: newQty, updatedAt: nowIso },
        true,
        true,
      )
      const mvId = `mv_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
      tx.createOnlyDoc('clinic_inventory_movements', mvId, {
        clinicId: params.clinicId,
        branchId: order.branchId || 'main',
        itemId: item.id,
        itemName: item.name,
        type: 'lab_consume',
        quantityDelta: -qty,
        previousQty: prevQty,
        newQty,
        unitCost: Number(item.lastPurchasePrice || 0),
        totalCost: lineCost,
        referenceType: 'lab_order',
        referenceId: params.orderId,
        createdBy: params.actor,
        createdAt: nowIso,
      })
    }

    totalCost = Number(totalCost.toFixed(2))
    tx.setDoc(
      `clinic_lab_orders/${params.orderId}`,
      {
        suppliesConsumed: true,
        suppliesConsumptionCost: totalCost,
        updatedAt: nowIso,
      },
      true,
      true,
    )

    return { consumed: true, totalCost }
  })
}

/** Opens every booked package into its tests. Returns the same list when there is none. */
async function openLabPackages(clinicId: string, tests: LabOrder['tests']): Promise<LabOrder['tests']> {
  const read = async (id: string) => {
    // Custom and master-list tests have ids that are not catalog documents.
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id) || id.startsWith('custom_')) return null
    const doc = (await activeStore.readDoc(`clinic_lab_tests/${id}`)) as LabTestDefinition | null
    return doc && doc.clinicId === clinicId ? { ...doc, id } : null
  }
  const opened = await Promise.all(tests.map(async (t) => {
    const def = await read(String(t.testId || ''))
    if (!def || !isLabPackage(def)) return null
    const parts = (await Promise.all(def.packageTestIds!.map((id) => read(String(id))))).filter((x): x is LabTestDefinition & { id: string } => Boolean(x))
    return expandLabPackage(t, def, parts)
  }))
  return opened.some(Boolean) ? tests.flatMap((t, i) => opened[i] || [t]) : tests
}

/** Pays an outside lab for the chosen samples: one expense, and each order marked paid, together. */
export async function settleLabPartnerServer(params: {
  clinicId: string
  partnerId: string
  orderIds: string[]
  paymentMethod?: PaymentMethodType
  /** Set for staff who belong to one branch. */
  branchId?: string
  actor: string
  actorRole: string
}): Promise<{ amount: number; expenseId: string; count: number }> {
  const ids = Array.from(new Set(params.orderIds)).slice(0, 100)
  const ts = getCairoTimestampParts()
  return runInErpTransaction(async (tx) => {
    const orders: LabOrder[] = []
    const read = await Promise.all(ids.map((id) => tx.readDoc(`clinic_lab_orders/${id}`))) as (LabOrder | null)[]
    for (const [i, id] of ids.entries()) {
      const order = read[i]
      if (!order || order.clinicId !== params.clinicId) throw new Error('LAB_ORDER_NOT_FOUND')
      if (params.branchId && !matchesBranchFilter(order.branchId, params.branchId)) throw new Error('LAB_PARTNER_WRONG_BRANCH')
      if (order.referral?.partnerId !== params.partnerId || order.referral.paidAt || order.status === 'cancelled') continue
      orders.push({ ...order, id })
    }
    const amount = Number(orders.reduce((s, o) => s + (Number(o.referral!.cost) || 0), 0).toFixed(2))
    if (!orders.length || !(amount > 0)) throw new Error('LAB_PARTNER_NOTHING_DUE')
    const branches = new Set(orders.map((o) => String(o.branchId || 'main')))
    const expenseId = `exp_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`
    tx.createOnlyDoc('clinic_expenses', expenseId, {
      clinicId: params.clinicId,
      branchId: branches.size === 1 ? [...branches][0] : 'main',
      branchName: '',
      department: 'lab',
      description: `حساب معمل خارجي: ${orders[0].referral!.partnerName} (${orders.length} طلب)`,
      amount,
      category: 'lab_operations',
      expenseDate: ts.dateYmd,
      recordedAt: ts.iso,
      createdAt: ts.iso,
      updatedAt: ts.iso,
      paidAt: ts.iso,
      paidDate: ts.dateYmd,
      isPaid: true,
      recordedTimeCairo: ts.timeHm,
      paymentMethod: params.paymentMethod || 'cash',
      idempotencyKey: '',
      notes: orders.map((o) => o.orderNumber).join('، '),
      receiptUrl: '',
      recordedBy: params.actor,
      recordedByRole: params.actorRole,
      sourceType: 'manual',
      sourceId: params.partnerId,
      status: 'active',
      editHistory: [],
    })
    for (const o of orders) {
      tx.setDoc(`clinic_lab_orders/${o.id}`, { referral: { ...o.referral, paidAt: ts.iso, expenseId }, updatedAt: ts.iso }, true, true)
    }
    return { amount, expenseId, count: orders.length }
  })
}

export async function createLabOrderServer(params: {
  clinicId: string
  branchId?: string
  branchName?: string
  patientId?: string
  patientName: string
  patientPhone?: string
  appointmentId?: string
  prescriptionId?: string
  tests: Array<{
    testId: string
    testName: string
    testCode: string
    price: number
    discountAmount?: number
    sampleType?: string
    prepInstructions?: string
  }>
  /** Discount on the whole lab invoice, after per-test discounts. */
  invoiceDiscount?: { type?: 'fixed' | 'percentage'; value?: number } | null
  paymentStatus?: 'paid' | 'partial' | 'unpaid'
  paidAmount?: number
  paymentMethod?: PaymentMethodType
  billedWithAppointment?: boolean
  requestedBy: string
  orderDate?: string
  assignedLabQueue?: boolean
  assignLabQueue?: boolean
  orderType?: 'lab' | 'radiology' | 'mixed'
  radiologyModality?: string
  clinicalIndication?: string
  idempotencyKey?: string
}): Promise<LabOrder> {
  const ts = getCairoTimestampParts()
  const requestedTests = Array.isArray(params.tests) ? params.tests : []
  const sortedTestSignature = requestedTests
    .map((t) => String(t.testId || t.testCode || t.testName || '').trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join(',')
  const effectiveIdempotencyKey =
    params.idempotencyKey ||
    (params.prescriptionId && sortedTestSignature
      ? `rx_lab:${params.clinicId}:${params.prescriptionId}:${sortedTestSignature}`
      : undefined)

  if (effectiveIdempotencyKey || params.prescriptionId) {
    const existingOrders = await activeStore
      .queryByField('clinic_lab_orders', 'clinicId', params.clinicId, 200)
      .catch(() => [] as Record<string, any>[])
    const duplicate = existingOrders.find((ord: any) => {
      if (!ord || ord.status === 'cancelled') return false
      if (effectiveIdempotencyKey && ord.idempotencyKey === effectiveIdempotencyKey) return true
      if (params.prescriptionId && ord.prescriptionId === params.prescriptionId) {
        const existingSig = ord.testSignature || (Array.isArray(ord.tests) ? ord.tests : [])
          .map((t: any) => String(t?.testId || t?.testCode || t?.testName || '').trim().toLowerCase())
          .filter(Boolean)
          .sort()
          .join(',')
        return Boolean(sortedTestSignature && existingSig === sortedTestSignature)
      }
      return false
    })
    if (duplicate) {
      return duplicate as LabOrder
    }
  }
  const orderDate =
    params.orderDate && /^\d{4}-\d{2}-\d{2}$/.test(params.orderDate)
      ? params.orderDate
      : ts.dateYmd

  // Link to existing or newly allocated permanent patient code
  let patientId = params.patientId || ''
  let patientCode = ''
  if (patientId) {
    const pDoc = await activeStore.readDoc(`clinic_patients/${patientId}`).catch(() => null)
    if (pDoc) patientCode = String(pDoc.patientCode || '')
  }
  if (!patientCode && params.patientName && params.patientPhone) {
    const p = await allocateOrGetClinicPatientServer({
      clinicId: params.clinicId,
      name: params.patientName,
      phone: params.patientPhone,
    })
    patientId = p.id
    patientCode = p.patientCode
  }

  // Per-test discounts (capped at the test price) then an invoice discount.
  const bookedTests = await openLabPackages(params.clinicId, requestedTests)
  const pricedTests = bookedTests.map((t) => {
    const price = Math.max(0, Number(t.price) || 0)
    const discountAmount = Math.min(price, Math.max(0, Number(t.discountAmount) || 0))
    return discountAmount > 0 ? { ...t, price, discountAmount } : { ...t, price }
  })
  const grossPrice = Number(pricedTests.reduce((acc, t) => acc + t.price, 0).toFixed(2))
  const itemsDiscount = Number(
    pricedTests.reduce((acc, t) => acc + (Number((t as { discountAmount?: number }).discountAmount) || 0), 0).toFixed(2),
  )
  const afterItems = Math.max(0, grossPrice - itemsDiscount)
  const invValue = Math.max(0, Number(params.invoiceDiscount?.value) || 0)
  const invoiceDiscountAmount = invValue > 0
    ? Number(Math.min(afterItems, params.invoiceDiscount?.type === 'percentage' ? (afterItems * Math.min(100, invValue)) / 100 : invValue).toFixed(2))
    : 0
  const totalPrice = Number(Math.max(0, afterItems - invoiceDiscountAmount).toFixed(2))
  const discountTotal = Number((itemsDiscount + invoiceDiscountAmount).toFixed(2))
  const pStatus = params.paymentStatus || 'unpaid'
  const paidAmount =
    pStatus === 'paid'
      ? totalPrice
      : pStatus === 'unpaid'
      ? 0
      : Math.min(totalPrice, Math.max(0, Number(params.paidAmount || 0)))
  const dueAmount = Number((totalPrice - paidAmount).toFixed(2))

  const seq = await nextMonotonicCounter(`${params.clinicId}_lab_order`, 1000)
  const orderNumber = `LAB-${seq}`

  let labQueueNumber: number | undefined = undefined
  if (params.assignLabQueue) {
    labQueueNumber = await nextMonotonicCounter(
      `${params.clinicId}_lab_q_${params.branchId || 'main'}_${orderDate}`,
      0,
    )
  }

  const initialPaymentHistory =
    paidAmount > 0
      ? [
          {
            id: `labpay_${Date.now()}`,
            amount: paidAmount,
            paymentMethod: params.paymentMethod || 'cash',
            paidAt: ts.iso,
            paidDate: orderDate,
            recordedBy: params.requestedBy,
          },
        ]
      : []

  const orderData: Omit<LabOrder, 'id'> = {
    orderNumber,
    clinicId: params.clinicId,
    branchId: params.branchId || 'main',
    branchName: params.branchName || '',
    patientId,
    patientCode,
    patientName: params.patientName,
    patientPhone: params.patientPhone || '',
    appointmentId: params.appointmentId || '',
    prescriptionId: params.prescriptionId || '',
    billedWithAppointment: Boolean(params.billedWithAppointment),
    tests: pricedTests,
    ...(bookedTests !== requestedTests && sortedTestSignature ? { testSignature: sortedTestSignature } : {}),
    totalPrice,
    ...(discountTotal > 0
      ? {
          grossPrice,
          discountTotal,
          ...(invoiceDiscountAmount > 0
            ? { invoiceDiscount: { type: params.invoiceDiscount?.type === 'percentage' ? 'percentage' : 'fixed', value: invValue, amount: invoiceDiscountAmount } }
            : {}),
        }
      : {}),
    paidAmount,
    dueAmount,
    paymentStatus: dueAmount === 0 && totalPrice > 0 ? 'paid' : paidAmount > 0 ? 'partial' : pStatus,
    paymentMethod: params.paymentMethod || 'cash',
    paymentHistory: initialPaymentHistory,
    status: 'requested',
    requestedBy: params.requestedBy,
    requestedAt: ts.iso,
    orderDate,
    ...(params.orderType ? { orderType: params.orderType } : {}),
    ...(params.radiologyModality ? { radiologyModality: params.radiologyModality } : {}),
    ...(params.clinicalIndication ? { clinicalIndication: params.clinicalIndication } : {}),
    ...(labQueueNumber !== undefined ? { labQueueNumber } : {}),
    // A doctor's request from the prescription waits for the lab to book the patient in.
    ...(labQueueNumber === undefined && params.prescriptionId ? { awaitingCheckIn: true } : {}),
    ...(effectiveIdempotencyKey ? { idempotencyKey: effectiveIdempotencyKey } : {}),
    suppliesConsumed: false,
    suppliesConsumptionCost: 0,
    transitionHistory: [
      {
        fromStatus: null,
        toStatus: 'requested',
        at: ts.iso,
        by: params.requestedBy,
      },
    ],
    createdAt: ts.iso,
    updatedAt: ts.iso,
  }

  const id = await activeStore.createDoc('clinic_lab_orders', orderData)
  return { id, ...orderData }
}

/**
 * The lab books a patient in for a doctor's request: the chosen tests get a lab
 * queue number (and optional payment); tests the patient is not doing now stay
 * behind as a new doctor request so they can be booked another day.
 */
export async function checkInLabOrderServer(params: {
  clinicId: string
  orderId: string
  testIndexes?: number[]
  paymentStatus?: 'paid' | 'unpaid'
  paymentMethod?: PaymentMethodType
  actor: string
}): Promise<{ order: LabOrder; remainderOrder?: LabOrder }> {
  const order = (await activeStore.readDoc(`clinic_lab_orders/${params.orderId}`)) as LabOrder | null
  if (!order || order.clinicId !== params.clinicId) throw new Error('LAB_ORDER_NOT_FOUND')
  if (!isLabOrderAwaitingCheckIn(order)) throw new Error('LAB_ORDER_ALREADY_BOOKED')

  const allTests = Array.isArray(order.tests) ? order.tests : []
  const wanted = Array.isArray(params.testIndexes)
    ? Array.from(new Set(params.testIndexes.map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < allTests.length)))
    : allTests.map((_, i) => i)
  if (!wanted.length) throw new Error('LAB_CHECKIN_NO_TESTS')
  const chosen = allTests.filter((_, i) => wanted.includes(i))
  const remaining = allTests.filter((_, i) => !wanted.includes(i))

  const ts = getCairoTimestampParts()
  const branchId = String(order.branchId || 'main')
  // The patient is booked for today, whatever day the doctor wrote the request.
  const orderDate = ts.dateYmd
  const labQueueNumber = await nextMonotonicCounter(`${params.clinicId}_lab_q_${branchId}_${orderDate}`, 0)

  const totalPrice = Number(chosen.reduce((acc, t) => acc + (Number(t.price) || 0), 0).toFixed(2))
  const paid = params.paymentStatus === 'paid' ? totalPrice : 0
  const dueAmount = Number((totalPrice - paid).toFixed(2))
  const history = Array.isArray(order.transitionHistory) ? [...order.transitionHistory] : []
  history.push({ fromStatus: order.status, toStatus: 'awaiting_sample', at: ts.iso, by: params.actor, notes: 'حجز طلب الطبيب في المعمل' })
  const paymentHistory = Array.isArray(order.paymentHistory) ? [...order.paymentHistory] : []
  if (paid > 0) {
    paymentHistory.push({
      id: `labpay_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
      amount: paid,
      paymentMethod: params.paymentMethod || 'cash',
      paidAt: ts.iso,
      paidDate: orderDate,
      recordedBy: params.actor,
    })
  }

  const patch: Partial<LabOrder> = {
    tests: chosen,
    totalPrice,
    paidAmount: paid,
    dueAmount,
    paymentStatus: dueAmount === 0 && totalPrice > 0 ? 'paid' : 'unpaid',
    paymentMethod: params.paymentMethod || order.paymentMethod || 'cash',
    paymentHistory,
    status: 'awaiting_sample',
    orderDate,
    labQueueNumber,
    awaitingCheckIn: false,
    checkedInAt: ts.iso,
    checkedInBy: params.actor,
    transitionHistory: history,
    updatedAt: ts.iso,
  }

  let remainderOrder: LabOrder | undefined
  if (remaining.length) {
    const seq = await nextMonotonicCounter(`${params.clinicId}_lab_order`, 1000)
    const remainderTotal = Number(remaining.reduce((acc, t) => acc + (Number(t.price) || 0), 0).toFixed(2))
    const remainderData: Omit<LabOrder, 'id'> = {
      ...order,
      orderNumber: `LAB-${seq}`,
      tests: remaining,
      totalPrice: remainderTotal,
      paidAmount: 0,
      dueAmount: remainderTotal,
      paymentStatus: 'unpaid',
      paymentHistory: [],
      status: 'requested',
      awaitingCheckIn: true,
      transitionHistory: [{ fromStatus: null, toStatus: 'requested', at: ts.iso, by: params.actor, notes: `باقي طلب الطبيب ${order.orderNumber}` }],
      createdAt: ts.iso,
      updatedAt: ts.iso,
    }
    delete (remainderData as Partial<LabOrder>).labQueueNumber
    delete (remainderData as any).id
    // A different key so the prescription de-duplication never folds it back into the booked order.
    remainderData.idempotencyKey = `${order.idempotencyKey || order.id}:rest:${seq}`
    const remainderId = await activeStore.createDoc('clinic_lab_orders', remainderData)
    remainderOrder = { id: remainderId, ...remainderData }
  }

  await activeStore.writeDoc(`clinic_lab_orders/${params.orderId}`, patch as Record<string, any>, true)
  return { order: { ...order, ...patch, id: params.orderId } as LabOrder, remainderOrder }
}

export async function collectLabOrderPaymentServer(params: {
  clinicId: string
  orderId: string
  amount?: number
  paymentMethod?: PaymentMethodType
  paidDate?: string
  refund?: boolean
  actor: string
}): Promise<LabOrder> {
  const ts = getCairoTimestampParts()
  const paidDate =
    params.paidDate && /^\d{4}-\d{2}-\d{2}$/.test(params.paidDate)
      ? params.paidDate
      : ts.dateYmd

  return runInErpTransaction(async (tx) => {
    const order = (await tx.readDoc(`clinic_lab_orders/${params.orderId}`)) as LabOrder | null
    if (!order || order.clinicId !== params.clinicId) {
      throw new Error('LAB_ORDER_NOT_FOUND')
    }
    const total = Math.max(0, Number(order.totalPrice || 0))
    const prevPaid = Math.max(0, Number(order.paidAmount || 0))
    const history = Array.isArray(order.paymentHistory) ? [...order.paymentHistory] : []

    if (params.refund) {
      const refundAmt = Number(Math.min(prevPaid || total, Math.max(0, Number(params.amount ?? (prevPaid || total)))).toFixed(2))
      history.push({
        id: `labref_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
        amount: refundAmt,
        paymentMethod: params.paymentMethod || order.paymentMethod || 'cash',
        paidAt: ts.iso,
        paidDate,
        isRefund: true,
        recordedBy: params.actor,
      })
      const updated: LabOrder = {
        ...order,
        id: params.orderId,
        paymentStatus: 'refunded',
        refundAmount: refundAmt,
        refundedAt: ts.iso,
        paymentHistory: history,
        updatedAt: ts.iso,
      }
      tx.setDoc(`clinic_lab_orders/${params.orderId}`, updated as Record<string, any>, true, true)
      return updated
    }

    const rawPay = Number(params.amount ?? Math.max(0, total - prevPaid))
    if (!Number.isFinite(rawPay) || rawPay <= 0) {
      throw new Error('INVALID_PAYMENT_AMOUNT')
    }
    const remaining = Math.max(0, Number((total - prevPaid).toFixed(2)))
    const appliedPay = Number(Math.min(remaining, rawPay).toFixed(2))
    const nextPaid = Number((prevPaid + appliedPay).toFixed(2))
    const nextDue = Number(Math.max(0, total - nextPaid).toFixed(2))
    const nextStatus: LabOrder['paymentStatus'] = nextDue === 0 ? 'paid' : nextPaid > 0 ? 'partial' : 'unpaid'

    history.push({
      id: `labpay_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
      amount: appliedPay,
      paymentMethod: params.paymentMethod || order.paymentMethod || 'cash',
      paidAt: ts.iso,
      paidDate,
      recordedBy: params.actor,
    })

    const updated: LabOrder = {
      ...order,
      id: params.orderId,
      paidAmount: nextPaid,
      dueAmount: nextDue,
      paymentStatus: nextStatus,
      paymentMethod: params.paymentMethod || order.paymentMethod || 'cash',
      paymentHistory: history,
      updatedAt: ts.iso,
    }
    tx.setDoc(`clinic_lab_orders/${params.orderId}`, updated as Record<string, any>, true, true)
    return updated
  })
}

export async function transitionLabOrderServer(params: {
  clinicId: string
  orderId: string
  toStatus: LabOrderStatus
  actor: string
  actorRole: string
  notes?: string
}): Promise<{ order: LabOrder; blockedReason?: string }> {
  const order = (await activeStore.readDoc(`clinic_lab_orders/${params.orderId}`)) as LabOrder | null
  if (!order || order.clinicId !== params.clinicId) {
    throw new Error('LAB_ORDER_NOT_FOUND')
  }

  // Enforce permission for approving lab results
  if (params.toStatus === 'approved' && params.actorRole !== 'doctor' && params.actorRole !== 'owner') {
    throw new Error('FORBIDDEN_RESULT_APPROVAL')
  }

  let blockedReason: string | undefined
  if (params.toStatus === 'in_analysis' && !order.suppliesConsumed) {
    const consumeRes = await consumeLabSuppliesForOrderServer({
      clinicId: params.clinicId,
      orderId: params.orderId,
      actor: params.actor,
    })
    if (consumeRes.blockedReason) {
      blockedReason = consumeRes.blockedReason
      return { order: { ...order, id: params.orderId }, blockedReason }
    }
  }

  const nowIso = new Date().toISOString()
  const history = Array.isArray(order.transitionHistory) ? [...order.transitionHistory] : []
  history.push({
    fromStatus: order.status,
    toStatus: params.toStatus,
    at: nowIso,
    by: params.actor,
    ...(params.notes ? { notes: params.notes } : {}),
  })

  const refreshed = (await activeStore.readDoc(`clinic_lab_orders/${params.orderId}`)) || order
  const updated: LabOrder = {
    ...refreshed,
    id: params.orderId,
    status: params.toStatus,
    transitionHistory: history,
    updatedAt: nowIso,
  }

  await activeStore.writeDoc(`clinic_lab_orders/${params.orderId}`, updated, true)
  return { order: updated }
}

export type LabQueueAction =
  | 'call'
  | 'recall'
  | 'skip'
  | 'no_show'
  | 'complete_sample'
  | 'requeue'

export async function executeLabQueueActionServer(params: {
  clinicId: string
  orderId: string
  action: LabQueueAction
  actor: string
  actorRole: string
  allowConcurrent?: boolean
  notes?: string
}): Promise<{ order: LabOrder; blockedReason?: string }> {
  const nowIso = new Date().toISOString()

  if (params.action === 'complete_sample') {
    const res = await transitionLabOrderServer({
      clinicId: params.clinicId,
      orderId: params.orderId,
      toStatus: 'in_analysis',
      actor: params.actor,
      actorRole: params.actorRole,
      notes: params.notes || 'انتهاء مرحلة استقبال المريض وسحب العينة',
    })
    if (res.blockedReason) return res
    const completedOrder: LabOrder = {
      ...res.order,
      sampleCompletedAt: nowIso,
      updatedAt: nowIso,
    }
    await activeStore.writeDoc(
      `clinic_lab_orders/${params.orderId}`,
      { sampleCompletedAt: nowIso, updatedAt: nowIso },
      true,
    )
    return { order: completedOrder }
  }

  return runInErpTransaction(async (tx) => {
    const order = (await tx.readDoc(`clinic_lab_orders/${params.orderId}`)) as LabOrder | null
    if (!order || order.clinicId !== params.clinicId) {
      throw new Error('LAB_ORDER_NOT_FOUND')
    }

    const history = Array.isArray(order.transitionHistory) ? [...order.transitionHistory] : []
    const orderDate =
      order.orderDate ||
      (typeof order.createdAt === 'string' ? order.createdAt.slice(0, 10) : getCairoTimestampParts().dateYmd)
    const branchId = String(order.branchId || 'main')

    if (params.action === 'call' && !params.allowConcurrent) {
      const sameDayOrders = await activeStore
        .queryByFields('clinic_lab_orders', { clinicId: params.clinicId, orderDate }, 250)
        .catch(() => [] as Record<string, any>[])
      const occupied = sameDayOrders.find(
        (o) =>
          o &&
          String(o.id) !== params.orderId &&
          String(o.branchId || 'main') === branchId &&
          o.status === 'sample_collected',
      )
      if (occupied) {
        return {
          order: { ...order, id: params.orderId },
          blockedReason: `المعمل مشغول حالياً بالمريض رقم #${occupied.labQueueNumber || occupied.orderNumber}، يرجى إنهاء سحب العينة أولاً أو تخطي الدور.`,
        }
      }
    }

    let nextStatus: LabOrderStatus = order.status
    const patch: Record<string, any> = { updatedAt: nowIso }

    if (params.action === 'call') {
      if (
        order.status === 'requested' ||
        order.status === 'awaiting_sample' ||
        order.status === 'skipped' ||
        order.status === 'no_show'
      ) {
        nextStatus = 'sample_collected'
        history.push({
          fromStatus: order.status,
          toStatus: 'sample_collected',
          at: nowIso,
          by: params.actor,
          ...(params.notes ? { notes: params.notes } : {}),
        })
      }
      patch.calledAt = nowIso
    } else if (params.action === 'recall') {
      patch.calledAt = nowIso
    } else if (params.action === 'skip') {
      nextStatus = 'skipped'
      patch.skippedAt = nowIso
      history.push({
        fromStatus: order.status,
        toStatus: 'skipped',
        at: nowIso,
        by: params.actor,
        ...(params.notes ? { notes: params.notes } : {}),
      })
    } else if (params.action === 'no_show') {
      nextStatus = 'no_show'
      patch.noShowAt = nowIso
      history.push({
        fromStatus: order.status,
        toStatus: 'no_show',
        at: nowIso,
        by: params.actor,
        ...(params.notes ? { notes: params.notes } : {}),
      })
    } else if (params.action === 'requeue') {
      nextStatus = 'awaiting_sample'
      patch.requeuedAt = nowIso
      history.push({
        fromStatus: order.status,
        toStatus: 'awaiting_sample',
        at: nowIso,
        by: params.actor,
        ...(params.notes ? { notes: params.notes } : {}),
      })
    }

    patch.status = nextStatus
    patch.transitionHistory = history
    if (!order.labQueueNumber) {
      patch.labQueueNumber = await nextMonotonicCounter(
        `${params.clinicId}_lab_q_${branchId}_${orderDate}`,
        0,
      )
    }

    const updated: LabOrder = {
      ...order,
      ...patch,
      id: params.orderId,
    }
    tx.setDoc(`clinic_lab_orders/${params.orderId}`, patch, true, true)
    return { order: updated }
  })
}
