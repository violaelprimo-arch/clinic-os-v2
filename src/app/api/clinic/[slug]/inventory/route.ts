import crypto from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { sameOriginMutation } from '@/lib/server/push-access'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'
import { matchesBranchFilter } from '@/lib/financial-reporting'
import {
  createDocument,
  FirestoreQuotaError,
  queryAllDocumentsByField,
  readDocument,
  runFirestoreTransaction,
  writeDocument,
} from '@/lib/server/firebase-rest'
import {
  autocompleteInventoryItems,
  getInventoryAlerts,
  normalizeInventoryScope,
  resolveInventoryItemScope,
  type InventoryItem,
  type InventoryStockScope,
} from '@/lib/clinic-erp'
import {
  createPurchaseServer,
  recordPurchasePaymentServer,
  reversePurchaseServer,
  upsertInventoryItemServer,
} from '@/lib/server/erp-store'
import { publicErrorMessage } from '@/lib/server/public-error'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

/** Lab staff only ever see and write lab stock; everyone else may pick a book. */
function resolveRequestedScope(role: string, requested: unknown): InventoryStockScope | null {
  if (role === 'lab') return 'lab'
  return normalizeInventoryScope(requested)
}

/** Item ids that legacy data ties to the lab: lab test supplies and lab consumption movements. */
async function collectLegacyLabItemIds(clinicId: string, movements?: any[]): Promise<Set<string>> {
  const ids = new Set<string>()
  const labTests = await queryAllDocumentsByField('clinic_lab_tests', 'clinicId', clinicId).catch(() => [] as any[])
  for (const t of labTests) {
    for (const sup of Array.isArray(t?.supplies) ? t.supplies : []) {
      if (sup?.itemId) ids.add(String(sup.itemId))
    }
  }
  for (const m of movements || []) {
    if (m?.type === 'lab_consume' && m.itemId) ids.add(String(m.itemId))
  }
  return ids
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await context.params
    const staff = await getCurrentClinicStaff(req, slug)
    if (!staff) return NextResponse.json({ error: 'غير مصرح' }, { status: 401, headers: noStore })

    if (!isClinicFeatureEnabled(staff.clinic, 'inventory') && !isClinicFeatureEnabled(staff.clinic, 'purchases')) {
      return NextResponse.json({ error: 'نظام المخزون والمشتريات غير مفعل لهذه العيادة' }, { status: 403, headers: noStore })
    }

    const { searchParams } = new URL(req.url)
    const autoQ = searchParams.get('autocomplete')
    const requestedBranchId = searchParams.get('branchId') || ''
    const enforcedBranchId =
      (staff.user.role === 'assistant' || staff.user.role === 'lab') && staff.user.branchId
        ? String(staff.user.branchId)
        : requestedBranchId

    const scope = resolveRequestedScope(String(staff.user.role), searchParams.get('scope'))

    const rawItems = (await queryAllDocumentsByField('clinic_inventory_items', 'clinicId', staff.clinicId)) as unknown as InventoryItem[]
    const branchItems = enforcedBranchId
      ? rawItems.filter((item) => matchesBranchFilter(item.branchId, enforcedBranchId))
      : rawItems

    if (autoQ !== null) {
      let pool = branchItems
      if (scope) {
        const labIds = await collectLegacyLabItemIds(staff.clinicId)
        pool = branchItems.filter((item) => resolveInventoryItemScope(item, labIds) === scope)
      }
      const suggestions = autocompleteInventoryItems(pool, autoQ, 12)
      return NextResponse.json({ success: true, suggestions }, { headers: noStore })
    }

    const [rawMovements, rawPurchases, suppliers] = await Promise.all([
      queryAllDocumentsByField('clinic_inventory_movements', 'clinicId', staff.clinicId),
      queryAllDocumentsByField('clinic_purchases', 'clinicId', staff.clinicId),
      queryAllDocumentsByField('clinic_suppliers', 'clinicId', staff.clinicId),
    ])

    const labIds = await collectLegacyLabItemIds(staff.clinicId, rawMovements)
    const itemScopeById = new Map<string, InventoryStockScope>()
    for (const item of rawItems) itemScopeById.set(String(item.id), resolveInventoryItemScope(item, labIds))
    const scopedItems = branchItems.map((item) => ({ ...item, stockScope: itemScopeById.get(String(item.id)) || 'clinic' }))
    const items = scope ? scopedItems.filter((item) => item.stockScope === scope) : scopedItems

    const movementScope = (m: any): InventoryStockScope =>
      normalizeInventoryScope(m?.stockScope) || itemScopeById.get(String(m?.itemId || '')) || 'clinic'
    const purchaseScope = (p: any): InventoryStockScope =>
      normalizeInventoryScope(p?.stockScope) ||
      ((Array.isArray(p?.items) ? p.items : []).some((line: any) => itemScopeById.get(String(line?.itemId || '')) === 'lab')
        ? 'lab'
        : 'clinic')

    const movements = rawMovements
      .filter((m: any) => !enforcedBranchId || matchesBranchFilter(m.branchId, enforcedBranchId))
      .map((m: any) => ({ ...m, stockScope: movementScope(m) }))
      .filter((m: any) => !scope || m.stockScope === scope)
    const purchases = rawPurchases
      .filter((p: any) => !enforcedBranchId || matchesBranchFilter(p.branchId, enforcedBranchId))
      .map((p: any) => ({ ...p, stockScope: purchaseScope(p) }))
      .filter((p: any) => !scope || p.stockScope === scope)

    const alerts = getInventoryAlerts(items)

    return NextResponse.json(
      {
        success: true,
        items: items.sort((a, b) => (b.usageCount || 0) - (a.usageCount || 0)),
        movements: movements.sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))),
        purchases: purchases.sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))),
        suppliers,
        alerts,
        scope: scope || 'all',
        counts: {
          clinic: scopedItems.filter((i) => i.stockScope === 'clinic').length,
          lab: scopedItems.filter((i) => i.stockScope === 'lab').length,
        },
      },
      { headers: noStore },
    )
  } catch (err: any) {
    console.error('Inventory GET error:', err?.message || err)
    const status = err instanceof FirestoreQuotaError ? 503 : 500
    return NextResponse.json(
      { error: status === 503 ? 'قاعدة البيانات مزدحمة مؤقتاً' : 'تعذر تحميل بيانات المخزون والمشتريات' },
      { status, headers: noStore },
    )
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  if (!sameOriginMutation(req)) {
    return NextResponse.json({ error: 'طلب غير مصرح' }, { status: 403, headers: noStore })
  }

  const { slug } = await context.params
  const staff = await getCurrentClinicStaff(req, slug)
  if (!staff) return NextResponse.json({ error: 'غير مصرح' }, { status: 401, headers: noStore })

  if (!isClinicFeatureEnabled(staff.clinic, 'inventory') && !isClinicFeatureEnabled(staff.clinic, 'purchases')) {
    return NextResponse.json({ error: 'نظام المخزون والمشتريات غير مفعل لهذه العيادة' }, { status: 403, headers: noStore })
  }

  const body = await req.json().catch(() => ({}))
  const action = String(body?.action || '')
  const actor = String(staff.user.email || staff.user.username || staff.user.role)
  const assistantBranchId =
    (staff.user.role === 'assistant' || staff.user.role === 'lab') && staff.user.branchId
      ? String(staff.user.branchId)
      : null
  const effectiveBranchId = assistantBranchId || String(body.branchId || 'main')
  const stockScope = resolveRequestedScope(String(staff.user.role), body.stockScope) || undefined

  try {
    if (action === 'upsert_item') {
      if (body.itemId && assistantBranchId) {
        const existingItem = await readDocument(`clinic_inventory_items/${body.itemId}`)
        if (existingItem && existingItem.clinicId === staff.clinicId && !matchesBranchFilter(String(existingItem.branchId || ''), assistantBranchId)) {
          return NextResponse.json({ error: 'غير مصرح بتعديل صنف تابع لفرع آخر' }, { status: 403, headers: noStore })
        }
      }
      const item = await upsertInventoryItemServer({
        clinicId: staff.clinicId,
        itemId: body.itemId,
        branchId: effectiveBranchId,
        name: body.name,
        internalCode: body.internalCode,
        category: body.category,
        unit: body.unit || 'piece',
        quantity: body.quantity !== undefined ? Number(body.quantity) : undefined,
        minQuantity: body.minQuantity !== undefined ? Number(body.minQuantity) : undefined,
        lastPurchasePrice: body.lastPurchasePrice !== undefined ? Number(body.lastPurchasePrice) : undefined,
        supplierId: body.supplierId,
        supplierName: body.supplierName,
        expiryDate: body.expiryDate,
        batchNumber: body.batchNumber,
        notes: body.notes,
        stockScope,
      })
      return NextResponse.json({ success: true, item }, { headers: noStore })
    }

    if (action === 'create_purchase') {
      const result = await createPurchaseServer({
        clinicId: staff.clinicId,
        branchId: effectiveBranchId,
        branchName: body.branchName || '',
        supplierId: body.supplierId,
        supplierName: body.supplierName,
        invoiceNumber: body.invoiceNumber,
        purchaseDate: body.purchaseDate,
        paidDate: body.paidDate,
        items: body.items || [],
        paymentStatus: body.paymentStatus || 'paid',
        paidAmount: body.paidAmount !== undefined ? Number(body.paidAmount) : undefined,
        paymentMethod: body.paymentMethod || 'cash',
        received: body.received !== false,
        idempotencyKey: body.idempotencyKey,
        notes: body.notes,
        createdBy: actor,
        createdByRole: String(staff.user.role),
        stockScope,
      })
      return NextResponse.json({ success: true, ...result }, { headers: noStore })
    }

    if (action === 'record_payment') {
      if (assistantBranchId) {
        const existingPurchase = await readDocument(`clinic_purchases/${String(body.purchaseId || '')}`)
        if (existingPurchase && existingPurchase.clinicId === staff.clinicId && !matchesBranchFilter(String(existingPurchase.branchId || ''), assistantBranchId)) {
          return NextResponse.json({ error: 'غير مصرح بسداد فاتورة تابعة لفرع آخر' }, { status: 403, headers: noStore })
        }
      }
      const result = await recordPurchasePaymentServer({
        clinicId: staff.clinicId,
        purchaseId: String(body.purchaseId || ''),
        amount: Number(body.amount),
        paymentMethod: body.paymentMethod || 'cash',
        paidDate: body.paidDate,
        notes: body.notes,
        idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
        recordedBy: actor,
        recordedByRole: String(staff.user.role),
      })
      return NextResponse.json({ success: true, ...result }, { headers: noStore })
    }

    if (action === 'reverse_purchase') {
      if (staff.user.role !== 'doctor') {
        return NextResponse.json({ error: 'إلغاء فواتير الشراء متاح للطبيب فقط' }, { status: 403, headers: noStore })
      }
      const purchase = await reversePurchaseServer({
        clinicId: staff.clinicId,
        purchaseId: String(body.purchaseId || ''),
        cancelledBy: actor,
        reason: body.reason,
      })
      return NextResponse.json({ success: true, purchase }, { headers: noStore })
    }

    if (action === 'upsert_supplier') {
      const name = String(body.name || '').trim()
      if (!name) return NextResponse.json({ error: 'اسم المورد مطلوب' }, { status: 400, headers: noStore })
      const nowIso = new Date().toISOString()
      if (body.supplierId) {
        const existingSupplier = await readDocument(`clinic_suppliers/${String(body.supplierId)}`)
        if (!existingSupplier || existingSupplier.clinicId !== staff.clinicId) {
          return NextResponse.json({ error: 'المورد غير موجود' }, { status: 404, headers: noStore })
        }
        await writeDocument(
          `clinic_suppliers/${body.supplierId}`,
          {
            name,
            phone: body.phone || '',
            email: body.email || '',
            address: body.address || '',
            notes: body.notes || '',
            updatedAt: nowIso,
          },
          true,
        )
        return NextResponse.json({ success: true, id: body.supplierId }, { headers: noStore })
      }
      const id = await createDocument('clinic_suppliers', {
        clinicId: staff.clinicId,
        name,
        phone: body.phone || '',
        email: body.email || '',
        address: body.address || '',
        notes: body.notes || '',
        createdAt: nowIso,
      })
      return NextResponse.json({ success: true, id }, { headers: noStore })
    }

    if (action === 'adjust_stock') {
      const itemId = String(body.itemId || '').trim()
      const delta = Number(body.delta || 0)
      if (!itemId || !Number.isFinite(delta) || delta === 0) {
        return NextResponse.json({ error: 'بيانات تسوية المخزون غير صالحة' }, { status: 400, headers: noStore })
      }
      const res = await runFirestoreTransaction(async (tx) => {
        const item = await tx.readDoc(`clinic_inventory_items/${itemId}`)
        if (!item || item.clinicId !== staff.clinicId) {
          throw new Error('ITEM_NOT_FOUND')
        }
        if (assistantBranchId && !matchesBranchFilter(String(item.branchId || ''), assistantBranchId)) {
          throw new Error('FORBIDDEN_BRANCH')
        }
        const prevQty = Number(item.quantity || 0)
        const newQty = Math.max(0, Number((prevQty + delta).toFixed(3)))
        const nowIso = new Date().toISOString()
        tx.setDoc(`clinic_inventory_items/${itemId}`, { quantity: newQty, updatedAt: nowIso }, true, true)
        const mvId = `mv_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
        tx.createOnlyDoc('clinic_inventory_movements', mvId, {
          clinicId: staff.clinicId,
          branchId: item.branchId || 'main',
          itemId,
          itemName: item.name,
          type: delta < 0 && body.reason === 'expired' ? 'expired_writeoff' : 'manual_adjust',
          quantityDelta: delta,
          previousQty: prevQty,
          newQty,
          unitCost: Number(item.lastPurchasePrice || 0),
          totalCost: Number((Math.abs(delta) * Number(item.lastPurchasePrice || 0)).toFixed(2)),
          referenceType: 'manual',
          ...(normalizeInventoryScope(item.stockScope) ? { stockScope: item.stockScope } : {}),
          notes: body.notes || 'تسوية جردية',
          createdBy: actor,
          createdAt: nowIso,
        })
        return newQty
      })
      return NextResponse.json({ success: true, newQty: res }, { headers: noStore })
    }

    return NextResponse.json({ error: 'إجراء غير معروف' }, { status: 400, headers: noStore })
  } catch (err: any) {
    if (err?.message === 'ITEM_NOT_FOUND') {
      return NextResponse.json({ error: 'الصنف غير موجود' }, { status: 404, headers: noStore })
    }
    if (err?.message === 'FORBIDDEN_BRANCH') {
      return NextResponse.json({ error: 'غير مصرح بتعديل مخزون فرع آخر' }, { status: 403, headers: noStore })
    }
    const msg =
      err?.message === 'DUPLICATE_INVENTORY_ITEM'
        ? 'يوجد صنف مسجل بنفس الاسم والوحدة بالفعل.'
        : publicErrorMessage(err, 'حدث خطأ أثناء تنفيذ العملية')
    const status = err instanceof FirestoreQuotaError ? 503 : 400
    return NextResponse.json({ error: msg }, { status, headers: noStore })
  }
}
