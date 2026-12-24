'use client'

import { useMemo, useState, type FormEvent } from 'react'
import {
  Bot, Building, ChevronLeft, CreditCard, FileSignature, KeyRound, Loader2, Palette, Phone, Plus, RefreshCw,
  SlidersHorizontal, Sparkles, Trash2, Tv, UserRound, Users,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { Textarea } from '@/components/ui/textarea'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { PhoneInputWithCountry } from '@/components/ui/PhoneInputWithCountry'
import { MediaUploader } from '@/components/common/MediaUploader'
import { BookingPageEditor } from '@/components/clinic/BookingPageEditor'
import { LiveViewportPreview } from '@/components/shared/LiveViewportPreview'
import { TvSettingsForm } from '@/components/settings/TvSettingsForm'
import { useLanguage } from '@/context/LanguageContext'
import { doctorDisplayName } from '@/lib/utils'
import { OWNER_FEATURES, planFeatureValue, planIncludes } from '@/lib/feature-registry'
import { isValidClinicSlug } from '@/lib/clinic-slug'
import { findPasswordProblem } from '@/lib/password-policy'
import { randomPassword, suggestClinicSlug } from '@/lib/clinic-registration'
import { applyPlanToForm, isFormDirty, withDefaultTexts, type ClinicForm } from '@/lib/owner-clinic-form'
import { FeatureSwitchList } from './FeatureSwitchList'
import { OwnerLabSettings } from './OwnerLabSettings'
import { OwnerField, OwnerSection, OwnerToggle, ownerControl, ownerSelect } from './OwnerFormParts'

const planOwned = (id: string) => OWNER_FEATURES.some((x) => x.id === id && !x.notInPlan)

type Step = 'clinic' | 'plan' | 'design' | 'lab'

export interface OwnerClinicEditorProps {
  /** Clinic being edited; null for a new one. */
  clinic: any | null
  initial: ClinicForm
  packages: any[]
  requests: any[]
  requestId: string | null
  platformHidden: string[]
  branches: any[]
  /** Links and usernames already in use, for the suggested ones. */
  takenSlugs: string[]
  saving: boolean
  onPickRequest: (request: any) => void
  onSave: (form: ClinicForm) => void
  onCancel: () => void
  onResetAiCount: (clinicId: string) => void
  onManageBranches: (clinic: any) => void
}

/**
 * Owner's clinic editor in three steps (four when the clinic has a lab) with one save bar that is always in
 * view. A new clinic needs only the first card: the link, the login and every
 * other text start filled in. Services, assistants, capacity and payment stay
 * in the doctor's own settings, and working hours on the branches page.
 */
export function OwnerClinicEditor(props: OwnerClinicEditorProps) {
  const { clinic, initial, packages, requests, requestId, platformHidden, branches, saving } = props
  const { isRtl, dir, tDynamic } = useLanguage()
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const currency = L('ج.م', 'EGP')
  // Fields still empty on the clinic open with the standard texts.
  const [filled] = useState<ClinicForm>(() => withDefaultTexts(
    clinic ? initial : { ...initial, doctorPassword: initial.doctorPassword || randomPassword(), doctorUsername: initial.doctorUsername || initial.slug },
  ))
  const [form, setForm] = useState<ClinicForm>(filled)
  const [ownSlug, setOwnSlug] = useState(Boolean(clinic || initial.slug))
  const [ownUsername, setOwnUsername] = useState(Boolean(clinic || initial.doctorUsername))
  const [step, setStep] = useState<Step>('clinic')

  const set = <K extends keyof ClinicForm>(key: K, value: ClinicForm[K]) => setForm((f) => ({ ...f, [key]: value }))
  const dirty = isFormDirty(form, initial)
  const edited = isFormDirty(form, filled)
  const addedDefaults = Boolean(clinic) && isFormDirty(filled, initial)
  const plan = packages.find((p) => p.name === form.packageName) || null
  const custom = plan ? Object.keys(form.features).filter((id) => planOwned(id) && form.features[id] !== planFeatureValue(plan, id)) : []
  const outsidePlan = plan ? OWNER_FEATURES.filter((x) => !x.notInPlan && !planIncludes(plan, x.id)).map((x) => x.id) : []

  const steps: { id: Step; label: string; hint: string }[] = [
    { id: 'clinic', label: L('بيانات العيادة', 'Clinic details'), hint: L('الطبيب والتواصل والدخول', 'Doctor, contact and logins') },
    { id: 'plan', label: L('الباقة والمميزات', 'Plan & features'), hint: L('الاشتراك وما يظهر للعيادة', 'Subscription and what the clinic sees') },
    { id: 'design', label: L('الشكل والطباعة', 'Look & print'), hint: L('الهوية وصفحة الحجز والروشتة', 'Branding, booking page and prescription') },
    ...(form.features.lab !== false ? [{ id: 'lab' as const, label: L('المعمل', 'Lab'), hint: L('هوية المعمل وتصميم التقرير', 'Lab identity and report design') }] : []),
  ]
  // Turning the lab off hides its step.
  const shownStep = steps.some((s) => s.id === step) ? step : 'clinic'

  /** The address that works right now; a typed one starts working after saving. */
  const liveSlug = clinic ? initial.slug : form.slug

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const missing: [boolean, Step, string][] = [
      [!form.doctorName.trim(), 'clinic', L('اكتب اسم الطبيب', "Enter the doctor's name")],
      [!form.clinicName.trim(), 'clinic', L('اكتب اسم العيادة', 'Enter the clinic name')],
      [!form.slug.trim(), 'clinic', L('اكتب رابط العيادة', 'Enter the clinic link')],
      [(!clinic || form.slug !== initial.slug) && !isValidClinicSlug(form.slug), 'clinic', L('الرابط لازم يكون حروف إنجليزي وأرقام وشرطة، ومش من روابط المنصة', 'Use English letters, digits and dashes; platform links are not allowed')],
      [!form.phones.some((p) => p.phone.trim()), 'clinic', L('اكتب رقم العيادة', 'Enter the clinic number')],
      [Boolean(form.doctorPassword && findPasswordProblem(form.doctorPassword, [form.doctorUsername, form.doctorEmail, form.slug])), 'clinic', L('كلمة مرور الطبيب لازم تكون 8 خانات على الأقل ومش سهلة التخمين', "The doctor's password needs 8+ characters and must not be easy to guess")],
      [!clinic && (!form.doctorPassword || (!form.doctorEmail.trim() && !form.doctorUsername.trim())), 'clinic', L('اكتب كلمة مرور الطبيب واسم مستخدم أو بريد', "Enter the doctor's password and a username or email")],
    ]
    const first = missing.find(([bad]) => bad)
    if (first) {
      setStep(first[1])
      toast.error(first[2])
      return
    }
    if (clinic && form.slug !== initial.slug && !(await confirmDialog({
      title: L('تغيّر رابط العيادة؟', 'Change the clinic link?'),
      description: L(
        `الرابط الجديد: ${form.slug}.yalla-clinic.com. الرابط القديم هيحوّل عليه، والطبيب والمساعدين هيسجلوا دخول من جديد.`,
        `New link: ${form.slug}.yalla-clinic.com. The old link will redirect to it, and the doctor and assistants will sign in again.`,
      ),
      confirmLabel: L('تغيير الرابط', 'Change link'),
      tone: 'warning',
    }))) return
    props.onSave(form)
  }

  const leave = async () => {
    if (edited && !(await confirmDialog({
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
    prescriptionTemplateUrl: form.prescriptionTemplateUrl,
    reportHeaderNote: form.reportHeaderNote,
    receiptFooterNote: form.receiptFooterNote,
    mapsLink: form.mapsLink,
    isActive: form.isActive,
    featureOverrides: form.features,
    platformHiddenFeatures: platformHidden,
    bookingPageConfig: form.bookingPageConfig,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [clinic, form, platformHidden, isRtl])

  /** The link and the username follow the doctor's name until typed by hand. */
  const setDoctorName = (doctorName: string) => setForm((f) => {
    const slug = ownSlug ? f.slug : suggestClinicSlug(doctorName, props.takenSlugs)
    return { ...f, doctorName, slug, doctorUsername: ownUsername ? f.doctorUsername : slug }
  })
  const setSlug = (value: string) => {
    const slug = value.toLowerCase().replace(/[^a-z0-9-]/g, '')
    setOwnSlug(true)
    setForm((f) => ({ ...f, slug, doctorUsername: ownUsername ? f.doctorUsername : slug }))
  }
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

  const planSelect = (
    <select
      value={form.packageName}
      onChange={(e) => {
        const next = packages.find((p) => p.name === e.target.value)
        if (!next) return
        setForm((f) => applyPlanToForm(f, next))
        if (clinic) toast.info(L('مميزات الباقة اتطبقت، احفظ التعديلات عشان تشتغل عند العيادة', 'Plan features applied. Save to make them live for the clinic.'))
      }}
      aria-label={L('الباقة', 'Plan')}
      className={ownerSelect}
    >
      {!plan && <option value={form.packageName}>{tDynamic(form.packageName)}</option>}
      {packages.map((p) => <option key={p.id} value={p.name}>{tDynamic(p.name)} ({p.price} {currency})</option>)}
    </select>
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

      <nav aria-label={L('خطوات المحرر', 'Editor steps')} className={`grid gap-2 ${steps.length === 4 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
        {steps.map((s) => (
          <button
            key={s.id}
            type="button"
            data-editor-step={s.id}
            onClick={() => setStep(s.id)}
            aria-current={shownStep === s.id ? 'step' : undefined}
            className={`cursor-pointer rounded-2xl border px-3 py-3 text-center transition-colors sm:px-4 sm:text-start ${shownStep === s.id
              ? 'border-[#087CF4] bg-[#087CF4] text-white'
              : 'border-slate-200 bg-white text-[#061A38] hover:border-[#087CF4]/50 dark:border-white/10 dark:bg-card dark:text-white'}`}
          >
            <span className="block text-sm font-black">{s.label}</span>
            <span className={`mt-0.5 hidden text-xs sm:block ${shownStep === s.id ? 'text-white/85' : 'text-slate-500 dark:text-slate-400'}`}>{s.hint}</span>
          </button>
        ))}
      </nav>

      {shownStep === 'clinic' && (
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

          <OwnerSection
            title={clinic ? L('الطبيب والعيادة', 'Doctor & clinic') : L('تسجيل العيادة', 'Register the clinic')}
            hint={clinic ? undefined : L('الكارت ده كفاية. الباقي مليان ببيانات افتراضية وتقدر تعدله بعدين.', 'This card is enough. The rest starts with standard details you can change later.')}
            icon={UserRound}
          >
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <OwnerField label={L('اسم الطبيب', "Doctor's name")}>
                <div className="flex gap-2">
                  <select value={form.doctorTitle} onChange={(e) => set('doctorTitle', e.target.value)} aria-label={L('اللقب', 'Title')} className={`${ownerSelect} !w-28 shrink-0`}>
                    {[...new Set(['د.', 'أ.د.', 'دكتور', 'دكتورة', 'أخصائي', 'استشاري', form.doctorTitle])].filter(Boolean).map((t) => <option key={t} value={t}>{tDynamic(t)}</option>)}
                  </select>
                  <Input value={form.doctorName} onChange={(e) => setDoctorName(e.target.value)} aria-label={L('اسم الطبيب', "Doctor's name")} className={ownerControl} />
                </div>
              </OwnerField>
              {text('clinicName', L('اسم العيادة', 'Clinic name'))}
              <OwnerField label={L('رابط العيادة', 'Clinic link')} hint={clinic ? L('الرابط القديم هيفضل يوصّل للجديد', 'The old link keeps leading to the new one') : L('بيتكتب لوحده من اسم الطبيب', "Filled in from the doctor's name")}>
                <div dir="ltr" className="flex h-10 items-center overflow-hidden rounded-xl border border-slate-200 dark:border-white/10">
                  <input
                    value={form.slug}
                    onChange={(e) => setSlug(e.target.value)}
                    aria-label={L('رابط العيادة', 'Clinic link')}
                    placeholder="dr-ahmed"
                    className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm font-bold outline-none disabled:opacity-60"
                  />
                  <span className="shrink-0 border-s border-slate-200 bg-slate-50 px-2.5 py-2.5 text-xs font-medium text-slate-500 dark:border-white/10 dark:bg-white/5">.yalla-clinic.com</span>
                </div>
              </OwnerField>
              {text('specialty', L('التخصص', 'Specialty'), { placeholder: L('استشاري جراحة العظام', 'Consultant orthopedic surgeon') })}
              {!clinic && (
                <OwnerField label={L('الباقة', 'Plan')}>{planSelect}</OwnerField>
              )}
            </div>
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
            <fieldset className="grid gap-4 md:grid-cols-3">
              <legend className="mb-2 flex items-center gap-2 text-sm font-black"><KeyRound className="size-4 text-[#087CF4]" />{L('دخول الطبيب', "Doctor's sign-in")}</legend>
              <OwnerField label={L('اسم المستخدم', 'Username')}>
                <Input dir="ltr" autoComplete="off" maxLength={32} value={form.doctorUsername} onChange={(e) => { setOwnUsername(true); set('doctorUsername', e.target.value.toLowerCase()) }} aria-label={L('اسم المستخدم', 'Username')} className={ownerControl} />
              </OwnerField>
              <OwnerField label={L('كلمة المرور', 'Password')} hint={clinic ? L('سيبها فاضية لو مش هتغيرها', 'Leave empty to keep the current one') : L('اتعملت تلقائي، وتقدر تغيرها', 'Created for you; you can change it')}>
                <div className="flex gap-2">
                  <div className="min-w-0 flex-1">
                    <PasswordInput dir="ltr" autoComplete="new-password" value={form.doctorPassword} onChange={(e) => set('doctorPassword', e.target.value)} aria-label={L('كلمة المرور', 'Password')} className={ownerControl} />
                  </div>
                  <Button type="button" variant="outline" size="icon" onClick={() => set('doctorPassword', randomPassword())} aria-label={L('كلمة مرور جديدة', 'New password')} title={L('كلمة مرور جديدة', 'New password')} className="size-10 shrink-0 cursor-pointer rounded-xl">
                    <RefreshCw className="size-4" />
                  </Button>
                </div>
              </OwnerField>
              <OwnerField label={L('البريد الإلكتروني (اختياري)', 'Email (optional)')}>
                <Input type="email" dir="ltr" autoComplete="off" value={form.doctorEmail} onChange={(e) => set('doctorEmail', e.target.value)} aria-label={L('البريد الإلكتروني', 'Email')} className={ownerControl} />
              </OwnerField>
            </fieldset>
          </OwnerSection>

          <OwnerSection
            collapsible
            defaultOpen={Boolean(clinic)}
            title={L('العنوان والبيانات الظاهرة للمرضى', 'Address & what patients see')}
            hint={clinic ? undefined : L('اختياري', 'Optional')}
            summary={L('بيانات افتراضية جاهزة', 'Standard details ready')}
            icon={Sparkles}
          >
            <div className="grid gap-4 md:grid-cols-2">
              <OwnerField label={L('رقم الطبيب الشخصي', "Doctor's own number")} hint={L('لاستعادة كلمة المرور وتنبيهات المنصة', 'For password recovery and platform alerts')}>
                <PhoneInputWithCountry value={form.doctorPhone} onChange={(v) => set('doctorPhone', v)} size="sm" />
              </OwnerField>
              {text('mapsLink', L('رابط خرائط جوجل', 'Google Maps link'), { ltr: true, placeholder: 'https://maps.google.com/...', maxLength: 1000 })}
              {text('clinicAddress', L('العنوان بالتفصيل', 'Full address'), { className: 'md:col-span-2' })}
            </div>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {text('certificationTitle', L('الشهادات والدرجة العلمية', 'Degree & qualifications'))}
              {text('certificationEntity', L('جهة الشهادة', 'Issued by'))}
              {number('experienceYears', L('سنين الخبرة', 'Years of experience'), '', 0, 80)}
              {text('doctorRating', L('التقييم الظاهر للمرضى', 'Rating shown to patients'), { ltr: true, maxLength: 4 })}
              <OwnerField label={L('نبذة قصيرة', 'Short intro')} className="md:col-span-2 xl:col-span-4">
                <Textarea value={form.heroSubtitle} onChange={(e) => set('heroSubtitle', e.target.value)} rows={2} maxLength={500} aria-label={L('نبذة قصيرة', 'Short intro')} className="rounded-xl text-sm" />
              </OwnerField>
              <div className="md:col-span-2 xl:col-span-4">
                <MediaUploader label={L('صورة الطبيب', "Doctor's photo")} value={form.heroImage} onChange={(v) => set('heroImage', v)} folder="hero" />
              </div>
            </div>
          </OwnerSection>

          {clinic && (
            <OwnerSection
              title={L('الفروع والمواعيد', 'Branches & hours')}
              hint={L('مواعيد العمل بتتحدد لكل فرع لوحده', 'Working hours are set for each branch')}
              icon={Building}
              action={(
                <Button type="button" variant="outline" onClick={() => props.onManageBranches(clinic)} className="h-10 cursor-pointer rounded-xl text-sm font-bold">
                  {L(`إدارة الفروع (${branches.length})`, `Manage branches (${branches.length})`)}
                </Button>
              )}
            >
              <p className="text-sm text-slate-600 dark:text-slate-300">{L('الخدمات والمساعدين والحد الأقصى وطرق الدفع عند الدكتور في إعداداته.', 'Services, assistants, limits and payment methods are in the doctor\'s own settings.')}</p>
            </OwnerSection>
          )}
        </div>
      )}

      {shownStep === 'plan' && (
        <div className="space-y-4">
          <OwnerSection title={L('الاشتراك', 'Subscription')} icon={CreditCard}>
            <div className="grid gap-4 md:grid-cols-3">
              <OwnerField label={L('الباقة', 'Plan')} hint={L('اختيار الباقة بيطبّق كل مميزاتها وحدودها، والمشطوب تحت مش فيها', 'Picking a plan applies its features and limits; what is crossed out below is not in it')}>
                {planSelect}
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

          <OwnerSection title={L('المميزات', 'Features')} action={plan && custom.length > 0 ? (
            <Button type="button" variant="outline" onClick={() => setForm((f) => applyPlanToForm(f, plan))} className="h-9 cursor-pointer rounded-xl text-sm font-bold">{L('رجّعها للباقة', 'Match the plan')}</Button>
          ) : undefined} hint={L('اللي تقفله هنا بيختفي من العيادة دي بالكامل', 'What you turn off here disappears from this clinic')} icon={SlidersHorizontal}>
            <FeatureSwitchList values={form.features} platformHidden={platformHidden} custom={custom} outsidePlan={outsidePlan} onChange={(id, on) => set('features', { ...form.features, [id]: on })} />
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

        </div>
      )}

      {shownStep === 'lab' && (
        <OwnerLabSettings clinic={preview} value={form.labSettings} onChange={(v) => set('labSettings', v)} />
      )}

      {shownStep === 'design' && (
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
                <TvSettingsForm slug={liveSlug} config={form.tvSettings} onChange={(patch) => set('tvSettings', { ...form.tvSettings, ...patch })} isRtl={isRtl} canUseLab={form.features.lab === true} branches={branches} tDynamic={tDynamic} />
              </OwnerSection>
            )}
          </div>
          <aside className="min-w-0 xl:sticky xl:top-5" aria-label={L('معاينة', 'Preview')}>
            <LiveViewportPreview
              title={L('معاينة صفحة الحجز', 'Booking page preview')}
              subtitle={L('بتتغير مع التعديل قبل الحفظ', 'Updates as you edit, before saving')}
              src={`/clinic/${liveSlug || 'demo'}?preview=1`}
              publicUrl={`https://${form.slug || 'demo'}.yalla-clinic.com`}
              defaultDevice="mobile"
              draftPayload={preview}
              localStorageKey={`clinic_live_preview_${liveSlug || 'demo'}`}
              minInlineHeight={560}
            />
          </aside>
        </div>
      )}

      <div dir={dir} className="sticky bottom-3 z-30 rounded-2xl border border-slate-200 bg-white/95 px-4 py-3 backdrop-blur dark:border-white/10 dark:bg-[#07162D]/95">
        <div className="flex items-center gap-3">
          <p className="hidden flex-1 text-sm text-slate-600 dark:text-slate-300 sm:block" role="status">
            {saving ? L('جاري الحفظ', 'Saving') : addedDefaults && !edited ? L('الخانات الفاضية اتملت ببيانات افتراضية، احفظ عشان تظهر', 'Empty fields were filled with standard details; save to apply them') : dirty && clinic ? L('في تعديلات لسه متحفظتش', 'You have unsaved changes') : clinic ? L('كل حاجة محفوظة', 'Everything is saved') : L('اكتب اسم الطبيب والعيادة والرقم، والباقي جاهز', 'Enter the doctor, clinic and number; the rest is ready')}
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
