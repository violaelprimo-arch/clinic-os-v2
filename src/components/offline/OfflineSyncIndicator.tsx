'use client'

import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { AlertTriangle, CheckCircle2, CloudOff, CloudUpload, LogIn, RefreshCw, Trash2, X } from 'lucide-react'
import { useOptionalLanguage } from '@/context/LanguageContext'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { publishClinicQueueSignal } from '@/lib/queueSync'
import {
  OUTBOX_REJECTED_EVENT,
  OUTBOX_SYNCED_EVENT,
  removeOutboxEntry,
  retryOutboxEntry,
  type OutboxEntry,
  type OutboxSyncedDetail,
} from '@/lib/offline/outbox'
import { useOfflineSync } from '@/lib/offline/useOfflineSync'
import { warmOfflineCache } from '@/lib/offline/precache'

function timeLabel(ms: number, isRtl: boolean) {
  try {
    return new Intl.DateTimeFormat(isRtl ? 'ar-EG' : 'en-GB', { hour: '2-digit', minute: '2-digit' }).format(new Date(ms))
  } catch {
    return ''
  }
}

/**
 * Small connection pill for staff screens. Hidden while online with nothing
 * waiting. Offline it tells staff their work is being kept on this device;
 * when the connection is back it shows the upload, then a short "all sent".
 */
export function OfflineSyncIndicator({ slug, loginHref, area = 'admin' }: { slug: string; loginHref?: string; area?: 'admin' | 'lab' }) {
  const lang = useOptionalLanguage()
  const isRtl = lang ? lang.isRtl : true
  const { online, syncing, entries, pending, needsLogin, failed, syncNow } = useOfflineSync(slug)
  const [open, setOpen] = useState(false)
  const [justSynced, setJustSynced] = useState(false)
  const syncedCount = useRef(0)
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const onSynced = (event: Event) => {
      const detail = (event as CustomEvent<OutboxSyncedDetail>).detail
      if (!detail?.entry || (slug && detail.entry.slug !== slug)) return
      syncedCount.current += 1
      publishClinicQueueSignal(detail.entry.slug)
      window.dispatchEvent(new CustomEvent('clinic_payment_confirmed'))
      setJustSynced(true)
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        const n = syncedCount.current
        syncedCount.current = 0
        setJustSynced(false)
        if (n > 0) {
          toast.success(isRtl ? `رجع النت، واترفع ${n === 1 ? 'تعديل واحد' : `${n} تعديلات`} اتعمل وانت أوفلاين` : `Back online: ${n} offline change${n === 1 ? '' : 's'} uploaded`, { id: 'yc-offline-synced' })
        }
      }, 2500)
    }
    const onRejected = (event: Event) => {
      const detail = (event as CustomEvent<OutboxSyncedDetail>).detail
      if (!detail?.entry || (slug && detail.entry.slug !== slug)) return
      toast.error(isRtl ? `السيرفر رفض: ${detail.entry.labelAr}` : `Server refused: ${detail.entry.labelEn}`, {
        description: detail.entry.lastError,
        duration: 10000,
      })
    }
    window.addEventListener(OUTBOX_SYNCED_EVENT, onSynced)
    window.addEventListener(OUTBOX_REJECTED_EVENT, onRejected)
    return () => {
      if (timer) clearTimeout(timer)
      window.removeEventListener(OUTBOX_SYNCED_EVENT, onSynced)
      window.removeEventListener(OUTBOX_REJECTED_EVENT, onRejected)
    }
  }, [slug, isRtl])

  // While online, store every screen of this clinic on the device in the
  // background (after the page has settled), so all of them open offline.
  useEffect(() => {
    if (!slug) return
    const timer = setTimeout(() => { void warmOfflineCache(slug, area).catch(() => {}) }, 4000)
    const onOnline = () => { void warmOfflineCache(slug, area).catch(() => {}) }
    window.addEventListener('online', onOnline)
    return () => { clearTimeout(timer); window.removeEventListener('online', onOnline) }
  }, [slug, area])

  // Warn before closing the tab while changes still wait (they stay saved on
  // this device, but staff should know they have not reached the clinic yet).
  useEffect(() => {
    if (!pending) return
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (navigator.onLine) return
      event.preventDefault()
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [pending])

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const visible = !online || entries.length > 0 || justSynced
  if (!visible) return null

  let tone = 'bg-[#061A38] text-white ring-white/10'
  let icon = <CloudOff className="h-4 w-4 shrink-0 text-amber-300" aria-hidden />
  let text = isRtl ? 'مفيش إنترنت · الشغل بيتحفظ على الجهاز' : 'Offline · work is saved on this device'
  if (online && syncing) {
    icon = <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-[#77E7FF] motion-reduce:animate-none" aria-hidden />
    text = isRtl ? `جارِ رفع ${pending} تعديل…` : `Uploading ${pending} change${pending === 1 ? '' : 's'}…`
  } else if (online && pending > 0) {
    icon = <CloudUpload className="h-4 w-4 shrink-0 text-[#77E7FF]" aria-hidden />
    text = isRtl ? `${pending} تعديل مستني الرفع` : `${pending} change${pending === 1 ? '' : 's'} waiting to upload`
  } else if (online && needsLogin > 0) {
    tone = 'bg-amber-50 text-amber-900 ring-amber-300'
    icon = <LogIn className="h-4 w-4 shrink-0" aria-hidden />
    text = isRtl ? 'سجّل دخول تاني عشان نرفع التعديلات المحفوظة' : 'Sign in again to upload saved changes'
  } else if (online && failed > 0) {
    tone = 'bg-rose-50 text-rose-900 ring-rose-300'
    icon = <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
    text = isRtl ? `${failed} تعديل السيرفر رفضه · راجعه` : `${failed} change${failed === 1 ? '' : 's'} refused · review`
  } else if (online && justSynced) {
    tone = 'bg-emerald-50 text-emerald-900 ring-emerald-300'
    icon = <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
    text = isRtl ? 'كل التعديلات اترفعت' : 'All changes uploaded'
  } else if (!online && pending > 0) {
    text = isRtl ? `مفيش إنترنت · ${pending} تعديل محفوظ على الجهاز` : `Offline · ${pending} change${pending === 1 ? '' : 's'} saved on this device`
  }

  const statusText = (entry: OutboxEntry) => {
    if (entry.status === 'auth') return isRtl ? 'محتاج تسجيل دخول' : 'Needs sign-in'
    if (entry.status === 'failed') return isRtl ? 'مرفوض' : 'Refused'
    return isRtl ? 'مستني الرفع' : 'Waiting'
  }

  const discard = async (entry: OutboxEntry) => {
    const ok = await confirmDialog({
      title: isRtl ? 'تلغي التعديل ده؟' : 'Discard this change?',
      description: isRtl ? `"${entry.labelAr}" مش هيترفع للسيستم.` : `"${entry.labelEn}" will not be uploaded.`,
      confirmLabel: isRtl ? 'إلغاء التعديل' : 'Discard',
      cancelLabel: isRtl ? 'رجوع' : 'Back',
      tone: 'danger',
    })
    if (ok) await removeOutboxEntry(entry.id)
  }

  return (
    <div
      ref={panelRef}
      dir={isRtl ? 'rtl' : 'ltr'}
      className="pointer-events-none fixed bottom-20 end-4 z-[70] flex max-w-[calc(100vw-2rem)] flex-col items-end lg:bottom-4 gap-2 print:hidden"
    >
      {open && entries.length > 0 && (
        <div
          role="dialog"
          aria-label={isRtl ? 'التعديلات المحفوظة على الجهاز' : 'Changes saved on this device'}
          className="motion-pop pointer-events-auto w-[22rem] max-w-full overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-800 shadow-xl"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-bold">{isRtl ? 'تعديلات محفوظة على الجهاز' : 'Changes saved on this device'}</p>
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label={isRtl ? 'إغلاق' : 'Close'}>
              <X className="h-4 w-4" />
            </button>
          </div>
          <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
            {entries.map((entry) => (
              <li key={entry.id} className="flex items-start gap-3 px-4 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{isRtl ? entry.labelAr : entry.labelEn}</p>
                  <p className="text-xs text-slate-500">
                    <span className="tabular-nums">{timeLabel(entry.createdAt, isRtl)}</span>
                    {' · '}
                    <span className={entry.status === 'failed' ? 'text-rose-600' : entry.status === 'auth' ? 'text-amber-700' : ''}>{statusText(entry)}</span>
                  </p>
                  {entry.status === 'failed' && entry.lastError && (
                    <p className="mt-0.5 line-clamp-2 text-xs text-rose-600">{entry.lastError}</p>
                  )}
                </div>
                {entry.status !== 'pending' && (
                  <div className="flex shrink-0 items-center gap-1">
                    <button type="button" onClick={() => void retryOutboxEntry(entry.id)} className="rounded-lg p-1.5 text-[#087CF4] hover:bg-sky-50" title={isRtl ? 'حاول تاني' : 'Retry'} aria-label={isRtl ? 'حاول تاني' : 'Retry'}>
                      <RefreshCw className="h-4 w-4" />
                    </button>
                    <button type="button" onClick={() => void discard(entry)} className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50" title={isRtl ? 'إلغاء التعديل' : 'Discard'} aria-label={isRtl ? 'إلغاء التعديل' : 'Discard'}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-4 py-2.5">
            {needsLogin > 0 && loginHref ? (
              <a href={loginHref} className="text-xs font-semibold text-amber-700 hover:underline">
                {isRtl ? 'تسجيل الدخول' : 'Sign in'}
              </a>
            ) : (
              <span className="text-xs text-slate-500">
                {isRtl ? 'هتترفع لوحدها أول ما النت يرجع' : 'They upload by themselves when the internet is back'}
              </span>
            )}
            <button
              type="button"
              disabled={!online || syncing || pending === 0}
              onClick={syncNow}
              className="motion-press rounded-lg bg-[#087CF4] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0769D1] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isRtl ? 'ارفع دلوقتي' : 'Upload now'}
            </button>
          </div>
        </div>
      )}
      <button
        type="button"
        onClick={() => entries.length > 0 && setOpen((v) => !v)}
        aria-live="polite"
        aria-expanded={entries.length > 0 ? open : undefined}
        className={`motion-enter pointer-events-auto flex min-h-10 items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold shadow-lg ring-1 ${tone} ${entries.length > 0 ? 'cursor-pointer' : 'cursor-default'}`}
        data-testid="offline-sync-indicator"
      >
        {icon}
        <span className="truncate">{text}</span>
      </button>
    </div>
  )
}
