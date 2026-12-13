'use client'

import { useState, useEffect, useMemo, useRef } from 'react'
import { useLanguage } from '@/context/LanguageContext'
import {
  MessageSquare,
  Radio,
  Wifi,
  WifiOff,
  ShieldAlert,
  AlertTriangle,
  Play,
  RotateCcw,
  CheckCircle2,
  XCircle,
  Clock,
  Search,
  Sliders,
  X,
  QrCode,
  RefreshCw,
  Unlink,
  Send,
  Eye,
  EyeOff,
  Sparkles,
  CheckCheck,
  Building2,
  Moon,
  Copy,
  History,
  FileText,
  CalendarCheck2,
  CalendarClock,
  CalendarX2,
  BellRing,
  Receipt,
  AlertOctagon,
  Trash2,
  Plus,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { toast } from 'sonner'
import {
  PRIMARY_WHATSAPP_SUB_FEATURES,
  DEFAULT_PLATFORM_WHATSAPP_DEFAULTS,
  WHATSAPP_SUB_FEATURE_LABELS,
  type PlatformWhatsAppDefaults,
  type WhatsAppSubFeatureKey,
  type WhatsAppSubFeatureMode,
  type WhatsAppEditPermission,
  type DocumentEditResendPolicy,
  type OwnerWhatsAppPolicyInput,
} from '@/lib/whatsapp-policy'
import {
  PRIMARY_TEMPLATE_KEYS,
  TEMPLATE_CATALOG,
  TEMPLATE_VARIABLE_DEFS,
  TEMPLATE_ALLOWED_TOKENS_PER_KEY,
  messageDefaults,
  renderClinicMessage,
  parseWhatsAppPreviewLine,
  validateTemplateText,
  type WhatsAppTemplateKey,
} from '@/lib/clinic-message-templates'
import { serverMessage } from '@/lib/utils'

export interface ClinicPolicyItem {
  clinicId: string
  slug: string
  clinicName: string
  doctorName?: string
  phone?: string
  rawPolicy: OwnerWhatsAppPolicyInput | null
  effectivePolicy: PlatformWhatsAppDefaults
  sessionStatus: 'connected' | 'disconnected' | 'linking' | 'unknown' | string
  wpSender?: {
    configured: boolean
    mode: string
    sessionId?: string
    senderNumber: string
    livePlatformEnabled: boolean
  }
  settings?: any
  templates?: Record<string, string>
  monthlyUsage?: number
}

const MESSAGE_ICONS: Record<string, any> = {
  booking_confirmation: CalendarCheck2,
  appointment_reminder: BellRing,
  appointment_rescheduled: CalendarClock,
  appointment_cancelled: CalendarX2,
  queue_alert: BellRing,
  prescription_ready: FileText,
  invoice_ready: Receipt,
  prescription: FileText,
  invoice: Receipt,
}

export function OwnerWhatsAppManager() {
  const { isRtl, dir } = useLanguage()
  const [activeTab, setActiveTab] = useState<'overview' | 'clinics' | 'messages' | 'templates' | 'logs' | 'security'>('overview')
  const [loading, setLoading] = useState(true)

  // Platform governance state
  const [platformDefaults, setPlatformDefaults] = useState<PlatformWhatsAppDefaults>(DEFAULT_PLATFORM_WHATSAPP_DEFAULTS)
  const [clinics, setClinics] = useState<ClinicPolicyItem[]>([])
  const [auditLogs, setAuditLogs] = useState<any[]>([])

  // Template Studio state
  const [templates, setTemplates] = useState<Record<string, string>>(messageDefaults)
  const [activeTemplateKey, setActiveTemplateKey] = useState<WhatsAppTemplateKey>('booking_confirmation')
  const [customDrafts, setCustomDrafts] = useState<Record<string, string>>({})
  const [savingTemplates, setSavingTemplates] = useState(false)
  const editorRef = useRef<HTMLTextAreaElement | null>(null)

  const templateDraft = customDrafts[activeTemplateKey] ?? (templates[activeTemplateKey] || messageDefaults[activeTemplateKey] || '')
  const setTemplateDraft = (val: string | ((prev: string) => string)) => {
    setCustomDrafts((prev) => {
      const current = prev[activeTemplateKey] ?? (templates[activeTemplateKey] || messageDefaults[activeTemplateKey] || '')
      const next = typeof val === 'function' ? val(current) : val
      return { ...prev, [activeTemplateKey]: next }
    })
  }

  // Drawer (Side Panel) for individual clinic management
  const [drawerClinic, setDrawerClinic] = useState<ClinicPolicyItem | null>(null)
  const [drawerSubTab, setDrawerSubTab] = useState<'conn' | 'msgs' | 'reminders' | 'perms' | 'logs'>('conn')
  const [drawerPolicyDraft, setDrawerPolicyDraft] = useState<OwnerWhatsAppPolicyInput>({})
  const [drawerSettingsDraft, setDrawerSettingsDraft] = useState<any>({ reminders: [[24, 'hour'], [2, 'hour']] })
  const [savingDrawer, setSavingDrawer] = useState(false)
  const [qrCodeData, setQrCodeData] = useState<string | null>(null)
  const [qrError, setQrError] = useState<string | null>(null)
  const [loadingQr, setLoadingQr] = useState(false)

  // Queue Monitor & Logs state
  const [jobs, setJobs] = useState<any[]>([])
  const [queueStats, setQueueStats] = useState<Record<string, number>>({})
  const [logsLoading, setLogsLoading] = useState(false)
  const [logStatusFilter, setLogStatusFilter] = useState<string>('')
  const [logClinicFilter, setLogClinicFilter] = useState<string>('')
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null)
  const [cancellingJobId, setCancellingJobId] = useState<string | null>(null)
  const [drainingQueue, setDrainingQueue] = useState(false)

  // Search & Filter for Clinics table
  const [clinicSearchQuery, setClinicSearchQuery] = useState('')
  const [clinicStatusFilter, setClinicStatusFilter] = useState<'all' | 'connected' | 'disconnected' | 'disabled'>('all')

  // Modals & Action Dialogs
  const [emergencyConfirmOpen, setEmergencyConfirmOpen] = useState(false)
  const [togglingEmergency, setTogglingEmergency] = useState(false)
  const [testPreviewOpen, setTestPreviewOpen] = useState(false)
  const [testPhone, setTestPhone] = useState('')
  const [sendingTest, setSendingTest] = useState(false)
  const [batchApplyConfirmOpen, setBatchApplyConfirmOpen] = useState(false)
  const [applyingBatch, setApplyingBatch] = useState(false)
  const [copySettingsOpen, setCopySettingsOpen] = useState(false)
  const [copySourceId, setCopySourceId] = useState('')
  const [copyTargetId, setCopyTargetId] = useState('')
  const [copyingSettings, setCopyingSettings] = useState(false)

  // 1. Fetch Platform Governance & Clinics Data
  const fetchData = async () => {
    try {
      setLoading(true)
      const res = await fetch('/api/owner/whatsapp/policy', {
        headers: { 'Cache-Control': 'no-store' },
        credentials: 'same-origin',
      })
      if (!res.ok) throw new Error((isRtl ? 'فشل تحميل سياسات واتساب من الخادم' : 'Failed to load WhatsApp policies from the server'))
      const data = await res.json()
      if (data.platformDefaults) {
        setPlatformDefaults(data.platformDefaults)
      }
      if (data.templates) {
        setTemplates((prev) => ({ ...prev, ...data.templates }))
        setTemplateDraft(data.templates[activeTemplateKey] || messageDefaults[activeTemplateKey] || '')
      }
      if (Array.isArray(data.clinics)) {
        setClinics(data.clinics)
      }
      if (Array.isArray(data.auditLogs)) {
        setAuditLogs(data.auditLogs)
      }
    } catch (err: any) {
      toast.error(err.message || (isRtl ? 'حدث خطأ أثناء تحميل البيانات' : 'An error occurred while loading data'))
    } finally {
      setLoading(false)
    }
  }

  // 2. Fetch Queue Logs
  const fetchLogs = async () => {
    try {
      setLogsLoading(true)
      const params = new URLSearchParams()
      if (logClinicFilter) params.set('clinicId', logClinicFilter)
      if (logStatusFilter) params.set('status', logStatusFilter)
      const res = await fetch(`/api/owner/whatsapp/logs?${params.toString()}`, {
        headers: { 'Cache-Control': 'no-store' },
        credentials: 'same-origin',
      })
      if (!res.ok) return
      const data = await res.json()
      if (data.stats) setQueueStats(data.stats)
      if (Array.isArray(data.jobs)) setJobs(data.jobs)
    } catch {
      toast.error((isRtl ? 'تعذر تحميل سجل الرسائل' : 'Could not load the message log'))
    } finally {
      setLogsLoading(false)
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchData()
  }, [])

  useEffect(() => {
    if (activeTab === 'logs' || activeTab === 'overview' || drawerSubTab === 'logs') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void fetchLogs()
    }
  }, [activeTab, logClinicFilter, logStatusFilter, drawerSubTab])

  useEffect(() => {
    if (!drawerClinic || !qrCodeData || drawerClinic.sessionStatus === 'connected') return
    const timer = setInterval(async () => {
      try {
        const res = await fetch('/api/owner/whatsapp/sync-status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ clinicId: drawerClinic.clinicId, requeueWaiting: false }),
        })
        const data = await res.json().catch(() => ({}))
        if (data.connected) {
          setQrCodeData(null)
          setQrError(null)
          toast.success(`تم ربط واتساب العيادة بنجاح (${data.senderNumber || 'متصل'})`)
          void fetchData()
        }
      } catch {}
    }, 5000)
    return () => clearInterval(timer)
  }, [drawerClinic, qrCodeData])

  // Overview metrics derived calculations
  const overviewStats = useMemo(() => {
    const total = clinics.length
    const active = clinics.filter((c) => c.effectivePolicy?.serviceEnabled).length
    const connected = clinics.filter((c) => c.sessionStatus === 'connected').length
    const disconnected = clinics.filter((c) => c.sessionStatus === 'disconnected').length
    const sentToday = queueStats.sent || 0
    const deliveredToday = queueStats.delivered || 0
    const queuedToday = (queueStats.queued || 0) + (queueStats.waiting_for_connection || 0) + (queueStats.processing || 0)
    const failedToday = (queueStats.failed || 0) + (queueStats.uncertain || 0)
    const successRate = sentToday > 0 ? Math.round((deliveredToday / sentToday) * 100) : 100

    return {
      total,
      active,
      connected,
      disconnected,
      sentToday,
      deliveredToday,
      queuedToday,
      failedToday,
      successRate,
    }
  }, [clinics, queueStats])

  // Filtered clinics for Tab 2
  const filteredClinics = useMemo(() => {
    return clinics.filter((c) => {
      const q = clinicSearchQuery.trim().toLowerCase()
      const matchesSearch =
        !q ||
        c.clinicName.toLowerCase().includes(q) ||
        (c.doctorName && c.doctorName.toLowerCase().includes(q)) ||
        (c.phone && c.phone.includes(q)) ||
        (c.slug && c.slug.toLowerCase().includes(q))

      if (!matchesSearch) return false

      if (clinicStatusFilter === 'connected') return c.sessionStatus === 'connected'
      if (clinicStatusFilter === 'disconnected') return c.sessionStatus === 'disconnected'
      if (clinicStatusFilter === 'disabled') return !c.effectivePolicy?.serviceEnabled
      return true
    })
  }, [clinics, clinicSearchQuery, clinicStatusFilter])

  // Emergency Stop / Resume Handler
  const handleToggleEmergencyStop = async () => {
    const nextState = !platformDefaults.emergencyStop
    setTogglingEmergency(true)
    try {
      const res = await fetch('/api/owner/whatsapp/policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          scope: 'emergency_stop',
          emergencyStop: nextState,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر تعديل حالة الطوارئ' : 'Could not change the emergency status'))
      setPlatformDefaults((prev) => ({ ...prev, emergencyStop: nextState }))
      setEmergencyConfirmOpen(false)
      toast.success(nextState ? (isRtl ? 'تم تفعيل إيقاف الطوارئ العام وإيقاف جميع الإرسال فورًا!' : 'Global emergency stop enabled; all sending stopped immediately!') : (isRtl ? 'تم استئناف إرسال واتساب للمنصة بنجاح.' : 'Platform WhatsApp sending resumed.'))
      fetchData()
    } catch (err: any) {
      toast.error(err.message || (isRtl ? 'حدث خطأ أثناء تنفيذ الإجراء' : 'An error occurred while performing the action'))
    } finally {
      setTogglingEmergency(false)
    }
  }

  // Open Drawer for Clinic Management
  const handleOpenDrawer = (clinic: ClinicPolicyItem) => {
    setDrawerClinic(clinic)
    setDrawerSubTab('conn')
    setDrawerPolicyDraft(clinic.rawPolicy ? structuredClone(clinic.rawPolicy) : {})
    setDrawerSettingsDraft(clinic.settings ? structuredClone(clinic.settings) : { reminders: [[24, 'hour'], [2, 'hour']] })
    setQrCodeData(null)
    setQrError(null)
  }

  // Fetch QR Code for clinic in drawer
  const handleFetchQr = async (clinicId: string) => {
    setLoadingQr(true)
    setQrError(null)
    try {
      const res = await fetch('/api/owner/whatsapp/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ clinicId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) {
        throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'فشل توليد رمز QR من المزود' : 'The provider failed to generate a QR code'))
      }
      if (data.connected) {
        setQrCodeData(null)
        toast.success(isRtl ? `الرقم متصل بالفعل بهذه الجلسة (${data.senderNumber || 'متصل'})` : `This number is already connected to this session (${data.senderNumber || 'connected'})`)
      } else if (data.qrCode) {
        setQrCodeData(data.qrCode)
        toast.success((isRtl ? 'تم تحميل رمز QR لجلسة العيادة بنجاح' : 'Clinic session QR code loaded'))
      } else {
        throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'لم يرجع المزود رمز QR — يرجى المحاولة مرة أخرى' : 'The provider did not return a QR code. Please try again.'))
      }
      fetchData()
    } catch (err: any) {
      const msg = err.message || (isRtl ? 'تعذر جلب رمز QR' : 'Could not fetch the QR code')
      setQrError(msg)
      toast.error(msg)
    } finally {
      setLoadingQr(false)
    }
  }

  // Sync / Recheck Clinic Connection Health
  const handleCheckHealth = async (clinicId: string) => {
    try {
      const res = await fetch('/api/owner/whatsapp/sync-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ clinicId }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'فشل فحص الاتصال' : 'Connection check failed'))
      if (data.connected) {
        toast.success(isRtl ? `الجلسة متصلة بنجاح (${data.senderNumber || 'متصل'})` : `Session connected (${data.senderNumber || 'Connected'})`)
      } else {
        toast.warning((isRtl ? 'الجلسة غير متصلة حاليًا أو تتطلب إعادة الربط' : 'The session is not connected or needs to be re-linked'))
      }
      fetchData()
    } catch (err: any) {
      toast.error(err.message || (isRtl ? 'حدث خطأ أثناء فحص الاتصال' : 'An error occurred while checking the connection'))
    }
  }

  // Unlink Clinic Session
  const handleUnlinkClinic = async (clinicId: string) => {
    if (!confirm((isRtl ? 'هل أنت متأكد من رغبتك في فصل رقم واتساب لهذه العيادة وإلغاء الجلسة؟' : 'Are you sure you want to disconnect this clinic\'s WhatsApp number and end the session?'))) return
    try {
      const res = await fetch('/api/owner/whatsapp/unlink', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ clinicId }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'فشل فصل الرقم' : 'Failed to disconnect the number'))
      toast.success((isRtl ? 'تم فصل رقم العيادة وإلغاء الجلسة بنجاح' : 'Clinic number disconnected and session ended'))
      setQrCodeData(null)
      fetchData()
    } catch (err: any) {
      toast.error(err.message || (isRtl ? 'حدث خطأ أثناء فصل الرقم' : 'An error occurred while disconnecting the number'))
    }
  }

  // Save Clinic Draft Settings from Drawer
  const handleSaveDrawerPolicy = async () => {
    if (!drawerClinic) return
    setSavingDrawer(true)
    try {
      const res = await fetch('/api/owner/whatsapp/policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          scope: 'clinic',
          clinicId: drawerClinic.clinicId,
          policy: drawerPolicyDraft,
          settings: drawerSettingsDraft,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر حفظ إعدادات العيادة' : 'Could not save clinic settings'))
      toast.success(isRtl ? `تم حفظ إعدادات واتساب لعيادة «${drawerClinic.clinicName}» بنجاح` : `WhatsApp settings saved for “${drawerClinic.clinicName}”`)
      fetchData()
    } catch (err: any) {
      toast.error(err.message || (isRtl ? 'حدث خطأ أثناء الحفظ' : 'An error occurred while saving'))
    } finally {
      setSavingDrawer(false)
    }
  }

  // Save Platform Governance Matrix (Tab 3)
  const handleSavePlatformDefaults = async () => {
    try {
      const res = await fetch('/api/owner/whatsapp/policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          scope: 'platform',
          platformDefaults,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر حفظ سياسة المنصة' : 'Could not save the platform policy'))
      toast.success((isRtl ? 'تم حفظ السياسة الافتراضية لمنصة Yalla Clinic بنجاح' : 'Yalla Clinic default platform policy saved'))
      fetchData()
    } catch (err: any) {
      toast.error(err.message || (isRtl ? 'حدث خطأ أثناء حفظ السياسة' : 'An error occurred while saving the policy'))
    }
  }

  // Save Platform Template Studio (Tab 4)
  const handleSaveTemplates = async () => {
    setSavingTemplates(true)
    try {
      const nextTemplates = {
        ...templates,
        [activeTemplateKey]: templateDraft,
      }
      const res = await fetch('/api/owner/whatsapp/policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          scope: 'templates',
          templates: { [activeTemplateKey]: templateDraft },
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر حفظ القوالب' : 'Could not save templates'))
      setTemplates(nextTemplates)
      toast.success((isRtl ? 'تم حفظ قوالب رسائل المنصة الافتراضية بنجاح' : 'Default platform message templates saved'))
    } catch (err: any) {
      toast.error(err.message || (isRtl ? 'حدث خطأ أثناء الحفظ' : 'An error occurred while saving'))
    } finally {
      setSavingTemplates(false)
    }
  }

  // Insert Variable Token into Template Textarea at cursor
  const handleInsertToken = (token: string) => {
    const el = editorRef.current
    if (!el) {
      setTemplateDraft((prev) => prev + ' ' + token)
      return
    }
    const start = el.selectionStart || 0
    const end = el.selectionEnd || 0
    const before = templateDraft.slice(0, start)
    const after = templateDraft.slice(end)
    const next = before + token + after
    setTemplateDraft(next)
    setTimeout(() => {
      el.focus()
      el.setSelectionRange(start + token.length, start + token.length)
    }, 0)
  }

  // Send Test Preview Message (Tab 4)
  const handleSendTestPreview = async () => {
    if (!testPhone.trim()) {
      toast.error((isRtl ? 'يرجى إدخال رقم هاتف لاستلام رسالة المعاينة' : 'Please enter a phone number to receive the preview message'))
      return
    }
    setSendingTest(true)
    try {
      const renderedPreview = renderClinicMessage(templateDraft, {
        patientName: 'أحمد محمود',
        clinicName: 'عيادة النور التخصصية',
        doctorName: 'د. كريم عبد الله',
        branchName: 'فرع مدينة نصر',
        date: 'الأحد 3 مايو 2026',
        time: '07:30 م',
        queueNumber: 'A-14',
        trackingUrl: 'https://yalla-clinic.com/clinic/clinic-demo/track/sample',
        portalUrl: 'https://yalla-clinic.com/clinic/clinic-demo/patient',
        link: 'https://yalla-clinic.com/track/preview-test',
        documentUrl: 'https://yalla-clinic.com/track/preview-test',
      })
      const res = await fetch('/api/owner/whatsapp/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          action: 'test_preview',
          phone: testPhone,
          message: renderedPreview,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'فشل إرسال رسالة المعاينة' : 'Failed to send the preview message'))
      toast.success(isRtl ? `تم إرسال رسالة المعاينة بنجاح إلى ${testPhone}` : `Preview message sent to ${testPhone}`)
      setTestPreviewOpen(false)
    } catch (err: any) {
      toast.error(err.message || (isRtl ? 'حدث خطأ أثناء إرسال المعاينة' : 'An error occurred while sending the preview'))
    } finally {
      setSendingTest(false)
    }
  }

  // Batch Apply Platform Defaults to Clinics (Tab 6)
  const handleBatchApply = async () => {
    setApplyingBatch(true)
    try {
      const res = await fetch('/api/owner/whatsapp/policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          scope: 'batch_apply',
          platformDefaults,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'فشل التطبيق الجماعي' : 'Batch apply failed'))
      toast.success(isRtl ? `تم تطبيق السياسة الافتراضية بنجاح على ${data.updatedCount || 'جميع'} عيادة` : `Default policy applied to ${data.updatedCount || 'all'} clinics`)
      setBatchApplyConfirmOpen(false)
      fetchData()
    } catch (err: any) {
      toast.error(err.message || (isRtl ? 'حدث خطأ أثناء التطبيق' : 'An error occurred while applying'))
    } finally {
      setApplyingBatch(false)
    }
  }

  // Copy Settings from Clinic A to B (Tab 6)
  const handleCopySettings = async () => {
    if (!copySourceId || !copyTargetId) {
      toast.error((isRtl ? 'يرجى تحديد العيادة المصدر والعيادة الهدف' : 'Please select the source and target clinics'))
      return
    }
    if (copySourceId === copyTargetId) {
      toast.error((isRtl ? 'لا يمكن نسخ الإعدادات لنفس العيادة' : 'Settings cannot be copied to the same clinic'))
      return
    }
    setCopyingSettings(true)
    try {
      const res = await fetch('/api/owner/whatsapp/policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          scope: 'copy_settings',
          sourceClinicId: copySourceId,
          targetClinicId: copyTargetId,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'فشل نسخ الإعدادات' : 'Failed to copy settings'))
      toast.success((isRtl ? 'تم نسخ إعدادات وقوالب الرسائل إلى العيادة الهدف بنجاح دون المساس بالجلسة' : 'Message settings and templates copied to the target clinic without touching its session'))
      setCopySettingsOpen(false)
      fetchData()
    } catch (err: any) {
      toast.error(err.message || (isRtl ? 'حدث خطأ أثناء النسخ' : 'An error occurred while copying'))
    } finally {
      setCopyingSettings(false)
    }
  }

  // Retry Stuck or Failed Job (Tab 5)
  const handleRetryJob = async (jobId: string) => {
    setRetryingJobId(jobId)
    try {
      const res = await fetch('/api/owner/whatsapp/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'retry_job', jobId, allowUncertainRetry: true }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'فشلت إعادة محاولة الإرسال' : 'Failed to retry sending'))
      toast.success((isRtl ? 'تمت إعادة إرسال الرسالة بنجاح' : 'Message resent successfully'))
      fetchLogs()
    } catch (err: any) {
      toast.error(err.message || (isRtl ? 'تعذر إعادة الإرسال' : 'Could not resend'))
    } finally {
      setRetryingJobId(null)
    }
  }

  // Cancel Job (Tab 5)
  const handleCancelJob = async (jobId: string) => {
    if (!confirm((isRtl ? 'هل أنت متأكد من إلغاء هذه الرسالة المعلقة؟' : 'Are you sure you want to cancel this pending message?'))) return
    setCancellingJobId(jobId)
    try {
      const res = await fetch('/api/owner/whatsapp/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'cancel_job', jobId }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'فشل إلغاء الرسالة' : 'Failed to cancel the message'))
      toast.success((isRtl ? 'تم إلغاء الرسالة المعلقة بنجاح' : 'Pending message cancelled'))
      fetchLogs()
    } catch (err: any) {
      toast.error(err.message || (isRtl ? 'تعذر إلغاء الرسالة' : 'Could not cancel the message'))
    } finally {
      setCancellingJobId(null)
    }
  }

  // Drain Queue Now (Tab 5)
  const handleDrainQueue = async () => {
    setDrainingQueue(true)
    try {
      const res = await fetch('/api/owner/whatsapp/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'drain_due' }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(serverMessage(data.error, isRtl) || (isRtl ? 'فشل تفريغ الطابور' : 'Failed to flush the queue'))
      toast.success(isRtl ? `تم فحص ومعالجة الرسائل المستحقة (تمت معالجة: ${data.result?.processed || 0})` : `Due messages checked and processed (processed: ${data.result?.processed || 0})`)
      fetchLogs()
    } catch (err: any) {
      toast.error(err.message || (isRtl ? 'حدث خطأ أثناء المعالجة' : 'An error occurred while processing'))
    } finally {
      setDrainingQueue(false)
    }
  }

  // Live WhatsApp Mockup Render Text
  const renderedMockupLines = useMemo(() => {
    const rendered = renderClinicMessage(templateDraft, {
      patientName: 'أحمد محمود',
      clinicName: 'عيادة النور التخصصية',
      doctorName: 'د. كريم عبد الله',
      branchName: 'فرع مدينة نصر',
      date: 'الأحد 3 مايو 2026',
      time: '07:30 م',
      queueNumber: 'A-14',
      trackingUrl: 'https://yalla-clinic.com/clinic/clinic-demo/track/sample',
      portalUrl: 'https://yalla-clinic.com/clinic/clinic-demo/patient',
      link: 'https://yalla-clinic.com/track/rx-sample',
      documentUrl: 'https://yalla-clinic.com/track/rx-sample',
    })
    return rendered.split('\n')
  }, [templateDraft])

  return (
    <div className="space-y-6 text-start" dir={dir}>
      {/* 0. Top Header & Emergency Kill Switch Warning Banner */}
      {platformDefaults.emergencyStop ? (
        <div className="rounded-2xl border-2 border-rose-500 bg-rose-50 p-6 shadow-sm dark:bg-rose-950/40">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white">
                <AlertOctagon className="h-7 w-7" />
              </div>
              <div>
                <h2 className="text-xl font-bold text-rose-900 dark:text-rose-200">
                  {isRtl ? 'خدمة واتساب موقوفة كليًا بواسطة زر إيقاف الطوارئ (Emergency Stop)' : 'WhatsApp is fully stopped by the Emergency Stop switch'}
                </h2>
                <p className="text-sm text-rose-700 dark:text-rose-300">
                  {isRtl ? 'جميع عمليات الإرسال التلقائي واليدوي متوقفة حاليًا عبر كامل المنصة لحماية الحسابات.' : 'All automatic and manual sending is currently stopped across the whole platform to protect accounts.'}
                </p>
              </div>
            </div>
            <Button
              onClick={() => setEmergencyConfirmOpen(true)}
              className="bg-emerald-600 font-bold text-white hover:bg-emerald-700"
            >
              <Play className="ml-2 h-4 w-4" />
              {isRtl ? 'استئناف خدمة واتساب للمنصة' : 'Resume platform WhatsApp service'}
            </Button>
          </div>
        </div>
      ) : null}

      {/* Main Title & Nav Tabs */}
      <div className="flex flex-col gap-4 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <MessageSquare className="h-7 w-7 text-emerald-600" />
            {isRtl ? 'إدارة واتساب المركزية — منصة Yalla Clinic' : 'Central WhatsApp Management — Yalla Clinic Platform'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {isRtl ? 'تحكم كامل في ربط الأرقام، السياسات، القوالب، التذكيرات، وسجل الرسائل لجميع العيادات عبر WP Sender.' : 'Full control over number linking, policies, templates, reminders and the message log for all clinics via WP Sender.'}
          </p>
        </div>

        {/* Global Emergency Stop Toggle Button */}
        {!platformDefaults.emergencyStop && (
          <Button
            variant="destructive"
            onClick={() => setEmergencyConfirmOpen(true)}
            className="font-semibold shadow-sm"
          >
            <ShieldAlert className="ml-2 h-4 w-4" />
            {isRtl ? 'إيقاف طوارئ عام (Kill Switch)' : 'Global Emergency Stop (Kill Switch)'}
          </Button>
        )}
      </div>

      {/* Top 6 Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-100 p-1.5 dark:bg-slate-900">
        {[
          { id: 'overview', label: (isRtl ? 'نظرة عامة' : 'Overview'), icon: Radio },
          { id: 'clinics', label: (isRtl ? 'واتساب العيادات' : 'Clinic WhatsApp'), icon: Building2 },
          { id: 'messages', label: (isRtl ? 'الرسائل والتذكيرات' : 'Messages & Reminders'), icon: Sliders },
          { id: 'templates', label: (isRtl ? 'قوالب الرسائل (Studio)' : 'Message Templates (Studio)'), icon: Sparkles },
          { id: 'logs', label: (isRtl ? 'سجل الرسائل والطابور' : 'Message Log & Queue'), icon: Clock },
          { id: 'security', label: (isRtl ? 'الأمان والتحكم الجماعي' : 'Security & Bulk Controls'), icon: ShieldAlert },
        ].map((tab) => {
          const Icon = tab.icon
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-all ${
                isActive
                  ? 'bg-white text-emerald-700 shadow-sm dark:bg-slate-800 dark:text-emerald-400'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          )
        })}
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: نظرة عامة (Overview)                                              */}
      {/* ========================================================================= */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Real-time Alert Banners */}
          {overviewStats.disconnected > 0 && (
            <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <div className="flex items-center gap-3">
                <AlertTriangle className="h-5 w-5 text-amber-600" />
                <span className="font-semibold text-sm">
                  {isRtl ? `يوجد ${overviewStats.disconnected} عيادة جلستها غير متصلة أو بحاجة لمسح رمز QR لإعادة الربط.` : `${overviewStats.disconnected} clinics have a disconnected session or need a QR scan to re-link.`}
                </span>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setActiveTab('clinics')}
                className="border-amber-300 bg-white text-amber-900 hover:bg-amber-100 dark:bg-slate-900 dark:text-amber-200"
              >
                {isRtl ? 'مراجعة العيادات المنقطعة' : 'Review disconnected clinics'}
              </Button>
            </div>
          )}

          {overviewStats.failedToday > 0 && (
            <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-900 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200">
              <div className="flex items-center gap-3">
                <XCircle className="h-5 w-5 text-rose-600" />
                <span className="font-semibold text-sm">
                  {isRtl ? `يوجد ${overviewStats.failedToday} رسالة فاشلة أو غير مؤكدة بحاجة لفحص سبب الفشل وإعادة المحاولة.` : `${overviewStats.failedToday} failed or unconfirmed messages need their failure reason checked and a retry.`}
                </span>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setActiveTab('logs')}
                className="border-rose-300 bg-white text-rose-900 hover:bg-rose-100 dark:bg-slate-900 dark:text-rose-200"
              >
                {isRtl ? 'فتح سجل الرسائل' : 'Open message log'}
              </Button>
            </div>
          )}

          {/* KPI Metrics Cards Grid */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            <div className="rounded-xl border bg-white p-5 shadow-sm dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">{isRtl ? 'العيادات المفعلة' : 'Enabled clinics'}</span>
                <Building2 className="h-5 w-5 text-emerald-600" />
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-slate-900 dark:text-white">{overviewStats.active}</span>
                <span className="text-xs text-slate-400">{isRtl ? 'من إجمالي' : 'out of'} {overviewStats.total}</span>
              </div>
            </div>

            <div className="rounded-xl border bg-white p-5 shadow-sm dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">{isRtl ? 'الجلسات المتصلة' : 'Connected sessions'}</span>
                <Wifi className="h-5 w-5 text-emerald-600" />
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-emerald-600">{overviewStats.connected}</span>
                <span className="text-xs text-slate-400">{isRtl ? 'جلسة متصلة' : 'connected sessions'}</span>
              </div>
            </div>

            <div className="rounded-xl border bg-white p-5 shadow-sm dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">{isRtl ? 'الجلسات غير المتصلة' : 'Disconnected sessions'}</span>
                <WifiOff className="h-5 w-5 text-rose-600" />
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-rose-600">{overviewStats.disconnected}</span>
                <span className="text-xs text-slate-400">{isRtl ? 'تتطلب فحص QR' : 'Need QR check'}</span>
              </div>
            </div>

            <div className="rounded-xl border bg-white p-5 shadow-sm dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">{isRtl ? 'رسائل اليوم المقبولة' : 'Today\'s accepted messages'}</span>
                <MessageSquare className="h-5 w-5 text-blue-600" />
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-blue-600">{overviewStats.sentToday}</span>
                <span className="text-xs text-slate-400">{isRtl ? 'رسالة مقبولة' : 'accepted messages'}</span>
              </div>
            </div>

            <div className="rounded-xl border bg-white p-5 shadow-sm dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">{isRtl ? 'المعلقة في الطابور' : 'Pending in queue'}</span>
                <Clock className="h-5 w-5 text-amber-600" />
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-amber-600">{overviewStats.queuedToday}</span>
                <span className="text-xs text-slate-400">{isRtl ? 'بانتظار وقتها/الاتصال' : 'Waiting for their time / connection'}</span>
              </div>
            </div>

            <div className="rounded-xl border bg-white p-5 shadow-sm dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">{isRtl ? 'الرسائل الفاشلة' : 'Failed messages'}</span>
                <XCircle className="h-5 w-5 text-rose-600" />
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-rose-600">{overviewStats.failedToday}</span>
                <span className="text-xs text-slate-400">{isRtl ? 'تحتاج مراجعة' : 'Need review'}</span>
              </div>
            </div>

            <div className="col-span-2 rounded-xl border bg-white p-5 shadow-sm dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">{isRtl ? 'نسبة النجاح المؤكدة الحقيقية' : 'Real confirmed success rate'}</span>
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              </div>
              <div className="mt-3 flex items-baseline gap-3">
                <span className="text-3xl font-extrabold text-emerald-600">{overviewStats.successRate}%</span>
                <span className="text-xs text-slate-500">
                  {isRtl ? '(بناءً على تأكيد التسليم الفعلي Delivered مقابل المقبول من المزود Sent)' : '(Based on actual Delivered confirmations versus provider-accepted Sent)'}
                </span>
              </div>
            </div>
          </div>

          {/* Quick Actions Card */}
          <div className="rounded-xl border bg-white p-6 shadow-sm dark:bg-slate-900">
            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-4">{isRtl ? 'إجراءات سريعة لمالك المنصة' : 'Platform owner quick actions'}</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Button
                variant="outline"
                onClick={() => setActiveTab('clinics')}
                className="justify-start gap-2 h-auto py-3 text-start"
              >
                <Building2 className="h-5 w-5 text-emerald-600" />
                <div>
                  <div className="font-semibold text-sm">{isRtl ? 'إدارة واتساب العيادات' : 'Manage clinic WhatsApp'}</div>
                  <div className="text-xs text-slate-500">{isRtl ? 'ربط وفصل الأرقام ومسح QR Code' : 'Link / unlink numbers and scan QR codes'}</div>
                </div>
              </Button>
              <Button
                variant="outline"
                onClick={() => setActiveTab('messages')}
                className="justify-start gap-2 h-auto py-3 text-start"
              >
                <Sliders className="h-5 w-5 text-blue-600" />
                <div>
                  <div className="font-semibold text-sm">{isRtl ? 'حوكمة الرسائل والتذكيرات' : 'Message & reminder governance'}</div>
                  <div className="text-xs text-slate-500">{isRtl ? 'تحديد التلقائي/اليدوي وصلاحيات التعديل' : 'Set auto/manual and edit permissions'}</div>
                </div>
              </Button>
              <Button
                variant="outline"
                onClick={() => setActiveTab('templates')}
                className="justify-start gap-2 h-auto py-3 text-start"
              >
                <Sparkles className="h-5 w-5 text-purple-600" />
                <div>
                  <div className="font-semibold text-sm">{isRtl ? 'محرر قوالب الرسائل (Studio)' : 'Message template editor (Studio)'}</div>
                  <div className="text-xs text-slate-500">{isRtl ? 'تعديل القوالب وتجربة المعاينة الحية' : 'Edit templates and test the live preview'}</div>
                </div>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: واتساب العيادات (Clinic Accounts)                                 */}
      {/* ========================================================================= */}
      {activeTab === 'clinics' && (
        <div className="space-y-4">
          {/* Search & Status Filters */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1">
              <Search className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                placeholder={(isRtl ? 'بحث باسم العيادة، الدكتور، رقم الهاتف، أو Session ID...' : 'Search by clinic, doctor, phone number or Session ID...')}
                value={clinicSearchQuery}
                onChange={(e) => setClinicSearchQuery(e.target.value)}
                className="pr-9"
              />
            </div>
            <div className="flex items-center gap-2">
              <Label className="text-xs text-slate-500 shrink-0">{isRtl ? 'تصفية:' : 'Filter:'}</Label>
              <select
                value={clinicStatusFilter}
                onChange={(e) => setClinicStatusFilter(e.target.value as any)}
                className="rounded-lg border bg-white px-3 py-2 text-sm shadow-sm dark:bg-slate-900"
              >
                <option value="all">{isRtl ? 'جميع الحالات' : 'All statuses'}</option>
                <option value="connected">{isRtl ? 'الجلسات المتصلة فقط' : 'Connected sessions only'}</option>
                <option value="disconnected">{isRtl ? 'الجلسات المنقطعة' : 'Disconnected sessions'}</option>
                <option value="disabled">{isRtl ? 'الخدمة معطلة' : 'Service disabled'}</option>
              </select>
            </div>
          </div>

          {/* Clinics Table */}
          <div className="overflow-x-auto rounded-xl border bg-white shadow-sm dark:bg-slate-900">
            <table className="w-full text-sm">
              <thead className="border-b bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <tr>
                  <th className="py-3 px-4 text-start font-semibold">{isRtl ? 'العيادة والطبيب' : 'Clinic & Doctor'}</th>
                  <th className="py-3 px-4 text-start font-semibold">{isRtl ? 'رقم الهاتف' : 'Phone number'}</th>
                  <th className="py-3 px-4 text-start font-semibold">Session ID</th>
                  <th className="py-3 px-4 text-start font-semibold">{isRtl ? 'حالة الاتصال' : 'Connection status'}</th>
                  <th className="py-3 px-4 text-start font-semibold">{isRtl ? 'حالة الخدمة' : 'Service status'}</th>
                  <th className="py-3 px-4 text-start font-semibold">{isRtl ? 'الرسائل' : 'Messages'}</th>
                  <th className="py-3 px-4 text-center font-semibold">{isRtl ? 'إجراءات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y text-slate-800 dark:divide-slate-800 dark:text-slate-200">
                {filteredClinics.map((clinic) => {
                  const isConnected = clinic.sessionStatus === 'connected'
                  const isServiceEnabled = clinic.effectivePolicy?.serviceEnabled
                  return (
                    <tr key={clinic.clinicId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">{clinic.clinicName}</div>
                        <div className="text-xs text-slate-500">{clinic.doctorName || clinic.slug}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs">
                        {clinic.wpSender?.senderNumber || clinic.phone || '—'}
                      </td>
                      <td className="py-3 px-4">
                        <code className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {clinic.wpSender?.senderNumber ? `session_${clinic.clinicId.slice(0, 8)}` : clinic.clinicId.slice(0, 10)}
                        </code>
                      </td>
                      <td className="py-3 px-4">
                        {isConnected ? (
                          <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 gap-1">
                            <Wifi className="h-3 w-3" /> {isRtl ? 'متصل' : 'Connected'}
                          </Badge>
                        ) : clinic.sessionStatus === 'linking' ? (
                          <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 gap-1">
                            <QrCode className="h-3 w-3" /> {isRtl ? 'جارٍ الربط' : 'Linking'}
                          </Badge>
                        ) : (
                          <Badge variant="destructive" className="gap-1">
                            <WifiOff className="h-3 w-3" /> {isRtl ? 'غير متصل' : 'Disconnected'}
                          </Badge>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {isServiceEnabled ? (
                          <Badge variant="outline" className="border-emerald-500 text-emerald-600 font-medium">
                            {isRtl ? 'مفعلة' : 'Enabled'}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="border-slate-300 text-slate-400">
                            {isRtl ? 'معطلة' : 'Disabled'}
                          </Badge>
                        )}
                      </td>
                      <td className="py-3 px-4 font-bold text-xs">
                        {clinic.monthlyUsage || 0}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleOpenDrawer(clinic)}
                          className="gap-1.5 font-semibold text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 dark:text-emerald-400"
                        >
                          <Sliders className="h-3.5 w-3.5" />
                          {isRtl ? 'إدارة العيادة' : 'Manage clinic'}
                        </Button>
                      </td>
                    </tr>
                  )
                })}
                {filteredClinics.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      {isRtl ? 'لا توجد عيادات مطابقة للبحث أو التصفية الحالية.' : 'No clinics match the current search or filter.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: الرسائل والتذكيرات (Messages & Reminders Governance)                */}
      {/* ========================================================================= */}
      {activeTab === 'messages' && (
        <div className="space-y-6">
          {/* Informative Guidance Banner */}
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
            <h4 className="font-bold text-sm flex items-center gap-2 mb-1">
              <Sliders className="h-4 w-4 text-blue-600" />
              {isRtl ? 'محددات الحوكمة للمنصة:' : 'Platform governance rules:'}
            </h4>
            <p className="text-xs leading-relaxed">
              {isRtl ? '• إخفاء الميزة عن الدكتور لا يعني بالضرورة إيقاف الإرسال التلقائي: يمكنك تشغيل الإرسال التلقائي دون إظهار الإعدادات في لوحة العيادة.' : '• Hiding the feature from the doctor does not necessarily stop automatic sending: you can run automatic sending without showing the settings in the clinic dashboard.'}
              <br />
              {isRtl ? '• العيادات الجديدة: يتم افتراضيًا إخفاء وتعطيل كافة إعدادات واتساب حتى يقرر مالك المنصة تفعيلها.' : '• New clinics: all WhatsApp settings are hidden and disabled by default until the platform owner decides to enable them.'}
              <br />
              {isRtl ? '• «قراءة فقط»: تظهر نصوص الرسائل للدكتور مع شارة محددة من الإدارة دون تمكينه من تعديل النص.' : '• “Read only”: message texts are shown to the doctor with an admin-set badge, without letting them edit the text.'}
            </p>
          </div>

          {/* Master Platform Toggles */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 rounded-xl border bg-white p-5 shadow-sm dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <div>
                <Label className="font-bold text-sm">{isRtl ? 'إظهار قسم واتساب في لوحة الأطباء افتراضيًا' : 'Show the WhatsApp section in doctors\' dashboards by default'}</Label>
                <p className="text-xs text-slate-500">{isRtl ? 'تمكين العيادات من رؤية تبويب رسائل واتساب' : 'Let clinics see the WhatsApp messages tab'}</p>
              </div>
              <Switch
                checked={platformDefaults.sectionVisible}
                onCheckedChange={(val) => setPlatformDefaults((prev) => ({ ...prev, sectionVisible: val }))}
              />
            </div>
            <div className="flex items-center justify-between">
              <div>
                <Label className="font-bold text-sm">{isRtl ? 'تفعيل خدمة واتساب للمنصة افتراضيًا' : 'Enable platform WhatsApp service by default'}</Label>
                <p className="text-xs text-slate-500">{isRtl ? 'تشغيل معالجة وإرسال الرسائل عبر WP Sender' : 'Run message processing and sending via WP Sender'}</p>
              </div>
              <Switch
                checked={platformDefaults.serviceEnabled}
                onCheckedChange={(val) => setPlatformDefaults((prev) => ({ ...prev, serviceEnabled: val }))}
              />
            </div>
          </div>

          {/* 7 Message Types Governance Matrix Table */}
          <div className="overflow-x-auto rounded-xl border bg-white shadow-sm dark:bg-slate-900">
            <table className="w-full text-sm">
              <thead className="border-b bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <tr>
                  <th className="py-3 px-4 text-start font-semibold">{isRtl ? 'نوع الرسالة' : 'Message type'}</th>
                  <th className="py-3 px-4 text-start font-semibold">{isRtl ? 'الظهور في لوحة العيادة' : 'Visibility in clinic dashboard'}</th>
                  <th className="py-3 px-4 text-start font-semibold">{isRtl ? 'طريقة الإرسال (Execution Mode)' : 'Sending method (Execution Mode)'}</th>
                  <th className="py-3 px-4 text-start font-semibold">{isRtl ? 'صلاحية التعديل للطبيب' : 'Doctor edit permission'}</th>
                </tr>
              </thead>
              <tbody className="divide-y text-slate-800 dark:divide-slate-800 dark:text-slate-200">
                {PRIMARY_WHATSAPP_SUB_FEATURES.map((featureKey) => {
                  const label = WHATSAPP_SUB_FEATURE_LABELS[featureKey]
                  const feat = platformDefaults.features[featureKey] || {
                    visible: true,
                    enabled: true,
                    mode: 'auto',
                    editPermission: 'read_only',
                  }
                  const Icon = MESSAGE_ICONS[featureKey] || MessageSquare

                  return (
                    <tr key={featureKey} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="py-4 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                            <Icon className="h-4 w-4" />
                          </div>
                          <div>
                            <div className="font-bold text-slate-900 dark:text-white">{isRtl ? label.titleAr : label.titleEn}</div>
                            <div className="text-xs text-slate-500">{isRtl ? label.descAr : label.descEn}</div>
                          </div>
                        </div>
                      </td>

                      {/* 1. Visibility Toggle */}
                      <td className="py-4 px-4">
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={feat.visible}
                            onCheckedChange={(val) => {
                              setPlatformDefaults((prev) => ({
                                ...prev,
                                features: {
                                  ...prev.features,
                                  [featureKey]: { ...feat, visible: val },
                                },
                              }))
                            }}
                          />
                          <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                            {feat.visible ? (
                              <span className="flex items-center gap-1 text-emerald-600"><Eye className="h-3.5 w-3.5" />{isRtl ? 'ظاهر' : 'Visible'}</span>
                            ) : (
                              <span className="flex items-center gap-1 text-slate-400"><EyeOff className="h-3.5 w-3.5" />{isRtl ? 'مخفي' : 'Hidden'}</span>
                            )}
                          </span>
                        </div>
                      </td>

                      {/* 2. Mode Selector: auto / manual / disabled */}
                      <td className="py-4 px-4">
                        <select
                          value={feat.mode}
                          onChange={(e) => {
                            const newMode = e.target.value as WhatsAppSubFeatureMode
                            setPlatformDefaults((prev) => ({
                              ...prev,
                              features: {
                                ...prev.features,
                                [featureKey]: {
                                  ...feat,
                                  mode: newMode,
                                  enabled: newMode !== 'disabled',
                                },
                              },
                            }))
                          }}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-semibold shadow-sm ${
                            feat.mode === 'auto'
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              : feat.mode === 'manual'
                              ? 'border-blue-300 bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                              : 'border-slate-300 bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          <option value="auto">{isRtl ? 'تلقائي فور الحفظ (Auto)' : 'Automatic on save (Auto)'}</option>
                          <option value="manual">{isRtl ? 'يدوي بنقرة زر فقط (Manual)' : 'Manual, on button click only (Manual)'}</option>
                          <option value="disabled">{isRtl ? 'معطل نهائيًا (Disabled)' : 'Permanently disabled (Disabled)'}</option>
                        </select>
                      </td>

                      {/* 3. Edit Permission: read_only / editable */}
                      <td className="py-4 px-4">
                        <select
                          value={feat.editPermission || 'read_only'}
                          onChange={(e) => {
                            const newPerm = e.target.value as WhatsAppEditPermission
                            setPlatformDefaults((prev) => ({
                              ...prev,
                              features: {
                                ...prev.features,
                                [featureKey]: { ...feat, editPermission: newPerm },
                              },
                            }))
                          }}
                          className="rounded-lg border bg-white px-3 py-1.5 text-xs shadow-sm dark:bg-slate-900"
                        >
                          <option value="read_only">{isRtl ? '🔒 قراءة فقط (محدد بواسطة المنصة)' : '🔒 Read only (set by the platform)'}</option>
                          <option value="editable">{isRtl ? '✏️ قابل للتعديل بواسطة الدكتور' : '✏️ Editable by the doctor'}</option>
                        </select>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end">
            <Button
              onClick={handleSavePlatformDefaults}
              className="bg-emerald-600 font-bold text-white hover:bg-emerald-700"
            >
              <CheckCircle2 className="ml-2 h-4 w-4" />
              {isRtl ? 'حفظ السياسة الافتراضية للمنصة' : 'Save platform default policy'}
            </Button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 4: قوالب الرسائل (Message Templates Studio)                            */}
      {/* ========================================================================= */}
      {activeTab === 'templates' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Right List: Select Message Type */}
            <div className="lg:col-span-4 space-y-2">
              <Label className="text-xs font-bold text-slate-500">{isRtl ? 'اختر نوع الرسالة لتحرير القالب:' : 'Choose a message type to edit its template:'}</Label>
              <div className="space-y-1.5 rounded-xl border bg-white p-2 shadow-sm dark:bg-slate-900">
                {PRIMARY_TEMPLATE_KEYS.map((key) => {
                  const cat = TEMPLATE_CATALOG[key]
                  const isCurrent = activeTemplateKey === key
                  const Icon = MESSAGE_ICONS[key] || MessageSquare
                  return (
                    <button
                      key={key}
                      onClick={() => setActiveTemplateKey(key)}
                      className={`flex w-full items-center gap-3 rounded-lg p-3 text-start transition-all ${
                        isCurrent
                          ? 'bg-emerald-50 text-emerald-800 font-bold dark:bg-emerald-950/70 dark:text-emerald-300'
                          : 'text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0 text-emerald-600" />
                      <div className="flex-1">
                        <div className="text-sm">{(isRtl ? cat?.titleAr : cat?.titleEn || cat?.titleAr) || key}</div>
                        <div className="text-xs text-slate-400 font-normal">{cat?.categoryAr}</div>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Middle: Template Editor & Allowed Variable Pills */}
            <div className="lg:col-span-8 space-y-4">
              <div className="rounded-xl border bg-white p-5 shadow-sm dark:bg-slate-900 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                      {isRtl ? 'قالب:' : 'Template:'} {(isRtl ? TEMPLATE_CATALOG[activeTemplateKey]?.titleAr : TEMPLATE_CATALOG[activeTemplateKey]?.titleEn || TEMPLATE_CATALOG[activeTemplateKey]?.titleAr) || activeTemplateKey}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {isRtl ? TEMPLATE_CATALOG[activeTemplateKey]?.subtitleAr : TEMPLATE_CATALOG[activeTemplateKey]?.subtitleEn || TEMPLATE_CATALOG[activeTemplateKey]?.subtitleAr}
                    </p>
                  </div>
                  <span className="text-xs text-slate-400">
                    {templateDraft.length} / 1000 {isRtl ? 'حرف' : 'characters'}
                  </span>
                </div>

                {/* Variable Pills Toolbar (Only supported variables for this message type!) */}
                <div>
                  <Label className="text-xs font-bold text-slate-500 mb-1.5 block">
                    {isRtl ? 'المتغيرات المدعومة لهذا النوع (انقر للإدراج عند المؤشر):' : 'Supported variables for this type (click to insert at the cursor):'}
                  </Label>
                  <div className="flex flex-wrap gap-1.5">
                    {(TEMPLATE_ALLOWED_TOKENS_PER_KEY[activeTemplateKey] || []).map((token) => (
                      <button
                        key={token}
                        type="button"
                        onClick={() => handleInsertToken(token)}
                        className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300"
                      >
                        + {token}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Editor Textarea */}
                <div>
                  <textarea
                    ref={editorRef}
                    rows={6}
                    value={templateDraft}
                    onChange={(e) => setTemplateDraft(e.target.value)}
                    dir="rtl"
                    className="w-full rounded-xl border border-slate-300 p-3.5 font-sans text-sm leading-relaxed text-slate-900 shadow-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setTemplateDraft(messageDefaults[activeTemplateKey] || '')}
                    className="text-xs text-slate-600"
                  >
                    <RotateCcw className="ml-1.5 h-3.5 w-3.5" />
                    {isRtl ? 'استعادة القالب الأصلي' : 'Restore original template'}
                  </Button>

                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setTestPreviewOpen(true)}
                      className="text-xs text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                    >
                      <Send className="ml-1.5 h-3.5 w-3.5" />
                      {isRtl ? 'تجربة إرسال معاينة' : 'Send a test preview'}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleSaveTemplates}
                      disabled={savingTemplates}
                      className="bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="ml-1.5 h-3.5 w-3.5" />
                      {isRtl ? 'حفظ كقالب افتراضي' : 'Save as default template'}
                    </Button>
                  </div>
                </div>
              </div>

              {/* WhatsApp Live Mockup Chat Preview */}
              <div className="rounded-xl border bg-slate-100 p-5 shadow-sm dark:bg-slate-950">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-bold text-slate-500">{isRtl ? 'معاينة حية لشكل الرسالة في واتساب:' : 'Live preview of the message in WhatsApp:'}</span>
                  <Badge variant="outline" className="border-emerald-600 text-emerald-700 text-[10px]">
                    {isRtl ? 'معاينة تلقائية' : 'Automatic preview'}
                  </Badge>
                </div>
                <div className="mx-auto max-w-sm rounded-2xl bg-[#efeae2] p-4 shadow-md dark:bg-slate-900 border border-slate-300 dark:border-slate-800">
                  <div className="rounded-xl bg-white p-3.5 text-slate-900 shadow-sm dark:bg-[#005c4b] dark:text-white text-xs leading-relaxed space-y-1" data-no-translate dir="auto">
                    {renderedMockupLines.map((line, idx) => {
                      const segments = parseWhatsAppPreviewLine(line)
                      return (
                        <p key={idx} className="min-h-[14px]">
                          {segments.map((seg, sIdx) => {
                            if (seg.type === 'bold') {
                              return <strong key={sIdx} className="font-bold">{seg.value}</strong>
                            }
                            if (seg.type === 'link') {
                              return (
                                <span key={sIdx} className="text-blue-600 underline font-mono text-[11px] break-all dark:text-blue-200">
                                  {seg.value}
                                </span>
                              )
                            }
                            return <span key={sIdx}>{seg.value}</span>
                          })}
                        </p>
                      )
                    })}
                    <div className="flex items-center justify-end gap-1 pt-1 text-[10px] text-slate-400 dark:text-slate-300">
                      <span>10:45 ص</span>
                      <CheckCheck className="h-3 w-3 text-blue-500" />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 5: سجل الرسائل (Message Logs & Monitor)                               */}
      {/* ========================================================================= */}
      {activeTab === 'logs' && (
        <div className="space-y-4">
          {/* Explanation Banner */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-600 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 flex items-center justify-between">
            <div>
              <strong>{isRtl ? 'توضيح لحالات الإرسال:' : 'Sending status guide:'}</strong> {isRtl ? '«تم الإرسال (Sent)» تعني قبول المزود للرسالة بنجاح، بينما «تم التسليم (Delivered)» تؤكد استلام هاتف المريض للرسالة فعليًا.' : '“Sent” means the provider accepted the message, while “Delivered” confirms it actually reached the patient\'s phone.'}
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={fetchLogs}
                disabled={logsLoading}
                className="gap-1.5 text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${logsLoading ? 'animate-spin' : ''}`} />
                {isRtl ? 'تحديث السجل' : 'Refresh log'}
              </Button>
              <Button
                size="sm"
                onClick={handleDrainQueue}
                disabled={drainingQueue}
                className="bg-emerald-600 text-xs text-white hover:bg-emerald-700 gap-1.5"
              >
                <Play className="h-3.5 w-3.5" />
                {isRtl ? 'معالجة الرسائل المستحقة الآن' : 'Process due messages now'}
              </Button>
            </div>
          </div>

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={logClinicFilter}
              onChange={(e) => setLogClinicFilter(e.target.value)}
              className="rounded-lg border bg-white px-3 py-1.5 text-xs shadow-sm dark:bg-slate-900"
            >
              <option value="">{isRtl ? 'جميع العيادات' : 'All clinics'}</option>
              {clinics.map((c) => (
                <option key={c.clinicId} value={c.clinicId}>
                  {c.clinicName}
                </option>
              ))}
            </select>

            <select
              value={logStatusFilter}
              onChange={(e) => setLogStatusFilter(e.target.value)}
              className="rounded-lg border bg-white px-3 py-1.5 text-xs shadow-sm dark:bg-slate-900"
            >
              <option value="">{isRtl ? 'جميع الحالات' : 'All statuses'}</option>
              <option value="queued">{isRtl ? 'في الطابور (Queued)' : 'Queued'}</option>
              <option value="waiting_for_connection">{isRtl ? 'بانتظار الاتصال (Waiting)' : 'Waiting for connection (Waiting)'}</option>
              <option value="sent">{isRtl ? 'تم القبول (Sent)' : 'Accepted (Sent)'}</option>
              <option value="delivered">{isRtl ? 'تم التسليم للمريض (Delivered)' : 'Delivered to patient (Delivered)'}</option>
              <option value="failed">{isRtl ? 'فشلت (Failed)' : 'Failed'}</option>
              <option value="uncertain">{isRtl ? 'غير مؤكدة (Uncertain)' : 'Uncertain'}</option>
              <option value="cancelled">{isRtl ? 'ملغاة (Cancelled)' : 'Cancelled'}</option>
            </select>
          </div>

          {/* Logs Table */}
          <div className="overflow-x-auto rounded-xl border bg-white shadow-sm dark:bg-slate-900">
            <table className="w-full text-sm">
              <thead className="border-b bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <tr>
                  <th className="py-3 px-4 text-start font-semibold">{isRtl ? 'المريض' : 'Patient'}</th>
                  <th className="py-3 px-4 text-start font-semibold">{isRtl ? 'العيادة' : 'Clinic'}</th>
                  <th className="py-3 px-4 text-start font-semibold">{isRtl ? 'نوع الرسالة' : 'Message type'}</th>
                  <th className="py-3 px-4 text-start font-semibold">{isRtl ? 'وقت الجدولة (القاهرة)' : 'Scheduled time (Cairo)'}</th>
                  <th className="py-3 px-4 text-start font-semibold">{isRtl ? 'الحالة' : 'Status'}</th>
                  <th className="py-3 px-4 text-start font-semibold">{isRtl ? 'المحاولات والسبب' : 'Attempts & reason'}</th>
                  <th className="py-3 px-4 text-center font-semibold">{isRtl ? 'إجراء' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y text-slate-800 dark:divide-slate-800 dark:text-slate-200">
                {jobs.map((job) => {
                  return (
                    <tr key={job.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">{job.patientName}</div>
                        <div className="font-mono text-xs text-slate-500">{job.patientPhone}</div>
                      </td>
                      <td className="py-3 px-4 text-xs font-medium">
                        {job.clinicName || job.clinicId}
                      </td>
                      <td className="py-3 px-4">
                        <Badge variant="outline" className="text-xs">
                          {(isRtl ? WHATSAPP_SUB_FEATURE_LABELS[job.jobType as WhatsAppSubFeatureKey]?.titleAr : WHATSAPP_SUB_FEATURE_LABELS[job.jobType as WhatsAppSubFeatureKey]?.titleEn) || job.jobType}
                        </Badge>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono text-slate-500">
                        {job.scheduledAt ? new Date(job.scheduledAt).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' }) : '—'}
                      </td>
                      <td className="py-3 px-4">
                        {job.status === 'delivered' ? (
                          <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                            {isRtl ? 'تم التسليم للمريض' : 'Delivered to patient'}
                          </Badge>
                        ) : job.status === 'sent' ? (
                          <Badge className="bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                            {isRtl ? 'تم الإرسال (مقبول)' : 'Sent (accepted)'}
                          </Badge>
                        ) : job.status === 'waiting_for_connection' ? (
                          <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                            {isRtl ? 'بانتظار الاتصال' : 'Waiting for connection'}
                          </Badge>
                        ) : job.status === 'queued' ? (
                          <Badge variant="outline" className="text-slate-600">
                            {isRtl ? 'في الطابور' : 'Queued'}
                          </Badge>
                        ) : job.status === 'failed' ? (
                          <Badge variant="destructive">{isRtl ? 'فشلت' : 'Failed'}</Badge>
                        ) : job.status === 'uncertain' ? (
                          <Badge className="bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300">
                            {isRtl ? 'غير مؤكدة' : 'Uncertain'}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-slate-400">{job.status}</Badge>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-500">
                        <div>{isRtl ? 'محاولات:' : 'Attempts:'} {job.attempts || 0}</div>
                        {job.lastError && (
                          <div className="text-rose-500 text-[11px] truncate max-w-[200px]" title={job.lastError}>
                            {job.lastError}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          {(job.status === 'failed' || job.status === 'uncertain') && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleRetryJob(job.id)}
                              disabled={retryingJobId === job.id}
                              className="h-7 px-2 text-xs"
                            >
                              {isRtl ? 'إعادة المحاولة' : 'Retry'}
                            </Button>
                          )}
                          {(job.status === 'queued' || job.status === 'waiting_for_connection') && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleCancelJob(job.id)}
                              disabled={cancellingJobId === job.id}
                              className="h-7 px-2 text-xs text-rose-600 hover:bg-rose-50"
                            >
                              {isRtl ? 'إلغاء' : 'Cancel'}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
                {jobs.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      {isRtl ? 'لا توجد رسائل مطابقة للتصفية في الطابور.' : 'No queued messages match the filter.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 6: الأمان والتحكم الجماعي (Security & Batch Controls)                   */}
      {/* ========================================================================= */}
      {activeTab === 'security' && (
        <div className="space-y-6">
          {/* 1. Global Kill Switch Card */}
          <div className="rounded-xl border border-rose-200 bg-white p-6 shadow-sm dark:border-rose-900/50 dark:bg-slate-900">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-base font-bold text-rose-900 dark:text-rose-200 flex items-center gap-2">
                  <ShieldAlert className="h-5 w-5 text-rose-600" />
                  {isRtl ? 'مفتاح إيقاف الطوارئ الشامل (Global Emergency Kill Switch)' : 'Global Emergency Kill Switch'}
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  {isRtl ? 'يقوم بتعطيل فوري لجميع عمليات الإرسال التلقائي واليدوي عبر جميع عيادات المنصة بزر واحد، ويمنع أي خروج للرسائل.' : 'Instantly disables all automatic and manual sending across every clinic on the platform with one button, and blocks any outgoing messages.'}
                </p>
              </div>
              <Button
                variant={platformDefaults.emergencyStop ? 'default' : 'destructive'}
                onClick={() => setEmergencyConfirmOpen(true)}
                className="font-bold shadow-sm"
              >
                {platformDefaults.emergencyStop ? (isRtl ? 'استئناف الإرسال في المنصة' : 'Resume platform sending') : (isRtl ? 'إيقاف الطوارئ الفوري' : 'Emergency stop now')}
              </Button>
            </div>
          </div>

          {/* 2. Quiet Hours (ساعات عدم الإزعاج) */}
          <div className="rounded-xl border bg-white p-6 shadow-sm dark:bg-slate-900 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Moon className="h-5 w-5 text-indigo-600" />
                  {isRtl ? 'ساعات عدم الإزعاج (Quiet Hours)' : 'Quiet Hours'}
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  {isRtl ? 'منع إرسال أي تذكيرات أو رسائل تلقائية في ساعات الليل وتأجيلها للصباح (بتوقيت القاهرة).' : 'Block reminders and automatic messages during night hours and postpone them to the morning (Cairo time).'}
                </p>
              </div>
              <Switch
                checked={platformDefaults.quietHours?.enabled}
                onCheckedChange={(val) => {
                  setPlatformDefaults((prev) => ({
                    ...prev,
                    quietHours: {
                      enabled: val,
                      startCairoHour: prev.quietHours?.startCairoHour || 23,
                      endCairoHour: prev.quietHours?.endCairoHour || 8,
                    },
                  }))
                }}
              />
            </div>

            {platformDefaults.quietHours?.enabled && (
              <div className="flex items-center gap-4 pt-3 border-t">
                <div className="flex items-center gap-2">
                  <Label className="text-xs text-slate-500">{isRtl ? 'من الساعة:' : 'From:'}</Label>
                  <select
                    value={platformDefaults.quietHours?.startCairoHour}
                    onChange={(e) => {
                      const h = Number(e.target.value)
                      setPlatformDefaults((prev) => ({
                        ...prev,
                        quietHours: { ...prev.quietHours!, startCairoHour: h },
                      }))
                    }}
                    className="rounded-lg border bg-white px-3 py-1.5 text-xs shadow-sm dark:bg-slate-800"
                  >
                    {Array.from({ length: 24 }).map((_, i) => (
                      <option key={i} value={i}>
                        {i === 0 ? (isRtl ? '12:00 منتصف الليل' : '12:00 midnight') : i < 12 ? `${i}:00 ${isRtl ? 'صباحًا' : 'AM'}` : i === 12 ? (isRtl ? '12:00 ظهرًا' : '12:00 noon') : `${i - 12}:00 ${isRtl ? 'مساءً' : 'PM'}`}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <Label className="text-xs text-slate-500">{isRtl ? 'إلى الساعة:' : 'To:'}</Label>
                  <select
                    value={platformDefaults.quietHours?.endCairoHour}
                    onChange={(e) => {
                      const h = Number(e.target.value)
                      setPlatformDefaults((prev) => ({
                        ...prev,
                        quietHours: { ...prev.quietHours!, endCairoHour: h },
                      }))
                    }}
                    className="rounded-lg border bg-white px-3 py-1.5 text-xs shadow-sm dark:bg-slate-800"
                  >
                    {Array.from({ length: 24 }).map((_, i) => (
                      <option key={i} value={i}>
                        {i === 0 ? (isRtl ? '12:00 منتصف الليل' : '12:00 midnight') : i < 12 ? `${i}:00 ${isRtl ? 'صباحًا' : 'AM'}` : i === 12 ? (isRtl ? '12:00 ظهرًا' : '12:00 noon') : `${i - 12}:00 ${isRtl ? 'مساءً' : 'PM'}`}
                      </option>
                    ))}
                  </select>
                </div>
                <Button size="sm" onClick={handleSavePlatformDefaults} className="bg-indigo-600 text-xs text-white">
                  {isRtl ? 'حفظ ساعات الهدوء' : 'Save quiet hours'}
                </Button>
              </div>
            )}
          </div>

          {/* 3. Batch Controls: Apply Defaults & Copy Settings */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border bg-white p-6 shadow-sm dark:bg-slate-900 space-y-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Sliders className="h-5 w-5 text-emerald-600" />
                {isRtl ? 'تطبيق الإعدادات الافتراضية جماعيًا (Batch Apply)' : 'Batch Apply Defaults'}
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                {isRtl ? 'تطبيق السياسة الافتراضية الحالية للمنصة على كافة العيادات بنقرة واحدة لتوحيد المعايير.' : 'Apply the platform\'s current default policy to all clinics in one click to unify standards.'}
              </p>
              <Button
                variant="outline"
                onClick={() => setBatchApplyConfirmOpen(true)}
                className="w-full border-emerald-300 text-emerald-700 hover:bg-emerald-50 text-xs font-bold"
              >
                {isRtl ? 'تطبيق سياسة المنصة على جميع العيادات' : 'Apply platform policy to all clinics'}
              </Button>
            </div>

            <div className="rounded-xl border bg-white p-6 shadow-sm dark:bg-slate-900 space-y-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Copy className="h-5 w-5 text-blue-600" />
                {isRtl ? 'نسخ الإعدادات بين العيادات (Copy Settings)' : 'Copy Settings Between Clinics'}
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                {isRtl ? 'نسخ حوكمة الرسائل ومواعيد التذكيرات من عيادة إلى أخرى بأمان تام دون المساس ببيانات الاتصال.' : 'Copy message governance and reminder schedules from one clinic to another safely, without touching connection data.'}
              </p>
              <Button
                variant="outline"
                onClick={() => setCopySettingsOpen(true)}
                className="w-full border-blue-300 text-blue-700 hover:bg-blue-50 text-xs font-bold"
              >
                {isRtl ? 'نسخ إعدادات عيادة إلى عيادة أخرى' : 'Copy one clinic\'s settings to another'}
              </Button>
            </div>
          </div>

          {/* 4. Audit Trail Table */}
          <div className="rounded-xl border bg-white p-6 shadow-sm dark:bg-slate-900 space-y-3">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <History className="h-5 w-5 text-slate-600" />
              {isRtl ? 'سجل التدقيق والتغييرات (Owner Audit Trail)' : 'Owner Audit Trail'}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b bg-slate-50 text-slate-500 dark:bg-slate-800">
                  <tr>
                    <th className="py-2.5 px-3 text-start">{isRtl ? 'الوقت (بتوقيت القاهرة)' : 'Time (Cairo)'}</th>
                    <th className="py-2.5 px-3 text-start">{isRtl ? 'الإجراء' : 'Action'}</th>
                    <th className="py-2.5 px-3 text-start">{isRtl ? 'المستخدم المسؤول' : 'Responsible user'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y text-slate-700 dark:divide-slate-800 dark:text-slate-300">
                  {auditLogs.map((log: any, idx: number) => (
                    <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="py-2.5 px-3 font-mono text-slate-500">
                        {log.timestamp ? new Date(log.timestamp).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' }) : '—'}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">
                        {log.action}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-500">
                        {log.ownerEmail || log.ownerUid}
                      </td>
                    </tr>
                  ))}
                  {auditLogs.length === 0 && (
                    <tr>
                      <td colSpan={3} className="py-4 text-center text-slate-400">
                        {isRtl ? 'لا توجد سجلات تدقيق سابقة.' : 'No previous audit records.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SLIDE-OVER DRAWER FOR CLINIC MANAGEMENT                                    */}
      {/* ========================================================================= */}
      {drawerClinic && (
        <div className="fixed inset-0 z-50 overflow-hidden">
          {/* Backdrop */}
          <div
            onClick={() => setDrawerClinic(null)}
            className="absolute inset-0 bg-black/40 backdrop-blur-sm transition-opacity"
          />

          {/* Slide Drawer Panel */}
          <div className="fixed inset-y-0 right-0 max-w-full flex">
            <div className="w-screen max-w-xl bg-white shadow-2xl flex flex-col dark:bg-slate-900 border-r">
              {/* Drawer Header */}
              <div className="flex items-center justify-between border-b p-5">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    {isRtl ? 'إدارة واتساب عيادة:' : 'Clinic WhatsApp management:'} {drawerClinic.clinicName}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {drawerClinic.doctorName} • {drawerClinic.slug}
                  </p>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => setDrawerClinic(null)}
                  className="rounded-full"
                >
                  <X className="h-5 w-5" />
                </Button>
              </div>

              {/* Drawer Sub-navigation */}
              <div className="flex items-center gap-1 border-b bg-slate-50 p-2 dark:bg-slate-800 text-xs font-semibold overflow-x-auto">
                {[
                  { id: 'conn', label: (isRtl ? 'الاتصال و QR' : 'Connection & QR') },
                  { id: 'msgs', label: (isRtl ? 'الرسائل المسموحة' : 'Allowed messages') },
                  { id: 'reminders', label: (isRtl ? 'التذكيرات' : 'Reminders') },
                  { id: 'perms', label: (isRtl ? 'صلاحيات الدكتور' : 'Doctor permissions') },
                  { id: 'logs', label: (isRtl ? 'سجل العيادة' : 'Clinic log') },
                ].map((st) => (
                  <button
                    key={st.id}
                    onClick={() => setDrawerSubTab(st.id as any)}
                    className={`rounded-lg px-3 py-1.5 transition ${
                      drawerSubTab === st.id
                        ? 'bg-white text-emerald-700 shadow-sm dark:bg-slate-900 dark:text-emerald-400'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>

              {/* Drawer Body */}
              <div className="flex-1 overflow-y-auto p-6 space-y-6">
                {/* 1. Connection & QR Code Sub-tab */}
                {drawerSubTab === 'conn' && (
                  <div className="space-y-5">
                    <div className="rounded-xl border bg-slate-50 p-4 dark:bg-slate-800 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-500">{isRtl ? 'حالة الجلسة:' : 'Session status:'}</span>
                        {drawerClinic.sessionStatus === 'connected' ? (
                          <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 gap-1">
                            <Wifi className="h-3 w-3" /> {isRtl ? 'متصل بنجاح' : 'Connected'}
                          </Badge>
                        ) : (
                          <Badge variant="destructive" className="gap-1">
                            <WifiOff className="h-3 w-3" /> {isRtl ? 'غير متصل' : 'Disconnected'}
                          </Badge>
                        )}
                      </div>
                      <div className="text-xs font-mono text-slate-600 dark:text-slate-300">
                        Session ID: {drawerClinic.wpSender?.sessionId || 'غير منشأة بعد'}
                      </div>
                      <div className="text-xs font-mono text-slate-600 dark:text-slate-300">
                        {isRtl ? 'رقم المرسل:' : 'Sender number:'} {drawerClinic.wpSender?.senderNumber || (isRtl ? 'غير مرتبط برقم بعد' : 'No number linked yet')}
                      </div>
                    </div>

                    {qrError && (
                      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-bold text-rose-600 dark:text-rose-300">
                        {qrError}
                      </div>
                    )}

                    {/* QR Code Container */}
                    <div className="rounded-xl border p-5 text-center space-y-3 bg-white dark:bg-slate-950">
                      <h4 className="font-bold text-sm text-slate-900 dark:text-white">{isRtl ? 'رمز QR لربط واتساب بالهاتف' : 'QR code to link WhatsApp to the phone'}</h4>
                      <p className="text-xs text-slate-500">
                        {isRtl ? 'امسح الرمز من تطبيق WhatsApp Business في هاتف العيادة (الأجهزة المرتبطة).' : 'Scan the code with WhatsApp Business on the clinic\'s phone (Linked devices).'}
                      </p>

                      <div className="flex justify-center p-3">
                        {qrCodeData ? (
                          qrCodeData.startsWith('data:image/svg') ? (
                            <div
                              dangerouslySetInnerHTML={{ __html: decodeURIComponent(qrCodeData.split(',')[1] || '') }}
                              className="rounded-xl border p-2 bg-white"
                            />
                          ) : (
                            <img src={qrCodeData} alt="QR Code" className="h-48 w-48 rounded-xl border p-2 bg-white" />
                          )
                        ) : (
                          <div className="flex h-48 w-48 items-center justify-center rounded-xl border-2 border-dashed text-slate-400">
                            {loadingQr ? (
                              <RefreshCw className="h-8 w-8 animate-spin text-emerald-600" />
                            ) : (
                              <QrCode className="h-12 w-12" />
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex justify-center gap-2">
                        <Button
                          size="sm"
                          onClick={() => handleFetchQr(drawerClinic.clinicId)}
                          disabled={loadingQr}
                          className="bg-emerald-600 text-xs font-semibold text-white"
                        >
                          <RefreshCw className={`ml-1.5 h-3.5 w-3.5 ${loadingQr ? 'animate-spin' : ''}`} />
                          {isRtl ? 'توليد / تحديث رمز QR' : 'Generate / refresh QR code'}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleCheckHealth(drawerClinic.clinicId)}
                          className="text-xs"
                        >
                          {isRtl ? 'فحص الاتصال' : 'Check connection'}
                        </Button>
                      </div>
                    </div>

                    {/* Actions: Unlink */}
                    <div className="pt-4 border-t flex justify-end">
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => handleUnlinkClinic(drawerClinic.clinicId)}
                        className="text-xs"
                      >
                        <Unlink className="ml-1.5 h-3.5 w-3.5" />
                        {isRtl ? 'فصل الرقم وإلغاء الجلسة' : 'Disconnect number and end session'}
                      </Button>
                    </div>
                  </div>
                )}

                {/* 2. Messages Sub-tab */}
                {drawerSubTab === 'msgs' && (
                  <div className="space-y-4">
                    <p className="text-xs text-slate-500">
                      {isRtl ? 'حدد الرسائل المسموح بإرسالها لهذه العيادة وطريقة الإرسال (تلقائي / يدوي / معطل):' : 'Choose which messages this clinic may send and how (auto / manual / disabled):'}
                    </p>
                    <div className="space-y-3">
                      {PRIMARY_WHATSAPP_SUB_FEATURES.map((featKey) => {
                        const feat = drawerPolicyDraft.features?.[featKey] || drawerClinic.effectivePolicy.features[featKey] || {
                          visible: true,
                          enabled: true,
                          mode: 'auto',
                        }
                        const label = WHATSAPP_SUB_FEATURE_LABELS[featKey]
                        return (
                          <div key={featKey} className="flex items-center justify-between rounded-xl border p-3.5">
                            <div>
                              <div className="font-bold text-sm text-slate-900 dark:text-white">{isRtl ? label.titleAr : label.titleEn}</div>
                              <div className="text-xs text-slate-500">{isRtl ? label.descAr : label.descEn}</div>
                            </div>
                            <select
                              value={feat.mode}
                              onChange={(e) => {
                                const m = e.target.value as WhatsAppSubFeatureMode
                                setDrawerPolicyDraft((prev) => ({
                                  ...prev,
                                  features: {
                                    ...prev.features,
                                    [featKey]: { ...feat, mode: m, enabled: m !== 'disabled' },
                                  },
                                }))
                              }}
                              className="rounded-lg border px-2.5 py-1 text-xs font-semibold"
                            >
                              <option value="auto">{isRtl ? 'تلقائي (Auto)' : 'Auto'}</option>
                              <option value="manual">{isRtl ? 'يدوي (Manual)' : 'Manual'}</option>
                              <option value="disabled">{isRtl ? 'معطل (Disabled)' : 'Disabled'}</option>
                            </select>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                {/* 3. Reminders Sub-tab */}
                {drawerSubTab === 'reminders' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <Label className="text-sm font-bold text-slate-900 dark:text-white">{isRtl ? 'قواعد التذكيرات المجدولة:' : 'Scheduled reminder rules:'}</Label>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          const current = Array.isArray(drawerSettingsDraft.reminders) ? [...drawerSettingsDraft.reminders] : []
                          current.push([2, 'hour'])
                          setDrawerSettingsDraft((prev: any) => ({ ...prev, reminders: current }))
                        }}
                        className="text-xs gap-1"
                      >
                        <Plus className="h-3 w-3" /> {isRtl ? 'إضافة موعد تذكير' : 'Add reminder time'}
                      </Button>
                    </div>

                    <div className="space-y-2">
                      {(drawerSettingsDraft.reminders || []).map((rule: any, rIdx: number) => {
                        const val = rule[0]
                        const unit = rule[1]
                        return (
                          <div key={rIdx} className="flex items-center justify-between rounded-xl border p-3">
                            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                              {isRtl ? 'تذكير قبل الموعد بـ:' : 'Remind before the appointment by:'}
                            </span>
                            <div className="flex items-center gap-2">
                              <Input
                                type="number"
                                min={1}
                                max={72}
                                value={val}
                                onChange={(e) => {
                                  const nextVal = Number(e.target.value) || 1
                                  const nextRules = [...drawerSettingsDraft.reminders]
                                  nextRules[rIdx] = [nextVal, unit]
                                  setDrawerSettingsDraft((prev: any) => ({ ...prev, reminders: nextRules }))
                                }}
                                className="w-16 h-8 text-xs text-center"
                              />
                              <select
                                value={unit}
                                onChange={(e) => {
                                  const nextUnit = e.target.value
                                  const nextRules = [...drawerSettingsDraft.reminders]
                                  nextRules[rIdx] = [val, nextUnit]
                                  setDrawerSettingsDraft((prev: any) => ({ ...prev, reminders: nextRules }))
                                }}
                                className="rounded-lg border px-2 py-1 text-xs"
                              >
                                <option value="minute">{isRtl ? 'دقيقة' : 'minutes'}</option>
                                <option value="hour">{isRtl ? 'ساعة' : 'hours'}</option>
                                <option value="day">{isRtl ? 'يوم' : 'days'}</option>
                              </select>
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => {
                                  const nextRules = drawerSettingsDraft.reminders.filter((_: any, idx: number) => idx !== rIdx)
                                  setDrawerSettingsDraft((prev: any) => ({ ...prev, reminders: nextRules }))
                                }}
                                className="h-8 w-8 text-rose-500 hover:bg-rose-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                {/* 4. Doctor Permissions Sub-tab */}
                {drawerSubTab === 'perms' && (
                  <div className="space-y-5">
                    <div className="flex items-center justify-between rounded-xl border p-4">
                      <div>
                        <Label className="font-bold text-sm">{isRtl ? 'إظهار قسم واتساب في لوحة تحكم الطبيب' : 'Show the WhatsApp section in the doctor dashboard'}</Label>
                        <p className="text-xs text-slate-500">{isRtl ? 'تمكين الطاقم الطبي من رؤية التبويب' : 'Let the medical staff see the tab'}</p>
                      </div>
                      <Switch
                        checked={drawerPolicyDraft.sectionVisible ?? drawerClinic.effectivePolicy.sectionVisible}
                        onCheckedChange={(val) => setDrawerPolicyDraft((prev) => ({ ...prev, sectionVisible: val }))}
                      />
                    </div>

                    <div className="flex items-center justify-between rounded-xl border p-4">
                      <div>
                        <Label className="font-bold text-sm">{isRtl ? 'تفعيل إرسال الرسائل الحية للعيادة' : 'Enable live message sending for the clinic'}</Label>
                        <p className="text-xs text-slate-500">{isRtl ? 'إيقاف الخدمة يمنع الإرسال مع الاحتفاظ بالقوالب' : 'Stopping the service blocks sending but keeps the templates'}</p>
                      </div>
                      <Switch
                        checked={drawerPolicyDraft.serviceEnabled ?? drawerClinic.effectivePolicy.serviceEnabled}
                        onCheckedChange={(val) => setDrawerPolicyDraft((prev) => ({ ...prev, serviceEnabled: val }))}
                      />
                    </div>

                    <div className="space-y-3 pt-2">
                      <Label className="text-xs font-bold text-slate-500 block">{isRtl ? 'إمكانية تعديل النصوص للطبيب:' : 'Doctor can edit texts:'}</Label>
                      {PRIMARY_WHATSAPP_SUB_FEATURES.map((fk) => {
                        const feat = drawerPolicyDraft.features?.[fk] || drawerClinic.effectivePolicy.features[fk]
                        const label = WHATSAPP_SUB_FEATURE_LABELS[fk]
                        return (
                          <div key={fk} className="flex items-center justify-between rounded-lg border p-3 text-xs">
                            <span className="font-semibold text-slate-800 dark:text-slate-200">{isRtl ? label.titleAr : label.titleEn}</span>
                            <select
                              value={feat?.editPermission || 'read_only'}
                              onChange={(e) => {
                                const p = e.target.value as WhatsAppEditPermission
                                setDrawerPolicyDraft((prev) => ({
                                  ...prev,
                                  features: {
                                    ...prev.features,
                                    [fk]: { ...feat, editPermission: p },
                                  },
                                }))
                              }}
                              className="rounded border px-2 py-1 text-xs"
                            >
                              <option value="read_only">{isRtl ? '🔒 قراءة فقط' : '🔒 Read only'}</option>
                              <option value="editable">{isRtl ? '✏️ قابل للتعديل' : '✏️ Editable'}</option>
                            </select>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                {/* 5. Clinic-specific Logs Sub-tab */}
                {drawerSubTab === 'logs' && (
                  <div className="space-y-3">
                    <p className="text-xs text-slate-500">{isRtl ? 'رسائل الطابور الخاصة بهذه العيادة فقط:' : 'This clinic\'s queued messages only:'}</p>
                    <div className="space-y-2">
                      {jobs
                        .filter((j) => j.clinicId === drawerClinic.clinicId)
                        .slice(0, 30)
                        .map((job) => (
                          <div key={job.id} className="rounded-xl border p-3 text-xs space-y-1">
                            <div className="flex items-center justify-between font-bold">
                              <span>{job.patientName} ({job.patientPhone})</span>
                              <Badge variant="outline">{job.status}</Badge>
                            </div>
                            <div className="text-slate-500">{job.jobType}</div>
                            {job.lastError && <div className="text-rose-500">{job.lastError}</div>}
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Drawer Footer */}
              <div className="border-t p-4 flex items-center justify-end gap-2 bg-slate-50 dark:bg-slate-800">
                <Button variant="outline" size="sm" onClick={() => setDrawerClinic(null)}>
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </Button>
                <Button
                  size="sm"
                  onClick={handleSaveDrawerPolicy}
                  disabled={savingDrawer}
                  className="bg-emerald-600 text-white font-bold hover:bg-emerald-700"
                >
                  <CheckCircle2 className="ml-1.5 h-4 w-4" />
                  {isRtl ? 'حفظ تغييرات العيادة' : 'Save clinic changes'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* DIALOG 1: Emergency Stop Confirmation                                     */}
      {/* ========================================================================= */}
      <Dialog open={emergencyConfirmOpen} onOpenChange={setEmergencyConfirmOpen}>
        <DialogContent className="text-start" dir={dir}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-600">
              <AlertOctagon className="h-6 w-6" />
              {platformDefaults.emergencyStop ? (isRtl ? 'استئناف إرسال واتساب للمنصة' : 'Resume platform WhatsApp sending') : (isRtl ? 'تأكيد إيقاف الطوارئ العام (Kill Switch)' : 'Confirm global emergency stop (Kill Switch)')}
            </DialogTitle>
            <DialogDescription className="text-start text-sm pt-2">
              {platformDefaults.emergencyStop
                ? (isRtl ? 'هل تريد استئناف خدمة واتساب لجميع العيادات والسماح بخروج الرسائل المجدولة والجديدة؟' : 'Resume WhatsApp for all clinics and allow scheduled and new messages to go out?')
                : (isRtl ? 'سيؤدي هذا الإجراء إلى تجميد فوري لجميع عمليات الإرسال التلقائي واليدوي عبر كامل المنصة، ولن يتم إرسال أي رسالة لحين استئناف الخدمة.' : 'This will immediately freeze all automatic and manual sending across the whole platform; no message will be sent until the service is resumed.')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setEmergencyConfirmOpen(false)}>
              {isRtl ? 'إلغاء' : 'Cancel'}
            </Button>
            <Button
              variant={platformDefaults.emergencyStop ? 'default' : 'destructive'}
              onClick={handleToggleEmergencyStop}
              disabled={togglingEmergency}
              className="font-bold"
            >
              {platformDefaults.emergencyStop ? (isRtl ? 'تأكيد الاستئناف الآن' : 'Confirm resume now') : (isRtl ? 'تأكيد الإيقاف الفوري' : 'Confirm immediate stop')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* DIALOG 2: Send Test Preview Message                                       */}
      {/* ========================================================================= */}
      <Dialog open={testPreviewOpen} onOpenChange={setTestPreviewOpen}>
        <DialogContent className="text-start" dir={dir}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Send className="h-5 w-5 text-emerald-600" />
              {isRtl ? 'تجربة إرسال رسالة معاينة لرقمك' : 'Send a preview message to your number'}
            </DialogTitle>
            <DialogDescription className="text-start text-xs pt-1">
              {isRtl ? 'أدخل رقم الهاتف لتجربة استلام القالب الحالي كما سيظهر للمريض دون التأثير على الحجوزات أو قاعدة البيانات.' : 'Enter a phone number to receive the current template as the patient would see it, without affecting bookings or the database.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Label className="text-xs font-bold text-slate-700">{isRtl ? 'رقم الهاتف المستلم (مع كود الدولة):' : 'Recipient phone number (with country code):'}</Label>
            <Input
              placeholder={(isRtl ? 'مثال: 01012345678 أو 201012345678' : 'e.g. 01012345678 or 201012345678')}
              value={testPhone}
              onChange={(e) => setTestPhone(e.target.value)}
              className="font-mono text-left"
              dir="ltr"
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setTestPreviewOpen(false)}>
              {isRtl ? 'إلغاء' : 'Cancel'}
            </Button>
            <Button
              onClick={handleSendTestPreview}
              disabled={sendingTest}
              className="bg-emerald-600 font-bold text-white hover:bg-emerald-700"
            >
              {sendingTest ? (isRtl ? 'جاري الإرسال...' : 'Sending...') : (isRtl ? 'إرسال المعاينة الآن' : 'Send preview now')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* DIALOG 3: Batch Apply Defaults Confirmation                               */}
      {/* ========================================================================= */}
      <Dialog open={batchApplyConfirmOpen} onOpenChange={setBatchApplyConfirmOpen}>
        <DialogContent className="text-start" dir={dir}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sliders className="h-5 w-5 text-emerald-600" />
              {isRtl ? 'تطبيق السياسة الافتراضية على جميع العيادات' : 'Apply default policy to all clinics'}
            </DialogTitle>
            <DialogDescription className="text-start text-xs pt-2 leading-relaxed">
              {isRtl ? `سيتم تعميم إعدادات المنصة الحالية لرسائل واتساب على جميع العيادات (${clinics.length} عيادة).` : `The platform's current WhatsApp settings will be applied to all clinics (${clinics.length} clinics).`}
              {isRtl ? 'لن يتم حذف أرقام الربط أو الجلسات الحالية.' : 'Existing linked numbers and sessions will not be deleted.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setBatchApplyConfirmOpen(false)}>
              {isRtl ? 'إلغاء' : 'Cancel'}
            </Button>
            <Button
              onClick={handleBatchApply}
              disabled={applyingBatch}
              className="bg-emerald-600 font-bold text-white hover:bg-emerald-700"
            >
              {applyingBatch ? (isRtl ? 'جاري التطبيق...' : 'Applying...') : (isRtl ? 'تأكيد التطبيق على الجميع' : 'Confirm apply to all')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* DIALOG 4: Copy Settings Modal                                             */}
      {/* ========================================================================= */}
      <Dialog open={copySettingsOpen} onOpenChange={setCopySettingsOpen}>
        <DialogContent className="text-start" dir={dir}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Copy className="h-5 w-5 text-blue-600" />
              {isRtl ? 'نسخ إعدادات وقوالب الرسائل بين عيادتين' : 'Copy message settings and templates between two clinics'}
            </DialogTitle>
            <DialogDescription className="text-start text-xs pt-1">
              {isRtl ? 'يتم نسخ السياسات ومواعيد التذكيرات والقوالب فقط، مع الحفاظ الكامل على جلسة ورقم العيادة الهدف.' : 'Only policies, reminder schedules and templates are copied; the target clinic\'s session and number are fully preserved.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-3">
            <div>
              <Label className="text-xs font-bold text-slate-700 block mb-1">{isRtl ? 'العيادة المصدر (Source):' : 'Source clinic:'}</Label>
              <select
                value={copySourceId}
                onChange={(e) => setCopySourceId(e.target.value)}
                className="w-full rounded-lg border bg-white p-2.5 text-xs shadow-sm dark:bg-slate-900"
              >
                <option value="">{isRtl ? 'اختر العيادة المصدر...' : 'Choose the source clinic...'}</option>
                {clinics.map((c) => (
                  <option key={c.clinicId} value={c.clinicId}>
                    {c.clinicName} ({c.doctorName || c.slug})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label className="text-xs font-bold text-slate-700 block mb-1">{isRtl ? 'العيادة الهدف (Target):' : 'Target clinic:'}</Label>
              <select
                value={copyTargetId}
                onChange={(e) => setCopyTargetId(e.target.value)}
                className="w-full rounded-lg border bg-white p-2.5 text-xs shadow-sm dark:bg-slate-900"
              >
                <option value="">{isRtl ? 'اختر العيادة الهدف...' : 'Choose the target clinic...'}</option>
                {clinics.map((c) => (
                  <option key={c.clinicId} value={c.clinicId}>
                    {c.clinicName} ({c.doctorName || c.slug})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setCopySettingsOpen(false)}>
              {isRtl ? 'إلغاء' : 'Cancel'}
            </Button>
            <Button
              onClick={handleCopySettings}
              disabled={copyingSettings}
              className="bg-blue-600 font-bold text-white hover:bg-blue-700"
            >
              {copyingSettings ? (isRtl ? 'جاري النسخ...' : 'Copying...') : (isRtl ? 'تأكيد النسخ الآن' : 'Confirm copy now')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
