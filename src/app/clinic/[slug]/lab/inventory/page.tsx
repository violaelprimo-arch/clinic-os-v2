'use client'

import { useCanViewMoney } from '@/lib/use-can-view-money'
import React, { use, useEffect, useState } from 'react'
import {
  Package,
  AlertTriangle,
  Plus,
  ShoppingCart,
  Receipt,
  CheckCircle2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { LabKpiCard } from '@/components/clinic/lab/YallaLabMotion'
import type { InventoryItem, PurchaseRecord, ExpenseRecord } from '@/lib/clinic-erp'

export default function LabInventoryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const canViewMoney = useCanViewMoney(slug)
  const [tab, setTab] = useState<'items' | 'purchases' | 'expenses'>('items')
  const [items, setItems] = useState<InventoryItem[]>([])
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([])
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([])
  const [alerts, setAlerts] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  // Add item form
  const [itemName, setItemName] = useState('')
  const [itemCategory, setItemCategory] = useState('reagent')
  const [itemUnit, setItemUnit] = useState('piece')
  const [itemQty, setItemQty] = useState('50')
  const [itemReorder, setItemReorder] = useState('10')
  const [itemCost, setItemCost] = useState('25')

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
    setLoading(true)
    try {
      const [invRes, expRes] = await Promise.all([
        fetch(`/api/clinic/${encodeURIComponent(slug)}/inventory?scope=lab`, { cache: 'no-store' }),
        fetch(`/api/clinic/${encodeURIComponent(slug)}/expenses`, { cache: 'no-store' }),
      ])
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
      toast.error('تعذر تحميل بيانات المخزون والمشتريات')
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
        name: itemName.trim(),
        category: itemCategory,
        unit: itemUnit,
        quantity: Number(itemQty) || 0,
        minQuantity: Number(itemReorder) || 10,
        lastPurchasePrice: Number(itemCost) || 0,
      }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(data.error || 'تعذر حفظ الصنف')
    toast.success('تمت إضافة الصنف للمخزون')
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
        items: [{ itemId: item.id, itemName: item.name, unit: item.unit, category: item.category, quantity: qty, unitPrice: cost }],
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
    setExpTitle('')
    setExpAmount('')
    setExpNotes('')
    await loadAll()
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-black text-[#082544] dark:text-white flex items-center gap-2">
          <Package className="w-5 h-5 text-[#087BFF]" />
          <span>المخزون والمشتريات ومصروفات المعمل</span>
        </h1>
        <p className="text-xs text-muted-foreground">
          إدارة مستلزمات التحاليل والأشعة، تنبيهات نقص المخزون، وفواتير المشتريات والمصروفات المرتبطة تلقائياً بالتقارير المالية.
        </p>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <LabKpiCard label="أصناف المخزون" value={items.length} icon={Package} tone="blue" />
        {canViewMoney && <LabKpiCard label="قيمة المخزون" value={totalInventoryValue} suffix=" ج.م" icon={CheckCircle2} tone="teal" delay={0.05} />}
        <LabKpiCard label="فواتير المشتريات" value={purchases.length} icon={ShoppingCart} tone="cyan" delay={0.1} />
        <LabKpiCard label="تنبيهات نقص المخزون" value={alerts.length} icon={AlertTriangle} tone="rose" delay={0.15} />
      </div>

      {/* Low-stock Alert Banner */}
      {alerts.length > 0 && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-1.5">
          <div className="text-xs font-black text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4" />
            <span>تنبيه قرب انتهاء المخزون ({alerts.length} صنف):</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {alerts.map((al, i) => (
              <Badge key={i} variant="outline" className="border-amber-500/40 text-amber-800 dark:text-amber-200 text-[0.6875rem]">
                {al.messageAr || al.itemName || al.name}
              </Badge>
            ))}
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab('items')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
            tab === 'items' ? 'bg-[#087BFF] text-white shadow-xs' : 'bg-white dark:bg-card border border-border text-muted-foreground'
          }`}
        >
          <Package className="w-3.5 h-3.5" />
          <span>أرصدة المخزون</span>
        </button>
        {canViewMoney && (<>
        <button
          type="button"
          onClick={() => setTab('purchases')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
            tab === 'purchases' ? 'bg-[#087BFF] text-white shadow-xs' : 'bg-white dark:bg-card border border-border text-muted-foreground'
          }`}
        >
          <ShoppingCart className="w-3.5 h-3.5" />
          <span>فواتير المشتريات</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('expenses')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
            tab === 'expenses' ? 'bg-[#087BFF] text-white shadow-xs' : 'bg-white dark:bg-card border border-border text-muted-foreground'
          }`}
        >
          <Receipt className="w-3.5 h-3.5" />
          <span>مصروفات المعمل</span>
        </button>
        </>)}
      </div>

      {tab === 'items' && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleAddItem} className="lg:col-span-4 yalla-card p-5 space-y-3">
            <h3 className="text-sm font-black flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-teal-600" />
              <span>إضافة صنف مخزون</span>
            </h3>
            <div className="space-y-1">
              <Label className="text-xs font-bold">اسم الصنف</Label>
              <Input value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="مثال: أنابيب EDTA / أفلام أشعة" className="h-9 text-xs" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs font-bold">التصنيف</Label>
                <select value={itemCategory} onChange={(e) => setItemCategory(e.target.value)} className="w-full h-9 rounded-xl border border-border bg-background px-2 text-xs">
                  <option value="reagent">محاليل وكواشف</option>
                  <option value="tube">أنابيب سحب</option>
                  <option value="radiology_film">مستلزمات أشعة</option>
                  <option value="consumables">مستهلكات عامة</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold">الوحدة</Label>
                <select value={itemUnit} onChange={(e) => setItemUnit(e.target.value)} className="w-full h-9 rounded-xl border border-border bg-background px-2 text-xs">
                  <option value="piece">قطعة</option>
                  <option value="box">علبة</option>
                  <option value="ml">مل</option>
                  <option value="test">اختبار</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label className="text-[0.6875rem] font-bold">الرصيد</Label>
                <Input type="number" value={itemQty} onChange={(e) => setItemQty(e.target.value)} className="h-9 text-xs font-mono" />
              </div>
              <div className="space-y-1">
                <Label className="text-[0.6875rem] font-bold">حد التنبيه</Label>
                <Input type="number" value={itemReorder} onChange={(e) => setItemReorder(e.target.value)} className="h-9 text-xs font-mono" />
              </div>
              <div className="space-y-1">
                <Label className="text-[0.6875rem] font-bold">التكلفة</Label>
                <Input type="number" value={itemCost} onChange={(e) => setItemCost(e.target.value)} className="h-9 text-xs font-mono" />
              </div>
            </div>
            <Button type="submit" className="w-full rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer">
              حفظ الصنف
            </Button>
          </form>

          <div className="lg:col-span-8 yalla-card p-5 space-y-3">
            <h3 className="text-sm font-black">الأصناف المتوفرة ({items.length})</h3>
            {loading ? (
              <p className="text-xs text-muted-foreground py-6 text-center">جاري التحميل...</p>
            ) : (
              <div className="space-y-2">
                {items.map((it) => {
                  const low = Number(it.quantity) <= Number(it.minQuantity || 5)
                  return (
                    <div key={it.id} className="p-3 rounded-2xl border border-border flex items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="font-bold">{it.name}</span>
                        <span className="text-[0.6875rem] text-muted-foreground block">
                          {canViewMoney ? `التكلفة: ${it.lastPurchasePrice} ج.م • ` : ''}حد التنبيه: {it.minQuantity}
                        </span>
                      </div>
                      <Badge className={low ? 'bg-rose-600 text-white' : 'bg-emerald-500/15 text-emerald-700 border-0'}>
                        الرصيد: {it.quantity}
                      </Badge>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'purchases' && canViewMoney && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleCreatePurchase} className="lg:col-span-5 yalla-card p-5 space-y-3">
            <h3 className="text-sm font-black">تسجيل فاتورة مشتريات (يُسمّع في المخزون والمالية)</h3>
            <div className="space-y-1">
              <Label className="text-xs font-bold">الصنف</Label>
              <select value={purItemId} onChange={(e) => setPurItemId(e.target.value)} className="w-full h-9 rounded-xl border border-border bg-background px-3 text-xs font-bold">
                {items.map((i) => (
                  <option key={i.id} value={i.id}>{i.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold">اسم المورد</Label>
              <Input value={purSupplier} onChange={(e) => setPurSupplier(e.target.value)} placeholder="شركة المستلزمات الطبية" className="h-9 text-xs" />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label className="text-[0.6875rem] font-bold">الكمية</Label>
                <Input type="number" value={purQty} onChange={(e) => setPurQty(e.target.value)} className="h-9 text-xs font-mono" />
              </div>
              <div className="space-y-1">
                <Label className="text-[0.6875rem] font-bold">سعر الوحدة</Label>
                <Input type="number" value={purUnitCost} onChange={(e) => setPurUnitCost(e.target.value)} className="h-9 text-xs font-mono" />
              </div>
              <div className="space-y-1">
                <Label className="text-[0.6875rem] font-bold">المدفوع</Label>
                <Input type="number" value={purPaid} onChange={(e) => setPurPaid(e.target.value)} className="h-9 text-xs font-mono" />
              </div>
            </div>
            <Button type="submit" className="w-full rounded-xl bg-teal-600 text-white text-xs font-bold cursor-pointer">
              تسجيل الفاتورة
            </Button>
          </form>

          <div className="lg:col-span-7 yalla-card p-5 space-y-2">
            <h3 className="text-sm font-black">سجل المشتريات ({purchases.length})</h3>
            {purchases.map((p) => (
              <div key={p.id} className="p-3 rounded-2xl border border-border flex items-center justify-between text-xs">
                <div>
                  <span className="font-bold">{p.supplierName}</span>
                  <span className="text-[0.6875rem] text-muted-foreground block">{p.purchaseDate || p.createdAt?.slice(0, 10)} • {p.invoiceNumber}</span>
                </div>
                <span className="font-mono font-black text-teal-700">{p.totalAmount} ج.م</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'expenses' && canViewMoney && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleAddExpense} className="lg:col-span-5 yalla-card p-5 space-y-3">
            <h3 className="text-sm font-black">تسجيل مصروف معمل / تشغيل</h3>
            <div className="space-y-1">
              <Label className="text-xs font-bold">بيان المصروف</Label>
              <Input value={expTitle} onChange={(e) => setExpTitle(e.target.value)} placeholder="مثال: صيانة جهاز CBC / كواشف" className="h-9 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold">المبلغ (ج.م)</Label>
              <Input type="number" value={expAmount} onChange={(e) => setExpAmount(e.target.value)} className="h-9 text-xs font-mono" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold">ملاحظات</Label>
              <Input value={expNotes} onChange={(e) => setExpNotes(e.target.value)} className="h-9 text-xs" />
            </div>
            <Button type="submit" className="w-full rounded-xl bg-teal-600 text-white text-xs font-bold cursor-pointer">
              <CheckCircle2 className="w-3.5 h-3.5 ml-1" />
              حفظ المصروف
            </Button>
          </form>

          <div className="lg:col-span-7 yalla-card p-5 space-y-2">
            <h3 className="text-sm font-black">المصروفات المسجلة ({expenses.length})</h3>
            {expenses.map((ex) => (
              <div key={ex.id} className="p-3 rounded-2xl border border-border flex items-center justify-between text-xs">
                <div>
                  <span className="font-bold">{ex.description || (ex as any).title}</span>
                  <span className="text-[0.6875rem] text-muted-foreground block">{ex.expenseDate}</span>
                </div>
                <span className="font-mono font-black text-rose-600">{ex.amount} ج.م</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
