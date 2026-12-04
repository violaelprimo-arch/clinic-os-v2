'use client'

import React, { useEffect, useMemo, useState } from 'react'
import {
  Plus,
  Search,
  Download,
  Edit,
  Ban,
  Receipt,
  Calendar,
  Clock,
  Wallet,
  Building2,
  X,
  History,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import {
  EXPENSE_CATEGORY_LABELS,
  PAYMENT_METHOD_LABELS,
  type ExpenseCategory,
  type ExpenseRecord,
  type PaymentMethodType,
} from '@/lib/clinic-erp'
import { publishClinicQueueSignal } from '@/lib/queueSync'

interface ExpensesTabProps {
  slug: string
  branches?: any[]
  isDoctor?: boolean
  isReadOnly?: boolean
  labEnabled?: boolean
}

export function ExpensesTab({
  slug,
  branches = [],
  isDoctor = false,
  isReadOnly = false,
  labEnabled = false,
}: ExpensesTabProps) {
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [departmentFilter, setDepartmentFilter] = useState<string>('all')
  const [includeCancelled, setIncludeCancelled] = useState(false)

  // Drawer / Modal state
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(null)
  const [saving, setSaving] = useState(false)

  const todayYmd = useMemo(
    () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date()),
    [],
  )

  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState<ExpenseCategory>('other')
  const [expenseDate, setExpenseDate] = useState(todayYmd)
  const [branchId, setBranchId] = useState('main')
  const [department, setDepartment] = useState<'clinic' | 'lab' | 'general'>('clinic')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodType>('cash')
  const [isPaid, setIsPaid] = useState(true)
  const [paidDate, setPaidDate] = useState(todayYmd)
  const [notes, setNotes] = useState('')
  const [historyModalExpense, setHistoryModalExpense] = useState<ExpenseRecord | null>(null)

  const notifyErpUpdated = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('clinic_erp_updated', { detail: { type: 'expenses' } }))
    }
    publishClinicQueueSignal(slug)
  }

  const fetchExpenses = async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (includeCancelled) params.set('includeCancelled', 'true')
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/expenses?${params.toString()}`, {
        cache: 'no-store',
        credentials: 'same-origin',
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && Array.isArray(data.expenses)) {
        setExpenses(data.expenses)
      }
    } catch {
      toast.error('تعذر تحميل سجل المصروفات')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    const params = new URLSearchParams()
    if (includeCancelled) params.set('includeCancelled', 'true')
    fetch(`/api/clinic/${encodeURIComponent(slug)}/expenses?${params.toString()}`, {
      cache: 'no-store',
      credentials: 'same-origin',
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}))
        if (!cancelled && res.ok && Array.isArray(data.expenses)) {
          setExpenses(data.expenses)
        }
      })
      .catch(() => {
        if (!cancelled) toast.error('تعذر تحميل سجل المصروفات')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [slug, includeCancelled])

  const openNewDrawer = () => {
    setEditingExpense(null)
    setDescription('')
    setAmount('')
    setCategory('other')
    setExpenseDate(todayYmd)
    setBranchId('main')
    setDepartment('clinic')
    setPaymentMethod('cash')
    setIsPaid(true)
    setPaidDate(todayYmd)
    setNotes('')
    setDrawerOpen(true)
  }

  const openEditDrawer = (exp: ExpenseRecord) => {
    setEditingExpense(exp)
    setDescription(exp.description)
    setAmount(String(exp.amount))
    setCategory(exp.category)
    setExpenseDate(exp.expenseDate)
    setBranchId(exp.branchId || 'main')
    setDepartment(exp.department || 'clinic')
    setPaymentMethod(exp.paymentMethod || 'cash')
    setIsPaid(exp.isPaid !== false)
    setPaidDate(exp.paidDate || exp.expenseDate || todayYmd)
    setNotes(exp.notes || '')
    setDrawerOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (saving || isReadOnly) return
    const numAmt = Number(amount)
    if (!description.trim() || !Number.isFinite(numAmt) || numAmt <= 0) {
      toast.error('يرجى إدخال البيان ومبلغ صحيح أكبر من صفر')
      return
    }
    setSaving(true)
    try {
      const selectedBranch = branches.find((b) => b.id === branchId)
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/expenses`, {
        method: editingExpense ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(
          editingExpense
            ? {
                expenseId: editingExpense.id,
                description: description.trim(),
                amount: numAmt,
                category,
                expenseDate,
                isPaid,
                paidDate: isPaid ? paidDate || expenseDate : undefined,
                paymentMethod,
                notes: notes.trim(),
              }
            : {
                description: description.trim(),
                amount: numAmt,
                category,
                expenseDate,
                isPaid,
                paidDate: isPaid ? paidDate || expenseDate : undefined,
                branchId,
                branchName: selectedBranch?.name || 'الفرع الرئيسي',
                department,
                paymentMethod,
                notes: notes.trim(),
              },
        ),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'تعذر حفظ المصروف')
        return
      }
      toast.success(editingExpense ? 'تم تعديل المصروف وحفظ سجل التغييرات' : 'تم تسجيل المصروف بنجاح')
      setDrawerOpen(false)
      notifyErpUpdated()
      void fetchExpenses()
    } catch {
      toast.error('حدث خطأ أثناء الاتصال بالخادم')
    } finally {
      setSaving(false)
    }
  }

  const handleCancelExpense = async (exp: ExpenseRecord) => {
    if (!isDoctor || isReadOnly) return
    const reason = prompt('سبب الإلغاء المحاسبي (يُحفظ في السجل ولا يُحذف):', 'إلغاء مصروف')
    if (reason === null) return
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/expenses`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'cancel', expenseId: exp.id, reason }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'تعذر إلغاء المصروف')
        return
      }
      toast.success('تم الإلغاء المحاسبي للمصروف مع الاحتفاظ بأثره')
      notifyErpUpdated()
      void fetchExpenses()
    } catch {
      toast.error('حدث خطأ أثناء الإلغاء')
    }
  }

  const filtered = useMemo(() => {
    return expenses.filter((e) => {
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false
      if (departmentFilter !== 'all' && e.department !== departmentFilter) return false
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase()
        const match =
          e.description.toLowerCase().includes(q) ||
          (e.notes && e.notes.toLowerCase().includes(q)) ||
          (e.recordedBy && e.recordedBy.toLowerCase().includes(q))
        if (!match) return false
      }
      return true
    })
  }, [expenses, categoryFilter, departmentFilter, searchQuery])

  const totalActiveAmount = useMemo(
    () => filtered.filter((e) => e.status !== 'cancelled').reduce((acc, e) => acc + (Number(e.amount) || 0), 0),
    [filtered],
  )

  const handleExportCsv = () => {
    const header = ['البيان', 'المبلغ', 'التصنيف', 'القسم', 'التاريخ', 'الساعة', 'الفرع', 'طريقة الدفع', 'المسجل', 'الحالة']
    const rows = filtered.map((e) => [
      `"${(e.description || '').replace(/"/g, '""')}"`,
      e.amount,
      EXPENSE_CATEGORY_LABELS[e.category] || e.category,
      e.department === 'lab' ? 'المعمل' : e.department === 'general' ? 'عام' : 'العيادة',
      e.expenseDate,
      e.recordedTimeCairo,
      e.branchName || 'الفرع الرئيسي',
      PAYMENT_METHOD_LABELS[e.paymentMethod] || e.paymentMethod,
      e.recordedBy,
      e.status === 'cancelled' ? 'ملغى محاسبيًا' : 'نشط',
    ])
    const csv = '\uFEFF' + [header.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `expenses-${slug}-${todayYmd}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-4" dir="rtl">
      {/* Header & KPI */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-500/10 text-rose-600 flex items-center justify-center">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-black text-foreground">إدارة المصروفات والمدفوعات الخارجة</h3>
            <p className="text-xs text-muted-foreground">
              إجمالي المصروفات النشطة المعروضة:{' '}
              <strong className="text-rose-600 font-mono">{totalActiveAmount.toLocaleString('ar-EG')} ج.م</strong>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={handleExportCsv} className="h-9 text-xs font-bold rounded-xl gap-1.5">
            <Download className="w-3.5 h-3.5" />
            <span>تصدير CSV</span>
          </Button>
          {!isReadOnly && (
            <Button type="button" size="sm" onClick={openNewDrawer} className="h-9 text-xs font-black rounded-xl yalla-gradient-btn text-white gap-1.5">
              <Plus className="w-4 h-4" />
              <span>تسجيل مصروف جديد</span>
            </Button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث في البيان أو الملاحظات أو المسجل..."
            className="pr-9 h-9 text-xs rounded-xl"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="h-9 rounded-xl border border-border bg-card px-3 text-xs font-bold"
        >
          <option value="all">كل التصنيفات</option>
          {Object.entries(EXPENSE_CATEGORY_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        {labEnabled && (
          <select
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            className="h-9 rounded-xl border border-border bg-card px-3 text-xs font-bold"
          >
            <option value="all">كل الأقسام</option>
            <option value="clinic">العيادة</option>
            <option value="lab">المعمل</option>
            <option value="general">مصروفات عامة</option>
          </select>
        )}
        <label className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground cursor-pointer px-2">
          <input
            type="checkbox"
            checked={includeCancelled}
            onChange={(e) => setIncludeCancelled(e.target.checked)}
            className="rounded"
          />
          <span>عرض الملغى محاسبيًا</span>
        </label>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-xs">
        <table className="w-full text-xs">
          <thead className="bg-muted/50 border-b border-border text-muted-foreground font-bold">
            <tr>
              <th className="py-3 px-4 text-right">البيان</th>
              <th className="py-3 px-4 text-right">المبلغ</th>
              <th className="py-3 px-4 text-right">التصنيف</th>
              <th className="py-3 px-4 text-right">التاريخ والساعة</th>
              <th className="py-3 px-4 text-right">الفرع / القسم</th>
              <th className="py-3 px-4 text-right">طريقة الدفع</th>
              <th className="py-3 px-4 text-right">المسجل</th>
              <th className="py-3 px-4 text-center">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-muted-foreground">جاري تحميل المصروفات...</td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-muted-foreground">لا توجد مصروفات مسجلة مطابقة للتصفية.</td>
              </tr>
            ) : (
              filtered.map((exp) => {
                const isCancelled = exp.status === 'cancelled'
                return (
                  <tr key={exp.id} className={isCancelled ? 'opacity-60 bg-rose-50/30 dark:bg-rose-950/10' : 'hover:bg-muted/30'}>
                    <td className="py-3 px-4">
                      <div className={`font-bold text-foreground ${isCancelled ? 'line-through' : ''}`}>
                        {exp.description}
                      </div>
                      {exp.isPaid === false && !isCancelled && (
                        <Badge variant="outline" className="mt-1 text-[10px] border-amber-400 text-amber-700 bg-amber-50">
                          مستحق الدفع (غير مسدد نقدياً بعد)
                        </Badge>
                      )}
                      {exp.notes && <div className="text-[11px] text-muted-foreground mt-0.5">{exp.notes}</div>}
                      {isCancelled && (
                        <Badge variant="destructive" className="mt-1 text-[10px]">
                          ملغى محاسبيًا: {exp.cancelReason}
                        </Badge>
                      )}
                    </td>
                    <td className="py-3 px-4 font-black font-mono text-rose-600">
                      {Number(exp.amount).toLocaleString('ar-EG')} ج.م
                    </td>
                    <td className="py-3 px-4">
                      <Badge variant="outline" className="text-[10px]">
                        {EXPENSE_CATEGORY_LABELS[exp.category] || exp.category}
                      </Badge>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-muted-foreground">
                      <div className="flex items-center gap-1"><Calendar className="w-3 h-3" /> {exp.expenseDate}</div>
                      <div className="flex items-center gap-1"><Clock className="w-3 h-3" /> {exp.recordedTimeCairo}</div>
                    </td>
                    <td className="py-3 px-4 text-[11px]">
                      <div>{exp.branchName || 'الفرع الرئيسي'}</div>
                      <span className="text-muted-foreground">
                        {exp.department === 'lab' ? 'المعمل' : exp.department === 'general' ? 'عام' : 'العيادة'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-[11px] font-medium">
                      {PAYMENT_METHOD_LABELS[exp.paymentMethod] || exp.paymentMethod}
                    </td>
                    <td className="py-3 px-4 text-[11px] text-muted-foreground">
                      {exp.recordedBy}
                    </td>
                    <td className="py-3 px-4 text-center">
                      <div className="flex items-center justify-center gap-1">
                        {Array.isArray(exp.editHistory) && exp.editHistory.length > 0 && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            onClick={() => setHistoryModalExpense(exp)}
                            title="سجل التعديلات"
                            className="h-7 w-7 text-sky-600"
                          >
                            <History className="w-3.5 h-3.5" />
                          </Button>
                        )}
                        {isDoctor && !isCancelled && !isReadOnly && exp.sourceType !== 'purchase' && (
                          <>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              onClick={() => openEditDrawer(exp)}
                              title="تعديل"
                              className="h-7 w-7 text-primary"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              onClick={() => handleCancelExpense(exp)}
                              title="إلغاء محاسبي"
                              className="h-7 w-7 text-rose-600"
                            >
                              <Ban className="w-3.5 h-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Expense Slide Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div onClick={() => setDrawerOpen(false)} className="flex-1 bg-black/50 backdrop-blur-xs" />
          <div className="w-full max-w-md bg-card border-s border-border shadow-2xl flex flex-col h-full">
            <div className="p-5 border-b border-border flex items-center justify-between">
              <h3 className="text-base font-black text-foreground flex items-center gap-2">
                <Receipt className="w-5 h-5 text-primary" />
                <span>{editingExpense ? 'تعديل مصروف مسجل' : 'تسجيل مصروف جديد'}</span>
              </h3>
              <Button type="button" size="icon" variant="ghost" onClick={() => setDrawerOpen(false)}>
                <X className="w-4 h-4" />
              </Button>
            </div>

            <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">البيان (سبب المصروف) *</Label>
                <Input
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="مثال: فاتورة كهرباء شهر نوفمبر / صيانة جهاز..."
                  className="h-10 text-xs rounded-xl"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold">المبلغ (جنيه مصري) *</Label>
                  <Input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.00"
                    className="h-10 text-xs rounded-xl font-mono"
                    dir="ltr"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold">التصنيف</Label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                    className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
                  >
                    {Object.entries(EXPENSE_CATEGORY_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold">تاريخ حدوث المصروف</Label>
                  <Input
                    type="date"
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    disabled={Boolean(editingExpense && !isDoctor)}
                    className="h-10 text-xs rounded-xl font-mono"
                    dir="ltr"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold">طريقة الدفع</Label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethodType)}
                    className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
                  >
                    {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold">حالة السداد النقدي</Label>
                  <select
                    value={isPaid ? 'paid' : 'unpaid'}
                    onChange={(e) => setIsPaid(e.target.value === 'paid')}
                    className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
                  >
                    <option value="paid">مدفوع فعلياً</option>
                    <option value="unpaid">مستحق الدفع لاحقاً</option>
                  </select>
                </div>
                {isPaid && (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">تاريخ الدفع الفعلي</Label>
                    <Input
                      type="date"
                      value={paidDate}
                      onChange={(e) => setPaidDate(e.target.value)}
                      className="h-10 text-xs rounded-xl font-mono"
                      dir="ltr"
                    />
                  </div>
                )}
              </div>

              {!editingExpense && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">الفرع</Label>
                    <select
                      value={branchId}
                      onChange={(e) => setBranchId(e.target.value)}
                      className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
                    >
                      <option value="main">الفرع الرئيسي</option>
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">القسم</Label>
                    <select
                      value={department}
                      onChange={(e) => setDepartment(e.target.value as any)}
                      className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
                    >
                      <option value="clinic">العيادة</option>
                      {labEnabled && <option value="lab">المعمل</option>}
                      <option value="general">مصروفات عامة</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <Label className="text-xs font-bold">ملاحظات إضافية (اختياري)</Label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-xl border border-border bg-background p-3 text-xs"
                  placeholder="رقم الإيصال أو تفاصيل إضافية..."
                />
              </div>

              <div className="rounded-xl bg-muted/40 border border-border p-3 text-[11px] text-muted-foreground flex items-center gap-2">
                <Clock className="w-4 h-4 text-primary shrink-0" />
                <span>يتم تسجيل تاريخ وساعة الإدخال تلقائيًا من ساعة السيرفر بتوقيت القاهرة.</span>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setDrawerOpen(false)} className="flex-1 h-10 text-xs font-bold rounded-xl">
                  إلغاء
                </Button>
                <Button type="submit" disabled={saving} className="flex-1 h-10 text-xs font-black rounded-xl yalla-gradient-btn text-white">
                  <CheckCircle2 className="w-4 h-4 ml-1.5" />
                  {saving ? 'جاري الحفظ...' : 'حفظ المصروف'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit History Modal */}
      {historyModalExpense && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-card rounded-2xl border border-border max-w-lg w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h4 className="font-black text-sm">سجل التعديلات السابقة للمصروف</h4>
              <Button type="button" size="icon" variant="ghost" onClick={() => setHistoryModalExpense(null)}>
                <X className="w-4 h-4" />
              </Button>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
              {(historyModalExpense.editHistory || []).map((h, i) => (
                <div key={i} className="rounded-xl border border-border p-3 bg-muted/30 space-y-1">
                  <div className="font-bold">المبلغ السابق: {h.previousAmount} ج.م — {h.previousDescription}</div>
                  <div className="text-[11px] text-muted-foreground">
                    تعديل بواسطة: {h.editedBy} • {new Date(h.editedAt).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
