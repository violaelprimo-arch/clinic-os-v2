'use client'

import { useEffect, useState } from 'react'
import { Copy, ExternalLink, Loader2, MessageCircle, Send } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { LatchedModal, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { PhoneInputWithCountry } from '@/components/ui/PhoneInputWithCountry'
import { useLanguage } from '@/context/LanguageContext'
import { isValidCampaignPhone, normalizeCampaignPhone } from '@/lib/doctor-campaigns'
import { DEFAULT_WELCOME_TEMPLATE, renderWelcomeMessage, type WelcomeDetails } from '@/lib/doctor-welcome'
import { serverMessage } from '@/lib/utils'
import { OwnerField } from './OwnerFormParts'

export interface NewClinic extends WelcomeDetails {
  clinicId: string
  phone: string
}

export interface NewClinicLoginProps {
  login: NewClinic | null
  onClose: () => void
}

/**
 * Shown once after a clinic is created: the owner confirms the WhatsApp
 * welcome message, which carries the doctor's sign-in details.
 */
export function NewClinicLogin({ login, onClose }: NewClinicLoginProps) {
  const { dir } = useLanguage()
  return (
    <LatchedModal value={login} onClose={onClose} size="md" mobile="sheet" dir={dir}>
      {(value) => <WelcomeStep key={value.clinicId} clinic={value} onClose={onClose} />}
    </LatchedModal>
  )
}

function WelcomeStep({ clinic, onClose }: { clinic: NewClinic; onClose: () => void }) {
  const { isRtl } = useLanguage()
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const [phone, setPhone] = useState(clinic.phone)
  const [text, setText] = useState<string | null>(null)
  const [info, setInfo] = useState({ senderConnected: true, reviewsOpen: true })
  const [sending, setSending] = useState(false)

  useEffect(() => {
    let alive = true
    fetch('/api/owner/doctor-welcome', { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((d) => {
        if (!alive) return
        // The password is shown only here, so the message must appear even when loading fails.
        setText(renderWelcomeMessage(d?.template || DEFAULT_WELCOME_TEMPLATE, clinic))
        if (d) setInfo({ senderConnected: d.senderConnected === true, reviewsOpen: d.reviewsOpen === true })
      })
    return () => { alive = false }
  }, [clinic])

  const to = normalizeCampaignPhone(phone)
  const ready = Boolean(text?.trim()) && isValidCampaignPhone(to)

  const copy = () => navigator.clipboard.writeText(text || '')
    .then(() => toast.success(L('الرسالة اتنسخت', 'Message copied')), () => toast.error(L('تعذر النسخ', 'Could not copy')))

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
        title={L('العيادة جاهزة. نبعت رسالة الترحيب؟', 'The clinic is ready. Send the welcome message?')}
        description={L('فيها بيانات دخول الدكتور. كلمة المرور مش هتظهر تاني بعد ما تقفل.', "It has the doctor's sign-in details. The password is not shown again after you close this.")}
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
          <Button type="button" data-primary="" onClick={send} disabled={!ready || sending} className="h-10 cursor-pointer rounded-xl bg-[#087CF4] text-sm font-bold text-white hover:bg-[#0769D1]">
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
