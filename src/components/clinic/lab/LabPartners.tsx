'use client'

/**
 * Outside labs: send a sample out, record when its result is back, and pay
 * what is owed. Paying adds one lab expense, so the reports stay correct.
 */

import React, { useEffect, useMemo, useState } from 'react'
import { Building2, CheckCircle2, Pencil, Plus, Printer, Send, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { LabCard, LabEmpty, LabPill, LabTabs, labButton, labSelect, labTestNames, useLabText } from '@/components/clinic/lab/LabKit'
import { labPartnerBalances, type LabPartner } from '@/lib/lab-insights'
import type { LabOrder } from '@/lib/clinic-erp'
import { printHtmlViaIframe } from '@/lib/printService'

async function post(slug: string, body: Record<string, unknown>): Promise<any | null> {
  try {
    const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = await res.json().catch(() => ({}))
    if (res.ok) return data
    toast.error(data.error || 'تعذر تنفيذ العملية')
  } catch {
    toast.error('تعذر الاتصال بالخادم')
  }
  return null
}

/** Pick (or add) the outside lab a sample goes to. */
export function LabReferModal({ slug, order, partners, canViewMoney, onClose, onDone }: {
  slug: string
  order: LabOrder | null
  partners: LabPartner[]
  canViewMoney: boolean
  onClose: () => void
  onDone: () => unknown
}) {
  const { L, dir } = useLabText()
  const [partnerId, setPartnerId] = useState('')
  const [newName, setNewName] = useState('')
  const [cost, setCost] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!order) return
    setPartnerId(order.referral?.partnerId || partners[0]?.id || 'new')
    setNewName('')
    setCost(order.referral?.cost ? String(order.referral.cost) : '')
    setNote(order.referral?.note || '')
    // Only when another order is opened: a refresh must not wipe what is being typed.
  }, [order?.id])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!order) return
    if (partnerId === 'new' && !newName.trim()) return void toast.error(L('اكتب اسم المعمل', 'Enter the lab name'))
    setSaving(true)
    try {
      let id = partnerId
      if (id === 'new') {
        const created = await post(slug, { action: 'upsert_partner', name: newName.trim() })
        if (!created) return
        id = created.id
        // Kept if sending fails, so a retry does not add the lab twice.
        setPartnerId(id)
        await onDone()
      }
      if (!(await post(slug, { action: 'refer_order', orderId: order.id, partnerId: id, cost: Number(cost) || 0, note }))) return
      toast.success(L('العينة اتسجلت عند المعمل الخارجي', 'The sample is recorded at the outside lab'))
      onClose()
      await onDone()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={Boolean(order)} onClose={onClose} size="sm" dir={dir} dirty={Boolean(newName || note)}>
      <ModalHeader icon={<Send />} title={L('إرسال لمعمل خارجي', 'Send to an outside lab')} description={order ? `${order.orderNumber} • ${labTestNames(order)}` : ''} />
      <form onSubmit={submit} className="contents">
        <ModalBody className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ref-lab" className="text-xs font-bold">{L('المعمل', 'Lab')}</Label>
            <select id="ref-lab" value={partnerId} onChange={(e) => setPartnerId(e.target.value)} className={`${labSelect} h-11 w-full`}>
              {partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              <option value="new">{L('معمل جديد', 'New lab')}</option>
            </select>
          </div>
          {partnerId === 'new' && (
            <div className="space-y-1.5">
              <Label htmlFor="ref-name" className="text-xs font-bold">{L('اسم المعمل الجديد', 'New lab name')}</Label>
              <Input id="ref-name" value={newName} onChange={(e) => setNewName(e.target.value)} className="h-11 text-sm" />
            </div>
          )}
          {canViewMoney && (
            <div className="space-y-1.5">
              <Label htmlFor="ref-cost" className="text-xs font-bold">{L('هتدفع للمعمل كام؟', 'What will you pay the lab?')}</Label>
              <Input id="ref-cost" type="number" min={0} step="any" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0" className="h-11 text-sm" dir="ltr" />
              <p className="text-xs text-muted-foreground">{L('بيتحسب عليك لحد ما تسجل الدفع من الحسابات.', 'It stays owed until you record the payment in Accounts.')}</p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="ref-note" className="text-xs font-bold">{L('ملاحظة', 'Note')}</Label>
            <Input id="ref-note" value={note} onChange={(e) => setNote(e.target.value)} className="h-11 text-sm" />
          </div>
        </ModalBody>
        <ModalFooter>
          <button type="button" onClick={onClose} className={`${labButton.outline} h-11`}>{L('إلغاء', 'Cancel')}</button>
          <button type="submit" disabled={saving} className={`${labButton.primary} h-11 px-6`}>{saving ? L('جاري الحفظ...', 'Saving...') : L('سجّل الإرسال', 'Record it')}</button>
        </ModalFooter>
      </form>
    </Modal>
  )
}

/** The sample's outside-lab state, with its next step. */
export function LabReferralStrip({ slug, order, onEdit, onDone }: { slug: string; order: LabOrder; onEdit: () => void; onDone: () => unknown }) {
  const { L } = useLabText()
  const [busy, setBusy] = useState(false)
  const r = order.referral
  if (!r) return null
  const run = async (action: string, message: string) => {
    setBusy(true)
    try {
      if (await post(slug, { action, orderId: order.id })) {
        toast.success(message)
        await onDone()
      }
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl border border-primary/25 bg-primary/5 px-4 py-3">
      <Building2 className="h-5 w-5 shrink-0 text-primary" />
      <div className="min-w-0 flex-1 basis-48 text-xs">
        <p className="text-sm font-black">{r.receivedAt ? L(`النتيجة رجعت من ${r.partnerName}`, `Result back from ${r.partnerName}`) : L(`العينة عند ${r.partnerName}`, `Sample at ${r.partnerName}`)}</p>
        <p className="mt-0.5 text-muted-foreground"><bdi dir="ltr">{(r.receivedAt || r.sentAt).slice(0, 10)}</bdi>{r.note ? ` • ${r.note}` : ''}</p>
      </div>
      {!r.receivedAt && <button type="button" disabled={busy} onClick={() => void run('receive_referral', L('اتسجل إن النتيجة رجعت', 'Result marked as received'))} className={labButton.primary}><CheckCircle2 className="h-4 w-4" />{L('النتيجة رجعت', 'Result is back')}</button>}
      {!r.paidAt && <button type="button" disabled={busy} onClick={onEdit} className={labButton.outline}>{L('تعديل', 'Edit')}</button>}
      {!r.paidAt && !r.receivedAt && <button type="button" disabled={busy} onClick={() => void run('cancel_referral', L('العينة رجعت تتعمل عندك', 'The sample is back in your lab'))} className={`${labButton.outline} !text-rose-600`}>{L('إلغاء الإرسال', 'Undo sending')}</button>}
    </div>
  )
}

/** Accounts view: every outside lab, its samples and what is owed. */
export function LabPartnersPanel({ slug, orders, partners, onDone }: { slug: string; orders: LabOrder[]; partners: LabPartner[]; onDone: () => unknown }) {
  const { L, dir, isRtl, money } = useLabText()
  const [edit, setEdit] = useState<{ id?: string; name: string; phone: string } | null>(null)
  const [pay, setPay] = useState<ReturnType<typeof labPartnerBalances>[number] | null>(null)
  const [method, setMethod] = useState<'cash' | 'instapay' | 'wallet'>('cash')
  const [saving, setSaving] = useState(false)
  const active = new Set(partners.map((p) => p.id))
  // A removed lab stays listed only while something is still owed to it.
  const balances = useMemo(() => labPartnerBalances(orders, partners), [orders, partners]).filter((b) => active.has(b.partner.id) || b.due > 0)

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!edit?.name.trim()) return
    setSaving(true)
    try {
      if (!(await post(slug, { action: 'upsert_partner', partnerId: edit.id, name: edit.name, phone: edit.phone }))) return
      toast.success(L('المعمل اتحفظ', 'Lab saved'))
      setEdit(null)
      await onDone()
    } finally {
      setSaving(false)
    }
  }
  const settle = async () => {
    if (!pay) return
    setSaving(true)
    try {
      const done = await post(slug, { action: 'settle_partner', partnerId: pay.partner.id, orderIds: pay.unpaid.slice(0, 100).map((o) => o.id), paymentMethod: method })
      if (!done) return
      toast.success(L(`اتسجل دفع ${money(done.amount)} في مصروفات المعمل`, `${money(done.amount)} recorded in lab expenses`))
      setPay(null)
      await onDone()
    } finally {
      setSaving(false)
    }
  }
  const remove = async (partner: LabPartner) => {
    const sure = await confirmDialog({
      title: L(`شيل ${partner.name} من القايمة؟`, `Remove ${partner.name}?`),
      description: L('العينات القديمة والمبالغ اللي عليك هتفضل موجودة.', 'Past samples and what you owe stay recorded.'),
      confirmLabel: L('شيله', 'Remove'),
      tone: 'danger',
    })
    if (sure && (await post(slug, { action: 'delete_partner', partnerId: partner.id }))) await onDone()
  }
  const print = (b: ReturnType<typeof labPartnerBalances>[number]) => {
    const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    // Codes only: the outside lab does not need the patient's name.
    const rows = b.unpaid.map((o) => `<tr><td dir="ltr">${esc(o.orderNumber)}</td><td>${esc(o.patientCode)}</td><td>${esc(labTestNames(o))}</td><td>${esc(o.referral?.sentAt?.slice(0, 10))}</td><td>${esc(money(o.referral?.cost))}</td></tr>`).join('')
    printHtmlViaIframe(`<!DOCTYPE html><html dir="${dir}" lang="${isRtl ? 'ar' : 'en'}"><head><meta charset="utf-8"><title></title><style>@page{size:A4;margin:14mm}body{font-family:Cairo,Tahoma,Arial,sans-serif;color:#0B1E45;font-size:11pt;margin:0}h1{font-size:16pt;margin:0 0 4mm}table{width:100%;border-collapse:collapse}th,td{border:1px solid #cbd5e1;padding:2.5mm;text-align:start}th{background:#0B1E45;color:#fff}p{font-weight:800;font-size:13pt}</style></head><body><h1>${esc(L(`كشف حساب ${b.partner.name}`, `Statement: ${b.partner.name}`))}</h1><table><thead><tr>${[L('الطلب', 'Order'), L('الكود', 'Code'), L('التحاليل', 'Tests'), L('اتبعتت', 'Sent'), L('التكلفة', 'Cost')].map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table><p>${esc(L('المستحق', 'Owed'))}: ${esc(money(b.due))}</p></body></html>`, 'a4')
  }

  return (
    <>
      <LabCard
        icon={Building2}
        title={L('المعامل الخارجية', 'Outside labs')}
        bodyClass="p-4"
        action={<button type="button" onClick={() => setEdit({ name: '', phone: '' })} className={labButton.primary}><Plus className="h-4 w-4" />{L('معمل جديد', 'New lab')}</button>}
      >
        {!balances.length ? (
          <LabEmpty icon={Building2} title={L('لسه مفيش معامل خارجية', 'No outside labs yet')} hint={L('ضيف المعمل، وابعتله العينات من شاشة العينات.', 'Add the lab, then send samples to it from the Samples screen.')} />
        ) : (
          <ul className="grid gap-4 lg:grid-cols-2">
            {balances.map((b) => (
              <li key={b.partner.id} className="rounded-3xl border border-border/70 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-base font-black">{b.partner.name}</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground"><bdi dir="ltr">{b.partner.phone || ''}</bdi></p>
                  </div>
                  {active.has(b.partner.id) && (
                    <span className="flex shrink-0">
                      <button type="button" aria-label={L(`تعديل ${b.partner.name}`, `Edit ${b.partner.name}`)} onClick={() => setEdit({ id: b.partner.id, name: b.partner.name, phone: b.partner.phone || '' })} className="grid h-10 w-10 cursor-pointer place-items-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-primary"><Pencil className="h-4 w-4" /></button>
                      <button type="button" aria-label={L(`شيل ${b.partner.name}`, `Remove ${b.partner.name}`)} onClick={() => void remove(b.partner)} className="grid h-10 w-10 cursor-pointer place-items-center rounded-xl text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button>
                    </span>
                  )}
                </div>
                <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-muted-foreground">{L('المستحق عليك', 'You owe')}</p>
                    <p className={`text-2xl font-black tabular-nums ${b.due > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>{money(b.due)}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <LabPill className="bg-secondary text-foreground">{L(`${b.orders.length} عينة`, `Samples: ${b.orders.length}`)}</LabPill>
                    {b.waiting > 0 && <LabPill className="bg-amber-500/12 text-amber-700 dark:text-amber-300">{L(`${b.waiting} لسه مرجعتش`, `${b.waiting} not back yet`)}</LabPill>}
                  </div>
                </div>
                {b.due > 0 && (
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-border/70 pt-4">
                    <button type="button" onClick={() => { setMethod('cash'); setPay(b) }} className={labButton.primary}>{L('سجّل الدفع', 'Record payment')}</button>
                    <button type="button" onClick={() => print(b)} className={labButton.outline}><Printer className="h-4 w-4" />{L('طباعة الكشف', 'Print statement')}</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </LabCard>

      <Modal open={Boolean(edit)} onClose={() => setEdit(null)} size="sm" dir={dir}>
        <ModalHeader icon={<Building2 />} title={edit?.id ? L('تعديل المعمل', 'Edit lab') : L('معمل خارجي جديد', 'New outside lab')} />
        <form onSubmit={save} className="contents">
          <ModalBody className="space-y-4">
            <div className="space-y-1.5"><Label htmlFor="partner-name" className="text-xs font-bold">{L('اسم المعمل', 'Lab name')}</Label><Input id="partner-name" required value={edit?.name || ''} onChange={(e) => setEdit((p) => p && { ...p, name: e.target.value })} className="h-11 text-sm" /></div>
            <div className="space-y-1.5"><Label htmlFor="partner-phone" className="text-xs font-bold">{L('التليفون', 'Phone')}</Label><Input id="partner-phone" inputMode="tel" value={edit?.phone || ''} onChange={(e) => setEdit((p) => p && { ...p, phone: e.target.value })} className="h-11 text-sm" dir="ltr" /></div>
          </ModalBody>
          <ModalFooter>
            <button type="button" onClick={() => setEdit(null)} className={`${labButton.outline} h-11`}>{L('إلغاء', 'Cancel')}</button>
            <button type="submit" disabled={saving} className={`${labButton.primary} h-11 px-6`}>{L('حفظ', 'Save')}</button>
          </ModalFooter>
        </form>
      </Modal>

      <Modal open={Boolean(pay)} onClose={() => setPay(null)} size="sm" dir={dir}>
        <ModalHeader icon={<Building2 />} title={L(`حساب ${pay?.partner.name || ''}`, `Pay ${pay?.partner.name || ''}`)} description={L('بيتسجل مصروف واحد على المعمل، والعينات دي بتتقفل.', 'One lab expense is added and these samples are closed.')} />
        <ModalBody className="space-y-4">
          <ul className="max-h-60 divide-y divide-border/60 overflow-y-auto text-xs">
            {(pay?.unpaid || []).slice(0, 100).map((o) => <li key={o.id} className="flex justify-between gap-3 py-2.5"><span className="min-w-0 truncate"><b dir="ltr" className="font-mono">{o.orderNumber}</b> {labTestNames(o)}</span><span className="shrink-0 font-black tabular-nums">{money(o.referral?.cost)}</span></li>)}
          </ul>
          <LabTabs label={L('طريقة الدفع', 'Payment method')} value={method} onChange={setMethod} options={[{ id: 'cash', label: L('كاش', 'Cash') }, { id: 'instapay', label: L('إنستاباي', 'InstaPay') }, { id: 'wallet', label: L('محفظة', 'Wallet') }]} />
          <div className="flex items-center justify-between rounded-2xl bg-[#0B1E45] px-4 py-3 text-white"><span className="text-xs font-bold text-white/75">{L('الإجمالي', 'Total')}</span><span className="text-lg font-black tabular-nums">{money((pay?.unpaid || []).slice(0, 100).reduce((s, o) => s + (Number(o.referral?.cost) || 0), 0))}</span></div>
        </ModalBody>
        <ModalFooter>
          <button type="button" onClick={() => setPay(null)} className={`${labButton.outline} h-11`}>{L('إلغاء', 'Cancel')}</button>
          <button type="button" disabled={saving} onClick={() => void settle()} className={`${labButton.primary} h-11 px-6`}>{L('سجّل الدفع', 'Record payment')}</button>
        </ModalFooter>
      </Modal>
    </>
  )
}
