'use client'

import { useCanViewMoney } from '@/lib/use-can-view-money'
import React, { use, useEffect, useState } from 'react'
import { AlertTriangle, CalendarClock, Edit3, Package, Plus, Receipt, ShoppingCart } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/modal'
import {
  LabCard, LabEmpty, LabError, LabHeader, LabPill, LabSearch, LabSkeleton, LabStats, LabTable, LabTabs,
  labButton, labSelect, useLabText, type LabStat,
} from '@/components/clinic/lab/LabKit'
import type { InventoryAlert, InventoryItem, PurchaseRecord, ExpenseRecord } from '@/lib/clinic-erp'

const UNITS: Record<string, [string, string]> = {
  piece: ['قطعة', 'Piece'], box: ['علبة', 'Box'], ml: ['مل', 'ml'], test: ['اختبار', 'Test'],
}
const CATEGORIES: Record<string, [string, string]> = {
  reagent: ['محاليل وكواشف', 'Reagents'], tube: ['أنابيب سحب', 'Collection tubes'],
  radiology_film: ['مستلزمات أشعة', 'Radiology supplies'], consumables: ['مستهلكات عامة', 'Consumables'],
}

const Field = ({ id, label, children }: { id: string; label: string; children: React.ReactNode }) => (
  <div className="space-y-1.5"><Label htmlFor={id} className="text-xs font-bold">{label}</Label>{children}</div>
)

export default function LabInventoryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const canViewMoney = useCanViewMoney(slug)
  const { L, isRtl, dir, egp, money } = useLabText()
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [form, setForm] = useState<'item' | 'purchase' | 'expense' | null>(null)
  const [saving, setSaving] = useState(false)
  const [tab, setTab] = useState<'items' | 'purchases' | 'expenses'>('items')
  const [items, setItems] = useState<InventoryItem[]>([])
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([])
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([])
  const [alerts, setAlerts] = useState<InventoryAlert[]>([])
  const [loading, setLoading] = useState(true)

  // Add item form
  const [itemName, setItemName] = useState('')
  const [itemCategory, setItemCategory] = useState('reagent')
  const [itemUnit, setItemUnit] = useState('piece')
  const [itemQty, setItemQty] = useState('50')
  const [itemReorder, setItemReorder] = useState('10')
  const [itemCost, setItemCost] = useState('25')
  const [itemExpiry, setItemExpiry] = useState('')
  const [itemBatch, setItemBatch] = useState('')
  const [editing, setEditing] = useState<InventoryItem | null>(null)
  const [purExpiry, setPurExpiry] = useState('')

  // Purchase form
  const [purItemId, setPurItemId] = useState('')
  const [purSupplier, setPurSupplier] = useState('')
  const [purQty, setPurQty] = useState('10')
  const [purUnitCost, setPurUnitCost] = useState('25')
  const [purPaid, setPurPaid] = useState('250')

  // Expense form
  const [expTitle, setExpTitle] = useState('')
  const [expAmount, setExpAmount] = useState('')
  const [expNotes, setExpNotes] = useState('')

  const loadAll = async () => {
    try {
      const [invRes, expRes] = await Promise.all([
        fetch(`/api/clinic/${encodeURIComponent(slug)}/inventory?scope=lab`, { cache: 'no-store' }),
        fetch(`/api/clinic/${encodeURIComponent(slug)}/expenses`, { cache: 'no-store' }),
      ])
      setFailed(!invRes.ok)
      if (invRes.ok) {
        const inv = await invRes.json()
        setItems(inv.items || [])
        setPurchases(inv.purchases || [])
        setAlerts(inv.alerts || [])
        if ((inv.items || []).length && !purItemId) setPurItemId(inv.items[0].id)
      }
      if (expRes.ok) {
        const exp = await expRes.json()
        // Only the lab's own expenses belong on this screen.
        setExpenses((exp.expenses || []).filter((ex: any) => ex?.department === 'lab'))
      }
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadAll()
  }, [slug])

  const totalInventoryValue = items.reduce(
    (s, it) => s + Number(it.quantity || 0) * Number(it.lastPurchasePrice || 0),
    0,
  )

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!itemName.trim()) return toast.error('اسم الصنف مطلوب')
    const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/inventory`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'upsert_item',
        stockScope: 'lab',
        ...(editing ? { itemId: editing.id, branchId: editing.branchId } : {}),
        expiryDate: itemExpiry,
        batchNumber: itemBatch.trim(),
        name: itemName.trim(),
        category: itemCategory,
        unit: itemUnit,
        // Stock changes only through purchases and use, so an edit never sends it.
        ...(editing ? {} : { quantity: Number(itemQty) || 0 }),
        minQuantity: Number(itemReorder) || (editing ? 0 : 10),
        ...(canViewMoney ? { lastPurchasePrice: Number(itemCost) || 0 } : {}),
      }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(data.error || 'تعذر حفظ الصنف')
    toast.success(editing ? L('الصنف اتعدل', 'Item updated') : 'تمت إضافة الصنف للمخزون')
    setForm(null)
    setItemName('')
    await loadAll()
  }

  const handleCreatePurchase = async (e: React.FormEvent) => {
    e.preventDefault()
    const item = items.find((i) => i.id === purItemId)
    if (!item) return toast.error('اختر صنفاً أولاً')
    const qty = Number(purQty) || 0
    const cost = Number(purUnitCost) || 0
    const total = qty * cost
    if (!(qty > 0)) return toast.error('اكتب الكمية')
    const paid = Math.max(0, Number(purPaid) || 0)
    const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/inventory`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create_purchase',
        stockScope: 'lab',
        supplierName: purSupplier.trim() || 'مورد مستلزمات المعمل',
        // The server reads unit + unitPrice for every line.
        items: [{ itemId: item.id, itemName: item.name, unit: item.unit, category: item.category, quantity: qty, unitPrice: cost, ...(purExpiry ? { expiryDate: purExpiry } : {}) }],
        paymentStatus: paid >= total ? 'paid' : paid > 0 ? 'partial' : 'on_credit',
        paidAmount: paid,
        paymentMethod: 'cash',
        idempotencyKey: `lab_pur_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(data.error || 'تعذر تسجيل فاتورة الشراء')
    toast.success('تم تسجيل فاتورة الشراء وتحديث المخزون والمصاريف المالية')
    setPurSupplier('')
    setPurExpiry('')
    setForm(null)
    await loadAll()
  }

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!expTitle.trim() || !(Number(expAmount) > 0)) return toast.error('أدخل بيان المصروف والمبلغ')
    const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        description: expTitle.trim(),
        title: expTitle.trim(),
        department: 'lab',
        category: 'supplies',
        amount: Number(expAmount),
        notes: expNotes.trim() || 'مصروف تشغيل معمل وأشعة',
        paymentMethod: 'cash',
      }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(data.error || 'تعذر تسجيل المصروف')
    toast.success('تم تسجيل المصروف وربطه بالتقارير المالية')
    setForm(null)
    setExpTitle('')
    setExpAmount('')
    setExpNotes('')
    await loadAll()
  }

  const openItem = (it: InventoryItem | null) => {
    setEditing(it)
    setItemName(it?.name || '')
    setItemCategory(it?.category || 'reagent')
    setItemUnit(it?.unit || 'piece')
    setItemReorder(String(it?.minQuantity ?? 10))
    setItemCost(String(it?.lastPurchasePrice ?? 25))
    setItemExpiry(it?.expiryDate || '')
    setItemBatch(it?.batchNumber || '')
    setForm('item')
  }

  const writeOff = async (it: InventoryItem) => {
    const sure = await confirmDialog({
      title: L(`تشيل المنتهي من ${it.name}؟`, `Write off expired ${it.name}?`),
      description: L(`الرصيد (${it.quantity}) هيبقى صفر وهيتسجل إنه منتهي الصلاحية.`, `Its stock (${it.quantity}) becomes zero and is recorded as expired.`),
      confirmLabel: L('شيله من الرصيد', 'Write off'),
      tone: 'danger',
    })
    if (!sure) return
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/inventory`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'adjust_stock', itemId: it.id, delta: -Number(it.quantity), reason: 'expired', notes: 'إعدام منتهي الصلاحية' }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return void toast.error(data.error || 'تعذر الحفظ')
      toast.success(L('المنتهي اتشال من الرصيد', 'Expired stock written off'))
      await loadAll()
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await (form === 'item' ? handleAddItem : form === 'purchase' ? handleCreatePurchase : handleAddExpense)(e)
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    } finally {
      setSaving(false)
    }
  }
  const expiryAlerts = alerts.filter((a) => a.type === 'expired' || a.type === 'expiring_soon')
  const lowAlerts = alerts.filter((a) => !expiryAlerts.includes(a))
  const expiryOf = (id: string) => expiryAlerts.find((a) => a.itemId === id)?.type
  const isLow = (it: InventoryItem) => Number(it.quantity) <= Number(it.minQuantity || 5)
  const label = (map: Record<string, [string, string]>, key?: string) => (key && map[key] ? map[key][isRtl ? 0 : 1] : key || '')
  const q = query.trim().toLowerCase()
  const shownItems = items.filter((it) => !q || it.name.toLowerCase().includes(q)).sort((a, b) => Number(isLow(b)) - Number(isLow(a)))
  const purchaseTotal = (Number(purQty) || 0) * (Number(purUnitCost) || 0)
  const formTitle = form === 'item' ? (editing ? L('تعديل الصنف', 'Edit item') : L('صنف جديد', 'New item')) : form === 'purchase' ? L('فاتورة شراء', 'Purchase invoice') : L('مصروف جديد', 'New expense')
  const stats: LabStat[] = [
    { label: L('أصناف المخزون', 'Stock items'), value: items.length, tone: 'primary' },
    { label: L('أصناف قربت تخلص', 'Running low'), value: lowAlerts.length, tone: lowAlerts.length ? 'rose' : 'emerald', sub: lowAlerts.length ? L('محتاجة شراء', 'Time to buy') : L('كله تمام', 'All good') },
    { label: L('صلاحية قربت أو خلصت', 'Expired or expiring'), value: expiryAlerts.length, tone: expiryAlerts.length ? 'amber' : 'emerald', sub: L('خلال 30 يوم', 'Within 30 days') },
    ...(canViewMoney ? [
      { label: L('قيمة المخزون', 'Stock value'), value: totalInventoryValue, unit: egp, tone: 'emerald' as const },
      { label: L('فواتير الشراء', 'Purchase invoices'), value: purchases.length, tone: 'ink' as const },
    ] : []),
  ]

  return (
    <div className="space-y-5">
      <LabHeader icon={Package} title={L('مخزون المعمل', 'Lab inventory')} hint={L('المستلزمات والمشتريات والمصروفات في مكان واحد.', 'Supplies, purchases and expenses in one place.')}>
        {canViewMoney && <button type="button" onClick={() => setForm('expense')} className={labButton.outline}><Receipt className="h-4 w-4" />{L('مصروف', 'Expense')}</button>}
        {canViewMoney && <button type="button" onClick={() => setForm('purchase')} disabled={!items.length} className={labButton.outline}><ShoppingCart className="h-4 w-4" />{L('فاتورة شراء', 'Purchase')}</button>}
        <button type="button" onClick={() => openItem(null)} className={labButton.primary}><Plus className="h-4 w-4" />{L('صنف جديد', 'New item')}</button>
      </LabHeader>
      {failed && <LabError blocking={!items.length} onRetry={() => void loadAll()} />}
      <LabStats items={stats} />

      {expiryAlerts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3">
          <CalendarClock className="h-5 w-5 text-rose-600" />
          <span className="text-sm font-black text-rose-800 dark:text-rose-200">{L('راجع الصلاحية:', 'Check expiry:')}</span>
          {expiryAlerts.map((al) => <LabPill key={al.itemId} className="bg-card text-foreground">{al.itemName} • {al.type === 'expired' ? L('منتهي', 'Expired') : <bdi dir="ltr">{items.find((i) => i.id === al.itemId)?.expiryDate}</bdi>}</LabPill>)}
        </div>
      )}
      {lowAlerts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3">
          <AlertTriangle className="h-5 w-5 text-amber-600" />
          <span className="text-sm font-black text-amber-800 dark:text-amber-200">{L('قرب يخلص:', 'Running low:')}</span>
          {lowAlerts.map((al, i) => <LabPill key={i} className="bg-card text-foreground">{al.itemName || al.messageAr}</LabPill>)}
        </div>
      )}

      <LabCard bodyClass="">
        <div className="flex flex-wrap items-center gap-3 border-b border-border/70 p-4">
          <LabTabs label={L('أقسام المخزون', 'Inventory sections')} value={tab} onChange={setTab} options={[
            { id: 'items', label: L('الأصناف', 'Items'), count: items.length },
            ...(canViewMoney ? [
              { id: 'purchases' as const, label: L('المشتريات', 'Purchases'), count: purchases.length },
              { id: 'expenses' as const, label: L('المصروفات', 'Expenses'), count: expenses.length },
            ] : []),
          ]} />
          {tab === 'items' && <LabSearch value={query} onChange={setQuery} placeholder={L('ابحث عن صنف', 'Find an item')} className="sm:ms-auto" />}
        </div>

        {loading ? <LabSkeleton /> : tab === 'items' ? (
          !shownItems.length ? (
            <LabEmpty icon={Package} title={q ? L('مفيش صنف بالاسم ده', 'No item matches') : L('المخزون فاضي', 'No stock yet')} action={q ? undefined : <button type="button" onClick={() => openItem(null)} className={labButton.primary}>{L('ضيف أول صنف', 'Add the first item')}</button>} />
          ) : (
            <LabTable minWidth="36rem" head={[{ label: L('الصنف', 'Item') }, { label: L('النوع', 'Type') }, ...(canViewMoney ? [{ label: L('التكلفة', 'Cost') }] : []), { label: L('حد التنبيه', 'Alert at') }, { label: L('الصلاحية', 'Expiry') }, { label: L('الرصيد', 'In stock') }, { label: '', align: 'end' as const }]}>
              {shownItems.map((it) => (
                <tr key={it.id} className="hover:bg-secondary/40">
                  <td className="py-3.5 pe-3 ps-5 text-sm font-black">{it.name}</td>
                  <td className="px-3 py-3.5 text-muted-foreground">{label(CATEGORIES, it.category)}</td>
                  {canViewMoney && <td className="px-3 py-3.5 tabular-nums">{money(it.lastPurchasePrice)}</td>}
                  <td className="px-3 py-3.5 tabular-nums text-muted-foreground max-sm:hidden">{it.minQuantity}</td>
                  <td className="whitespace-nowrap px-3 py-3.5 tabular-nums">{it.expiryDate ? <LabPill className={expiryOf(it.id) === 'expired' ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300' : expiryOf(it.id) ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300' : 'bg-secondary text-muted-foreground'}>{expiryOf(it.id) === 'expired' ? `${L('منتهي', 'Expired')} ` : ''}<bdi dir="ltr">{it.expiryDate}</bdi></LabPill> : <span className="text-muted-foreground max-sm:hidden">-</span>}</td>
                  <td className="px-3 py-3.5"><LabPill className={isLow(it) ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300' : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'}>{it.quantity} {label(UNITS, it.unit)}</LabPill></td>
                  <td className="whitespace-nowrap py-2 pe-4 ps-3 text-end">
                    {expiryOf(it.id) === 'expired' && Number(it.quantity) > 0 && <button type="button" onClick={() => void writeOff(it)} className={`${labButton.outline} me-1 !text-rose-600`}>{L('شيل المنتهي', 'Write off')}</button>}
                    <button type="button" aria-label={L(`تعديل ${it.name}`, `Edit ${it.name}`)} onClick={() => openItem(it)} className="inline-grid h-10 w-10 cursor-pointer place-items-center rounded-xl align-middle text-muted-foreground hover:bg-secondary hover:text-primary"><Edit3 className="h-4 w-4" /></button>
                  </td>
                </tr>
              ))}
            </LabTable>
          )
        ) : tab === 'purchases' && canViewMoney ? (
          !purchases.length ? <LabEmpty icon={ShoppingCart} title={L('لسه مفيش فواتير شراء', 'No purchases yet')} hint={L('الفاتورة بتزود الرصيد وبتظهر في التقارير المالية.', 'A purchase adds stock and shows in the financial reports.')} /> : (
            <LabTable minWidth="32rem" head={[{ label: L('المورد', 'Supplier') }, { label: L('التاريخ', 'Date') }, { label: L('رقم الفاتورة', 'Invoice') }, { label: L('القيمة', 'Amount'), align: 'end' }]}>
              {purchases.map((p) => (
                <tr key={p.id} className="hover:bg-secondary/40">
                  <td className="py-3.5 pe-3 ps-5 text-sm font-black">{p.supplierName}</td>
                  <td className="px-3 py-3.5 tabular-nums text-muted-foreground">{p.purchaseDate || p.createdAt?.slice(0, 10)}</td>
                  <td className="px-3 py-3.5 font-mono text-muted-foreground"><span dir="ltr">{p.invoiceNumber || '-'}</span></td>
                  <td className="py-3.5 pe-5 ps-3 text-end text-sm font-black tabular-nums">{money(p.totalAmount)}</td>
                </tr>
              ))}
            </LabTable>
          )
        ) : canViewMoney ? (
          !expenses.length ? <LabEmpty icon={Receipt} title={L('لسه مفيش مصروفات', 'No expenses yet')} /> : (
            <LabTable minWidth="28rem" head={[{ label: L('البيان', 'Details') }, { label: L('التاريخ', 'Date') }, { label: L('المبلغ', 'Amount'), align: 'end' }]}>
              {expenses.map((ex) => (
                <tr key={ex.id} className="hover:bg-secondary/40">
                  <td className="py-3.5 pe-3 ps-5 text-sm font-black">{ex.description || (ex as any).title}</td>
                  <td className="px-3 py-3.5 tabular-nums text-muted-foreground">{ex.expenseDate}</td>
                  <td className="py-3.5 pe-5 ps-3 text-end text-sm font-black tabular-nums text-rose-600 dark:text-rose-400">{money(ex.amount)}</td>
                </tr>
              ))}
            </LabTable>
          )
        ) : null}
      </LabCard>

      <Modal open={Boolean(form)} onClose={() => setForm(null)} size="sm" dir={dir} dirty={Boolean(form === 'item' ? itemName : form === 'expense' ? expTitle : purSupplier)}>
        <ModalHeader icon={form === 'purchase' ? <ShoppingCart /> : form === 'expense' ? <Receipt /> : <Package />} title={formTitle} />
        <form onSubmit={submit} className="contents">
          <ModalBody className="space-y-4">
            {form === 'item' && (
              <>
                <Field id="inv-name" label={L('اسم الصنف', 'Item name')}><Input id="inv-name" required value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder={L('مثال: أنابيب EDTA', 'e.g. EDTA tubes')} className="h-11 text-sm" /></Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field id="inv-cat" label={L('النوع', 'Type')}><select id="inv-cat" value={itemCategory} onChange={(e) => setItemCategory(e.target.value)} className={`${labSelect} h-11 w-full`}>{Object.keys(CATEGORIES).map((k) => <option key={k} value={k}>{label(CATEGORIES, k)}</option>)}</select></Field>
                  <Field id="inv-unit" label={L('الوحدة', 'Unit')}><select id="inv-unit" value={itemUnit} onChange={(e) => setItemUnit(e.target.value)} className={`${labSelect} h-11 w-full`}>{Object.keys(UNITS).map((k) => <option key={k} value={k}>{label(UNITS, k)}</option>)}</select></Field>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field id="inv-expiry" label={L('تاريخ الصلاحية', 'Expiry date')}><Input id="inv-expiry" type="date" value={itemExpiry} onChange={(e) => setItemExpiry(e.target.value)} className="h-11 text-sm" /></Field>
                  <Field id="inv-batch" label={L('رقم التشغيلة', 'Batch number')}><Input id="inv-batch" value={itemBatch} onChange={(e) => setItemBatch(e.target.value)} className="h-11 text-sm" dir="ltr" /></Field>
                </div>
                <p className="text-xs text-muted-foreground">{L('لو عندك أكتر من تشغيلة، اكتب أقرب تاريخ. التنبيه بيظهر قبلها بـ30 يوم.', 'With several batches, enter the nearest date. The alert shows 30 days before.')}</p>
                <div className={`grid gap-3 ${editing ? 'grid-cols-2' : 'grid-cols-3'}`}>
                  {!editing && <Field id="inv-qty" label={L('الرصيد', 'In stock')}><Input id="inv-qty" type="number" min={0} value={itemQty} onChange={(e) => setItemQty(e.target.value)} className="h-11 text-sm" /></Field>}
                  <Field id="inv-min" label={L('حد التنبيه', 'Alert at')}><Input id="inv-min" type="number" min={0} value={itemReorder} onChange={(e) => setItemReorder(e.target.value)} className="h-11 text-sm" /></Field>
                  {canViewMoney && <Field id="inv-cost" label={L('التكلفة', 'Cost')}><Input id="inv-cost" type="number" min={0} step="any" value={itemCost} onChange={(e) => setItemCost(e.target.value)} className="h-11 text-sm" /></Field>}
                </div>
              </>
            )}
            {form === 'purchase' && (
              <>
                <Field id="pur-item" label={L('الصنف', 'Item')}><select id="pur-item" value={purItemId} onChange={(e) => setPurItemId(e.target.value)} className={`${labSelect} h-11 w-full`}>{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></Field>
                <Field id="pur-supplier" label={L('المورد', 'Supplier')}><Input id="pur-supplier" value={purSupplier} onChange={(e) => setPurSupplier(e.target.value)} className="h-11 text-sm" /></Field>
                <Field id="pur-expiry" label={L('صلاحية الكمية دي', 'Expiry of this batch')}><Input id="pur-expiry" type="date" value={purExpiry} onChange={(e) => setPurExpiry(e.target.value)} className="h-11 text-sm" /></Field>
                <div className="grid grid-cols-3 gap-3">
                  <Field id="pur-qty" label={L('الكمية', 'Quantity')}><Input id="pur-qty" type="number" min={0} step="any" value={purQty} onChange={(e) => setPurQty(e.target.value)} className="h-11 text-sm" /></Field>
                  <Field id="pur-cost" label={L('سعر الوحدة', 'Unit price')}><Input id="pur-cost" type="number" min={0} step="any" value={purUnitCost} onChange={(e) => setPurUnitCost(e.target.value)} className="h-11 text-sm" /></Field>
                  <Field id="pur-paid" label={L('المدفوع', 'Paid')}><Input id="pur-paid" type="number" min={0} step="any" value={purPaid} onChange={(e) => setPurPaid(e.target.value)} className="h-11 text-sm" /></Field>
                </div>
                <div className="flex items-center justify-between rounded-2xl bg-[#0B1E45] px-4 py-3 text-white"><span className="text-xs font-bold text-white/75">{L('إجمالي الفاتورة', 'Invoice total')}</span><span className="text-lg font-black tabular-nums">{money(purchaseTotal)}</span></div>
              </>
            )}
            {form === 'expense' && (
              <>
                <Field id="exp-title" label={L('البيان', 'Details')}><Input id="exp-title" required value={expTitle} onChange={(e) => setExpTitle(e.target.value)} placeholder={L('مثال: صيانة جهاز صورة الدم', 'e.g. Analyzer maintenance')} className="h-11 text-sm" /></Field>
                <Field id="exp-amount" label={L('المبلغ', 'Amount')}><Input id="exp-amount" type="number" required min={0} step="any" value={expAmount} onChange={(e) => setExpAmount(e.target.value)} className="h-11 text-sm" /></Field>
                <Field id="exp-notes" label={L('ملاحظات', 'Notes')}><Input id="exp-notes" value={expNotes} onChange={(e) => setExpNotes(e.target.value)} className="h-11 text-sm" /></Field>
              </>
            )}
          </ModalBody>
          <ModalFooter>
            <button type="button" onClick={() => setForm(null)} className={`${labButton.outline} h-11`}>{L('إلغاء', 'Cancel')}</button>
            <button type="submit" disabled={saving} className={`${labButton.primary} h-11 px-6`}>{saving ? L('جاري الحفظ...', 'Saving...') : L('حفظ', 'Save')}</button>
          </ModalFooter>
        </form>
      </Modal>
    </div>
  )
}
