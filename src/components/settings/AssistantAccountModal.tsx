'use client'

import { HelpTip } from '@/components/common/HelpTip'
import React, { useMemo, useState } from 'react'
import { Pencil } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { LatchedModal, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { isClinicFeatureEnabled } from '@/lib/featurePermissions'
import {
  normalizePatientPrivacySettings,
  type PatientPrivacySettings,
} from '@/lib/clinic-erp'

/** Sections a doctor can grant. `feature` hides the box when the plan lacks it. */
export const ASSISTANT_SECTION_OPTIONS: Array<{ id: string; ar: string; en: string; feature?: string }> = [
  { id: 'appointments', ar: 'لوحة الاستقبال والحجز وشاشة النداء', en: 'Reception, booking & call screen' },
  { id: 'patients', ar: 'سجل المرضى', en: 'Patient records' },
  { id: 'prescriptions', ar: 'الروشتات الطبية', en: 'Prescriptions', feature: 'prescriptions' },
  { id: 'drugs', ar: 'دليل الأدوية', en: 'Drug directory', feature: 'drugs' },
  { id: 'lab', ar: 'المعمل والتحاليل', en: 'Lab & tests', feature: 'lab' },
  { id: 'inventory', ar: 'المخزون والمشتريات', en: 'Inventory & purchasing', feature: 'inventory' },
  { id: 'accounts', ar: 'الحسابات (أي مبالغ فلوس)', en: 'Accounts (any money amounts)', feature: 'finance' },
  { id: 'finance', ar: 'التقارير المالية', en: 'Financial reports', feature: 'finance' },
]

export const PATIENT_PRIVACY_OPTIONS: Array<{
  key: keyof PatientPrivacySettings
  ar: string
  en: string
  descAr: string
  descEn: string
}> = [
  { key: 'showPatientName', ar: 'إظهار اسم المريض للمساعد', en: 'Show patient name to assistant', descAr: 'عند الإخفاء يظهر رقم الدور فقط', descEn: 'When hidden, only the queue number is shown' },
  { key: 'showPatientPhone', ar: 'إظهار رقم الهاتف للمساعد', en: 'Show phone number to assistant', descAr: 'منع عرض أو تصدير أرقام المرضى', descEn: 'Prevents viewing or exporting patient numbers' },
  { key: 'showPatientCode', ar: 'إظهار كود المريض', en: 'Show patient code', descAr: 'عرض الكود الرقمي الدائم للمريض', descEn: 'Shows the patient\'s permanent numeric code' },
  { key: 'showBookingHistory', ar: 'إظهار سجل الحجوزات', en: 'Show booking history', descAr: 'الاطلاع على زيارات المريض السابقة', descEn: 'View the patient\'s previous visits' },
  { key: 'allowOpenMedicalFile', ar: 'السماح بفتح الملف الطبي', en: 'Allow opening the medical record', descAr: 'الدخول لصفحة ملف المريض التفصيلي', descEn: 'Access the patient\'s detailed record page' },
  { key: 'allowViewPrescriptions', ar: 'السماح بالاطلاع على الروشتات', en: 'Allow viewing prescriptions', descAr: 'مشاهدة وطباعة الروشتات السابقة', descEn: 'View and print previous prescriptions' },
  { key: 'allowViewLabResults', ar: 'السماح بالاطلاع على التحاليل ونتائجها', en: 'Allow viewing lab tests & results', descAr: 'رؤية طلبات ونتائج المعمل', descEn: 'See lab requests and results' },
  { key: 'allowEditPatient', ar: 'السماح بتعديل بيانات المريض', en: 'Allow editing patient details', descAr: 'تحديث الاسم أو السكن أو الهاتف', descEn: 'Update name, residence, or phone' },
]

export function visibleSectionOptions(clinic: unknown) {
  return ASSISTANT_SECTION_OPTIONS.filter((opt) => !opt.feature || isClinicFeatureEnabled(clinic, opt.feature as any))
}

export interface AssistantAccountDraft {
  id: string
  name?: string
  email?: string
  username?: string
  password?: string
  branchId?: string
  branchName?: string
  isActive?: boolean
  permissions?: string[]
  patientPrivacy?: PatientPrivacySettings
}

interface Props {
  account: AssistantAccountDraft | null
  branches: Array<{ id: string; name?: string; isMain?: boolean }>
  clinic: unknown
  isRtl: boolean
  defaultPermissions: string[]
  defaultPrivacy: PatientPrivacySettings
  /** Other accounts' login names, to block duplicates before the server does. */
  takenIdentities: string[]
  onClose: () => void
  onSave: (next: AssistantAccountDraft) => Promise<boolean>
}

export function AssistantAccountModal(props: Props) {
  const { account, isRtl, onClose } = props
  return (
    <LatchedModal value={account} onClose={onClose} size="md" mobile="sheet" dir={isRtl ? 'rtl' : 'ltr'}>
      {(acc) => <AssistantAccountForm key={acc.id} {...props} account={acc} />}
    </LatchedModal>
  )
}

function AssistantAccountForm({
  account, branches, clinic, isRtl, defaultPermissions, defaultPrivacy, takenIdentities, onClose, onSave,
}: Props & { account: AssistantAccountDraft }) {
  const [name, setName] = useState(account.name || '')
  const [identifier, setIdentifier] = useState(account.email || account.username || '')
  const [password, setPassword] = useState('')
  const [branchId, setBranchId] = useState(account.branchId || branches[0]?.id || 'main')
  const [isActive, setIsActive] = useState(account.isActive !== false)
  const [custom, setCustom] = useState(Array.isArray(account.permissions))
  const [sections, setSections] = useState<string[]>(
    Array.isArray(account.permissions) ? account.permissions : defaultPermissions,
  )
  const [privacy, setPrivacy] = useState<PatientPrivacySettings>(
    account.patientPrivacy ? normalizePatientPrivacySettings(account.patientPrivacy) : defaultPrivacy,
  )
  const [saving, setSaving] = useState(false)
  const sectionOptions = useMemo(() => visibleSectionOptions(clinic), [clinic])
  const privacyEnabled = isClinicFeatureEnabled(clinic, 'patientPrivacyControls')

  const toggleSection = (id: string) =>
    setSections((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]))

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const ident = identifier.trim().toLowerCase()
    const isEmail = ident.includes('@')
    if (!ident) return toast.error(isRtl ? 'اكتب البريد أو اسم المستخدم' : 'Enter the email or username')
    if (isEmail ? !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ident) : !/^[a-z0-9._-]{3,32}$/.test(ident)) {
      return toast.error(isRtl
        ? 'اسم الدخول لازم يكون بريد صحيح أو اسم مستخدم إنجليزي من 3 لـ 32 حرف'
        : 'Use a valid email or a 3-32 character English username')
    }
    if (takenIdentities.includes(ident)) {
      return toast.error(isRtl ? 'اسم الدخول ده مستخدم لحساب تاني' : 'That login is used by another account')
    }
    if (password && password.length < 8) {
      return toast.error(isRtl ? 'كلمة المرور لازم تكون 8 حروف على الأقل' : 'Password must be at least 8 characters')
    }
    const branch = branches.find((b) => b.id === branchId) || branches[0]
    const next: AssistantAccountDraft = {
      id: account.id,
      name: name.trim() || (isRtl ? 'مساعد العيادة' : 'Clinic assistant'),
      email: isEmail ? ident : '',
      username: isEmail ? '' : ident,
      branchId: branch?.id || branchId || 'main',
      branchName: branch?.name || (isRtl ? 'الفرع الرئيسي' : 'Main branch'),
      isActive,
      ...(password ? { password } : {}),
      ...(custom ? { permissions: sections, ...(privacyEnabled ? { patientPrivacy: privacy } : {}) } : {}),
    }
    setSaving(true)
    try {
      if (await onSave(next)) onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <ModalHeader
        icon={<Pencil />}
        title={isRtl ? 'تعديل حساب المساعد' : 'Edit assistant account'}
        description={isRtl ? 'البيانات وكلمة المرور والفرع والصلاحيات' : 'Details, password, branch and permissions'}
      />
      <form onSubmit={save}>
        <div className="yc-body space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">{isRtl ? 'اسم المساعد' : 'Assistant name'}</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} className="h-10 text-xs rounded-xl" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">{isRtl ? 'البريد أو اسم المستخدم' : 'Email or username'}</Label>
              <Input value={identifier} onChange={(e) => setIdentifier(e.target.value)} dir="ltr" className="h-10 text-xs rounded-xl font-mono" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">{isRtl ? 'كلمة مرور جديدة' : 'New password'}</Label>
              <PasswordInput
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isRtl ? 'سيبها فاضية لو مش هتغيرها' : 'Leave empty to keep it'}
                className="h-10 text-xs rounded-xl"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">{isRtl ? 'الفرع' : 'Branch'}</Label>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="w-full h-10 px-3 text-xs font-bold bg-background border border-border rounded-xl text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
              >
                {branches.length === 0 && <option value="main">{isRtl ? 'الفرع الرئيسي' : 'Main branch'}</option>}
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name || (isRtl ? 'فرع العيادة' : 'Clinic branch')}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-muted/40 border border-border">
            <div>
              <div className="text-xs font-bold text-foreground">{isRtl ? 'الحساب شغال' : 'Account active'}</div>
              <div className="text-[0.6875rem] text-muted-foreground">
                {isRtl ? 'لو وقفته، المساعد مش هيقدر يدخل لحد ما تشغله تاني' : 'When off, the assistant cannot sign in'}
              </div>
            </div>
            <Switch checked={isActive} onCheckedChange={setIsActive} />
          </div>

          <div className="space-y-3 p-3 rounded-xl border border-border">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setCustom(false)}
                className={`px-3 py-1.5 rounded-lg text-[0.6875rem] font-bold border ${!custom ? 'bg-primary text-primary-foreground border-primary' : 'bg-background border-border text-muted-foreground'}`}
              >
                {isRtl ? 'نفس الصلاحيات العامة' : 'Use clinic defaults'}
              </button>
              <button
                type="button"
                onClick={() => setCustom(true)}
                className={`px-3 py-1.5 rounded-lg text-[0.6875rem] font-bold border ${custom ? 'bg-primary text-primary-foreground border-primary' : 'bg-background border-border text-muted-foreground'}`}
              >
                {isRtl ? 'صلاحيات خاصة بالحساب ده' : 'Custom for this account'}
              </button>
              <HelpTip helpKey="help.permissions.sections" className="ms-auto" />
            </div>
            {!custom ? (
              <p className="text-[0.6875rem] text-muted-foreground">
                {isRtl
                  ? 'الحساب ده هيتبع الصلاحيات العامة اللي فوق في الصفحة، وأي تغيير فيها هيطبق عليه.'
                  : 'This account follows the clinic-wide permissions above; changes there apply to it.'}
              </p>
            ) : (
              <>
                <div className="grid sm:grid-cols-2 gap-2">
                  {sectionOptions.map((opt) => (
                    <label key={opt.id} className="flex items-center gap-2 text-xs font-bold text-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sections.includes(opt.id)}
                        onChange={() => toggleSection(opt.id)}
                        className="rounded text-primary focus:ring-primary"
                      />
                      <span>{isRtl ? opt.ar : opt.en}</span>
                    </label>
                  ))}
                </div>
                {!sections.includes('accounts') && !sections.includes('finance') && (
                  <p className="text-[0.6875rem] font-bold text-amber-700 dark:text-amber-400">
                    {isRtl
                      ? 'من غير "الحسابات" أو "التقارير المالية" مش هيظهر للحساب ده أي مبلغ فلوس.'
                      : 'Without "Accounts" or "Financial reports" this account sees no money amounts.'}
                  </p>
                )}
                {privacyEnabled && (
                  <div className="pt-2 border-t border-border">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-[0.6875rem] font-black text-foreground">{isRtl ? 'خصوصية بيانات المرضى' : 'Patient data privacy'}</span>
                    <HelpTip helpKey="help.permissions.privacy" />
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {PATIENT_PRIVACY_OPTIONS.map((item) => (
                      <div key={item.key} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-card border border-border">
                        <span className="text-[0.6875rem] font-bold text-foreground">{isRtl ? item.ar : item.en}</span>
                        <Switch
                          checked={privacy[item.key]}
                          onCheckedChange={(val) => setPrivacy((prev) => ({ ...prev, [item.key]: val }))}
                        />
                      </div>
                    ))}
                  </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
        <ModalFooter>
          <Button type="button" variant="ghost" onClick={onClose} className="h-10 text-xs font-bold rounded-xl">
            {isRtl ? 'إلغاء' : 'Cancel'}
          </Button>
          <Button type="submit" data-primary disabled={saving} className="h-10 text-xs font-black rounded-xl">
            {saving ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'حفظ التعديلات' : 'Save changes')}
          </Button>
        </ModalFooter>
      </form>
    </>
  )
}

