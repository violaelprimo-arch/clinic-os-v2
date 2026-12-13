'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Monitor,
  Tablet,
  Smartphone,
  RefreshCw,
  Maximize2,
  Minimize2,
  ExternalLink,
  AlertTriangle,
  Loader2,
  Sparkles,
  CheckCircle2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useOptionalLanguage } from '@/context/LanguageContext'
import { Modal } from '@/components/ui/modal'

export type PreviewDevice = 'mobile' | 'tablet' | 'desktop'

export const PREVIEW_VIEWPORTS: Record<
  PreviewDevice,
  { width: number; height: number; label: string; labelEn: string; dimensions: string }
> = {
  mobile: { width: 390, height: 780, label: 'موبايل', labelEn: 'Mobile', dimensions: '390×780' },
  tablet: { width: 768, height: 1024, label: 'تابلت', labelEn: 'Tablet', dimensions: '768×1024' },
  desktop: { width: 1280, height: 820, label: 'كمبيوتر', labelEn: 'Desktop', dimensions: '1280×820' },
}

export interface LiveViewportPreviewProps {
  title?: string
  subtitle?: string
  src: string
  publicUrl?: string
  defaultDevice?: PreviewDevice
  draftPayload?: any
  localStorageKey?: string
  isDirty?: boolean
  minInlineHeight?: number
  className?: string
  onMessage?: (event: MessageEvent) => void
}

interface ViewportFrameProps {
  src: string
  device: PreviewDevice
  iframeKey: number
  status: 'loading' | 'loaded' | 'error'
  errorText: string
  iframeRef: React.RefObject<HTMLIFrameElement | null>
  onIframeLoad: () => void
  onRetry: () => void
  minHeight?: number
}

function useL() {
  const isRtl = useOptionalLanguage()?.isRtl ?? true
  return (ar: string, en: string) => (isRtl ? ar : en)
}

function ViewportFrame({
  src,
  device,
  iframeKey,
  status,
  errorText,
  iframeRef,
  onIframeLoad,
  onRetry,
  minHeight = 420,
}: ViewportFrameProps) {
  const L = useL()
  const containerRef = useRef<HTMLDivElement>(null)
  const [boxSize, setBoxSize] = useState({ width: 420, height: 560 })

  const vp = PREVIEW_VIEWPORTS[device]

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const update = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        setBoxSize({ width: rect.width, height: rect.height })
      }
    }

    update()
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver((entries) => {
        const entry = entries[0]
        if (entry && entry.contentRect.width > 0 && entry.contentRect.height > 0) {
          setBoxSize({
            width: entry.contentRect.width,
            height: entry.contentRect.height,
          })
        }
      })
      observer.observe(el)
      return () => observer.disconnect()
    }
  }, [device])

  const scale = useMemo(() => {
    const padX = 20
    const padY = 20
    const availableW = Math.max(180, boxSize.width - padX)
    const availableH = Math.max(240, boxSize.height - padY)
    const raw = Math.min(availableW / vp.width, availableH / vp.height)
    return Math.min(1, Math.max(0.18, Number(raw.toFixed(4))))
  }, [boxSize.width, boxSize.height, vp.width, vp.height])

  const scaledW = Math.round(vp.width * scale)
  const scaledH = Math.round(vp.height * scale)

  return (
    <div
      ref={containerRef}
      style={{ minHeight }}
      className="relative flex-1 w-full h-full flex items-center justify-center bg-slate-100/80 dark:bg-slate-950 p-2.5 overflow-hidden"
    >
      {/* Exact scaled frame centered with zero overflow and zero blank whitespace */}
      <div
        dir="ltr"
        style={{
          width: scaledW,
          height: scaledH,
          position: 'relative',
          flexShrink: 0,
        }}
        className="rounded-xl border border-border/80 bg-white dark:bg-slate-950 shadow-lg overflow-hidden transition-[width,height] duration-150 ease-out"
      >
        <div
          style={{
            width: vp.width,
            height: vp.height,
            position: 'absolute',
            top: 0,
            left: 0,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
        >
          <iframe
            ref={iframeRef}
            key={`vp-${device}-${iframeKey}`}
            src={src}
            onLoad={onIframeLoad}
            title={`${L('معاينة', 'Preview')} ${L(vp.label, (vp as any).labelEn || vp.label)} (${vp.dimensions})`}
            className="w-full h-full border-0 bg-white dark:bg-slate-950 block"
            style={{ width: vp.width, height: vp.height }}
          />
        </div>

        {/* Loading Overlay */}
        {status === 'loading' && (
          <div
            dir="rtl"
            className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2.5 bg-white/90 dark:bg-slate-950/90 backdrop-blur-xs text-center p-4"
          >
            <Loader2 className="w-7 h-7 text-primary animate-spin" />
            <p className="text-xs font-bold text-foreground">{L('جاري تحميل المعاينة...', 'Loading preview...')}</p>
            <p className="text-[10px] text-muted-foreground font-mono" dir="ltr">
              {vp.dimensions} ({Math.round(scale * 100)}%)
            </p>
          </div>
        )}

        {/* Error Overlay */}
        {status === 'error' && (
          <div
            dir="rtl"
            className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-white/95 dark:bg-slate-950/95 p-6 text-center"
          >
            <div className="w-11 h-11 rounded-2xl bg-rose-500/10 text-rose-600 flex items-center justify-center">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="space-y-1 max-w-xs">
              <p className="text-xs font-black text-foreground">{L('تعذر تحميل المعاينة', 'Could not load the preview')}</p>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                {errorText || L('حدث خطأ أثناء تحميل صفحة المعاينة. يرجى المحاولة مرة أخرى.', 'Something went wrong while loading the preview. Please try again.')}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onRetry}
              className="h-8 px-3 text-xs font-bold rounded-xl gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{L('إعادة المحاولة', 'Retry')}</span>
            </Button>
          </div>
        )}
      </div>

      {/* Bottom Scale & Viewport Indicator Pill */}
      <div
        dir="ltr"
        className="pointer-events-none absolute bottom-2 left-2 z-10 rounded-full bg-background/85 backdrop-blur-xs border border-border/70 px-2.5 py-0.5 text-[10px] font-mono text-muted-foreground shadow-xs"
      >
        {vp.dimensions} • {Math.round(scale * 100)}%
      </div>
    </div>
  )
}

export function LiveViewportPreview({
  title: titleProp,
  subtitle: subtitleProp,
  src,
  publicUrl,
  defaultDevice = 'mobile',
  draftPayload,
  localStorageKey,
  isDirty = false,
  minInlineHeight = 500,
  className = '',
  onMessage,
}: LiveViewportPreviewProps) {
  const L = useL()
  const title = titleProp ?? L('معاينة حية حقيقية', 'Live preview')
  const subtitle = subtitleProp ?? L('تتحدث تلقائيًا مع التعديلات — قبل الحفظ', 'Updates automatically as you edit, before saving')
  const [device, setDevice] = useState<PreviewDevice>(defaultDevice)
  const [iframeKey, setIframeKey] = useState(0)
  const [isExpanded, setIsExpanded] = useState(false)
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading')
  const [errorText, setErrorText] = useState('')

  const inlineIframeRef = useRef<HTMLIFrameElement | null>(null)
  const expandedIframeRef = useRef<HTMLIFrameElement | null>(null)

  const pushDraftToFrames = (payloadData: any) => {
    if (!payloadData) return
    if (localStorageKey && typeof window !== 'undefined') {
      try {
        localStorage.setItem(localStorageKey, JSON.stringify(payloadData))
      } catch {}
    }
    const msg = { type: 'CLINIC_PREVIEW_UPDATE', data: payloadData }
    try {
      inlineIframeRef.current?.contentWindow?.postMessage(msg, '*')
    } catch {}
    try {
      expandedIframeRef.current?.contentWindow?.postMessage(msg, '*')
    } catch {}
  }

  useEffect(() => {
    if (draftPayload) {
      pushDraftToFrames(draftPayload)
    }
  }, [draftPayload, localStorageKey])

  // Handshake listener: never rely solely on iframe.onLoad
  useEffect(() => {
    const handleWindowMessage = (event: MessageEvent) => {
      if (event.data?.type === 'CLINIC_PREVIEW_READY') {
        if (draftPayload) pushDraftToFrames(draftPayload)
      } else if (event.data?.type === 'CLINIC_PREVIEW_LOADED') {
        setStatus('loaded')
        setErrorText('')
      } else if (event.data?.type === 'CLINIC_PREVIEW_ERROR') {
        setStatus('error')
        setErrorText(String(event.data?.error || L('حدث خطأ أثناء تحميل المعاينة', 'Something went wrong while loading the preview')))
      }
      onMessage?.(event)
    }

    window.addEventListener('message', handleWindowMessage)
    return () => window.removeEventListener('message', handleWindowMessage)
  }, [draftPayload, onMessage])

  // Fallback timeout if iframe fails silently or blocks rendering
  useEffect(() => {
    if (status !== 'loading') return
    const timer = setTimeout(() => {
      setStatus((prev) => {
        if (prev === 'loading') {
          setErrorText(L('استغرق تحميل المعاينة وقتًا أطول من المتوقع.', 'The preview is taking longer than expected.'))
          return 'error'
        }
        return prev
      })
    }, 15000)
    return () => clearTimeout(timer)
  }, [status, iframeKey, src])

  const handleRefresh = () => {
    setStatus('loading')
    setErrorText('')
    setIframeKey((k) => k + 1)
  }

  const handleDeviceChange = (next: PreviewDevice) => {
    setDevice(next)
    if (status !== 'loaded') {
      setStatus('loading')
    }
  }

  const handleIframeLoad = () => {
    if (draftPayload) {
      pushDraftToFrames(draftPayload)
    }
    // Check if iframe navigated to an error or blocked page when same-origin
    try {
      const doc = inlineIframeRef.current?.contentDocument || expandedIframeRef.current?.contentDocument
      if (doc && doc.body && doc.body.innerText.includes('عذراً، لا يمكن الوصول') && !draftPayload) {
        setStatus('error')
        setErrorText(L('تعذر العثور على بيانات العيادة أو تم حظر الوصول.', 'Clinic data was not found or access is blocked.'))
        return
      }
    } catch {}
  }

  return (
    <div
      className={`yalla-card overflow-hidden bg-card border border-border shadow-md rounded-2xl flex flex-col ${className}`}
    >
      {/* Top Toolbar */}
      <div className="p-2.5 sm:p-3 border-b border-border bg-card flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h3 className="font-black text-xs text-foreground">{title}</h3>
              {status === 'loaded' ? (
                <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-[9px] px-1.5 py-0 gap-1">
                  <CheckCircle2 className="w-2.5 h-2.5" />
                  <span>{L('تم التحميل', 'Loaded')}</span>
                </Badge>
              ) : status === 'loading' ? (
                <Badge className="bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30 text-[9px] px-1.5 py-0">
                  {L('جاري التحميل...', 'Loading...')}
                </Badge>
              ) : (
                <Badge className="bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30 text-[9px] px-1.5 py-0">
                  {L('خطأ في التحميل', 'Load error')}
                </Badge>
              )}
              {isDirty && (
                <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30 text-[9px] px-1.5 py-0">
                  {L('تعديلات غير محفوظة', 'Unsaved changes')}
                </Badge>
              )}
            </div>
            {subtitle && <p className="text-[10px] text-muted-foreground">{subtitle}</p>}
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {/* Device Switcher */}
          <div className="flex items-center bg-muted p-0.5 rounded-xl border border-border text-[11px]">
            {(
              [
                { id: 'mobile', icon: Smartphone },
                { id: 'tablet', icon: Tablet },
                { id: 'desktop', icon: Monitor },
              ] as const
            ).map(({ id, icon: Icon }) => {
              const info = PREVIEW_VIEWPORTS[id]
              const active = device === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleDeviceChange(id)}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                    active
                      ? 'bg-background text-primary shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                  title={`${L(info.label, (info as any).labelEn || info.label)} (${info.dimensions})`}
                >
                  <Icon className="w-3 h-3" />
                  <span className="hidden xl:inline">{L(info.label, (info as any).labelEn || info.label)}</span>
                </button>
              )
            })}
          </div>

          <button
            type="button"
            onClick={handleRefresh}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-muted transition-colors cursor-pointer"
            title={L('تحديث المعاينة', 'Refresh preview')}
            aria-label={L('تحديث المعاينة', 'Refresh preview')}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${status === 'loading' ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setIsExpanded(true)}
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 text-[11px] font-bold transition-colors cursor-pointer"
            title={L('توسيع المعاينة', 'Expand preview')}
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>{L('توسيع المعاينة', 'Expand preview')}</span>
          </button>

          {publicUrl && (
            <a
              href={publicUrl}
              target="_blank"
              rel="noreferrer"
              className="p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-muted transition-colors cursor-pointer"
              title={L('فتح صفحة الحجز العامة', 'Open public booking page')}
              aria-label={L('فتح صفحة الحجز العامة', 'Open public booking page')}
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>

      {/* Browser Shell Address Bar */}
      {publicUrl && (
        <div className="bg-slate-200/80 dark:bg-slate-800/80 px-3 py-1.5 flex items-center gap-2 border-b border-border/60 shrink-0">
          <div className="flex items-center gap-1 shrink-0">
            <span className="w-2 h-2 rounded-full bg-rose-400 inline-block" />
            <span className="w-2 h-2 rounded-full bg-amber-400 inline-block" />
            <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
          </div>
          <div
            className="flex-1 bg-white/90 dark:bg-slate-900/90 text-[10.5px] text-muted-foreground rounded-md px-2 py-0.5 text-center truncate font-mono select-all border border-border/40"
            dir="ltr"
          >
            {publicUrl}
          </div>
        </div>
      )}

      {/* Scaled Viewport Stage */}
      <ViewportFrame
        src={src}
        device={device}
        iframeKey={iframeKey}
        status={status}
        errorText={errorText}
        iframeRef={inlineIframeRef}
        onIframeLoad={handleIframeLoad}
        onRetry={handleRefresh}
        minHeight={minInlineHeight}
      />

      {/* Expanded Fullscreen Modal */}
      <Modal open={isExpanded} onClose={() => setIsExpanded(false)} size="full" mobile="fullscreen" edge={false} showClose={false} aria-label={L('العرض الموسّع', 'Expanded view')} className="dark border-white/10 bg-slate-950 p-3 text-white sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10 text-white shrink-0">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-4 h-4 text-amber-400" />
              <h3 className="text-sm font-black">{title} — {L('وضع العرض الموسّع', 'Expanded view')}</h3>
              <span className="text-[11px] font-mono text-slate-400" dir="ltr">
                {PREVIEW_VIEWPORTS[device].dimensions}
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex rounded-xl bg-slate-900 border border-white/10 p-1">
                {(
                  [
                    { id: 'mobile', icon: Smartphone },
                    { id: 'tablet', icon: Tablet },
                    { id: 'desktop', icon: Monitor },
                  ] as const
                ).map(({ id, icon: Icon }) => {
                  const info = PREVIEW_VIEWPORTS[id]
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleDeviceChange(id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                        device === id ? 'bg-primary text-white' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{L(info.label, (info as any).labelEn || info.label)}</span>
                      <span className="text-[10px] opacity-75 font-mono" dir="ltr">
                        ({info.dimensions})
                      </span>
                    </button>
                  )
                })}
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleRefresh}
                className="text-xs font-bold bg-slate-900 border-white/15 text-white hover:bg-slate-800 gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{L('تحديث', 'Refresh')}</span>
              </Button>

              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => setIsExpanded(false)}
                className="text-xs font-bold gap-1.5"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span>{L('إغلاق المعاينة', 'Close preview')}</span>
              </Button>
            </div>
          </div>

          <div className="flex-1 min-h-0 mt-3 rounded-2xl overflow-hidden border border-white/10 bg-slate-900 flex flex-col">
            <ViewportFrame
              src={src}
              device={device}
              iframeKey={iframeKey}
              status={status}
              errorText={errorText}
              iframeRef={expandedIframeRef}
              onIframeLoad={handleIframeLoad}
              onRetry={handleRefresh}
              minHeight={400}
            />
          </div>
        </Modal>
    </div>
  )
}
