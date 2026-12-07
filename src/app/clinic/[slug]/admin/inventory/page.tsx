'use client'

import React, { use, useEffect, useMemo, useState } from 'react'
import {
  Package,
  Plus,
  ShoppingCart,
  ArrowLeftRight,
  Users,
  AlertTriangle,
  Search,
  CheckCircle2,
  X,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { AnimatedNumber } from '@/components/common/AnimatedNumber'
import {
  INVENTORY_UNIT_LABELS,
  PAYMENT_METHOD_LABELS,
  autocompleteInventoryItems,
  type InventoryAlert,
  type InventoryItem,
  type InventoryMovement,
  type InventoryUnit,
  type PaymentMethodType,
  type PurchaseRecord,
  type SupplierRecord,
} from '@/lib/clinic-erp'
import { publishClinicQueueSignal } from '@/lib/queueSync'

export default function InventoryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const [subTab, setSubTab] = useState<'overview' | 'items' | 'purchase' | 'movements' | 'suppliers' | 'alerts'>('overview')
  const [loading, setLoading] = useState(true)
  const [forbidden, setForbidden] = useState(false)

  const [items, setItems] = useState<InventoryItem[]>([])
  const [movements, setMovements] = useState<InventoryMovement[]>([])
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([])
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([])
  const [alerts, setAlerts] = useState<InventoryAlert[]>([])

  // Search & Item Drawer
  const [itemSearch, setItemSearch] = useState('')
  const [itemDrawerOpen, setItemDrawerOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null)
  const [itemForm, setItemForm] = useState({
    name: '',
    category: 'مستلزمات طبية',
    unit: 'box' as InventoryUnit,
    quantity: '0',
    minQuantity: '5',
    lastPurchasePrice: '0',
    supplierName: '',
    expiryDate: '',
    batchNumber: '',
    notes: '',
  })
  const [savingItem, setSavingItem] = useState(false)

  // Purchase Form with Smart Deterministic Autocomplete (No AI)
  const [autoQuery, setAutoQuery] = useState('')
  const [autoHighlightIdx, setAutoHighlightIdx] = useState(0)
  const [showAutoDropdown, setShowAutoDropdown] = useState(false)
  const [purchaseLines, setPurchaseLines] = useState<
    Array<{
      itemId?: string
      itemName: string
      unit: InventoryUnit
      category: string
      quantity: number
      unitPrice: number
      expiryDate?: string
      batchNumber?: string
    }>
  >([])
  const todayYmd = useMemo(
    () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date()),
    [],
  )

  const [purchaseSupplierName, setPurchaseSupplierName] = useState('')
  const [purchaseDate, setPurchaseDate] = useState(todayYmd)
  const [purchasePaymentStatus, setPurchasePaymentStatus] = useState<'paid' | 'partial' | 'on_credit'>('paid')
  const [purchasePaidAmount, setPurchasePaidAmount] = useState('')
  const [purchasePaymentMethod, setPurchasePaymentMethod] = useState<PaymentMethodType>('cash')
  const [purchaseNotes, setPurchaseNotes] = useState('')
  const [submittingPurchase, setSubmittingPurchase] = useState(false)
  const [purchaseIdemKey, setPurchaseIdemKey] = useState(() => `pur_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`)

  // Subsequent supplier payment modal for partial/credit purchases
  const [payingPurchase, setPayingPurchase] = useState<PurchaseRecord | null>(null)
  const [payAmount, setPayAmount] = useState('')
  const [payDate, setPayDate] = useState(todayYmd)
  const [payMethod, setPayMethod] = useState<PaymentMethodType>('cash')
  const [payNotes, setPayNotes] = useState('')
  const [submittingPayment, setSubmittingPayment] = useState(false)

  const notifyErpUpdated = (type: string) => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('clinic_erp_updated', { detail: { type } }))
    }
    publishClinicQueueSignal(slug)
  }

  // Supplier Modal
  const [supplierName, setSupplierName] = useState('')
  const [supplierPhone, setSupplierPhone] = useState('')
  const [savingSupplier, setSavingSupplier] = useState(false)

  const loadInventory = async (showSpinner = true) => {
    if (showSpinner) setLoading(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/inventory`, {
        cache: 'no-store',
        credentials: 'same-origin',
      })
      if (res.status === 403) {
        setForbidden(true)
        setLoading(false)
        return
      }
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        setForbidden(false)
        setItems(data.items || [])
        setMovements(data.movements || [])
        setPurchases(data.purchases || [])
        setSuppliers(data.suppliers || [])
        setAlerts(data.alerts || [])
      }
    } catch {
      toast.error('تعذر تحميل بيانات المخزون')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    fetch(`/api/clinic/${encodeURIComponent(slug)}/inventory`, {
      cache: 'no-store',
      credentials: 'same-origin',
    })
      .then(async (res) => {
        if (cancelled) return
        if (res.status === 403) {
          setForbidden(true)
          return
        }
        const data = await res.json().catch(() => ({}))
        if (!cancelled && res.ok) {
          setForbidden(false)
          setItems(data.items || [])
          setMovements(data.movements || [])
          setPurchases(data.purchases || [])
          setSuppliers(data.suppliers || [])
          setAlerts(data.alerts || [])
        }
      })
      .catch(() => {
        if (!cancelled) toast.error('تعذر تحميل بيانات المخزون')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [slug])

  const suggestions = useMemo(() => {
    return autocompleteInventoryItems(items, autoQuery, 8)
  }, [items, autoQuery])

  const handleSelectSuggestion = (item: InventoryItem) => {
    setPurchaseLines((prev) => [
      ...prev,
      {
        itemId: item.id,
        itemName: item.name,
        unit: item.unit,
        category: item.category,
        quantity: 1,
        unitPrice: item.lastPurchasePrice || 0,
        expiryDate: '',
        batchNumber: '',
      },
    ])
    if (item.supplierName && !purchaseSupplierName) {
      setPurchaseSupplierName(item.supplierName)
    }
    setAutoQuery('')
    setShowAutoDropdown(false)
    toast.success(`تمت إضافة «${item.name}» مع اقتراح آخر سعر شراء (${item.lastPurchasePrice} ج.م)`)
  }

  const handleAddInlineNewItemLine = () => {
    if (!autoQuery.trim()) return
    setPurchaseLines((prev) => [
      ...prev,
      {
        itemName: autoQuery.trim(),
        unit: 'box',
        category: 'مستلزمات طبية',
        quantity: 1,
        unitPrice: 0,
      },
    ])
    setAutoQuery('')
    setShowAutoDropdown(false)
  }

  const handleAutoKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showAutoDropdown || suggestions.length === 0) {
      if (e.key === 'Enter' && autoQuery.trim()) {
        e.preventDefault()
        handleAddInlineNewItemLine()
      }
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setAutoHighlightIdx((i) => (i + 1) % suggestions.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setAutoHighlightIdx((i) => (i - 1 + suggestions.length) % suggestions.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const chosen = suggestions[autoHighlightIdx]
      if (chosen) handleSelectSuggestion(chosen)
    } else if (e.key === 'Escape') {
      setShowAutoDropdown(false)
    }
  }

  const purchaseTotal = useMemo(
    () => purchaseLines.reduce((acc, l) => acc + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0), 0),
    [purchaseLines],
  )

  const handleSubmitPurchase = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submittingPurchase || purchaseLines.length === 0) return
    setSubmittingPurchase(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/inventory`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          action: 'create_purchase',
          supplierName: purchaseSupplierName.trim(),
          purchaseDate,
          items: purchaseLines,
          paymentStatus: purchasePaymentStatus,
          paidAmount: purchasePaymentStatus === 'partial' ? Number(purchasePaidAmount || 0) : undefined,
          paymentMethod: purchasePaymentMethod,
          received: true,
          idempotencyKey: purchaseIdemKey,
          notes: purchaseNotes.trim(),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'تعذر حفظ فاتورة المشتريات')
        return
      }
      toast.success(
        data.deduplicated
          ? 'تم تسجيل الفاتورة مسبقًا — تم منع التكرار'
          : 'تم تسجيل المشتريات وتحديث المخزون والحسابات بنجاح',
      )
      setPurchaseLines([])
      setPurchaseNotes('')
      setPurchasePaidAmount('')
      setPurchaseIdemKey(`pur_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`)
      notifyErpUpdated('purchase_created')
      void loadInventory()
    } catch {
      toast.error('حدث خطأ أثناء حفظ المشتريات')
    } finally {
      setSubmittingPurchase(false)
    }
  }

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault()
    if (savingItem) return
    setSavingItem(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/inventory`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          action: 'upsert_item',
          itemId: editingItem?.id,
          name: itemForm.name,
          category: itemForm.category,
          unit: itemForm.unit,
          quantity: Number(itemForm.quantity || 0),
          minQuantity: Number(itemForm.minQuantity || 5),
          lastPurchasePrice: Number(itemForm.lastPurchasePrice || 0),
          supplierName: itemForm.supplierName,
          expiryDate: itemForm.expiryDate,
          batchNumber: itemForm.batchNumber,
          notes: itemForm.notes,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'تعذر حفظ الصنف')
        return
      }
      toast.success(editingItem ? 'تم تحديث الصنف بنجاح' : 'تمت إضافة الصنف للمخزون')
      setItemDrawerOpen(false)
      void loadInventory()
    } catch {
      toast.error('حدث خطأ أثناء الحفظ')
    } finally {
      setSavingItem(false)
    }
  }

  const handleAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!supplierName.trim() || savingSupplier) return
    setSavingSupplier(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/inventory`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'upsert_supplier', name: supplierName.trim(), phone: supplierPhone.trim() }),
      })
      if (res.ok) {
        toast.success('تمت إضافة المورد بنجاح')
        setSupplierName('')
        setSupplierPhone('')
        void loadInventory()
      }
    } finally {
      setSavingSupplier(false)
    }
  }

  const handleReversePurchase = async (purchaseId: string) => {
    if (!confirm('هل تريد إلغاء / إرجاع فاتورة المشتريات عبر حركة عكسية موثقة؟')) return
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/inventory`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'reverse_purchase', purchaseId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'تعذر عكس الفاتورة')
        return
      }
      toast.success('تمت الحركة العكسية وإلغاء الأثر المالي بنجاح')
      notifyErpUpdated('purchase_reversed')
      void loadInventory()
    } catch {
      toast.error('حدث خطأ أثناء تنفيذ الحركة العكسية')
    }
  }

  const handleRecordPurchasePayment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!payingPurchase || submittingPayment) return
    const numAmt = Number(payAmount)
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      toast.error('يرجى إدخال مبلغ سداد صحيح أكبر من صفر')
      return
    }
    setSubmittingPayment(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/inventory`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          action: 'record_payment',
          purchaseId: payingPurchase.id,
          amount: numAmt,
          paymentMethod: payMethod,
          paidDate: payDate,
          notes: payNotes.trim(),
          idempotencyKey: `pay_${payingPurchase.id}_${Date.now()}`,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'تعذر تسجيل دفعة المورد')
        return
      }
      toast.success('تم تسجيل دفعة السداد للمورد وتحديث المصروفات بنجاح')
      setPayingPurchase(null)
      notifyErpUpdated('purchase_payment')
      void loadInventory()
    } catch {
      toast.error('حدث خطأ أثناء تسجيل الدفعة')
    } finally {
      setSubmittingPayment(false)
    }
  }

  if (forbidden) {
    return (
      <div className="p-8 max-w-2xl mx-auto text-center" dir="rtl">
        <div className="yalla-card p-8 border border-border space-y-3">
          <Package className="w-10 h-10 text-muted-foreground mx-auto" />
          <h1 className="text-lg font-black">قسم المخزون والمشتريات غير مفعل</h1>
          <p className="text-xs text-muted-foreground">يمكن لمالك المنصة تفعيل نظام المخزون والمشتريات لهذه العيادة من لوحة المالك.</p>
        </div>
      </div>
    )
  }

  const totalInventoryValue = items.reduce((acc, i) => acc + (Number(i.quantity) || 0) * (Number(i.lastPurchasePrice) || 0), 0)
  const filteredItems = items.filter((i) => !itemSearch.trim() || i.name.toLowerCase().includes(itemSearch.toLowerCase()) || i.internalCode.toLowerCase().includes(itemSearch.toLowerCase()))

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-7xl mx-auto" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-foreground flex items-center gap-2">
            <Package className="w-6 h-6 text-primary" />
            <span>المخزون والمشتريات</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            إدارة الأصناف الطبية، الإكمال التلقائي للمشتريات، حركات الصرف المعملي، وتنبيهات الصلاحية.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setSubTab('purchase')}
            className="h-9 text-xs font-bold rounded-xl gap-1.5"
          >
            <ShoppingCart className="w-4 h-4 text-emerald-600" />
            <span>إضافة مشتريات</span>
          </Button>
          <Button
            type="button"
            onClick={() => {
              setEditingItem(null)
              setItemForm({
                name: '', category: 'مستلزمات طبية', unit: 'box', quantity: '0',
                minQuantity: '5', lastPurchasePrice: '0', supplierName: '', expiryDate: '', batchNumber: '', notes: '',
              })
              setItemDrawerOpen(true)
            }}
            className="h-9 text-xs font-black rounded-xl yalla-gradient-btn text-white gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>صنف جديد</span>
          </Button>
        </div>
      </div>

      {/* 6 Sub-tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl bg-muted/50 p-1.5 border border-border">
        {[
          { id: 'overview', label: 'نظرة عامة', icon: Package },
          { id: 'items', label: 'الأصناف والمستلزمات', icon: Package },
          { id: 'purchase', label: 'إضافة مشتريات', icon: ShoppingCart },
          { id: 'movements', label: 'حركات المخزون', icon: ArrowLeftRight },
          { id: 'suppliers', label: 'الموردين', icon: Users },
          { id: 'alerts', label: `التنبيهات والتقارير (${alerts.length})`, icon: AlertTriangle },
        ].map((tab) => {
          const Icon = tab.icon
          const active = subTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id as any)}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                active ? 'bg-card text-primary shadow-xs' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>

      {subTab === 'overview' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="yalla-card p-5 border border-border">
            <span className="text-xs font-bold text-muted-foreground block">إجمالي الأصناف المسجلة</span>
            <span className="text-2xl font-black text-foreground mt-1 block"><AnimatedNumber value={items.length} /></span>
          </div>
          <div className="yalla-card p-5 border border-border">
            <span className="text-xs font-bold text-muted-foreground block">القيمة التقديرية للمخزون</span>
            <span className="text-2xl font-black text-emerald-600 mt-1 block font-mono">
              <AnimatedNumber value={totalInventoryValue} suffix=" ج.م" />
            </span>
          </div>
          <div className="yalla-card p-5 border border-border">
            <span className="text-xs font-bold text-muted-foreground block">فواتير المشتريات</span>
            <span className="text-2xl font-black text-primary mt-1 block"><AnimatedNumber value={purchases.length} /></span>
          </div>
          <div className="yalla-card p-5 border border-border">
            <span className="text-xs font-bold text-muted-foreground block">التنبيهات النشطة</span>
            <span className="text-2xl font-black text-rose-600 mt-1 block"><AnimatedNumber value={alerts.length} /></span>
          </div>
        </div>
      )}

      {subTab === 'items' && (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              value={itemSearch}
              onChange={(e) => setItemSearch(e.target.value)}
              placeholder="بحث باسم الصنف أو الكود الداخلي..."
              className="pr-9 h-9 text-xs rounded-xl"
            />
          </div>

          <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-xs">
            <table className="w-full text-xs">
              <thead className="bg-muted/50 border-b border-border text-muted-foreground font-bold">
                <tr>
                  <th className="py-3 px-4 text-right">الكود</th>
                  <th className="py-3 px-4 text-right">اسم الصنف</th>
                  <th className="py-3 px-4 text-right">التصنيف</th>
                  <th className="py-3 px-4 text-right">الرصيد الحالي</th>
                  <th className="py-3 px-4 text-right">آخر سعر شراء</th>
                  <th className="py-3 px-4 text-right">الصلاحية</th>
                  <th className="py-3 px-4 text-center">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredItems.map((item) => (
                  <tr key={item.id} className="hover:bg-muted/30">
                    <td className="py-3 px-4 font-mono text-[11px]">{item.internalCode}</td>
                    <td className="py-3 px-4 font-bold">{item.name}</td>
                    <td className="py-3 px-4 text-muted-foreground">{item.category}</td>
                    <td className="py-3 px-4">
                      <Badge className={item.quantity <= item.minQuantity ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'}>
                        {item.quantity} {INVENTORY_UNIT_LABELS[item.unit] || item.unit}
                      </Badge>
                    </td>
                    <td className="py-3 px-4 font-mono">{item.lastPurchasePrice} ج.م</td>
                    <td className="py-3 px-4 font-mono text-[11px]">{item.expiryDate || '—'}</td>
                    <td className="py-3 px-4 text-center">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditingItem(item)
                          setItemForm({
                            name: item.name,
                            category: item.category,
                            unit: item.unit,
                            quantity: String(item.quantity),
                            minQuantity: String(item.minQuantity),
                            lastPurchasePrice: String(item.lastPurchasePrice),
                            supplierName: item.supplierName || '',
                            expiryDate: item.expiryDate || '',
                            batchNumber: item.batchNumber || '',
                            notes: item.notes || '',
                          })
                          setItemDrawerOpen(true)
                        }}
                        className="h-7 px-2.5 text-[11px]"
                      >
                        تعديل
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'purchase' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form onSubmit={handleSubmitPurchase} className="lg:col-span-7 yalla-card p-5 border border-border space-y-4">
            <h3 className="text-sm font-black flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-primary" />
              <span>تسجيل فاتورة مشتريات جديدة (مع الإكمال التلقائي الذكي)</span>
            </h3>

            {/* Deterministic Auto Complete Box (No AI) */}
            <div className="relative space-y-1.5">
              <Label className="text-xs font-bold flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                <span>ابحث عن صنف مسجل سابقًا أو اكتب اسم صنف جديد:</span>
              </Label>
              <Input
                value={autoQuery}
                onFocus={() => setShowAutoDropdown(true)}
                onChange={(e) => {
                  setAutoQuery(e.target.value)
                  setAutoHighlightIdx(0)
                  setShowAutoDropdown(true)
                }}
                onKeyDown={handleAutoKeyDown}
                placeholder="ابدأ بكتابة أول حرف (مثل: قفازات، أنابيب، شاش...)"
                className="h-10 text-xs rounded-xl"
              />
              {showAutoDropdown && (autoQuery.trim() || suggestions.length > 0) && (
                <div className="absolute z-30 left-0 right-0 mt-1 rounded-xl border border-border bg-card shadow-xl max-h-64 overflow-y-auto">
                  {suggestions.map((sug, idx) => (
                    <button
                      key={sug.id}
                      type="button"
                      onClick={() => handleSelectSuggestion(sug)}
                      className={`w-full text-right px-3.5 py-2.5 text-xs flex items-center justify-between border-b border-border/50 last:border-0 cursor-pointer ${
                        idx === autoHighlightIdx ? 'bg-primary/10 text-primary' : 'hover:bg-muted/50'
                      }`}
                    >
                      <div>
                        <div className="font-bold">{sug.name}</div>
                        <div className="text-[10px] text-muted-foreground">
                          {sug.category} • {INVENTORY_UNIT_LABELS[sug.unit] || sug.unit}
                          {sug.supplierName ? ` • ${sug.supplierName}` : ''}
                        </div>
                      </div>
                      <Badge variant="outline" className="font-mono text-[10px]">
                        آخر سعر: {sug.lastPurchasePrice} ج.م
                      </Badge>
                    </button>
                  ))}
                  {autoQuery.trim() && (
                    <button
                      type="button"
                      onClick={handleAddInlineNewItemLine}
                      className="w-full text-right px-3.5 py-2.5 text-xs font-bold text-emerald-700 bg-emerald-50/70 hover:bg-emerald-100 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>إضافة صنف جديد باسم «{autoQuery.trim()}» دون مغادرة النموذج</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Selected Lines */}
            <div className="space-y-2">
              {purchaseLines.map((line, idx) => (
                <div key={idx} className="rounded-xl border border-border p-3 bg-muted/20 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                  <div className="sm:col-span-4">
                    <Label className="text-[10px] text-muted-foreground">الصنف</Label>
                    <div className="font-bold text-xs">{line.itemName}</div>
                  </div>
                  <div className="sm:col-span-2">
                    <Label className="text-[10px] text-muted-foreground">الوحدة</Label>
                    <select
                      value={line.unit}
                      onChange={(e) => {
                        const next = [...purchaseLines]
                        next[idx].unit = e.target.value as InventoryUnit
                        setPurchaseLines(next)
                      }}
                      className="w-full h-8 rounded-lg border bg-background px-2 text-xs"
                    >
                      {Object.entries(INVENTORY_UNIT_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <Label className="text-[10px] text-muted-foreground">الكمية</Label>
                    <Input
                      type="number"
                      min="1"
                      value={line.quantity}
                      onChange={(e) => {
                        const next = [...purchaseLines]
                        next[idx].quantity = Number(e.target.value) || 1
                        setPurchaseLines(next)
                      }}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <Label className="text-[10px] text-muted-foreground">سعر الوحدة الحالي</Label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={line.unitPrice}
                      onChange={(e) => {
                        const next = [...purchaseLines]
                        next[idx].unitPrice = Number(e.target.value) || 0
                        setPurchaseLines(next)
                      }}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                  <div className="sm:col-span-1 flex justify-end">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      onClick={() => setPurchaseLines((prev) => prev.filter((_, i) => i !== idx))}
                      className="h-8 w-8 text-rose-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid sm:grid-cols-4 gap-3 pt-2 border-t border-border">
              <div className="space-y-1">
                <Label className="text-xs font-bold">المورد</Label>
                <Input
                  value={purchaseSupplierName}
                  onChange={(e) => setPurchaseSupplierName(e.target.value)}
                  placeholder="اسم المورد أو الشركة"
                  className="h-9 text-xs rounded-xl"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold">تاريخ الفاتورة</Label>
                <Input
                  type="date"
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  className="h-9 text-xs rounded-xl font-mono"
                  dir="ltr"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold">حالة الدفع</Label>
                <select
                  value={purchasePaymentStatus}
                  onChange={(e) => setPurchasePaymentStatus(e.target.value as any)}
                  className="w-full h-9 rounded-xl border bg-background px-2.5 text-xs font-bold"
                >
                  <option value="paid">مدفوعة بالكامل (تسجل مصروفًا نقديًا)</option>
                  <option value="partial">دفعة جزئية</option>
                  <option value="on_credit">على الحساب / آجل (لا يسجل نقديًا)</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold">طريقة الدفع</Label>
                <select
                  value={purchasePaymentMethod}
                  onChange={(e) => setPurchasePaymentMethod(e.target.value as PaymentMethodType)}
                  className="w-full h-9 rounded-xl border bg-background px-2.5 text-xs font-bold"
                >
                  {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
            </div>

            {purchasePaymentStatus === 'partial' && (
              <div className="space-y-1">
                <Label className="text-xs font-bold">المبلغ المدفوع فعليًا الآن (ج.م)</Label>
                <Input
                  type="number"
                  min="0"
                  max={purchaseTotal}
                  value={purchasePaidAmount}
                  onChange={(e) => setPurchasePaidAmount(e.target.value)}
                  className="h-9 text-xs font-mono max-w-xs"
                />
              </div>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-border">
              <div className="text-xs font-bold">
                إجمالي الفاتورة: <span className="text-base font-black text-primary font-mono">{purchaseTotal.toLocaleString('ar-EG')} ج.م</span>
              </div>
              <Button
                type="submit"
                disabled={submittingPurchase || purchaseLines.length === 0}
                className="h-10 px-6 text-xs font-black yalla-gradient-btn text-white rounded-xl"
              >
                <CheckCircle2 className="w-4 h-4 ml-1.5" />
                {submittingPurchase ? 'جاري التسجيل...' : 'تأكيد الاستلام وحفظ الفاتورة'}
              </Button>
            </div>
          </form>

          {/* Recent Purchases */}
          <div className="lg:col-span-5 yalla-card p-5 border border-border space-y-3">
            <h3 className="text-sm font-black">أحدث فواتير المشتريات</h3>
            <div className="space-y-2.5 max-h-[460px] overflow-y-auto">
              {purchases.map((p) => (
                <div key={p.id} className="rounded-xl border border-border p-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between font-bold">
                    <span>{p.invoiceNumber} • {p.supplierName || 'مورد عام'}</span>
                    <Badge variant={p.status === 'returned' ? 'destructive' : 'outline'}>
                      {p.status === 'returned' ? 'مرتجع / ملغى' : p.paymentStatus === 'paid' ? 'مدفوعة' : p.paymentStatus === 'on_credit' ? 'آجل' : 'جزئي'}
                    </Badge>
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    الإجمالي: <strong className="font-mono">{p.totalAmount} ج.م</strong> • المدفوع: <strong className="font-mono">{p.paidAmount} ج.م</strong>
                    {(Number(p.dueAmount) > 0) && (
                      <> • المتبقي: <strong className="font-mono text-amber-600">{p.dueAmount} ج.م</strong></>
                    )}
                  </div>
                  {p.status === 'completed' && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {Number(p.dueAmount ?? (Number(p.totalAmount) - Number(p.paidAmount || 0))) > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            const due = Number(p.dueAmount ?? Math.max(0, Number(p.totalAmount) - Number(p.paidAmount || 0)))
                            setPayingPurchase(p)
                            setPayAmount(String(due))
                            setPayDate(todayYmd)
                            setPayMethod(p.paymentMethod || 'cash')
                            setPayNotes('')
                          }}
                          className="h-7 px-2 text-[11px] text-emerald-700 border-emerald-300"
                        >
                          سداد دفعة للمورد
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => handleReversePurchase(p.id)}
                        className="h-7 px-2 text-[11px] text-rose-600 gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>إلغاء / مرتجع بحركة عكسية</span>
                      </Button>
                    </div>
                  )}
                </div>
              ))}
              {purchases.length === 0 && <p className="text-xs text-muted-foreground text-center py-8">لا توجد فواتير مشتريات بعد.</p>}
            </div>
          </div>
        </div>
      )}

      {subTab === 'movements' && (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-xs">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 border-b border-border text-muted-foreground font-bold">
              <tr>
                <th className="py-3 px-4 text-right">الصنف</th>
                <th className="py-3 px-4 text-right">نوع الحركة</th>
                <th className="py-3 px-4 text-right">التغير</th>
                <th className="py-3 px-4 text-right">الرصيد قبل / بعد</th>
                <th className="py-3 px-4 text-right">التكلفة</th>
                <th className="py-3 px-4 text-right">التاريخ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {movements.map((m) => (
                <tr key={m.id}>
                  <td className="py-3 px-4 font-bold">{m.itemName}</td>
                  <td className="py-3 px-4">
                    <Badge variant="outline" className="text-[10px]">
                      {m.type === 'purchase_in' ? 'وارد مشتريات' : m.type === 'lab_consume' ? 'صرف معمل' : m.type === 'purchase_return' ? 'مرتجع شراء' : 'تسوية'}
                    </Badge>
                  </td>
                  <td className={`py-3 px-4 font-mono font-bold ${m.quantityDelta >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                  </td>
                  <td className="py-3 px-4 font-mono text-muted-foreground">{m.previousQty} → {m.newQty}</td>
                  <td className="py-3 px-4 font-mono">{m.totalCost} ج.م</td>
                  <td className="py-3 px-4 font-mono text-[11px]">{new Date(m.createdAt).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'suppliers' && (
        <div className="grid md:grid-cols-12 gap-6">
          <form onSubmit={handleAddSupplier} className="md:col-span-4 yalla-card p-5 border border-border space-y-3 h-fit">
            <h3 className="text-sm font-black">إضافة مورد جديد</h3>
            <Input value={supplierName} onChange={(e) => setSupplierName(e.target.value)} placeholder="اسم المورد أو الشركة *" required className="h-9 text-xs rounded-xl" />
            <Input value={supplierPhone} onChange={(e) => setSupplierPhone(e.target.value)} placeholder="رقم الهاتف" className="h-9 text-xs rounded-xl font-mono" dir="ltr" />
            <Button type="submit" disabled={savingSupplier} className="w-full h-9 text-xs font-bold yalla-gradient-btn text-white rounded-xl">
              حفظ المورد
            </Button>
          </form>
          <div className="md:col-span-8 yalla-card p-5 border border-border space-y-2">
            <h3 className="text-sm font-black mb-3">قائمة الموردين</h3>
            {suppliers.map((s) => (
              <div key={s.id} className="flex items-center justify-between rounded-xl border border-border p-3 text-xs">
                <span className="font-bold">{s.name}</span>
                <span className="font-mono text-muted-foreground">{s.phone || '—'}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'alerts' && (
        <div className="space-y-2.5">
          {alerts.map((al, i) => (
            <div
              key={i}
              className={`rounded-xl border p-4 text-xs font-bold flex items-center gap-2.5 ${
                al.severity === 'critical' ? 'border-rose-300 bg-rose-50 text-rose-800' : 'border-amber-300 bg-amber-50 text-amber-800'
              }`}
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{al.messageAr}</span>
            </div>
          ))}
          {alerts.length === 0 && (
            <div className="yalla-card p-8 text-center text-xs text-muted-foreground">لا توجد تنبيهات مخزون أو صلاحية حاليًا.</div>
          )}
        </div>
      )}

      {/* Item Drawer */}
      {itemDrawerOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div onClick={() => setItemDrawerOpen(false)} className="flex-1 bg-black/50" />
          <div className="w-full max-w-md bg-card border-s border-border shadow-2xl flex flex-col h-full">
            <div className="p-5 border-b border-border flex items-center justify-between">
              <h3 className="font-black text-sm">{editingItem ? 'تعديل صنف' : 'إضافة صنف مخزون جديد'}</h3>
              <Button type="button" size="icon" variant="ghost" onClick={() => setItemDrawerOpen(false)}><X className="w-4 h-4" /></Button>
            </div>
            <form onSubmit={handleSaveItem} className="flex-1 overflow-y-auto p-5 space-y-3">
              <div><Label className="text-xs font-bold">اسم الصنف *</Label><Input required value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} className="h-9 text-xs mt-1" /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><Label className="text-xs font-bold">التصنيف</Label><Input value={itemForm.category} onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })} className="h-9 text-xs mt-1" /></div>
                <div>
                  <Label className="text-xs font-bold">الوحدة</Label>
                  <select value={itemForm.unit} onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value as InventoryUnit })} className="w-full h-9 rounded-lg border bg-background px-2 text-xs mt-1">
                    {Object.entries(INVENTORY_UNIT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div><Label className="text-xs font-bold">الكمية</Label><Input type="number" value={itemForm.quantity} onChange={(e) => setItemForm({ ...itemForm, quantity: e.target.value })} className="h-9 text-xs mt-1 font-mono" /></div>
                <div><Label className="text-xs font-bold">الحد الأدنى</Label><Input type="number" value={itemForm.minQuantity} onChange={(e) => setItemForm({ ...itemForm, minQuantity: e.target.value })} className="h-9 text-xs mt-1 font-mono" /></div>
                <div><Label className="text-xs font-bold">سعر الشراء</Label><Input type="number" value={itemForm.lastPurchasePrice} onChange={(e) => setItemForm({ ...itemForm, lastPurchasePrice: e.target.value })} className="h-9 text-xs mt-1 font-mono" /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><Label className="text-xs font-bold">تاريخ الصلاحية</Label><Input type="date" value={itemForm.expiryDate} onChange={(e) => setItemForm({ ...itemForm, expiryDate: e.target.value })} className="h-9 text-xs mt-1 font-mono" dir="ltr" /></div>
                <div><Label className="text-xs font-bold">رقم التشغيلة</Label><Input value={itemForm.batchNumber} onChange={(e) => setItemForm({ ...itemForm, batchNumber: e.target.value })} className="h-9 text-xs mt-1 font-mono" /></div>
              </div>
              <Button type="submit" disabled={savingItem} className="w-full h-10 text-xs font-black yalla-gradient-btn text-white rounded-xl mt-4">
                {savingItem ? 'جاري الحفظ...' : 'حفظ الصنف'}
              </Button>
            </form>
          </div>
        </div>
      )}

      {/* Supplier Subsequent Payment Modal */}
      {payingPurchase && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleRecordPurchasePayment} className="bg-card rounded-2xl border border-border max-w-md w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b pb-3">
              <h4 className="font-black text-sm">سداد دفعة فاتورة {payingPurchase.invoiceNumber}</h4>
              <Button type="button" size="icon" variant="ghost" onClick={() => setPayingPurchase(null)}>
                <X className="w-4 h-4" />
              </Button>
            </div>
            <div className="text-xs text-muted-foreground">
              المورد: <strong className="text-foreground">{payingPurchase.supplierName || 'مورد عام'}</strong> • المتبقي:{' '}
              <strong className="text-amber-600 font-mono">
                {Number(payingPurchase.dueAmount ?? Math.max(0, Number(payingPurchase.totalAmount) - Number(payingPurchase.paidAmount || 0))).toLocaleString('ar-EG')} ج.م
              </strong>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-bold">مبلغ الدفعة (ج.م)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={Number(payingPurchase.dueAmount ?? Number(payingPurchase.totalAmount) - Number(payingPurchase.paidAmount || 0))}
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="h-9 text-xs font-mono"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold">تاريخ السداد</Label>
                <Input
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="h-9 text-xs font-mono"
                  dir="ltr"
                  required
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold">طريقة السداد</Label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as PaymentMethodType)}
                className="w-full h-9 rounded-xl border bg-background px-2.5 text-xs font-bold"
              >
                {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold">ملاحظات (اختياري)</Label>
              <Input value={payNotes} onChange={(e) => setPayNotes(e.target.value)} className="h-9 text-xs" placeholder="رقم تحويل أو إيصال..." />
            </div>
            <div className="flex gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setPayingPurchase(null)} className="flex-1 h-9 text-xs">
                إلغاء
              </Button>
              <Button type="submit" disabled={submittingPayment} className="flex-1 h-9 text-xs font-black yalla-gradient-btn text-white">
                {submittingPayment ? 'جاري التسجيل...' : 'تأكيد السداد'}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
