'use client'

import { useState } from 'react'
import {
  Award, Bot, Building2, Check, Crown, Edit, Gem, Loader2, Package, Plus, Rocket, ShieldCheck, Sparkles, Star,
  Stethoscope, Trash2, X, Zap,
} from 'lucide-react'
import { addDoc, collection, deleteDoc, doc, updateDoc } from 'firebase/firestore'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { Modal, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { MediaUploader } from '@/components/common/MediaUploader'
import { useLanguage } from '@/context/LanguageContext'
import { db } from '@/lib/firebase'
import { OWNER_FEATURES, planFeatureValues } from '@/lib/feature-registry'
import { ownerFeaturesRequest } from '@/lib/owner-api'
import {
  autoSixMonths, autoYearly, planFormToDoc, planPrices, planToForm, savingPercent, setPlanFeature, type PlanForm,
} from '@/lib/owner-plan-form'
import { FeatureSwitchList } from './FeatureSwitchList'
import { OwnerField, OwnerSection, OwnerSegmented, OwnerToggle, ownerControl } from './OwnerFormParts'

const ICONS = [
  { id: 'crown', ar: 'تاج', en: 'Crown', Icon: Crown },
  { id: 'sparkles', ar: 'نجوم', en: 'Sparkles', Icon: Sparkles },
  { id: 'zap', ar: 'برق', en: 'Lightning', Icon: Zap },
  { id: 'gem', ar: 'جوهرة', en: 'Gem', Icon: Gem },
  { id: 'rocket', ar: 'صاروخ', en: 'Rocket', Icon: Rocket },
  { id: 'shield', ar: 'درع', en: 'Shield', Icon: ShieldCheck },
  { id: 'stethoscope', ar: 'سماعة', en: 'Stethoscope', Icon: Stethoscope },
  { id: 'building', ar: 'مبنى', en: 'Building', Icon: Building2 },
  { id: 'star', ar: 'نجمة', en: 'Star', Icon: Star },
  { id: 'award', ar: 'وسام', en: 'Medal', Icon: Award },
]
const COLORS = ['#087CF4', '#02CFF3', '#F59E0B', '#8B5CF6', '#2563EB', '#E11D48', '#059669', '#4F46E5', '#334155']

type Cycle = 'monthly' | 'sixMonths' | 'yearly'
const CYCLE_MONTHS: Record<Cycle, number> = { monthly: 1, sixMonths: 6, yearly: 12 }

function PlanIcon({ logoUrl, icon, color }: { logoUrl?: string; icon?: string; color?: string }) {
  if (logoUrl) {
    return <img src={logoUrl} alt="" className="size-11 shrink-0 rounded-xl border border-slate-200 bg-white object-contain p-1" />
  }
  const Icon = ICONS.find((x) => x.id === (icon || '').toLowerCase())?.Icon || Crown
  return (
    <span className="grid size-11 shrink-0 place-items-center rounded-xl text-white" style={{ backgroundColor: color || '#087CF4' }}>
      <Icon className="size-5" />
    </span>
  )
}

export function OwnerPackages({ packages, clinics, platformHidden, showPlans, onShowPlans, togglingPlans }: {
  packages: any[]
  clinics: any[]
  platformHidden: string[]
  showPlans: boolean
  onShowPlans: (on: boolean) => void
  togglingPlans: boolean
}) {
  const { isRtl, tDynamic } = useLanguage()
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const money = (n: number) => `${n.toLocaleString(isRtl ? 'ar-EG' : 'en-US')} ${L('ج.م', 'EGP')}`
  const [cycle, setCycle] = useState<Cycle>('monthly')
  const [editing, setEditing] = useState<{ plan: any | null; key: number } | null>(null)
  const [open, setOpen] = useState(false)

  const edit = (plan: any | null) => {
    setEditing({ plan, key: Date.now() })
    setOpen(true)
  }

  const remove = async (plan: any) => {
    const used = clinics.filter((c) => c.packageId === plan.id || c.packageName === plan.name).length
    const ok = await confirmDialog({
      title: isRtl ? `تحذف باقة «${plan.name}»؟` : `Delete the "${tDynamic(plan.name)}" plan?`,
      description: used
        ? L(`${used} عيادة مشتركة فيها. هتفضل شغالة بمميزاتها الحالية.`, `${used} clinics use it. They keep their current features.`)
        : undefined,
      tone: 'danger',
      confirmLabel: L('احذف الباقة', 'Delete plan'),
    })
    if (!ok) return
    try {
      await deleteDoc(doc(db, 'packages', plan.id))
      toast.success(L('الباقة اتحذفت', 'Plan deleted'))
    } catch {
      toast.error(L('الباقة متحذفتش، جرّب تاني', 'The plan was not deleted. Try again.'))
    }
  }

  return (
    <div className="space-y-4" data-owner-page="packages">
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-card lg:flex-row lg:items-center">
        <div className="lg:w-96">
          <OwnerSegmented<Cycle>
            label={L('مدة الاشتراك', 'Billing period')}
            value={cycle}
            onChange={setCycle}
            options={[
              { id: 'monthly', label: L('شهري', 'Monthly') },
              { id: 'sixMonths', label: L('6 شهور', '6 months') },
              { id: 'yearly', label: L('سنوي', 'Yearly') },
            ]}
          />
        </div>
        <label className="flex min-h-10 cursor-pointer items-center gap-3 text-sm font-bold text-[#061A38] dark:text-white lg:ms-auto">
          <Switch checked={showPlans} onCheckedChange={onShowPlans} disabled={togglingPlans} aria-label={L('إظهار الباقات للدكاترة', 'Show plans to doctors')} />
          {L('إظهار الباقات وزر الترقية للدكاترة', 'Show plans and the upgrade button to doctors')}
        </label>
        <Button type="button" data-primary="" onClick={() => edit(null)} className="h-10 cursor-pointer rounded-xl bg-[#087CF4] px-4 text-sm font-black text-white hover:bg-[#0769D1]">
          <Plus className="size-4" />{L('إضافة باقة', 'Add plan')}
        </Button>
      </div>

      {packages.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center dark:border-white/10 dark:bg-card">
          <span className="grid size-12 place-items-center rounded-2xl bg-[#087CF4]/10 text-[#087CF4]"><Package className="size-6" /></span>
          <p className="text-sm font-black text-[#061A38] dark:text-white">{L('مفيش باقات لسه', 'No plans yet')}</p>
          <p className="text-xs text-slate-500">{L('ضيف أول باقة وحدد سعرها ومميزاتها', 'Add the first plan with its price and features')}</p>
        </div>
      ) : (
        <div className="grid items-stretch gap-x-4 gap-y-6 pt-3 md:grid-cols-2 xl:grid-cols-3">
          {packages.map((plan) => {
            const prices = planPrices(plan)
            const months = CYCLE_MONTHS[cycle]
            const saving = savingPercent(prices[cycle], prices.monthly, months)
            const flags = planFeatureValues(plan)
            const planFeatures = OWNER_FEATURES.filter((x) => !x.notInPlan)
            const included = planFeatures.filter((x) => flags[x.id]).length
            const used = clinics.filter((c) => c.packageId === plan.id || c.packageName === plan.name).length
            const lines: string[] = Array.isArray(plan.features) ? plan.features : []
            const popular = plan.isPopular || plan.isRecommended
            return (
              <article key={plan.id} data-plan={plan.id} className={`relative flex flex-col gap-4 rounded-2xl border-2 bg-white p-5 dark:bg-card ${popular ? 'border-[#087CF4]' : 'border-slate-200 dark:border-white/10'}`}>
                <div className="flex items-start gap-3">
                  <PlanIcon logoUrl={plan.logoUrl} icon={plan.icon} color={plan.color} />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-base font-black text-[#061A38] dark:text-white">{tDynamic(plan.name)}</h3>
                    {plan.subtitle && <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-slate-500 dark:text-slate-400">{tDynamic(plan.subtitle)}</p>}
                  </div>
                </div>
                {Boolean(plan.badge?.trim()) && (
                  <span className="absolute -top-3.5 end-5 max-w-[80%] truncate rounded-lg bg-[#087CF4] px-2.5 py-1 text-xs font-bold text-white">{tDynamic(plan.badge.trim())}</span>
                )}
                <div>
                  <p className="text-3xl font-black tabular-nums text-[#061A38] dark:text-white">{money(prices[cycle])}</p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {cycle === 'monthly'
                      ? L('كل شهر', 'per month')
                      : `${L('يعني', 'Equals')} ${money(Math.round(prices[cycle] / months))} ${L('في الشهر', 'per month')}${saving ? L(`، توفير ${saving}%`, `, saves ${saving}%`) : ''}`}
                  </p>
                </div>
                <dl className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-center dark:bg-white/5">
                  {[
                    { label: L('ردود الذكاء', 'AI replies'), value: plan.allowAi === false ? L('مقفول', 'Off') : (plan.aiResponsesLimit || 100).toLocaleString(isRtl ? 'ar-EG' : 'en-US') },
                    { label: L('الفروع', 'Branches'), value: plan.allowBranches === false ? 1 : plan.maxBranches || 1 },
                    { label: L('العيادات', 'Clinics'), value: used },
                  ].map((x) => (
                    <div key={x.label}>
                      <dt className="text-xs text-slate-500 dark:text-slate-400">{x.label}</dt>
                      <dd className="mt-0.5 text-sm font-black tabular-nums text-[#061A38] dark:text-white">{x.value}</dd>
                    </div>
                  ))}
                </dl>
                <ul className="flex-1 space-y-2">
                  {lines.slice(0, 6).map((line, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm text-slate-600 dark:text-slate-300">
                      <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" /><span>{tDynamic(line)}</span>
                    </li>
                  ))}
                  {lines.length > 6 && <li className="ps-6 text-xs font-bold text-slate-500">{L(`و${lines.length - 6} كمان`, `and ${lines.length - 6} more`)}</li>}
                </ul>
                <div className="flex items-center gap-2 border-t border-slate-100 pt-4 dark:border-white/10">
                  <span className="flex-1 text-xs text-slate-500 dark:text-slate-400">{L(`${included} من ${planFeatures.length} ميزة شغالة`, `${included} of ${planFeatures.length} features on`)}</span>
                  <Button type="button" variant="outline" onClick={() => edit(plan)} className="h-9 cursor-pointer rounded-xl text-sm font-bold"><Edit className="size-4" />{L('تعديل', 'Edit')}</Button>
                  <Button type="button" variant="ghost" size="icon" onClick={() => remove(plan)} aria-label={`${L('حذف', 'Delete')} ${tDynamic(plan.name)}`} className="size-9 cursor-pointer text-slate-500 hover:text-rose-600"><Trash2 className="size-4" /></Button>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {editing && (
        <PlanEditor key={editing.key} plan={editing.plan} open={open} onClose={() => setOpen(false)} platformHidden={platformHidden} />
      )}
    </div>
  )
}

function PlanEditor({ plan, open, onClose, platformHidden }: { plan: any | null; open: boolean; onClose: () => void; platformHidden: string[] }) {
  const { isRtl, dir } = useLanguage()
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const [initial] = useState(() => planToForm(plan))
  const [form, setForm] = useState<PlanForm>(initial)
  const [line, setLine] = useState('')
  const [saving, setSaving] = useState(false)
  const set = <K extends keyof PlanForm>(key: K, value: PlanForm[K]) => setForm((f) => ({ ...f, [key]: value }))
  const dirty = JSON.stringify(form) !== JSON.stringify(initial)

  const addLine = () => {
    const lines = line.split('\n').map((x) => x.trim()).filter(Boolean)
    if (!lines.length) return
    set('features', [...form.features, ...lines])
    setLine('')
  }

  const fillPrices = () => {
    const monthly = Number(form.monthly) || 0
    if (monthly <= 0) return toast.error(L('اكتب السعر الشهري الأول', 'Enter the monthly price first'))
    setForm((f) => ({ ...f, sixMonths: String(autoSixMonths(monthly)), yearly: String(autoYearly(monthly)) }))
  }

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!form.name.trim()) return toast.error(L('اكتب اسم الباقة', 'Enter the plan name'))
    setSaving(true)
    const now = new Date().toISOString()
    try {
      const data = { ...planFormToDoc(form), updatedAt: now }
      if (plan) {
        await updateDoc(doc(db, 'packages', plan.id), data)
        // Clinics on this plan follow it; what was set for one clinic stays.
        await ownerFeaturesRequest({
          scope: 'plan',
          packageId: plan.id,
          previous: { name: plan.name, maxBranches: plan.maxBranches ?? 1, featureFlags: planFeatureValues(plan) },
        }).catch(() => {
          toast.warning(L('الباقة اتحفظت، بس عياداتها متحدثتش. احفظ تاني.', 'The plan was saved, but its clinics were not updated. Save again.'))
        })
      } else {
        await addDoc(collection(db, 'packages'), { ...data, createdAt: now })
      }
      toast.success(plan ? L('الباقة اتحفظت', 'Plan saved') : L('الباقة اتضافت', 'Plan added'))
      onClose()
    } catch {
      toast.error(L('الباقة متحفظتش، جرّب تاني', 'The plan was not saved. Try again.'))
    } finally {
      setSaving(false)
    }
  }

  const number = (key: 'monthly' | 'sixMonths' | 'yearly' | 'originalPrice' | 'aiLimit' | 'maxBranches', label: string, hint = '', required = false) => (
    <OwnerField label={label} hint={hint}>
      <Input type="number" inputMode="numeric" min={key === 'maxBranches' ? 1 : 0} dir="ltr" required={required} value={form[key]} onChange={(e) => set(key, e.target.value)} aria-label={label} className={`${ownerControl} tabular-nums`} />
    </OwnerField>
  )
  const text = (key: 'name' | 'subtitle' | 'badge' | 'discountBadge', label: string, hint = '') => (
    <OwnerField label={label} hint={hint}>
      <Input value={form[key]} maxLength={160} required={key === 'name'} onChange={(e) => set(key, e.target.value)} aria-label={label} className={ownerControl} />
    </OwnerField>
  )
  const monthly = Number(form.monthly) || 0
  const savingHint = (value: string, months: number) => {
    const percent = savingPercent(Number(value) || 0, monthly, months)
    return percent ? L(`توفير ${percent}% عن الشهري`, `Saves ${percent}% over monthly`) : ''
  }

  return (
    <Modal open={open} onClose={onClose} size="xl" mobile="fullscreen" dir={dir} dirty={dirty} dismissible={!saving}>
      <ModalHeader icon={<Package />} title={plan ? L('تعديل الباقة', 'Edit plan') : L('باقة جديدة', 'New plan')} description={L('اكتب بالعربي، والإنجليزي بيتترجم لوحده', 'Write in Arabic; the English is translated for you')} />
      <form onSubmit={save} className="contents">
        <div className="yc-body space-y-4">
          <OwnerSection title={L('الاسم والسعر', 'Name and price')} icon={Package} action={(
            <Button type="button" variant="outline" onClick={fillPrices} className="h-9 cursor-pointer rounded-xl text-sm font-bold">{L('احسب 6 شهور والسنوي', 'Work out 6 months and yearly')}</Button>
          )}>
            <div className="grid gap-4 sm:grid-cols-2">
              {text('name', L('اسم الباقة', 'Plan name'))}
              {text('subtitle', L('وصف قصير', 'Short description'))}
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              {number('monthly', L('السعر الشهري', 'Monthly price'), '', true)}
              {number('sixMonths', L('سعر 6 شهور', '6-month price'), savingHint(form.sixMonths, 6), true)}
              {number('yearly', L('السعر السنوي', 'Yearly price'), savingHint(form.yearly, 12), true)}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {number('aiLimit', L('ردود المساعد الذكي في الشهر', 'AI replies per month'))}
              {number('maxBranches', L('أقصى عدد فروع', 'Most branches'))}
            </div>
          </OwnerSection>

          <OwnerSection title={L('مميزات الباقة', 'Plan features')} icon={Bot} hint={L('اللي يتقفل هنا بيختفي من عيادات الباقة، إلا لو فتحته لعيادة بعينها', 'What is off here is hidden from clinics on this plan, unless you turned it on for one of them')}>
            <FeatureSwitchList planOnly values={form.flags} platformHidden={platformHidden} onChange={(id, on) => setForm((f) => setPlanFeature(f, id, on))} />
          </OwnerSection>

          <OwnerSection collapsible defaultOpen={false} title={L('النقاط المكتوبة على الكارت', 'Lines on the plan card')} icon={Check} summary={L(`${form.features.length} نقطة`, `${form.features.length} lines`)}>
            <ul className="space-y-2">
              {form.features.map((feature, i) => (
                <li key={i} className="flex items-center gap-2">
                  <Input value={feature} onChange={(e) => set('features', form.features.map((x, n) => (n === i ? e.target.value : x)))} aria-label={L(`نقطة ${i + 1}`, `Line ${i + 1}`)} className={ownerControl} />
                  <Button type="button" variant="ghost" size="icon" onClick={() => set('features', form.features.filter((_, n) => n !== i))} aria-label={L('حذف النقطة', 'Remove line')} className="size-10 shrink-0 cursor-pointer text-slate-500 hover:text-rose-600"><X className="size-4" /></Button>
                </li>
              ))}
            </ul>
            <div className="flex items-start gap-2">
              <textarea
                value={line}
                onChange={(e) => setLine(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); addLine() } }}
                rows={1}
                placeholder={L('نقطة جديدة، أو الصق كذا سطر', 'New line, or paste several')}
                aria-label={L('نقطة جديدة', 'New line')}
                className="min-h-10 w-full rounded-xl border border-slate-200 bg-transparent px-3 py-2 text-sm dark:border-white/10"
              />
              <Button type="button" variant="outline" onClick={addLine} className="h-10 shrink-0 cursor-pointer rounded-xl text-sm font-bold"><Plus className="size-4" />{L('إضافة', 'Add')}</Button>
            </div>
          </OwnerSection>

          <OwnerSection collapsible defaultOpen={false} title={L('شكل الكارت والعروض', 'Card look and offers')} icon={Sparkles} summary={form.badge}>
            <OwnerToggle label={L('الباقة المميزة', 'Featured plan')} hint={L('بيتحط لها إطار أزرق عشان تلفت النظر', 'Gets a blue frame so it stands out')} checked={form.popular} onChange={(on) => set('popular', on)} />
            <div className="grid gap-4 sm:grid-cols-3">
              {text('badge', L('شارة فوق الكارت', 'Badge on the card'), L('مثال: الأكثر طلبًا', 'Example: Most popular'))}
              {number('originalPrice', L('السعر قبل الخصم', 'Price before discount'), L('سيبه فاضي لو مفيش خصم', 'Leave empty for no discount'))}
              {text('discountBadge', L('نص الخصم', 'Discount text'))}
            </div>
            <OwnerField label={L('اللون', 'Color')}>
              <div className="flex flex-wrap items-center gap-2">
                {COLORS.map((color) => (
                  <button key={color} type="button" onClick={() => set('color', color)} aria-label={color} aria-pressed={form.color === color} className={`grid size-9 cursor-pointer place-items-center rounded-xl ${form.color === color ? 'ring-2 ring-[#061A38] ring-offset-2 dark:ring-white' : ''}`} style={{ backgroundColor: color }}>
                    {form.color === color && <Check className="size-4 text-white" />}
                  </button>
                ))}
                <input type="color" value={form.color} onChange={(e) => set('color', e.target.value)} aria-label={L('لون تاني', 'Another color')} className="h-9 w-12 cursor-pointer rounded-xl border border-slate-200 bg-white p-1" />
              </div>
            </OwnerField>
            <OwnerField label={L('الأيقونة', 'Icon')}>
              <div className="flex flex-wrap gap-2">
                {ICONS.map(({ id, ar, en, Icon }) => (
                  <button key={id} type="button" onClick={() => set('icon', id)} aria-label={L(ar, en)} title={L(ar, en)} aria-pressed={form.icon === id} className={`grid size-10 cursor-pointer place-items-center rounded-xl border ${form.icon === id ? 'border-[#087CF4] bg-[#087CF4]/10 text-[#087CF4]' : 'border-slate-200 text-slate-500 hover:border-slate-300 dark:border-white/10'}`}>
                    <Icon className="size-5" />
                  </button>
                ))}
              </div>
            </OwnerField>
            <MediaUploader label={L('أو صورة بدل الأيقونة', 'Or an image instead of the icon')} value={form.logoUrl} onChange={(v) => set('logoUrl', v)} folder="logos" />
          </OwnerSection>
        </div>
        <ModalFooter>
          <Button type="button" variant="outline" disabled={saving} onClick={onClose} className="h-11 cursor-pointer rounded-xl px-5 text-sm font-bold">{L('إلغاء', 'Cancel')}</Button>
          <Button type="submit" disabled={saving} className="h-11 cursor-pointer rounded-xl bg-[#087CF4] px-6 text-sm font-black text-white hover:bg-[#0769D1]">
            {saving && <Loader2 className="size-4 animate-spin" />}{L('حفظ الباقة', 'Save plan')}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}
