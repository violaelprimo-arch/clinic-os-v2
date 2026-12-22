'use client'

import { useEffect, useState } from 'react'
import { Copy, ExternalLink, KeyRound, Loader2, MessageCircle, Send } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { LatchedModal, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { PhoneInputWithCountry } from '@/components/ui/PhoneInputWithCountry'
import { useLanguage } from '@/context/LanguageContext'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { formatCampaignDate, isValidCampaignPhone, normalizeCampaignPhone } from '@/lib/doctor-campaigns'
import { DEFAULT_WELCOME_TEMPLATE, renderWelcomeMessage, type WelcomeDetails } from '@/lib/doctor-welcome'
import { randomPassword } from '@/lib/clinic-registration'
import { serverMessage } from '@/lib/utils'
import { OwnerField } from './OwnerFormParts'

export interface NewClinic extends WelcomeDetails {
  clinicId: string
  phone: string
  /** An existing clinic: its password is only stored hashed, so there is none to show. */
  existing?: boolean
  sentAt?: string
}

/** Stands in for a password nobody can read back. */
const CURRENT_PASSWORD = 'الحالية اللي مع حضرتك'

export interface NewClinicLoginProps {
  login: NewClinic | null
  onClose: () => void
  /** Replaces the doctor's password; rejects when it was not saved. */
  onNewPassword: (clinicId: string, password: string) => Promise<void>
}

/**
 * The owner confirms the doctor's WhatsApp welcome message: right after the
 * clinic is created, or later from the clinics list.
 */
export function NewClinicLogin({ login, onClose, onNewPassword }: NewClinicLoginProps) {
  const { dir } = useLanguage()
  return (
    <LatchedModal value={login} onClose={onClose} size="md" mobile="sheet" dir={dir}>
      {(value) => <WelcomeStep key={value.clinicId} clinic={value} onClose={onClose} onNewPassword={onNewPassword} />}
    </LatchedModal>
  )
}

function WelcomeStep({ clinic, onClose, onNewPassword }: { clinic: NewClinic } & Omit<NewClinicLoginProps, 'login'>) {
  const { isRtl } = useLanguage()
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const [phone, setPhone] = useState(clinic.phone)
  const [text, setText] = useState<string | null>(null)
  const [info, setInfo] = useState({ senderConnected: true, reviewsOpen: true })
  const [sending, setSending] = useState(false)
  const [password, setPassword] = useState(clinic.existing ? CURRENT_PASSWORD : clinic.password)
  const [resetting, setResetting] = useState(false)
  /** A readable password is in the message and cannot be seen again later. */
  const showsPassword = password !== CURRENT_PASSWORD

  useEffect(() => {
    let alive = true
    fetch('/api/owner/doctor-welcome', { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((d) => {
        if (!alive) return
        // The password is shown only here, so the message must appear even when loading fails.
        setText(renderWelcomeMessage(d?.template || DEFAULT_WELCOME_TEMPLATE, clinic.existing ? { ...clinic, password: CURRENT_PASSWORD } : clinic))
        if (d) setInfo({ senderConnected: d.senderConnected === true, reviewsOpen: d.reviewsOpen === true })
      })
    return () => { alive = false }
  }, [clinic])

  const to = normalizeCampaignPhone(phone)
  const ready = Boolean(text?.trim()) && isValidCampaignPhone(to)

  const copy = () => navigator.clipboard.writeText(text || '')
    .then(() => toast.success(L('الرسالة اتنسخت', 'Message copied')), () => toast.error(L('تعذر النسخ', 'Could not copy')))

  const newPassword = async () => {
    if (!(await confirmDialog({
      title: L('تعمل كلمة مرور جديدة للدكتور؟', 'Create a new password for the doctor?'),
      description: L('كلمة المرور القديمة هتقف فورًا، والدكتور هيسجل دخول بالجديدة اللي في الرسالة.', 'The old password stops working at once, and the doctor signs in with the new one in the message.'),
      confirmLabel: L('كلمة مرور جديدة', 'New password'),
      tone: 'warning',
    }))) return
    setResetting(true)
    const next = randomPassword()
    try {
      await onNewPassword(clinic.clinicId, next)
      setText((t) => (t?.includes(password) ? t.replace(password, () => next) : `${t || ''}\n\nكلمة المرور: ${next}`.trim()))
      setPassword(next)
      toast.success(L('كلمة المرور اتغيرت وبقت في الرسالة', 'Password changed and added to the message'))
    } catch {
      toast.error(L('كلمة المرور ماتغيرتش، جرّب تاني', 'The password was not changed. Try again.'))
    } finally {
      setResetting(false)
    }
  }

  const send = async () => {
    setSending(true)
    try {
      const res = await fetch('/api/owner/doctor-welcome', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clinicId: clinic.clinicId, phone: to, message: text }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        if (data.code === 'SENDER_NOT_CONNECTED') setInfo((i) => ({ ...i, senderConnected: false }))
        throw new Error(data.error)
      }
      toast.success(L('رسالة الترحيب اتبعتت للدكتور', 'Welcome message sent to the doctor'))
      onClose()
    } catch (error) {
      toast.error(serverMessage((error as Error).message, isRtl) || L('الرسالة ما اتبعتتش، جرّب تاني', 'The message was not sent. Try again.'))
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      <ModalHeader
        icon={<MessageCircle />}
        title={clinic.existing ? L(`رسالة ترحيب ${clinic.clinicName}`, `Welcome message for ${clinic.clinicName}`) : L('العيادة جاهزة. نبعت رسالة الترحيب؟', 'The clinic is ready. Send the welcome message?')}
        description={showsPassword
          ? L('فيها بيانات دخول الدكتور. كلمة المرور مش هتظهر تاني بعد ما تقفل.', "It has the doctor's sign-in details. The password is not shown again after you close this.")
          : clinic.sentAt
            ? L(`اتبعتت قبل كده يوم ${formatCampaignDate(clinic.sentAt)}`, `Already sent on ${formatCampaignDate(clinic.sentAt, false)}`)
            : L('لسه ما اتبعتتش للدكتور ده من هنا', 'Not sent to this doctor from here yet')}
      />
      <div className="yc-body space-y-4">
        <OwnerField label={L('واتساب الدكتور', "Doctor's WhatsApp")}>
          <PhoneInputWithCountry value={phone} onChange={setPhone} size="sm" />
        </OwnerField>
        <OwnerField label={L('الرسالة', 'Message')} hint={L('تقدر تعدلها للدكتور ده بس. النص الثابت من إعدادات المنصة.', 'Edits here are for this doctor only. Change the standard text in Platform settings.')}>
          <textarea
            value={text ?? L('جاري التحميل', 'Loading')}
            onChange={(e) => setText(e.target.value)}
            readOnly={text === null}
            rows={13}
            dir="auto"
            aria-label={L('الرسالة', 'Message')}
            data-welcome-text=""
            className="w-full resize-y rounded-xl border border-slate-200 bg-white p-3 text-sm leading-relaxed text-[#061A38] focus:outline-none focus:ring-2 focus:ring-[#087CF4]/40 dark:border-white/10 dark:bg-[#07162D] dark:text-white"
          />
        </OwnerField>
        {clinic.existing && !showsPassword && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 dark:bg-white/5">
            <p className="min-w-0 flex-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{L('كلمة المرور محفوظة مشفرة ومش بتظهر لحد. لو الدكتور ناسيها، اعمله واحدة جديدة.', 'The password is stored encrypted and nobody can see it. If the doctor forgot it, create a new one.')}</p>
            <Button type="button" variant="outline" onClick={newPassword} disabled={resetting || text === null} className="h-9 cursor-pointer rounded-xl text-xs font-bold">
              {resetting ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}{L('كلمة مرور جديدة', 'New password')}
            </Button>
          </div>
        )}
        {!info.senderConnected && (
          <p role="status" className="rounded-xl bg-amber-50 p-3 text-xs font-bold leading-relaxed text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
            {L('رقمك الأساسي للإرسال مش متصل، فالرسالة مش هتتبعت تلقائي. افتحها في واتساب وابعتها، أو اربط الرقم من حملات واتساب للأطباء.', 'Your main sending number is not connected, so the message cannot go out automatically. Open it in WhatsApp and send it, or link the number under Doctor WhatsApp campaigns.')}
          </p>
        )}
        {!info.reviewsOpen && (
          <p role="status" className="rounded-xl bg-amber-50 p-3 text-xs font-bold leading-relaxed text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
            {L('استقبال الآراء مقفول في الموقع الرئيسي، فلينك الرأي مش هيشتغل لحد ما تفتحه.', 'Reviews are closed on the main website, so the review link will not work until you open them.')}
          </p>
        )}
      </div>
      <ModalFooter>
        <Button type="button" variant="ghost" onClick={onClose} className="h-10 cursor-pointer rounded-xl text-sm font-bold">{L('مش دلوقتي', 'Not now')}</Button>
        <Button type="button" variant="outline" onClick={copy} disabled={!text} className="h-10 cursor-pointer rounded-xl text-sm font-bold">
          <Copy className="size-4" />{L('نسخ', 'Copy')}
        </Button>
        {info.senderConnected ? (
          <Button type="button" data-primary="" onClick={send} disabled={!ready || sending || resetting} className="h-10 cursor-pointer rounded-xl bg-[#087CF4] text-sm font-bold text-white hover:bg-[#0769D1]">
            {sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}{L('إرسال واتساب', 'Send on WhatsApp')}
          </Button>
        ) : (
          <Button type="button" data-primary="" onClick={() => window.open(`https://wa.me/${to}?text=${encodeURIComponent(text || '')}`, '_blank', 'noopener')} disabled={!ready} className="h-10 cursor-pointer rounded-xl bg-[#087CF4] text-sm font-bold text-white hover:bg-[#0769D1]">
            <ExternalLink className="size-4" />{L('فتح في واتساب', 'Open in WhatsApp')}
          </Button>
        )}
      </ModalFooter>
    </>
  )
}
