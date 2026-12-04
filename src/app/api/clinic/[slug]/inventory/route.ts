import { NextRequest, NextResponse } from 'next/server'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { sameOriginMutation } from '@/lib/server/push-access'
import { isClinicFeatureEnabled } from '@/lib/featurePermissions'
import { createDocument, queryDocumentsByField, readDocument, writeDocument } from '@/lib/server/firebase-rest'
import {
  autocompleteInventoryItems,
  getInventoryAlerts,
  type InventoryItem,
} from '@/lib/clinic-erp'
import {
  createPurchaseServer,
  reversePurchaseServer,
  upsertInventoryItemServer,
} from '@/lib/server/erp-store'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params
  const staff = await getCurrentClinicStaff(req, slug)
  if (!staff) return NextResponse.json({ error: 'غير مصرح' }, { status: 401, headers: noStore })

  if (!isClinicFeatureEnabled(staff.clinic, 'inventory') && !isClinicFeatureEnabled(staff.clinic, 'purchases')) {
    return NextResponse.json({ error: 'نظام المخزون والمشتريات غير مفعل لهذه العيادة' }, { status: 403, headers: noStore })
  }

  const { searchParams } = new URL(req.url)
  const autoQ = searchParams.get('autocomplete')

  const items = (await queryDocumentsByField('clinic_inventory_items', 'clinicId', staff.clinicId, 500).catch(() => [])) as InventoryItem[]

  if (autoQ !== null) {
    const suggestions = autocompleteInventoryItems(items, autoQ, 12)
    return NextResponse.json({ success: true, suggestions }, { headers: noStore })
  }

  const [movements, purchases, suppliers] = await Promise.all([
    queryDocumentsByField('clinic_inventory_movements', 'clinicId', staff.clinicId, 200).catch(() => []),
    queryDocumentsByField('clinic_purchases', 'clinicId', staff.clinicId, 200).catch(() => []),
    queryDocumentsByField('clinic_suppliers', 'clinicId', staff.clinicId, 200).catch(() => []),
  ])

  const alerts = getInventoryAlerts(items)

  return NextResponse.json(
    {
      success: true,
      items: items.sort((a, b) => (b.usageCount || 0) - (a.usageCount || 0)),
      movements: movements.sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))),
      purchases: purchases.sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))),
      suppliers,
      alerts,
    },
    { headers: noStore },
  )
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

  try {
    if (action === 'upsert_item') {
      const item = await upsertInventoryItemServer({
        clinicId: staff.clinicId,
        itemId: body.itemId,
        branchId: body.branchId || 'main',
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
      })
      return NextResponse.json({ success: true, item }, { headers: noStore })
    }

    if (action === 'create_purchase') {
      const result = await createPurchaseServer({
        clinicId: staff.clinicId,
        branchId: body.branchId || 'main',
        branchName: body.branchName || '',
        supplierId: body.supplierId,
        supplierName: body.supplierName,
        invoiceNumber: body.invoiceNumber,
        items: body.items || [],
        paymentStatus: body.paymentStatus || 'paid',
        paidAmount: body.paidAmount !== undefined ? Number(body.paidAmount) : undefined,
        paymentMethod: body.paymentMethod || 'cash',
        received: body.received !== false,
        idempotencyKey: body.idempotencyKey,
        notes: body.notes,
        createdBy: actor,
        createdByRole: String(staff.user.role),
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
        await writeDocument(
          `clinic_suppliers/${body.supplierId}`,
          { name, phone: body.phone || '', email: body.email || '', address: body.address || '', notes: body.notes || '' },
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
      const item = await readDocument(`clinic_inventory_items/${itemId}`)
      if (!item || item.clinicId !== staff.clinicId) {
        return NextResponse.json({ error: 'الصنف غير موجود' }, { status: 404, headers: noStore })
      }
      const prevQty = Number(item.quantity || 0)
      const newQty = Math.max(0, Number((prevQty + delta).toFixed(3)))
      const nowIso = new Date().toISOString()
      await writeDocument(`clinic_inventory_items/${itemId}`, { quantity: newQty, updatedAt: nowIso }, true)
      await createDocument('clinic_inventory_movements', {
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
        notes: body.notes || 'تسوية جردية',
        createdBy: actor,
        createdAt: nowIso,
      })
      return NextResponse.json({ success: true, newQty }, { headers: noStore })
    }

    return NextResponse.json({ error: 'إجراء غير معروف' }, { status: 400, headers: noStore })
  } catch (err: any) {
    const msg =
      err?.message === 'DUPLICATE_INVENTORY_ITEM'
        ? 'يوجد صنف مسجل بنفس الاسم والوحدة بالفعل.'
        : err?.message || 'حدث خطأ أثناء تنفيذ العملية'
    return NextResponse.json({ error: msg }, { status: 400, headers: noStore })
  }
}
