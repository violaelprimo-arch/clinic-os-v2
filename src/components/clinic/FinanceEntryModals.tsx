'use client'

import React, { useState } from 'react'
import { Pencil, Receipt } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Modal, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { PAYMENT_METHOD_LABELS, PAYMENT_METHOD_LABELS_EN } from '@/lib/clinic-erp'
import { resolveAppointmentFinancials } from '@/lib/financial-reporting'

/** POST to the doctor-only finance entries API; throws a translated message. */
export async function callFinanceEntriesApi(slug: string, payload: Record<string, unknown>, isRtl: boolean) {
  const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/finance/entries`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.success) {
    const code = String(data?.error || '')
    const msg =
      code === 'DOCTOR_ROLE_REQUIRED'
        ? (isRtl ? 'تعديل وحذف العمليات المالية متاح للطبيب فقط' : 'Only the doctor can edit or delete financial entries')
        : code === 'INVALID_PAID_AMOUNT'
        ? (isRtl ? 'المدفوع لازم يكون من صفر لحد الصافي' : 'Paid must be between zero and the net amount')
        : code === 'INVALID_AMOUNT'
        ? (isRtl ? 'المبلغ غير صحيح' : 'Invalid amount')
        : code === 'NOT_FOUND'
        ? (isRtl ? 'العملية دي مش موجودة' : 'This entry was not found')
        : code === 'FIRESTORE_BUSY'
        ? (isRtl ? 'قاعدة البيانات مشغولة، جرّب تاني بعد شوية' : 'The database is busy, try again shortly')
        : (isRtl ? 'تعذر تنفيذ العملية' : 'The action could not be completed')
    throw new Error(msg)
  }
  return data as { success: true; count?: number; skippedPurchaseLinked?: number }
}

interface EntryModalProps {
  slug: string
  entry: Record<string, any> | null
  isRtl: boolean
  onClose: () => void
  onSaved: () => void
}

export function RevenueEditModal(props: EntryModalProps) {
  const { entry, isRtl, onClose } = props
  return (
    <Modal open={Boolean(entry)} onClose={onClose} size="sm" dir={isRtl ? 'rtl' : 'ltr'}>
      {entry && <RevenueEditForm key={String(entry.id)} {...props} entry={entry} />}
    </Modal>
  )
}

function RevenueEditForm({ slug, entry, isRtl, onClose, onSaved }: EntryModalProps & { entry: Record<string, any> }) {
  const labels: Record<string, string> = isRtl ? PAYMENT_METHOD_LABELS : PAYMENT_METHOD_LABELS_EN
  const initial = resolveAppointmentFinancials(entry)
  const initialMethod = String(entry.paymentMethod || 'cash')
  const [net, setNet] = useState(String(initial.netPrice))
  const [paid, setPaid] = useState(String(initial.paidAmt))
  const [method, setMethod] = useState(initialMethod in labels ? initialMethod : 'cash')
  const [saving, setSaving] = useState(false)

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await callFinanceEntriesApi(slug, {
        action: 'edit_revenue',
        appointmentId: entry.id,
        netPrice: Number(net),
        paidAmount: Number(paid),
        paymentMethod: method,
      }, isRtl)
      toast.success(isRtl ? 'تم تعديل العملية' : 'Entry updated')
      onSaved()
      onClose()
    } catch (err: any) {
      toast.error(err?.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <ModalHeader
        icon={<Pencil />}
        title={isRtl ? 'تعديل عملية إيراد' : 'Edit revenue entry'}
        description={`${entry.patientName || ''} · ${entry.date || ''}`}
      />
      <form onSubmit={save}>
        <div className="yc-body space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">{isRtl ? 'الصافي' : 'Net amount'}</Label>
              <Input type="number" min="0" step="0.01" required value={net} onChange={(e) => setNet(e.target.value)} dir="ltr" className="h-10 text-xs rounded-xl font-mono" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">{isRtl ? 'المدفوع' : 'Paid'}</Label>
              <Input type="number" min="0" step="0.01" required value={paid} onChange={(e) => setPaid(e.target.value)} dir="ltr" className="h-10 text-xs rounded-xl font-mono" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-bold">{isRtl ? 'طريقة الدفع' : 'Payment method'}</Label>
            <select value={method} onChange={(e) => setMethod(e.target.value)} className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold">
              {Object.entries(labels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <p className="text-[0.6875rem] text-muted-foreground">
            {isRtl ? 'المتبقي بيتحسب لوحده: الصافي ناقص المدفوع. التعديل بيتسجل في سجل الحجز.' : 'Outstanding is worked out as net minus paid. The change is logged on the booking.'}
          </p>
        </div>
        <ModalFooter>
          <Button type="button" variant="ghost" onClick={onClose} className="h-10 text-xs font-bold rounded-xl">{isRtl ? 'إلغاء' : 'Cancel'}</Button>
          <Button type="submit" data-primary disabled={saving} className="h-10 text-xs font-black rounded-xl">{saving ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'حفظ' : 'Save')}</Button>
        </ModalFooter>
      </form>
    </>
  )
}

export function PurchaseEditModal(props: EntryModalProps) {
  const { entry, isRtl, onClose } = props
  return (
    <Modal open={Boolean(entry)} onClose={onClose} size="sm" dir={isRtl ? 'rtl' : 'ltr'}>
      {entry && <PurchaseEditForm key={String(entry.id)} {...props} entry={entry} />}
    </Modal>
  )
}

function PurchaseEditForm({ slug, entry, isRtl, onClose, onSaved }: EntryModalProps & { entry: Record<string, any> }) {
  const [invoiceNumber, setInvoiceNumber] = useState(String(entry.invoiceNumber || ''))
  const [supplierName, setSupplierName] = useState(String(entry.supplierName || ''))
  const [purchaseDate, setPurchaseDate] = useState(String(entry.purchaseDate || '').slice(0, 10))
  const [notes, setNotes] = useState(String(entry.notes || ''))
  const [saving, setSaving] = useState(false)

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await callFinanceEntriesApi(slug, {
        action: 'edit_purchase',
        purchaseId: entry.id,
        invoiceNumber,
        supplierName,
        notes,
        ...(purchaseDate ? { purchaseDate } : {}),
      }, isRtl)
      toast.success(isRtl ? 'تم تعديل فاتورة المشتريات' : 'Purchase invoice updated')
      onSaved()
      onClose()
    } catch (err: any) {
      toast.error(err?.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <ModalHeader
        icon={<Receipt />}
        title={isRtl ? 'تعديل فاتورة مشتريات' : 'Edit purchase invoice'}
        description={isRtl ? 'الأصناف والكميات بتتغير من المخزون. لو الفاتورة غلط في الأصناف احذفها وسجلها تاني.' : 'Items and quantities live in inventory. If the items are wrong, delete the invoice and record it again.'}
      />
      <form onSubmit={save}>
        <div className="yc-body space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">{isRtl ? 'رقم الفاتورة' : 'Invoice No.'}</Label>
              <Input value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} className="h-10 text-xs rounded-xl" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">{isRtl ? 'التاريخ' : 'Date'}</Label>
              <Input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} dir="ltr" className="h-10 text-xs rounded-xl font-mono" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-bold">{isRtl ? 'المورد' : 'Supplier'}</Label>
            <Input value={supplierName} onChange={(e) => setSupplierName(e.target.value)} className="h-10 text-xs rounded-xl" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-bold">{isRtl ? 'ملاحظات' : 'Notes'}</Label>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} className="h-10 text-xs rounded-xl" />
          </div>
        </div>
        <ModalFooter>
          <Button type="button" variant="ghost" onClick={onClose} className="h-10 text-xs font-bold rounded-xl">{isRtl ? 'إلغاء' : 'Cancel'}</Button>
          <Button type="submit" data-primary disabled={saving} className="h-10 text-xs font-black rounded-xl">{saving ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'حفظ' : 'Save')}</Button>
        </ModalFooter>
      </form>
    </>
  )
}
