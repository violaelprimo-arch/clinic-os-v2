'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, Loader2, QrCode, RefreshCw, Smartphone, Unlink, Wifi, WifiOff } from 'lucide-react'
import { toast } from 'sonner'
import { useLanguage } from '@/context/LanguageContext'
import { Button } from '@/components/ui/button'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { serverMessage } from '@/lib/utils'
import { displayCampaignPhone } from '@/lib/doctor-campaigns'

interface PlatformStatus {
  linked: boolean
  connected: boolean
  senderNumber: string
  mode: string
  lastError: string
}

const QR_REFRESH_MS = 25_000
const STATUS_POLL_MS = 4_000

async function call<T = any>(init?: RequestInit): Promise<T> {
  const res = await fetch('/api/owner/platform-whatsapp', {
    ...init,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data?.success === false) {
    throw new Error(typeof data?.error === 'string' ? data.error : `HTTP_${res.status}`)
  }
  return data as T
}

/**
 * The owner's own WhatsApp number (one WP Sender session). It sends doctor
 * campaigns and doctors' password-reset codes. "Link" creates the session
 * through the WP Sender API and shows its QR until the phone connects.
 */
export function PlatformWhatsAppPanel({ onChange }: { onChange?: () => void }) {
  const { language, dir } = useLanguage()
  const isRtl = language === 'ar'
  const [status, setStatus] = useState<PlatformStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [qr, setQr] = useState<string | null>(null)
  const [linking, setLinking] = useState(false)
  const [error, setError] = useState('')
  const onChangeRef = useRef(onChange)
  useEffect(() => { onChangeRef.current = onChange }, [onChange])

  const errText = useCallback((e: unknown) => {
    const raw = e instanceof Error ? e.message : ''
    if (raw === 'WPSENDER_NOT_CONFIGURED' || raw === 'WPSENDER_LINK_FAILED' || raw.startsWith('HTTP_')) {
      return isRtl ? 'معرفناش ننشئ جلسة على WP Sender. اتأكد إن مفتاح WP Sender شغال وإن الباقة فيها مكان لجلسة جديدة.' : 'Could not create a WP Sender session. Check the WP Sender key and that your plan has a free session.'
    }
    return serverMessage(raw, isRtl) || (isRtl ? 'حصلت مشكلة، جرّب تاني.' : 'Something went wrong, try again.')
  }, [isRtl])

  const refresh = useCallback(async () => {
    const data = await call<PlatformStatus>()
    setStatus(data)
    return data
  }, [])

  useEffect(() => {
    let alive = true
    call<PlatformStatus>()
      .then((d) => { if (alive) setStatus(d) })
      .catch((e) => { if (alive) setError(errText(e)) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [errText])

  const link = useCallback(async (quiet = false) => {
    if (!quiet) { setLinking(true); setError('') }
    try {
      const data = await call<{ connected: boolean; senderNumber: string; qrCode: string | null }>({
        method: 'POST', body: JSON.stringify({ action: 'link' }),
      })
      if (data.connected) {
        setQr(null)
        await refresh().catch(() => null)
        if (!quiet) toast.success(isRtl ? 'رقمك متصل وجاهز للإرسال.' : 'Your number is connected.')
        onChangeRef.current?.()
      } else if (data.qrCode) {
        setQr(data.qrCode)
        if (!quiet) onChangeRef.current?.()
      } else if (!quiet) {
        setError(isRtl ? 'الجلسة اتعملت بس الـ QR لسه مجهزش. دوس "QR جديد" بعد ثواني.' : 'Session created but the QR is not ready yet. Tap "New QR" in a few seconds.')
      }
    } catch (e) {
      if (!quiet) setError(errText(e))
    } finally {
      if (!quiet) setLinking(false)
    }
  }, [errText, isRtl, refresh])

  // While a QR is on screen: watch for the phone to connect, and swap the QR
  // before WhatsApp expires it.
  useEffect(() => {
    if (!qr) return
    let alive = true
    const poll = setInterval(() => {
      refresh().then((d) => {
        if (!alive || !d.connected) return
        setQr(null)
        toast.success(isRtl ? `تم ربط رقمك ${displayCampaignPhone(d.senderNumber)}` : `Linked ${displayCampaignPhone(d.senderNumber)}`)
        onChangeRef.current?.()
      }).catch(() => null)
    }, STATUS_POLL_MS)
    const renew = setInterval(() => { void link(true) }, QR_REFRESH_MS)
    return () => { alive = false; clearInterval(poll); clearInterval(renew) }
  }, [qr, refresh, link, isRtl])

  const unlink = async () => {
    const ok = await confirmDialog({
      title: isRtl ? 'فك ربط رقمك؟' : 'Unlink your number?',
      description: isRtl
        ? 'الحملات وأكواد استرجاع كلمة سر الدكاترة مش هتتبعت من رقمك لحد ما تربطه تاني. الجلسة القديمة تقدر تمسحها من لوحة WP Sender.'
        : 'Campaigns and doctor reset codes stop using your number until you link it again. You can delete the old session from the WP Sender dashboard.',
      confirmLabel: isRtl ? 'فك الربط' : 'Unlink',
      cancelLabel: isRtl ? 'إلغاء' : 'Cancel',
      tone: 'danger',
    })
    if (!ok) return
    try {
      await call({ method: 'POST', body: JSON.stringify({ action: 'unlink' }) })
      setQr(null)
      await refresh().catch(() => null)
      onChangeRef.current?.()
    } catch (e) {
      toast.error(errText(e))
    }
  }

  const connected = Boolean(status?.connected)
  const linked = Boolean(status?.linked)

  return (
    <section dir={dir} aria-labelledby="owner-number-title" className="yalla-card rounded-2xl border border-border/70 bg-card p-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-3">
          <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${connected ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10' : 'bg-amber-50 text-amber-600 dark:bg-amber-500/10'}`}>
            {connected ? <Wifi className="h-5 w-5" /> : <WifiOff className="h-5 w-5" />}
          </span>
          <div className="space-y-0.5">
            <h3 id="owner-number-title" className="text-sm font-black text-foreground">{isRtl ? 'رقمك الأساسي للإرسال' : 'Your main sending number'}</h3>
            {loading ? (
              <p className="text-xs text-muted-foreground">{isRtl ? 'بنشوف حالة الرقم…' : 'Checking…'}</p>
            ) : connected ? (
              <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {isRtl ? 'متصل' : 'Connected'} · <span dir="ltr">{displayCampaignPhone(status?.senderNumber || '') || '—'}</span>
                {status?.mode === 'mock' && <span className="rounded bg-muted px-1.5 text-[0.625rem] text-muted-foreground">mock</span>}
              </p>
            ) : (
              <p className="text-xs leading-relaxed text-muted-foreground">
                {linked
                  ? (isRtl ? 'الرقم مش متصل دلوقتي. اعمل QR جديد وامسحه من الموبايل.' : 'Not connected right now. Generate a new QR and scan it.')
                  : (isRtl ? 'اربط رقم واتساب خاص بيك: منه هتتبعت الحملات وأكواد نسيت كلمة السر للدكاترة.' : 'Link your own WhatsApp number: campaigns and doctor password-reset codes are sent from it.')}
              </p>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {!connected && (
            <Button onClick={() => link()} disabled={linking || loading} data-primary="" className="motion-press h-10 rounded-xl bg-emerald-600 px-4 text-xs font-black text-white hover:bg-emerald-700">
              {linking ? <Loader2 className="me-1.5 h-4 w-4 animate-spin" /> : qr ? <RefreshCw className="me-1.5 h-4 w-4" /> : <QrCode className="me-1.5 h-4 w-4" />}
              {qr ? (isRtl ? 'QR جديد' : 'New QR') : linked ? (isRtl ? 'إعادة الربط' : 'Reconnect') : (isRtl ? 'ربط رقمي' : 'Link my number')}
            </Button>
          )}
          {linked && (
            <Button variant="outline" onClick={unlink} className="h-10 rounded-xl text-xs font-bold text-rose-600">
              <Unlink className="me-1.5 h-4 w-4" /> {isRtl ? 'فك الربط' : 'Unlink'}
            </Button>
          )}
        </div>
      </div>

      {error && <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-700 dark:bg-rose-500/10">{error}</p>}

      {qr && !connected && (
        <div className="motion-pop mt-4 grid grid-cols-1 items-center gap-4 rounded-2xl border border-dashed border-emerald-300 bg-emerald-50/40 p-4 sm:grid-cols-[auto_1fr] dark:bg-emerald-500/5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt={isRtl ? 'كود QR لربط واتساب' : 'WhatsApp link QR code'} className="mx-auto h-52 w-52 rounded-xl border bg-white p-2" />
          <ol className="list-decimal space-y-1.5 ps-5 text-xs leading-relaxed text-foreground">
            <li>{isRtl ? 'افتح واتساب على موبايلك.' : 'Open WhatsApp on your phone.'}</li>
            <li>{isRtl ? 'الإعدادات ← الأجهزة المرتبطة ← ربط جهاز.' : 'Settings > Linked devices > Link a device.'}</li>
            <li>{isRtl ? 'امسح الكود. الصفحة هتتحدث لوحدها أول ما يتصل.' : 'Scan the code. This page updates by itself once connected.'}</li>
            <li className="flex items-center gap-1.5 text-muted-foreground">
              <Smartphone className="h-3.5 w-3.5" />
              {isRtl ? 'الكود بيتجدد تلقائي كل 25 ثانية.' : 'The code renews every 25 seconds.'}
            </li>
          </ol>
        </div>
      )}
    </section>
  )
}
