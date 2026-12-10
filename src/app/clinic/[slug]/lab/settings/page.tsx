'use client'

import React, { use, useEffect, useMemo, useState } from 'react'
import {
  SlidersHorizontal,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Edit3,
  FlaskConical,
  ScanLine,
  CheckCircle2,
  PackagePlus,
  X,
} from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import {
  MASTER_LAB_AND_RADIOLOGY_CATALOG,
  SPECIALTY_CATALOG_PRESETS,
  searchMasterCatalog,
  type MasterCatalogItem,
} from '@/lib/lab-templates'
import { MotionStagger, MotionStaggerItem } from '@/components/common/MotionShell'
import type { LabTestDefinition } from '@/lib/clinic-erp'

export default function LabCatalogSettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const [tests, setTests] = useState<LabTestDefinition[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [importingId, setImportingId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'lab' | 'radiology'>('all')

  // Add / Edit form
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [category, setCategory] = useState<'lab' | 'radiology'>('lab')
  const [modality, setModality] = useState('X-Ray')
  const [sampleType, setSampleType] = useState('دم')
  const [price, setPrice] = useState('150')
  const [expectedDuration, setExpectedDuration] = useState('4 ساعات')
  const [requiresFasting, setRequiresFasting] = useState(false)

  const loadTests = async () => {
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, { cache: 'no-store' })
      const data = await res.json().catch(() => ({}))
      if (res.ok) {
        setTests((data.tests || []) as LabTestDefinition[])
      }
    } catch {
      toast.error('تعذر تحميل دليل التحاليل والأشعة')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadTests()
  }, [slug])

  const resetForm = () => {
    setEditingId(null)
    setName('')
    setCode('')
    setCategory('lab')
    setModality('X-Ray')
    setSampleType('دم')
    setPrice('150')
    setExpectedDuration('4 ساعات')
    setRequiresFasting(false)
  }

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return toast.error('يرجى إدخال اسم التحليل أو الأشعة')
    setSaving(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert_test',
          testId: editingId || undefined,
          name: name.trim(),
          code: code.trim() || undefined,
          category,
          modality: category === 'radiology' ? modality : '',
          sampleType: sampleType.trim() || (category === 'radiology' ? modality : 'دم'),
          price: Number(price) || 0,
          expectedDuration: expectedDuration.trim() || '24 ساعة',
          requiresFasting,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return toast.error(data.error || 'تعذر حفظ البند')
      toast.success(editingId ? 'تم تحديث السعر والبيانات بنجاح' : 'تمت إضافة البند إلى الدليل')
      resetForm()
      await loadTests()
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    } finally {
      setSaving(false)
    }
  }

  // Edit Modal State
  const [editingItem, setEditingItem] = useState<LabTestDefinition | null>(null)
  const [editName, setEditName] = useState('')
  const [editCode, setEditCode] = useState('')
  const [editCategory, setEditCategory] = useState<'lab' | 'radiology'>('lab')
  const [editModality, setEditModality] = useState('X-Ray')
  const [editSampleType, setEditSampleType] = useState('دم')
  const [editPrice, setEditPrice] = useState('150')
  const [editDuration, setEditDuration] = useState('4 ساعات')
  const [editFasting, setEditFasting] = useState(false)
  const [savingEdit, setSavingEdit] = useState(false)

  const handleEdit = (t: LabTestDefinition) => {
    setEditingItem(t)
    setEditName(t.name)
    setEditCode(t.code || '')
    setEditCategory(t.category === 'radiology' ? 'radiology' : 'lab')
    setEditModality(t.modality || 'X-Ray')
    setEditSampleType(t.sampleType || (t.category === 'radiology' ? 'أشعة' : 'دم'))
    setEditPrice(String(t.price ?? 0))
    setEditDuration(t.expectedDuration || '24 ساعة')
    setEditFasting(Boolean(t.requiresFasting))
  }

  const handleSaveEditModal = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingItem || !editName.trim()) return toast.error('يرجى إدخال اسم التحليل أو الأشعة')
    setSavingEdit(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert_test',
          testId: editingItem.id,
          name: editName.trim(),
          code: editCode.trim() || undefined,
          category: editCategory,
          modality: editCategory === 'radiology' ? editModality : '',
          sampleType: editSampleType.trim() || (editCategory === 'radiology' ? editModality : 'دم'),
          price: Number(editPrice) || 0,
          expectedDuration: editDuration.trim() || '24 ساعة',
          requiresFasting: editFasting,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return toast.error(data.error || 'تعذر حفظ التعديلات')
      toast.success('تم تحديث السعر والبيانات بنجاح')
      setEditingItem(null)
      await loadTests()
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    } finally {
      setSavingEdit(false)
    }
  }

  const handleDelete = async (testId: string) => {
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete_test', testId }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        return toast.error(d.error || 'تعذر الحذف')
      }
      toast.info('تم حذف البند من الدليل')
      await loadTests()
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    }
  }

  const handleImportSpecialty = async (specialtyId: string) => {
    const items =
      specialtyId === 'ALL'
        ? MASTER_LAB_AND_RADIOLOGY_CATALOG
        : MASTER_LAB_AND_RADIOLOGY_CATALOG.filter((item) => item.specialties.includes(specialtyId))
    if (!items.length) return
    setImportingId(specialtyId)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'bulk_upsert_tests', tests: items }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) return toast.error(data.error || 'تعذر استيراد الباقة')
      toast.success(
        data.addedCount > 0
          ? `تمت إضافة ${data.addedCount} تحليل/أشعة جديدة تلقائياً (${data.skippedCount || 0} موجود مسبقاً)`
          : 'جميع بنود هذا التخصص مضافة بالفعل',
      )
      await loadTests()
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    } finally {
      setImportingId(null)
    }
  }

  const handleQuickAddMasterItem = async (item: MasterCatalogItem) => {
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/lab`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert_test',
          ...item,
        }),
      })
      if (!res.ok) return toast.error('تعذر الإضافة')
      toast.success(`تمت إضافة "${item.name}" بسعر ${item.price} ج.م`)
      await loadTests()
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    }
  }

  const existingKeys = useMemo(() => {
    const set = new Set<string>()
    for (const t of tests) {
      if (t.code) set.add(t.code.trim().toUpperCase())
      if (t.name) set.add(t.name.trim().toLowerCase())
    }
    return set
  }, [tests])

  const filteredClinicTests = useMemo(() => {
    const q = query.trim().toLowerCase()
    return tests.filter((t) => {
      if (categoryFilter !== 'all' && (t.category || 'lab') !== categoryFilter) return false
      if (!q) return true
      return (
        t.name.toLowerCase().includes(q) ||
        (t.code && t.code.toLowerCase().includes(q)) ||
        (t.sampleType && t.sampleType.toLowerCase().includes(q))
      )
    })
  }, [tests, query, categoryFilter])

  const masterSuggestions = useMemo(() => {
    const q = query.trim()
    const list = searchMasterCatalog(q, categoryFilter === 'all' ? undefined : categoryFilter)
    return list
      .filter(
        (item) =>
          !existingKeys.has(item.code.toUpperCase()) && !existingKeys.has(item.name.toLowerCase()),
      )
      .slice(0, q ? 18 : 6)
  }, [query, categoryFilter, existingKeys])

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <SlidersHorizontal className="w-5 h-5 text-primary" />
            <span>إعدادات التحاليل والأشعة ودليل الأسعار</span>
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            أضف وعدّل تحاليل المعمل وفحوصات الأشعة وأسعارها، أو استورد باقات كاملة حسب التخصص الطبي بضغطة زر.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => handleImportSpecialty('ALL')}
          disabled={importingId !== null}
          className="rounded-xl text-xs font-bold gap-1.5 shadow-sm cursor-pointer"
        >
          <PackagePlus className="w-4 h-4" />
          <span>{importingId === 'ALL' ? 'جاري الاستيراد...' : 'إضافة الدليل الطبي الشامل تلقائياً'}</span>
        </Button>
      </div>

      {/* Add / Edit Form */}
      <form onSubmit={handleSaveItem} className="yalla-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-black flex items-center gap-2">
            <Plus className="w-4 h-4 text-primary" />
            <span>{editingId ? 'تعديل بند في الدليل' : 'إضافة تحليل أو أشعة جديدة'}</span>
          </h2>
          {editingId && (
            <Button type="button" size="sm" variant="ghost" onClick={resetForm} className="text-xs h-7">
              إلغاء التعديل
            </Button>
          )}
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="space-y-1 sm:col-span-2">
            <Label className="text-[11px] font-bold">اسم التحليل أو فحص الأشعة</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: صورة دم كاملة (CBC) أو سونار على البطن"
              className="h-9 text-xs"
              required
            />
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] font-bold">التصنيف</Label>
            <select
              value={category}
              onChange={(e) => {
                const c = e.target.value === 'radiology' ? 'radiology' : 'lab'
                setCategory(c)
                if (c === 'radiology') setSampleType('أشعة')
                else setSampleType('دم')
              }}
              className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs font-bold"
            >
              <option value="lab">تحليل طبي (Lab)</option>
              <option value="radiology">أشعة تشخيصية (Radiology)</option>
            </select>
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] font-bold">السعر (ج.م)</Label>
            <Input
              type="number"
              min="0"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className="h-9 text-xs font-mono"
              dir="ltr"
              required
            />
          </div>

          <div className="space-y-1">
            <Label className="text-[11px] font-bold">الكود المختصر</Label>
            <Input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="مثال: CBC"
              className="h-9 text-xs font-mono"
              dir="ltr"
            />
          </div>

          {category === 'radiology' ? (
            <div className="space-y-1">
              <Label className="text-[11px] font-bold">نوع الأشعة (Modality)</Label>
              <select
                value={modality}
                onChange={(e) => setModality(e.target.value)}
                className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs font-bold"
              >
                <option value="X-Ray">X-Ray</option>
                <option value="Ultrasound">Ultrasound</option>
                <option value="Doppler">Doppler</option>
                <option value="Echo">Echo</option>
                <option value="CT">CT</option>
                <option value="MRI">MRI</option>
                <option value="Panorama">Panorama</option>
              </select>
            </div>
          ) : (
            <div className="space-y-1">
              <Label className="text-[11px] font-bold">نوع العينة</Label>
              <Input
                value={sampleType}
                onChange={(e) => setSampleType(e.target.value)}
                placeholder="دم / بول / براز"
                className="h-9 text-xs"
              />
            </div>
          )}

          <div className="space-y-1">
            <Label className="text-[11px] font-bold">مدة ظهور النتيجة</Label>
            <Input
              value={expectedDuration}
              onChange={(e) => setExpectedDuration(e.target.value)}
              placeholder="مثال: 4 ساعات"
              className="h-9 text-xs"
            />
          </div>

          <div className="flex items-end gap-3">
            <label className="flex items-center gap-2 text-xs font-bold cursor-pointer h-9">
              <input
                type="checkbox"
                checked={requiresFasting}
                onChange={(e) => setRequiresFasting(e.target.checked)}
                className="rounded"
              />
              <span>يتطلب صيام</span>
            </label>
          </div>
        </div>

        <div className="flex justify-end">
          <Button type="submit" disabled={saving} className="rounded-xl text-xs font-bold px-6 cursor-pointer">
            {saving ? 'جاري الحفظ...' : editingId ? 'حفظ التعديلات' : 'إضافة إلى الدليل'}
          </Button>
        </div>
      </form>

      {/* Auto-import by Medical Specialty */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-black flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" />
            <span>إضافة تلقائية للتحاليل والأشعة حسب التخصص الطبي</span>
          </h2>
        </div>
        <MotionStagger className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {SPECIALTY_CATALOG_PRESETS.map((preset) => (
            <MotionStaggerItem
              key={preset.id}
              className="yalla-card p-4 flex flex-col justify-between gap-3 hover:border-primary/40 transition-all"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-lg">{preset.icon}</span>
                  <h3 className="text-xs font-black text-foreground">{preset.name}</h3>
                </div>
                <p className="text-[11px] text-muted-foreground leading-relaxed">{preset.description}</p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={importingId !== null}
                onClick={() => handleImportSpecialty(preset.id)}
                className="w-full h-8 rounded-xl text-[11px] font-bold border-primary/30 text-primary hover:bg-primary hover:text-primary-foreground cursor-pointer"
              >
                {importingId === preset.id ? 'جاري الإضافة...' : '+ إضافة باقة التخصص'}
              </Button>
            </MotionStaggerItem>
          ))}
        </MotionStagger>
      </section>

      {/* Search & Filter Clinic Catalog + Master Suggestions */}
      <section className="yalla-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-sm font-black">دليل العيادة الحالي ({tests.length})</h2>
            {(['all', 'lab', 'radiology'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setCategoryFilter(tab)}
                className={`px-3 py-1 rounded-full text-[11px] font-bold transition cursor-pointer ${
                  categoryFilter === tab
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'bg-muted text-muted-foreground hover:text-foreground'
                }`}
              >
                {tab === 'all' ? 'الكل' : tab === 'lab' ? 'التحاليل' : 'الأشعة'}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-muted-foreground absolute right-3 top-2.5" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث بالاسم أو الكود لإيجاد تحاليل وأشعة..."
              className="pr-9 h-9 text-xs"
            />
          </div>
        </div>

        {loading ? (
          <div className="py-8 text-center text-xs text-muted-foreground">جاري تحميل الدليل...</div>
        ) : filteredClinicTests.length === 0 ? (
          <div className="py-6 text-center text-xs text-muted-foreground">
            لا توجد بنود مطابقة في دليل العيادة الحالي. يمكنك إضافتها من الاقتراحات بالأسفل أو من باقات التخصصات.
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <AnimatePresence mode="popLayout">
              {filteredClinicTests.map((t) => (
                <motion.div
                  layout
                  initial={{ opacity: 0, scale: 0.97 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  key={t.id}
                  className="rounded-2xl border border-border p-3.5 flex items-center justify-between gap-2 bg-card hover:border-primary/40 transition"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      {t.category === 'radiology' ? (
                        <ScanLine className="w-3.5 h-3.5 text-primary shrink-0" />
                      ) : (
                        <FlaskConical className="w-3.5 h-3.5 text-primary shrink-0" />
                      )}
                      <p className="text-xs font-black truncate">{t.name}</p>
                    </div>
                    <div className="flex items-center gap-2 mt-1 text-[11px] text-muted-foreground">
                      <span className="font-mono font-bold text-primary">{t.price} ج.م</span>
                      <span>• {t.sampleType || (t.category === 'radiology' ? t.modality : 'دم')}</span>
                      {t.code && <span className="font-mono opacity-75">({t.code})</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      onClick={() => handleEdit(t)}
                      className="h-7 w-7 text-muted-foreground hover:text-primary cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      onClick={() => handleDelete(t.id)}
                      className="h-7 w-7 text-muted-foreground hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        )}

        {/* Smart Search Suggestions from Built-in Master Catalog */}
        {masterSuggestions.length > 0 && (
          <div className="pt-4 border-t border-border space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-black text-primary flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {query.trim()
                    ? `نتائج مطابقة من الدليل الطبي الشامل (${masterSuggestions.length})`
                    : 'اقتراحات سريعة من الدليل الطبي الشامل (اضغط لإضافتها لدليلك)'}
                </span>
              </p>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {masterSuggestions.map((item) => (
                <div
                  key={item.code}
                  className="rounded-xl border border-dashed border-primary/35 bg-primary/5 p-3 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">{item.name}</p>
                    <p className="text-[10px] text-muted-foreground mt-0.5">
                      {item.price} ج.م • {item.category === 'radiology' ? item.modality : item.sampleType}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleQuickAddMasterItem(item)}
                    className="h-7 px-2.5 rounded-lg text-[11px] font-bold shrink-0 cursor-pointer"
                  >
                    + إضافة
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Edit Item Modal (opens in place without scrolling) */}
      <AnimatePresence>
        {editingItem && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setEditingItem(null)}
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleSaveEditModal}
              className="bg-card border border-border rounded-3xl p-5 sm:p-6 w-full max-w-lg shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between border-b border-border pb-3">
                <h3 className="text-sm font-black flex items-center gap-2">
                  <Edit3 className="w-4 h-4 text-primary" />
                  <span>تعديل البند والسعر</span>
                </h3>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  onClick={() => setEditingItem(null)}
                  className="h-8 w-8 rounded-xl"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-[11px] font-bold">اسم التحليل أو فحص الأشعة</Label>
                  <Input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="h-9 text-xs"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-bold">التصنيف</Label>
                  <select
                    value={editCategory}
                    onChange={(e) => {
                      const c = e.target.value === 'radiology' ? 'radiology' : 'lab'
                      setEditCategory(c)
                    }}
                    className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs font-bold"
                  >
                    <option value="lab">تحليل طبي (Lab)</option>
                    <option value="radiology">أشعة تشخيصية (Radiology)</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-bold">السعر (ج.م)</Label>
                  <Input
                    type="number"
                    min="0"
                    value={editPrice}
                    onChange={(e) => setEditPrice(e.target.value)}
                    className="h-9 text-xs font-mono"
                    dir="ltr"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-bold">الكود المختصر</Label>
                  <Input
                    value={editCode}
                    onChange={(e) => setEditCode(e.target.value)}
                    className="h-9 text-xs font-mono"
                    dir="ltr"
                  />
                </div>
                {editCategory === 'radiology' ? (
                  <div className="space-y-1">
                    <Label className="text-[11px] font-bold">نوع الأشعة (Modality)</Label>
                    <select
                      value={editModality}
                      onChange={(e) => setEditModality(e.target.value)}
                      className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs font-bold"
                    >
                      <option value="X-Ray">X-Ray</option>
                      <option value="Ultrasound">Ultrasound</option>
                      <option value="Doppler">Doppler</option>
                      <option value="Echo">Echo</option>
                      <option value="CT">CT</option>
                      <option value="MRI">MRI</option>
                      <option value="Panorama">Panorama</option>
                    </select>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <Label className="text-[11px] font-bold">نوع العينة</Label>
                    <Input
                      value={editSampleType}
                      onChange={(e) => setEditSampleType(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                )}
                <div className="space-y-1">
                  <Label className="text-[11px] font-bold">مدة ظهور النتيجة</Label>
                  <Input
                    value={editDuration}
                    onChange={(e) => setEditDuration(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
                <div className="flex items-end">
                  <label className="flex items-center gap-2 text-xs font-bold cursor-pointer h-9">
                    <input
                      type="checkbox"
                      checked={editFasting}
                      onChange={(e) => setEditFasting(e.target.checked)}
                      className="rounded"
                    />
                    <span>يتطلب صيام</span>
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <Button type="button" variant="outline" onClick={() => setEditingItem(null)} className="rounded-xl text-xs">
                  إلغاء
                </Button>
                <Button type="submit" disabled={savingEdit} className="rounded-xl text-xs font-bold px-5 cursor-pointer">
                  {savingEdit ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                </Button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
