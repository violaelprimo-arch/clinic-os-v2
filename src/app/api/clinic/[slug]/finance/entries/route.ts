import { NextRequest, NextResponse } from 'next/server'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { sameOriginMutation } from '@/lib/server/push-access'
import {
  FirestoreQuotaError,
  deleteDocumentsBatch,
  readDocument,
  readDocumentBatch,
  writeDocument,
} from '@/lib/server/firebase-rest'
import { reversePurchaseServer } from '@/lib/server/erp-store'
import { upsertAppointmentInRoom } from '@/lib/server/queue-room-client'
import { auditClinicDeletion } from '@/lib/server/clinic-data-reset-sync'
import { buildRevenueEditPatch } from '@/lib/finance-entry-edit'
import { publicErrorMessage } from '@/lib/server/public-error'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/
const MAX_IDS = 2000

type Action =
  | 'edit_revenue'
  | 'remove_revenues'
  | 'delete_expenses'
  | 'edit_purchase'
  | 'delete_purchases'

function cleanIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return Array.from(new Set(raw.map(String).filter((id) => ID_RE.test(id)))).slice(0, MAX_IDS)
}

/** Read docs by id in chunks of 100 and keep only those owned by this clinic. */
async function ownedDocs(collection: string, ids: string[], clinicId: string) {
  const out = new Map<string, Record<string, any>>()
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100)
    const docs = await readDocumentBatch(chunk.map((id) => `${collection}/${id}`))
    for (const [id, data] of docs.entries()) {
      if ([data.clinic_id, data.clinicId].includes(clinicId)) out.set(id, data)
    }
  }
  return out
}

/**
 * Doctor-only edit / delete of the entries listed in the finance report.
 * - Revenue rows are visits: deleting one keeps the visit but removes its
 *   money from every report (financeRemoved); editing rewrites price/paid.
 * - Expenses are deleted for good. Expenses created by a purchase invoice
 *   are removed through their purchase so stock stays correct.
 * - Purchases are reversed first (stock returned, linked expenses voided),
 *   then the invoice and its linked expenses are deleted.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  if (!sameOriginMutation(req)) {
    return NextResponse.json({ error: 'INVALID_ORIGIN' }, { status: 403, headers: noStore })
  }
  const { slug } = await params
  const staff = await getCurrentClinicStaff(req, slug)
  if (!staff) return NextResponse.json({ error: 'STAFF_SESSION_REQUIRED' }, { status: 401, headers: noStore })
  if (staff.user.role !== 'doctor') {
    return NextResponse.json({ error: 'DOCTOR_ROLE_REQUIRED' }, { status: 403, headers: noStore })
  }

  const body = await req.json().catch(() => ({}))
  const action = String(body?.action || '') as Action
  const actor = String(staff.user.email || staff.user.username || 'doctor')
  const nowIso = new Date().toISOString()
  const clinicId = staff.clinicId

  try {
    if (action === 'edit_revenue') {
      const id = String(body?.appointmentId || '')
      if (!ID_RE.test(id)) return NextResponse.json({ error: 'INVALID_ID' }, { status: 400, headers: noStore })
      const appt = await readDocument(`appointments/${id}`)
      if (!appt || ![appt.clinic_id, appt.clinicId].includes(clinicId)) {
        return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404, headers: noStore })
      }
      let patch: Record<string, any>
      try {
        patch = buildRevenueEditPatch(appt, {
          netPrice: Number(body?.netPrice),
          paidAmount: Number(body?.paidAmount),
          paymentMethod: typeof body?.paymentMethod === 'string' ? body.paymentMethod : undefined,
        }, actor, nowIso)
      } catch (e: any) {
        return NextResponse.json({ error: publicErrorMessage(e, 'INVALID_AMOUNT') }, { status: 400, headers: noStore })
      }
      await writeDocument(`appointments/${id}`, patch, true)
      const updated: Record<string, any> = { ...appt, ...patch, id }
      await upsertAppointmentInRoom({ clinicId, date: String(updated.date || ''), appointment: updated, clinic: staff.clinic, commitIso: nowIso }).catch(() => null)
      const inv = await readDocument(`invoices/${id}`).catch(() => null)
      if (inv && [inv.clinic_id, inv.clinicId].includes(clinicId)) {
        await writeDocument(`invoices/${id}`, {
          originalPrice: patch.netTotal,
          netTotal: patch.netTotal,
          discount: 0,
          paidAmount: patch.paidAmount,
          paymentStatus: patch.paymentStatus,
          version: Number(inv.version || 1) + 1,
          updatedAt: nowIso,
        }, true).catch(() => null)
      }
      return NextResponse.json({ success: true }, { headers: noStore })
    }

    if (action === 'remove_revenues') {
      const ids = cleanIds(body?.ids)
      if (!ids.length) return NextResponse.json({ error: 'NO_ENTRIES' }, { status: 400, headers: noStore })
      const docs = await ownedDocs('appointments', ids, clinicId)
      for (const [id, appt] of docs.entries()) {
        const patch = { financeRemoved: true, financeRemovedAt: nowIso, financeRemovedBy: actor, updatedAt: nowIso }
        await writeDocument(`appointments/${id}`, patch, true)
        await upsertAppointmentInRoom({ clinicId, date: String(appt.date || ''), appointment: { ...appt, ...patch, id }, clinic: staff.clinic, commitIso: nowIso }).catch(() => null)
      }
      await auditClinicDeletion({ clinicId, action: 'FINANCE_REVENUES_REMOVED', actorName: actor, actorRole: 'doctor', details: { count: docs.size } })
      return NextResponse.json({ success: true, count: docs.size }, { headers: noStore })
    }

    if (action === 'delete_expenses') {
      const ids = cleanIds(body?.ids)
      if (!ids.length) return NextResponse.json({ error: 'NO_ENTRIES' }, { status: 400, headers: noStore })
      const docs = await ownedDocs('clinic_expenses', ids, clinicId)
      const deletable: string[] = []
      let skippedPurchaseLinked = 0
      for (const [id, exp] of docs.entries()) {
        if (exp.sourceType === 'purchase' || exp.purchaseId) {
          skippedPurchaseLinked++
          continue
        }
        deletable.push(`clinic_expenses/${id}`)
      }
      await deleteDocumentsBatch(deletable)
      await auditClinicDeletion({ clinicId, action: 'FINANCE_EXPENSES_DELETED', actorName: actor, actorRole: 'doctor', details: { count: deletable.length } })
      return NextResponse.json({ success: true, count: deletable.length, skippedPurchaseLinked }, { headers: noStore })
    }

    if (action === 'edit_purchase') {
      const id = String(body?.purchaseId || '')
      if (!ID_RE.test(id)) return NextResponse.json({ error: 'INVALID_ID' }, { status: 400, headers: noStore })
      const purchase = await readDocument(`clinic_purchases/${id}`)
      if (!purchase || purchase.clinicId !== clinicId) {
        return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404, headers: noStore })
      }
      const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined)
      const patch: Record<string, any> = { updatedAt: nowIso }
      const invoiceNumber = text(body?.invoiceNumber, 60)
      const supplierName = text(body?.supplierName, 120)
      const notes = text(body?.notes, 1000)
      const purchaseDate = text(body?.purchaseDate, 10)
      if (invoiceNumber !== undefined) patch.invoiceNumber = invoiceNumber
      if (supplierName !== undefined) patch.supplierName = supplierName
      if (notes !== undefined) patch.notes = notes
      if (purchaseDate !== undefined) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate)) return NextResponse.json({ error: 'INVALID_DATE' }, { status: 400, headers: noStore })
        patch.purchaseDate = purchaseDate
      }
      await writeDocument(`clinic_purchases/${id}`, patch, true)
      return NextResponse.json({ success: true }, { headers: noStore })
    }

    if (action === 'delete_purchases') {
      const ids = cleanIds(body?.ids)
      if (!ids.length) return NextResponse.json({ error: 'NO_ENTRIES' }, { status: 400, headers: noStore })
      const docs = await ownedDocs('clinic_purchases', ids, clinicId)
      let count = 0
      for (const [id, purchase] of docs.entries()) {
        // Returns received stock and voids linked expenses atomically first.
        await reversePurchaseServer({ clinicId, purchaseId: id, cancelledBy: actor, reason: 'حذف فاتورة مشتريات' })
        const expenseIds = new Set<string>()
        if (purchase.expenseId) expenseIds.add(String(purchase.expenseId))
        for (const h of Array.isArray(purchase.paymentHistory) ? purchase.paymentHistory : []) {
          if (h?.expenseId) expenseIds.add(String(h.expenseId))
        }
        const linked = await ownedDocs('clinic_expenses', Array.from(expenseIds).filter((e) => ID_RE.test(e)), clinicId)
        await deleteDocumentsBatch([`clinic_purchases/${id}`, ...Array.from(linked.keys()).map((e) => `clinic_expenses/${e}`)])
        count++
      }
      await auditClinicDeletion({ clinicId, action: 'FINANCE_PURCHASES_DELETED', actorName: actor, actorRole: 'doctor', details: { count } })
      return NextResponse.json({ success: true, count }, { headers: noStore })
    }

    return NextResponse.json({ error: 'INVALID_ACTION' }, { status: 400, headers: noStore })
  } catch (err: any) {
    console.error('Finance entries error:', err?.message || err)
    const status = err instanceof FirestoreQuotaError ? 503 : 500
    return NextResponse.json({ error: status === 503 ? 'FIRESTORE_BUSY' : 'FINANCE_ENTRY_FAILED' }, { status, headers: noStore })
  }
}
