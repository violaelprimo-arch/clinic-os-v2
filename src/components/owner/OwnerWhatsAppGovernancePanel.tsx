'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import {
  ShieldCheck,
  Sliders,
  RefreshCw,
  RotateCcw,
  Save,
  Eye,
  EyeOff,
  Play,
  AlertTriangle,
  Wifi,
  WifiOff,
  Building2,
} from 'lucide-react'
import {
  ALL_WHATSAPP_SUB_FEATURES,
  DEFAULT_PLATFORM_WHATSAPP_DEFAULTS,
  WHATSAPP_SUB_FEATURE_LABELS,
  type PlatformWhatsAppDefaults,
  type WhatsAppSubFeatureKey,
  type WhatsAppSubFeatureMode,
  type DocumentEditResendPolicy,
  type OwnerWhatsAppPolicyInput,
} from '@/lib/whatsapp-policy'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { WhatsAppDeliveryBadge } from '@/components/clinic/WhatsAppDeliveryBadge'
import { useLanguage } from '@/context/LanguageContext'
import { serverMessage } from '@/lib/utils'
import { confirmDialog } from '@/components/ui/confirm-dialog'

interface ClinicPolicyRow {
  clinicId: string
  slug: string
  clinicName: string
  rawPolicy: OwnerWhatsAppPolicyInput | null
  effectivePolicy: PlatformWhatsAppDefaults
  sessionStatus: string
  wpSender?: {
    configured: boolean
    mode: string
    senderNumber: string
    livePlatformEnabled: boolean
  }
}

export function OwnerWhatsAppGovernancePanel() {
  const { isRtl } = useLanguage()
  const [subTab, setSubTab] = useState<'platform' | 'clinics' | 'queue'>('platform')
  const [loading, setLoading] = useState(true)
  const [savingPlatform, setSavingPlatform] = useState(false)
  const [savingClinicId, setSavingClinicId] = useState<string | null>(null)

  const [platformDefaults, setPlatformDefaults] = useState<PlatformWhatsAppDefaults>(
    DEFAULT_PLATFORM_WHATSAPP_DEFAULTS,
  )
  const [clinicRows, setClinicRows] = useState<ClinicPolicyRow[]>([])
  const [selectedClinicId, setSelectedClinicId] = useState<string>('')
  const [clinicDraft, setClinicDraft] = useState<OwnerWhatsAppPolicyInput>({})

  const [logsLoading, setLogsLoading] = useState(false)
  const [jobs, setJobs] = useState<any[]>([])
  const [queueStats, setQueueStats] = useState<Record<string, number>>({})
  const [logStatusFilter, setLogStatusFilter] = useState<string>('')
  const [logClinicFilter, setLogClinicFilter] = useState<string>('')
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null)
  const [draining, setDraining] = useState(false)

  const fetchGovernance = async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/owner/whatsapp/policy', {
        cache: 'no-store',
        credentials: 'same-origin',
      })
      if (!res.ok) return
      const data = await res.json()
      if (data.platformDefaults) setPlatformDefaults(data.platformDefaults)
      if (Array.isArray(data.clinics)) {
        setClinicRows(data.clinics)
        if (!selectedClinicId && data.clinics.length > 0) {
          const first = data.clinics[0]
          setSelectedClinicId(first.clinicId)
          setClinicDraft(first.rawPolicy || {})
        }
      }
    } catch {
      toast.error((isRtl ? 'تعذر تحميل سياسات واتساب من الخادم' : 'Could not load WhatsApp policies from the server'))
    } finally {
      setLoading(false)
    }
  }

  const fetchLogs = async () => {
    setLogsLoading(true)
    try {
      const params = new URLSearchParams()
      if (logClinicFilter) params.set('clinicId', logClinicFilter)
      if (logStatusFilter) params.set('status', logStatusFilter)
      const res = await fetch(`/api/owner/whatsapp/logs?${params.toString()}`, {
        cache: 'no-store',
        credentials: 'same-origin',
      })
      if (!res.ok) return
      const data = await res.json()
      if (data.stats) setQueueStats(data.stats)
      if (Array.isArray(data.jobs)) setJobs(data.jobs)
    } catch {
      toast.error((isRtl ? 'تعذر تحميل سجل طابور الرسائل' : 'Could not load the message queue log'))
    } finally {
      setLogsLoading(false)
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchGovernance()
  }, [])

  useEffect(() => {
    if (subTab === 'queue') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void fetchLogs()
    }
  }, [subTab, logClinicFilter, logStatusFilter])

  const selectedClinicRow = clinicRows.find((c) => c.clinicId === selectedClinicId) || null

  const handleSelectClinic = (cid: string) => {
    setSelectedClinicId(cid)
    const row = clinicRows.find((c) => c.clinicId === cid)
    setClinicDraft(row?.rawPolicy ? structuredClone(row.rawPolicy) : {})
  }

  const handleSavePlatformDefaults = async () => {
    setSavingPlatform(true)
    try {
      const res = await fetch('/api/owner/whatsapp/policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ scope: 'platform', platformDefaults }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر حفظ سياسة المنصة' : 'Could not save the platform policy'))
        return
      }
      toast.success((isRtl ? 'تم تحديث السياسة الافتراضية للمنصة بنجاح' : 'Platform default policy updated'))
      void fetchGovernance()
    } catch {
      toast.error((isRtl ? 'خطأ في الاتصال بالخادم' : 'Server connection error'))
    } finally {
      setSavingPlatform(false)
    }
  }

  const handleSaveClinicPolicy = async () => {
    if (!selectedClinicId) return
    setSavingClinicId(selectedClinicId)
    try {
      const res = await fetch('/api/owner/whatsapp/policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ scope: 'clinic', clinicId: selectedClinicId, policy: clinicDraft }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(serverMessage(data.error, isRtl) || (isRtl ? 'تعذر حفظ صلاحيات العيادة' : 'Could not save clinic permissions'))
        return
      }
      toast.success((isRtl ? 'تم حفظ صلاحيات وميزات واتساب لهذه العيادة' : 'This clinic\'s WhatsApp permissions and features were saved'))
      void fetchGovernance()
    } catch {
      toast.error((isRtl ? 'خطأ في الاتصال بالخادم' : 'Server connection error'))
    } finally {
      setSavingClinicId(null)
    }
  }

  const handleRetryJob = async (job: any) => {
    const isUncertain = job.status === 'uncertain' || job.uncertainOutcome === true
    if (isUncertain) {
      const confirmed = (await confirmDialog({ title: (isRtl ? 'هذه الرسالة انتهت بحالة غير مؤكدة من مزود الخدمة (احتمال وصولها وارد). هل أنت متأكد أنك تريد إعادة إرسالها؟' : 'This message ended with an unconfirmed status from the provider (it may have been delivered). Are you sure you want to resend it?'), tone: 'warning', confirmLabel: isRtl ? 'تأكيد' : 'Confirm' }))
      if (!confirmed) return
    }
    setRetryingJobId(job.id)
    try {
      const res = await fetch('/api/owner/whatsapp/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          action: 'retry_job',
          jobId: job.id,
          allowUncertainRetry: isUncertain,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (data.success) {
        toast.success((isRtl ? 'تمت إعادة إرسال الرسالة بنجاح' : 'Message resent'))
      } else {
        toast.warning(`${isRtl ? 'حالة التنفيذ' : 'Result'}: ${data.result?.reason || data.result?.outcome || (isRtl ? 'لم تُرسل' : 'Not sent')}`)
      }
      void fetchLogs()
    } catch {
      toast.error((isRtl ? 'تعذر تنفيذ إعادة المحاولة' : 'Could not retry'))
    } finally {
      setRetryingJobId(null)
    }
  }

  const handleDrainQueue = async () => {
    setDraining(true)
    try {
      const res = await fetch('/api/owner/whatsapp/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'drain_due' }),
      })
      const data = await res.json().catch(() => ({}))
      toast.success(
        (isRtl ? `تم فحص ${data.result?.processed || 0} رسالة (أُرسل: ${data.result?.sent || 0} • منتظر اتصال: ${data.result?.waiting || 0})` : `Checked ${data.result?.processed || 0} messages (sent: ${data.result?.sent || 0} • waiting for connection: ${data.result?.waiting || 0})`),
      )
      void fetchLogs()
    } catch {
      toast.error((isRtl ? 'تعذر تشغيل المعالج السحابي' : 'Could not run the cloud processor'))
    } finally {
      setDraining(false)
    }
  }

  const handleRecheckClinicSession = async (clinicId: string) => {
    try {
      const res = await fetch('/api/owner/whatsapp/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'recheck_clinic', clinicId }),
      })
      const data = await res.json().catch(() => ({}))
      if (data.success) {
        toast.success(
          data.resumed?.requeued > 0
            ? (isRtl ? `الجلسة متصلة وتم استئناف ${data.resumed.requeued} رسالة` : `Session connected; ${data.resumed.requeued} messages resumed`)
            : (isRtl ? 'جلسة WP Sender متصلة' : 'WP Sender session connected'),
        )
      } else {
        toast.warning((isRtl ? 'الجلسة غير متصلة حاليًا' : 'The session is currently disconnected'))
      }
      void fetchGovernance()
    } catch {
      toast.error((isRtl ? 'تعذر فحص حالة الجلسة' : 'Could not check the session status'))
    }
  }

  const setPlatformFeature = (
    key: WhatsAppSubFeatureKey,
    patch: Partial<{ visible: boolean; enabled: boolean; mode: WhatsAppSubFeatureMode }>,
  ) => {
    setPlatformDefaults((prev) => {
      const cur = prev.features[key]
      const next = { ...cur, ...patch }
      if (!next.visible) {
        next.enabled = false
        next.mode = 'disabled'
      } else if (!next.enabled) {
        next.mode = 'disabled'
      } else if (next.mode === 'disabled') {
        next.mode = 'auto'
      }
      return { ...prev, features: { ...prev.features, [key]: next } }
    })
  }

  const setClinicFeature = (
    key: WhatsAppSubFeatureKey,
    patch: Partial<{ visible: boolean; enabled: boolean; mode: WhatsAppSubFeatureMode }>,
  ) => {
    setClinicDraft((prev) => {
      const base = platformDefaults.features[key]
      const cur = prev.features?.[key] || base
      const next = {
        visible: cur.visible ?? base.visible,
        enabled: cur.enabled ?? base.enabled,
        mode: cur.mode ?? base.mode,
        ...patch,
      }
      if (!next.visible) {
        next.enabled = false
        next.mode = 'disabled'
      } else if (!next.enabled) {
        next.mode = 'disabled'
      } else if (next.mode === 'disabled') {
        next.mode = key === 'prescription' || key === 'invoice' ? 'manual' : 'auto'
      }
      return {
        ...prev,
        features: {
          ...(prev.features || {}),
          [key]: next,
        },
      }
    })
  }

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-5 text-slate-100">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center text-emerald-400">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-black text-white">{isRtl ? 'حوكمة وصلاحيات واتساب + مراقب الطابور السحابي' : 'WhatsApp Governance & Permissions + Cloud Queue Monitor'}</h3>
            <p className="text-xs text-slate-400">
              {isRtl ? 'تحكم مركزي على مستوى المنصة ولكل عيادة دون حذف نصوص القوالب، مع متابعة الطابور وإعادة المحاولة.' : 'Central control at the platform and clinic level without deleting template text, with queue monitoring and retries.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubTab('platform')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              subTab === 'platform'
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Sliders className="w-3.5 h-3.5 inline me-1" />
            {isRtl ? 'سياسة المنصة' : 'Platform policy'}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('clinics')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              subTab === 'clinics'
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Building2 className="w-3.5 h-3.5 inline me-1" />
            {isRtl ? 'تحكم كل عيادة' : 'Per-clinic control'}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('queue')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              subTab === 'queue'
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <RefreshCw className="w-3.5 h-3.5 inline me-1" />
            {isRtl ? 'الطابور السحابي وسجل الإرسال' : 'Cloud queue & send log'}
          </button>
        </div>
      </div>

      {/* SubTab 1: Platform Defaults */}
      {subTab === 'platform' && (
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-950/60 border border-slate-800">
              <div>
                <p className="text-xs font-black text-white">{isRtl ? 'إظهار قسم واتساب افتراضيًا في العيادات' : 'Show the WhatsApp section in clinics by default'}</p>
                <p className="text-[0.6875rem] text-slate-400">{isRtl ? 'عند الإخفاء يختفي القسم والأزرار للدكتور والسكرتيرة ويُرفض الوصول API' : 'When hidden, the section and buttons disappear for doctors and assistants and API access is denied'}</p>
              </div>
              <Switch
                checked={platformDefaults.sectionVisible}
                onCheckedChange={(checked) => setPlatformDefaults((p) => ({ ...p, sectionVisible: checked }))}
              />
            </div>

            <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-950/60 border border-slate-800">
              <div>
                <p className="text-xs font-black text-white">{isRtl ? 'تشغيل خدمة الإرسال على مستوى المنصة' : 'Enable sending platform-wide'}</p>
                <p className="text-[0.6875rem] text-slate-400">{isRtl ? 'إيقاف مؤقت آمن بدون حذف أي قوالب أو إعدادات للعيادات' : 'Safe pause without deleting any clinic templates or settings'}</p>
              </div>
              <Switch
                checked={platformDefaults.serviceEnabled}
                onCheckedChange={(checked) => setPlatformDefaults((p) => ({ ...p, serviceEnabled: checked }))}
              />
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2">
              <p className="text-xs font-black text-white">{isRtl ? 'سياسة إعادة الإرسال عند تعديل الروشتة' : 'Resend policy when a prescription is edited'}</p>
              <select
                value={platformDefaults.prescriptionResendOnEdit}
                onChange={(e) =>
                  setPlatformDefaults((p) => ({
                    ...p,
                    prescriptionResendOnEdit: e.target.value as DocumentEditResendPolicy,
                  }))
                }
                className="w-full h-9 px-3 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100"
              >
                <option value="none">{isRtl ? 'إرسال أول نسخة معتمدة فقط (منع التكرار عند التعديل)' : 'Send the first approved version only (no duplicates on edit)'}</option>
                <option value="new_version">{isRtl ? 'إرسال نسخة جديدة عند تغيّر محتوى الروشتة فعليًا' : 'Send a new version when the prescription content actually changes'}</option>
              </select>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2">
              <p className="text-xs font-black text-white">{isRtl ? 'سياسة إعادة الإرسال عند تعديل الفاتورة' : 'Resend policy when an invoice is edited'}</p>
              <select
                value={platformDefaults.invoiceResendOnEdit}
                onChange={(e) =>
                  setPlatformDefaults((p) => ({
                    ...p,
                    invoiceResendOnEdit: e.target.value as DocumentEditResendPolicy,
                  }))
                }
                className="w-full h-9 px-3 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100"
              >
                <option value="none">{isRtl ? 'إرسال عند إصدار الفاتورة أول مرة فقط' : 'Send only when the invoice is first issued'}</option>
                <option value="new_version">{isRtl ? 'إرسال نسخة محدثة عند تعديل بيانات الفاتورة' : 'Send an updated version when invoice details change'}</option>
              </select>
            </div>
          </div>

          <div className="space-y-2.5">
            {ALL_WHATSAPP_SUB_FEATURES.map((key) => {
              const feat = platformDefaults.features[key]
              const info = WHATSAPP_SUB_FEATURE_LABELS[key]
              return (
                <div
                  key={key}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-950/60 border border-slate-800"
                >
                  <div>
                    <p className="text-xs font-black text-white">{isRtl ? info.titleAr : info.titleEn}</p>
                    <p className="text-[0.6875rem] text-slate-400">{isRtl ? info.descAr : info.descEn}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1.5 text-[0.6875rem] text-slate-300 cursor-pointer">
                      <Switch
                        checked={feat.visible}
                        onCheckedChange={(v) => setPlatformFeature(key, { visible: v })}
                      />
                      <span>{feat.visible ? (isRtl ? 'ظاهرة' : 'Visible') : (isRtl ? 'مخفية' : 'Hidden')}</span>
                    </label>
                    <select
                      value={feat.mode}
                      disabled={!feat.visible}
                      onChange={(e) => {
                        const m = e.target.value as WhatsAppSubFeatureMode
                        setPlatformFeature(key, { enabled: m !== 'disabled', mode: m })
                      }}
                      className="h-8 px-2.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 disabled:opacity-40"
                    >
                      <option value="auto">{isRtl ? 'إرسال تلقائي' : 'Automatic'}</option>
                      <option value="manual">{isRtl ? 'إرسال يدوي فقط' : 'Manual only'}</option>
                      <option value="disabled">{isRtl ? 'معطّلة' : 'Disabled'}</option>
                    </select>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleSavePlatformDefaults}
              disabled={savingPlatform || loading}
              className="rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <Save className="w-3.5 h-3.5 me-1.5" />
              {savingPlatform ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'حفظ سياسة المنصة الافتراضية' : 'Save platform default policy')}
            </Button>
          </div>
        </div>
      )}

      {/* SubTab 2: Per-Clinic Feature Controls */}
      {subTab === 'clinics' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <select
              value={selectedClinicId}
              onChange={(e) => handleSelectClinic(e.target.value)}
              className="h-10 px-3 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-slate-100 max-w-sm"
            >
              {clinicRows.map((c) => (
                <option key={c.clinicId} value={c.clinicId}>
                  {c.clinicName} ({c.slug})
                </option>
              ))}
            </select>

            {selectedClinicRow && (
              <div className="flex flex-wrap items-center gap-2">
                <Badge className="bg-slate-800 text-slate-200 border-slate-700 text-[0.6875rem]">
                  {isRtl ? 'وضع WP Sender' : 'WP Sender mode'}: {selectedClinicRow.wpSender?.mode || 'off'}
                </Badge>
                {selectedClinicRow.sessionStatus === 'connected' ? (
                  <Badge className="bg-emerald-500/15 text-emerald-300 border-emerald-500/30 text-[0.6875rem]">
                    <Wifi className="w-3 h-3 me-1" /> {isRtl ? 'متصل بنجاح' : 'Connected'}
                  </Badge>
                ) : selectedClinicRow.sessionStatus === 'verification_failed' ? (
                  <Badge className="bg-rose-500/15 text-rose-300 border-rose-500/30 text-[0.6875rem]">
                    <WifiOff className="w-3 h-3 me-1" /> {isRtl ? 'تعذر التحقق من الاتصال' : 'Connection verification failed'}
                  </Badge>
                ) : (
                  <Badge className="bg-amber-500/15 text-amber-300 border-amber-500/30 text-[0.6875rem]">
                    <WifiOff className="w-3 h-3 me-1" /> {isRtl ? 'غير متصل' : 'Disconnected'}
                  </Badge>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleRecheckClinicSession(selectedClinicRow.clinicId)}
                  className="h-8 text-[0.6875rem] rounded-lg"
                >
                  <RefreshCw className="w-3 h-3 me-1" />
                  {isRtl ? 'فحص واستئناف' : 'Check & resume'}
                </Button>
              </div>
            )}
          </div>

          {selectedClinicRow && (
            <div className="space-y-3">
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-950/60 border border-slate-800">
                  <div>
                    <p className="text-xs font-black text-white">{isRtl ? 'إظهار قسم واتساب لهذه العيادة' : 'Show the WhatsApp section for this clinic'}</p>
                    <p className="text-[0.6875rem] text-slate-400">{isRtl ? 'يخفي التبويب والأزرار ويحظر الـ API فورًا للدكتور والسكرتيرة' : 'Hides the tab and buttons and blocks the API immediately for doctors and assistants'}</p>
                  </div>
                  <Switch
                    checked={clinicDraft.sectionVisible ?? platformDefaults.sectionVisible}
                    onCheckedChange={(v) => setClinicDraft((d) => ({ ...d, sectionVisible: v }))}
                  />
                </div>
                <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-950/60 border border-slate-800">
                  <div>
                    <p className="text-xs font-black text-white">{isRtl ? 'تفعيل خدمة الإرسال للعيادة' : 'Enable sending for this clinic'}</p>
                    <p className="text-[0.6875rem] text-slate-400">{isRtl ? 'يمكن التعطيل بدون مسح أي نصوص أو إعدادات' : 'Can be disabled without erasing any text or settings'}</p>
                  </div>
                  <Switch
                    checked={clinicDraft.serviceEnabled ?? platformDefaults.serviceEnabled}
                    onCheckedChange={(v) => setClinicDraft((d) => ({ ...d, serviceEnabled: v }))}
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 space-y-1.5">
                  <p className="text-xs font-bold text-slate-200">{isRtl ? 'سياسة تعديل الروشتة' : 'Prescription edit policy'}</p>
                  <select
                    value={clinicDraft.prescriptionResendOnEdit || platformDefaults.prescriptionResendOnEdit}
                    onChange={(e) =>
                      setClinicDraft((d) => ({
                        ...d,
                        prescriptionResendOnEdit: e.target.value as DocumentEditResendPolicy,
                      }))
                    }
                    className="w-full h-9 px-2.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100"
                  >
                    <option value="none">{isRtl ? 'إرسال النسخة الأولى فقط' : 'Send the first version only'}</option>
                    <option value="new_version">{isRtl ? 'إرسال نسخة جديدة عند التعديل' : 'Send a new version on edit'}</option>
                  </select>
                </div>
                <div className="p-3 rounded-xl bg-slate-950/60 border border-slate-800 space-y-1.5">
                  <p className="text-xs font-bold text-slate-200">{isRtl ? 'سياسة تعديل الفاتورة' : 'Invoice edit policy'}</p>
                  <select
                    value={clinicDraft.invoiceResendOnEdit || platformDefaults.invoiceResendOnEdit}
                    onChange={(e) =>
                      setClinicDraft((d) => ({
                        ...d,
                        invoiceResendOnEdit: e.target.value as DocumentEditResendPolicy,
                      }))
                    }
                    className="w-full h-9 px-2.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100"
                  >
                    <option value="none">{isRtl ? 'إرسال عند الإنشاء فقط' : 'Send on creation only'}</option>
                    <option value="new_version">{isRtl ? 'إرسال نسخة جديدة عند التعديل' : 'Send a new version on edit'}</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                {ALL_WHATSAPP_SUB_FEATURES.map((key) => {
                  const base = platformDefaults.features[key]
                  const ov = clinicDraft.features?.[key]
                  const vis = ov?.visible ?? base.visible
                  const mod = (ov?.mode ?? base.mode) as WhatsAppSubFeatureMode
                  const info = WHATSAPP_SUB_FEATURE_LABELS[key]
                  return (
                    <div
                      key={key}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-slate-950/60 border border-slate-800"
                    >
                      <span className="text-xs font-bold text-white">{isRtl ? info.titleAr : info.titleEn}</span>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setClinicFeature(key, { visible: !vis })}
                          className={`px-2.5 py-1 rounded-lg text-[0.6875rem] font-bold flex items-center gap-1 cursor-pointer ${
                            vis ? 'bg-slate-800 text-slate-200' : 'bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {vis ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                          {vis ? (isRtl ? 'ظاهرة' : 'Visible') : (isRtl ? 'مخفية' : 'Hidden')}
                        </button>
                        <select
                          value={vis ? mod : 'disabled'}
                          disabled={!vis}
                          onChange={(e) => {
                            const nextMode = e.target.value as WhatsAppSubFeatureMode
                            setClinicFeature(key, { enabled: nextMode !== 'disabled', mode: nextMode })
                          }}
                          className="h-8 px-2.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100 disabled:opacity-40"
                        >
                          <option value="auto">{isRtl ? 'تلقائي' : 'Automatic'}</option>
                          <option value="manual">{isRtl ? 'يدوي' : 'Manual'}</option>
                          <option value="disabled">{isRtl ? 'معطّلة' : 'Disabled'}</option>
                        </select>
                      </div>
                    </div>
                  )
                })}
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  onClick={handleSaveClinicPolicy}
                  disabled={savingClinicId === selectedClinicId}
                  className="rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  <Save className="w-3.5 h-3.5 me-1.5" />
                  {savingClinicId === selectedClinicId ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'اعتماد صلاحيات العيادة' : 'Apply clinic permissions')}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SubTab 3: Cloud Queue & Retry Monitor */}
      {subTab === 'queue' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={logClinicFilter}
                onChange={(e) => setLogClinicFilter(e.target.value)}
                className="h-9 px-3 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-100"
              >
                <option value="">{isRtl ? 'كل العيادات' : 'All clinics'}</option>
                {clinicRows.map((c) => (
                  <option key={c.clinicId} value={c.clinicId}>
                    {c.clinicName}
                  </option>
                ))}
              </select>

              <select
                value={logStatusFilter}
                onChange={(e) => setLogStatusFilter(e.target.value)}
                className="h-9 px-3 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-100"
              >
                <option value="">{isRtl ? 'كل الحالات' : 'All statuses'} ({queueStats.total || 0})</option>
                <option value="queued">{isRtl ? 'في الانتظار' : 'Queued'} ({queueStats.queued || 0})</option>
                <option value="waiting_for_connection">{isRtl ? 'بانتظار الاتصال' : 'Waiting for connection'} ({queueStats.waiting_for_connection || 0})</option>
                <option value="sent">{isRtl ? 'مُرسل للمزود' : 'Sent to provider'} ({queueStats.sent || 0})</option>
                <option value="delivered">{isRtl ? 'تم التسليم المؤكد' : 'Delivered (confirmed)'} ({queueStats.delivered || 0})</option>
                <option value="failed">{isRtl ? 'فشل' : 'Failed'} ({queueStats.failed || 0})</option>
                <option value="uncertain">{isRtl ? 'غير مؤكد' : 'Uncertain'} ({queueStats.uncertain || 0})</option>
                <option value="cancelled">{isRtl ? 'ملغي' : 'Cancelled'} ({queueStats.cancelled || 0})</option>
                <option value="expired">{isRtl ? 'منتهي' : 'Expired'} ({queueStats.expired || 0})</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={fetchLogs}
                disabled={logsLoading}
                className="h-9 text-xs rounded-xl"
              >
                <RefreshCw className={`w-3.5 h-3.5 me-1.5 ${logsLoading ? 'animate-spin' : ''}`} />
                {isRtl ? 'تحديث السجل' : 'Refresh log'}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleDrainQueue}
                disabled={draining}
                className="h-9 text-xs font-black rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <Play className="w-3.5 h-3.5 me-1.5" />
                {draining ? (isRtl ? 'جاري التشغيل...' : 'Running...') : (isRtl ? 'تشغيل الطابور الآن' : 'Run queue now')}
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/60">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400 text-right">
                  <th className="py-2.5 px-3 font-bold">{isRtl ? 'العيادة' : 'Clinic'}</th>
                  <th className="py-2.5 px-3 font-bold">{isRtl ? 'المريض' : 'Patient'}</th>
                  <th className="py-2.5 px-3 font-bold">{isRtl ? 'النوع' : 'Type'}</th>
                  <th className="py-2.5 px-3 font-bold">{isRtl ? 'الحالة' : 'Status'}</th>
                  <th className="py-2.5 px-3 font-bold">{isRtl ? 'السبب / المعرف' : 'Reason / ID'}</th>
                  <th className="py-2.5 px-3 font-bold">{isRtl ? 'إجراء' : 'Action'}</th>
                </tr>
              </thead>
              <tbody>
                {jobs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-400">
                      {isRtl ? 'لا توجد سجلات مطابقة في الطابور السحابي' : 'No matching records in the cloud queue'}
                    </td>
                  </tr>
                ) : (
                  jobs.map((j) => {
                    const retryable = ['failed', 'waiting_for_connection', 'queued', 'pending', 'uncertain'].includes(
                      j.status,
                    )
                    return (
                      <tr key={j.id} className="border-b border-slate-800/70 last:border-0">
                        <td className="py-2.5 px-3 font-bold text-slate-200">{j.clinicName || j.clinicId}</td>
                        <td className="py-2.5 px-3 text-slate-300">
                          {j.patientName} <span className="text-[0.625rem] text-slate-400 font-mono" dir="ltr">{j.patientPhone}</span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-300">{j.jobType}</td>
                        <td className="py-2.5 px-3">
                          <WhatsAppDeliveryBadge
                            status={j.status}
                            lastError={j.lastError}
                            sentAt={j.sentAt}
                            deliveredAt={j.deliveredAt}
                            compact
                          />
                        </td>
                        <td className="py-2.5 px-3 text-[0.6875rem] text-slate-400 font-mono">
                          {j.lastError || j.cancelledReason || j.providerMessageId || '—'}
                        </td>
                        <td className="py-2.5 px-3">
                          {retryable ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={retryingJobId === j.id}
                              onClick={() => handleRetryJob(j)}
                              className="h-7 px-2.5 text-[0.6875rem] rounded-lg"
                            >
                              {j.status === 'uncertain' && <AlertTriangle className="w-3 h-3 me-1 text-amber-400" />}
                              <RotateCcw className="w-3 h-3 me-1" />
                              {isRtl ? 'إعادة' : 'Retry'}
                            </Button>
                          ) : (
                            <span className="text-[0.6875rem] text-slate-500">—</span>
                          )}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
