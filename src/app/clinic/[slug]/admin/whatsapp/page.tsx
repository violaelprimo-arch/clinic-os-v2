'use client'

import { use, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useLanguage } from '@/context/LanguageContext'
import {
  MessageSquare,
  CheckCheck,
  RotateCcw,
  Save,
  Eye,
  QrCode,
  Wifi,
  WifiOff,
  Lock,
  Sparkles,
  CalendarCheck2,
  BellRing,
  CalendarClock,
  CalendarX2,
  FileText,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Clock,
  AlertTriangle,
  Plus,
  CalendarHeart,
  Star,
} from 'lucide-react'
import {
  messageDefaults,
  TEMPLATE_CATALOG,
  TEMPLATE_VARIABLE_DEFS,
  TEMPLATE_ALLOWED_TOKENS_PER_KEY,
  PRIMARY_TEMPLATE_KEYS,
  WHATSAPP_TEMPLATE_KEYS,
  renderClinicMessage,
  resolveSampleContextForKey,
  parseWhatsAppPreviewLine,
  validateTemplateText,
  MAX_TEMPLATE_LENGTH,
  type WhatsAppTemplateKey,
  type WhatsAppTemplateAuditEntry,
} from '@/lib/clinic-message-templates'
import type { EffectiveWhatsAppPolicy, WhatsAppSubFeatureKey } from '@/lib/whatsapp-policy'
import { WhatsAppDeliveryBadge } from '@/components/clinic/WhatsAppDeliveryBadge'
import { Button } from '@/components/ui/button'
import { serverMessage } from '@/lib/utils'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { PageSkeleton } from '@/components/common/PageSkeleton'

type SettingsState = {
  sendBookingConfirmation: boolean
  sendAppointmentReminder: boolean
  sendRescheduledNotification: boolean
  sendCancelledNotification: boolean
  sendPrescription: boolean
  sendInvoice: boolean
  sendPaymentConfirmation: boolean
  sendFollowUpReminder: boolean
  sendReviewRequest: boolean
  googleReviewUrl: string
  sendLabResult: boolean
  sendQueueAlert: boolean
  queueAlertAhead: number
}

/**
 * Clinics only link their WhatsApp (QR + status). Message templates are
 * managed by the platform owner; flip this to show the editor again.
 */
const SHOW_TEMPLATE_EDITOR = false

const TEMPLATE_ICONS: Record<WhatsAppTemplateKey, any> = {
  booking_confirmation: CalendarCheck2,
  appointment_reminder: BellRing,
  appointment_rescheduled: CalendarClock,
  appointment_cancelled: CalendarX2,
  payment_confirmed: Receipt,
  lab_result_ready: FileText,
  queue_alert: BellRing,
  prescription: FileText,
  invoice: Receipt,
  prescription_ready: FileText,
  invoice_ready: Receipt,
  follow_up_reminder: CalendarHeart,
  post_visit_review: Star,
}

function templateKeyToPolicyKey(key: WhatsAppTemplateKey): WhatsAppSubFeatureKey {
  if (key === 'appointment_rescheduled' || key === 'appointment_cancelled') return 'reschedule_cancel'
  return key
}

export default function ClinicWhatsAppSettingsPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = use(params)
  const { language, dir, isRtl, tDynamic } = useLanguage()

  const [loading, setLoading] = useState(true)
  const [forbidden, setForbidden] = useState(false)
  const [saving, setSaving] = useState(false)
  const [rechecking, setRechecking] = useState(false)

  const [activeKey, setActiveKey] = useState<WhatsAppTemplateKey>('booking_confirmation')
  const [templates, setTemplates] = useState<Record<WhatsAppTemplateKey, string>>(messageDefaults)
  const [platformTemplates, setPlatformTemplates] = useState<Record<WhatsAppTemplateKey, string>>(messageDefaults)
  const [savedTemplates, setSavedTemplates] = useState<Record<WhatsAppTemplateKey, string>>(messageDefaults)
  const [templateAudit, setTemplateAudit] = useState<Partial<Record<WhatsAppTemplateKey, WhatsAppTemplateAuditEntry>>>({})
  const [settings, setSettings] = useState<SettingsState>({
    sendBookingConfirmation: true,
    sendAppointmentReminder: true,
    sendRescheduledNotification: true,
    sendCancelledNotification: true,
    sendPrescription: true,
    sendInvoice: true,
    sendFollowUpReminder: false,
    sendReviewRequest: false,
    googleReviewUrl: '',
    sendPaymentConfirmation: true,
    sendLabResult: true,
    sendQueueAlert: true,
    queueAlertAhead: 2,
  })
  const [policy, setPolicy] = useState<EffectiveWhatsAppPolicy | null>(null)
  const [mode, setMode] = useState<string>('off')
  const [sessionStatus, setSessionStatus] = useState<string>('unknown')
  const [senderNumber, setSenderNumber] = useState<string>('')
  const [qrReady, setQrReady] = useState(false)
  const [canAutoCreateSession, setCanAutoCreateSession] = useState(false)
  const [sessionId, setSessionId] = useState('')
  const [linkingSession, setLinkingSession] = useState(false)
  const [qrUrl, setQrUrl] = useState('')
  const [qrConnectedMsg, setQrConnectedMsg] = useState('')
  const [deliverySummary, setDeliverySummary] = useState<Record<string, number>>({})
  const [recentJobs, setRecentJobs] = useState<any[]>([])
  const [previewSampleFlash, setPreviewSampleFlash] = useState(false)

  const editorRef = useRef<HTMLTextAreaElement | null>(null)

  const loadData = async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/whatsapp`, {
        cache: 'no-store',
        credentials: 'same-origin',
      })
      if (res.status === 403) {
        setForbidden(true)
        setLoading(false)
        return
      }
      if (!res.ok) {
        toast.error(tDynamic("تعذر تحميل إعدادات رسائل واتساب"))
        setLoading(false)
        return
      }
      const data = await res.json()
      setForbidden(false)
      if (data.defaults) setPlatformTemplates({ ...messageDefaults, ...data.defaults })
      if (data.templates) {
        const merged = { ...messageDefaults, ...data.templates }
        setTemplates(merged)
        setSavedTemplates(merged)
      }
      if (data.templateAudit) setTemplateAudit(data.templateAudit)
      if (data.settings) setSettings((prev) => ({ ...prev, ...data.settings, googleReviewUrl: String(data.settings.googleReviewUrl || '') }))
      if (data.policy) setPolicy(data.policy)
      if (data.mode) setMode(data.mode)
      if (data.sessionStatus) setSessionStatus(data.sessionStatus)
      setSenderNumber(data.wpSender?.senderNumber || '')
      setSessionId(data.wpSender?.sessionId || '')
      setCanAutoCreateSession(Boolean(data.wpSender?.canAutoCreateSession))
      setQrReady(Boolean(data.qrReady))
      if (data.deliverySummary) setDeliverySummary(data.deliverySummary)
      if (Array.isArray(data.recentJobs)) setRecentJobs(data.recentJobs)
    } catch {
      toast.error(tDynamic("تعذر الاتصال بالخادم لتحميل إعدادات الواتساب"))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadData()
  }, [slug])

  useEffect(() => {
    if (!qrUrl || sessionStatus === 'connected') return
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/whatsapp?qr=1&t=${Date.now()}`, {
          cache: 'no-store',
          credentials: 'same-origin',
        })
        const data = await res.json().catch(() => ({}))
        if (data.connected) {
          setQrUrl('')
          setSessionStatus('connected')
          if (data.senderNumber) setSenderNumber(data.senderNumber)
          if (data.sessionId) setSessionId(data.sessionId)
          setQrConnectedMsg(`تم ربط واتساب العيادة بنجاح (${data.senderNumber || 'متصل'})`)
          toast.success(tDynamic("تم ربط جلسة واتساب العيادة بنجاح"))
          void loadData()
        } else if (data.qrCode && data.qrCode !== qrUrl) {
          setQrUrl(data.qrCode)
        }
      } catch {}
    }, 5000)
    return () => clearInterval(timer)
  }, [qrUrl, sessionStatus, slug])

  useEffect(() => {
    const refresh = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/whatsapp?history=1`, { cache: 'no-store', credentials: 'same-origin' })
        if (!res.ok) return
        const data = await res.json()
        if (Array.isArray(data.recentJobs)) setRecentJobs(data.recentJobs)
        if (data.deliverySummary) setDeliverySummary(data.deliverySummary)
      } catch {}
    }
    const timer = setInterval(refresh, 30000)
    return () => clearInterval(timer)
  }, [slug])

  const visibleTemplateKeys = useMemo(() => {
    if (!policy) return PRIMARY_TEMPLATE_KEYS
    return PRIMARY_TEMPLATE_KEYS.filter((k) => {
      const pk = templateKeyToPolicyKey(k)
      return policy.features[pk]?.visible !== false
    })
  }, [policy])

  const currentKey = visibleTemplateKeys.includes(activeKey)
    ? activeKey
    : (visibleTemplateKeys[0] || 'booking_confirmation')

  const activeMeta = TEMPLATE_CATALOG[currentKey]
  const activePolicyKey = templateKeyToPolicyKey(currentKey)
  const activeSubPolicy = policy?.features[activePolicyKey]
  const activeText = templates[currentKey] ?? messageDefaults[currentKey]
  const validation = useMemo(() => validateTemplateText(activeText), [activeText])
  const hasUnsavedChanges = useMemo(
    () => PRIMARY_TEMPLATE_KEYS.some((k) => templates[k] !== savedTemplates[k]),
    [templates, savedTemplates],
  )

  const sampleContext = useMemo(() => resolveSampleContextForKey(activeKey), [activeKey])
  const previewRendered = useMemo(
    () => renderClinicMessage(activeText || messageDefaults[activeKey], sampleContext),
    [activeText, activeKey, sampleContext],
  )
  const previewLines = useMemo(() => previewRendered.split('\n'), [previewRendered])

  const getSettingChecked = (key: WhatsAppTemplateKey): boolean => {
    switch (key) {
      case 'payment_confirmed': return settings.sendPaymentConfirmation
      case 'queue_alert': return settings.sendQueueAlert
      case 'lab_result_ready': return settings.sendLabResult
      case 'booking_confirmation':
        return settings.sendBookingConfirmation
      case 'appointment_reminder':
        return settings.sendAppointmentReminder
      case 'appointment_rescheduled':
        return settings.sendRescheduledNotification
      case 'appointment_cancelled':
        return settings.sendCancelledNotification
      case 'prescription':
      case 'prescription_ready':
        return settings.sendPrescription
      case 'invoice':
      case 'invoice_ready':
        return settings.sendInvoice
      case 'follow_up_reminder':
        return settings.sendFollowUpReminder
      case 'post_visit_review':
        return settings.sendReviewRequest
      default:
        return true
    }
  }

  const setSettingChecked = (key: WhatsAppTemplateKey, checked: boolean) => {
    setSettings((prev) => {
      switch (key) {
        case 'payment_confirmed': return { ...prev, sendPaymentConfirmation: checked }
        case 'queue_alert': return { ...prev, sendQueueAlert: checked }
        case 'lab_result_ready': return { ...prev, sendLabResult: checked }
        case 'booking_confirmation':
          return { ...prev, sendBookingConfirmation: checked }
        case 'appointment_reminder':
          return { ...prev, sendAppointmentReminder: checked }
        case 'appointment_rescheduled':
          return { ...prev, sendRescheduledNotification: checked }
        case 'appointment_cancelled':
          return { ...prev, sendCancelledNotification: checked }
        case 'prescription':
        case 'prescription_ready':
          return { ...prev, sendPrescription: checked }
        case 'invoice':
        case 'invoice_ready':
          return { ...prev, sendInvoice: checked }
        case 'follow_up_reminder':
          return { ...prev, sendFollowUpReminder: checked }
        case 'post_visit_review':
          return { ...prev, sendReviewRequest: checked }
        default:
          return prev
      }
    })
  }

  const handleInsertToken = (token: string) => {
    const el = editorRef.current
    const current = activeText || ''
    if (el && typeof el.selectionStart === 'number') {
      const start = el.selectionStart
      const end = el.selectionEnd ?? start
      const next = current.slice(0, start) + token + current.slice(end)
      setTemplates((prev) => ({ ...prev, [activeKey]: next }))
      requestAnimationFrame(() => {
        el.focus()
        const pos = start + token.length
        el.setSelectionRange(pos, pos)
      })
    } else {
      const separator = current && !current.endsWith(' ') && !current.endsWith('\n') ? ' ' : ''
      setTemplates((prev) => ({ ...prev, [activeKey]: `${current}${separator}${token}` }))
    }
    toast.success(`تم إدراج المتغير ${token}`)
  }

  const handleRestoreCurrentDefault = () => {
    setTemplates((prev) => ({ ...prev, [activeKey]: platformTemplates[activeKey] }))
    toast.info(`تم استعادة النص الافتراضي لقالب «${tDynamic(activeMeta.titleAr)}». اضغط حفظ للاعتماد.`)
  }

  const handleSave = async (restoreAll = false) => {
    if (!restoreAll && !validation.valid) {
      toast.error(
        validation.lengthError ||
          `توجد متغيرات غير صالحة: ${validation.unknownTokens.join('، ')}`,
      )
      return
    }
    const reviewUrl = settings.googleReviewUrl.trim()
    if (reviewUrl && !/^https:\/\/[^\s]+\.[^\s]+/i.test(reviewUrl)) {
      setActiveKey('post_visit_review')
      toast.error(isRtl ? 'رابط تقييم جوجل لازم يبدأ بـ https://' : 'The Google review link must start with https://')
      return
    }
    if (settings.sendReviewRequest && !reviewUrl) {
      setActiveKey('post_visit_review')
      toast.error(isRtl ? 'اكتب رابط تقييم العيادة على جوجل الأول' : 'Add your clinic’s Google review link first')
      return
    }
    setSaving(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/whatsapp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(
          restoreAll
            ? { restoreAllDefaults: true, ...settings }
            : { templates: Object.fromEntries(PRIMARY_TEMPLATE_KEYS.filter(k => templates[k] !== savedTemplates[k]).map(k => [k, templates[k]])), ...settings },
        ),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || 'تعذر حفظ التغييرات')
        return
      }
      if (data.defaults) setPlatformTemplates({ ...messageDefaults, ...data.defaults })
      if (data.templates) {
        const merged = { ...messageDefaults, ...data.templates }
        setTemplates(merged)
        setSavedTemplates(merged)
      }
      if (data.templateAudit) setTemplateAudit(data.templateAudit)
      if (data.settings) setSettings((prev) => ({ ...prev, ...data.settings, googleReviewUrl: String(data.settings.googleReviewUrl || '') }))
      toast.success(restoreAll ? tDynamic("تمت استعادة كافة القوالب الافتراضية وحفظها") : tDynamic("تم حفظ قوالب وإعدادات رسائل واتساب بنجاح"))
    } catch {
      toast.error(tDynamic("تعذر الاتصال بالخادم أثناء الحفظ"))
    } finally {
      setSaving(false)
    }
  }

  const handleRecheckSession = async () => {
    setRechecking(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/whatsapp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'recheck_session' }),
      })
      const data = await res.json().catch(() => ({}))
      if (data.success) {
        toast.success(
          data.drained?.requeued > 0
            ? `الجلسة متصلة وتم استئناف ${data.drained.requeued} رسالة منتظرة`
            : tDynamic("جلسة الواتساب متصلة وتعمل بشكل طبيعي"),
        )
        void loadData()
      } else {
        toast.warning(tDynamic("الجلسة غير متصلة حاليًا — تأكد من مسح رمز QR من هاتف العيادة"))
        setSessionStatus('disconnected')
      }
    } catch {
      toast.error(tDynamic("تعذر فحص حالة الاتصال"))
    } finally {
      setRechecking(false)
    }
  }

  const handleLoadQr = async () => {
    setQrConnectedMsg('')
    setQrUrl('')
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/whatsapp?qr=1&t=${Date.now()}`, {
        cache: 'no-store',
        credentials: 'same-origin',
      })
      const cType = res.headers.get('content-type') || ''
      if (res.ok && cType.startsWith('image/')) {
        const blob = await res.blob()
        setQrUrl(URL.createObjectURL(blob))
        toast.info(tDynamic("امسح رمز QR من تطبيق واتساب على هاتف العيادة"))
        return
      }
      const data = await res.json().catch(() => ({}))
      if (data.sessionId) setSessionId(data.sessionId)
      if (data.senderNumber) setSenderNumber(data.senderNumber)
      if (data.connected) {
        setQrConnectedMsg(data.message || 'الجلسة متصلة بالفعل ولا تحتاج إلى مسح QR')
        setSessionStatus('connected')
        setQrUrl('')
        toast.success(tDynamic("الجلسة متصلة بالفعل"))
      } else if (data.qrCode) {
        setQrUrl(data.qrCode)
        toast.info(tDynamic("امسح رمز QR من تطبيق واتساب على هاتف العيادة"))
      } else {
        toast.error(data.error || 'تعذر عرض رمز QR حاليًا')
      }
    } catch {
      toast.error(tDynamic("تعذر جلب رمز QR"))
    }
  }

  const handleInitSession = async () => {
    setLinkingSession(true)
    setQrConnectedMsg('')
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/whatsapp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'init_session' }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) {
        toast.error(data.error || 'تعذر إنشاء جلسة واتساب للعيادة')
        return
      }
      if (data.sessionId) setSessionId(data.sessionId)
      if (data.senderNumber) setSenderNumber(data.senderNumber)
      setQrReady(true)
      if (data.connected) {
        setSessionStatus('connected')
        setQrUrl('')
        setQrConnectedMsg('الجلسة متصلة وجاهزة للإرسال')
        toast.success(tDynamic("تم ربط جلسة واتساب العيادة بنجاح"))
      } else if (data.qrCode) {
        setSessionStatus('disconnected')
        setQrUrl(data.qrCode)
        toast.info(tDynamic("امسح رمز QR من تطبيق واتساب لربط رقم العيادة"))
      } else {
        await handleLoadQr()
      }
    } catch {
      toast.error(tDynamic("تعذر الاتصال بالخادم"))
    } finally {
      setLinkingSession(false)
    }
  }

  const handleReconnectSession = async () => {
    setLinkingSession(true)
    try {
      const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/whatsapp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'reconnect_session' }),
      })
      const data = await res.json().catch(() => ({}))
      if (data.connected) {
        setSessionStatus('connected')
        setQrUrl('')
        setQrConnectedMsg('تمت إعادة الاتصال بالجلسة بنجاح')
        toast.success(tDynamic("تمت إعادة الاتصال بنجاح"))
        void loadData()
      } else if (data.qrCode) {
        setQrUrl(data.qrCode)
        toast.info(tDynamic("يرجى مسح رمز QR لإعادة الربط"))
      } else {
        toast.error(data.error || 'تعذر إعادة الاتصال بالجلسة')
      }
    } catch {
      toast.error(tDynamic("تعذر الاتصال بالخادم"))
    } finally {
      setLinkingSession(false)
    }
  }

  // Auto-poll connection status while QR code is displayed
  useEffect(() => {
    if (!qrUrl || sessionStatus === 'connected') return
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/whatsapp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ action: 'recheck_session' }),
        })
        const data = await res.json().catch(() => ({}))
        if (data?.health?.connected) {
          setSessionStatus('connected')
          setQrUrl('')
          setQrConnectedMsg('تم مسح الكود والاتصال بنجاح!')
          if (data.health.senderNumber) setSenderNumber(data.health.senderNumber)
          toast.success(tDynamic("تم ربط واتساب العيادة بنجاح"))
          void loadData()
        }
      } catch {}
    }, 5000)
    return () => clearInterval(timer)
  }, [qrUrl, sessionStatus, slug])

  if (loading) return <PageSkeleton variant="cards" />

  if (forbidden || (policy && !policy.sectionVisible)) {
    return (
      <div className="p-6 md:p-10 max-w-3xl mx-auto" dir={dir}>
        <div className="yalla-card p-8 border border-border text-center space-y-3">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-muted flex items-center justify-center text-muted-foreground">
            <Lock className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-black text-foreground">{tDynamic("قسم رسائل واتساب غير متاح")}</h1>
          <p className="text-sm text-muted-foreground leading-relaxed">{tDynamic("تم إخفاء أو تعطيل ميزة رسائل واتساب لهذه العيادة من قِبل إدارة المنصة. كافة القوالب والبيانات السابقة تبقى محفوظة بأمان.")}</p>
        </div>
      </div>
    )
  }

  const auditInfo = templateAudit[activeKey]
  const isOwnerServiceOff = policy && !policy.serviceEnabled

  return (
    <div className="p-4 md:p-8 space-y-6 max-w-7xl mx-auto" dir={dir}>
      {/* 1. SaaS Header Banner */}
      <div data-tour="wa-header" className="yalla-card p-5 md:p-6 border border-border space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                <MessageSquare className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-xl md:text-2xl font-black text-foreground">{SHOW_TEMPLATE_EDITOR ? tDynamic("إعدادات وقوالب رسائل واتساب") : (isRtl ? "ربط واتساب العيادة" : "Clinic WhatsApp link")}</h1>
                <p className="text-xs text-muted-foreground">{SHOW_TEMPLATE_EDITOR ? tDynamic("صمّم رسائل عيادتك الاحترافية عبر WP Sender مع معاينة فورية مطابقة لشكل الرسالة لدى المريض.") : (isRtl ? "امسح كود QR من واتساب العيادة وتابع حالة الربط. الرسائل بتتبعت تلقائي من رقم العيادة." : "Scan the QR code with the clinic WhatsApp and check the link status. Messages are sent automatically from the clinic number.")}</p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Connection Status Pill */}
            {isOwnerServiceOff ? (
              <Badge className="bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25 px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />{tDynamic("متوقف من إدارة المنصة")}</Badge>
            ) : sessionStatus === 'verification_failed' ? (
              <Badge className="bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30 px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />{tDynamic("تعذر التحقق من الاتصال")}</Badge>
            ) : mode === 'mock' ? (
              <Badge className="bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30 px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />{tDynamic("وضع تجريبي (Mock)")}</Badge>
            ) : sessionStatus === 'connected' ? (
              <Badge className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25 px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5">
                <Wifi className="w-3.5 h-3.5" />{tDynamic("متصل وجاهز")}{senderNumber ? `(${senderNumber})` : ''}
              </Badge>
            ) : (
              <Badge className="bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30 px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5">
                <WifiOff className="w-3.5 h-3.5" />{tDynamic("غير متصل")}</Badge>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleRecheckSession}
              disabled={rechecking || Boolean(isOwnerServiceOff)}
              className="rounded-xl text-xs font-bold h-9"
            >
              <RefreshCw className={`w-3.5 h-3.5 ml-1.5 ${rechecking ? 'animate-spin' : ''}`} />{tDynamic("فحص الاتصال واستئناف الطابور")}</Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleSave(true)}
              disabled={saving}
              className="rounded-xl text-xs font-bold h-9 text-amber-700 dark:text-amber-300 border-amber-500/30 hover:bg-amber-500/10"
            >
              <RotateCcw className="w-3.5 h-3.5 ml-1.5" />{tDynamic("استعادة الافتراضي للكل")}</Button>
          </div>
        </div>

        {/* Live Queue Telemetry Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-3 border-t border-border">
          <div className="rounded-xl bg-muted/40 border border-border px-3 py-2">
            <span className="text-[0.6875rem] text-muted-foreground block">{tDynamic("في الطابور")}</span>
            <span className="text-base font-black font-mono text-sky-600 dark:text-sky-400">
              {deliverySummary.queued || 0}
            </span>
          </div>
          <div className="rounded-xl bg-muted/40 border border-border px-3 py-2">
            <span className="text-[0.6875rem] text-muted-foreground block">{tDynamic("بانتظار الاتصال")}</span>
            <span className="text-base font-black font-mono text-amber-600 dark:text-amber-400">
              {deliverySummary.waiting_for_connection || 0}
            </span>
          </div>
          <div className="rounded-xl bg-muted/40 border border-border px-3 py-2">
            <span className="text-[0.6875rem] text-muted-foreground block">{tDynamic("مقبولة / مرسلة للمزود")}</span>
            <span className="text-base font-black font-mono text-emerald-600 dark:text-emerald-400">
              {(deliverySummary.accepted_by_provider || 0) + (deliverySummary.sent || 0)}
            </span>
          </div>
          <div className="rounded-xl bg-muted/40 border border-border px-3 py-2">
            <span className="text-[0.6875rem] text-muted-foreground block">{tDynamic("تم التسليم المؤكد")}</span>
            <span className="text-base font-black font-mono text-emerald-700 dark:text-emerald-300">
              {deliverySummary.delivered || 0}
            </span>
          </div>
          <div className="rounded-xl bg-muted/40 border border-border px-3 py-2 col-span-2 sm:col-span-1">
            <span className="text-[0.6875rem] text-muted-foreground block">{tDynamic("تعذّر / يحتاج مراجعة")}</span>
            <span className="text-base font-black font-mono text-rose-600 dark:text-rose-400">
              {deliverySummary.failed || 0}
            </span>
          </div>
        </div>

        {isOwnerServiceOff && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs font-bold text-amber-800 dark:text-amber-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{tDynamic("تم إيقاف خدمة الإرسال التلقائي مؤقتًا من مالك المنصة. يمكنك مراجعة نصوص القوالب، ولن تُرسل رسائل حتى إعادة التفعيل.")}</span>
          </div>
        )}
      </div>

{SHOW_TEMPLATE_EDITOR && (<>
      {/* 2. Message Type Selector Tabs (Modern SaaS Pill Cards) */}
      <div data-tour="wa-types" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {visibleTemplateKeys.map((key) => {
          const item = TEMPLATE_CATALOG[key]
          const Icon = TEMPLATE_ICONS[key]
          const isSelected = activeKey === key
          const subPol = policy?.features[templateKeyToPolicyKey(key)]
          const isActive = subPol ? subPol.enabled : getSettingChecked(key)
          return (
            <button
              key={key}
              type="button"
              onClick={() => setActiveKey(key)}
              className={`text-right p-3.5 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                isSelected
                  ? 'border-primary bg-primary/8 shadow-xs ring-2 ring-primary/20'
                  : 'border-border bg-card hover:bg-muted/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                    isSelected ? 'bg-primary text-white' : 'bg-muted text-muted-foreground'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </span>
                <span
                  className={`text-[0.625rem] font-bold px-2 py-0.5 rounded-full ${
                    isActive
                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'bg-muted text-muted-foreground'
                  }`}
                >
                  {subPol?.autoSend ? tDynamic("تلقائي") : subPol?.allowManualSend ? tDynamic("يدوي") : isActive ? tDynamic("مفعل") : tDynamic("متوقف")}
                </span>
              </div>
              <div>
                <p className="text-xs font-black text-foreground leading-snug">{item.titleAr}</p>
                <p className="text-[0.625rem] text-muted-foreground mt-0.5">{item.categoryAr}</p>
              </div>
            </button>
          )
        })}
      </div>

</>)}
      {/* 3. Main Split Workspace: Wide Editor + Live WhatsApp Preview */}
      <div data-tour="wa-editor" className="grid lg:grid-cols-12 gap-6 items-start">
{SHOW_TEMPLATE_EDITOR && (<>
        {/* Editor Column */}
        <div className="lg:col-span-7 yalla-card p-5 md:p-6 border border-border space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-border">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-black text-foreground">{tDynamic(activeMeta.titleAr)}</h2>
                {auditInfo?.mode === 'custom' ? (
                  <Badge variant="outline" className="text-[0.625rem] font-bold border-primary/30 text-primary">{tDynamic("مخصص")}</Badge>
                ) : (
                  <Badge variant="outline" className="text-[0.625rem] font-bold">{tDynamic("افتراضي")}</Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground">{tDynamic(activeMeta.subtitleAr)}</p>
            </div>

            {/* Active Toggle (respecting Owner Lock) */}
            <div className="flex items-center gap-2.5 bg-muted/40 border border-border px-3 py-2 rounded-xl shrink-0">
              {activeSubPolicy?.lockedByOwner ? (
                <div className="flex items-center gap-1.5 text-[0.6875rem] font-bold text-muted-foreground">
                  <Lock className="w-3.5 h-3.5" />
                  <span>مضبوط من الإدارة ({activeSubPolicy.autoSend ? tDynamic("تلقائي") : activeSubPolicy.allowManualSend ? tDynamic("يدوي") : tDynamic("معطل")})</span>
                </div>
              ) : (
                <>
                  <span className="text-xs font-bold text-foreground">
                    {activeKey === 'prescription' || activeKey === 'invoice' ? tDynamic("الإرسال التلقائي") : tDynamic("تفعيل الرسالة")}
                  </span>
                  <Switch
                    checked={getSettingChecked(activeKey)}
                    onCheckedChange={(checked) => setSettingChecked(activeKey, checked)}
                  />
                </>
              )}
            </div>
          </div>

          {activeKey === 'queue_alert' && <label className="flex items-center gap-3 text-sm font-bold">{tDynamic("عدد المرضى المتبقين قبل التنبيه")}<input type="number" min={1} max={10} value={settings.queueAlertAhead ?? 2} onChange={e => setSettings(prev => ({...prev, queueAlertAhead: Math.max(1, Math.min(10, Number(e.target.value) || 2))}))} className="border rounded-lg p-2 w-20 bg-background" /></label>}
          {currentKey === 'post_visit_review' && (
            <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-2">
              <label htmlFor="google-review-url" className="flex items-center gap-1.5 text-xs font-black text-foreground">
                <Star className="w-3.5 h-3.5 text-amber-500" />
                {isRtl ? 'رابط تقييم العيادة على جوجل' : 'Clinic Google review link'}
              </label>
              <input
                id="google-review-url"
                type="url"
                inputMode="url"
                dir="ltr"
                placeholder="https://g.page/r/…/review"
                value={settings.googleReviewUrl}
                disabled={activeSubPolicy?.lockedByOwner}
                onChange={(e) => setSettings((prev) => ({ ...prev, googleReviewUrl: e.target.value }))}
                className="w-full h-10 rounded-xl border border-border bg-background px-3 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:opacity-60"
              />
              <p className="text-[0.6875rem] text-muted-foreground leading-relaxed">
                {isRtl
                  ? 'من Google Business Profile اختار «اطلب تقييمات» وانسخ الرابط. الرسالة بتتبعت مرة واحدة بس لكل مريض كل 3 شهور، ما بين 10 الصبح و9 بالليل.'
                  : 'In Google Business Profile choose “Ask for reviews” and copy the link. A patient gets this message at most once every 3 months, between 10 AM and 9 PM.'}
              </p>
            </div>
          )}

          {currentKey === 'follow_up_reminder' && (
            <div className="rounded-xl border border-primary/20 bg-primary/5 px-3.5 py-2.5 flex items-start gap-2 text-xs font-medium text-foreground">
              <CalendarHeart className="w-4 h-4 shrink-0 text-primary mt-0.5" />
              <span>
                {isRtl
                  ? 'لما الدكتور يحدد «ميعاد المتابعة» في الروشتة، المريض بيوصله تذكير قبلها بيوم الساعة 10 الصبح ومعاه رابط الحجز. لو الميعاد اتغير أو اتشال، التذكير بيتعدل لوحده.'
                  : 'When the doctor sets a follow-up date in the prescription, the patient gets a reminder at 10 AM the day before, with the booking link. If the date changes or is removed, the reminder updates automatically.'}
              </span>
            </div>
          )}

          {activeMeta.privacyNoteAr && (
            <div className="rounded-xl bg-emerald-500/8 border border-emerald-500/20 px-3.5 py-2.5 flex items-center gap-2 text-xs font-medium text-emerald-800 dark:text-emerald-200">
              <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>{tDynamic(activeMeta.privacyNoteAr)}</span>
            </div>
          )}

          {activeSubPolicy?.editPermission === 'read_only' && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-200">
              <Lock className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>{tDynamic("محدد بواسطة إدارة المنصة: هذا القالب للقراءة فقط ومضبوط مركزيًا لحماية الهوية، ولا يمكن تعديله من العيادة.")}</span>
            </div>
          )}

          {/* 1-Click Variable Insertion Bar */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-foreground">{tDynamic("إدراج متغير ديناميكي بضغطة واحدة")}</span>
              <span className="text-[0.6875rem] text-muted-foreground">{tDynamic("يُضاف مكان المؤشر")}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {TEMPLATE_VARIABLE_DEFS.filter((v) => {
                const allowedTokens = TEMPLATE_ALLOWED_TOKENS_PER_KEY[activeKey]
                if (allowedTokens) {
                  return allowedTokens.includes(v.token)
                }
                if (v.docOnly) {
                  return activeKey === 'prescription' || activeKey === 'invoice'
                }
                return true
              }).map((v) => {
                const isRecommended = activeMeta.recommendedVars.includes(v.token)
                const isReadOnly = activeSubPolicy?.editPermission === 'read_only'
                return (
                  <button
                    key={v.token}
                    type="button"
                    title={tDynamic(v.descriptionAr)}
                    disabled={isReadOnly}
                    onClick={() => handleInsertToken(v.token)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                      isReadOnly
                        ? 'opacity-50 cursor-not-allowed bg-muted text-muted-foreground border-border'
                        : isRecommended
                        ? 'bg-primary/10 text-primary border-primary/30 hover:bg-primary/15 cursor-pointer'
                        : 'bg-muted/50 text-foreground border-border hover:bg-muted cursor-pointer'
                    }`}
                  >
                    <Plus className="w-3 h-3" />
                    <span>{tDynamic(v.labelAr)}</span>
                    <code className="text-[0.625rem] font-mono opacity-80" dir="ltr">
                      {language === 'en' ? '' : v.token}
                    </code>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Wide Editor Textarea */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-foreground">{tDynamic("نص الرسالة")}{activeSubPolicy?.editPermission === 'read_only' ? tDynamic("(🔒 للعرض فقط)") : tDynamic("(يدعم *التنسيق العريض* والرموز التعبيرية والأسطر)")}
              </span>
              <span
                className={`font-mono font-bold ${
                  activeText.length > MAX_TEMPLATE_LENGTH ? 'text-rose-600' : 'text-muted-foreground'
                }`}
              >
                {activeText.length} / {MAX_TEMPLATE_LENGTH}
              </span>
            </div>
            <textarea
              ref={editorRef}
              value={activeText}
              readOnly={activeSubPolicy?.editPermission === 'read_only'}
              onChange={(e) => setTemplates((prev) => ({ ...prev, [activeKey]: e.target.value }))}
              rows={7}
              maxLength={MAX_TEMPLATE_LENGTH}
              className={`w-full rounded-2xl border p-4 text-sm leading-7 text-foreground focus:outline-none resize-y ${
                activeSubPolicy?.editPermission === 'read_only'
                  ? 'bg-muted/30 border-border text-muted-foreground cursor-not-allowed'
                  : 'border-input bg-background focus:ring-2 focus:ring-primary/40'
              }`}
              placeholder={tDynamic("اكتب نص رسالة الواتساب هنا...")}
            />
            {!validation.valid && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-300">
                {validation.lengthError ||
                  `متغير غير مدعوم: ${validation.unknownTokens.join('، ')} — استخدم المتغيرات الجاهزة بالأعلى فقط.`}
              </div>
            )}
          </div>

          {/* Audit + Actions Footer */}
          <div className="pt-3 border-t border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 text-[0.6875rem] text-muted-foreground">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              {auditInfo?.updatedAt ? (
                <span>{tDynamic("آخر تعديل:")}{new Date(auditInfo.updatedAt).toLocaleString(language === 'en' ? 'en-GB' : 'ar-EG')}
                  {auditInfo.updatedBy ? ` • بواسطة ${auditInfo.updatedBy}` : ''}
                </span>
              ) : (
                <span>{tDynamic("قالب افتراضي قياسي")}</span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setPreviewSampleFlash(true)
                  setTimeout(() => setPreviewSampleFlash(false), 700)
                }}
                className="rounded-xl text-xs font-bold h-9"
              >
                <Eye className="w-3.5 h-3.5 ml-1.5" />{tDynamic("معاينة ببيانات تجريبية")}</Button>
              {activeSubPolicy?.editPermission !== 'read_only' && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleRestoreCurrentDefault}
                    className="rounded-xl text-xs font-bold h-9"
                  >
                    <RotateCcw className="w-3.5 h-3.5 ml-1.5" />{tDynamic("استعادة الافتراضي")}</Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleSave(false)}
                    disabled={saving || !validation.valid}
                    className="rounded-xl text-xs font-black h-9 px-5 yalla-gradient-btn text-white shadow-sm"
                  >
                    <Save className="w-3.5 h-3.5 ml-1.5" />
                    {saving ? tDynamic("جاري الحفظ...") : hasUnsavedChanges ? tDynamic("حفظ التعديلات") : tDynamic("حفظ القالب")}
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>

</>)}
        {/* Live WhatsApp Chat Bubble Preview Column */}
        <div className={SHOW_TEMPLATE_EDITOR ? "lg:col-span-5 space-y-4" : "lg:col-span-12 mx-auto w-full max-w-xl space-y-4"}>
{SHOW_TEMPLATE_EDITOR && (<>
          <div className="yalla-card border border-border overflow-hidden">
            <div className="px-4 py-3 border-b border-border flex items-center justify-between bg-muted/30">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-primary" />
                <h3 className="text-xs font-black text-foreground">{tDynamic("معاينة حية كما تظهر للمريض")}</h3>
              </div>
              <Badge className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20 text-[0.625rem]">
                WhatsApp Chat
              </Badge>
            </div>

            {/* Mock Phone Chat Frame */}
            <div className="bg-[#EFEAE2] dark:bg-[#0B141A] p-4 min-h-[340px] flex flex-col justify-between transition-all">
              {/* Top Chat Header */}
              <div className="rounded-xl bg-[#075E54] dark:bg-[#202C33] text-white px-3.5 py-2.5 flex items-center justify-between shadow-xs mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-emerald-400/25 flex items-center justify-center text-xs font-black">
                    {tDynamic(sampleContext.clinicName)?.slice(0, 1) || (language === "en" ? "C" : tDynamic("ع"))}
                  </div>
                  <div>
                    <p className="text-xs font-bold leading-tight">{sampleContext.clinicName || 'العيادة'}</p>
                    <p className="text-[0.625rem] text-emerald-200 font-mono" dir="ltr">
                      {senderNumber || 'غير مرتبط برقم بعد'}
                    </p>
                  </div>
                </div>
                <span className="text-[0.625rem] bg-white/15 px-2 py-0.5 rounded-md font-bold">
                  {tDynamic(activeMeta.titleAr)}
                </span>
              </div>

              {/* Chat Bubble */}
              <div className="flex justify-start">
                <div
                  className={`max-w-[92%] rounded-2xl rounded-tr-xs bg-[#D9FDD3] dark:bg-[#005C4B] text-[#111B21] dark:text-[#E9EDEF] px-4 py-3 shadow-sm text-[0.8125rem] leading-6 transition-all ${
                    previewSampleFlash ? 'ring-2 ring-primary scale-[1.01]' : ''
                  }`}
                >
                  <div className="space-y-1 break-words" data-no-translate dir="auto">
                    {previewLines.map((line, i) =>
                      line.trim() === '' ? (
                        <div key={i} className="h-2" />
                      ) : (
                        <p key={i}>
                          {parseWhatsAppPreviewLine(line).map((seg, idx) =>
                            seg.type === 'bold' ? (
                              <strong key={idx} className="font-black">
                                {seg.value}
                              </strong>
                            ) : seg.type === 'link' ? (
                              <span key={idx} className="text-[#027EB5] dark:text-[#53BDEB] underline font-mono text-[0.6875rem] break-all" dir="ltr">
                                {seg.value}
                              </span>
                            ) : (
                              <span key={idx}>{seg.value}</span>
                            ),
                          )}
                        </p>
                      ),
                    )}
                  </div>
                  <div className="flex items-center justify-end gap-1 mt-1.5 text-[0.625rem] text-[#667781] dark:text-[#8696A0]">
                    <span>{tDynamic("07:32 م")}</span>
                    <CheckCheck className="w-3.5 h-3.5 text-[#53BDEB]" />
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-2 text-[0.625rem] text-[#667781] dark:text-[#8696A0] text-center">{tDynamic("بيانات المعاينة:")}{sampleContext.patientName} • {sampleContext.branchName}
              </div>
            </div>
          </div>

</>)}
          {/* QR Session Link Card */}
          <div className="yalla-card p-4 border border-border space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <QrCode className="w-4 h-4 text-primary" />
                <div>
                  <h3 className="text-xs font-black text-foreground">{tDynamic("ربط جلسة واتساب الخاصة بالعيادة")}</h3>
                  {sessionId && (
                    <span className="text-[0.625rem] font-mono text-muted-foreground block">
                      Session: {sessionId} {senderNumber ? `• ${senderNumber}` : ''}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {!sessionId && (canAutoCreateSession || policy?.serviceEnabled) && !isOwnerServiceOff && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={linkingSession}
                    onClick={handleInitSession}
                    className="rounded-xl bg-[#0D9488] hover:bg-[#0D9488]/90 text-white text-xs font-bold h-8 cursor-pointer"
                  >
                    {linkingSession ? tDynamic("جاري الإنشاء...") : tDynamic("إنشاء وربط جلسة واتساب")}
                  </Button>
                )}
                {sessionId && sessionStatus !== 'connected' && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleLoadQr}
                      className="rounded-xl text-xs font-bold h-8 cursor-pointer"
                    >{tDynamic("عرض / تحديث QR")}</Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={linkingSession}
                      onClick={handleReconnectSession}
                      className="rounded-xl text-xs font-bold h-8 cursor-pointer"
                    >{tDynamic("إعادة الاتصال")}</Button>
                  </>
                )}
              </div>
            </div>
            {!qrReady && !sessionId && (
              <p className="text-xs text-muted-foreground">{tDynamic("اضغط على «إنشاء وربط جلسة واتساب» لإنشاء جلسة مستقلة لعيادتك ومسح كود QR.")}</p>
            )}
            {qrConnectedMsg && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                {qrConnectedMsg}
              </div>
            )}
            {qrUrl && (
              <div className="flex flex-col items-center gap-2 p-3 rounded-xl bg-white border border-border">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qrUrl} alt="WhatsApp Session QR" className="w-48 h-48 object-contain" />
                <span className="text-[0.6875rem] font-bold text-slate-600">{tDynamic("افتح واتساب ← الأجهزة المرتبطة ← ربط جهاز")}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 4. Recent Queue Jobs Table */}
      {recentJobs.length > 0 && (
        <div data-tour="wa-jobs" className="yalla-card p-5 border border-border space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black text-foreground">{tDynamic("أحدث حالات الإرسال لهذه العيادة")}</h3>
            <span className="text-[0.6875rem] text-muted-foreground">{tDynamic("الحالات الفعلية من طابور الخادم")}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground text-right">
                  <th className="py-2 px-2 font-bold">{tDynamic("المريض")}</th>
                  <th className="py-2 px-2 font-bold">{tDynamic("النوع")}</th>
                  <th className="py-2 px-2 font-bold">{tDynamic("الحالة")}</th>
                  <th className="py-2 px-2 font-bold">{tDynamic("ملاحظة")}</th>
                </tr>
              </thead>
              <tbody>
                {recentJobs.map((j) => (
                  <tr key={j.id} className="border-b border-border/60 last:border-0">
                    <td className="py-2.5 px-2 font-bold text-foreground">{j.patientName || 'مريض'}</td>
                    <td className="py-2.5 px-2 text-muted-foreground">
                      {j.jobType === 'booking_confirmation'
                        ? tDynamic("تأكيد الحجز")
                        : j.jobType === 'appointment_reminder'
                        ? tDynamic("تذكير موعد")
                        : j.jobType === 'appointment_rescheduled'
                        ? tDynamic("تعديل موعد")
                        : j.jobType === 'appointment_cancelled'
                        ? tDynamic("إلغاء موعد")
                        : j.jobType === 'prescription_ready'
                        ? tDynamic("روشتة")
                        : j.jobType === 'payment_confirmed' ? tDynamic("تأكيد الدفع")
                        : j.jobType === 'queue_alert' ? tDynamic("اقتراب الدور")
                        : j.jobType === 'lab_result_ready' ? tDynamic("جاهزية النتائج")
                        : tDynamic("فاتورة")}
                    </td>
                    <td className="py-2.5 px-2">
                      <WhatsAppDeliveryBadge
                        status={j.status}
                        lastError={j.lastError}
                        sentAt={j.sentAt}
                        deliveredAt={j.deliveredAt}
                        compact
                      />
                    </td>
                    <td className="py-2.5 px-2 text-[0.6875rem] text-muted-foreground">{j.lastError || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
