'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2, MessageCircleHeart, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/context/LanguageContext'
import { serverMessage } from '@/lib/utils'
import { DEFAULT_WELCOME_TEMPLATE, WELCOME_MAX_LENGTH, WELCOME_VARIABLES, renderWelcomeMessage, unknownWelcomeTokens } from '@/lib/doctor-welcome'
import { OwnerSection } from './OwnerFormParts'
import { WhatsAppBubble } from './WhatsAppBubble'

const SAMPLE = {
  doctorName: 'أحمد سمير', clinicName: 'عيادة د. أحمد سمير', specialty: 'جراحة العظام', packageName: 'الباقة الأساسية',
  expirationDate: '2027-01-31', slug: 'dr-ahmed-samir', username: 'dr-ahmed-samir', password: '••••••••',
}

/** The text of the WhatsApp message offered after a clinic is created. */
export function OwnerWelcomeMessage() {
  const { isRtl } = useLanguage()
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const [saved, setSaved] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    let alive = true
    fetch('/api/owner/doctor-welcome', { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((d) => { if (alive) { setSaved(d.template); setText(d.template) } })
      .catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [])

  const insert = (token: string) => {
    const el = area.current
    const start = el?.selectionStart ?? text.length
    const end = el?.selectionEnd ?? text.length
    setText(text.slice(0, start) + token + text.slice(end))
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(start + token.length, start + token.length)
    })
  }

  const unknown = unknownWelcomeTokens(text)
  const save = async () => {
    setBusy(true)
    try {
      const res = await fetch('/api/owner/doctor-welcome', {
        method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ template: text }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error)
      setSaved(data.template)
      setText(data.template)
      toast.success(L('رسالة الترحيب اتحفظت', 'Welcome message saved'))
    } catch (error) {
      toast.error(serverMessage((error as Error).message, isRtl) || L('الرسالة ماتحفظتش، جرّب تاني', 'The message was not saved. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <OwnerSection
      title={L('رسالة الترحيب بالدكتور', 'Doctor welcome message')}
      hint={L('بتظهرلك للتأكيد بعد إنشاء أي عيادة، وبتتبعت من رقمك الأساسي', 'Offered for confirmation after you create a clinic, and sent from your main number')}
      icon={MessageCircleHeart}
    >
      {saved === null ? (
        <p role="status" className="text-sm text-slate-500">{failed ? L('تعذر تحميل الرسالة. حدّث الصفحة.', 'Could not load the message. Refresh the page.') : L('جاري التحميل', 'Loading')}</p>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <textarea
              ref={area}
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={WELCOME_MAX_LENGTH}
              rows={16}
              dir="auto"
              aria-label={L('نص رسالة الترحيب', 'Welcome message text')}
              className="w-full resize-y rounded-xl border border-slate-200 bg-white p-3 text-sm leading-relaxed text-[#061A38] focus:outline-none focus:ring-2 focus:ring-[#087CF4]/40 dark:border-white/10 dark:bg-[#07162D] dark:text-white"
            />
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={L('إضافة متغير', 'Insert a variable')}>
              {WELCOME_VARIABLES.map((v) => (
                <button key={v.token} type="button" onClick={() => insert(v.token)} className="min-h-8 cursor-pointer rounded-lg bg-[#087CF4]/10 px-2.5 text-xs font-bold text-[#0769D1] hover:bg-[#087CF4]/20 dark:text-sky-300">
                  {L(v.labelAr, v.labelEn)}
                </button>
              ))}
            </div>
            {unknown.length > 0 && (
              <p role="alert" className="text-xs font-bold text-amber-700 dark:text-amber-300">{L('متغيرات مش معروفة: ', 'Unknown variables: ')}<span dir="ltr">{unknown.join(' ')}</span></p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={save} disabled={busy || !text.trim() || unknown.length > 0 || text === saved} className="h-10 cursor-pointer rounded-xl bg-[#087CF4] text-sm font-bold text-white hover:bg-[#0769D1]">
                {busy && <Loader2 className="size-4 animate-spin" />}{L('حفظ الرسالة', 'Save message')}
              </Button>
              {text !== DEFAULT_WELCOME_TEMPLATE && (
                <Button type="button" variant="outline" onClick={() => setText(DEFAULT_WELCOME_TEMPLATE)} className="h-10 cursor-pointer rounded-xl text-sm font-bold">
                  <RotateCcw className="size-4" />{L('النص الأساسي', 'Standard text')}
                </Button>
              )}
            </div>
          </div>
          <WhatsAppBubble text={renderWelcomeMessage(text, SAMPLE)} isRtl={isRtl} />
        </div>
      )}
    </OwnerSection>
  )
}
