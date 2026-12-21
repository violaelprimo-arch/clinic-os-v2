'use client'

import { useCanViewMoney } from '@/lib/use-can-view-money'
import React, { use, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { Package, Plus, ShoppingCart, ArrowLeftRight, Users, AlertTriangle, Search, CheckCircle2, X, RotateCcw, Sparkles, Trash2, Stethoscope, FlaskConical, Wallet } from 'lucide-react'
import { motion } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import { AnimatedNumber } from '@/components/common/AnimatedNumber'
import {
  INVENTORY_UNIT_LABELS,
  INVENTORY_UNIT_LABELS_EN,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHOD_LABELS_EN,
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
import { useLanguage } from '@/context/LanguageContext'
import { serverMessage } from '@/lib/utils'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { Modal, ModalHeader, LatchedModal } from '@/components/ui/modal'
import { loadClinicProfile } from '@/lib/clinic-profile-client'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'
import type { InventoryStockScope } from '@/lib/clinic-erp'

export default function InventoryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const canViewMoney = useCanViewMoney(slug)
  const { isRtl, dir } = useLanguage()
  const currency = isRtl ? 'ج.م' : 'EGP'
  const numLocale = isRtl ? 'ar-EG' : 'en-US'
  const unitLabels: Record<string, string> = isRtl ? INVENTORY_UNIT_LABELS : INVENTORY_UNIT_LABELS_EN
  const paymentLabels: Record<string, string> = isRtl ? PAYMENT_METHOD_LABELS : PAYMENT_METHOD_LABELS_EN
  const [subTab, setSubTab] = useState<'overview' | 'items' | 'purchase' | 'movements' | 'suppliers' | 'alerts'>('overview')
  const [loading, setLoading] = useState(true)
  const [forbidden, setForbidden] = useState(false)
  // The clinic and the lab keep separate stock books; the doctor switches between them here.
  const searchParams = useSearchParams()
  const [scope, setScope] = useState<InventoryStockScope>(() => (searchParams.get('scope') === 'lab' ? 'lab' : 'clinic'))
  const [labEnabled, setLabEnabled] = useState(false)
  const [scopeCounts, setScopeCounts] = useState<{ clinic: number; lab: number }>({ clinic: 0, lab: 0 })
  const isLabScope = scope === 'lab'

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
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/inventory?scope=${scope}`, {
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
        if (data.counts) setScopeCounts(data.counts)
        setItems(data.items || [])
        setMovements(data.movements || [])
        setPurchases(data.purchases || [])
        setSuppliers(data.suppliers || [])
        setAlerts(data.alerts || [])
      }
    } catch {
      toast.error((isRtl ? 'تعذر تحميل بيانات المخزون' : 'Could not load inventory data'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    loadClinicProfile(slug)
      .then((profile) => {
        if (!cancelled) setLabEnabled(isClinicFeatureEnabled(profile, 'lab'))
      })
      .catch(() => null)
    return () => { cancelled = true }
  }, [slug])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    if (scope === 'lab') url.searchParams.set('scope', 'lab')
    else url.searchParams.delete('scope')
    window.history.replaceState(window.history.state, '', url.toString())
  }, [scope])

  useEffect(() => {
    let cancelled = false
    fetch(`/api/clinic/${encodeURIComponent(slug)}/inventory?scope=${scope}`, {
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
          if (data.counts) setScopeCounts(data.counts)
          setItems(data.items || [])
          setMovements(data.movements || [])
          setPurchases(data.purchases || [])
          setSuppliers(data.suppliers || [])
          setAlerts(data.alerts || [])
        }
      })
      .catch(() => {
        if (!cancelled) toast.error((isRtl ? 'تعذر تحميل بيانات المخزون' : 'Could not load inventory data'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [slug, scope])

  // A purchase draft belongs to one stock book; switching books starts a new one.
  const changeScope = (next: InventoryStockScope) => {
    if (next === scope) return
    setLoading(true)
    setPurchaseLines([])
    setAutoQuery('')
    setItemSearch('')
    setScope(next)
  }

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
    toast.success(isRtl ? `تمت إضافة «${item.name}» مع اقتراح آخر سعر شراء (${item.lastPurchasePrice} ج.م)` : `Added “${item.name}” with last purchase price suggested (${item.lastPurchasePrice} EGP)`)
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
          stockScope: scope,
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
        toast.error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر حفظ فاتورة المشتريات' : 'Could not save the purchase invoice'))
        return
      }
      toast.success(
        data.deduplicated
          ? (isRtl ? 'تم تسجيل الفاتورة مسبقًا — تم منع التكرار' : 'This invoice was already recorded. Duplicate prevented.')
          : (isRtl ? 'تم تسجيل المشتريات وتحديث المخزون والحسابات بنجاح' : 'Purchase recorded; stock and accounts updated'),
      )
      setPurchaseLines([])
      setPurchaseNotes('')
      setPurchasePaidAmount('')
      setPurchaseIdemKey(`pur_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`)
      notifyErpUpdated('purchase_created')
      void loadInventory()
    } catch {
      toast.error((isRtl ? 'حدث خطأ أثناء حفظ المشتريات' : 'An error occurred while saving the purchase'))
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
          stockScope: scope,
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
        toast.error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر حفظ الصنف' : 'Could not save the item'))
        return
      }
      toast.success(editingItem ? (isRtl ? 'تم تحديث الصنف بنجاح' : 'Item updated successfully') : (isRtl ? 'تمت إضافة الصنف للمخزون' : 'Item added to inventory'))
      setItemDrawerOpen(false)
      void loadInventory()
    } catch {
      toast.error((isRtl ? 'حدث خطأ أثناء الحفظ' : 'An error occurred while saving'))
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
        toast.success((isRtl ? 'تمت إضافة المورد بنجاح' : 'Supplier added successfully'))
        setSupplierName('')
        setSupplierPhone('')
        void loadInventory()
      }
    } finally {
      setSavingSupplier(false)
    }
  }

  const handleReversePurchase = async (purchaseId: string) => {
    if (!(await confirmDialog({ title: (isRtl ? 'هل تريد إلغاء / إرجاع فاتورة المشتريات عبر حركة عكسية موثقة؟' : 'Cancel / return this purchase invoice with a documented reversal entry?'), tone: 'danger', confirmLabel: isRtl ? 'أيوه، كمّل' : 'Yes, continue' }))) return
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/inventory`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'reverse_purchase', purchaseId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر عكس الفاتورة' : 'Could not reverse the invoice'))
        return
      }
      toast.success((isRtl ? 'تمت الحركة العكسية وإلغاء الأثر المالي بنجاح' : 'Reversal completed and financial impact cancelled'))
      notifyErpUpdated('purchase_reversed')
      void loadInventory()
    } catch {
      toast.error((isRtl ? 'حدث خطأ أثناء تنفيذ الحركة العكسية' : 'An error occurred during the reversal'))
    }
  }

  const handleRecordPurchasePayment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!payingPurchase || submittingPayment) return
    const numAmt = Number(payAmount)
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      toast.error((isRtl ? 'يرجى إدخال مبلغ سداد صحيح أكبر من صفر' : 'Please enter a valid payment amount greater than zero'))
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
        toast.error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر تسجيل دفعة المورد' : 'Could not record the supplier payment'))
        return
      }
      toast.success((isRtl ? 'تم تسجيل دفعة السداد للمورد وتحديث المصروفات بنجاح' : 'Supplier payment recorded and expenses updated'))
      setPayingPurchase(null)
      notifyErpUpdated('purchase_payment')
      void loadInventory()
    } catch {
      toast.error((isRtl ? 'حدث خطأ أثناء تسجيل الدفعة' : 'An error occurred while recording the payment'))
    } finally {
      setSubmittingPayment(false)
    }
  }

  if (forbidden) {
    return (
      <div className="p-8 max-w-2xl mx-auto text-center" dir={dir}>
        <div className="yalla-card p-8 border border-border space-y-3">
          <Package className="w-10 h-10 text-muted-foreground mx-auto" />
          <h1 className="text-lg font-black">{isRtl ? 'قسم المخزون والمشتريات غير مفعل' : 'Inventory & Purchasing is not enabled'}</h1>
          <p className="text-xs text-muted-foreground">{isRtl ? 'يمكن لمالك المنصة تفعيل نظام المخزون والمشتريات لهذه العيادة من لوحة المالك.' : 'The platform owner can enable Inventory & Purchasing for this clinic from the owner dashboard.'}</p>
        </div>
      </div>
    )
  }

  const totalInventoryValue = items.reduce((acc, i) => acc + (Number(i.quantity) || 0) * (Number(i.lastPurchasePrice) || 0), 0)
  const filteredItems = items.filter((i) => !itemSearch.trim() || i.name.toLowerCase().includes(itemSearch.toLowerCase()) || i.internalCode.toLowerCase().includes(itemSearch.toLowerCase()))

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-7xl mx-auto" dir={dir}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className={`w-11 h-11 rounded-2xl flex items-center justify-center shadow-md text-white shrink-0 transition-colors ${
              isLabScope ? 'bg-[#0D9488] shadow-[#0D9488]/25' : 'bg-[#087CF4] shadow-[#087BFF]/25'
            }`}
          >
            {isLabScope ? <FlaskConical className="w-5 h-5" /> : <Package className="w-5 h-5" />}
          </div>
          <div>
            <h1 className="text-2xl font-black text-foreground">
              {isLabScope
                ? (isRtl ? 'مخزون المعمل والأشعة' : 'Lab & Radiology Stock')
                : (isRtl ? 'مخزون العيادة والمشتريات' : 'Clinic Stock & Purchasing')}
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              {isLabScope
                ? (isRtl ? 'محاليل وأنابيب وأفلام المعمل. مشترياته بتتسجل كمصروف على المعمل في الحسابات.' : 'Lab reagents, tubes and films. Purchases are booked as lab expenses.')
                : (isRtl ? 'مستلزمات العيادة، المشتريات، حركات المخزون وتنبيهات النقص والصلاحية.' : 'Clinic supplies, purchases, stock movements and low-stock / expiry alerts.')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setSubTab('purchase')}
            className="h-9 text-xs font-bold rounded-xl gap-1.5"
          >
            <ShoppingCart className="w-4 h-4 text-emerald-600" />
            <span>{isRtl ? 'إضافة مشتريات' : 'Add Purchase'}</span>
          </Button>
          <Button
            type="button"
            onClick={() => {
              setEditingItem(null)
              setItemForm({
                name: '', category: isLabScope ? 'مستلزمات معمل' : 'مستلزمات طبية', unit: 'box', quantity: '0',
                minQuantity: '5', lastPurchasePrice: '0', supplierName: '', expiryDate: '', batchNumber: '', notes: '',
              })
              setItemDrawerOpen(true)
            }}
            className="h-9 text-xs font-black rounded-xl yalla-gradient-btn text-white gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>{isRtl ? 'صنف جديد' : 'New Item'}</span>
          </Button>
        </div>
      </div>

      {(labEnabled || scopeCounts.lab > 0) && (
        <div data-tour="inv-book" className="inline-flex items-center gap-1 rounded-2xl border border-border bg-card p-1 shadow-xs" role="tablist" aria-label={isRtl ? 'نوع المخزون' : 'Stock book'}>
          {([
            { id: 'clinic', label: isRtl ? 'مخزون العيادة' : 'Clinic stock', icon: Stethoscope, count: scopeCounts.clinic, tone: 'bg-[#087CF4]' },
            { id: 'lab', label: isRtl ? 'مخزون المعمل' : 'Lab stock', icon: FlaskConical, count: scopeCounts.lab, tone: 'bg-[#0D9488]' },
          ] as const).map((opt) => {
            const active = scope === opt.id
            const Icon = opt.icon
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => changeScope(opt.id)}
                className="relative flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black cursor-pointer"
              >
                {active && (
                  <motion.span
                    layoutId="inventory-scope-pill"
                    className={`absolute inset-0 rounded-xl ${opt.tone} shadow-sm`}
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  />
                )}
                <span className={`relative flex items-center gap-1.5 ${active ? 'text-white' : 'text-muted-foreground'}`}>
                  <Icon className="w-3.5 h-3.5" />
                  <span>{opt.label}</span>
                  <span className={`rounded-full px-1.5 text-[0.625rem] font-mono ${active ? 'bg-white/20' : 'bg-muted'}`}>{opt.count}</span>
                </span>
              </button>
            )
          })}
        </div>
      )}

      {/* 6 Sub-tabs */}
      <div data-tour="inv-tabs" className="flex flex-wrap gap-1.5 rounded-2xl bg-muted/50 p-1.5 border border-border">
        {[
          { id: 'overview', label: (isRtl ? 'نظرة عامة' : 'Overview'), icon: Package },
          { id: 'items', label: (isRtl ? 'الأصناف والمستلزمات' : 'Items & Supplies'), icon: Package },
          { id: 'purchase', label: (isRtl ? 'إضافة مشتريات' : 'Add Purchase'), icon: ShoppingCart },
          { id: 'movements', label: (isRtl ? 'حركات المخزون' : 'Stock Movements'), icon: ArrowLeftRight },
          { id: 'suppliers', label: (isRtl ? 'الموردين' : 'Suppliers'), icon: Users },
          { id: 'alerts', label: isRtl ? `التنبيهات والتقارير (${alerts.length})` : `Alerts & Reports (${alerts.length})`, icon: AlertTriangle },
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
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: isRtl ? 'الأصناف المسجلة' : 'Registered items', value: items.length, icon: Package, tone: 'text-[#087CF4] bg-[#087CF4]/10', money: false },
              { label: isRtl ? 'القيمة التقديرية للمخزون' : 'Estimated stock value', value: totalInventoryValue, icon: Wallet, tone: 'text-emerald-600 bg-emerald-500/10', money: true },
              { label: isRtl ? 'فواتير المشتريات' : 'Purchase invoices', value: purchases.length, icon: ShoppingCart, tone: 'text-violet-600 bg-violet-500/10', money: false },
              { label: isRtl ? 'تنبيهات نشطة' : 'Active alerts', value: alerts.length, icon: AlertTriangle, tone: alerts.length ? 'text-rose-600 bg-rose-500/10' : 'text-muted-foreground bg-muted', money: false },
            ].map((kpi, i) => {
              const Icon = kpi.icon
              return (
                <motion.div
                  key={kpi.label}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.25, delay: i * 0.04 }}
                  className="yalla-card p-4 border border-border flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <span className="text-[0.6875rem] font-bold text-muted-foreground block">{kpi.label}</span>
                    <span className="text-2xl font-black text-foreground mt-1 block font-mono">
                      {kpi.money && !canViewMoney ? '—' : <AnimatedNumber value={kpi.value} suffix={kpi.money ? ` ${currency}` : ''} />}
                    </span>
                  </div>
                  <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${kpi.tone}`}>
                    <Icon className="w-4 h-4" />
                  </span>
                </motion.div>
              )
            })}
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            <div className="yalla-card p-4 border border-border space-y-3">
              <h3 className="text-xs font-black flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                {isRtl ? 'محتاج يتطلب قريب' : 'Needs reordering soon'}
              </h3>
              {items.filter((i) => Number(i.quantity) <= Number(i.minQuantity)).length === 0 ? (
                <p className="text-xs text-muted-foreground py-4 text-center">{isRtl ? 'كل الأصناف فوق حد الطلب.' : 'Every item is above its reorder level.'}</p>
              ) : (
                <div className="space-y-2">
                  {items
                    .filter((i) => Number(i.quantity) <= Number(i.minQuantity))
                    .slice(0, 6)
                    .map((i) => {
                      const pct = Math.max(4, Math.min(100, (Number(i.quantity) / Math.max(1, Number(i.minQuantity) * 2)) * 100))
                      return (
                        <div key={i.id} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold truncate">{i.name}</span>
                            <span className="font-mono text-muted-foreground">
                              {i.quantity} / {i.minQuantity} {unitLabels[i.unit] || i.unit}
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                            <motion.div
                              initial={{ width: 0 }}
                              animate={{ width: `${pct}%` }}
                              transition={{ duration: 0.5 }}
                              className={`h-full rounded-full ${Number(i.quantity) <= 0 ? 'bg-rose-600' : 'bg-amber-500'}`}
                            />
                          </div>
                        </div>
                      )
                    })}
                </div>
              )}
            </div>
            <div className="yalla-card p-4 border border-border space-y-3">
              <h3 className="text-xs font-black flex items-center gap-1.5">
                <ArrowLeftRight className="w-3.5 h-3.5 text-primary" />
                {isRtl ? 'آخر حركات المخزون' : 'Latest stock movements'}
              </h3>
              {movements.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4 text-center">{isRtl ? 'مفيش حركات لسه.' : 'No movements yet.'}</p>
              ) : (
                <div className="divide-y divide-border">
                  {movements.slice(0, 6).map((m) => (
                    <div key={m.id} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                      <span className="font-bold truncate">{m.itemName}</span>
                      <span className={`font-mono font-black ${m.quantityDelta >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {m.quantityDelta > 0 ? '+' : ''}{m.quantityDelta}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'items' && (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              value={itemSearch}
              onChange={(e) => setItemSearch(e.target.value)}
              placeholder={(isRtl ? 'بحث باسم الصنف أو الكود الداخلي...' : 'Search by item name or internal code...')}
              className="ps-9 h-9 text-xs rounded-xl"
            />
          </div>

          <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-xs">
            <table className="w-full text-xs">
              <thead className="bg-muted/50 border-b border-border text-muted-foreground font-bold">
                <tr>
                  <th className="py-3 px-4 text-start">{isRtl ? 'الكود' : 'Code'}</th>
                  <th className="py-3 px-4 text-start">{isRtl ? 'اسم الصنف' : 'Item Name'}</th>
                  <th className="py-3 px-4 text-start">{isRtl ? 'التصنيف' : 'Category'}</th>
                  <th className="py-3 px-4 text-start">{isRtl ? 'الرصيد الحالي' : 'Current Stock'}</th>
                  <th className="py-3 px-4 text-start">{isRtl ? 'آخر سعر شراء' : 'Last Purchase Price'}</th>
                  <th className="py-3 px-4 text-start">{isRtl ? 'الصلاحية' : 'Expiry'}</th>
                  <th className="py-3 px-4 text-center">{isRtl ? 'إجراء' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredItems.map((item) => (
                  <tr key={item.id} className="hover:bg-muted/30">
                    <td className="py-3 px-4 font-mono text-[0.6875rem]">{item.internalCode}</td>
                    <td className="py-3 px-4 font-bold">{item.name}</td>
                    <td className="py-3 px-4 text-muted-foreground">{item.category}</td>
                    <td className="py-3 px-4 min-w-[140px]">
                      <div className="space-y-1">
                        <Badge className={item.quantity <= item.minQuantity ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'}>
                          {item.quantity} {unitLabels[item.unit] || item.unit}
                        </Badge>
                        <div className="h-1 w-24 rounded-full bg-muted overflow-hidden" aria-hidden>
                          <div
                            className={`h-full rounded-full ${item.quantity <= item.minQuantity ? 'bg-rose-500' : 'bg-emerald-500'}`}
                            style={{ width: `${Math.max(4, Math.min(100, (Number(item.quantity) / Math.max(1, Number(item.minQuantity) * 3)) * 100))}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono">{canViewMoney ? `${item.lastPurchasePrice} ${currency}` : '—'}</td>
                    <td className="py-3 px-4 font-mono text-[0.6875rem]">{item.expiryDate || '—'}</td>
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
                        className="h-7 px-2.5 text-[0.6875rem]"
                      >
                        {isRtl ? 'تعديل' : 'Edit'}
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
              <span>{isRtl ? 'تسجيل فاتورة مشتريات جديدة (مع الإكمال التلقائي الذكي)' : 'Record a New Purchase Invoice (Smart Autocomplete)'}</span>
            </h3>

            {/* Deterministic Auto Complete Box (No AI) */}
            <div className="relative space-y-1.5">
              <Label className="text-xs font-bold flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                <span>{isRtl ? 'ابحث عن صنف مسجل سابقًا أو اكتب اسم صنف جديد:' : 'Search for an existing item or type a new item name:'}</span>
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
                placeholder={(isRtl ? 'ابدأ بكتابة أول حرف (مثل: قفازات، أنابيب، شاش...)' : 'Start typing (e.g. gloves, tubes, gauze...)')}
                className="h-10 text-xs rounded-xl"
              />
              {showAutoDropdown && (autoQuery.trim() || suggestions.length > 0) && (
                <div className="absolute z-30 left-0 right-0 mt-1 rounded-xl border border-border bg-card shadow-xl max-h-64 overflow-y-auto">
                  {suggestions.map((sug, idx) => (
                    <button
                      key={sug.id}
                      type="button"
                      onClick={() => handleSelectSuggestion(sug)}
                      className={`w-full text-start px-3.5 py-2.5 text-xs flex items-center justify-between border-b border-border/50 last:border-0 cursor-pointer ${
                        idx === autoHighlightIdx ? 'bg-primary/10 text-primary' : 'hover:bg-muted/50'
                      }`}
                    >
                      <div>
                        <div className="font-bold">{sug.name}</div>
                        <div className="text-[0.625rem] text-muted-foreground">
                          {sug.category} • {unitLabels[sug.unit] || sug.unit}
                          {sug.supplierName ? ` • ${sug.supplierName}` : ''}
                        </div>
                      </div>
                      <Badge variant="outline" className="font-mono text-[0.625rem]">
                        {isRtl ? 'آخر سعر:' : 'Last price:'} {sug.lastPurchasePrice} {currency}
                      </Badge>
                    </button>
                  ))}
                  {autoQuery.trim() && (
                    <button
                      type="button"
                      onClick={handleAddInlineNewItemLine}
                      className="w-full text-start px-3.5 py-2.5 text-xs font-bold text-emerald-700 bg-emerald-50/70 hover:bg-emerald-100 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isRtl ? `إضافة صنف جديد باسم «${autoQuery.trim()}» دون مغادرة النموذج` : `Add new item “${autoQuery.trim()}” without leaving the form`}</span>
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
                    <Label className="text-[0.625rem] text-muted-foreground">{isRtl ? 'الصنف' : 'Item'}</Label>
                    <div className="font-bold text-xs">{line.itemName}</div>
                  </div>
                  <div className="sm:col-span-2">
                    <Label className="text-[0.625rem] text-muted-foreground">{isRtl ? 'الوحدة' : 'Unit'}</Label>
                    <select
                      value={line.unit}
                      onChange={(e) => {
                        const next = [...purchaseLines]
                        next[idx].unit = e.target.value as InventoryUnit
                        setPurchaseLines(next)
                      }}
                      className="w-full h-8 rounded-lg border bg-background px-2 text-xs"
                    >
                      {Object.entries(unitLabels).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <Label className="text-[0.625rem] text-muted-foreground">{isRtl ? 'الكمية' : 'Quantity'}</Label>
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
                    <Label className="text-[0.625rem] text-muted-foreground">{isRtl ? 'سعر الوحدة الحالي' : 'Current Unit Price'}</Label>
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
                <Label className="text-xs font-bold">{isRtl ? 'المورد' : 'Supplier'}</Label>
                <Input
                  value={purchaseSupplierName}
                  onChange={(e) => setPurchaseSupplierName(e.target.value)}
                  placeholder={(isRtl ? 'اسم المورد أو الشركة' : 'Supplier or company name')}
                  className="h-9 text-xs rounded-xl"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold">{isRtl ? 'تاريخ الفاتورة' : 'Invoice Date'}</Label>
                <Input
                  type="date"
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  className="h-9 text-xs rounded-xl font-mono"
                  dir="ltr"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold">{isRtl ? 'حالة الدفع' : 'Payment Status'}</Label>
                <select
                  value={purchasePaymentStatus}
                  onChange={(e) => setPurchasePaymentStatus(e.target.value as any)}
                  className="w-full h-9 rounded-xl border bg-background px-2.5 text-xs font-bold"
                >
                  <option value="paid">{isRtl ? 'مدفوعة بالكامل (تسجل مصروفًا نقديًا)' : 'Paid in full (recorded as cash expense)'}</option>
                  <option value="partial">{isRtl ? 'دفعة جزئية' : 'Partial payment'}</option>
                  <option value="on_credit">{isRtl ? 'على الحساب / آجل (لا يسجل نقديًا)' : 'On credit (not recorded as cash)'}</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold">{isRtl ? 'طريقة الدفع' : 'Payment Method'}</Label>
                <select
                  value={purchasePaymentMethod}
                  onChange={(e) => setPurchasePaymentMethod(e.target.value as PaymentMethodType)}
                  className="w-full h-9 rounded-xl border bg-background px-2.5 text-xs font-bold"
                >
                  {Object.entries(paymentLabels).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
            </div>

            {purchasePaymentStatus === 'partial' && (
              <div className="space-y-1">
                <Label className="text-xs font-bold">{isRtl ? 'المبلغ المدفوع فعليًا الآن (ج.م)' : 'Amount paid now (EGP)'}</Label>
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
                {isRtl ? 'إجمالي الفاتورة:' : 'Invoice total:'} <span className="text-base font-black text-primary font-mono">{purchaseTotal.toLocaleString(numLocale)} {currency}</span>
              </div>
              <Button
                type="submit"
                disabled={submittingPurchase || purchaseLines.length === 0}
                className="h-10 px-6 text-xs font-black yalla-gradient-btn text-white rounded-xl"
              >
                <CheckCircle2 className="w-4 h-4 me-1.5" />
                {submittingPurchase ? (isRtl ? 'جاري التسجيل...' : 'Saving...') : (isRtl ? 'تأكيد الاستلام وحفظ الفاتورة' : 'Confirm Receipt & Save Invoice')}
              </Button>
            </div>
          </form>

          {/* Recent Purchases */}
          <div className="lg:col-span-5 yalla-card p-5 border border-border space-y-3">
            <h3 className="text-sm font-black">{isRtl ? 'أحدث فواتير المشتريات' : 'Latest Purchase Invoices'}</h3>
            <div className="space-y-2.5 max-h-[460px] overflow-y-auto">
              {purchases.map((p) => (
                <div key={p.id} className="rounded-xl border border-border p-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between font-bold">
                    <span>{p.invoiceNumber} • {p.supplierName || (isRtl ? 'مورد عام' : 'General supplier')}</span>
                    <Badge variant={p.status === 'returned' ? 'destructive' : 'outline'}>
                      {p.status === 'returned' ? (isRtl ? 'مرتجع / ملغى' : 'Returned / Cancelled') : p.paymentStatus === 'paid' ? (isRtl ? 'مدفوعة' : 'Paid') : p.paymentStatus === 'on_credit' ? (isRtl ? 'آجل' : 'On credit') : (isRtl ? 'جزئي' : 'Partial')}
                    </Badge>
                  </div>
                  {canViewMoney && <div className="text-[0.6875rem] text-muted-foreground">
                    {isRtl ? 'الإجمالي:' : 'Total:'} <strong className="font-mono">{p.totalAmount} {currency}</strong> • {isRtl ? 'المدفوع:' : 'Paid:'} <strong className="font-mono">{p.paidAmount} {currency}</strong>
                    {(Number(p.dueAmount) > 0) && (
                      <> • {isRtl ? 'المتبقي:' : 'Remaining:'} <strong className="font-mono text-amber-600">{p.dueAmount} {currency}</strong></>
                    )}
                  </div>}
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
                          className="h-7 px-2 text-[0.6875rem] text-emerald-700 border-emerald-300"
                        >
                          {isRtl ? 'سداد دفعة للمورد' : 'Pay Supplier'}
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => handleReversePurchase(p.id)}
                        className="h-7 px-2 text-[0.6875rem] text-rose-600 gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{isRtl ? 'إلغاء / مرتجع بحركة عكسية' : 'Cancel / Return via Reversal'}</span>
                      </Button>
                    </div>
                  )}
                </div>
              ))}
              {purchases.length === 0 && <p className="text-xs text-muted-foreground text-center py-8">{isRtl ? 'لا توجد فواتير مشتريات بعد.' : 'No purchase invoices yet.'}</p>}
            </div>
          </div>
        </div>
      )}

      {subTab === 'movements' && (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-xs">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 border-b border-border text-muted-foreground font-bold">
              <tr>
                <th className="py-3 px-4 text-start">{isRtl ? 'الصنف' : 'Item'}</th>
                <th className="py-3 px-4 text-start">{isRtl ? 'نوع الحركة' : 'Movement Type'}</th>
                <th className="py-3 px-4 text-start">{isRtl ? 'التغير' : 'Change'}</th>
                <th className="py-3 px-4 text-start">{isRtl ? 'الرصيد قبل / بعد' : 'Balance Before / After'}</th>
                <th className="py-3 px-4 text-start">{isRtl ? 'التكلفة' : 'Cost'}</th>
                <th className="py-3 px-4 text-start">{isRtl ? 'التاريخ' : 'Date'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {movements.map((m) => (
                <tr key={m.id}>
                  <td className="py-3 px-4 font-bold">{m.itemName}</td>
                  <td className="py-3 px-4">
                    <Badge variant="outline" className="text-[0.625rem]">
                      {m.type === 'purchase_in' ? (isRtl ? 'وارد مشتريات' : 'Purchase In') : m.type === 'lab_consume' ? (isRtl ? 'صرف معمل' : 'Lab Usage') : m.type === 'purchase_return' ? (isRtl ? 'مرتجع شراء' : 'Purchase Return') : (isRtl ? 'تسوية' : 'Adjustment')}
                    </Badge>
                  </td>
                  <td className={`py-3 px-4 font-mono font-bold ${m.quantityDelta >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                  </td>
                  <td className="py-3 px-4 font-mono text-muted-foreground">{m.previousQty} → {m.newQty}</td>
                  <td className="py-3 px-4 font-mono">{canViewMoney ? `${m.totalCost} ${currency}` : '—'}</td>
                  <td className="py-3 px-4 font-mono text-[0.6875rem]">{new Date(m.createdAt).toLocaleString(numLocale, { timeZone: 'Africa/Cairo' })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'suppliers' && (
        <div className="grid md:grid-cols-12 gap-6">
          <form onSubmit={handleAddSupplier} className="md:col-span-4 yalla-card p-5 border border-border space-y-3 h-fit">
            <h3 className="text-sm font-black">{isRtl ? 'إضافة مورد جديد' : 'Add New Supplier'}</h3>
            <Input value={supplierName} onChange={(e) => setSupplierName(e.target.value)} placeholder={(isRtl ? 'اسم المورد أو الشركة *' : 'Supplier or company name *')} required className="h-9 text-xs rounded-xl" />
            <Input value={supplierPhone} onChange={(e) => setSupplierPhone(e.target.value)} placeholder={(isRtl ? 'رقم الهاتف' : 'Phone Number')} className="h-9 text-xs rounded-xl font-mono" dir="ltr" />
            <Button type="submit" disabled={savingSupplier} className="w-full h-9 text-xs font-bold yalla-gradient-btn text-white rounded-xl">
              {isRtl ? 'حفظ المورد' : 'Save Supplier'}
            </Button>
          </form>
          <div className="md:col-span-8 yalla-card p-5 border border-border space-y-2">
            <h3 className="text-sm font-black mb-3">{isRtl ? 'قائمة الموردين' : 'Supplier List'}</h3>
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
            <div className="yalla-card p-8 text-center text-xs text-muted-foreground">{isRtl ? 'لا توجد تنبيهات مخزون أو صلاحية حاليًا.' : 'No stock or expiry alerts right now.'}</div>
          )}
        </div>
      )}

      {/* Item Drawer */}
      <Modal open={itemDrawerOpen} onClose={() => setItemDrawerOpen(false)} presentation="drawer" size="md" dir={isRtl ? 'rtl' : 'ltr'}>
          <ModalHeader icon={<Package />} title={<>{editingItem ? (isRtl ? 'تعديل صنف' : 'Edit Item') : (isRtl ? 'إضافة صنف مخزون جديد' : 'Add New Stock Item')}</>} />
            <form onSubmit={handleSaveItem} className="yc-body space-y-3">
              <div><Label className="text-xs font-bold">{isRtl ? 'اسم الصنف *' : 'Item Name *'}</Label><Input required value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} className="h-9 text-xs mt-1" /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><Label className="text-xs font-bold">{isRtl ? 'التصنيف' : 'Category'}</Label><Input value={itemForm.category} onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })} className="h-9 text-xs mt-1" /></div>
                <div>
                  <Label className="text-xs font-bold">{isRtl ? 'الوحدة' : 'Unit'}</Label>
                  <select value={itemForm.unit} onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value as InventoryUnit })} className="w-full h-9 rounded-lg border bg-background px-2 text-xs mt-1">
                    {Object.entries(unitLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div><Label className="text-xs font-bold">{isRtl ? 'الكمية' : 'Quantity'}</Label><Input type="number" value={itemForm.quantity} onChange={(e) => setItemForm({ ...itemForm, quantity: e.target.value })} className="h-9 text-xs mt-1 font-mono" /></div>
                <div><Label className="text-xs font-bold">{isRtl ? 'الحد الأدنى' : 'Minimum Level'}</Label><Input type="number" value={itemForm.minQuantity} onChange={(e) => setItemForm({ ...itemForm, minQuantity: e.target.value })} className="h-9 text-xs mt-1 font-mono" /></div>
                <div><Label className="text-xs font-bold">{isRtl ? 'سعر الشراء' : 'Purchase Price'}</Label><Input type="number" value={itemForm.lastPurchasePrice} onChange={(e) => setItemForm({ ...itemForm, lastPurchasePrice: e.target.value })} className="h-9 text-xs mt-1 font-mono" /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><Label className="text-xs font-bold">{isRtl ? 'تاريخ الصلاحية' : 'Expiry Date'}</Label><Input type="date" value={itemForm.expiryDate} onChange={(e) => setItemForm({ ...itemForm, expiryDate: e.target.value })} className="h-9 text-xs mt-1 font-mono" dir="ltr" /></div>
                <div><Label className="text-xs font-bold">{isRtl ? 'رقم التشغيلة' : 'Batch Number'}</Label><Input value={itemForm.batchNumber} onChange={(e) => setItemForm({ ...itemForm, batchNumber: e.target.value })} className="h-9 text-xs mt-1 font-mono" /></div>
              </div>
              <Button type="submit" disabled={savingItem} className="w-full h-10 text-xs font-black yalla-gradient-btn text-white rounded-xl mt-4">
                {savingItem ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'حفظ الصنف' : 'Save Item')}
              </Button>
            </form>
          </Modal>

      {/* Supplier Subsequent Payment Modal */}
      <LatchedModal value={payingPurchase} onClose={() => setPayingPurchase(null)} size="md" mobile="sheet" className="p-5 space-y-4 overflow-y-auto">{(payingPurchase) => (<>
            <div className="flex items-center justify-between border-b pb-3">
              <h4 className="font-black text-sm">{isRtl ? 'سداد دفعة فاتورة' : 'Payment for invoice'} {payingPurchase.invoiceNumber}</h4>
            </div>
            <div className="text-xs text-muted-foreground">
              {isRtl ? 'المورد:' : 'Supplier:'} <strong className="text-foreground">{payingPurchase.supplierName || (isRtl ? 'مورد عام' : 'General supplier')}</strong> • {isRtl ? 'المتبقي:' : 'Remaining:'}{' '}
              <strong className="text-amber-600 font-mono">
                {Number(payingPurchase.dueAmount ?? Math.max(0, Number(payingPurchase.totalAmount) - Number(payingPurchase.paidAmount || 0))).toLocaleString(numLocale)} {currency}
              </strong>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-bold">{isRtl ? 'مبلغ الدفعة (ج.م)' : 'Payment Amount (EGP)'}</Label>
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
                <Label className="text-xs font-bold">{isRtl ? 'تاريخ السداد' : 'Payment Date'}</Label>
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
              <Label className="text-xs font-bold">{isRtl ? 'طريقة السداد' : 'Payment Method'}</Label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value as PaymentMethodType)}
                className="w-full h-9 rounded-xl border bg-background px-2.5 text-xs font-bold"
              >
                {Object.entries(paymentLabels).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-bold">{isRtl ? 'ملاحظات (اختياري)' : 'Notes (optional)'}</Label>
              <Input value={payNotes} onChange={(e) => setPayNotes(e.target.value)} className="h-9 text-xs" placeholder={(isRtl ? 'رقم تحويل أو إيصال...' : 'Transfer or receipt number...')} />
            </div>
            <div className="flex gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setPayingPurchase(null)} className="flex-1 h-9 text-xs">
                {isRtl ? 'إلغاء' : 'Cancel'}
              </Button>
              <Button type="submit" disabled={submittingPayment} className="flex-1 h-9 text-xs font-black yalla-gradient-btn text-white">
                {submittingPayment ? (isRtl ? 'جاري التسجيل...' : 'Saving...') : (isRtl ? 'تأكيد السداد' : 'Confirm Payment')}
              </Button>
            </div>
          </>)}</LatchedModal>
    </div>
  )
}
