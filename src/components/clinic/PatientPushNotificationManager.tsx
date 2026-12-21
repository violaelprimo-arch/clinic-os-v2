'use client'

import React, { useState, useEffect, useRef } from 'react'
import {
  Bell,
  BellRing,
  BellOff,
  CheckCircle2,
  AlertTriangle,
  Send,
  Loader2,
  Share2,
  PlusSquare,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { useLanguage } from '@/context/LanguageContext'
import {
  getPushCapabilityStatus,
  subscribeToPush,
  getRegisteredPushStatus,
  unsubscribeFromPush,
  sendDeviceTestPush,
  isIosDevice,
  isRunningStandalone,
} from '@/lib/pwaService'
import { serverMessage } from '@/lib/utils'
import { confirmDialog } from '@/components/ui/confirm-dialog'

// One layout for every state: icon + text on top, actions underneath. The
// card sizes itself from its own width (container query), not the screen,
// so it never squeezes text into a narrow column inside a modal.
function Shell({
  dir,
  className = '',
  tone,
  icon,
  title,
  body,
  children,
}: {
  tone: 'brand' | 'success' | 'warning'
  icon: React.ReactNode
  title: React.ReactNode
  body?: React.ReactNode
  children?: React.ReactNode
  dir: 'rtl' | 'ltr'
  className?: string
}) {
  const tones = {
    brand: 'border-[#087CF4]/15 bg-[#F4FAFF] dark:bg-slate-900/70 dark:border-slate-700',
    success: 'border-emerald-200 bg-emerald-50/70 dark:bg-emerald-950/30 dark:border-emerald-800/60',
    warning: 'border-amber-200 bg-amber-50/80 dark:bg-amber-950/30 dark:border-amber-800/60',
  }[tone]
  const iconTone = {
    brand: 'bg-[#087CF4] text-white shadow-[#087CF4]/25',
    success: 'bg-emerald-500 text-white shadow-emerald-500/25',
    warning: 'bg-amber-500 text-white shadow-amber-500/25',
  }[tone]
  return (
    <section
      dir={dir}
      className={`@container w-full rounded-2xl border p-4 text-start ${tones} ${className}`}
    >
      <div className="flex flex-col gap-3 @md:flex-row @md:items-center @md:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <div className={`grid size-10 shrink-0 place-items-center rounded-xl shadow-md ${iconTone}`}>{icon}</div>
          <div className="min-w-0 flex-1">
            <h5 className="text-sm font-black leading-6 text-slate-900 dark:text-white">{title}</h5>
            {body && <div className="mt-0.5 text-xs leading-5 text-slate-600 dark:text-slate-300">{body}</div>}
          </div>
        </div>
        {children && <div className="flex flex-col gap-2 @md:shrink-0 @md:items-end">{children}</div>}
      </div>
    </section>
  )
}


interface PatientPushNotificationManagerProps {
  clinicId?: string
  clinicSlug?: string
  appointmentId?: string
  patientPhone?: string
  className?: string
  compact?: boolean
}

export function PatientPushNotificationManager({
  clinicId,
  clinicSlug,
  appointmentId,
  patientPhone,
  className = '',
  compact = false,
}: PatientPushNotificationManagerProps) {
  const { isRtl, dir } = useLanguage()
  const [capability, setCapability] = useState<ReturnType<typeof getPushCapabilityStatus> | null>(null)
  const [isSubscribed, setIsSubscribed] = useState(false)
  const [loading, setLoading] = useState(false)
  const [testing, setTesting] = useState(false)
  const testInFlightRef = useRef(false)
  const [showIosGuide, setShowIosGuide] = useState(false)

  // A browser PushSubscription does NOT prove our server saved this device.
  // Only show the green enabled state when the authorized server confirms it.
  useEffect(() => {
    let cancelled = false
    const verify = async () => {
      const cap = getPushCapabilityStatus()
      if (cancelled) return
      setCapability(cap)
      if (cap.permission !== 'granted') { setIsSubscribed(false); return }
      const active = await getRegisteredPushStatus({ clinicId, appointmentId, role: 'patient' })
      if (!cancelled) setIsSubscribed(active)
    }
    void verify()
    return () => { cancelled = true }
  }, [clinicId, appointmentId])

  const handleSubscribe = async () => {
    const cap = getPushCapabilityStatus()
    setCapability(cap)

    // iOS Safari requires Add to Home Screen first
    if (isIosDevice() && !isRunningStandalone()) {
      setShowIosGuide(true)
      return
    }

    if (!cap.supported) {
      if (!cap.isHttps) {
        toast.error((isRtl ? 'خدمة الإشعارات تتطلب اتصالاً آمناً (HTTPS)' : 'Notifications require a secure connection (HTTPS)'))
      } else {
        toast.error((isRtl ? 'متصفحك الحالي لا يدعم إشعارات الويب المباشرة' : 'Your browser does not support web push notifications'))
      }
      return
    }

    if (cap.permission === 'denied') {
      toast.error((isRtl ? 'الإشعارات محظورة في إعدادات متصفحك. يرجى تفعيلها من إعدادات الموقع.' : 'Notifications are blocked in your browser settings. Please allow them in the site settings.'))
      return
    }

    setLoading(true)
    try {
      const res = await subscribeToPush({
        clinicId,
        phone: patientPhone,
        appointmentId,
        role: 'patient',
      })

      if (res.success) {
        setIsSubscribed(true)
        toast.success((isRtl ? 'تم تسجيل جهازك لاستقبال تنبيهات الحجز. استخدم زر التجربة للتأكد من وصول الإشعار.' : 'Your device is registered for booking alerts. Use the test button to make sure notifications arrive.'))
      } else {
        if (res.error === 'permission_denied') {
          toast.error((isRtl ? 'تم رفض إذن الإشعارات من المتصفح.' : 'Notification permission was denied by the browser.'))
          setCapability(getPushCapabilityStatus())
        } else if (res.error === 'ios_requires_home_screen') {
          setShowIosGuide(true)
        } else {
          toast.error(isRtl
            ? `تعذر حفظ التنبيهات: ${res.error || 'يرجى المحاولة لاحقاً'}`
            : `Unable to save alerts: ${res.error || 'please try again later'}`)
        }
      }
    } catch (err: any) {
      toast.error(err?.message || (isRtl ? 'حدث خطأ أثناء تفعيل الإشعارات' : 'Something went wrong while enabling notifications'))
    } finally {
      setLoading(false)
    }
  }

  const handleUnsubscribe = async () => {
    if (!(await confirmDialog({ title: (isRtl ? 'هل تريد بالتأكيد إلغاء تنبيهات هذا الحجز على هذا الجهاز؟' : 'Turn off alerts for this booking on this device?'), tone: 'danger', confirmLabel: isRtl ? 'أيوه، كمّل' : 'Yes, continue' }))) return

    setLoading(true)
    try {
      const res = await unsubscribeFromPush({ appointmentId, clinicId, role: 'patient' })
      if (res.success) {
        setIsSubscribed(false)
        toast.info((isRtl ? 'تم إلغاء تنبيهات هذا الحجز بنجاح.' : 'Alerts for this booking have been turned off.'))
      } else {
        toast.error(serverMessage(res.error, isRtl) || (isRtl ? 'فشل إلغاء التنبيهات' : 'Failed to turn off alerts'))
      }
    } catch {
      toast.error((isRtl ? 'حدث خطأ أثناء إلغاء التنبيهات' : 'Something went wrong while turning off alerts'))
    } finally {
      setLoading(false)
    }
  }

  const handleTestPush = async () => {
    if (testInFlightRef.current || testing || loading) return
    testInFlightRef.current = true
    setTesting(true)
    try {
      const res = await sendDeviceTestPush({
        appointmentId,
        clinicSlug, clinicId, role: 'patient',
      })
      if (res.success) {
        toast.success(serverMessage(res.message, isRtl) || (isRtl ? 'قَبِلت خدمة Push الإشعار التجريبي. تحقق من وصوله لشريط إشعارات جهازك.' : 'The push service accepted the test notification. Check your device notification bar.'))
      } else {
        toast.error(serverMessage(res.error, isRtl) || (isRtl ? 'تعذر إرسال الإشعار التجريبي' : 'Unable to send the test notification'))
      }
    } catch (err: any) {
      toast.error(err?.message || (isRtl ? 'فشل الاتصال بخدمة الإشعارات' : 'Failed to reach the notification service'))
    } finally {
      testInFlightRef.current = false
      setTesting(false)
    }
  }

  if (!capability) {
    return null
  }

  // Secondary weight on purpose: on the booking ticket "Track your turn" stays
  // the one solid primary action.
  const btnPrimary =
    'h-11 w-full @md:w-auto px-5 rounded-xl bg-white hover:bg-[#087CF4]/5 text-[#087CF4] ring-1 ring-[#087CF4]/30 font-black text-sm gap-2 cursor-pointer motion-press dark:bg-slate-900 dark:text-[#77E7FF]'

  // 1. STATE: Active / Subscribed
  if (isSubscribed) {
    return (
      <Shell
        dir={dir}
        className={className}
        tone="success"
        icon={<CheckCircle2 className="size-5" />}
        title={
          <span className="inline-flex flex-wrap items-center gap-1.5">
            {isRtl ? 'التنبيهات شغالة على الجهاز ده' : 'Alerts are on for this device'}
            <span className="rounded-full bg-emerald-600/15 px-2 py-0.5 text-[0.6875rem] font-black text-emerald-700 dark:text-emerald-300">
              {isRtl ? 'مفعّلة' : 'Enabled'}
            </span>
          </span>
        }
        body={isRtl ? 'هيوصلك إشعار لما دورك يقرب ولما الروشتة تجهز. جرّب إشعار تجريبي للتأكد.' : 'You will be notified when your turn is near and when your prescription is ready. Send a test to make sure.'}
      >
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleTestPush}
            disabled={testing || loading}
            aria-busy={testing}
            className="h-9 text-xs font-bold gap-1.5 rounded-xl border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100/60 dark:hover:bg-emerald-900/40"
          >
            {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            <span>{isRtl ? 'إشعار تجريبي' : 'Send a test'}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleUnsubscribe}
            disabled={loading}
            className="h-9 text-xs text-slate-500 dark:text-slate-400 hover:text-destructive dark:hover:text-destructive rounded-xl"
          >
            <BellOff className="w-3.5 h-3.5" />
            <span>{isRtl ? 'إيقاف التنبيهات' : 'Turn off'}</span>
          </Button>
        </div>
      </Shell>
    )
  }

  // 2. STATE: Blocked / Denied
  if (capability.permission === 'denied') {
    return (
      <Shell
        dir={dir}
        className={className}
        tone="warning"
        icon={<BellOff className="size-5" />}
        title={isRtl ? 'الإشعارات مقفولة في المتصفح' : 'Notifications are blocked in your browser'}
        body={isRtl ? 'اضغط على علامة القفل جنب عنوان الموقع، واسمح بالإشعارات، وبعدين حدّث الصفحة.' : 'Tap the lock icon next to the address bar, allow notifications, then refresh the page.'}
      />
    )
  }

  // 3. STATE: iOS Safari Not Installed Notice
  if (showIosGuide || (capability.isIos && !capability.isStandalone)) {
    return (
      <Shell
        dir={dir}
        className={className}
        tone="brand"
        icon={<Share2 className="size-5" />}
        title={isRtl ? 'تفعيل التنبيهات على iPhone / iPad' : 'Enable alerts on iPhone / iPad'}
        body={
          <ol className="mt-1 list-decimal space-y-1 ps-4">
            <li>
              {isRtl ? 'اضغط زر المشاركة' : 'Tap the Share button'} <Share2 className="mx-0.5 inline size-3.5 text-[#087CF4]" /> {isRtl ? 'تحت في Safari.' : 'at the bottom of Safari.'}
            </li>
            <li>
              {isRtl ? 'اختار' : 'Choose'} <strong>{isRtl ? '«إضافة إلى الشاشة الرئيسية»' : '“Add to Home Screen”'}</strong> <PlusSquare className="mx-0.5 inline size-3.5 text-[#087CF4]" />
            </li>
            <li>{isRtl ? 'افتح الأيقونة من شاشة موبايلك واضغط «فعّل التنبيهات».' : 'Open the icon from your Home Screen and tap “Enable alerts”.'}</li>
          </ol>
        }
      >
        {capability.isStandalone && (
          <Button type="button" onClick={handleSubscribe} disabled={loading} className={btnPrimary}>
            {loading ? <Loader2 className="size-4 animate-spin" /> : <BellRing className="size-4" />}
            <span>{isRtl ? 'فعّل التنبيهات' : 'Enable alerts'}</span>
          </Button>
        )}
      </Shell>
    )
  }

  // 4. STATE: Unsupported Browser
  if (!capability.supported) {
    return null // Gracefully hide without breaking UI
  }

  // 5. STATE: Default Actionable Button
  return (
    <Shell
        dir={dir}
        className={className}
      tone="brand"
      icon={<Bell className="size-5" />}
      title={isRtl ? 'نبّهني لما دوري يقرب' : 'Alert me when my turn is near'}
      body={isRtl ? 'إشعار على شاشة القفل لما دورك يقرب ولما الروشتة تجهز، حتى لو الصفحة مقفولة.' : 'A lock-screen notification when your turn is near and your prescription is ready, even with this page closed.'}
    >
      <Button type="button" onClick={handleSubscribe} disabled={loading} size={compact ? 'sm' : 'default'} className={btnPrimary}>
        {loading ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            <span>{isRtl ? 'جاري التفعيل...' : 'Enabling...'}</span>
          </>
        ) : (
          <>
            <BellRing className="size-4" />
            <span>{isRtl ? 'فعّل التنبيهات على موبايلك' : 'Enable alerts on my phone'}</span>
          </>
        )}
      </Button>
    </Shell>
  )
}
