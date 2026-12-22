'use client'

import { useCallback, useEffect, useState } from 'react'
import { BellRing, Download, KeyRound, Languages, Loader2, Phone, Pill, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { Switch } from '@/components/ui/switch'
import { PhoneInputWithCountry } from '@/components/ui/PhoneInputWithCountry'
import { useLanguage } from '@/context/LanguageContext'
import { serverMessage } from '@/lib/utils'
import { MedicineSyncMonitorWidget } from './MedicineSyncMonitorWidget'
import { OwnerField, OwnerSection, ownerControl, ownerSelect } from './OwnerFormParts'

type SupportNumber = { phone: string; label: string; isActive: boolean }

export interface OwnerPlatformSettingsProps {
  aiKey: string
  onAiKey: (v: string) => void
  resendKey: string
  onResendKey: (v: string) => void
  savedKeys: { ai: boolean; resend: boolean }
  supportNumbers: SupportNumber[]
  onSupportNumbers: (v: SupportNumber[]) => void
  alertSender: string
  onAlertSender: (v: string) => void
  clinics: any[]
  saving: boolean
  onSave: () => void
  onBackup: () => void
}

/** All platform-wide settings on one page; the rarely used ones start closed. */
export function OwnerPlatformSettings(p: OwnerPlatformSettingsProps) {
  const { isRtl, tDynamic } = useLanguage()
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const setNumber = (index: number, patch: Partial<SupportNumber>) =>
    p.onSupportNumbers(p.supportNumbers.map((n, i) => (i === index ? { ...n, ...patch } : n)))
  const keyState = (saved: boolean) => (saved ? L('محفوظ. اكتب مفتاح جديد لو عايز تغيره.', 'Saved. Enter a new key only to replace it.') : L('لسه مش متضاف', 'Not added yet'))

  return (
    <div className="space-y-4 pb-20" data-owner-page="settings">
      <OwnerSection title={L('مفاتيح الخدمات', 'Service keys')} hint={L('بتتحفظ على السيرفر ومش بتظهر تاني هنا', 'Stored on the server and never shown here again')} icon={KeyRound}>
        <div className="grid gap-4 md:grid-cols-2">
          <OwnerField label={L('مفتاح OpenAI', 'OpenAI key')} hint={`${L('للمساعد الذكي والترجمة التلقائية', 'For the AI assistant and automatic translation')}. ${keyState(p.savedKeys.ai)}`}>
            <PasswordInput dir="ltr" autoComplete="off" value={p.aiKey} onChange={(e) => p.onAiKey(e.target.value)} placeholder="sk-..." aria-label={L('مفتاح OpenAI', 'OpenAI key')} className={ownerControl} />
          </OwnerField>
          <OwnerField label={L('مفتاح Resend للإيميل', 'Resend email key')} hint={`${L('لإرسال كود استعادة كلمة المرور', 'Sends password recovery codes')}. ${keyState(p.savedKeys.resend)}`}>
            <PasswordInput dir="ltr" autoComplete="off" value={p.resendKey} onChange={(e) => p.onResendKey(e.target.value)} placeholder="re_..." aria-label={L('مفتاح Resend للإيميل', 'Resend email key')} className={ownerControl} />
          </OwnerField>
        </div>
      </OwnerSection>

      <OwnerSection title={L('الدعم الفني', 'Support')} hint={L('الأرقام دي بتظهر للدكاترة في لوحاتهم', 'Doctors see these numbers in their panels')} icon={Phone}>
        <div className="space-y-3">
          {p.supportNumbers.map((n, i) => (
            <div key={i} className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <OwnerField label={L('الاسم', 'Label')} className="flex-1">
                <Input value={n.label} onChange={(e) => setNumber(i, { label: e.target.value })} maxLength={80} aria-label={L('الاسم', 'Label')} className={ownerControl} />
              </OwnerField>
              <OwnerField label={L('رقم الواتساب', 'WhatsApp number')} className="flex-1">
                <PhoneInputWithCountry value={n.phone} onChange={(v) => setNumber(i, { phone: v })} size="sm" />
              </OwnerField>
              <div className="flex h-10 items-center gap-3">
                <Switch checked={n.isActive} onCheckedChange={(on) => setNumber(i, { isActive: on })} aria-label={L('ظاهر للدكاترة', 'Visible to doctors')} />
                <Button type="button" variant="ghost" size="icon" onClick={() => p.onSupportNumbers(p.supportNumbers.filter((_, x) => x !== i))} aria-label={L('حذف الرقم', 'Remove number')} className="size-10 cursor-pointer text-slate-500 hover:text-rose-600">
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </div>
          ))}
          <Button type="button" variant="outline" onClick={() => p.onSupportNumbers([...p.supportNumbers, { phone: '', label: '', isActive: true }])} className="h-10 cursor-pointer rounded-xl border-dashed text-sm font-bold">
            <Plus className="size-4" />{L('إضافة رقم', 'Add number')}
          </Button>
        </div>
      </OwnerSection>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <OwnerSection title={L('تنبيه طلبات الانضمام', 'Join request alerts')} hint={L('العيادة اللي رقمها يبعت التنبيه لأرقام الدعم على واتساب', 'The clinic whose WhatsApp number alerts the support numbers')} icon={BellRing}>
          <select value={p.alertSender} onChange={(e) => p.onAlertSender(e.target.value)} aria-label={L('العيادة المرسلة', 'Sending clinic')} className={ownerSelect}>
            <option value="">{L('بدون تنبيه', 'No alert')}</option>
            {p.clinics.map((c) => <option key={c.id} value={c.id}>{tDynamic(c.clinicName || c.slug || c.id)}</option>)}
          </select>
        </OwnerSection>
        <TranslationSection />
      </div>

      <OwnerSection collapsible defaultOpen={false} title={L('دليل الأدوية', 'Medicine catalog')} hint={L('مزامنة الأسعار وسجلها', 'Price sync and its log')} icon={Pill}>
        <MedicineSyncMonitorWidget />
      </OwnerSection>

      <OwnerSection
        title={L('النسخ الاحتياطي', 'Backup')}
        icon={Download}
        hint={L('ملف JSON فيه العيادات والمواعيد والروشتات والمصروفات. فيه بيانات مرضى، احفظه في مكان آمن.', 'JSON file with clinics, appointments, prescriptions and expenses. It contains patient data, so keep it safe.')}
      >
        <Button type="button" variant="outline" onClick={p.onBackup} className="h-10 cursor-pointer rounded-xl text-sm font-bold">
          <Download className="size-4" />{L('تنزيل نسخة احتياطية', 'Download backup')}
        </Button>
      </OwnerSection>

      <div className="fixed inset-x-0 bottom-0 z-30 flex justify-end border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur dark:border-white/10 dark:bg-[#07162D]/95 lg:sticky lg:inset-auto lg:bottom-3 lg:rounded-2xl lg:border">
        <Button type="button" onClick={p.onSave} disabled={p.saving} className="h-11 w-full cursor-pointer rounded-xl bg-[#087CF4] px-8 text-sm font-black text-white hover:bg-[#0769D1] sm:w-auto">
          {p.saving && <Loader2 className="size-4 animate-spin" />}
          {L('حفظ الإعدادات', 'Save settings')}
        </Button>
      </div>
    </div>
  )
}

/** Status of the automatic Arabic-to-English translation, with a manual run. */
function TranslationSection() {
  const { isRtl } = useLanguage()
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const [state, setState] = useState<{ status: string; pending: number } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const results = await Promise.all(['owner', 'landing'].map((scope) =>
      fetch(`/api/content-translations?scope=${scope}`, { credentials: 'same-origin', cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)))
    const known = results.filter(Boolean)
    if (!known.length) return setState({ status: 'failed', pending: 0 })
    const order = ['no_key', 'failed', 'translating', 'ready']
    setState({
      status: order.find((s) => known.some((r) => r.status === s)) || 'ready',
      pending: known.reduce((n, r) => n + (Number(r.pending) || 0), 0),
    })
  }, [])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    if (state?.status !== 'translating') return
    const timer = window.setTimeout(() => void load(), 6000)
    return () => window.clearTimeout(timer)
  }, [state, load])

  const translateNow = async () => {
    setBusy(true)
    try {
      for (const scope of ['owner', 'landing']) {
        const res = await fetch('/api/content-translations', {
          method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scope }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error)
      }
      await load()
    } catch (error) {
      toast.error(serverMessage((error as Error).message, isRtl) || L('الترجمة مشتغلتش، جرّب تاني', 'Translation did not start. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  const text = !state
    ? L('بنشوف الحالة', 'Checking')
    : state.status === 'no_key'
      ? L('محتاجة مفتاح OpenAI. ضيفه فوق واحفظ، والترجمة تشتغل لوحدها.', 'Needs an OpenAI key. Add it above and save; translation then runs on its own.')
      : state.status === 'failed'
        ? L('آخر محاولة منجحتش. راجع مفتاح OpenAI ورصيده.', 'The last attempt failed. Check the OpenAI key and its balance.')
        : state.status === 'translating'
          ? L(`بنترجم ${state.pending} نص`, `Translating ${state.pending} texts`)
          : L('كل النصوص مترجمة', 'Everything is translated')

  return (
    <OwnerSection
      title={L('الترجمة التلقائية', 'Automatic translation')}
      hint={L('أي حاجة تكتبها بالعربي للعيادات والباقات والموقع بتظهر إنجليزي في الوضع الإنجليزي. بيانات المرضى مش بتتترجم.', 'What you write in Arabic for clinics, plans and the website shows in English in English mode. Patient data is never translated.')}
      icon={Languages}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className={`text-sm font-bold ${state?.status === 'no_key' || state?.status === 'failed' ? 'text-amber-700 dark:text-amber-300' : 'text-slate-700 dark:text-slate-200'}`}>{text}</p>
        <Button type="button" variant="outline" onClick={translateNow} disabled={busy || !state || state.status === 'translating' || state.status === 'no_key'} className="h-10 cursor-pointer rounded-xl text-sm font-bold">
          {busy && <Loader2 className="size-4 animate-spin" />}
          {L('ترجم الآن', 'Translate now')}
        </Button>
      </div>
    </OwnerSection>
  )
}
