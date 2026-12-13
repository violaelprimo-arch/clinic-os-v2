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
  ExternalLink,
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

  // 1. STATE: Active / Subscribed
  if (isSubscribed) {
    return (
      <div
        className={`rounded-2xl border border-emerald-200/80 bg-emerald-50/70 dark:bg-emerald-950/30 dark:border-emerald-800/60 p-4 transition-all ${className}`}
        dir={dir}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500 text-white flex items-center justify-center shadow-md shadow-emerald-500/20 shrink-0">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <div>
              <div className="font-extrabold text-sm text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5 flex-wrap">
                <span>{isRtl ? 'تم تسجيل هذا الجهاز لاستقبال إشعارات الحجز' : 'This device is registered for booking notifications'}</span>
                <span className="inline-flex items-center rounded-full bg-emerald-600/15 px-2 py-0.5 text-[11px] font-black text-emerald-700 dark:text-emerald-300">
                  {isRtl ? 'مفعّلة' : 'Enabled'}
                </span>
                <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              </div>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300/80 mt-0.5">
                {isRtl ? 'الإشعارات الخارجية متاحة عند وجود اشتراك فعّال وخدمة Push تعمل؛ جرّب الإرسال وتحقق من إعدادات الجهاز.' : 'Push notifications work while the subscription is active and the push service is running. Send a test and check your device settings.'}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-3.5 flex flex-wrap items-center gap-2 pt-2.5 border-t border-emerald-200/50 dark:border-emerald-800/40">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleTestPush}
            disabled={testing || loading}
            aria-busy={testing}
            className="h-8 text-xs font-bold gap-1.5 rounded-xl border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100/60 dark:hover:bg-emerald-900/40"
          >
            {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            <span>{isRtl ? 'إرسال إشعار تجريبي لموبايلك الآن' : 'Send a test notification to my phone'}</span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleUnsubscribe}
            disabled={loading}
            className="h-8 text-xs text-slate-500 dark:text-slate-400 hover:text-destructive dark:hover:text-destructive rounded-xl"
          >
            <BellOff className="w-3.5 h-3.5" />
            <span>{isRtl ? 'إلغاء تنبيهات هذا الحجز' : 'Turn off alerts for this booking'}</span>
          </Button>
        </div>
      </div>
    )
  }

  // 2. STATE: Blocked / Denied
  if (capability.permission === 'denied') {
    return (
      <div
        className={`rounded-2xl border border-amber-200 bg-amber-50/80 dark:bg-amber-950/30 dark:border-amber-800/60 p-4 ${className}`}
        dir={dir}
      >
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
            <BellOff className="w-5 h-5" />
          </div>
          <div>
            <h5 className="font-extrabold text-sm text-amber-900 dark:text-amber-200">
              {isRtl ? 'الإشعارات محظورة في متصفحك' : 'Notifications are blocked in your browser'}
            </h5>
            <p className="text-xs text-amber-800/90 dark:text-amber-300/80 mt-1 leading-relaxed">
              {isRtl ? 'لتلقي إشعارات دورك والروشتة فوراً، يرجى الضغط على أيقونة القفل أو إعدادات الموقع بجوار شريط العنوان في المتصفح، ثم السماح بالإشعارات (Allow Notifications) وتحديث الصفحة.' : 'To get instant alerts about your turn and prescription, tap the lock icon or site settings next to the address bar, allow notifications, then refresh the page.'}
            </p>
          </div>
        </div>
      </div>
    )
  }

  // 3. STATE: iOS Safari Not Installed Notice
  if (showIosGuide || (capability.isIos && !capability.isStandalone)) {
    return (
      <div
        className={`rounded-2xl border border-sky-200 bg-sky-50/80 dark:bg-sky-950/30 dark:border-sky-800/60 p-4 ${className}`}
        dir={dir}
      >
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-sky-500 text-white flex items-center justify-center shrink-0">
            <Share2 className="w-5 h-5" />
          </div>
          <div className="space-y-2">
            <h5 className="font-extrabold text-sm text-sky-950 dark:text-sky-100">
              {isRtl ? 'تفعيل التنبيهات على أجهزة iPhone / iPad' : 'Enable alerts on iPhone / iPad'}
            </h5>
            <p className="text-xs text-sky-800 dark:text-sky-200 leading-relaxed">
              {isRtl ? 'يتطلب نظام Apple (iOS) إضافة الصفحة للشاشة الرئيسية أولاً لتشغيل إشعارات الخلفية وشاشة القفل:' : 'Apple iOS requires adding this page to your Home Screen first to enable background and lock-screen notifications:'}
            </p>
            <ol className="text-xs text-slate-700 dark:text-slate-300 space-y-1 list-decimal list-inside pe-1">
              <li>
                {isRtl ? 'اضغط على زر المشاركة' : 'Tap the Share button'} <Share2 className="w-3.5 h-3.5 inline mx-1 text-sky-600" /> {isRtl ? 'في أسفل متصفح Safari.' : 'at the bottom of Safari.'}
              </li>
              <li>
                {isRtl ? 'مرر لأسفل واختر' : 'Scroll down and choose'} <strong>{isRtl ? '«إضافة إلى الصفحة الرئيسية»' : '“Add to Home Screen”'}</strong>{isRtl ? ' (Add to Home Screen)' : ''} <PlusSquare className="w-3.5 h-3.5 inline mx-1 text-sky-600" />.
              </li>
              <li>{isRtl ? 'افتح الأيقونة من شاشة هاتفك واضغط زر' : 'Open the icon from your Home Screen and tap'} <strong>{isRtl ? '«فعّل التنبيهات على موبايلك»' : '“Enable alerts on my phone”'}</strong>.</li>
            </ol>
            {capability.isStandalone && (
              <Button
                type="button"
                size="sm"
                onClick={handleSubscribe}
                disabled={loading}
                className="mt-2 text-xs font-bold rounded-xl"
              >
                {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BellRing className="w-3.5 h-3.5" />}
                <span>{isRtl ? 'فعّل التنبيهات على موبايلك الآن' : 'Enable alerts on my phone now'}</span>
              </Button>
            )}
          </div>
        </div>
      </div>
    )
  }

  // 4. STATE: Unsupported Browser
  if (!capability.supported) {
    return null // Gracefully hide without breaking UI
  }

  // 5. STATE: Default Actionable Button
  return (
    <div
      className={`rounded-2xl border border-sky-100 dark:border-slate-800 bg-gradient-to-br from-sky-50/90 to-blue-50/50 dark:from-slate-900 dark:to-slate-900/60 p-4 shadow-sm ${className}`}
      dir={dir}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-sky-600 to-blue-500 text-white flex items-center justify-center shadow-md shadow-sky-500/20 shrink-0">
            <Bell className="w-5 h-5 animate-bounce" />
          </div>
          <div>
            <h5 className="font-extrabold text-sm text-slate-900 dark:text-white">
              {isRtl ? 'تنبيهات الموبايل وشاشة القفل' : 'Phone & lock-screen alerts'}
            </h5>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
              {isRtl ? 'لتصلك إشعارات حقيقية على شاشة القفل وشريط إشعارات هاتفك باقتراب دورك والروشتة حتى لو كانت الصفحة مغلقة.' : 'Get real notifications on your lock screen when your turn is near or your prescription is ready, even with this page closed.'}
            </p>
          </div>
        </div>

        <Button
          type="button"
          onClick={handleSubscribe}
          disabled={loading}
          size={compact ? 'sm' : 'default'}
          className="h-10 px-4 bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-700 hover:to-blue-700 text-white font-black text-xs rounded-xl shadow-md shadow-sky-600/20 gap-2 shrink-0 cursor-pointer"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{isRtl ? 'جاري التفعيل...' : 'Enabling...'}</span>
            </>
          ) : (
            <>
              <BellRing className="w-4 h-4" />
              <span>{isRtl ? 'فعّل التنبيهات على موبايلك' : 'Enable alerts on my phone'}</span>
            </>
          )}
        </Button>
      </div>
    </div>
  )
}
