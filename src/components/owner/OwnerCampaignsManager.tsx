'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Ban,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  Loader2,
  Megaphone,
  Moon,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shuffle,
  Send,
  Smartphone,
  Upload,
  Users,
  Wifi,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { useLanguage } from '@/context/LanguageContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { LatchedModal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/modal'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { serverMessage, doctorDisplayName } from '@/lib/utils'
import { parseWhatsAppPreviewLine } from '@/lib/clinic-message-templates'
import { PlatformWhatsAppPanel } from '@/components/owner/PlatformWhatsAppPanel'
import {
  CAMPAIGN_IMPORT_TEMPLATE_HEADERS,
  CAMPAIGN_MAX_MESSAGE_LENGTH,
  CAMPAIGN_MAX_RECIPIENTS,
  CAMPAIGN_OPT_OUT_LINE_AR,
  CAMPAIGN_OPT_OUT_LINE_EN,
  CAMPAIGN_PRESETS,
  CAMPAIGN_SPIN_SNIPPETS,
  CAMPAIGN_SEND_END_HOUR,
  CAMPAIGN_SEND_START_HOUR,
  CAMPAIGN_VARIABLES,
  DEFAULT_AUDIENCE_FILTERS,
  displayCampaignPhone,
  parseContactRows,
  parseCsvText,
  renderCampaignMessage,
  countCampaignVariants,
  unknownCampaignTokens,
  type CampaignAudienceFilters,
  type CampaignAudienceMember,
  type CampaignCounts,
  type CampaignImportedContact,
  type CampaignRecipient,
  type CampaignStatus,
} from '@/lib/doctor-campaigns'

interface AudienceRow extends CampaignAudienceMember {
  optedOut: boolean
  lastCampaignAt: string
}

interface CampaignSummary {
  id: string
  name: string
  message: string
  status: CampaignStatus
  senderClinicId: string
  scheduledAt: string
  createdAt: string
  startedAt?: string
  completedAt?: string
  counts: CampaignCounts
  pauseReason?: string
  lastError?: string
  respectQuietHours: boolean
  includeOptOutLine: boolean
  optOutLanguage: 'ar' | 'en'
}

interface CampaignDetail extends CampaignSummary {
  recipients: CampaignRecipient[]
}

interface SenderOption {
  clinicId: string
  clinicName: string
  slug: string
  sessionStatus: string
}

type SenderHealth = { loading: boolean; connected?: boolean; senderNumber?: string; mode?: string; reason?: string }

const SAMPLE_MEMBER: CampaignAudienceMember = {
  key: 'sample', source: 'clinic', refId: 'sample', phone: '',
  doctorName: 'أحمد سامي', clinicName: 'عيادة النور', specialty: 'باطنة',
  slug: 'demo', packageName: 'الباقة الأساسية', expirationDate: '', isActive: true,
}

async function api<T = any>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    cache: 'no-store',
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(typeof data?.error === 'string' ? data.error : `HTTP_${res.status}`)
    ;(err as any).code = data?.code
    throw err
  }
  return data as T
}

function statusMeta(status: CampaignStatus, isRtl: boolean) {
  switch (status) {
    case 'sending':
      return { label: isRtl ? 'جاري الإرسال' : 'Sending', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', Icon: Send }
    case 'scheduled':
      return { label: isRtl ? 'مجدولة' : 'Scheduled', cls: 'bg-sky-50 text-sky-700 border-sky-200', Icon: CalendarClock }
    case 'paused':
      return { label: isRtl ? 'متوقفة مؤقتاً' : 'Paused', cls: 'bg-amber-50 text-amber-700 border-amber-200', Icon: Pause }
    case 'completed':
      return { label: isRtl ? 'اكتملت' : 'Completed', cls: 'bg-slate-100 text-slate-700 border-slate-200', Icon: CheckCircle2 }
    default:
      return { label: isRtl ? 'ملغية' : 'Cancelled', cls: 'bg-rose-50 text-rose-700 border-rose-200', Icon: Ban }
  }
}

function recipientStatusMeta(status: CampaignRecipient['status'], isRtl: boolean) {
  const map: Record<CampaignRecipient['status'], { ar: string; en: string; cls: string }> = {
    pending: { ar: 'في الانتظار', en: 'Waiting', cls: 'bg-slate-100 text-slate-600' },
    sending: { ar: 'بيتبعت', en: 'Sending', cls: 'bg-sky-100 text-sky-700' },
    sent: { ar: 'اتبعتت', en: 'Sent', cls: 'bg-emerald-100 text-emerald-700' },
    failed: { ar: 'فشلت', en: 'Failed', cls: 'bg-rose-100 text-rose-700' },
    skipped: { ar: 'اتشالت', en: 'Skipped', cls: 'bg-slate-100 text-slate-500' },
    uncertain: { ar: 'غير مؤكدة', en: 'Unconfirmed', cls: 'bg-amber-100 text-amber-700' },
  }
  const m = map[status] || map.pending
  return { label: isRtl ? m.ar : m.en, cls: m.cls }
}

function pauseReasonText(reason: string | undefined, isRtl: boolean) {
  if (!reason) return ''
  if (reason === 'OWNER_PAUSED') return isRtl ? 'إنت وقفتها' : 'Paused by you'
  if (reason.startsWith('SENDER_')) {
    return isRtl
      ? 'رقم الإرسال مش متصل بـ WP Sender. اربطه من "إدارة واتساب العيادات" وبعدين كمّل الحملة.'
      : 'The sender number is not connected to WP Sender. Link it from "Clinic WhatsApp", then resume.'
  }
  return reason
}

function formatDateTime(iso: string | undefined, isRtl: boolean) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat(isRtl ? 'ar-EG' : 'en-GB', {
    timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  }).format(d)
}

function WhatsAppBubble({ text, isRtl }: { text: string; isRtl: boolean }) {
  return (
    <div className="rounded-2xl bg-[#E9F3EC] p-3 dark:bg-[#0B2A22]">
      <div className="ms-auto max-w-[92%] rounded-xl rounded-se-sm bg-white px-3 py-2 text-[0.8125rem] leading-relaxed text-slate-800 shadow-sm dark:bg-[#123C30] dark:text-slate-100" dir="auto">
        {text.split('\n').map((line, i) => (
          <p key={i} className="min-h-[1em] whitespace-pre-wrap break-words">
            {parseWhatsAppPreviewLine(line).map((seg, j) =>
              seg.type === 'bold' ? <strong key={j}>{seg.value}</strong>
                : seg.type === 'link' ? <span key={j} className="text-sky-600 underline">{seg.value}</span>
                  : <span key={j}>{seg.value}</span>,
            )}
          </p>
        ))}
        <span className="mt-1 block text-end text-[0.625rem] text-slate-400">{isRtl ? 'معاينة' : 'Preview'}</span>
      </div>
    </div>
  )
}

function ProgressBar({ counts }: { counts: CampaignCounts }) {
  const total = Math.max(1, counts.total)
  const seg = (n: number) => `${(n / total) * 100}%`
  return (
    <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-white/10" role="progressbar" aria-valuemin={0} aria-valuemax={counts.total} aria-valuenow={counts.sent}>
      <span className="bg-emerald-500 transition-[width] duration-500" style={{ width: seg(counts.sent) }} />
      <span className="bg-amber-400 transition-[width] duration-500" style={{ width: seg(counts.uncertain) }} />
      <span className="bg-rose-500 transition-[width] duration-500" style={{ width: seg(counts.failed) }} />
      <span className="bg-slate-300 transition-[width] duration-500" style={{ width: seg(counts.skipped) }} />
    </div>
  )
}

export function OwnerCampaignsManager() {
  const { isRtl, dir } = useLanguage()

  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([])
  const [senders, setSenders] = useState<SenderOption[]>([])
  const [packages, setPackages] = useState<string[]>([])
  const [defaultSender, setDefaultSender] = useState('')

  const [composerOpen, setComposerOpen] = useState(false)
  const [step, setStep] = useState<1 | 2 | 3>(1)

  // Audience
  const [filters, setFilters] = useState<CampaignAudienceFilters>(DEFAULT_AUDIENCE_FILTERS)
  const [audience, setAudience] = useState<AudienceRow[]>([])
  const [audienceLoading, setAudienceLoading] = useState(false)
  const [audienceError, setAudienceError] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [audienceSearch, setAudienceSearch] = useState('')
  const [excludeRecentDays, setExcludeRecentDays] = useState(3)
  const [audienceLoadedAt, setAudienceLoadedAt] = useState(0)
  const [imported, setImported] = useState<CampaignImportedContact[]>([])
  const [importInfo, setImportInfo] = useState<{ fileName: string; added: number; invalid: number; duplicates: number; capped: number } | null>(null)
  const [importing, setImporting] = useState(false)
  const fileRef = useRef<HTMLInputElement | null>(null)

  // Message
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const [includeOptOut, setIncludeOptOut] = useState(true)
  const [previewSeed, setPreviewSeed] = useState(1)
  const [optOutLanguage, setOptOutLanguage] = useState<'ar' | 'en'>('ar')
  const messageRef = useRef<HTMLTextAreaElement | null>(null)

  // Sending
  const [senderClinicId, setSenderClinicId] = useState('')
  const [senderHealth, setSenderHealth] = useState<SenderHealth>({ loading: false })
  const [testPhone, setTestPhone] = useState('')
  const [sendingTest, setSendingTest] = useState(false)
  const [scheduleMode, setScheduleMode] = useState<'now' | 'later'>('now')
  const [scheduledLocal, setScheduledLocal] = useState('')
  const [respectQuietHours, setRespectQuietHours] = useState(true)
  const [creating, setCreating] = useState(false)

  // Details
  const [detail, setDetail] = useState<CampaignDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailFilter, setDetailFilter] = useState<'all' | CampaignRecipient['status']>('all')
  const [actionBusy, setActionBusy] = useState('')

  const fallbackError = isRtl ? 'حصلت مشكلة. حاول تاني.' : 'Something went wrong. Please try again.'
  const errText = useCallback((e: unknown) => serverMessage(e instanceof Error ? e.message : '', isRtl) || fallbackError, [isRtl, fallbackError])

  const applyCampaignData = useCallback((data: any) => {
    setCampaigns(data.campaigns || [])
    setSenders(data.senders || [])
    setPackages(data.packages || [])
    setDefaultSender(data.defaultSenderClinicId || '')
    setLoadError('')
  }, [])

  /** quiet = refresh in place without the skeleton (used while sending). */
  const loadCampaigns = useCallback(async (mode: 'manual' | 'quiet' = 'manual') => {
    const quiet = mode === 'quiet'
    if (!quiet) setLoading(true)
    try {
      applyCampaignData(await api('/api/owner/campaigns'))
    } catch (e) {
      if (!quiet) setLoadError(errText(e))
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [applyCampaignData, errText])

  useEffect(() => {
    let alive = true
    api('/api/owner/campaigns')
      .then((data) => { if (alive) applyCampaignData(data) })
      .catch((e) => { if (alive) setLoadError(errText(e)) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [applyCampaignData, errText])

  /* ---------------- live sending while this screen is open ---------------- */
  const activeId = useMemo(() => campaigns.find((c) => c.status === 'sending')?.id || '', [campaigns])
  const driving = useRef(false)
  useEffect(() => {
    if (!activeId) return
    let stopped = false
    const tick = async () => {
      if (stopped || driving.current || document.visibilityState === 'hidden') return
      driving.current = true
      try {
        const res = await api(`/api/owner/campaigns/${encodeURIComponent(activeId)}/process`, { method: 'POST', body: '{}' })
        setCampaigns((prev) => prev.map((c) => (c.id === activeId && res.counts
          ? { ...c, status: res.status, counts: res.counts, pauseReason: res.pauseReason }
          : c)))
        if (res.status !== 'sending') void loadCampaigns('quiet')
      } catch {
        // The cron keeps the campaign going; try again on the next tick.
      } finally {
        driving.current = false
      }
    }
    void tick()
    const timer = window.setInterval(tick, 5000)
    return () => { stopped = true; window.clearInterval(timer) }
  }, [activeId, loadCampaigns])

  /* ---------------- composer ---------------- */
  const openComposer = () => {
    setComposerOpen(true)
    setStep(1)
    setName('')
    setMessage('')
    setSelected(new Set())
    setAudience([])
    setFilters(DEFAULT_AUDIENCE_FILTERS)
    setImported([])
    setImportInfo(null)
    setSenderClinicId(defaultSender || senders[0]?.clinicId || '')
    setScheduleMode('now')
    setScheduledLocal('')
  }

  const loadAudience = useCallback(async (f: CampaignAudienceFilters, sheet: CampaignImportedContact[]) => {
    setAudienceLoading(true)
    setAudienceError('')
    try {
      const data = await api<{ audience: AudienceRow[] }>('/api/owner/campaigns/audience', { method: 'POST', body: JSON.stringify({ filters: f, imported: sheet }) })
      const rows = data.audience || []
      setAudience(rows)
      setAudienceLoadedAt(Date.now())
      setSelected(new Set(rows.filter((r) => !r.optedOut).map((r) => r.key)))
    } catch (e) {
      setAudienceError(errText(e))
      setAudience([])
    } finally {
      setAudienceLoading(false)
    }
  }, [errText])

  useEffect(() => {
    if (!composerOpen) return
    const t = window.setTimeout(() => { void loadAudience(filters, imported) }, 250)
    return () => window.clearTimeout(t)
  }, [composerOpen, filters, imported, loadAudience])

  /** Read an .xlsx or .csv sheet in the browser; only the numbers go to the server. */
  const importSheet = async (file: File) => {
    const lower = file.name.toLowerCase()
    if (!/\.(xlsx|csv|txt)$/.test(lower)) {
      toast.error(isRtl ? 'الملف لازم يكون Excel (.xlsx) أو CSV. لو الشيت .xls قديم احفظه كـ .xlsx.' : 'Use an Excel (.xlsx) or CSV file. Save old .xls sheets as .xlsx first.')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error(isRtl ? 'الملف أكبر من 5 ميجا.' : 'The file is larger than 5 MB.')
      return
    }
    setImporting(true)
    try {
      let rows: string[][] = []
      if (lower.endsWith('.xlsx')) {
        const { default: ExcelJS } = await import('exceljs')
        const wb = new ExcelJS.Workbook()
        await wb.xlsx.load(await file.arrayBuffer())
        const ws = wb.worksheets.find((w) => w.rowCount > 0)
        ws?.eachRow({ includeEmpty: false }, (row) => {
          const cells: string[] = []
          row.eachCell({ includeEmpty: true }, (cell, col) => {
            const v = cell.value as unknown
            // Numbers keep all digits (cell.text can show 1.01E+10 or drop the leading zero).
            cells[col - 1] = typeof v === 'number' ? String(Math.round(v)) : String(cell.text ?? '')
          })
          rows.push(Array.from(cells, (c) => c ?? ''))
        })
      } else {
        rows = parseCsvText(await file.text())
      }
      const parsed = parseContactRows(rows)
      if (!parsed.phoneColumnFound || parsed.contacts.length === 0) {
        toast.error(isRtl ? 'ملقيتش عمود فيه أرقام موبايل في الشيت. خلي أول صف فيه اسم العمود "الموبايل".' : 'No mobile-number column was found. Name the column "Mobile" in the first row.')
        return
      }
      const merged = new Map(imported.map((c) => [c.phone, c]))
      let duplicates = parsed.duplicateRows
      for (const c of parsed.contacts) {
        if (merged.has(c.phone)) duplicates++
        else merged.set(c.phone, c)
      }
      const all = [...merged.values()]
      const capped = Math.max(0, all.length - CAMPAIGN_MAX_RECIPIENTS)
      const next = all.slice(0, CAMPAIGN_MAX_RECIPIENTS)
      setImported(next)
      setImportInfo({ fileName: file.name, added: next.length - imported.length, invalid: parsed.invalidRows, duplicates, capped })
      // Uploading a sheet usually means "send to these numbers": show only them first.
      setFilters((f) => ({ ...f, source: 'imported' }))
    } catch {
      toast.error(isRtl ? 'مقدرتش أقرا الملف. اتأكد إنه شيت Excel أو CSV سليم.' : 'Could not read the file. Make sure it is a valid Excel or CSV sheet.')
    } finally {
      setImporting(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const downloadTemplate = () => {
    const sample = ['د. اسم تجريبي', '01000000000', 'عيادة تجريبية', 'باطنة']
    const csv = '\uFEFF' + [CAMPAIGN_IMPORT_TEMPLATE_HEADERS, sample].map((r) => r.join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'yalla-doctors-template.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  const clearImported = () => {
    setImported([])
    setImportInfo(null)
    setFilters((f) => (f.source === 'imported' ? { ...f, source: 'clinics' } : f))
  }

  const recentCutoff = audienceLoadedAt - excludeRecentDays * 86_400_000
  const isRecent = (r: AudienceRow) => excludeRecentDays > 0 && r.lastCampaignAt && Date.parse(r.lastCampaignAt) >= recentCutoff

  const visibleAudience = useMemo(() => {
    const q = audienceSearch.trim().toLowerCase()
    if (!q) return audience
    return audience.filter((r) =>
      [r.doctorName, r.clinicName, r.specialty, r.phone, displayCampaignPhone(r.phone)].some((v) => String(v || '').toLowerCase().includes(q)))
  }, [audience, audienceSearch])

  // The sender clinic never messages itself (the server drops it too).
  const isSenderRow = (r: AudienceRow) => r.source === 'clinic' && r.refId === senderClinicId
  const sendableCount = audience.filter((r) => selected.has(r.key) && !r.optedOut && !isRecent(r) && !isSenderRow(r)).length
  const firstSelected = audience.find((r) => selected.has(r.key) && !r.optedOut) || SAMPLE_MEMBER
  const optOutLine = includeOptOut ? (optOutLanguage === 'en' ? CAMPAIGN_OPT_OUT_LINE_EN : CAMPAIGN_OPT_OUT_LINE_AR) : undefined
  // Same seeded spin the server uses, so "Another look" shows real variants.
  const previewText = renderCampaignMessage(message || (isRtl ? 'اكتب رسالتك…' : 'Write your message…'), firstSelected, { optOutLine, seed: `preview_${previewSeed}_${firstSelected.phone}` })
  const variantCount = countCampaignVariants(message)
  const badTokens = unknownCampaignTokens(message)

  const toggleAll = (on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev)
      for (const r of visibleAudience) {
        if (r.optedOut) continue
        if (on) next.add(r.key)
        else next.delete(r.key)
      }
      return next
    })
  }

  const insertToken = (token: string) => {
    const el = messageRef.current
    if (!el) { setMessage((m) => m + token); return }
    const start = el.selectionStart ?? message.length
    const end = el.selectionEnd ?? message.length
    const next = message.slice(0, start) + token + message.slice(end)
    setMessage(next)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(start + token.length, start + token.length)
    })
  }

  const checkSender = useCallback(async (clinicId: string) => {
    if (!clinicId) { setSenderHealth({ loading: false }); return }
    setSenderHealth({ loading: true })
    try {
      const data = await api('/api/owner/campaigns/sender-status', { method: 'POST', body: JSON.stringify({ clinicId }) })
      setSenderHealth({ loading: false, connected: data.connected, senderNumber: data.senderNumber, mode: data.mode, reason: data.reason })
    } catch (e) {
      setSenderHealth({ loading: false, connected: false, reason: errText(e) })
    }
  }, [errText])

  const goToStep = (s: 1 | 2 | 3) => {
    setStep(s)
    if (s === 3) void checkSender(senderClinicId)
  }

  const sendTest = async () => {
    setSendingTest(true)
    try {
      const data = await api('/api/owner/campaigns/test', {
        method: 'POST',
        body: JSON.stringify({
          senderClinicId, phone: testPhone, message, includeOptOutLine: includeOptOut, optOutLanguage,
          sample: { ...firstSelected, phone: undefined },
        }),
      })
      toast.success(data.mocked
        ? (isRtl ? 'التجربة اتبعتت في وضع المحاكاة (مش رسالة حقيقية).' : 'Test sent in mock mode (not a real message).')
        : (isRtl ? 'الرسالة التجريبية اتبعتت. شوفها على الواتساب.' : 'Test message sent. Check WhatsApp.'))
    } catch (e) {
      toast.error(errText(e))
    } finally {
      setSendingTest(false)
    }
  }

  const stepReady = {
    1: sendableCount > 0,
    2: Boolean(name.trim() && message.trim() && message.length <= CAMPAIGN_MAX_MESSAGE_LENGTH),
    3: Boolean(senderClinicId && (scheduleMode === 'now' || scheduledLocal)),
  }

  const createCampaign = async () => {
    const scheduledAt = scheduleMode === 'later' && scheduledLocal ? new Date(scheduledLocal).toISOString() : ''
    const ok = await confirmDialog({
      tone: 'brand',
      icon: <Megaphone />,
      title: isRtl ? `إرسال الحملة لـ ${sendableCount} طبيب؟` : `Send this campaign to ${sendableCount} doctors?`,
      description: scheduledAt
        ? (isRtl ? `هتبدأ ${formatDateTime(scheduledAt, true)} وتتبعت على مهلها من رقم الواتساب اللي اخترته.` : `It starts ${formatDateTime(scheduledAt, false)} and is sent gradually from the chosen WhatsApp number.`)
        : (isRtl ? 'الرسايل هتتبعت على مهلها (رسالة كل كام ثانية) عشان الرقم ميتحظرش. تقدر توقفها في أي وقت.' : 'Messages go out gradually (one every few seconds) to protect the number. You can pause at any time.'),
      confirmLabel: isRtl ? 'ابدأ الإرسال' : 'Start sending',
      cancelLabel: isRtl ? 'رجوع' : 'Back',
    })
    if (!ok) return
    setCreating(true)
    try {
      const data = await api('/api/owner/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name, message, senderClinicId, filters,
          selectedKeys: audience.filter((r) => selected.has(r.key)).map((r) => r.key),
          imported,
          excludeRecentDays, includeOptOutLine: includeOptOut, optOutLanguage, respectQuietHours, scheduledAt,
        }),
      })
      const ex = data.excluded || {}
      const skipped = (ex.optedOut || 0) + (ex.recent || 0) + (ex.overLimit || 0)
      toast.success(isRtl
        ? `الحملة اتعملت لـ ${data.campaign.counts.total} طبيب${skipped ? ` (اتشال ${skipped})` : ''}.`
        : `Campaign created for ${data.campaign.counts.total} doctors${skipped ? ` (${skipped} left out)` : ''}.`)
      setComposerOpen(false)
      await loadCampaigns('quiet')
    } catch (e) {
      toast.error(errText(e))
    } finally {
      setCreating(false)
    }
  }

  /* ---------------- details & actions ---------------- */
  const openDetail = async (id: string) => {
    setDetailLoading(true)
    setDetailFilter('all')
    try {
      const data = await api(`/api/owner/campaigns/${encodeURIComponent(id)}`)
      setDetail(data.campaign)
    } catch (e) {
      toast.error(errText(e))
    } finally {
      setDetailLoading(false)
    }
  }

  const runAction = async (id: string, action: string, phone?: string) => {
    if (action === 'cancel') {
      const ok = await confirmDialog({
        tone: 'danger',
        title: isRtl ? 'إلغاء الحملة؟' : 'Cancel this campaign?',
        description: isRtl ? 'الرسايل اللي لسه ما اتبعتتش مش هتتبعت. اللي اتبعت خلاص مش هيرجع.' : 'Messages not sent yet will not be sent. Sent messages cannot be recalled.',
        confirmLabel: isRtl ? 'إلغاء الحملة' : 'Cancel campaign',
        cancelLabel: isRtl ? 'رجوع' : 'Back',
      })
      if (!ok) return
    }
    setActionBusy(`${id}:${action}:${phone || ''}`)
    try {
      const data = await api(`/api/owner/campaigns/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ action, ...(phone ? { phone } : {}) }),
      })
      if (detail?.id === id) setDetail(data.campaign)
      await loadCampaigns('quiet')
      if (action === 'opt_out') toast.success(isRtl ? 'الطبيب ده مش هيستلم حملات تاني.' : 'This doctor will not receive campaigns again.')
    } catch (e) {
      toast.error(errText(e))
    } finally {
      setActionBusy('')
    }
  }

  // Keep the open details window in step with live progress.
  const activeCounts = campaigns.find((c) => c.id === detail?.id)?.counts.sent
  useEffect(() => {
    if (!detail || detail.status !== 'sending') return
    let alive = true
    api(`/api/owner/campaigns/${encodeURIComponent(detail.id)}`).then((d) => { if (alive) setDetail(d.campaign) }).catch(() => null)
    return () => { alive = false }
  }, [activeCounts, detail?.id, detail?.status]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------------- totals ---------------- */
  const totals = useMemo(() => campaigns.reduce(
    (acc, c) => ({
      sent: acc.sent + (c.counts?.sent || 0),
      failed: acc.failed + (c.counts?.failed || 0) + (c.counts?.uncertain || 0),
      active: acc.active + (c.status === 'sending' || c.status === 'scheduled' ? 1 : 0),
    }),
    { sent: 0, failed: 0, active: 0 },
  ), [campaigns])

  const numLocale = isRtl ? 'ar-EG' : 'en-US'
  const n = (v: number) => v.toLocaleString(numLocale)

  /* ======================================================================= */

  return (
    <div className="motion-enter space-y-5" dir={dir}>
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-white/10 dark:bg-card md:flex-row md:items-center md:justify-between">
        <p className="max-w-2xl px-1 text-xs leading-relaxed text-muted-foreground">
          {isRtl
            ? 'ابعت عروض وتحديثات وتذكيرات تجديد للدكاترة المسجلين أو اللي طلبوا تجربة، وتابع كل رسالة اتبعتت ولا لأ.'
            : 'Send offers, product news and renewal reminders to registered doctors or trial leads, and track every message.'}
        </p>
        <div className="flex shrink-0 gap-2">
          <Button variant="outline" onClick={() => loadCampaigns()} className="h-10 rounded-xl text-xs font-bold" aria-label={isRtl ? 'تحديث' : 'Refresh'}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
          <Button onClick={openComposer} data-primary="" className="motion-press h-10 rounded-xl bg-[#087CF4] px-4 text-sm font-black text-white hover:bg-[#0769D1]">
            <Plus className="me-1.5 h-4 w-4" /> {isRtl ? 'حملة جديدة' : 'New campaign'}
          </Button>
        </div>
      </div>

      <PlatformWhatsAppPanel onChange={() => loadCampaigns('quiet')} />

      {/* KPI tiles */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { label: isRtl ? 'رسائل اتبعتت' : 'Messages sent', value: totals.sent, Icon: CheckCircle2, tone: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-500/10' },
          { label: isRtl ? 'حملات شغالة أو مجدولة' : 'Active or scheduled', value: totals.active, Icon: Send, tone: 'text-sky-600 bg-sky-50 dark:bg-sky-500/10' },
          { label: isRtl ? 'فشلت أو غير مؤكدة' : 'Failed or unconfirmed', value: totals.failed, Icon: AlertTriangle, tone: 'text-rose-600 bg-rose-50 dark:bg-rose-500/10' },
        ].map(({ label, value, Icon, tone }) => (
          <div key={label} className="yalla-card flex items-center gap-3 rounded-2xl border border-border/70 bg-card p-4">
            <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${tone}`}><Icon className="h-5 w-5" /></span>
            <div>
              <span className="block text-[0.6875rem] font-bold text-muted-foreground">{label}</span>
              <span className="text-2xl font-black tabular-nums text-foreground">{n(value)}</span>
            </div>
          </div>
        ))}
      </div>

      {/* No sender linked anywhere */}
      {!loading && !loadError && senders.length === 0 && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs leading-relaxed text-amber-900">
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            {isRtl
              ? 'مفيش رقم مربوط للإرسال. اربط رقمك من الكارت اللي فوق (ربط رقمي) أو استخدم رقم عيادة مربوط من "إدارة واتساب العيادات".'
              : 'No sending number is linked. Link your own number above (Link my number) or use a clinic number linked in "Clinic WhatsApp".'}
          </p>
        </div>
      )}

      {/* History */}
      <section className="space-y-3" aria-labelledby="campaign-history-title">
        <h3 id="campaign-history-title" className="px-1 text-sm font-black text-foreground">{isRtl ? 'سجل الحملات' : 'Campaign history'}</h3>

        {loading ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl border border-border/60 bg-card" />)}
          </div>
        ) : loadError ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-sm text-rose-800">
            <XCircle className="h-6 w-6" />
            <p>{loadError}</p>
            <Button variant="outline" onClick={() => loadCampaigns()} className="h-9 rounded-xl text-xs font-bold">{isRtl ? 'حاول تاني' : 'Try again'}</Button>
          </div>
        ) : campaigns.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-card p-8 text-center">
            <Megaphone className="h-8 w-8 text-emerald-500" />
            <p className="text-sm font-bold text-foreground">{isRtl ? 'لسه مفيش حملات' : 'No campaigns yet'}</p>
            <p className="max-w-sm text-xs text-muted-foreground">
              {isRtl ? 'ابدأ أول حملة: اختار الدكاترة، اكتب الرسالة، جرّبها على رقمك، وابعت.' : 'Start your first one: pick doctors, write the message, test it on your number, and send.'}
            </p>
            <Button onClick={openComposer} className="h-9 rounded-xl bg-emerald-600 text-xs font-black text-white hover:bg-emerald-700">
              <Plus className="me-1.5 h-4 w-4" /> {isRtl ? 'حملة جديدة' : 'New campaign'}
            </Button>
          </div>
        ) : (
          <ul className="motion-stagger space-y-3">
            {campaigns.map((c) => {
              const meta = statusMeta(c.status, isRtl)
              const sender = senders.find((s) => s.clinicId === c.senderClinicId)
              const busy = (a: string) => actionBusy === `${c.id}:${a}:`
              return (
                <li key={c.id} className="yalla-card rounded-2xl border border-border/70 bg-card p-4">
                  <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-black text-foreground">{c.name}</span>
                        <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.625rem] font-black ${meta.cls}`}>
                          <meta.Icon className={`h-3 w-3 ${c.status === 'sending' ? 'motion-safe:animate-pulse' : ''}`} /> {meta.label}
                        </span>
                      </div>
                      <p className="text-[0.6875rem] text-muted-foreground">
                        {c.status === 'scheduled'
                          ? `${isRtl ? 'هتبدأ' : 'Starts'} ${formatDateTime(c.scheduledAt, isRtl)}`
                          : `${isRtl ? 'اتعملت' : 'Created'} ${formatDateTime(c.createdAt, isRtl)}`}
                        {sender ? ` • ${isRtl ? 'من' : 'from'} ${sender.clinicName}` : ''}
                      </p>
                      {c.status === 'paused' && c.pauseReason && (
                        <p className="text-[0.6875rem] font-bold text-amber-700">{pauseReasonText(c.pauseReason, isRtl)}</p>
                      )}
                    </div>
                    <div className="w-full space-y-1.5 md:w-72">
                      <ProgressBar counts={c.counts} />
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[0.6875rem] font-bold tabular-nums text-muted-foreground">
                        <span className="text-emerald-700">{isRtl ? 'اتبعت' : 'Sent'} {n(c.counts.sent)}/{n(c.counts.total)}</span>
                        {c.counts.failed > 0 && <span className="text-rose-600">{isRtl ? 'فشل' : 'Failed'} {n(c.counts.failed)}</span>}
                        {c.counts.uncertain > 0 && <span className="text-amber-600">{isRtl ? 'غير مؤكد' : 'Unconfirmed'} {n(c.counts.uncertain)}</span>}
                        {c.counts.skipped > 0 && <span>{isRtl ? 'اتشال' : 'Skipped'} {n(c.counts.skipped)}</span>}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-1.5">
                      <Button variant="outline" size="sm" onClick={() => openDetail(c.id)} disabled={detailLoading} className="h-8 rounded-lg text-[0.6875rem] font-bold">
                        <Eye className="me-1 h-3.5 w-3.5" /> {isRtl ? 'التفاصيل' : 'Details'}
                      </Button>
                      {(c.status === 'sending' || c.status === 'scheduled') && (
                        <Button variant="outline" size="sm" onClick={() => runAction(c.id, 'pause')} disabled={busy('pause')} className="h-8 rounded-lg text-[0.6875rem] font-bold text-amber-700">
                          <Pause className="me-1 h-3.5 w-3.5" /> {isRtl ? 'إيقاف مؤقت' : 'Pause'}
                        </Button>
                      )}
                      {c.status === 'paused' && (
                        <Button variant="outline" size="sm" onClick={() => runAction(c.id, 'resume')} disabled={busy('resume')} className="h-8 rounded-lg text-[0.6875rem] font-bold text-emerald-700">
                          <Play className="me-1 h-3.5 w-3.5" /> {isRtl ? 'كمّل' : 'Resume'}
                        </Button>
                      )}
                      {c.status !== 'completed' && c.status !== 'cancelled' && (
                        <Button variant="ghost" size="sm" onClick={() => runAction(c.id, 'cancel')} disabled={busy('cancel')} className="h-8 rounded-lg text-[0.6875rem] font-bold text-rose-600 hover:bg-rose-50">
                          <X className="me-1 h-3.5 w-3.5" /> {isRtl ? 'إلغاء' : 'Cancel'}
                        </Button>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        <p className="flex items-center gap-1.5 px-1 text-[0.6875rem] text-muted-foreground">
          <Moon className="h-3.5 w-3.5" />
          {isRtl
            ? `الإرسال بيكمل لوحده حتى لو قفلت الصفحة، وبيقف بالليل (بيشتغل من ${CAMPAIGN_SEND_START_HOUR} الصبح لـ ${CAMPAIGN_SEND_END_HOUR - 12} بالليل بتوقيت القاهرة).`
            : `Sending continues after you close this page and pauses overnight (runs ${CAMPAIGN_SEND_START_HOUR}:00-${CAMPAIGN_SEND_END_HOUR}:00 Cairo time).`}
        </p>
      </section>

      {/* ============================ Composer ============================ */}
      <LatchedModal
        value={composerOpen || null}
        onClose={() => setComposerOpen(false)}
        size="xl"
        mobile="fullscreen"
        dir={dir}
        dirty={Boolean(message.trim() || name.trim())}
        dirtyMessage={{
          title: isRtl ? 'تقفل من غير ما تبعت؟' : 'Close without sending?',
          description: isRtl ? 'الرسالة اللي كتبتها هتضيع.' : 'Your message will be lost.',
        }}
      >
        {() => (
          <>
            <ModalHeader
              icon={<Megaphone />}
              title={isRtl ? 'حملة واتساب جديدة' : 'New WhatsApp campaign'}
              description={isRtl ? 'المستلمين ← الرسالة ← الإرسال' : 'Recipients → Message → Send'}
            />
            {/* Stepper */}
            <div className="flex gap-1.5 px-5 pb-1 sm:px-6">
              {([1, 2, 3] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => { if (s < step || (s === 2 && stepReady[1]) || (s === 3 && stepReady[1] && stepReady[2])) goToStep(s) }}
                  className={`flex-1 rounded-xl border px-2 py-2 text-[0.6875rem] font-black transition-colors ${step === s ? 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300' : s < step ? 'border-emerald-200 text-emerald-700' : 'border-border text-muted-foreground'}`}
                  aria-current={step === s ? 'step' : undefined}
                >
                  {s}. {s === 1 ? (isRtl ? 'المستلمين' : 'Recipients') : s === 2 ? (isRtl ? 'الرسالة' : 'Message') : (isRtl ? 'الإرسال' : 'Send')}
                </button>
              ))}
            </div>

            <ModalBody className="space-y-4">
              {step === 1 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold">{isRtl ? 'مين' : 'Who'}</Label>
                      <select
                        value={filters.source}
                        onChange={(e) => setFilters((f) => ({ ...f, source: e.target.value as CampaignAudienceFilters['source'] }))}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-bold"
                      >
                        <option value="clinics">{isRtl ? 'الدكاترة المسجلين' : 'Registered doctors'}</option>
                        <option value="trial_requests">{isRtl ? 'طلبات التجربة' : 'Trial requests'}</option>
                        <option value="both">{isRtl ? 'الاتنين' : 'Both'}</option>
                        <option value="imported" disabled={!imported.length}>{isRtl ? 'أرقام الشيت بس' : 'Uploaded sheet only'}</option>
                      </select>
                    </div>
                    {!['trial_requests', 'imported'].includes(filters.source) && (
                      <div className="space-y-1.5">
                        <Label className="text-xs font-bold">{isRtl ? 'حالة الاشتراك' : 'Subscription'}</Label>
                        <select
                          value={filters.clinicStatus}
                          onChange={(e) => setFilters((f) => ({ ...f, clinicStatus: e.target.value as CampaignAudienceFilters['clinicStatus'] }))}
                          className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-bold"
                        >
                          <option value="all">{isRtl ? 'الكل' : 'All'}</option>
                          <option value="active">{isRtl ? 'نشط' : 'Active'}</option>
                          <option value="expiring">{isRtl ? 'قرب ينتهي' : 'Ending soon'}</option>
                          <option value="expired">{isRtl ? 'منتهي' : 'Ended'}</option>
                          <option value="inactive">{isRtl ? 'موقوف' : 'Suspended'}</option>
                        </select>
                      </div>
                    )}
                    {!['trial_requests', 'imported'].includes(filters.source) && filters.clinicStatus === 'expiring' && (
                      <div className="space-y-1.5">
                        <Label className="text-xs font-bold">{isRtl ? 'خلال كام يوم' : 'Within days'}</Label>
                        <Input
                          type="number" min={1} max={365}
                          value={filters.expiringWithinDays}
                          onChange={(e) => setFilters((f) => ({ ...f, expiringWithinDays: Math.max(1, Math.min(365, Number(e.target.value) || 1)) }))}
                          className="h-10 rounded-xl text-xs"
                        />
                      </div>
                    )}
                    {!['trial_requests', 'imported'].includes(filters.source) && (
                      <div className="space-y-1.5">
                        <Label className="text-xs font-bold">{isRtl ? 'الباقة' : 'Package'}</Label>
                        <select
                          value={filters.packageName}
                          onChange={(e) => setFilters((f) => ({ ...f, packageName: e.target.value }))}
                          className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-bold"
                        >
                          <option value="">{isRtl ? 'أي باقة' : 'Any package'}</option>
                          {packages.map((p) => <option key={p} value={p}>{p}</option>)}
                        </select>
                      </div>
                    )}
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold">{isRtl ? 'التخصص' : 'Specialty'}</Label>
                      <Input
                        value={filters.specialty}
                        onChange={(e) => setFilters((f) => ({ ...f, specialty: e.target.value }))}
                        placeholder={isRtl ? 'مثلاً: أطفال' : 'e.g. Pediatrics'}
                        className="h-10 rounded-xl text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 rounded-2xl border border-dashed border-violet-300 bg-violet-50/50 p-3 sm:flex-row sm:items-center sm:justify-between dark:border-violet-500/30 dark:bg-violet-500/5">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-violet-600" />
                      <div className="min-w-0 text-xs">
                        {importInfo ? (
                          <>
                            <span className="block truncate font-black text-foreground">{importInfo.fileName}</span>
                            <span className="text-muted-foreground">
                              {isRtl
                                ? `${n(imported.length)} رقم جاهز${importInfo.invalid ? ` • ${n(importInfo.invalid)} صف من غير رقم صحيح` : ''}${importInfo.duplicates ? ` • ${n(importInfo.duplicates)} مكرر اتشال` : ''}${importInfo.capped ? ` • ${n(importInfo.capped)} زيادة عن الحد` : ''}`
                                : `${n(imported.length)} numbers ready${importInfo.invalid ? ` • ${n(importInfo.invalid)} ${importInfo.invalid === 1 ? 'row' : 'rows'} without a valid number` : ''}${importInfo.duplicates ? ` • ${n(importInfo.duplicates)} ${importInfo.duplicates === 1 ? 'duplicate' : 'duplicates'} removed` : ''}${importInfo.capped ? ` • ${n(importInfo.capped)} over the limit` : ''}`}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="block font-black text-foreground">{isRtl ? 'عندك أرقام دكاترة في شيت؟' : 'Have doctors in a spreadsheet?'}</span>
                            <span className="text-muted-foreground">
                              {isRtl ? 'ارفع Excel أو CSV فيه عمود "الموبايل"، واختياري الاسم والعيادة والتخصص.' : 'Upload Excel or CSV with a "Mobile" column; name, clinic and specialty are optional.'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <input
                        ref={fileRef}
                        type="file"
                        accept=".xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                        className="hidden"
                        onChange={(e) => { const f = e.target.files?.[0]; if (f) void importSheet(f) }}
                        aria-label={isRtl ? 'رفع شيت الأرقام' : 'Upload numbers sheet'}
                      />
                      <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={importing} className="h-9 rounded-xl border-violet-300 text-[0.6875rem] font-black text-violet-700">
                        {importing ? <Loader2 className="me-1 h-3.5 w-3.5 animate-spin" /> : <Upload className="me-1 h-3.5 w-3.5" />}
                        {importInfo ? (isRtl ? 'ضيف شيت تاني' : 'Add another sheet') : (isRtl ? 'رفع شيت' : 'Upload sheet')}
                      </Button>
                      {importInfo ? (
                        <Button variant="ghost" size="sm" onClick={clearImported} className="h-9 rounded-xl text-[0.6875rem] font-bold text-rose-600" aria-label={isRtl ? 'شيل أرقام الشيت' : 'Remove sheet numbers'}>
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      ) : (
                        <Button variant="ghost" size="sm" onClick={downloadTemplate} className="h-9 rounded-xl text-[0.6875rem] font-bold text-muted-foreground">
                          <Download className="me-1 h-3.5 w-3.5" /> {isRtl ? 'نموذج' : 'Template'}
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="relative w-full sm:w-72">
                      <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={audienceSearch}
                        onChange={(e) => setAudienceSearch(e.target.value)}
                        placeholder={isRtl ? 'دور باسم أو رقم…' : 'Search name or number…'}
                        className="h-9 rounded-xl ps-9 text-xs"
                      />
                    </div>
                    <div className="flex items-center gap-2 text-[0.6875rem] font-bold">
                      <button type="button" onClick={() => toggleAll(true)} className="rounded-lg px-2 py-1 text-emerald-700 hover:bg-emerald-50">{isRtl ? 'اختار الكل' : 'Select all'}</button>
                      <button type="button" onClick={() => toggleAll(false)} className="rounded-lg px-2 py-1 text-slate-600 hover:bg-slate-100">{isRtl ? 'شيل الكل' : 'Clear'}</button>
                      <span className="rounded-full bg-emerald-600 px-2.5 py-1 text-white tabular-nums">
                        {isRtl ? `${n(sendableCount)} طبيب` : `${n(sendableCount)} doctors`}
                      </span>
                    </div>
                  </div>

                  <div className="max-h-[46vh] overflow-y-auto rounded-2xl border border-border/70">
                    {audienceLoading ? (
                      <div className="space-y-2 p-3">{[0, 1, 2, 3].map((i) => <div key={i} className="h-11 animate-pulse rounded-xl bg-muted" />)}</div>
                    ) : audienceError ? (
                      <div className="flex flex-col items-center gap-2 p-6 text-center text-xs text-rose-700">
                        <p>{audienceError}</p>
                        <Button variant="outline" size="sm" onClick={() => loadAudience(filters, imported)} className="h-8 rounded-lg text-[0.6875rem]">{isRtl ? 'حاول تاني' : 'Try again'}</Button>
                      </div>
                    ) : visibleAudience.length === 0 ? (
                      <div className="flex flex-col items-center gap-2 p-8 text-center">
                        <Users className="h-6 w-6 text-muted-foreground" />
                        <p className="text-xs font-bold text-muted-foreground">{isRtl ? 'مفيش دكاترة بالاختيارات دي (أو مفيش رقم موبايل متسجل ليهم).' : 'No doctors match these filters (or they have no mobile number).'}</p>
                      </div>
                    ) : (
                      <ul className="divide-y divide-border/60">
                        {visibleAudience.map((r) => {
                          const recent = isRecent(r)
                          const checked = selected.has(r.key) && !r.optedOut
                          return (
                            <li key={r.key}>
                              <label className={`flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-muted/50 ${r.optedOut ? 'cursor-not-allowed opacity-60' : recent || isSenderRow(r) ? 'opacity-70' : ''}`}>
                                <input
                                  type="checkbox"
                                  className="h-4 w-4 accent-emerald-600"
                                  checked={checked}
                                  disabled={r.optedOut}
                                  onChange={(e) => setSelected((prev) => {
                                    const next = new Set(prev)
                                    if (e.target.checked) next.add(r.key)
                                    else next.delete(r.key)
                                    return next
                                  })}
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="truncate text-xs font-black text-foreground">{doctorDisplayName(r.doctorName, isRtl) || (isRtl ? 'طبيب' : 'Doctor')}</span>
                                    {r.source === 'import' && <span className="rounded-full bg-violet-100 px-1.5 py-0.5 text-[0.5625rem] font-black text-violet-700">{isRtl ? 'من الشيت' : 'From sheet'}</span>}
                                    {r.source === 'trial_request' && <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[0.5625rem] font-black text-sky-700">{isRtl ? 'طلب تجربة' : 'Trial request'}</span>}
                                    {r.optedOut && <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[0.5625rem] font-black text-slate-700">{isRtl ? 'طلب ميوصلوش رسايل' : 'Opted out'}</span>}
                                    {isSenderRow(r) && <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[0.5625rem] font-black text-emerald-800">{isRtl ? 'رقم الإرسال' : 'Sender number'}</span>}
                                    {recent && !r.optedOut && <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[0.5625rem] font-black text-amber-800">{isRtl ? `وصله حملة من قريب` : 'Messaged recently'}</span>}
                                  </div>
                                  <span className="block truncate text-[0.6875rem] text-muted-foreground">
                                    {[r.clinicName, r.specialty, r.packageName].filter(Boolean).join(' • ')}
                                  </span>
                                </div>
                                <span className="shrink-0 text-[0.6875rem] font-bold tabular-nums text-muted-foreground" dir="ltr">{displayCampaignPhone(r.phone)}</span>
                              </label>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </div>

                  <div className="flex flex-col gap-2 rounded-2xl bg-muted/40 p-3 text-xs sm:flex-row sm:items-center sm:justify-between">
                    <span className="font-bold text-foreground">{isRtl ? 'متبعتش لدكتور وصله حملة خلال آخر' : 'Skip doctors messaged in the last'}</span>
                    <div className="flex items-center gap-2">
                      <Input
                        type="number" min={0} max={90}
                        value={excludeRecentDays}
                        onChange={(e) => setExcludeRecentDays(Math.max(0, Math.min(90, Number(e.target.value) || 0)))}
                        className="h-9 w-20 rounded-xl text-center text-xs"
                        aria-label={isRtl ? 'عدد الأيام' : 'Days'}
                      />
                      <span className="text-muted-foreground">{isRtl ? 'يوم (0 = من غير استثناء)' : 'days (0 = off)'}</span>
                    </div>
                  </div>
                  {sendableCount > CAMPAIGN_MAX_RECIPIENTS && (
                    <p className="text-[0.6875rem] font-bold text-amber-700">
                      {isRtl ? `الحد الأقصى ${n(CAMPAIGN_MAX_RECIPIENTS)} طبيب في الحملة الواحدة. الباقي مش هيتبعتله.` : `A campaign can reach up to ${n(CAMPAIGN_MAX_RECIPIENTS)} doctors; the rest will be left out.`}
                    </p>
                  )}
                </div>
              )}

              {step === 2 && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_320px]">
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold">{isRtl ? 'اسم الحملة (ليك إنت بس)' : 'Campaign name (only you see it)'}</Label>
                      <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder={isRtl ? 'مثلاً: عرض ديسمبر' : 'e.g. December offer'} className="h-10 rounded-xl text-xs" />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold">{isRtl ? 'ابدأ من نموذج' : 'Start from a template'}</Label>
                      <div className="flex flex-wrap gap-1.5">
                        {CAMPAIGN_PRESETS.map((p) => (
                          <button
                            key={p.id} type="button"
                            onClick={() => { setMessage(p.body); if (!name.trim()) setName(isRtl ? p.titleAr : p.titleEn); setOptOutLanguage(p.id.endsWith('_en') ? 'en' : 'ar') }}
                            className="rounded-full border border-border px-3 py-1.5 text-[0.6875rem] font-bold text-foreground hover:border-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10"
                          >
                            {isRtl ? p.titleAr : p.titleEn}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="campaign-message" className="text-xs font-bold">{isRtl ? 'نص الرسالة' : 'Message'}</Label>
                        <span className={`text-[0.625rem] font-bold tabular-nums ${message.length > CAMPAIGN_MAX_MESSAGE_LENGTH ? 'text-rose-600' : 'text-muted-foreground'}`}>
                          {n(message.length)}/{n(CAMPAIGN_MAX_MESSAGE_LENGTH)}
                        </span>
                      </div>
                      <textarea
                        id="campaign-message"
                        ref={messageRef}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        rows={9}
                        dir="auto"
                        className="w-full resize-y rounded-xl border border-border bg-background p-3 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                        placeholder={isRtl ? 'اكتب رسالتك هنا… استخدم *كلمة* للخط العريض.' : 'Write your message… use *word* for bold.'}
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {CAMPAIGN_VARIABLES.map((v) => (
                          <button
                            key={v.token} type="button" onClick={() => insertToken(v.token)}
                            className="rounded-lg bg-emerald-50 px-2 py-1 text-[0.6875rem] font-bold text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-300"
                          >
                            + {isRtl ? v.labelAr : v.labelEn}
                          </button>
                        ))}
                      </div>
                      <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-2.5 dark:border-sky-500/30 dark:bg-sky-500/5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="flex items-center gap-1 text-[0.6875rem] font-black text-sky-800 dark:text-sky-300">
                            <Shuffle className="h-3.5 w-3.5" /> {isRtl ? 'تنويع الرسالة:' : 'Vary the wording:'}
                          </span>
                          {CAMPAIGN_SPIN_SNIPPETS.map((snip) => (
                            <button
                              key={snip.labelEn} type="button" onClick={() => insertToken(snip.text)}
                              className="rounded-lg bg-white px-2 py-1 text-[0.6875rem] font-bold text-sky-800 hover:bg-sky-100 dark:bg-sky-500/10 dark:text-sky-200"
                            >
                              + {isRtl ? snip.labelAr : snip.labelEn}
                            </button>
                          ))}
                          <button
                            type="button" onClick={() => insertToken(isRtl ? '{اختيار 1|اختيار 2}' : '{option 1|option 2}')}
                            className="rounded-lg bg-white px-2 py-1 text-[0.6875rem] font-bold text-sky-800 hover:bg-sky-100 dark:bg-sky-500/10 dark:text-sky-200"
                          >
                            + {isRtl ? 'اختيارات خاصة بيك' : 'Your own options'}
                          </button>
                        </div>
                        <p className={`mt-1.5 text-[0.6875rem] leading-relaxed ${message.trim() && variantCount < 2 ? 'font-bold text-amber-700' : 'text-sky-900/80 dark:text-sky-200/80'}`}>
                          {message.trim() && variantCount < 2
                            ? (isRtl ? 'كل الرسايل هتطلع بنفس النص بالظبط، وده بيزود احتمال إن واتساب يحظر الرقم. حط كلمات بالشكل {أهلاً|مرحباً} وكل دكتور هيوصله شكل مختلف.' : 'Every message will be identical, which raises the risk of a WhatsApp ban. Write {Hi|Hello} and each doctor gets a different version.')
                            : (isRtl ? `كل دكتور هيوصله شكل مختلف من الرسالة (${n(variantCount)}${variantCount >= 100000 ? '+' : ''} شكل). اكتب الاختيارات بين {} ومفصولة بـ |` : `Each doctor gets a different version (${n(variantCount)}${variantCount >= 100000 ? '+' : ''} variants). Put options inside {} separated by |`)}
                        </p>
                      </div>
                      {badTokens.length > 0 && (
                        <p className="text-[0.6875rem] font-bold text-amber-700">
                          {isRtl ? 'المتغيرات دي مش معروفة وهتتبعت زي ما هي: ' : 'Unknown placeholders will be sent as typed: '}
                          <span dir="ltr">{badTokens.join(' ')}</span>
                        </p>
                      )}
                    </div>
                    <div className="flex flex-col gap-2 rounded-2xl bg-muted/40 p-3 sm:flex-row sm:items-center sm:justify-between">
                      <label className="flex items-center gap-2 text-xs font-bold">
                        <Switch checked={includeOptOut} onCheckedChange={setIncludeOptOut} />
                        {isRtl ? 'أضيف سطر "للإلغاء رد بكلمة إلغاء"' : 'Add an opt-out line'}
                      </label>
                      {includeOptOut && (
                        <select value={optOutLanguage} onChange={(e) => setOptOutLanguage(e.target.value === 'en' ? 'en' : 'ar')} className="h-8 rounded-lg border border-border bg-background px-2 text-[0.6875rem] font-bold">
                          <option value="ar">{isRtl ? 'بالعربي' : 'Arabic'}</option>
                          <option value="en">{isRtl ? 'بالإنجليزي' : 'English'}</option>
                        </select>
                      )}
                    </div>
                  </div>
                  <div className="space-y-2">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground">
                      <Smartphone className="h-4 w-4" />
                      {isRtl ? `هتوصل كده لـ ${doctorDisplayName(firstSelected.doctorName, true)}` : `How ${doctorDisplayName(firstSelected.doctorName, false)} will see it`}
                    </span>
                    <WhatsAppBubble text={previewText} isRtl={isRtl} />
                    {variantCount > 1 && (
                      <Button variant="outline" onClick={() => setPreviewSeed((v) => v + 1)} className="h-9 w-full rounded-xl text-[0.6875rem] font-bold">
                        <Shuffle className="me-1.5 h-3.5 w-3.5" /> {isRtl ? 'شوف شكل تاني' : 'Show another version'}
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">{isRtl ? 'هتتبعت من رقم واتساب' : 'Send from WhatsApp number'}</Label>
                    <select
                      value={senderClinicId}
                      onChange={(e) => { setSenderClinicId(e.target.value); void checkSender(e.target.value) }}
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-bold"
                    >
                      <option value="">{isRtl ? '— اختار —' : '— Choose —'}</option>
                      {senders.map((s) => (
                        <option key={s.clinicId} value={s.clinicId}>{s.clinicName}{s.slug ? ` (${s.slug})` : ''}</option>
                      ))}
                    </select>
                    {senderClinicId && (
                      <div className={`flex items-center gap-2 rounded-xl px-3 py-2 text-[0.6875rem] font-bold ${senderHealth.loading ? 'bg-muted text-muted-foreground' : senderHealth.connected ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
                        {senderHealth.loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : senderHealth.connected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
                        {senderHealth.loading
                          ? (isRtl ? 'بنتأكد إن الرقم متصل…' : 'Checking the number…')
                          : senderHealth.connected
                            ? `${isRtl ? 'الرقم متصل' : 'Connected'}${senderHealth.senderNumber ? ` • ${displayCampaignPhone(senderHealth.senderNumber)}` : ''}${senderHealth.mode === 'mock' ? (isRtl ? ' (محاكاة)' : ' (mock)') : ''}`
                            : (isRtl ? 'الرقم مش متصل بـ WP Sender. الحملة هتقف لحد ما تربطه.' : 'Not connected to WP Sender. The campaign will wait until it is linked.')}
                        <button type="button" onClick={() => checkSender(senderClinicId)} className="ms-auto rounded p-0.5 hover:bg-black/5" aria-label={isRtl ? 'تحقق تاني' : 'Check again'}>
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5 rounded-2xl border border-border/70 p-3">
                    <Label className="text-xs font-bold">{isRtl ? 'جرّب الرسالة على رقمك الأول' : 'Send yourself a test first'}</Label>
                    <div className="flex gap-2">
                      <Input value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="01xxxxxxxxx" dir="ltr" inputMode="tel" className="h-10 rounded-xl text-xs" />
                      <Button variant="outline" onClick={sendTest} disabled={sendingTest || !senderClinicId || testPhone.replace(/\D/g, '').length < 10} className="h-10 shrink-0 rounded-xl text-xs font-bold">
                        {sendingTest ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                        <span className="ms-1.5">{isRtl ? 'ابعت تجربة' : 'Send test'}</span>
                      </Button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold">{isRtl ? 'إمتى' : 'When'}</Label>
                      <div className="flex gap-1.5">
                        {(['now', 'later'] as const).map((m) => (
                          <button
                            key={m} type="button" onClick={() => setScheduleMode(m)}
                            className={`flex-1 rounded-xl border px-3 py-2 text-xs font-bold ${scheduleMode === m ? 'border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300' : 'border-border text-muted-foreground'}`}
                          >
                            {m === 'now' ? (isRtl ? 'دلوقتي' : 'Now') : (isRtl ? 'في ميعاد' : 'Schedule')}
                          </button>
                        ))}
                      </div>
                      {scheduleMode === 'later' && (
                        <Input type="datetime-local" value={scheduledLocal} onChange={(e) => setScheduledLocal(e.target.value)} className="h-10 rounded-xl text-xs" dir="ltr" />
                      )}
                    </div>
                    <label className="flex items-start gap-2 rounded-2xl bg-muted/40 p-3 text-xs">
                      <Switch checked={respectQuietHours} onCheckedChange={setRespectQuietHours} />
                      <span>
                        <span className="block font-bold text-foreground">{isRtl ? 'متبعتش بالليل' : 'Quiet hours'}</span>
                        <span className="text-muted-foreground">
                          {isRtl ? `الإرسال بس من ${CAMPAIGN_SEND_START_HOUR} الصبح لـ ${CAMPAIGN_SEND_END_HOUR - 12} بالليل.` : `Only between ${CAMPAIGN_SEND_START_HOUR}:00 and ${CAMPAIGN_SEND_END_HOUR}:00 Cairo time.`}
                        </span>
                      </span>
                    </label>
                  </div>

                  <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3 text-xs leading-relaxed text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
                    <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                    <p>
                      {isRtl
                        ? `هتتبعت لـ ${n(sendableCount)} طبيب، رسالة كل ٤ لـ ٩ ثواني عشان الرقم ميتحظرش، ومحدش هيوصله الرسالة مرتين.`
                        : `Goes to ${n(sendableCount)} doctors, one message every 4-9 seconds to protect the number, and nobody gets it twice.`}
                    </p>
                  </div>
                </div>
              )}
            </ModalBody>

            <ModalFooter align="between">
              <Button variant="ghost" onClick={() => (step === 1 ? setComposerOpen(false) : setStep((s) => (s - 1) as 1 | 2))} className="h-10 rounded-xl text-xs font-bold">
                {step === 1 ? (isRtl ? 'إلغاء' : 'Cancel') : (isRtl ? 'رجوع' : 'Back')}
              </Button>
              {step < 3 ? (
                <Button
                  onClick={() => goToStep((step + 1) as 2 | 3)}
                  disabled={!stepReady[step]}
                  className="h-10 rounded-xl bg-emerald-600 px-5 text-xs font-black text-white hover:bg-emerald-700"
                >
                  {isRtl ? 'التالي' : 'Next'}
                </Button>
              ) : (
                <Button
                  onClick={createCampaign}
                  disabled={creating || !stepReady[1] || !stepReady[2] || !stepReady[3]}
                  className="motion-press h-10 rounded-xl bg-emerald-600 px-5 text-xs font-black text-white hover:bg-emerald-700"
                >
                  {creating ? <Loader2 className="me-1.5 h-4 w-4 animate-spin" /> : <Send className="me-1.5 h-4 w-4" />}
                  {scheduleMode === 'later' ? (isRtl ? 'جدول الحملة' : 'Schedule campaign') : (isRtl ? `ابعت لـ ${n(sendableCount)} طبيب` : `Send to ${n(sendableCount)} doctors`)}
                </Button>
              )}
            </ModalFooter>
          </>
        )}
      </LatchedModal>

      {/* ============================ Details ============================ */}
      <LatchedModal value={detail} onClose={() => setDetail(null)} size="lg" mobile="fullscreen" dir={dir}>
        {(d) => {
          const meta = statusMeta(d.status, isRtl)
          const rows = detailFilter === 'all' ? d.recipients : d.recipients.filter((r) => r.status === detailFilter)
          return (
            <>
              <ModalHeader icon={<Megaphone />} title={d.name} description={meta.label} />
              <ModalBody className="space-y-4">
                <ProgressBar counts={d.counts} />
                <div className="flex flex-wrap gap-1.5">
                  {(['all', 'sent', 'pending', 'failed', 'uncertain', 'skipped'] as const).map((f) => {
                    const count = f === 'all' ? d.counts.total : d.counts[f]
                    if (f !== 'all' && !count) return null
                    return (
                      <button
                        key={f} type="button" onClick={() => setDetailFilter(f)}
                        className={`rounded-full border px-2.5 py-1 text-[0.6875rem] font-bold tabular-nums ${detailFilter === f ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-border text-muted-foreground'}`}
                      >
                        {f === 'all' ? (isRtl ? 'الكل' : 'All') : recipientStatusMeta(f, isRtl).label} {n(count)}
                      </button>
                    )
                  })}
                </div>
                {d.counts.uncertain > 0 && (
                  <p className="rounded-xl bg-amber-50 p-2.5 text-[0.6875rem] leading-relaxed text-amber-900">
                    {isRtl
                      ? '"غير مؤكدة" يعني WP Sender ما ردش في الوقت. ممكن تكون وصلت، فمش بنعيد إرسالها لوحدها عشان الدكتور ميستلمهاش مرتين.'
                      : '"Unconfirmed" means WP Sender did not answer in time. It may have arrived, so it is not resent automatically to avoid duplicates.'}
                  </p>
                )}
                <div className="max-h-[50vh] overflow-y-auto rounded-2xl border border-border/70">
                  <ul className="divide-y divide-border/60">
                    {rows.map((r) => {
                      const m = recipientStatusMeta(r.status, isRtl)
                      return (
                        <li key={r.phone} className="flex items-center gap-3 px-3 py-2.5">
                          <div className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-black text-foreground">{doctorDisplayName(r.doctorName, isRtl) || (isRtl ? 'طبيب' : 'Doctor')}</span>
                            <span className="block truncate text-[0.6875rem] text-muted-foreground">
                              {r.clinicName}{r.sentAt ? ` • ${formatDateTime(r.sentAt, isRtl)}` : ''}{r.error && r.status !== 'sent' ? ` • ${r.error}` : ''}
                            </span>
                          </div>
                          <span className="shrink-0 text-[0.6875rem] font-bold tabular-nums text-muted-foreground" dir="ltr">{displayCampaignPhone(r.phone)}</span>
                          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[0.625rem] font-black ${m.cls}`}>{m.label}</span>
                          {r.error !== 'OPTED_OUT' && (
                            <button
                              type="button"
                              onClick={() => runAction(d.id, 'opt_out', r.phone)}
                              disabled={Boolean(actionBusy)}
                              title={isRtl ? 'الدكتور طلب ميوصلوش رسايل' : 'Doctor asked to stop'}
                              className="shrink-0 rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              aria-label={isRtl ? 'إيقاف الرسايل للدكتور ده' : 'Stop messages to this doctor'}
                            >
                              <Ban className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                </div>
                <p className="text-[0.6875rem] text-muted-foreground">
                  <Ban className="me-1 inline h-3 w-3" />
                  {isRtl ? 'لو دكتور رد بـ "إلغاء"، دوس على علامة المنع جنبه ومش هيوصله أي حملة تانية.' : 'If a doctor replies STOP, press the block icon next to them and they will not get any future campaign.'}
                </p>
              </ModalBody>
              <ModalFooter align="between">
                <div className="flex gap-1.5">
                  {(d.counts.failed > 0 || d.counts.uncertain > 0) && d.status !== 'cancelled' && (
                    <Button variant="outline" onClick={() => runAction(d.id, 'retry_failed')} disabled={Boolean(actionBusy)} className="h-9 rounded-xl text-xs font-bold">
                      <RotateCcw className="me-1.5 h-4 w-4" /> {isRtl ? 'أعد إرسال اللي فشل' : 'Retry failed'}
                    </Button>
                  )}
                  {d.status === 'paused' && (
                    <Button variant="outline" onClick={() => runAction(d.id, 'resume')} disabled={Boolean(actionBusy)} className="h-9 rounded-xl text-xs font-bold text-emerald-700">
                      <Play className="me-1.5 h-4 w-4" /> {isRtl ? 'كمّل' : 'Resume'}
                    </Button>
                  )}
                </div>
                <Button variant="ghost" onClick={() => setDetail(null)} className="h-9 rounded-xl text-xs font-bold">{isRtl ? 'قفل' : 'Close'}</Button>
              </ModalFooter>
            </>
          )
        }}
      </LatchedModal>
    </div>
  )
}
