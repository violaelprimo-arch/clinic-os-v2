'use client'

import React, { use, useEffect, useMemo, useState } from 'react'
import { Edit3, FlaskConical, PackagePlus, Plus, ScanLine, SlidersHorizontal, Trash2 } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'
import {
  MASTER_LAB_AND_RADIOLOGY_CATALOG,
  SPECIALTY_CATALOG_PRESETS,
  searchMasterCatalog,
  type MasterCatalogItem,
} from '@/lib/lab-templates'
import type { LabTestDefinition } from '@/lib/clinic-erp'
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import {
  LabCard, LabEmpty, LabError, LabHeader, LabPill, LabSearch, LabSkeleton, LabStats, LabTable, LabTabs,
  labButton, labSelect, useLabText,
} from '@/components/clinic/lab/LabKit'
import { RADIOLOGY_MODALITIES } from '@/components/clinic/lab/LabBookingModal'

export default function LabCatalogSettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const { L, isRtl, dir, money } = useLabText()
  const [failed, setFailed] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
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
      setFailed(!res.ok)
      if (res.ok) {
        setTests((data.tests || []) as LabTestDefinition[])
      }
    } catch {
      setFailed(true)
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
      setFormOpen(false)
      await loadTests()
    } catch {
      toast.error('تعذر الاتصال بالخادم')
    } finally {
      setSaving(false)
    }
  }

  const openForm = (t?: LabTestDefinition) => {
    resetForm()
    if (t) {
      setEditingId(t.id)
      setName(t.name)
      setCode(t.code || '')
      setCategory(t.category === 'radiology' ? 'radiology' : 'lab')
      setModality(t.modality || 'X-Ray')
      setSampleType(t.sampleType || (t.category === 'radiology' ? 'أشعة' : 'دم'))
      setPrice(String(t.price ?? 0))
      setExpectedDuration(t.expectedDuration || '24 ساعة')
      setRequiresFasting(Boolean(t.requiresFasting))
    }
    setFormOpen(true)
  }

  const handleDelete = async ({ id: testId, name: testName }: LabTestDefinition) => {
    const sure = await confirmDialog({
      title: L(`حذف ${testName}؟`, `Delete ${testName}?`),
      description: L('هيتشال من الدليل. الطلبات القديمة مش هتتأثر.', 'It leaves the catalog. Past orders are not affected.'),
      confirmLabel: L('حذف', 'Delete'),
      tone: 'danger',
    })
    if (!sure) return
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

  const labCount = tests.filter((t) => t.category !== 'radiology').length

  return (
    <div className="space-y-5">
      <LabHeader icon={SlidersHorizontal} title={L('دليل التحاليل والأسعار', 'Tests and prices')} hint={L('اللي بيتحجز من المعمل وسعره. ضيف بند، أو نزّل باقة تخصص كاملة.', 'What can be booked and its price. Add one, or load a whole specialty.')}>
        <button type="button" onClick={() => setImportOpen(true)} className={labButton.outline}><PackagePlus className="h-4 w-4" />{L('باقات جاهزة', 'Ready packages')}</button>
        <button type="button" onClick={() => openForm()} className={labButton.primary}><Plus className="h-4 w-4" />{L('بند جديد', 'New item')}</button>
      </LabHeader>
      {failed && <LabError blocking={!tests.length} onRetry={() => void loadTests()} />}
      <LabStats items={[
        { label: L('كل البنود', 'All items'), value: tests.length, tone: 'primary' },
        { label: L('تحاليل', 'Lab tests'), value: labCount, tone: 'emerald' },
        { label: L('أشعة', 'Radiology'), value: tests.length - labCount, tone: 'amber' },
      ]} />

      <LabCard bodyClass="">
        <div className="flex flex-wrap items-center gap-3 border-b border-border/70 p-4">
          <LabTabs label={L('النوع', 'Type')} value={categoryFilter} onChange={setCategoryFilter} options={[{ id: 'all', label: L('الكل', 'All') }, { id: 'lab', label: L('تحاليل', 'Lab tests') }, { id: 'radiology', label: L('أشعة', 'Radiology') }]} />
          <LabSearch value={query} onChange={setQuery} placeholder={L('ابحث بالاسم أو الكود', 'Search name or code')} className="sm:ms-auto" />
        </div>
        {loading ? <LabSkeleton /> : !filteredClinicTests.length ? (
          <LabEmpty
            icon={FlaskConical}
            title={query ? L('مش موجود في دليلك', 'Not in your catalog') : L('الدليل فاضي', 'The catalog is empty')}
            hint={query ? L('شوف الاقتراحات تحت أو ضيفه بنفسك.', 'See the suggestions below or add it yourself.') : L('نزّل باقة التخصص بتاعك وعدّل الأسعار بعدها.', 'Load your specialty package, then adjust prices.')}
            action={<button type="button" onClick={() => (query ? openForm() : setImportOpen(true))} className={labButton.primary}>{query ? L('بند جديد', 'New item') : L('باقات جاهزة', 'Ready packages')}</button>}
          />
        ) : (
          <LabTable minWidth="42rem" head={[{ label: L('الاسم', 'Name') }, { label: L('الكود', 'Code') }, { label: L('العينة أو الجهاز', 'Sample or modality') }, { label: L('المدة', 'Time') }, { label: L('السعر', 'Price') }, { label: '', align: 'end' }]}>
            {filteredClinicTests.map((t) => (
              <tr key={t.id} className="hover:bg-secondary/40">
                <td className="py-3 pe-3 ps-5">
                  <span className="flex items-center gap-2.5 text-sm font-black">
                    {t.category === 'radiology' ? <ScanLine className="h-4 w-4 shrink-0 text-primary" /> : <FlaskConical className="h-4 w-4 shrink-0 text-primary" />}{t.name}
                    {t.requiresFasting && <LabPill className="bg-amber-500/12 text-amber-700 dark:text-amber-300">{L('صيام', 'Fasting')}</LabPill>}
                  </span>
                </td>
                <td className="px-3 py-3 font-mono text-muted-foreground"><span dir="ltr">{t.code || '-'}</span></td>
                <td className="px-3 py-3 text-muted-foreground">{t.category === 'radiology' ? t.modality || t.sampleType : t.sampleType || L('دم', 'Blood')}</td>
                <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">{t.expectedDuration || '-'}</td>
                <td className="whitespace-nowrap px-3 py-3 text-sm font-black tabular-nums">{money(t.price)}</td>
                <td className="whitespace-nowrap py-3 pe-4 ps-3 text-end">
                  <button type="button" aria-label={L(`تعديل ${t.name}`, `Edit ${t.name}`)} onClick={() => openForm(t)} className="inline-grid h-10 w-10 cursor-pointer place-items-center rounded-xl text-muted-foreground hover:bg-secondary hover:text-primary"><Edit3 className="h-4 w-4" /></button>
                  <button type="button" aria-label={L(`حذف ${t.name}`, `Delete ${t.name}`)} onClick={() => void handleDelete(t)} className="inline-grid h-10 w-10 cursor-pointer place-items-center rounded-xl text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button>
                </td>
              </tr>
            ))}
          </LabTable>
        )}
      </LabCard>

      {!loading && masterSuggestions.length > 0 && (
        <LabCard icon={PackagePlus} title={query.trim() ? L('موجود في الدليل الطبي الجاهز', 'Found in the ready medical list') : L('اقتراحات تضيفها لدليلك', 'Suggestions for your catalog')}>
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {masterSuggestions.map((item) => (
              <li key={item.code} className="flex items-center gap-3 rounded-2xl border border-dashed border-border p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-black">{item.name}</p>
                  <p className="mt-0.5 text-[0.6875rem] text-muted-foreground">{money(item.price)} • {item.category === 'radiology' ? item.modality : item.sampleType}</p>
                </div>
                <button type="button" onClick={() => void handleQuickAddMasterItem(item)} className={labButton.soft}><Plus className="h-3.5 w-3.5" />{L('إضافة', 'Add')}</button>
              </li>
            ))}
          </ul>
        </LabCard>
      )}

      <Modal open={formOpen} onClose={() => setFormOpen(false)} size="md" mobile="fullscreen" dir={dir}>
        <ModalHeader icon={editingId ? <Edit3 /> : <Plus />} title={editingId ? L('تعديل البند', 'Edit item') : L('بند جديد في الدليل', 'New catalog item')} />
        <form onSubmit={handleSaveItem} className="contents">
          <ModalBody className="space-y-4">
            <LabTabs
              label={L('النوع', 'Type')}
              value={category}
              onChange={(c) => { setCategory(c); setSampleType(c === 'radiology' ? 'أشعة' : 'دم') }}
              options={[{ id: 'lab', label: L('تحليل', 'Lab test') }, { id: 'radiology', label: L('أشعة', 'Radiology') }]}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="cat-name" className="text-xs font-bold">{L('الاسم', 'Name')}</Label>
                <Input id="cat-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder={L('مثال: صورة دم كاملة', 'e.g. Complete blood count')} className="h-11 text-sm" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cat-price" className="text-xs font-bold">{L('السعر', 'Price')}</Label>
                <Input id="cat-price" type="number" min="0" step="any" required value={price} onChange={(e) => setPrice(e.target.value)} className="h-11 text-sm" dir="ltr" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cat-code" className="text-xs font-bold">{L('الكود المختصر', 'Short code')}</Label>
                <Input id="cat-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="CBC" className="h-11 text-sm" dir="ltr" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cat-sample" className="text-xs font-bold">{category === 'radiology' ? L('نوع الجهاز', 'Modality') : L('نوع العينة', 'Sample type')}</Label>
                {category === 'radiology' ? (
                  <select id="cat-sample" value={modality} onChange={(e) => setModality(e.target.value)} className={`${labSelect} h-11 w-full`}>
                    {RADIOLOGY_MODALITIES.map((m) => <option key={m.id} value={m.id}>{isRtl ? m.ar : m.en}</option>)}
                  </select>
                ) : <Input id="cat-sample" value={sampleType} onChange={(e) => setSampleType(e.target.value)} className="h-11 text-sm" />}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cat-time" className="text-xs font-bold">{L('النتيجة بتطلع بعد', 'Result ready after')}</Label>
                <Input id="cat-time" value={expectedDuration} onChange={(e) => setExpectedDuration(e.target.value)} className="h-11 text-sm" />
              </div>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-bold">
                <input type="checkbox" className="h-4 w-4 accent-[var(--primary)]" checked={requiresFasting} onChange={(e) => setRequiresFasting(e.target.checked)} />{L('محتاج صيام', 'Needs fasting')}
              </label>
            </div>
          </ModalBody>
          <ModalFooter>
            <button type="button" onClick={() => setFormOpen(false)} className={`${labButton.outline} h-11`}>{L('إلغاء', 'Cancel')}</button>
            <button type="submit" disabled={saving} className={`${labButton.primary} h-11 px-6`}>{saving ? L('جاري الحفظ...', 'Saving...') : L('حفظ', 'Save')}</button>
          </ModalFooter>
        </form>
      </Modal>

      <Modal open={importOpen} onClose={() => setImportOpen(false)} size="lg" mobile="fullscreen" dir={dir}>
        <ModalHeader icon={<PackagePlus />} title={L('باقات جاهزة حسب التخصص', 'Ready packages by specialty')} description={L('بتضيف الناقص بس، ومش بتغير أسعارك الحالية.', 'Adds only what is missing and keeps your current prices.')} />
        <ModalBody>
          <ul className="grid gap-3 sm:grid-cols-2">
            {SPECIALTY_CATALOG_PRESETS.map((preset) => (
              <li key={preset.id} className="flex items-center gap-3 rounded-2xl border border-border/70 p-4">
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-black">{preset.name}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{preset.description}</p>
                </div>
                <button type="button" disabled={importingId !== null} onClick={() => void handleImportSpecialty(preset.id)} className={`${labButton.soft} h-10`}>{importingId === preset.id ? L('جاري...', 'Adding...') : L('إضافة', 'Add')}</button>
              </li>
            ))}
          </ul>
        </ModalBody>
        <ModalFooter>
          <button type="button" disabled={importingId !== null} onClick={() => void handleImportSpecialty('ALL')} className={`${labButton.primary} h-11`}>{importingId === 'ALL' ? L('جاري الإضافة...', 'Adding...') : L(`إضافة الدليل كله (${MASTER_LAB_AND_RADIOLOGY_CATALOG.length} بند)`, `Add the full list (${MASTER_LAB_AND_RADIOLOGY_CATALOG.length} items)`)}</button>
        </ModalFooter>
      </Modal>
    </div>
  )
}
