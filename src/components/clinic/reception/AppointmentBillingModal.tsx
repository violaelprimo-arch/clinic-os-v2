'use client'

import { useEffect, useMemo, useState } from 'react'
import { Loader2, Minus, Plus, Receipt, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { isQueuedResponse, offlineMutation } from '@/lib/offline/offline-fetch'
import {
  computeAppointmentBill,
  normalizeExtraLines,
  normalizeInternalServices,
  type ExtraServiceLine,
} from '@/lib/appointment-billing'
import { resolveAppointmentFinancials } from '@/lib/financial-reporting'

/**
 * Visit invoice: consultation + internal services (with a discount on each)
 * + a discount on the whole invoice. Used from reception and the doctor panel.
 */
export function AppointmentBillingModal({
  open,
  onClose,
  slug,
  clinic,
  appointment,
  isRtl,
  dir,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  slug: string
  clinic: any
  appointment: Record<string, any> | null
  isRtl: boolean
  dir: 'rtl' | 'ltr'
  onSaved?: (appointment: Record<string, any>) => void
}) {
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const cur = L('ج.م', 'EGP')
  const catalog = useMemo(
    () => normalizeInternalServices(clinic?.internalServices).filter((s) => s.isActive !== false),
    [clinic?.internalServices],
  )
  const [lines, setLines] = useState<ExtraServiceLine[]>([])
  const [invType, setInvType] = useState<'fixed' | 'percentage'>('fixed')
  const [invValue, setInvValue] = useState('')
  const [customName, setCustomName] = useState('')
  const [customPrice, setCustomPrice] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open || !appointment) return
    setLines(normalizeExtraLines(appointment.extraServices))
    setInvType(appointment.invoiceDiscount?.type === 'percentage' ? 'percentage' : 'fixed')
    setInvValue(appointment.invoiceDiscount?.value ? String(appointment.invoiceDiscount.value) : '')
    setCustomName('')
    setCustomPrice('')
  }, [open, appointment])

  const draft = useMemo(
    () => ({
      ...(appointment || {}),
      extraServices: lines,
      invoiceDiscount: Number(invValue) > 0 ? { type: invType, value: Number(invValue) } : null,
    }),
    [appointment, lines, invType, invValue],
  )
  const bill = useMemo(() => computeAppointmentBill(draft), [draft])
  const paidBefore = useMemo(() => (appointment ? resolveAppointmentFinancials(appointment).paidAmt : 0), [appointment])
  const dueOnExit = Math.max(0, Math.round((bill.netTotal - paidBefore) * 100) / 100)

  const addLine = (name: string, price: number, serviceId?: string) => {
    if (!name.trim()) return
    setLines((prev) => [
      ...prev,
      { id: `x${Date.now().toString(36)}${prev.length}`, serviceId: serviceId || null, name: name.trim(), price: Math.max(0, price), discountAmount: 0 },
    ])
  }

  const save = async () => {
    if (!appointment || saving) return
    setSaving(true)
    try {
      const res = await offlineMutation(`/api/clinic/${encodeURIComponent(slug)}/appointments/manage`, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'set_billing',
          appointmentId: appointment.id,
          extraServices: lines,
          invoiceDiscount: Number(invValue) > 0 ? { type: invType, value: Number(invValue) } : null,
        }),
      }, {
        kind: 'billing',
        labelAr: `فاتورة ${appointment.patientName || ''}`.trim(),
        labelEn: `Invoice for ${appointment.patientName || ''}`.trim(),
      })
      if (isQueuedResponse(res)) {
        toast.info(L('اتحفظت على الجهاز وهتترفع أول ما النت يرجع', 'Saved on this device; it will upload when the internet is back'))
        onClose()
        return
      }
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.success) throw new Error(String(data?.error || 'BILLING_FAILED'))
      toast.success(
        dueOnExit > 0
          ? L(`اتحفظت. المطلوب من المريض وهو خارج ${dueOnExit} ${cur}`, `Saved. Due on exit: ${dueOnExit} ${cur}`)
          : L('الفاتورة اتحفظت', 'Invoice saved'),
      )
      onSaved?.(data.appointment)
      onClose()
    } catch {
      toast.error(L('معرفناش نحفظ الفاتورة. جرّب تاني.', 'Could not save the invoice. Please try again.'))
    } finally {
      setSaving(false)
    }
  }

  const fieldCls = 'h-10 rounded-xl border border-border bg-background px-3 text-sm font-bold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20'

  return (
    <Modal open={open} onClose={onClose} size="md" mobile="sheet" dir={dir}>
      <ModalHeader
        icon={<Receipt />}
        title={L('الفاتورة والخدمات الداخلية', 'Invoice & internal services')}
        description={appointment ? `${appointment.patientName || ''}${appointment.queue_number ? ` • ${L('دور', 'Turn')} #${appointment.queue_number}` : ''}` : undefined}
      />
      <ModalBody className="space-y-4">
        {/* Consultation */}
        <div className="flex items-center justify-between rounded-2xl border border-border bg-secondary/40 px-4 py-3">
          <div>
            <p className="text-sm font-black text-foreground">{appointment?.serviceName || L('الكشف', 'Consultation')}</p>
            {bill.consultationDiscount > 0 && (
              <p className="text-[0.6875rem] font-bold text-emerald-600 dark:text-emerald-400">
                {L('خصم', 'Discount')} {bill.consultationDiscount} {cur}
              </p>
            )}
          </div>
          <span className="font-mono text-sm font-black tabular-nums">{bill.consultationNet} {cur}</span>
        </div>

        {/* Catalogue chips */}
        <div className="space-y-2">
          <p className="text-xs font-black text-foreground">{L('ضيف خدمة داخلية', 'Add an internal service')}</p>
          {catalog.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {catalog.map((svc) => (
                <button
                  key={svc.id}
                  type="button"
                  onClick={() => addLine(isRtl ? svc.name : svc.nameEn || svc.name, svc.price, svc.id)}
                  className="motion-press inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/5 px-3 py-1.5 text-xs font-black text-primary hover:bg-primary hover:text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {isRtl ? svc.name : svc.nameEn || svc.name}
                  <span className="font-mono opacity-80">{svc.price}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="rounded-xl bg-secondary/50 p-2.5 text-[0.6875rem] font-bold text-muted-foreground">
              {L('مفيش خدمات داخلية متسجلة. الدكتور يقدر يضيفها من الإعدادات ← الخدمات والأسعار، أو اكتب خدمة هنا.', 'No internal services yet. Add them in Settings → Services, or type one here.')}
            </p>
          )}
          <div className="flex gap-2">
            <input value={customName} onChange={(e) => setCustomName(e.target.value)} placeholder={L('خدمة تانية', 'Other service')} className={`${fieldCls} min-w-0 flex-1`} />
            <input value={customPrice} onChange={(e) => setCustomPrice(e.target.value)} type="number" min={0} placeholder={L('السعر', 'Price')} className={`${fieldCls} w-24 tabular-nums`} />
            <button
              type="button"
              onClick={() => { addLine(customName, Number(customPrice) || 0); setCustomName(''); setCustomPrice('') }}
              disabled={!customName.trim()}
              className="motion-press h-10 rounded-xl bg-primary px-3 text-xs font-black text-white disabled:opacity-40"
              aria-label={L('إضافة', 'Add')}
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Lines */}
        {lines.length > 0 && (
          <div className="divide-y divide-border rounded-2xl border border-border">
            {lines.map((line) => (
              <div key={line.id} className="motion-enter flex flex-wrap items-center gap-2 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-black">{line.name}</p>
                  <p className="font-mono text-[0.6875rem] font-bold text-muted-foreground">{line.price} {cur}</p>
                </div>
                <label className="flex items-center gap-1 text-[0.6875rem] font-bold text-muted-foreground">
                  <Minus className="h-3 w-3" />
                  {L('خصم', 'Discount')}
                  <input
                    type="number"
                    min={0}
                    max={line.price}
                    value={line.discountAmount || ''}
                    onChange={(e) => setLines((prev) => prev.map((l) => (l.id === line.id ? { ...l, discountAmount: Math.min(l.price, Math.max(0, Number(e.target.value) || 0)) } : l)))}
                    className="h-8 w-20 rounded-lg border border-border bg-background px-2 text-xs font-black tabular-nums focus:border-primary focus:outline-none"
                  />
                </label>
                <span className="w-20 text-end font-mono text-sm font-black tabular-nums">{Math.max(0, line.price - line.discountAmount)}</span>
                <button
                  type="button"
                  onClick={() => setLines((prev) => prev.filter((l) => l.id !== line.id))}
                  className="rounded-lg p-1.5 text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600"
                  aria-label={L('حذف', 'Remove')}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Whole-invoice discount */}
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-3">
          <span className="text-xs font-black text-emerald-700 dark:text-emerald-300">{L('خصم على الفاتورة كلها', 'Discount on the whole invoice')}</span>
          <div className="ms-auto flex items-center gap-1.5">
            <div className="flex rounded-xl bg-background p-0.5">
              {(['fixed', 'percentage'] as const).map((tp) => (
                <button
                  key={tp}
                  type="button"
                  onClick={() => setInvType(tp)}
                  className={`h-8 rounded-lg px-2.5 text-xs font-black ${invType === tp ? 'bg-emerald-600 text-white' : 'text-muted-foreground'}`}
                >
                  {tp === 'fixed' ? cur : '%'}
                </button>
              ))}
            </div>
            <input
              type="number"
              min={0}
              value={invValue}
              onChange={(e) => setInvValue(e.target.value)}
              className="h-9 w-24 rounded-xl border border-border bg-background px-2 text-sm font-black tabular-nums focus:border-emerald-500 focus:outline-none"
              placeholder="0"
            />
          </div>
        </div>

        {/* Totals */}
        <div className="space-y-1.5 rounded-2xl bg-[#0B1E45] p-4 text-white dark:bg-white/5">
          <div className="flex justify-between text-xs font-bold text-white/70"><span>{L('قبل الخصم', 'Before discounts')}</span><span className="font-mono">{bill.grossTotal} {cur}</span></div>
          {bill.discountTotal > 0 && (
            <div className="flex justify-between text-xs font-bold text-emerald-300"><span>{L('إجمالي الخصومات', 'Total discounts')}</span><span className="font-mono">-{bill.discountTotal} {cur}</span></div>
          )}
          <div className="flex justify-between text-base font-black"><span>{L('الإجمالي', 'Total')}</span><span className="font-mono">{bill.netTotal} {cur}</span></div>
          {paidBefore > 0 && (
            <div className="flex justify-between text-xs font-bold text-white/70"><span>{L('مدفوع قبل كده', 'Paid already')}</span><span className="font-mono">{paidBefore} {cur}</span></div>
          )}
          <div className="flex justify-between border-t border-white/15 pt-1.5 text-sm font-black text-amber-300">
            <span>{L('المطلوب وهو خارج', 'Due on exit')}</span><span className="font-mono">{dueOnExit} {cur}</span>
          </div>
        </div>
      </ModalBody>
      <ModalFooter align="between">
        <button type="button" onClick={onClose} className="h-11 rounded-2xl px-4 text-sm font-black text-muted-foreground hover:bg-secondary">
          {L('إلغاء', 'Cancel')}
        </button>
        <button
          type="button"
          onClick={save}
          disabled={saving || !appointment}
          className="motion-press inline-flex h-11 items-center gap-2 rounded-2xl bg-primary px-5 text-sm font-black text-white shadow-md shadow-primary/30 disabled:opacity-50"
        >
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          {L('حفظ الفاتورة', 'Save invoice')}
        </button>
      </ModalFooter>
    </Modal>
  )
}
