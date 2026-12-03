'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Monitor, Smartphone, Eye } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'

type DeviceMode = 'desktop' | 'mobile'

/** The live preview renders PremiumLanding in an actual responsive iframe. */
export function OwnerClinicPreviewDialog({
  open, onOpenChange, clinic,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  clinic: Record<string, any>
}) {
  const [device, setDevice] = useState<DeviceMode>('desktop')
  const frame = useRef<HTMLIFrameElement | null>(null)
  const latest = useRef(clinic)
  latest.current = clinic

  const sendDraft = useCallback(() => {
    if (!open || !frame.current?.contentWindow) return
    frame.current.contentWindow.postMessage({
      type: 'OWNER_CLINIC_PREVIEW',
      clinic: latest.current,
    }, window.location.origin)
  }, [open])

  useEffect(() => { sendDraft() }, [clinic, sendDraft])

  useEffect(() => {
    if (!open) return
    const onReady = (event: MessageEvent) => {
      if (event.origin !== window.location.origin ||
          event.source !== frame.current?.contentWindow ||
          event.data?.type !== 'OWNER_CLINIC_PREVIEW_READY') return
      sendDraft()
    }
    window.addEventListener('message', onReady)
    return () => window.removeEventListener('message', onReady)
  }, [open, sendDraft])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[95vh] w-[98vw] max-w-[98vw] flex-col gap-2 overflow-hidden p-3 sm:p-4" dir="rtl">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2 text-sm sm:text-lg">
            <Eye className="h-5 w-5 text-primary" />
            المعاينة الفعلية لصفحة المريض
          </DialogTitle>
          <p className="text-xs text-muted-foreground">
            تُعرض نفس واجهة الحجز المستخدمة في الموقع، بتعديلاتك غير المحفوظة. الأزرار داخل المعاينة غير مفعلة لحماية البيانات.
          </p>
        </DialogHeader>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant={device === 'desktop' ? 'default' : 'outline'}
            onClick={() => setDevice('desktop')} className="gap-2">
            <Monitor className="h-4 w-4" /> كمبيوتر
          </Button>
          <Button type="button" size="sm" variant={device === 'mobile' ? 'default' : 'outline'}
            onClick={() => setDevice('mobile')} className="gap-2">
            <Smartphone className="h-4 w-4" /> موبايل
          </Button>
          <span className="ms-auto text-[11px] text-muted-foreground">المعاينة فقط — لا تنشر أو تحفظ تلقائيًا</span>
        </div>
        <div className="flex min-h-0 flex-1 justify-center overflow-hidden rounded-xl border border-border bg-slate-100">
          <iframe
            ref={frame}
            title="معاينة تصميم صفحة الحجز"
            src="/clinic-preview"
            onLoad={sendDraft}
            className="h-full shrink-0 border-0 bg-white transition-[width] duration-200"
            style={{ width: device === 'mobile' ? 'min(390px, 100%)' : '100%' }}
          />
        </div>
      </DialogContent>
    </Dialog>
  )
}
