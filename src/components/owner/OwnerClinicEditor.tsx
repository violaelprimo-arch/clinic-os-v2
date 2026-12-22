'use client'

import { useMemo, useState, type FormEvent } from 'react'
import {
  Banknote, Bot, Building, CalendarClock, ChevronLeft, CreditCard, FileSignature, KeyRound, ListOrdered,
  Loader2, Palette, Phone, Plus, ShieldCheck, SlidersHorizontal, Stethoscope, Trash2, Tv, UserRound, Users,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { PhoneInputWithCountry } from '@/components/ui/PhoneInputWithCountry'
import { MediaUploader } from '@/components/common/MediaUploader'
import { BookingPageEditor } from '@/components/clinic/BookingPageEditor'
import { LiveViewportPreview } from '@/components/shared/LiveViewportPreview'
import { TvSettingsForm } from '@/components/settings/TvSettingsForm'
import { ASSISTANT_SECTION_OPTIONS, PATIENT_PRIVACY_OPTIONS } from '@/components/settings/AssistantAccountModal'
import { useLanguage } from '@/context/LanguageContext'
import { doctorDisplayName } from '@/lib/utils'
import { planFeatureValue } from '@/lib/feature-registry'
import { EDITOR_WEEK, applyPlanToForm, isFormDirty, type ClinicForm } from '@/lib/owner-clinic-form'
import { FeatureSwitchList } from './FeatureSwitchList'
import { OwnerField, OwnerSection, OwnerSegmented, OwnerToggle, ownerControl, ownerSelect } from './OwnerFormParts'

type Step = 'clinic' | 'work' | 'plan' | 'design'

export interface OwnerClinicEditorProps {
  /** Clinic being edited; null for a new one. */
  clinic: any | null
  initial: ClinicForm
  packages: any[]
  requests: any[]
  requestId: string | null
  platformHidden: string[]
  branches: any[]
  saving: boolean
  onPickRequest: (request: any) => void
  onSave: (form: ClinicForm) => void
  onCancel: () => void
  onResetAiCount: (clinicId: string) => void
  onManageBranches: (clinic: any) => void
}

/** Owner's clinic editor: every setting of a clinic in four steps, with one save bar that is always in view. */
export function OwnerClinicEditor(props: OwnerClinicEditorProps) {
  const { clinic, initial, packages, requests, requestId, platformHidden, branches, saving } = props
  const { isRtl, dir, tDynamic } = useLanguage()
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const currency = L('ج.م', 'EGP')
  const [form, setForm] = useState<ClinicForm>(initial)
  const [step, setStep] = useState<Step>('clinic')
  const [ruleService, setRuleService] = useState('')

  const set = <K extends keyof ClinicForm>(key: K, value: ClinicForm[K]) => setForm((f) => ({ ...f, [key]: value }))
  const dirty = isFormDirty(form, initial)
  const plan = packages.find((p) => p.name === form.packageName) || null
  const custom = plan ? Object.keys(form.features).filter((id) => !id.startsWith('settings.') && form.features[id] !== planFeatureValue(plan, id)) : []

  const steps: { id: Step; label: string; hint: string }[] = [
    { id: 'clinic', label: L('بيانات العيادة', 'Clinic details'), hint: L('الطبيب والتواصل والدخول', 'Doctor, contact and logins') },
    { id: 'work', label: L('المواعيد والخدمات', 'Hours & services'), hint: L('الجدول والأسعار والدفع', 'Schedule, prices and payment') },
    { id: 'plan', label: L('الباقة والمميزات', 'Plan & features'), hint: L('الاشتراك وما يظهر للعيادة', 'Subscription and what the clinic sees') },
    { id: 'design', label: L('الشكل والطباعة', 'Look & print'), hint: L('الهوية وصفحة الحجز والروشتة', 'Branding, booking page and prescription') },
  ]

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const missing: [boolean, Step, string][] = [
      [!form.doctorName.trim(), 'clinic', L('اكتب اسم الطبيب', "Enter the doctor's name")],
      [!form.clinicName.trim(), 'clinic', L('اكتب اسم العيادة', 'Enter the clinic name')],
      [!form.slug.trim(), 'clinic', L('اكتب رابط العيادة', 'Enter the clinic link')],
      [!form.phones.some((p) => p.phone.trim()), 'clinic', L('اكتب رقم العيادة', 'Enter the clinic number')],
      [!clinic && (!form.doctorPassword || (!form.doctorEmail.trim() && !form.doctorUsername.trim())), 'clinic', L('اكتب كلمة مرور الطبيب واسم مستخدم أو بريد', "Enter the doctor's password and a username or email")],
      [form.weeklySchedule.some((d) => d.isOpen && (!d.start || !d.end)), 'work', L('كمّل ساعات أيام العمل', 'Complete the working hours')],
    ]
    const first = missing.find(([bad]) => bad)
    if (first) {
      setStep(first[1])
      toast.error(first[2])
      return
    }
    props.onSave(form)
  }

  const leave = async () => {
    if (dirty && !(await confirmDialog({
      title: L('تخرج من غير حفظ؟', 'Leave without saving?'),
      description: L('التعديلات اللي عملتها هتضيع.', 'Your changes will be lost.'),
      confirmLabel: L('خروج', 'Leave'),
      tone: 'warning',
    }))) return
    props.onCancel()
  }

  const preview = useMemo(() => ({
    ...(clinic || {}),
    id: clinic?.id || 'preview-clinic',
    slug: form.slug || 'demo',
    clinicName: form.clinicName || L('اسم العيادة', 'Clinic name'),
    doctorName: form.doctorName || L('اسم الطبيب', 'Doctor name'),
    doctorTitle: form.doctorTitle,
    specialty: form.specialty,
    certificationTitle: form.certificationTitle,
    heroSubtitle: form.heroSubtitle,
    heroImage: form.heroImage,
    logoUrl: form.logoUrl,
    primaryColor: form.primaryColor,
    secondaryColor: form.secondaryColor,
    clinicPhone: form.phones[0]?.phone || form.doctorPhone,
    clinicAddress: form.clinicAddress,
    mapsLink: form.mapsLink,
    isActive: form.isActive,
    services: form.services,
    showPrices: form.showPrices,
    hidePrices: !form.showPrices,
    weeklySchedule: form.weeklySchedule,
    bookingAvailability: form.bookingAvailability,
    featureOverrides: form.features,
    platformHiddenFeatures: platformHidden,
    bookingPageConfig: form.bookingPageConfig,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [clinic, form, platformHidden, isRtl])

  const setDay = (index: number, patch: Partial<ClinicForm['weeklySchedule'][number]>) =>
    set('weeklySchedule', form.weeklySchedule.map((d, i) => (i === index ? { ...d, ...patch } : d)))
  const setService = (index: number, patch: Partial<ClinicForm['services'][number]>) =>
    set('services', form.services.map((s, i) => (i === index ? { ...s, ...patch } : s)))
  const setInternal = (index: number, patch: Partial<ClinicForm['internalServices'][number]>) =>
    set('internalServices', form.internalServices.map((s, i) => (i === index ? { ...s, ...patch } : s)))
  const setPhone = (index: number, patch: Partial<ClinicForm['phones'][number]>) =>
    set('phones', form.phones.map((p, i) => (i === index ? { ...p, ...patch } : p)))
  const setColor = (key: 'primaryColor' | 'secondaryColor', value: string) =>
    setForm((f) => ({ ...f, [key]: value, bookingPageConfig: { ...f.bookingPageConfig, [key]: value } }))

  const openRequests = requests.filter((r) => r.status !== 'clinic_created' && r.status !== 'rejected')
  const text = (key: keyof ClinicForm, label: string, extra: { hint?: string; placeholder?: string; ltr?: boolean; className?: string; maxLength?: number } = {}) => (
    <OwnerField label={label} hint={extra.hint} className={extra.className}>
      <Input
        value={String(form[key] ?? '')}
        onChange={(e) => set(key, e.target.value as never)}
        placeholder={extra.placeholder}
        dir={extra.ltr ? 'ltr' : undefined}
        maxLength={extra.maxLength || 300}
        aria-label={label}
        className={ownerControl}
      />
    </OwnerField>
  )
  const number = (key: keyof ClinicForm, label: string, hint: string, min = 0, max = 100000) => (
    <OwnerField label={label} hint={hint}>
      <Input
        type="number"
        min={min}
        max={max}
        value={Number(form[key])}
        onChange={(e) => set(key, Math.min(max, Math.max(min, Number(e.target.value) || 0)) as never)}
        aria-label={label}
        className={`${ownerControl} tabular-nums`}
      />
    </OwnerField>
  )
  const removeButton = (label: string, onClick: () => void) => (
    <Button type="button" variant="ghost" size="icon" onClick={onClick} aria-label={label} className="size-10 shrink-0 cursor-pointer text-slate-500 hover:text-rose-600">
      <Trash2 className="size-4" />
    </Button>
  )
  const addButton = (label: string, onClick: () => void) => (
    <Button type="button" variant="outline" onClick={onClick} className="h-10 cursor-pointer rounded-xl border-dashed text-sm font-bold">
      <Plus className="size-4" />{label}
    </Button>
  )

  return (
    <form onSubmit={submit} noValidate className="space-y-4 pb-24" data-owner-page="editor">
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={leave}
          aria-label={L('رجوع لقائمة العيادات', 'Back to clinics')}
          className="motion-press grid size-10 shrink-0 cursor-pointer place-items-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-card dark:text-white"
        >
          <ChevronLeft className="size-5 rotate-180 ltr:rotate-0" />
        </button>
        <h2 className="min-w-0 flex-1 truncate text-lg font-black text-[#061A38] dark:text-white">
          {clinic
            ? (form.clinicName || form.slug)
            : requestId ? L('عيادة جديدة من طلب انضمام', 'New clinic from a join request') : L('عيادة جديدة', 'New clinic')}
        </h2>
      </header>

      <nav aria-label={L('خطوات المحرر', 'Editor steps')} className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {steps.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setStep(s.id)}
            aria-current={step === s.id ? 'step' : undefined}
            className={`cursor-pointer rounded-2xl border px-4 py-3 text-start transition-colors ${step === s.id
              ? 'border-[#087CF4] bg-[#087CF4] text-white'
              : 'border-slate-200 bg-white text-[#061A38] hover:border-[#087CF4]/50 dark:border-white/10 dark:bg-card dark:text-white'}`}
          >
            <span className="block text-sm font-black">{s.label}</span>
            <span className={`mt-0.5 hidden text-xs sm:block ${step === s.id ? 'text-white/85' : 'text-slate-500 dark:text-slate-400'}`}>{s.hint}</span>
          </button>
        ))}
      </nav>

      {step === 'clinic' && (
        <div className="space-y-4">
          {!clinic && openRequests.length > 0 && (
            <OwnerSection title={L('من طلب انضمام', 'From a join request')} hint={L('اختار طلب والبيانات تتملي لوحدها', 'Pick a request and its details are filled in')} icon={Users}>
              <select
                value={requestId || ''}
                onChange={(e) => {
                  const request = openRequests.find((r) => r.id === e.target.value)
                  if (request) props.onPickRequest(request)
                }}
                aria-label={L('طلب الانضمام', 'Join request')}
                className={ownerSelect}
              >
                <option value="">{L('بدون طلب', 'No request')}</option>
                {openRequests.map((r) => (
                  <option key={r.id} value={r.id}>{doctorDisplayName(r.doctorName, isRtl)} ({r.clinicName})</option>
                ))}
              </select>
            </OwnerSection>
          )}

          <OwnerSection title={L('الطبيب والعيادة', 'Doctor & clinic')} icon={UserRound}>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <OwnerField label={L('اسم الطبيب', "Doctor's name")}>
                <div className="flex gap-2">
                  <select value={form.doctorTitle} onChange={(e) => set('doctorTitle', e.target.value)} aria-label={L('اللقب', 'Title')} className={`${ownerSelect} !w-28 shrink-0`}>
                    {[...new Set(['د.', 'أ.د.', 'دكتور', 'دكتورة', 'أخصائي', 'استشاري', form.doctorTitle])].filter(Boolean).map((t) => <option key={t} value={t}>{tDynamic(t)}</option>)}
                  </select>
                  <Input value={form.doctorName} onChange={(e) => set('doctorName', e.target.value)} aria-label={L('اسم الطبيب', "Doctor's name")} className={ownerControl} />
                </div>
              </OwnerField>
              {text('clinicName', L('اسم العيادة', 'Clinic name'))}
              <OwnerField label={L('رابط العيادة', 'Clinic link')} hint={clinic ? L('الرابط ثابت بعد إنشاء العيادة', 'The link is fixed after the clinic is created') : undefined}>
                <div dir="ltr" className="flex h-10 items-center overflow-hidden rounded-xl border border-slate-200 dark:border-white/10">
                  <input
                    value={form.slug}
                    onChange={(e) => set('slug', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                    disabled={Boolean(clinic)}
                    aria-label={L('رابط العيادة', 'Clinic link')}
                    placeholder="dr-ahmed"
                    className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm font-bold outline-none disabled:opacity-60"
                  />
                  <span className="shrink-0 border-s border-slate-200 bg-slate-50 px-2.5 py-2.5 text-xs font-medium text-slate-500 dark:border-white/10 dark:bg-white/5">.yalla-clinic.com</span>
                </div>
              </OwnerField>
              {text('specialty', L('التخصص', 'Specialty'), { placeholder: L('استشاري جراحة العظام', 'Consultant orthopedic surgeon') })}
              {text('certificationTitle', L('الشهادات والدرجة العلمية', 'Degree & qualifications'))}
              {text('certificationEntity', L('جهة الشهادة', 'Issued by'))}
              {number('experienceYears', L('سنين الخبرة', 'Years of experience'), '', 0, 80)}
              {text('doctorRating', L('التقييم الظاهر للمرضى', 'Rating shown to patients'), { ltr: true, maxLength: 4 })}
              <OwnerField label={L('نبذة قصيرة', 'Short intro')} className="md:col-span-2 xl:col-span-3">
                <Textarea value={form.heroSubtitle} onChange={(e) => set('heroSubtitle', e.target.value)} rows={2} maxLength={500} aria-label={L('نبذة قصيرة', 'Short intro')} className="rounded-xl text-sm" />
              </OwnerField>
              <div className="md:col-span-2 xl:col-span-3">
                <MediaUploader label={L('صورة الطبيب', "Doctor's photo")} value={form.heroImage} onChange={(v) => set('heroImage', v)} folder="hero" />
              </div>
            </div>
          </OwnerSection>

          <OwnerSection title={L('التواصل والعنوان', 'Contact & address')} icon={Phone}>
            <div className="space-y-3">
              {form.phones.map((p, i) => (
                <div key={i} className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <OwnerField label={i === 0 ? L('رقم العيادة الأساسي (حجز وواتساب وروشتة)', 'Main clinic number (booking, WhatsApp, prescriptions)') : L('رقم إضافي', 'Extra number')} className="flex-1">
                    <PhoneInputWithCountry value={p.phone} onChange={(v) => setPhone(i, { phone: v })} size="sm" />
                  </OwnerField>
                  <OwnerField label={L('ملحوظة جنب الرقم', 'Note next to the number')} className="flex-1">
                    <Input value={p.note} onChange={(e) => setPhone(i, { note: e.target.value })} maxLength={60} placeholder={L('للطوارئ فقط', 'Emergencies only')} aria-label={L('ملحوظة جنب الرقم', 'Note next to the number')} className={ownerControl} />
                  </OwnerField>
                  {form.phones.length > 1 && removeButton(L('حذف الرقم', 'Remove number'), () => set('phones', form.phones.filter((_, x) => x !== i)))}
                </div>
              ))}
              {addButton(L('إضافة رقم', 'Add number'), () => set('phones', [...form.phones, { phone: '', note: '' }]))}
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <OwnerField label={L('رقم الطبيب الشخصي', "Doctor's own number")} hint={L('لاستعادة كلمة المرور وتنبيهات المنصة', 'For password recovery and platform alerts')}>
                <PhoneInputWithCountry value={form.doctorPhone} onChange={(v) => set('doctorPhone', v)} size="sm" />
              </OwnerField>
              {text('mapsLink', L('رابط خرائط جوجل', 'Google Maps link'), { ltr: true, placeholder: 'https://maps.google.com/...', maxLength: 1000 })}
              {text('clinicAddress', L('العنوان بالتفصيل', 'Full address'), { className: 'md:col-span-2' })}
            </div>
          </OwnerSection>

          <OwnerSection
            title={L('حسابات الدخول', 'Sign-in accounts')}
            hint={clinic ? L('سيب كلمة المرور فاضية لو مش هتغيرها', 'Leave the password empty to keep the current one') : L('كلمة مرور الطبيب مطلوبة', "The doctor's password is required")}
            icon={KeyRound}
          >
            <div className="grid gap-4 md:grid-cols-2">
              {(['doctor', 'assistant'] as const).map((who) => (
                <fieldset key={who} className="space-y-3 rounded-xl border border-slate-200 p-3.5 dark:border-white/10">
                  <legend className="px-1 text-sm font-black">{who === 'doctor' ? L('الطبيب', 'Doctor') : L('المساعد', 'Assistant')}</legend>
                  <Input type="email" dir="ltr" autoComplete="off" value={form[`${who}Email`]} onChange={(e) => set(`${who}Email`, e.target.value)} placeholder={L('البريد الإلكتروني', 'Email')} aria-label={L('البريد الإلكتروني', 'Email')} className={ownerControl} />
                  <Input dir="ltr" autoComplete="off" maxLength={32} value={form[`${who}Username`]} onChange={(e) => set(`${who}Username`, e.target.value.toLowerCase())} placeholder={L('اسم المستخدم', 'Username')} aria-label={L('اسم المستخدم', 'Username')} className={ownerControl} />
                  <PasswordInput autoComplete="new-password" value={form[`${who}Password`]} onChange={(e) => set(`${who}Password`, e.target.value)} placeholder={clinic ? L('كلمة مرور جديدة', 'New password') : L('كلمة المرور', 'Password')} aria-label={L('كلمة المرور', 'Password')} className={ownerControl} />
                </fieldset>
              ))}
            </div>
          </OwnerSection>
        </div>
      )}

      {step === 'work' && (
        <div className="space-y-4">
          <OwnerSection title={L('مواعيد العمل والحجز', 'Working hours & booking')} icon={CalendarClock}>
            <ul className="divide-y divide-slate-100 dark:divide-white/5">
              {form.weeklySchedule.map((d, i) => {
                const known = EDITOR_WEEK.find((x) => x.id === d.id || x.day === d.day)
                const label = known ? L(known.day, known.en) : tDynamic(d.day)
                return (
                  <li key={d.id || i} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2">
                    <span className="flex w-36 items-center gap-3">
                      <Switch checked={d.isOpen} onCheckedChange={(on) => setDay(i, { isOpen: on })} aria-label={label} />
                      <span className="text-sm font-bold">{label}</span>
                    </span>
                    {d.isOpen ? (
                      <span className="flex items-center gap-2" dir="ltr">
                        <Input type="time" value={d.start} onChange={(e) => setDay(i, { start: e.target.value })} aria-label={`${label} ${L('من', 'from')}`} className="h-9 w-32 rounded-lg text-sm" />
                        <span className="text-slate-400">–</span>
                        <Input type="time" value={d.end} onChange={(e) => setDay(i, { end: e.target.value })} aria-label={`${label} ${L('إلى', 'to')}`} className="h-9 w-32 rounded-lg text-sm" />
                      </span>
                    ) : <span className="text-sm text-slate-500">{L('إجازة', 'Closed')}</span>}
                  </li>
                )
              })}
            </ul>
            <div className="grid gap-4 md:grid-cols-3">
              {number('averageVisitTime', L('مدة الكشف بالدقيقة', 'Visit length in minutes'), L('لحساب وقت الانتظار', 'Used to estimate waiting time'), 1, 240)}
              {number('maxDailyBookings', L('أقصى حجوزات في اليوم', 'Daily booking limit'), L('صفر = بدون حد', '0 = no limit'), 0, 1000)}
              <OwnerField label={L('الحجز متاح', 'Booking open for')}>
                <OwnerSegmented
                  label={L('الحجز متاح', 'Booking open for')}
                  value={form.bookingAvailability}
                  onChange={(v) => set('bookingAvailability', v)}
                  options={[{ id: 'all_days', label: L('الأيام الجاية', 'Coming days') }, { id: 'today_only', label: L('النهارده بس', 'Today only') }]}
                />
              </OwnerField>
            </div>
            {clinic && (
              <Button type="button" variant="outline" onClick={() => props.onManageBranches(clinic)} className="h-10 cursor-pointer rounded-xl text-sm font-bold">
                <Building className="size-4" />
                {L(`إدارة الفروع (${branches.length})`, `Manage branches (${branches.length})`)}
              </Button>
            )}
          </OwnerSection>

          <OwnerSection title={L('خدمات الحجز وأسعارها', 'Bookable services & prices')} hint={L('بتظهر للمريض وهو بيحجز', 'Patients pick from these when booking')} icon={Stethoscope}>
            {form.services.length === 0 && <p className="text-sm text-slate-500">{L('مفيش خدمات لسه. من غيرها العيادة بتستخدم الخدمات الافتراضية.', 'No services yet. Without any, the clinic uses the default services.')}</p>}
            <div className="space-y-2">
              {form.services.map((s, i) => (
                <div key={s.id || i} className="flex items-center gap-2">
                  <Input value={s.name} onChange={(e) => setService(i, { name: e.target.value })} aria-label={L('اسم الخدمة', 'Service name')} placeholder={L('اسم الخدمة', 'Service name')} className={ownerControl} />
                  <div className="relative w-32 shrink-0">
                    <Input type="number" min={0} value={s.price} onChange={(e) => setService(i, { price: Number(e.target.value) })} aria-label={L('السعر', 'Price')} className={`${ownerControl} pe-12 tabular-nums`} />
                    <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-xs text-slate-500">{currency}</span>
                  </div>
                  {removeButton(L('حذف الخدمة', 'Remove service'), () => set('services', form.services.filter((_, x) => x !== i)))}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {addButton(L('إضافة خدمة', 'Add service'), () => set('services', [...form.services, { id: String(Date.now()), name: '', price: 0 }]))}
            </div>
            <OwnerToggle label={L('إظهار الأسعار للمريض', 'Show prices to patients')} checked={form.showPrices} onChange={(v) => set('showPrices', v)} />
          </OwnerSection>

          <OwnerSection collapsible defaultOpen={form.internalServices.length > 0} summary={L('مفيش خدمات داخلية', 'None yet')} title={L('خدمات داخل الكشف', 'In-visit services')} hint={L('الدكتور أو الاستقبال يضيفوها على الفاتورة، والمريض مش بيشوفها', 'Added to the bill by the doctor or reception; patients do not see them')} icon={Banknote}>
            <div className="space-y-2">
              {form.internalServices.map((s, i) => (
                <div key={s.id} className="flex items-center gap-2">
                  <Switch checked={s.isActive !== false} onCheckedChange={(on) => setInternal(i, { isActive: on })} aria-label={L('مفعلة', 'Active')} />
                  <Input value={s.name} onChange={(e) => setInternal(i, { name: e.target.value })} aria-label={L('اسم الخدمة', 'Service name')} placeholder={L('اسم الخدمة', 'Service name')} className={ownerControl} />
                  <Input type="number" min={0} value={s.price} onChange={(e) => setInternal(i, { price: Number(e.target.value) })} aria-label={L('السعر', 'Price')} className={`${ownerControl} w-28 shrink-0 tabular-nums`} />
                  {removeButton(L('حذف الخدمة', 'Remove service'), () => set('internalServices', form.internalServices.filter((_, x) => x !== i)))}
                </div>
              ))}
              {addButton(L('إضافة خدمة داخلية', 'Add in-visit service'), () => set('internalServices', [...form.internalServices, { id: `int_${Date.now()}`, name: '', price: 0, isActive: true }]))}
            </div>
          </OwnerSection>

          <OwnerSection title={L('طرق الدفع', 'Payment methods')} icon={CreditCard}>
            <div className="grid gap-3 md:grid-cols-2">
              <OwnerToggle label={L('كاش في العيادة', 'Cash at the clinic')} checked={form.isCashEnabled} onChange={(v) => set('isCashEnabled', v)} />
              <OwnerToggle label={L('الدفع قبل الحضور', 'Pay before the visit')} hint={L('المريض يحوّل ويرفع إثبات الدفع', 'The patient transfers and uploads a receipt')} checked={form.onlinePaymentEnabled} onChange={(v) => set('onlinePaymentEnabled', v)} />
              <div className="space-y-2">
                <OwnerToggle label={L('محفظة موبايل', 'Mobile wallet')} checked={form.isWalletEnabled} onChange={(v) => set('isWalletEnabled', v)} />
                {form.isWalletEnabled && <Input dir="ltr" value={form.walletNumber} onChange={(e) => set('walletNumber', e.target.value)} placeholder="01xxxxxxxxx" aria-label={L('رقم المحفظة', 'Wallet number')} className={ownerControl} />}
              </div>
              <div className="space-y-2">
                <OwnerToggle label="InstaPay" checked={form.isInstapayEnabled} onChange={(v) => set('isInstapayEnabled', v)} />
                {form.isInstapayEnabled && <Input dir="ltr" value={form.instapayHandle} onChange={(e) => set('instapayHandle', e.target.value)} placeholder="name@instapay" aria-label={L('عنوان InstaPay', 'InstaPay address')} className={ownerControl} />}
              </div>
            </div>
          </OwnerSection>

          <OwnerSection collapsible defaultOpen={false} title={L('ترتيب الدور بين الخدمات', 'Turn order between services')} hint={L('مثال: 2 كشف مستعجل وبعدهم 1 كشف عادي', 'Example: 2 urgent visits, then 1 regular visit')} summary={form.queuePattern.length ? '' : L('حسب إعداد العيادة', "Clinic's own setting")} icon={ListOrdered}>
            <div className="space-y-2">
              {form.queuePattern.map((rule, i) => (
                <div key={`${rule.serviceId}-${i}`} className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 truncate text-sm font-bold">{tDynamic(form.services.find((s) => String(s.id) === String(rule.serviceId))?.name || rule.serviceName || rule.serviceId)}</span>
                  <Input type="number" min={0} max={50} value={rule.quota} onChange={(e) => set('queuePattern', form.queuePattern.map((r, x) => (x === i ? { ...r, quota: Number(e.target.value) } : r)))} aria-label={L('عدد المرضى', 'Patients')} className={`${ownerControl} w-24 tabular-nums`} />
                  {removeButton(L('حذف', 'Remove'), () => set('queuePattern', form.queuePattern.filter((_, x) => x !== i)))}
                </div>
              ))}
            </div>
            {form.services.length === 0
              ? <p className="text-sm text-slate-500">{L('ضيف خدمات الحجز الأول', 'Add bookable services first')}</p>
              : (
                <div className="flex gap-2">
                  <select value={ruleService} onChange={(e) => setRuleService(e.target.value)} aria-label={L('الخدمة', 'Service')} className={ownerSelect}>
                    <option value="">{L('اختار خدمة', 'Pick a service')}</option>
                    {form.services.filter((s) => s.name && !form.queuePattern.some((r) => String(r.serviceId) === String(s.id))).map((s) => <option key={s.id} value={s.id}>{tDynamic(s.name)}</option>)}
                  </select>
                  <Button type="button" variant="outline" disabled={!ruleService} className="h-10 cursor-pointer rounded-xl text-sm font-bold" onClick={() => {
                    const s = form.services.find((x) => String(x.id) === ruleService)
                    if (s) set('queuePattern', [...form.queuePattern, { serviceId: String(s.id), serviceName: s.name, quota: 1 }])
                    setRuleService('')
                  }}>{L('إضافة', 'Add')}</Button>
                </div>
              )}
          </OwnerSection>
        </div>
      )}

      {step === 'plan' && (
        <div className="space-y-4">
          <OwnerSection title={L('الاشتراك', 'Subscription')} icon={CreditCard}>
            <div className="grid gap-4 md:grid-cols-3">
              <OwnerField label={L('الباقة', 'Plan')} hint={L('اختيار باقة بيظبط المميزات والحدود تحت', 'Picking a plan sets the features and limits below')}>
                <select
                  value={form.packageName}
                  onChange={(e) => {
                    const next = packages.find((p) => p.name === e.target.value)
                    if (next) setForm((f) => applyPlanToForm(f, next))
                  }}
                  aria-label={L('الباقة', 'Plan')}
                  className={ownerSelect}
                >
                  {!plan && <option value={form.packageName}>{tDynamic(form.packageName)}</option>}
                  {packages.map((p) => <option key={p.id} value={p.name}>{tDynamic(p.name)} ({p.price} {currency})</option>)}
                </select>
              </OwnerField>
              <OwnerField label={L('بداية الاشتراك', 'Starts')}>
                <Input type="date" value={form.activationDate} onChange={(e) => set('activationDate', e.target.value)} aria-label={L('بداية الاشتراك', 'Starts')} className={ownerControl} />
              </OwnerField>
              <OwnerField label={L('نهاية الاشتراك', 'Ends')}>
                <Input type="date" value={form.expirationDate} onChange={(e) => set('expirationDate', e.target.value)} aria-label={L('نهاية الاشتراك', 'Ends')} className={ownerControl} />
              </OwnerField>
              <OwnerToggle label={L('العيادة شغالة', 'Clinic is active')} checked={form.isActive} onChange={(v) => set('isActive', v)} />
              <OwnerToggle label={L('الاشتراك مدفوع', 'Subscription paid')} checked={form.isPaid} onChange={(v) => set('isPaid', v)} />
              {number('maxBranches', L('أقصى عدد فروع', 'Branch limit'), '', 1, 50)}
            </div>
            <OwnerToggle label={L('الدكتور يضيف فروع بنفسه', 'The doctor can add branches')} checked={form.branchCreationAllowed} onChange={(v) => set('branchCreationAllowed', v)} disabled={form.features.branches === false} />
            {text('ownerMessage', L('رسالة للدكتور', 'Message to the doctor'), { hint: L('بتوصله في جرس التنبيهات أول ما تحفظ', 'Arrives in the notification bell when you save') })}
          </OwnerSection>

          <OwnerSection title={L('المميزات', 'Features')} hint={L('اللي تقفله هنا بيختفي من العيادة دي بالكامل', 'What you turn off here disappears from this clinic')} icon={SlidersHorizontal}>
            <FeatureSwitchList values={form.features} platformHidden={platformHidden} custom={custom} onChange={(id, on) => set('features', { ...form.features, [id]: on })} />
          </OwnerSection>

          {form.features.ai !== false && (
            <OwnerSection collapsible defaultOpen={false} title={L('حدود المساعد الذكي', 'AI assistant limits')} summary={`${clinic?.aiResponsesCount || 0} / ${form.aiResponsesLimit}`} icon={Bot}>
              <div className="grid gap-4 md:grid-cols-2">
                {number('aiResponsesLimit', L('أقصى عدد ردود', 'Reply limit'), L('لما يخلص، المساعد يقف ويطلب من المريض يتصل', 'When reached, the assistant stops and asks patients to call'))}
                <OwnerField label={L('مفتاح API خاص بالعيادة', "Clinic's own API key")} hint={L('سيبه فاضي لاستخدام مفتاح المنصة', 'Leave empty to use the platform key')}>
                  <PasswordInput dir="ltr" autoComplete="off" value={form.aiApiKey} onChange={(e) => set('aiApiKey', e.target.value)} aria-label={L('مفتاح API خاص بالعيادة', "Clinic's own API key")} className={ownerControl} />
                </OwnerField>
              </div>
              {clinic && (
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <span>{L('المستخدم', 'Used')}: <b className="tabular-nums">{clinic.aiResponsesCount || 0}</b></span>
                  <Button type="button" variant="outline" onClick={() => props.onResetAiCount(clinic.id)} className="h-9 cursor-pointer rounded-xl text-sm font-bold">{L('تصفير العداد', 'Reset counter')}</Button>
                </div>
              )}
            </OwnerSection>
          )}

          <OwnerSection collapsible defaultOpen={false} title={L('صلاحيات المساعدين والخصوصية', 'Assistant permissions & privacy')} hint={L('القيم الافتراضية لكل المساعدين', 'Defaults for every assistant')} icon={ShieldCheck}>
            <div className="grid gap-3 md:grid-cols-2">
              {ASSISTANT_SECTION_OPTIONS.map((o) => (
                <OwnerToggle
                  key={o.id}
                  label={L(o.ar, o.en)}
                  checked={form.assistantPermissions.includes(o.id)}
                  onChange={(on) => set('assistantPermissions', on ? [...form.assistantPermissions, o.id] : form.assistantPermissions.filter((x) => x !== o.id))}
                />
              ))}
            </div>
            <h4 className="text-sm font-black">{L('بيانات المريض اللي المساعد يشوفها', 'Patient data assistants can see')}</h4>
            <div className="grid gap-3 md:grid-cols-2">
              {PATIENT_PRIVACY_OPTIONS.map((o) => (
                <OwnerToggle key={o.key} label={L(o.ar, o.en)} checked={form.patientPrivacy[o.key] !== false} onChange={(on) => set('patientPrivacy', { ...form.patientPrivacy, [o.key]: on })} />
              ))}
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <OwnerToggle label={L('المريض يشوف التشخيص في ملفه', 'Patients see the diagnosis in their file')} checked={form.allowPatientMedicalView} onChange={(v) => set('allowPatientMedicalView', v)} />
              <OwnerField label={L('شكل كود المريض', 'Patient code format')}>
                <OwnerSegmented label={L('شكل كود المريض', 'Patient code format')} value={form.patientCodeType} onChange={(v) => set('patientCodeType', v)} options={[{ id: 'qr', label: 'QR' }, { id: 'barcode', label: L('باركود', 'Barcode') }]} />
              </OwnerField>
            </div>
          </OwnerSection>
        </div>
      )}

      {step === 'design' && (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
          <div className="min-w-0 space-y-4">
            <OwnerSection title={L('هوية العيادة', 'Clinic branding')} icon={Palette}>
              <div className="grid gap-4 md:grid-cols-2">
                {(['primaryColor', 'secondaryColor'] as const).map((key) => (
                  <OwnerField key={key} label={key === 'primaryColor' ? L('اللون الأساسي', 'Primary color') : L('اللون الثانوي', 'Secondary color')}>
                    <div className="flex gap-2" dir="ltr">
                      <input type="color" value={/^#[0-9a-f]{6}$/i.test(form[key]) ? form[key] : '#087CF4'} onChange={(e) => setColor(key, e.target.value)} aria-label={key === 'primaryColor' ? L('اللون الأساسي', 'Primary color') : L('اللون الثانوي', 'Secondary color')} className="h-10 w-14 cursor-pointer rounded-xl border border-slate-200 bg-white p-1 dark:border-white/10" />
                      <Input value={form[key]} onChange={(e) => setColor(key, e.target.value)} maxLength={9} aria-label="HEX" className={`${ownerControl} font-mono`} />
                    </div>
                  </OwnerField>
                ))}
                <MediaUploader label={L('الشعار الملون', 'Color logo')} value={form.logoUrl} onChange={(v) => set('logoUrl', v)} folder="logos" />
                <MediaUploader label={L('شعار أبيض وأسود للطباعة الحرارية', 'Monochrome logo for thermal print')} value={form.thermalMonoLogoUrl} onChange={(v) => set('thermalMonoLogoUrl', v)} folder="logos" />
                {text('slogan', L('الشعار النصي', 'Slogan'))}
                {text('receiptHeaderNote', L('أعلى الإيصال', 'Receipt header'))}
                {text('receiptFooterNote', L('أسفل الإيصال', 'Receipt footer'))}
                {text('reportHeaderNote', L('أعلى التقارير', 'Report header'))}
              </div>
            </OwnerSection>
            <OwnerSection collapsible defaultOpen={Boolean(form.prescriptionTemplateUrl)} title={L('ورقة الروشتة', 'Prescription sheet')} hint={L('تصميم A4 تتطبع عليه بيانات الكشف', 'A4 design that visit details print on')} summary={form.prescriptionTemplateUrl ? '' : L('التصميم الافتراضي', 'Default design')} icon={FileSignature}>
              <MediaUploader label={L('تصميم الورقة', 'Sheet design')} value={form.prescriptionTemplateUrl} onChange={(v) => set('prescriptionTemplateUrl', v)} folder="prescriptions" maxSizeMB={2} />
            </OwnerSection>
            <OwnerSection title={L('صفحة حجز المريض', 'Patient booking page')} icon={Palette}>
              <BookingPageEditor value={form.bookingPageConfig} onChange={(v) => setForm((f) => ({
                ...f,
                bookingPageConfig: v,
                primaryColor: v.primaryColor !== f.bookingPageConfig.primaryColor ? v.primaryColor || f.primaryColor : f.primaryColor,
                secondaryColor: v.secondaryColor !== f.bookingPageConfig.secondaryColor ? v.secondaryColor || f.secondaryColor : f.secondaryColor,
              }))} />
            </OwnerSection>
            {form.features.tvScreen !== false && (
              <OwnerSection collapsible defaultOpen={false} title={L('شاشة الانتظار', 'Waiting-room screen')} hint={L('المحتوى والموسيقى والنداء والشكل', 'Content, music, calling and look')} icon={Tv}>
                <TvSettingsForm slug={form.slug} config={form.tvSettings} onChange={(patch) => set('tvSettings', { ...form.tvSettings, ...patch })} isRtl={isRtl} canUseLab={form.features.lab === true} branches={branches} tDynamic={tDynamic} />
              </OwnerSection>
            )}
          </div>
          <aside className="min-w-0 xl:sticky xl:top-5" aria-label={L('معاينة', 'Preview')}>
            <LiveViewportPreview
              title={L('معاينة صفحة الحجز', 'Booking page preview')}
              subtitle={L('بتتغير مع التعديل قبل الحفظ', 'Updates as you edit, before saving')}
              src={`/clinic/${form.slug || 'demo'}?preview=1`}
              publicUrl={`https://${form.slug || 'demo'}.yalla-clinic.com`}
              defaultDevice="mobile"
              draftPayload={preview}
              localStorageKey={`clinic_live_preview_${form.slug || 'demo'}`}
              minInlineHeight={560}
            />
          </aside>
        </div>
      )}

      <div dir={dir} className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur dark:border-white/10 dark:bg-[#07162D]/95 lg:sticky lg:inset-auto lg:bottom-3 lg:rounded-2xl lg:border">
        <div className="flex items-center gap-3">
          <p className="hidden flex-1 text-sm text-slate-600 dark:text-slate-300 sm:block" role="status">
            {saving ? L('جاري الحفظ', 'Saving') : dirty ? L('في تعديلات لسه متحفظتش', 'You have unsaved changes') : clinic ? L('كل حاجة محفوظة', 'Everything is saved') : L('كمّل البيانات واحفظ', 'Fill in the details and save')}
          </p>
          <Button type="button" variant="outline" onClick={leave} className="h-11 cursor-pointer rounded-xl px-5 text-sm font-bold">{L('رجوع', 'Back')}</Button>
          <Button type="submit" disabled={saving || (Boolean(clinic) && !dirty)} className="h-11 flex-1 cursor-pointer rounded-xl bg-[#087CF4] px-8 text-sm font-black text-white hover:bg-[#0769D1] sm:flex-none">
            {saving && <Loader2 className="size-4 animate-spin" />}
            {clinic ? L('حفظ التعديلات', 'Save changes') : L('إنشاء العيادة', 'Create clinic')}
          </Button>
        </div>
      </div>
    </form>
  )
}
