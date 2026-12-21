'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { Plus, Search, Download, Edit, Ban, Receipt, Calendar, Clock, Wallet, Building2, X, History, CheckCircle2, AlertTriangle, Trash2 } from 'lucide-react'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { callFinanceEntriesApi } from '@/components/clinic/FinanceEntryModals'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import {
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_CATEGORY_LABELS_EN,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHOD_LABELS_EN,
  type ExpenseCategory,
  type ExpenseRecord,
  type PaymentMethodType,
} from '@/lib/clinic-erp'
import { publishClinicQueueSignal } from '@/lib/queueSync'
import { useLanguage } from '@/context/LanguageContext'
import { serverMessage } from '@/lib/utils'
import { Modal, ModalHeader, LatchedModal } from '@/components/ui/modal'
import { isQueuedResponse, offlineMutation } from '@/lib/offline/offline-fetch'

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
  const { isRtl, dir, tDynamic } = useLanguage()
  const currency = isRtl ? 'ج.م' : 'EGP'
  const numLocale = isRtl ? 'ar-EG' : 'en-US'
  const categoryLabels: Record<string, string> = isRtl ? EXPENSE_CATEGORY_LABELS : EXPENSE_CATEGORY_LABELS_EN
  const paymentLabels: Record<string, string> = isRtl ? PAYMENT_METHOD_LABELS : PAYMENT_METHOD_LABELS_EN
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
      toast.error((isRtl ? 'تعذر تحميل سجل المصروفات' : 'Could not load the expense log'))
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
        if (!cancelled) toast.error((isRtl ? 'تعذر تحميل سجل المصروفات' : 'Could not load the expense log'))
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
      toast.error((isRtl ? 'يرجى إدخال البيان ومبلغ صحيح أكبر من صفر' : 'Please enter a description and a valid amount greater than zero'))
      return
    }
    setSaving(true)
    try {
      const selectedBranch = branches.find((b) => b.id === branchId)
      const res = await offlineMutation(`/api/clinic/${encodeURIComponent(slug)}/expenses`, {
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
      }, {
        kind: 'expense',
        labelAr: `مصروف: ${description.trim()}`,
        labelEn: `Expense: ${description.trim()}`,
      })
      const data = await res.json().catch(() => ({}))
      if (isQueuedResponse(res)) {
        toast.success(isRtl ? 'المصروف اتحفظ على الجهاز وهيظهر في القائمة بعد ما يترفع' : 'Expense saved on this device; it appears in the list once uploaded')
        setDrawerOpen(false)
        return
      }
      if (!res.ok) {
        toast.error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر حفظ المصروف' : 'Could not save the expense'))
        return
      }
      toast.success(editingExpense ? (isRtl ? 'تم تعديل المصروف وحفظ سجل التغييرات' : 'Expense updated and change history saved') : (isRtl ? 'تم تسجيل المصروف بنجاح' : 'Expense recorded'))
      setDrawerOpen(false)
      notifyErpUpdated()
      void fetchExpenses()
    } catch {
      toast.error((isRtl ? 'حدث خطأ أثناء الاتصال بالخادم' : 'An error occurred while contacting the server'))
    } finally {
      setSaving(false)
    }
  }

  const handleCancelExpense = async (exp: ExpenseRecord) => {
    if (!isDoctor || isReadOnly) return
    const reason = prompt(isRtl ? 'سبب الإلغاء المحاسبي (يُحفظ في السجل ولا يُحذف):' : 'Reason for voiding (kept in the log, never deleted):', isRtl ? 'إلغاء مصروف' : 'Expense voided')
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
        toast.error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر إلغاء المصروف' : 'Could not cancel the expense'))
        return
      }
      toast.success((isRtl ? 'تم الإلغاء المحاسبي للمصروف مع الاحتفاظ بأثره' : 'Expense voided; the record is kept for audit'))
      notifyErpUpdated()
      void fetchExpenses()
    } catch {
      toast.error((isRtl ? 'حدث خطأ أثناء الإلغاء' : 'An error occurred while cancelling'))
    }
  }

  const [deletingExpenses, setDeletingExpenses] = useState(false)

  /** Permanently delete expenses (purchase-linked ones go through their purchase). */
  const handleDeleteExpenses = async (rows: ExpenseRecord[]) => {
    if (!isDoctor || isReadOnly || deletingExpenses) return
    const targets = rows.filter((e) => e.sourceType !== 'purchase')
    if (targets.length === 0) {
      toast.error(isRtl ? 'المصروفات دي جاية من فواتير مشتريات، احذفها من تبويب المشتريات' : 'These expenses come from purchase invoices; delete them from the purchases tab')
      return
    }
    const many = targets.length > 1
    const ok = await confirmDialog({
      tone: 'danger',
      title: many
        ? (isRtl ? `حذف كل المصروفات المعروضة (${targets.length})؟` : `Delete all ${targets.length} expenses shown?`)
        : (isRtl ? `حذف مصروف "${targets[0].description}"؟` : `Delete the expense "${targets[0].description}"?`),
      description: isRtl ? 'المصروف هيتمسح نهائيًا من كل التقارير.' : 'The expense is removed for good from every report.',
      ...(many ? { requireText: isRtl ? 'حذف الكل' : 'DELETE ALL' } : {}),
      confirmLabel: isRtl ? 'احذف' : 'Delete',
    })
    if (!ok) return
    setDeletingExpenses(true)
    try {
      const res = await callFinanceEntriesApi(slug, { action: 'delete_expenses', ids: targets.map((e) => e.id) }, isRtl)
      toast.success(isRtl ? `تم حذف ${res.count ?? targets.length} مصروف` : `${res.count ?? targets.length} expenses deleted`)
      notifyErpUpdated()
      void fetchExpenses()
    } catch (err: any) {
      toast.error(err?.message)
    } finally {
      setDeletingExpenses(false)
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
    const header = isRtl
      ? ['البيان', 'المبلغ', 'التصنيف', 'القسم', 'التاريخ', 'الساعة', 'الفرع', 'طريقة الدفع', 'المسجل', 'الحالة']
      : ['Description', 'Amount', 'Category', 'Department', 'Date', 'Time', 'Branch', 'Payment Method', 'Recorded By', 'Status']
    const rows = filtered.map((e) => [
      `"${(e.description || '').replace(/"/g, '""')}"`,
      e.amount,
      categoryLabels[e.category] || e.category,
      e.department === 'lab' ? (isRtl ? 'المعمل' : 'Lab') : e.department === 'general' ? (isRtl ? 'عام' : 'General') : (isRtl ? 'العيادة' : 'Clinic'),
      e.expenseDate,
      e.recordedTimeCairo,
      e.branchName ? tDynamic(e.branchName) : (isRtl ? 'الفرع الرئيسي' : 'Main Branch'),
      paymentLabels[e.paymentMethod] || e.paymentMethod,
      e.recordedBy,
      e.status === 'cancelled' ? (isRtl ? 'ملغى محاسبيًا' : 'Voided') : (isRtl ? 'نشط' : 'Active'),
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
    <div className="space-y-4" dir={dir}>
      {/* Header & KPI */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-500/10 text-rose-600 flex items-center justify-center">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-black text-foreground">{isRtl ? 'إدارة المصروفات والمدفوعات الخارجة' : 'Expenses & Outgoing Payments'}</h3>
            <p className="text-xs text-muted-foreground">
              {isRtl ? 'إجمالي المصروفات النشطة المعروضة:' : 'Total active expenses shown:'}{' '}
              <strong className="text-rose-600 font-mono">{totalActiveAmount.toLocaleString(numLocale)} {currency}</strong>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={handleExportCsv} className="h-9 text-xs font-bold rounded-xl gap-1.5">
            <Download className="w-3.5 h-3.5" />
            <span>{isRtl ? 'تصدير CSV' : 'Export CSV'}</span>
          </Button>
          {isDoctor && !isReadOnly && filtered.some((e) => e.sourceType !== 'purchase') && (
            <Button type="button" variant="outline" size="sm" onClick={() => handleDeleteExpenses(filtered)} disabled={deletingExpenses} className="h-9 text-xs font-bold rounded-xl gap-1.5 border-rose-500/30 bg-rose-500/10 text-rose-600 hover:bg-rose-500/20">
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isRtl ? 'حذف الكل' : 'Delete all'}</span>
            </Button>
          )}
          {!isReadOnly && (
            <Button type="button" size="sm" onClick={openNewDrawer} className="h-9 text-xs font-black rounded-xl yalla-gradient-btn text-white gap-1.5">
              <Plus className="w-4 h-4" />
              <span>{isRtl ? 'تسجيل مصروف جديد' : 'Record New Expense'}</span>
            </Button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={(isRtl ? 'بحث في البيان أو الملاحظات أو المسجل...' : 'Search description, notes or recorder...')}
            className="ps-9 h-9 text-xs rounded-xl"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="h-9 rounded-xl border border-border bg-card px-3 text-xs font-bold"
        >
          <option value="all">{isRtl ? 'كل التصنيفات' : 'All categories'}</option>
          {Object.entries(categoryLabels).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        {labEnabled && (
          <select
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            className="h-9 rounded-xl border border-border bg-card px-3 text-xs font-bold"
          >
            <option value="all">{isRtl ? 'كل الأقسام' : 'All departments'}</option>
            <option value="clinic">{isRtl ? 'العيادة' : 'Clinic'}</option>
            <option value="lab">{isRtl ? 'المعمل' : 'Lab'}</option>
            <option value="general">{isRtl ? 'مصروفات عامة' : 'General expenses'}</option>
          </select>
        )}
        <label className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground cursor-pointer px-2">
          <input
            type="checkbox"
            checked={includeCancelled}
            onChange={(e) => setIncludeCancelled(e.target.checked)}
            className="rounded"
          />
          <span>{isRtl ? 'عرض الملغى محاسبيًا' : 'Show voided'}</span>
        </label>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-xs">
        <table className="w-full text-xs">
          <thead className="bg-muted/50 border-b border-border text-muted-foreground font-bold">
            <tr>
              <th className="py-3 px-4 text-start">{isRtl ? 'البيان' : 'Description'}</th>
              <th className="py-3 px-4 text-start">{isRtl ? 'المبلغ' : 'Amount'}</th>
              <th className="py-3 px-4 text-start">{isRtl ? 'التصنيف' : 'Category'}</th>
              <th className="py-3 px-4 text-start">{isRtl ? 'التاريخ والساعة' : 'Date & Time'}</th>
              <th className="py-3 px-4 text-start">{isRtl ? 'الفرع / القسم' : 'Branch / Department'}</th>
              <th className="py-3 px-4 text-start">{isRtl ? 'طريقة الدفع' : 'Payment Method'}</th>
              <th className="py-3 px-4 text-start">{isRtl ? 'المسجل' : 'Recorded by'}</th>
              <th className="py-3 px-4 text-center">{isRtl ? 'إجراءات' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-muted-foreground">{isRtl ? 'جاري تحميل المصروفات...' : 'Loading expenses...'}</td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-8 text-center text-muted-foreground">{isRtl ? 'لا توجد مصروفات مسجلة مطابقة للتصفية.' : 'No expenses match the current filters.'}</td>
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
                        <Badge variant="outline" className="mt-1 text-[0.625rem] border-amber-400 text-amber-700 bg-amber-50">
                          {isRtl ? 'مستحق الدفع (غير مسدد نقدياً بعد)' : 'Payable (not yet paid in cash)'}
                        </Badge>
                      )}
                      {exp.notes && <div className="text-[0.6875rem] text-muted-foreground mt-0.5">{exp.notes}</div>}
                      {isCancelled && (
                        <Badge variant="destructive" className="mt-1 text-[0.625rem]">
                          {isRtl ? 'ملغى محاسبيًا:' : 'Voided:'} {exp.cancelReason}
                        </Badge>
                      )}
                    </td>
                    <td className="py-3 px-4 font-black font-mono text-rose-600">
                      {Number(exp.amount).toLocaleString(numLocale)} {currency}
                    </td>
                    <td className="py-3 px-4">
                      <Badge variant="outline" className="text-[0.625rem]">
                        {categoryLabels[exp.category] || exp.category}
                      </Badge>
                    </td>
                    <td className="py-3 px-4 font-mono text-[0.6875rem] text-muted-foreground">
                      <div className="flex items-center gap-1"><Calendar className="w-3 h-3" /> {exp.expenseDate}</div>
                      <div className="flex items-center gap-1"><Clock className="w-3 h-3" /> {exp.recordedTimeCairo}</div>
                    </td>
                    <td className="py-3 px-4 text-[0.6875rem]">
                      <div>{exp.branchName ? tDynamic(exp.branchName) : (isRtl ? 'الفرع الرئيسي' : 'Main Branch')}</div>
                      <span className="text-muted-foreground">
                        {exp.department === 'lab' ? (isRtl ? 'المعمل' : 'Lab') : exp.department === 'general' ? (isRtl ? 'عام' : 'General') : (isRtl ? 'العيادة' : 'Clinic')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-[0.6875rem] font-medium">
                      {paymentLabels[exp.paymentMethod] || exp.paymentMethod}
                    </td>
                    <td className="py-3 px-4 text-[0.6875rem] text-muted-foreground">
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
                            title={(isRtl ? 'سجل التعديلات' : 'Edit History')}
                            className="h-7 w-7 text-sky-600"
                          >
                            <History className="w-3.5 h-3.5" />
                          </Button>
                        )}
                        {isDoctor && !isReadOnly && exp.sourceType !== 'purchase' && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            onClick={() => handleDeleteExpenses([exp])}
                            disabled={deletingExpenses}
                            title={(isRtl ? 'حذف' : 'Delete')}
                            aria-label={(isRtl ? 'حذف' : 'Delete')}
                            className="h-7 w-7 text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                        {isDoctor && !isCancelled && !isReadOnly && exp.sourceType !== 'purchase' && (
                          <>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              onClick={() => openEditDrawer(exp)}
                              title={(isRtl ? 'تعديل' : 'Edit')}
                              className="h-7 w-7 text-primary"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              onClick={() => handleCancelExpense(exp)}
                              title={(isRtl ? 'إلغاء محاسبي' : 'Void')}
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
      <Modal open={drawerOpen} onClose={() => setDrawerOpen(false)} presentation="drawer" size="md" dir={isRtl ? 'rtl' : 'ltr'}>
            <ModalHeader
              icon={<Receipt />}
              title={editingExpense ? (isRtl ? 'تعديل مصروف مسجّل' : 'Edit recorded expense') : (isRtl ? 'تسجيل مصروف جديد' : 'Record a new expense')}
              description={isRtl ? 'المصروف بيتخصم من خزينة اليوم ويظهر في تقرير الوردية' : 'The expense is deducted from today\'s cash and shows in the shift report'}
            />
            <form onSubmit={handleSave} className="yc-body space-y-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">{isRtl ? 'البيان (سبب المصروف) *' : 'Description (reason for expense) *'}</Label>
                <Input
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={(isRtl ? 'مثال: فاتورة كهرباء شهر نوفمبر / صيانة جهاز...' : 'e.g. November electricity bill / device maintenance...')}
                  className="h-10 text-xs rounded-xl"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold">{isRtl ? 'المبلغ (جنيه مصري) *' : 'Amount (EGP) *'}</Label>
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
                  <Label className="text-xs font-bold">{isRtl ? 'التصنيف' : 'Category'}</Label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                    className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
                  >
                    {Object.entries(categoryLabels).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold">{isRtl ? 'تاريخ حدوث المصروف' : 'Expense date'}</Label>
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
                  <Label className="text-xs font-bold">{isRtl ? 'طريقة الدفع' : 'Payment Method'}</Label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethodType)}
                    className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
                  >
                    {Object.entries(paymentLabels).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold">{isRtl ? 'حالة السداد النقدي' : 'Cash payment status'}</Label>
                  <select
                    value={isPaid ? 'paid' : 'unpaid'}
                    onChange={(e) => setIsPaid(e.target.value === 'paid')}
                    className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
                  >
                    <option value="paid">{isRtl ? 'مدفوع فعلياً' : 'Paid'}</option>
                    <option value="unpaid">{isRtl ? 'مستحق الدفع لاحقاً' : 'Payable later'}</option>
                  </select>
                </div>
                {isPaid && (
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">{isRtl ? 'تاريخ الدفع الفعلي' : 'Actual payment date'}</Label>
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
                    <Label className="text-xs font-bold">{isRtl ? 'الفرع' : 'Branch'}</Label>
                    <select
                      value={branchId}
                      onChange={(e) => setBranchId(e.target.value)}
                      className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
                    >
                      <option value="main">{isRtl ? 'الفرع الرئيسي' : 'Main Branch'}</option>
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>{tDynamic(b.name)}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">{isRtl ? 'القسم' : 'Department'}</Label>
                    <select
                      value={department}
                      onChange={(e) => setDepartment(e.target.value as any)}
                      className="w-full h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
                    >
                      <option value="clinic">{isRtl ? 'العيادة' : 'Clinic'}</option>
                      {labEnabled && <option value="lab">{isRtl ? 'المعمل' : 'Lab'}</option>}
                      <option value="general">{isRtl ? 'مصروفات عامة' : 'General expenses'}</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <Label className="text-xs font-bold">{isRtl ? 'ملاحظات إضافية (اختياري)' : 'Additional notes (optional)'}</Label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-xl border border-border bg-background p-3 text-xs"
                  placeholder={(isRtl ? 'رقم الإيصال أو تفاصيل إضافية...' : 'Receipt number or extra details...')}
                />
              </div>

              <div className="rounded-xl bg-muted/40 border border-border p-3 text-[0.6875rem] text-muted-foreground flex items-center gap-2">
                <Clock className="w-4 h-4 text-primary shrink-0" />
                <span>{isRtl ? 'يتم تسجيل تاريخ وساعة الإدخال تلقائيًا من ساعة السيرفر بتوقيت القاهرة.' : 'Entry date and time are recorded automatically from the server clock (Cairo time).'}</span>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setDrawerOpen(false)} className="flex-1 h-10 text-xs font-bold rounded-xl">
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </Button>
                <Button type="submit" disabled={saving} className="flex-1 h-10 text-xs font-black rounded-xl yalla-gradient-btn text-white">
                  <CheckCircle2 className="w-4 h-4 me-1.5" />
                  {saving ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'حفظ المصروف' : 'Save Expense')}
                </Button>
              </div>
            </form>
      </Modal>

      {/* Edit History Modal */}
      <LatchedModal value={historyModalExpense} onClose={() => setHistoryModalExpense(null)} size="md" mobile="sheet">{(historyModalExpense) => (<>
            <ModalHeader icon={<History />} title={isRtl ? 'سجل تعديلات المصروف' : 'Expense edit history'} />
            <div className="yc-body space-y-2 text-xs">
              {(historyModalExpense.editHistory || []).map((h, i) => (
                <div key={i} className="rounded-xl border border-border p-3 bg-muted/30 space-y-1">
                  <div className="font-bold">{isRtl ? 'المبلغ السابق:' : 'Previous amount:'} {h.previousAmount} {currency} — {h.previousDescription}</div>
                  <div className="text-[0.6875rem] text-muted-foreground">
                    {isRtl ? 'تعديل بواسطة:' : 'Edited by:'} {h.editedBy} • {new Date(h.editedAt).toLocaleString(numLocale, { timeZone: 'Africa/Cairo' })}
                  </div>
                </div>
              ))}
            </div>
          </>)}</LatchedModal>
    </div>
  )
}
