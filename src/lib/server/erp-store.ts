import 'server-only'

import {
  readDocument,
  writeDocument,
  createDocument,
  queryDocumentsByField,
  queryDocumentsByFields,
  acquireFirestoreLease,
  releaseFirestoreLease,
} from './firebase-rest'
import {
  normalizeSearchText,
  type ExpenseCategory,
  type ExpenseRecord,
  type InventoryItem,
  type InventoryMovement,
  type InventoryUnit,
  type LabOrder,
  type LabOrderStatus,
  type LabResultRecord,
  type LabTestDefinition,
  type PaymentMethodType,
  type PurchaseRecord,
  type SupplierRecord,
} from '@/lib/clinic-erp'
import { normalizePhoneDigits } from '@/lib/countryPhoneHelper'
import { resolveExpenseDateYmd } from '@/lib/financial-reporting'

export interface ErpStoreAdapter {
  readDoc: (path: string) => Promise<any | null>
  writeDoc: (path: string, data: Record<string, any>, merge?: boolean) => Promise<void>
  createDoc: (collection: string, data: Record<string, any>) => Promise<string>
  queryByField: (collection: string, field: string, value: string, limit?: number) => Promise<any[]>
  queryByFields: (collection: string, filters: Record<string, string>, limit?: number) => Promise<any[]>
  acquireLease: (path: string, runId: string, ttlMs: number) => Promise<boolean>
  releaseLease: (path: string, runId: string) => Promise<boolean>
}

const firestoreErpStore: ErpStoreAdapter = {
  readDoc: readDocument,
  writeDoc: writeDocument,
  createDoc: createDocument,
  queryByField: queryDocumentsByField,
  queryByFields: queryDocumentsByFields,
  acquireLease: async (path: string, runId: string, ttlMs: number) => {
    const res = await acquireFirestoreLease(path, runId, 'erp-store', ttlMs)
    return Boolean(res?.acquired)
  },
  releaseLease: releaseFirestoreLease,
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
  let seq = 1

  return {
    docs,
    async readDoc(path: string) {
      return docs.has(path) ? structuredClone(docs.get(path)) : null
    },
    async writeDoc(path: string, data: Record<string, any>, merge = false) {
      const prev = merge && docs.has(path) ? docs.get(path) : {}
      docs.set(path, { ...prev, ...structuredClone(data) })
    },
    async createDoc(collection: string, data: Record<string, any>) {
      const id = `${collection.replace(/[^a-z0-9]/gi, '_')}_${seq++}_${Date.now()}`
      docs.set(`${collection}/${id}`, { id, ...structuredClone(data) })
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
  }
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
    acquired = await activeStore.acquireLease(leasePath, runId, 5000).catch(() => false)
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
      const nextNum = await nextMonotonicCounter(`${clinicId}_patient_code`, 10000)
      patientCode = String(nextNum)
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

  // 2. Allocate brand new numeric code atomically (never reused)
  const nextNum = await nextMonotonicCounter(`${clinicId}_patient_code`, 10000)
  const patientCode = String(nextNum)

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

/* ============================================================================
 * 2. EXPENSES & ACCOUNTING CANCELLATION
 * ============================================================================ */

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
  idempotencyKey?: string
  notes?: string
  receiptUrl?: string
  recordedBy: string
  recordedByRole: string
  sourceType?: 'manual' | 'purchase'
  sourceId?: string
}): Promise<ExpenseRecord> {
  if (params.idempotencyKey) {
    const existing = await activeStore
      .queryByFields('clinic_expenses', { clinicId: params.clinicId, idempotencyKey: params.idempotencyKey }, 1)
      .catch(() => [])
    if (existing[0]) {
      return existing[0] as ExpenseRecord
    }
  }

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

  const updated: ExpenseRecord & Record<string, any> = {
    ...existing,
    id: params.expenseId,
    description: params.description !== undefined ? String(params.description).trim() : existing.description,
    amount: Number(nextAmount.toFixed(2)),
    category: params.category || existing.category,
    expenseDate:
      params.expenseDate && /^\d{4}-\d{2}-\d{2}$/.test(params.expenseDate)
        ? params.expenseDate
        : existing.expenseDate,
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
  }

  await activeStore.writeDoc(`clinic_expenses/${params.expenseId}`, cancelled, true)
  return cancelled
}

export async function listExpensesServer(clinicId: string): Promise<ExpenseRecord[]> {
  const rows = await activeStore.queryByField('clinic_expenses', 'clinicId', clinicId, 500).catch(() => [])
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
  const rows = await activeStore.queryByField('clinic_purchases', 'clinicId', clinicId, 500).catch(() => [])
  return rows.sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
}

export async function listInventoryItemsServer(clinicId: string): Promise<InventoryItem[]> {
  return activeStore.queryByField('clinic_inventory_items', 'clinicId', clinicId, 500).catch(() => [])
}

export async function listLabOrdersServer(clinicId: string): Promise<LabOrder[]> {
  return activeStore.queryByField('clinic_lab_orders', 'clinicId', clinicId, 500).catch(() => [])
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
      updatedAt: nowIso,
    }
    await activeStore.writeDoc(`clinic_inventory_items/${params.itemId}`, updated, true)
    return updated
  }

  // Prevent duplicate item with exact same normalized name & unit within same clinic
  const existingItems = await activeStore
    .queryByField('clinic_inventory_items', 'clinicId', params.clinicId, 500)
    .catch(() => [])
  const normNew = normalizeSearchText(cleanName)
  const dup = existingItems.find(
    (i: any) => i.status !== 'inactive' && normalizeSearchText(i.name) === normNew && i.unit === params.unit,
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
  idempotencyKey?: string
  notes?: string
  createdBy: string
  createdByRole: string
}): Promise<{ purchase: PurchaseRecord; expense: ExpenseRecord | null; deduplicated: boolean }> {
  // 1. Idempotency check to prevent duplicate submissions
  if (params.idempotencyKey) {
    const existing = await activeStore
      .queryByFields('clinic_purchases', { clinicId: params.clinicId, idempotencyKey: params.idempotencyKey }, 1)
      .catch(() => [])
    if (existing.length > 0) {
      const p = existing[0] as PurchaseRecord
      const exp = p.expenseId ? await activeStore.readDoc(`clinic_expenses/${p.expenseId}`).catch(() => null) : null
      return { purchase: p, expense: exp, deduplicated: true }
    }
  }

  const nowIso = new Date().toISOString()
  const received = params.received !== false
  const resolvedItems: PurchaseRecord['items'] = []
  let totalAmount = 0

  for (const line of params.items || []) {
    const qty = Number(line.quantity)
    const unitPrice = Number(line.unitPrice)
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0) {
      throw new Error('INVALID_PURCHASE_LINE')
    }
    const lineTotal = Number((qty * unitPrice).toFixed(2))
    totalAmount += lineTotal

    let itemDoc: InventoryItem | null = null
    if (line.itemId) {
      itemDoc = await activeStore.readDoc(`clinic_inventory_items/${line.itemId}`)
    }
    if (!itemDoc) {
      // Check if an item with same normalized name & unit already exists
      const existingAll = await activeStore
        .queryByField('clinic_inventory_items', 'clinicId', params.clinicId, 500)
        .catch(() => [])
      const found = existingAll.find(
        (i: any) => normalizeSearchText(i.name) === normalizeSearchText(line.itemName) && i.unit === line.unit,
      )
      if (found) {
        itemDoc = found
      } else {
        itemDoc = await upsertInventoryItemServer({
          clinicId: params.clinicId,
          branchId: params.branchId,
          name: line.itemName,
          category: line.category || 'مستلزمات طبية',
          unit: line.unit,
          quantity: 0,
          lastPurchasePrice: unitPrice,
          supplierId: params.supplierId,
          supplierName: params.supplierName,
          expiryDate: line.expiryDate,
          batchNumber: line.batchNumber,
        })
      }
    }

    if (!itemDoc) {
      throw new Error(`INVENTORY_ITEM_NOT_FOUND:${line.itemId || line.itemName}`)
    }

    if (received) {
      const prevQty = Number(itemDoc.quantity || 0)
      const newQty = Number((prevQty + qty).toFixed(3))
      await activeStore.writeDoc(
        `clinic_inventory_items/${itemDoc.id}`,
        {
          quantity: newQty,
          lastPurchasePrice: unitPrice,
          supplierId: params.supplierId || itemDoc.supplierId || '',
          supplierName: params.supplierName || itemDoc.supplierName || '',
          expiryDate: line.expiryDate || itemDoc.expiryDate || '',
          batchNumber: line.batchNumber || itemDoc.batchNumber || '',
          usageCount: Number(itemDoc.usageCount || 0) + 1,
          updatedAt: nowIso,
        },
        true,
      )

      await activeStore.createDoc('clinic_inventory_movements', {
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
        referenceId: params.invoiceNumber || '',
        createdBy: params.createdBy,
        createdAt: nowIso,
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
      : Math.min(totalAmount, Math.max(0, Number(params.paidAmount || 0)))
  const dueAmount = Number((totalAmount - paidAmount).toFixed(2))

  let createdExpense: ExpenseRecord | null = null
  if (paidAmount > 0) {
    const itemSummary = resolvedItems.map((i) => `${i.itemName} (${i.quantity})`).join('، ')
    createdExpense = await createExpenseServer({
      clinicId: params.clinicId,
      branchId: params.branchId,
      branchName: params.branchName,
      department: 'general',
      description: `مشتريات مخزون: ${itemSummary}${params.supplierName ? ` — المورد: ${params.supplierName}` : ''}`,
      amount: paidAmount,
      category: 'purchases',
      paymentMethod: params.paymentMethod || 'cash',
      notes: params.notes,
      recordedBy: params.createdBy,
      recordedByRole: params.createdByRole,
      idempotencyKey: params.idempotencyKey ? `${params.idempotencyKey}_exp` : undefined,
      sourceType: 'purchase',
      sourceId: params.invoiceNumber || '',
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
    paymentStatus: params.paymentStatus,
    paymentMethod: params.paymentMethod || 'cash',
    received,
    expenseId: createdExpense?.id || '',
    status: 'completed',
    idempotencyKey: params.idempotencyKey || '',
    notes: params.notes || '',
    createdBy: params.createdBy,
    createdAt: nowIso,
  }

  const purchaseId = await activeStore.createDoc('clinic_purchases', purchaseData)
  return { purchase: { id: purchaseId, ...purchaseData }, expense: createdExpense, deduplicated: false }
}

export async function reversePurchaseServer(params: {
  clinicId: string
  purchaseId: string
  cancelledBy: string
  reason?: string
}): Promise<PurchaseRecord> {
  const purchase = (await activeStore.readDoc(`clinic_purchases/${params.purchaseId}`)) as PurchaseRecord | null
  if (!purchase || purchase.clinicId !== params.clinicId) {
    throw new Error('PURCHASE_NOT_FOUND')
  }
  if (purchase.status !== 'completed') {
    return { ...purchase, id: params.purchaseId }
  }

  const nowIso = new Date().toISOString()

  if (purchase.received) {
    for (const line of purchase.items || []) {
      const item = await activeStore.readDoc(`clinic_inventory_items/${line.itemId}`)
      if (item) {
        const prevQty = Number(item.quantity || 0)
        const newQty = Math.max(0, Number((prevQty - line.quantity).toFixed(3)))
        await activeStore.writeDoc(
          `clinic_inventory_items/${line.itemId}`,
          { quantity: newQty, updatedAt: nowIso },
          true,
        )
        await activeStore.createDoc('clinic_inventory_movements', {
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
  }

  if (purchase.expenseId) {
    await cancelExpenseServer({
      clinicId: params.clinicId,
      expenseId: purchase.expenseId,
      cancelledBy: params.cancelledBy,
      reason: params.reason || 'إلغاء / مرتجع فاتورة مشتريات',
    }).catch(() => null)
  }

  const updated: PurchaseRecord = {
    ...purchase,
    id: params.purchaseId,
    status: 'returned',
  }
  await activeStore.writeDoc(`clinic_purchases/${params.purchaseId}`, updated, true)
  return updated
}

/* ============================================================================
 * 4. LABORATORY ORDERS, TRANSITIONS, CONSUMPTION & RESULTS
 * ============================================================================ */

export async function consumeLabSuppliesForOrderServer(params: {
  clinicId: string
  orderId: string
  actor: string
}): Promise<{ consumed: boolean; totalCost: number; blockedReason?: string }> {
  const order = (await activeStore.readDoc(`clinic_lab_orders/${params.orderId}`)) as LabOrder | null
  if (!order || order.clinicId !== params.clinicId) {
    throw new Error('LAB_ORDER_NOT_FOUND')
  }
  // Never deduct supplies twice!
  if (order.suppliesConsumed) {
    return { consumed: false, totalCost: Number(order.suppliesConsumptionCost || 0) }
  }

  const today = getCairoTimestampParts().dateYmd
  const nowIso = new Date().toISOString()
  let totalCost = 0

  // Gather required supplies from test definitions
  const deductions: Array<{ item: InventoryItem; qty: number }> = []
  for (const t of order.tests || []) {
    const testDef = (await activeStore.readDoc(`clinic_lab_tests/${t.testId}`)) as LabTestDefinition | null
    if (!testDef?.supplies?.length) continue
    for (const sup of testDef.supplies) {
      const item = (await activeStore.readDoc(`clinic_inventory_items/${sup.itemId}`)) as InventoryItem | null
      if (!item) continue
      if (item.expiryDate && item.expiryDate < today) {
        return {
          consumed: false,
          totalCost: 0,
          blockedReason: `الصنف «${item.name}» منتهي الصلاحية (${item.expiryDate}) — لا يمكن استخدامه في التحليل.`,
        }
      }
      if (Number(item.quantity || 0) < Number(sup.quantity || 0)) {
        return {
          consumed: false,
          totalCost: 0,
          blockedReason: `الكمية المتاحة من «${item.name}» غير كافية في المخزون.`,
        }
      }
      deductions.push({ item, qty: Number(sup.quantity || 0) })
    }
  }

  for (const { item, qty } of deductions) {
    const prevQty = Number(item.quantity || 0)
    const newQty = Number((prevQty - qty).toFixed(3))
    const lineCost = Number((qty * Number(item.lastPurchasePrice || 0)).toFixed(2))
    totalCost += lineCost

    await activeStore.writeDoc(
      `clinic_inventory_items/${item.id}`,
      { quantity: newQty, updatedAt: nowIso },
      true,
    )
    await activeStore.createDoc('clinic_inventory_movements', {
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
  await activeStore.writeDoc(
    `clinic_lab_orders/${params.orderId}`,
    {
      suppliesConsumed: true,
      suppliesConsumptionCost: totalCost,
      updatedAt: nowIso,
    },
    true,
  )

  return { consumed: true, totalCost }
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
    sampleType?: string
    prepInstructions?: string
  }>
  paymentStatus?: 'paid' | 'partial' | 'unpaid'
  paidAmount?: number
  paymentMethod?: PaymentMethodType
  requestedBy: string
  orderDate?: string
  assignLabQueue?: boolean
}): Promise<LabOrder> {
  const ts = getCairoTimestampParts()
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

  const totalPrice = Number(
    (params.tests || []).reduce((acc, t) => acc + (Number(t.price) || 0), 0).toFixed(2),
  )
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
    tests: params.tests || [],
    totalPrice,
    paidAmount,
    dueAmount,
    paymentStatus: pStatus,
    paymentMethod: params.paymentMethod || 'cash',
    status: 'requested',
    requestedBy: params.requestedBy,
    requestedAt: ts.iso,
    orderDate,
    ...(labQueueNumber !== undefined ? { labQueueNumber } : {}),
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
