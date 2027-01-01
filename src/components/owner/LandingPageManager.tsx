'use client'

import React, { useState, useEffect, useRef, useMemo } from 'react'
import {
  Save,
  Plus,
  Trash2,
  Orbit,
  Maximize2,
  Minimize2,
  Copy,
  RotateCcw,
  Palette,
  Monitor,
  Smartphone,
  Tablet,
  Undo2,
  Sparkles,
  X,
  Eye,
  EyeOff,
  RefreshCw,
  ArrowUpRight,
  LoaderCircle,
  CheckCircle2,
  ExternalLink,
  Star,
  Check,
  MessageSquare,
  Layers,
  ArrowUp,
  ArrowDown,
  Layout,
  HelpCircle,
  DollarSign,
  Rocket,
  Image as ImageIcon,
  AlertTriangle,
  Lightbulb,
  FileText,
  Clock,
  Phone,
  Tag,
  Building2,
  Users,
  TrendingUp,
  Award,
  Activity,
  Calendar,
  ShieldCheck,
  Database,
  Edit3,
  Archive,
  MessageCircle,
  ThumbsUp,
  XCircle,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { defaultSupportHours, formatSupportHours, supportDays, type SupportHours } from '@/lib/support-hours'
import { MediaUploader } from '@/components/common/MediaUploader'
import { useLanguage } from '@/context/LanguageContext'
import {
  DEFAULT_LANDING_CONFIG,
  DEFAULT_SECTION_ORDER,
  type LandingPageConfig,
  type ScreenshotItem,
  type FeatureItem,
  type StepItem,
  type PricingPlanItem,
  type FaqItem,
  type FeedbackItem,
  type ClientItem,
  type ContactItem,
  type StatItem,
  type LandingInquiryItem,
  type TrialRequestItem,
  type OrbitCardItem,
  DEFAULT_ORBIT_CARDS,
  getSenderWhatsAppUrl,
  normalizePhoneNumber,
} from '@/lib/landing-config'
import { db } from '@/lib/firebase'
import { collection, getDocs } from 'firebase/firestore'
import {
  getLandingPageConfig,
  saveLandingPageConfig,
  getFreeTrialRequests,
  getLandingInquiries,
  updateLandingInquiry,
  deleteLandingInquiry,
  getClientFeedback,
  approveClientFeedback,
  deleteClientFeedback,
  updateClientFeedback,
} from '@/lib/landing-service'
import { toast } from 'sonner'
import { LandingPageTabsBar } from './LandingPageTabsBar'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { Modal } from '@/components/ui/modal'
import '@/components/landing/landing.css'

const STAT_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  Building2,
  Users,
  TrendingUp,
  Award,
  Activity,
  Calendar,
  ShieldCheck,
  Clock,
  Sparkles,
  Database,
}

const sectionLabels: Record<string, string> = {
  navbar: 'القائمة الرئيسية والتنقل (Navbar)',
  hero: 'القسم الرئيسي (Hero)',
  stats: 'الإحصائيات والأرقام (Stats)',
  features: 'مميزات المنصة (Features)',
  gallery: 'معرض واجهات وصور النظام (Gallery Carousel)',
  steps: 'خطوات بدء الاستخدام (How It Works)',
  guarantees: 'الضمانات: النت والبيانات والتدريب (Guarantees)',
  testimonials: 'آراء الأطباء والعملاء (Testimonials)',
  partners: 'شعارات العيادات المتعاونة (Clients & Logos)',
  pricing: 'الباقات والأسعار (Pricing)',
  faq: 'الأسئلة الشائعة (FAQ Accordion)',
  contact: 'نموذج الاقتراحات والشكاوى والاستفسارات (Contact Form)',
  cta: 'دعوة التجربة والاشتراك (CTA Banner)',
  footer: 'الفوتر وحقوق النشر (Footer)',
}

const sectionLabelsEn: Record<string, string> = {
  navbar: 'Navigation bar',
  hero: 'Hero section',
  stats: 'Statistics',
  features: 'Platform features',
  gallery: 'System screenshots gallery',
  steps: 'How it works',
  guarantees: 'Guarantees: internet, data & training',
  testimonials: 'Doctor & client testimonials',
  partners: 'Partner clinic logos',
  pricing: 'Plans & pricing',
  faq: 'Frequently asked questions',
  contact: 'Suggestions, complaints & inquiries form',
  cta: 'Trial & subscription banner',
  footer: 'Footer & copyright',
}

const sectionVisibilityKeys: Record<string, keyof LandingPageConfig['visibility']> = {
  navbar: 'showNavbar',
  hero: 'showHero',
  stats: 'showStats',
  features: 'showFeatures',
  gallery: 'showScreenshots',
  steps: 'showSteps',
  guarantees: 'showGuarantees',
  testimonials: 'showFeedback',
  partners: 'showClients',
  pricing: 'showPricing',
  faq: 'showFaq',
  contact: 'showContactForm',
  cta: 'showTrialBanner',
  footer: 'showFooter',
}

function LivePreview({
  config,
  initialDevice = 'desktop',
  onSelectSection,
  isDirty = false,
}: {
  config: LandingPageConfig
  initialDevice?: 'desktop' | 'tablet' | 'mobile'
  onSelectSection?: (sectionId: string) => void
  isDirty?: boolean
}) {
  const { isRtl } = useLanguage()
  const frame = useRef<HTMLIFrameElement>(null)
  const fullscreenFrame = useRef<HTMLIFrameElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [device, setDevice] = useState<'desktop' | 'tablet' | 'mobile'>(initialDevice)
  const [width, setWidth] = useState(700)
  const [isFullscreen, setIsFullscreen] = useState(false)

  const target = device === 'desktop' ? 1280 : device === 'tablet' ? 768 : 390
  const previewHeight = device === 'desktop' ? 850 : device === 'tablet' ? 850 : 720
  const scale = Math.min(1, width / target)

  const send = () => {
    frame.current?.contentWindow?.postMessage(
      { type: 'landing-draft', config },
      location.origin
    )
    fullscreenFrame.current?.contentWindow?.postMessage(
      { type: 'landing-draft', config },
      location.origin
    )
  }

  useEffect(() => {
    if (box.current?.clientWidth) {
      setWidth(box.current.clientWidth)
    }
    const observer = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width
      if (w && w > 0) setWidth(w)
    })
    if (box.current) observer.observe(box.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    send()
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== location.origin) return
      if (event.data?.type === 'landing-preview-ready') {
        send()
      } else if (event.data?.type === 'section-selected' && event.data?.sectionId) {
        onSelectSection?.(event.data.sectionId)
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [config, onSelectSection])

  return (
    <section className="space-y-4 rounded-3xl border border-sky-100 dark:border-slate-800 bg-white dark:bg-[#081526] p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-black text-slate-900 dark:text-white">
            {isRtl ? 'معاينة حية وتفاعلية' : 'Live interactive preview'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isRtl ? 'شاهد كيف ستظهر الواجهة للزوار على الكمبيوتر والموبايل قبل النشر' : 'See how visitors will see the page on desktop and mobile before publishing'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
            <button
              type="button"
              onClick={() => setDevice('desktop')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                device === 'desktop'
                  ? 'bg-white dark:bg-slate-700 text-sky-600 dark:text-sky-400 shadow-xs'
                  : 'text-slate-500'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>{isRtl ? 'كمبيوتر' : 'Desktop'}</span>
            </button>
            <button
              type="button"
              onClick={() => setDevice('tablet')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                device === 'tablet'
                  ? 'bg-white dark:bg-slate-700 text-sky-600 dark:text-sky-400 shadow-xs'
                  : 'text-slate-500'
              }`}
            >
              <Tablet className="w-3.5 h-3.5" />
              <span>{isRtl ? 'تابلت' : 'Tablet'}</span>
            </button>
            <button
              type="button"
              onClick={() => setDevice('mobile')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
                device === 'mobile'
                  ? 'bg-white dark:bg-slate-700 text-sky-600 dark:text-sky-400 shadow-xs'
                  : 'text-slate-500'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>{isRtl ? 'موبايل' : 'Mobile'}</span>
            </button>
          </div>

          {isDirty ? (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[0.6875rem] font-bold">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
              <span>{isRtl ? 'مسودة غير محفوظة' : 'Unsaved draft'}</span>
            </span>
          ) : (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[0.6875rem] font-bold">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              <span>{isRtl ? 'منشور ومحدث' : 'Published & up to date'}</span>
            </span>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsFullscreen(true)}
            title={(isRtl ? 'معاينة في وضع ملء الشاشة' : 'Full-screen preview')}
            className="flex items-center gap-1 text-xs"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>{isRtl ? 'ملء الشاشة' : 'Full screen'}</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => window.open('/landing-preview', '_blank')}
            title={(isRtl ? 'فتح المعاينة في نافذة جديدة' : 'Open preview in a new window')}
            className="flex items-center gap-1 text-xs"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>{isRtl ? 'نافذة جديدة' : 'New window'}</span>
          </Button>
        </div>
      </div>

      <div ref={box} className="w-full min-w-0 overflow-hidden">
        <div
          dir="ltr"
          className="relative mx-auto overflow-hidden rounded-2xl border-2 border-slate-200 dark:border-slate-700 bg-background shadow-md transition-all duration-200"
          style={{ width: target * scale, height: previewHeight * scale }}
        >
          <iframe
            ref={frame}
            src="/landing-preview"
            title={(isRtl ? 'بروفة الواجهة الرئيسية' : 'Home page preview')}
            onLoad={send}
            className="border-0 bg-background"
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: target,
              height: previewHeight,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
              display: 'block',
            }}
          />
        </div>
      </div>

      {/* Fullscreen Modal Preview Overlay */}
      <Modal open={isFullscreen} onClose={() => setIsFullscreen(false)} size="full" mobile="fullscreen" edge={false} showClose={false} aria-label={isRtl ? 'معاينة بملء الشاشة' : 'Full-screen preview'} className="dark border-white/10 bg-slate-950 p-4 text-white sm:p-6">
          <div className="flex items-center justify-between pb-4 border-b border-white/10 text-white">
            <div className="flex items-center gap-3">
              <h3 className="text-sm font-black flex items-center gap-2">
                <Monitor className="w-4 h-4 text-sky-400" />
                <span>{isRtl ? 'معاينة حية بملء الشاشة' : 'Full-screen live preview'}</span>
              </h3>
              {isDirty ? (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[0.6875rem] font-bold">
                  {isRtl ? 'مسودة لحظية' : 'Live draft'}
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[0.6875rem] font-bold">
                  {isRtl ? 'منشور' : 'Published'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3">
              <div className="flex rounded-xl bg-slate-900 border border-white/10 p-1">
                <button
                  type="button"
                  onClick={() => setDevice('desktop')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                    device === 'desktop' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>{isRtl ? 'كمبيوتر' : 'Desktop'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDevice('tablet')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                    device === 'tablet' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Tablet className="w-3.5 h-3.5" />
                  <span>{isRtl ? 'تابلت' : 'Tablet'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDevice('mobile')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                    device === 'mobile' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>{isRtl ? 'موبايل' : 'Mobile'}</span>
                </button>
              </div>

              <Button
                variant="destructive"
                size="sm"
                onClick={() => setIsFullscreen(false)}
                className="flex items-center gap-1 font-bold text-xs"
              >
                <Minimize2 className="h-3.5 w-3.5" />
                <span>{isRtl ? 'إغلاق ملء الشاشة' : 'Exit full screen'}</span>
              </Button>
            </div>
          </div>

          <div className="flex-1 w-full flex items-center justify-center p-4 overflow-auto">
            <div
              dir="ltr"
              className="relative overflow-hidden rounded-2xl border-2 border-slate-700 bg-background shadow-2xl transition-all duration-200"
              style={{
                width: device === 'desktop' ? '100%' : device === 'tablet' ? 768 : 390,
                maxWidth: '100%',
                height: '100%',
                maxHeight: '90vh',
              }}
            >
              <iframe
                ref={fullscreenFrame}
                src="/landing-preview"
                title={(isRtl ? 'معاينة ملء الشاشة' : 'Full-screen preview')}
                onLoad={send}
                className="w-full h-full border-0 bg-background"
              />
            </div>
          </div>
        </Modal>
    </section>
  )
}

const cmsTabs = [
  ['order', 'ترتيب الأقسام والظهور', Layout],
  ['theme', 'المظهر العام والحركة', Sparkles],
  ['hero', 'القسم الرئيسي Hero', Monitor],
  ['orbit', 'المشهد التفاعلي 3D Orbit', Orbit],
  ['gallery', 'معرض صور النظام', ImageIcon],
  ['features', 'مميزات المنصة', Layers],
  ['steps', 'خطوات الاستخدام', Rocket],
  ['pricing', 'الباقات والأسعار', DollarSign],
  ['faq', 'الأسئلة الشائعة', HelpCircle],
  ['inbox', 'صندوق الشكاوى والاقتراحات', MessageSquare],
  ['testimonials', 'الآراء والعملاء', Star],
  ['stats', 'الإحصائيات والأرقام', TrendingUp],
  ['contacts', 'التواصل والفوتر', Phone],
  ['trials', 'طلبات التجربة', FileText],
] as const

type CmsTab = (typeof cmsTabs)[number][0]

export function LandingPageManager() {
  const { isRtl } = useLanguage()
  const [config, setConfig] = useState<LandingPageConfig>(structuredClone(DEFAULT_LANDING_CONFIG))
  const [savedJson, setSavedJson] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [activeTab, setActiveTab] = useState<CmsTab>('order')
  const [busy, setBusy] = useState(false)

  // Inquiries Inbox
  const [inquiries, setInquiries] = useState<LandingInquiryItem[]>([])
  const [inquiriesFilter, setInquiriesFilter] = useState<'all' | 'complaint' | 'suggestion' | 'inquiry' | 'archived' | 'trash'>('all')
  const [trials, setTrials] = useState<TrialRequestItem[]>([])

  // Doctor Reviews & Feedback Management
  const [clientFeedbacks, setClientFeedbacks] = useState<FeedbackItem[]>([])
  const [feedbackSubTab, setFeedbackSubTab] = useState<'pending' | 'published' | 'clients'>('pending')
  const [editingFeedbackId, setEditingFeedbackId] = useState<string | null>(null)
  const [editFbForm, setEditFbForm] = useState<Partial<FeedbackItem>>({})

  const isDirty = loaded && savedJson !== JSON.stringify(config)

  // Real-time draft persistence for WYSIWYG preview across tabs
  useEffect(() => {
    if (!loaded) return
    try {
      localStorage.setItem('yalla_landing_draft', JSON.stringify(config))
    } catch {}
  }, [config, loaded])

  const setConfigField = <K extends keyof LandingPageConfig>(key: K, value: LandingPageConfig[K]) => {
    setConfig((prev) => ({ ...prev, [key]: value }))
  }

  // Load configuration and data
  useEffect(() => {
    const load = async () => {
      try {
        const loadedCfg = await getLandingPageConfig()
        setConfig(loadedCfg)
        setSavedJson(JSON.stringify(loadedCfg))
      } catch (e) {
        console.warn('Using default landing config:', e)
      } finally {
        setLoaded(true)
      }

      try {
        const inqs = await getLandingInquiries()
        setInquiries(inqs || [])
      } catch (e) {}

      try {
        const trs = await getFreeTrialRequests()
        setTrials(trs || [])
      } catch (e) {}

      try {
        const fbs = await getClientFeedback()
        setClientFeedbacks(fbs || [])
      } catch (e) {
        console.warn('Error fetching client feedback:', e)
      }
    }
    load()
  }, [])

  const hours = config.supportHours ?? defaultSupportHours
  const changeHours = (patch: Partial<SupportHours>) => {
    setConfig(prev => ({ ...prev, supportHours: { ...(prev.supportHours ?? defaultSupportHours), ...patch } }))
  }

  const handleSaveAndPublish = async () => {
    if (!hours.allDay && (!hours.start || !hours.end || hours.start === hours.end)) {
      toast.error(isRtl ? 'حدد وقتين مختلفين للدعم الفني أو اختر 24 ساعة' : 'Choose different support times or select 24 hours')
      return
    }
    setBusy(true)
    try {
      await saveLandingPageConfig(config)
      setSavedJson(JSON.stringify(config))
      toast.success((isRtl ? 'تم نشر وتحديث الصفحة الرئيسية بنجاح! 🚀' : 'Home page published and updated! 🚀'))
    } catch (err: any) {
      console.error('Save error:', err)
      toast.error(err?.message || (isRtl ? 'حدث خطأ أثناء الحفظ' : 'An error occurred while saving'))
    } finally {
      setBusy(false)
    }
  }

  // Section Reordering Logic
  const moveSection = (index: number, direction: 'up' | 'down') => {
    const list = [...(config.sectionOrder || DEFAULT_SECTION_ORDER)]
    const targetIdx = direction === 'up' ? index - 1 : index + 1
    if (targetIdx < 0 || targetIdx >= list.length) return
    const temp = list[index]
    list[index] = list[targetIdx]
    list[targetIdx] = temp
    setConfigField('sectionOrder', list)
  }

  const toggleSectionVisibility = (sectionKey: string, enabled: boolean) => {
    const visKey = sectionVisibilityKeys[sectionKey]
    if (!visKey) return
    setConfig((prev) => ({
      ...prev,
      visibility: {
        ...prev.visibility,
        [visKey]: enabled,
      },
    }))
  }

  // Pending Reviews
  const pendingFeedbacks = useMemo(() => {
    return clientFeedbacks.filter((f) => !f.approved)
  }, [clientFeedbacks])
  const pendingFeedbackCount = pendingFeedbacks.length

  // Unread inquiries count (active, non-archived, non-deleted)
  const newInquiriesCount = inquiries.filter((i) => i.status === 'new' && !i.isArchived && !i.isDeleted).length
  const newTrialsCount = trials.filter((t) => t.status === 'new').length

  const filteredInquiries = useMemo(() => {
    return inquiries.filter((i) => {
      if (inquiriesFilter === 'trash') return Boolean(i.isDeleted)
      if (i.isDeleted) return false

      if (inquiriesFilter === 'archived') return Boolean(i.isArchived)
      if (i.isArchived) return false

      if (inquiriesFilter === 'all') return true
      return i.type === inquiriesFilter
    })
  }, [inquiries, inquiriesFilter])

  const handleInquiryStatusChange = async (id: string, newStatus: string) => {
    try {
      await updateLandingInquiry(id, { status: newStatus })
      setInquiries((prev) =>
        prev.map((i) => (i.id === id ? { ...i, status: newStatus as any } : i))
      )
      toast.success((isRtl ? 'تم تحديث حالة الرسالة' : 'Message status updated'))
    } catch (e) {
      toast.error((isRtl ? 'تعذر تحديث الحالة' : 'Could not update the status'))
    }
  }

  const handleInquiryNotesChange = async (id: string, notes: string) => {
    try {
      await updateLandingInquiry(id, { internalNotes: notes })
      setInquiries((prev) =>
        prev.map((i) => (i.id === id ? { ...i, internalNotes: notes } : i))
      )
    } catch (e) {}
  }

  const handleArchiveInquiry = async (id: string, isArchived: boolean) => {
    try {
      await updateLandingInquiry(id, {
        isArchived,
        archivedAt: isArchived ? new Date().toISOString() : null,
      })
      setInquiries((prev) =>
        prev.map((i) =>
          i.id === id
            ? {
                ...i,
                isArchived,
                archivedAt: isArchived ? new Date().toISOString() : null,
              }
            : i
        )
      )
      toast.success(isArchived ? (isRtl ? 'تمت أرشفة الرسالة بنجاح' : 'Message archived') : (isRtl ? 'تم إلغاء الأرشفة واستعادة الرسالة' : 'Message unarchived and restored'))
    } catch (e) {
      toast.error((isRtl ? 'تعذر تحديث حالة الأرشفة' : 'Could not update the archive status'))
    }
  }

  const handleDeleteInquiry = async (id: string) => {
    if (!(await confirmDialog({ title: (isRtl ? 'هل تريد نقل هذه الرسالة إلى سلة المهملات؟' : 'Move this message to the trash?'), tone: 'danger', confirmLabel: isRtl ? 'أيوه، كمّل' : 'Yes, continue' }))) return
    try {
      await updateLandingInquiry(id, {
        isDeleted: true,
        deletedAt: new Date().toISOString(),
      })
      setInquiries((prev) =>
        prev.map((i) =>
          i.id === id
            ? {
                ...i,
                isDeleted: true,
                deletedAt: new Date().toISOString(),
              }
            : i
        )
      )
      toast.success((isRtl ? 'تم نقل الرسالة إلى سلة المهملات' : 'Message moved to the trash'))
    } catch (e) {
      toast.error((isRtl ? 'تعذر نقل الرسالة إلى سلة المهملات' : 'Could not move the message to the trash'))
    }
  }

  const handleRestoreInquiry = async (id: string) => {
    try {
      await updateLandingInquiry(id, {
        isDeleted: false,
        deletedAt: null,
      })
      setInquiries((prev) =>
        prev.map((i) =>
          i.id === id
            ? {
                ...i,
                isDeleted: false,
                deletedAt: null,
              }
            : i
        )
      )
      toast.success((isRtl ? 'تمت استعادة الرسالة بنجاح' : 'Message restored'))
    } catch (e) {
      toast.error((isRtl ? 'تعذر استعادة الرسالة' : 'Could not restore the message'))
    }
  }

  const handlePermanentDeleteInquiry = async (id: string) => {
    if (!(await confirmDialog({ title: (isRtl ? 'تحذير: هل أنت متأكد من حذف هذه الرسالة نهائيًا؟ لن يمكنك استعادتها.' : 'Warning: permanently delete this message? You will not be able to restore it.'), tone: 'danger', confirmLabel: isRtl ? 'أيوه، كمّل' : 'Yes, continue' }))) return
    try {
      await deleteLandingInquiry(id)
      setInquiries((prev) => prev.filter((i) => i.id !== id))
      toast.success((isRtl ? 'تم حذف الرسالة نهائيًا' : 'Message permanently deleted'))
    } catch (e) {
      toast.error((isRtl ? 'تعذر حذف الرسالة' : 'Could not delete the message'))
    }
  }

  // Doctor Feedback Handlers
  const handleApproveFeedback = async (id: string) => {
    try {
      await approveClientFeedback(id, true)
      setClientFeedbacks((prev) =>
        prev.map((f) => (f.id === id ? { ...f, approved: true, visible: true } : f))
      )
      const target = clientFeedbacks.find((f) => f.id === id)
      if (target) {
        const approvedItem: FeedbackItem = {
          ...target,
          approved: true,
          visible: true,
        }
        const exists = config.feedbacks.some((f) => f.id === id)
        const updatedList = exists
          ? config.feedbacks.map((f) => (f.id === id ? approvedItem : f))
          : [...config.feedbacks, approvedItem]
        setConfigField('feedbacks', updatedList)
      }
      toast.success((isRtl ? 'تمت الموافقة على رأي الطبيب ونشره بنجاح! 🎉' : 'Doctor\'s review approved and published! 🎉'))
    } catch (e) {
      toast.error((isRtl ? 'تعذر اعتماد الرأي' : 'Could not approve the review'))
    }
  }

  const handleRejectFeedback = async (id: string) => {
    if (!(await confirmDialog({ title: (isRtl ? 'هل تريد بالتأكيد رفض وحذف هذا الرأي؟' : 'Reject and delete this review?'), tone: 'danger', confirmLabel: isRtl ? 'أيوه، كمّل' : 'Yes, continue' }))) return
    try {
      await deleteClientFeedback(id)
      setClientFeedbacks((prev) => prev.filter((f) => f.id !== id))
      setConfigField(
        'feedbacks',
        config.feedbacks.filter((f) => f.id !== id)
      )
      toast.success((isRtl ? 'تم حذف الرأي بنجاح' : 'Review deleted'))
    } catch (e) {
      toast.error((isRtl ? 'تعذر حذف الرأي' : 'Could not delete the review'))
    }
  }

  const handleSaveFeedbackEdits = async (id: string) => {
    try {
      await updateClientFeedback(id, editFbForm)
      setClientFeedbacks((prev) =>
        prev.map((f) => (f.id === id ? { ...f, ...editFbForm } : f))
      )
      setConfigField(
        'feedbacks',
        config.feedbacks.map((f) => (f.id === id ? { ...f, ...editFbForm } : f))
      )
      setEditingFeedbackId(null)
      setEditFbForm({})
      toast.success((isRtl ? 'تم حفظ التعديلات بنجاح' : 'Changes saved'))
    } catch (e) {
      toast.error((isRtl ? 'تعذر حفظ التعديلات' : 'Could not save changes'))
    }
  }

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-6 w-full min-w-0 max-w-full overflow-x-clip">
      {/* Top Header & Save/Publish Toolbar */}
      <div className="sticky top-0 z-10 flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-sm backdrop-blur dark:border-white/10 dark:bg-[#081526]/95 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300">
          <span className={`size-2 rounded-full ${isDirty ? 'bg-amber-500' : 'bg-emerald-500'}`} />
          {isDirty
            ? (isRtl ? 'في تعديلات لسه متنشرتش على الموقع' : 'You have changes that are not published yet')
            : (isRtl ? 'كل التعديلات منشورة على الموقع' : 'Everything is published on the website')}
        </p>

        <div className="flex items-center gap-2">
          {isDirty && (
            <button
              type="button"
              onClick={async () => {
                if ((await confirmDialog({ title: (isRtl ? 'هل أنت متأكد من التراجع عن جميع التعديلات غير المنشورة؟' : 'Discard all unpublished changes?'), tone: 'danger', confirmLabel: isRtl ? 'أيوه، كمّل' : 'Yes, continue' }))) {
                  setConfig(JSON.parse(savedJson))
                }
              }}
              className="px-4 py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-xs hover:bg-slate-200 transition-colors cursor-pointer"
            >
              {isRtl ? 'تراجع' : 'Undo'}
            </button>
          )}

          <Button
            type="button"
            disabled={busy}
            onClick={handleSaveAndPublish}
            className="px-6 py-2.5 rounded-2xl bg-[#087CF4] hover:bg-[#0769D1] text-white font-black text-xs shadow-md hover:opacity-95 transition-all cursor-pointer flex items-center gap-2"
          >
            {busy ? (
              <>
                <LoaderCircle className="w-4 h-4 animate-spin" />
                <span>{isRtl ? 'جاري النشر...' : 'Publishing...'}</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>{isRtl ? 'حفظ ونشر التعديلات فوراً' : 'Save & publish now'}</span>
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Tabs Bar */}
      <LandingPageTabsBar
        tabs={cmsTabs}
        activeTab={activeTab}
        onTabChange={(id) => setActiveTab(id as CmsTab)}
        newInquiriesCount={newInquiriesCount}
        newTrialsCount={newTrialsCount}
        pendingFeedbackCount={pendingFeedbackCount}
        isRtl={isRtl}
      />

      {/* Main CMS Layout (Form on right/left + Live Preview below/side) */}
      <div className="space-y-6 w-full min-w-0 max-w-full">

        {/* TAB 1: SECTIONS ORDER AND VISIBILITY */}
        {activeTab === 'order' && (
          <section className="p-6 rounded-3xl bg-white dark:bg-[#081526] border border-sky-100 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  {isRtl ? 'ترتيب وإظهار أقسام الصفحة الرئيسية (13 قسماً)' : 'Order and visibility of home page sections (13 sections)'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isRtl ? 'استخدم الأسهم لإعادة ترتيب الأقسام، والمفاتيح لإظهار أو إخفاء أي قسم. القسم المخفي لا يترك أي فراغ ويختفي من القائمة تلقائياً.' : 'Use the arrows to reorder sections and the switches to show or hide them. A hidden section leaves no gap and is removed from the menu automatically.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfigField('sectionOrder', DEFAULT_SECTION_ORDER)}
                className="text-xs font-bold text-sky-600 hover:underline cursor-pointer"
              >
                {isRtl ? 'استعادة الترتيب الافتراضي' : 'Restore default order'}
              </button>
            </div>

            <div className="space-y-2 pt-2">
              {(config.sectionOrder || DEFAULT_SECTION_ORDER).map((secKey, idx) => {
                const label = (isRtl ? sectionLabels[secKey] : sectionLabelsEn[secKey]) || secKey
                const visKey = sectionVisibilityKeys[secKey]
                const isEnabled = visKey ? Boolean(config.visibility[visKey]) : true

                return (
                  <div
                    key={secKey}
                    className={`p-4 rounded-2xl border transition-all flex items-center justify-between gap-4 ${
                      isEnabled
                        ? 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                        : 'bg-slate-100/50 dark:bg-slate-900/40 border-dashed border-slate-200 dark:border-slate-800 opacity-60'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-6 h-6 rounded-lg bg-sky-100 dark:bg-sky-950 text-sky-600 dark:text-sky-400 font-mono font-bold text-xs flex items-center justify-center">
                        {idx + 1}
                      </span>
                      <span className="font-bold text-sm text-slate-900 dark:text-white">
                        {label}
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      {/* Up/Down reordering buttons */}
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveSection(idx, 'up')}
                          className="w-8 h-8 rounded-lg bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-sky-50 disabled:opacity-30 cursor-pointer"
                          title={(isRtl ? 'تحريك لأعلى' : 'Move up')}
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === (config.sectionOrder || DEFAULT_SECTION_ORDER).length - 1}
                          onClick={() => moveSection(idx, 'down')}
                          className="w-8 h-8 rounded-lg bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-sky-50 disabled:opacity-30 cursor-pointer"
                          title={(isRtl ? 'تحريك لأسفل' : 'Move down')}
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Visibility Switch */}
                      {visKey && (
                        <div className="flex items-center gap-2 pr-2 border-r border-slate-200 dark:border-slate-700">
                          <Switch
                            checked={isEnabled}
                            onCheckedChange={(checked) => toggleSectionVisibility(secKey, checked)}
                          />
                          <span className="text-xs font-bold text-slate-500">
                            {isEnabled ? (isRtl ? 'ظاهر' : 'Visible') : (isRtl ? 'مخفي' : 'Hidden')}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* TAB: THEME & 3D MOTION SETTINGS */}
        {activeTab === 'theme' && (
          <section className="p-6 rounded-3xl bg-white dark:bg-[#081526] border border-sky-100 dark:border-slate-800 shadow-sm space-y-6">
            <div>
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                {isRtl ? 'إعدادات المظهر والحركة والتأثيرات ثلاثية الأبعاد (3D & Motion)' : 'Appearance, motion and 3D effects'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isRtl ? 'تحكم كامل في حركات الخلفية وتأثير التفاعل ثلاثي الأبعاد 3D Tilt وسرعة الانتقالات' : 'Full control over background motion, the 3D tilt effect and transition speed'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {/* Motion Level */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                  {isRtl ? 'مستوى الحركة العامة (Motion Level)' : 'Motion level'}
                </label>
                <select
                  value={config.themeSettings?.motionLevel || 'subtle'}
                  onChange={(e) => {
                    const val = e.target.value as 'none' | 'subtle' | 'advanced'
                    setConfig((prev) => ({
                      ...prev,
                      themeSettings: { ...prev.themeSettings, motionLevel: val },
                    }))
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                >
                  <option value="none">{isRtl ? 'بدون حركة (none) — أقصى ثبات وأداء' : 'No motion (none) — maximum stability and performance'}</option>
                  <option value="subtle">{isRtl ? 'حركة هادئة وانسيابية (subtle) — الافتراضي المتوازن' : 'Calm, smooth motion (subtle) — balanced default'}</option>
                  <option value="advanced">{isRtl ? 'حركة متقدمة وتفاعل أعمق (advanced)' : 'Advanced motion and deeper interaction (advanced)'}</option>
                </select>
                <p className="text-[0.6875rem] text-slate-400">
                  {isRtl ? 'يراعي النظام تلقائيًا تفضيلات المستخدم (prefers-reduced-motion) ويخفض التأثيرات على الموبايل.' : 'The system respects the user preference (prefers-reduced-motion) and reduces effects on mobile automatically.'}
                </p>
              </div>

              {/* Primary Brand Color Preset */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                  {isRtl ? 'لون الهوية الرئيسي (Primary Accent)' : 'Primary accent color'}
                </label>
                <select
                  value={config.themeSettings?.primaryColorPreset || 'blue'}
                  onChange={(e) => {
                    const val = e.target.value as any
                    setConfig((prev) => ({
                      ...prev,
                      themeSettings: { ...prev.themeSettings, primaryColorPreset: val },
                    }))
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                >
                  <option value="blue">{isRtl ? 'أزرق يلا كلينيك الرسمي (#0066dc)' : 'Official Yalla Clinic blue (#0066dc)'}</option>
                  <option value="cyan">{isRtl ? 'سيان سماوي (Cyan)' : 'Sky cyan'}</option>
                  <option value="indigo">{isRtl ? 'نيلي طبي (Indigo)' : 'Medical indigo'}</option>
                  <option value="teal">{isRtl ? 'تيل صحي (Teal)' : 'Healthy teal'}</option>
                  <option value="emerald">{isRtl ? 'زمردي (Emerald)' : 'Emerald'}</option>
                </select>
              </div>

              {/* Custom Primary Color & Custom Glow Color */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                  {isRtl ? 'تخصيص الألوان بدقة (Custom Hex Color Tokens)' : 'Custom hex color tokens'}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <span className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'اللون الأساسي المخصص' : 'Custom primary color'}</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={config.themeSettings?.customPrimaryColor || '#0066dc'}
                        onChange={(e) => {
                          setConfig((prev) => ({
                            ...prev,
                            themeSettings: { ...prev.themeSettings, customPrimaryColor: e.target.value },
                          }))
                        }}
                        className="w-7 h-7 rounded-lg cursor-pointer border-0 p-0"
                      />
                      <input
                        type="text"
                        dir="ltr"
                        placeholder="#0066dc"
                        value={config.themeSettings?.customPrimaryColor || ''}
                        onChange={(e) => {
                          setConfig((prev) => ({
                            ...prev,
                            themeSettings: { ...prev.themeSettings, customPrimaryColor: e.target.value },
                          }))
                        }}
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border text-xs font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <span className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'لون التوهج والإضاءة' : 'Glow color'}</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={config.themeSettings?.customGlowColor || '#38bdf8'}
                        onChange={(e) => {
                          setConfig((prev) => ({
                            ...prev,
                            themeSettings: { ...prev.themeSettings, customGlowColor: e.target.value },
                          }))
                        }}
                        className="w-7 h-7 rounded-lg cursor-pointer border-0 p-0"
                      />
                      <input
                        type="text"
                        dir="ltr"
                        placeholder="#38bdf8"
                        value={config.themeSettings?.customGlowColor || ''}
                        onChange={(e) => {
                          setConfig((prev) => ({
                            ...prev,
                            themeSettings: { ...prev.themeSettings, customGlowColor: e.target.value },
                          }))
                        }}
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* 3D Orbit Rotation Speed */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                  {isRtl ? 'سرعة دوران المشهد التفاعلي (Orbit Rotation Speed)' : 'Orbit rotation speed'}
                </label>
                <select
                  value={config.themeSettings?.orbitRotationSpeed || 'normal'}
                  onChange={(e) => {
                    const val = e.target.value as any
                    setConfig((prev) => ({
                      ...prev,
                      themeSettings: { ...prev.themeSettings, orbitRotationSpeed: val },
                    }))
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                >
                  <option value="slow">{isRtl ? 'دوران بطيء وهادئ (10 ثوانٍ)' : 'Slow, calm rotation (10 seconds)'}</option>
                  <option value="normal">{isRtl ? 'دوران متوازن طبيعي (6 ثوانٍ) — الافتراضي' : 'Balanced rotation (6 seconds) — default'}</option>
                  <option value="fast">{isRtl ? 'دوران سريع وتفاعلي (4 ثوانٍ)' : 'Fast rotation (4 seconds)'}</option>
                </select>
              </div>

              {/* Card Glow Intensity */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                  {isRtl ? 'شدة توهج البطاقات (Card Glow Intensity)' : 'Card glow intensity'}
                </label>
                <select
                  value={config.themeSettings?.cardGlowIntensity || 'medium'}
                  onChange={(e) => {
                    const val = e.target.value as any
                    setConfig((prev) => ({
                      ...prev,
                      themeSettings: { ...prev.themeSettings, cardGlowIntensity: val },
                    }))
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                >
                  <option value="subtle">{isRtl ? 'توهج خافت وناعم (Subtle)' : 'Soft glow (Subtle)'}</option>
                  <option value="medium">{isRtl ? 'توهج متوازن وأنيق (Medium)' : 'Balanced glow (Medium)'}</option>
                  <option value="intense">{isRtl ? 'توهج نيون بارز وعميق (Intense)' : 'Strong neon glow (Intense)'}</option>
                </select>
              </div>

              {/* 3D Tilt Toggle */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {isRtl ? 'تفعيل التفاعل ثلاثي الأبعاد مع الماوس (3D Tilt)' : 'Enable 3D mouse tilt'}
                  </h4>
                  <p className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                    {isRtl ? 'انحناء البطاقات وشاشات النظام بزاوية 3D وإضاءة لمعان ديناميكية عند تحريك المؤشر' : 'Cards and screenshots tilt in 3D with dynamic shine as the pointer moves'}
                  </p>
                </div>
                <Switch
                  checked={config.themeSettings?.enable3DTilt !== false}
                  onCheckedChange={(checked) => {
                    setConfig((prev) => ({
                      ...prev,
                      themeSettings: { ...prev.themeSettings, enable3DTilt: checked },
                    }))
                  }}
                />
              </div>

              {/* Animated Background Mesh Toggle */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {isRtl ? 'تفعيل حركة الخلفية المتدرجة (Animated Background)' : 'Enable animated gradient background'}
                  </h4>
                  <p className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                    {isRtl ? 'طبقات إضاءة ناعمة بألوان الأزرق والسيان والشبكة الهندسية تتحرك في الخلفية' : 'Soft blue and cyan light layers and a geometric grid move in the background'}
                  </p>
                </div>
                <Switch
                  checked={config.themeSettings?.enableBackgroundAnimation !== false}
                  onCheckedChange={(checked) => {
                    setConfig((prev) => ({
                      ...prev,
                      themeSettings: { ...prev.themeSettings, enableBackgroundAnimation: checked },
                    }))
                  }}
                />
              </div>

              {/* 3D Hero Scene Toggle */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {isRtl ? 'تشغيل المشهد ثلاثي الأبعاد 3D (Clinic Pillars 3D Scene)' : 'Enable the 3D scene (Clinic Pillars)'}
                  </h4>
                  <p className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                    {isRtl ? 'عرض مجسم 3D متفاعل في الواجهة يعبر عن اتصال وظائف العيادة الخمس ومسارات التدفق' : 'An interactive 3D model showing how the five clinic functions and workflows connect'}
                  </p>
                </div>
                <Switch
                  checked={config.themeSettings?.enableHero3D !== false}
                  onCheckedChange={(checked) => {
                    setConfig((prev) => ({
                      ...prev,
                      themeSettings: { ...prev.themeSettings, enableHero3D: checked },
                    }))
                  }}
                />
              </div>

              {/* Card Depth & Edge Glow Toggle */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {isRtl ? 'تأثيرات توهج البطاقات والعمق (Card Glow & Depth)' : 'Card glow & depth effects'}
                  </h4>
                  <p className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                    {isRtl ? 'إضاءة حواف البطاقات وانعكاسات زجاجية ناعمة عند تحريك المؤشر' : 'Card edge lighting and soft glass reflections as the pointer moves'}
                  </p>
                </div>
                <Switch
                  checked={config.themeSettings?.enableCardGlow !== false}
                  onCheckedChange={(checked) => {
                    setConfig((prev) => ({
                      ...prev,
                      themeSettings: { ...prev.themeSettings, enableCardGlow: checked },
                    }))
                  }}
                />
              </div>

              {/* Motion Speed Preset */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                  {isRtl ? 'سرعة الحركة والتنقل (Motion Speed)' : 'Motion speed'}
                </label>
                <select
                  value={config.themeSettings?.motionSpeed || 'normal'}
                  onChange={(e) => {
                    const val = e.target.value as 'slow' | 'normal' | 'fast'
                    setConfig((prev) => ({
                      ...prev,
                      themeSettings: { ...prev.themeSettings, motionSpeed: val },
                    }))
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                >
                  <option value="slow">{isRtl ? 'هادئ وبطيء (Slow) — استرخاء وراحة بصرية' : 'Slow — relaxed and easy on the eyes'}</option>
                  <option value="normal">{isRtl ? 'متوازن وطبيعي (Normal) — الافتراضي الموصى به' : 'Normal — recommended default'}</option>
                  <option value="fast">{isRtl ? 'سريع وحيوي (Fast) — استجابة فورية' : 'Fast — instant response'}</option>
                </select>
              </div>

              {/* Mobile Motion Optimization */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {isRtl ? 'تفعيل الحركة على أجهزة الموبايل' : 'Enable motion on mobile devices'}
                  </h4>
                  <p className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                    {isRtl ? 'تشغيل تأثيرات الحركة المتوازنة لشاشات الهواتف والتابلت مع ترشيد البطارية' : 'Run balanced motion effects on phones and tablets while saving battery'}
                  </p>
                </div>
                <Switch
                  checked={config.themeSettings?.enableMobileMotion !== false}
                  onCheckedChange={(checked) => {
                    setConfig((prev) => ({
                      ...prev,
                      themeSettings: { ...prev.themeSettings, enableMobileMotion: checked },
                    }))
                  }}
                />
              </div>

              {/* Section Entrance Motion */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {isRtl ? 'حركة الظهور التتابعي للأقسام (Section Scroll-Reveal)' : 'Section scroll-reveal'}
                  </h4>
                  <p className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                    {isRtl ? 'ظهور ناعم متتابع للبطاقات والعناصر أثناء تمرير الصفحة مع الحفاظ الدائم على وضوح المحتوى' : 'Cards and elements fade in one after another while scrolling, keeping content always readable'}
                  </p>
                </div>
                <Switch
                  checked={config.themeSettings?.enableSectionMotion !== false}
                  onCheckedChange={(checked) => {
                    setConfig((prev) => ({
                      ...prev,
                      themeSettings: { ...prev.themeSettings, enableSectionMotion: checked },
                    }))
                  }}
                />
              </div>
            </div>
          </section>
        )}

        {/* TAB 2: HERO SECTION */}
        {activeTab === 'hero' && (
          <section className="p-6 rounded-3xl bg-white dark:bg-[#081526] border border-sky-100 dark:border-slate-800 shadow-sm space-y-5">
            <div>
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                {isRtl ? 'محتوى وصورة القسم الرئيسي (Hero)' : 'Hero section content & image'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isRtl ? 'العنوان الرئيسي والوصف والصورة ونصوص الأزرار الموجهة للأطباء' : 'Main title, description, image and button text aimed at doctors'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {isRtl ? 'الشارة العلوية (Badge)' : 'Top badge'}
                </label>
                <input
                  type="text"
                  value={config.heroBadge}
                  onChange={(e) => setConfigField('heroBadge', e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {isRtl ? 'العنوان الأول' : 'First headline'}
                </label>
                <input
                  type="text"
                  value={config.heroTitle}
                  onChange={(e) => setConfigField('heroTitle', e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {isRtl ? 'الكلمة المميزة الملونة' : 'Highlighted colored word'}
                </label>
                <input
                  type="text"
                  value={config.heroHighlight}
                  onChange={(e) => setConfigField('heroHighlight', e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-sky-600 font-bold"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {isRtl ? 'الوصف التوضيحي للعيادات' : 'Description for clinics'}
                </label>
                <textarea
                  rows={3}
                  value={config.heroSubtitle}
                  onChange={(e) => setConfigField('heroSubtitle', e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs leading-relaxed"
                />
              </div>

              {/* Real System Image Upload from Device */}
              <div className="sm:col-span-2">
                <MediaUploader
                  label={(isRtl ? 'صورة شاشة النظام في واجهة الهيرو (رفع من الجهاز)' : 'Hero system screenshot (upload from device)')}
                  hint={isRtl ? 'اختر لقطة شاشة حقيقية لنظام العيادة من جهازك. يتم الرفع إلى التخزين السحابي وحفظ الرابط تلقائياً.' : 'Choose a real screenshot of the clinic system from your device. It is uploaded to cloud storage and the link is saved automatically.'}
                  value={config.heroImage || ''}
                  folder="hero"
                  maxSizeMB={2}
                  onChange={(url) => setConfigField('heroImage', url)}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {isRtl ? 'نص زر طلب التجربة الأساسي' : 'Primary trial request button text'}
                </label>
                <input
                  type="text"
                  value={config.trialButtonText}
                  onChange={(e) => setConfigField('trialButtonText', e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {isRtl ? 'نص زر جولة الصور الثانوي' : 'Secondary screenshot tour button text'}
                </label>
                <input
                  type="text"
                  value={config.galleryButtonText}
                  onChange={(e) => setConfigField('galleryButtonText', e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {isRtl ? 'مدة التجربة المجانية (أيام)' : 'Free trial length (days)'}
                </label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={config.trialDaysCount}
                  onChange={(e) => setConfigField('trialDaysCount', Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {isRtl ? 'رابط زر دخول العيادة' : 'Clinic login button link'}
                </label>
                <input
                  type="text"
                  value={config.loginUrl}
                  onChange={(e) => setConfigField('loginUrl', e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                  dir="ltr"
                />
              </div>
            </div>
          </section>
        )}

        {/* TAB: ORBIT 3D SCENE CMS */}
        {activeTab === 'orbit' && (
          <section className="p-6 rounded-3xl bg-white dark:bg-[#081526] border border-sky-100 dark:border-slate-800 shadow-sm space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Orbit className="w-5 h-5 text-sky-600" />
                  <span>{isRtl ? 'إدارة المشهد التفاعلي ثلاثي الأبعاد (Orbit 3D Scene Manager)' : 'Orbit 3D scene manager'}</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isRtl ? 'تحكم كامل في بطاقات المشهد الدوار في قسم Hero: العناوين، الأوصاف، الأيقونات، الألوان الأساسية ولون التوهج، والبطاقة النشطة افتراضياً.' : 'Full control over the rotating Hero scene cards: titles, descriptions, icons, base and glow colors, and the default active card.'}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    if ((await confirmDialog({ title: (isRtl ? 'هل أنت متأكد من استعادة بطاقات المشهد الافتراضية؟' : 'Restore the default scene cards?'), tone: 'warning', confirmLabel: isRtl ? 'تأكيد' : 'Confirm' }))) {
                      setConfigField('orbitCards', structuredClone(DEFAULT_ORBIT_CARDS))
                      toast.success((isRtl ? 'تمت استعادة بطاقات المشهد الافتراضية بنجاح' : 'Default scene cards restored'))
                    }
                  }}
                  className="text-xs font-bold"
                >
                  <RotateCcw className="w-3.5 h-3.5 ml-1" />
                  <span>{isRtl ? 'استعادة الافتراضي' : 'Restore defaults'}</span>
                </Button>

                <Button
                  type="button"
                  onClick={() => {
                    const newCard: OrbitCardItem = {
                      id: 'orbit_' + Date.now(),
                      title: 'بطاقة تفاعلية جديدة',
                      titleEn: 'New Orbit Card',
                      subtitle: 'الميزة السحابية',
                      subtitleEn: 'Cloud Feature',
                      description: 'وصف مختصر لأهمية الميزة في تسريع عمل العيادة وتنظيم العمل الطبي.',
                      descriptionEn: 'Brief description of the feature workflow.',
                      iconName: 'Sparkles',
                      cardColor: '#0284c7',
                      glowColor: '#38bdf8',
                      textColor: '#ffffff',
                      buttonText: 'استكشف الميزة',
                      buttonTextEn: 'Explore',
                      buttonLink: '#features',
                      visible: true,
                      isDefaultActive: false,
                      order: (config.orbitCards || []).length + 1,
                    }
                    setConfigField('orbitCards', [...(config.orbitCards || DEFAULT_ORBIT_CARDS), newCard])
                    toast.success((isRtl ? 'تمت إضافة بطاقة مدارية جديدة' : 'New orbit card added'))
                  }}
                  className="rounded-xl bg-sky-600 text-white font-bold text-xs"
                >
                  <Plus className="w-4 h-4 ml-1" />
                  <span>{isRtl ? 'إضافة بطاقة جديدة' : 'Add new card'}</span>
                </Button>
              </div>
            </div>

            {/* Orbit Cards Grid */}
            <div className="space-y-4">
              {(config.orbitCards && config.orbitCards.length > 0 ? config.orbitCards : DEFAULT_ORBIT_CARDS).map((card, idx, allCards) => {
                const isFirst = idx === 0
                const isLast = idx === allCards.length - 1

                return (
                  <div
                    key={card.id || idx}
                    className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-4"
                  >
                    {/* Header bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-slate-700">
                      <div className="flex items-center gap-3">
                        <span className="w-7 h-7 rounded-lg bg-sky-100 dark:bg-sky-950 text-sky-600 dark:text-sky-400 font-mono font-bold text-xs flex items-center justify-center">
                          #{idx + 1}
                        </span>
                        <div
                          className="w-4 h-4 rounded-full border border-white shadow-xs"
                          style={{ backgroundColor: card.cardColor || '#0284c7' }}
                          title={(isRtl ? 'لون البطاقة' : 'Card color')}
                        />
                        <strong className="text-sm font-black text-slate-900 dark:text-white">
                          {card.title || (isRtl ? 'بدون عنوان' : 'Untitled')}
                        </strong>
                        {card.isDefaultActive && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[0.625rem] font-black">
                            {isRtl ? '★ النشطة افتراضياً' : '★ Default active'}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {/* Reorder */}
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isFirst}
                            onClick={() => {
                              const cards = [...(config.orbitCards || DEFAULT_ORBIT_CARDS)]
                              const temp = cards[idx]
                              cards[idx] = cards[idx - 1]
                              cards[idx - 1] = temp
                              setConfigField('orbitCards', cards)
                            }}
                            className="p-1.5 rounded-lg border bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed text-slate-600 dark:text-slate-300"
                            title={(isRtl ? 'تقديم للأعلى' : 'Move up')}
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={isLast}
                            onClick={() => {
                              const cards = [...(config.orbitCards || DEFAULT_ORBIT_CARDS)]
                              const temp = cards[idx]
                              cards[idx] = cards[idx + 1]
                              cards[idx + 1] = temp
                              setConfigField('orbitCards', cards)
                            }}
                            className="p-1.5 rounded-lg border bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed text-slate-600 dark:text-slate-300"
                            title={(isRtl ? 'تأخير للأسفل' : 'Move down')}
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* Duplicate */}
                        <button
                          type="button"
                          onClick={() => {
                            const cards = [...(config.orbitCards || DEFAULT_ORBIT_CARDS)]
                            const cloned: OrbitCardItem = {
                              ...structuredClone(card),
                              id: 'orbit_' + Date.now(),
                              title: `${card.title} (نسخة)`,
                              titleEn: `${card.titleEn || ''} (Copy)`,
                              isDefaultActive: false,
                            }
                            cards.splice(idx + 1, 0, cloned)
                            setConfigField('orbitCards', cards)
                            toast.success((isRtl ? 'تم تكرار البطاقة' : 'Card duplicated'))
                          }}
                          className="p-1.5 rounded-lg border bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                          title={(isRtl ? 'تكرار البطاقة' : 'Duplicate card')}
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>

                        {/* Delete */}
                        <button
                          type="button"
                          onClick={() => {
                            const cards = [...(config.orbitCards || DEFAULT_ORBIT_CARDS)]
                            if (cards.length <= 1) {
                              toast.error((isRtl ? 'يجب الإبقاء على بطاقة واحدة على الأقل في المشهد' : 'Keep at least one card in the scene'))
                              return
                            }
                            setConfigField('orbitCards', cards.filter((_, i) => i !== idx))
                            toast.info((isRtl ? 'تم حذف البطاقة' : 'Card deleted'))
                          }}
                          className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950 text-rose-600"
                          title={(isRtl ? 'حذف البطاقة' : 'Delete card')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>

                        {/* Visibility Switch */}
                        <div className="flex items-center gap-1.5 pr-2 border-r border-slate-200 dark:border-slate-700">
                          <Switch
                            checked={card.visible !== false}
                            onCheckedChange={(checked) => {
                              const cards = [...(config.orbitCards || DEFAULT_ORBIT_CARDS)]
                              cards[idx].visible = checked
                              setConfigField('orbitCards', cards)
                            }}
                          />
                          <span className="text-[0.6875rem] font-bold text-slate-600 dark:text-slate-400">
                            {card.visible !== false ? (isRtl ? 'مفعلة' : 'Enabled') : (isRtl ? 'معطلة' : 'Disabled')}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Fields Form */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-600 dark:text-slate-400 mb-1">
                          {isRtl ? 'العنوان بالعربية' : 'Arabic title'}
                        </label>
                        <input
                          type="text"
                          value={card.title || ''}
                          onChange={(e) => {
                            const cards = [...(config.orbitCards || DEFAULT_ORBIT_CARDS)]
                            cards[idx].title = e.target.value
                            setConfigField('orbitCards', cards)
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs font-bold"
                        />
                      </div>

                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-600 dark:text-slate-400 mb-1">
                          {isRtl ? 'العنوان بالإنجليزية (EN)' : 'English title (EN)'}
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          value={card.titleEn || ''}
                          onChange={(e) => {
                            const cards = [...(config.orbitCards || DEFAULT_ORBIT_CARDS)]
                            cards[idx].titleEn = e.target.value
                            setConfigField('orbitCards', cards)
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                        />
                      </div>

                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-600 dark:text-slate-400 mb-1">
                          {isRtl ? 'العنوان الفرعي (AR)' : 'Subtitle (AR)'}
                        </label>
                        <input
                          type="text"
                          value={card.subtitle || ''}
                          onChange={(e) => {
                            const cards = [...(config.orbitCards || DEFAULT_ORBIT_CARDS)]
                            cards[idx].subtitle = e.target.value
                            setConfigField('orbitCards', cards)
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                        />
                      </div>

                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-600 dark:text-slate-400 mb-1">
                          {isRtl ? 'العنوان الفرعي (EN)' : 'Subtitle (EN)'}
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          value={card.subtitleEn || ''}
                          onChange={(e) => {
                            const cards = [...(config.orbitCards || DEFAULT_ORBIT_CARDS)]
                            cards[idx].subtitleEn = e.target.value
                            setConfigField('orbitCards', cards)
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-600 dark:text-slate-400 mb-1">
                          {isRtl ? 'الوصف المختصر (AR)' : 'Short description (AR)'}
                        </label>
                        <textarea
                          rows={2}
                          value={card.description || ''}
                          onChange={(e) => {
                            const cards = [...(config.orbitCards || DEFAULT_ORBIT_CARDS)]
                            cards[idx].description = e.target.value
                            setConfigField('orbitCards', cards)
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs leading-relaxed"
                        />
                      </div>

                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-600 dark:text-slate-400 mb-1">
                          {isRtl ? 'الوصف المختصر (EN)' : 'Short description (EN)'}
                        </label>
                        <textarea
                          rows={2}
                          dir="ltr"
                          value={card.descriptionEn || ''}
                          onChange={(e) => {
                            const cards = [...(config.orbitCards || DEFAULT_ORBIT_CARDS)]
                            cards[idx].descriptionEn = e.target.value
                            setConfigField('orbitCards', cards)
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs leading-relaxed"
                        />
                      </div>
                    </div>

                    {/* Icon, Colors, Action Link */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-600 dark:text-slate-400 mb-1">
                          {isRtl ? 'الأيقونة' : 'Icon'}
                        </label>
                        <select
                          value={card.iconName || 'Sparkles'}
                          onChange={(e) => {
                            const cards = [...(config.orbitCards || DEFAULT_ORBIT_CARDS)]
                            cards[idx].iconName = e.target.value
                            setConfigField('orbitCards', cards)
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                        >
                          <option value="Calendar">{isRtl ? 'تقويم الحجز (Calendar)' : 'Booking calendar (Calendar)'}</option>
                          <option value="FileSignature">{isRtl ? 'الروشتة والتشخيص (FileSignature)' : 'Prescription & diagnosis (FileSignature)'}</option>
                          <option value="Database">{isRtl ? 'الملف الطبي EMR (Database)' : 'Medical record EMR (Database)'}</option>
                          <option value="Tv">{isRtl ? 'شاشة الانتظار TV (Tv)' : 'Waiting room TV (Tv)'}</option>
                          <option value="Activity">{isRtl ? 'التقارير والمؤشرات (Activity)' : 'Reports & indicators (Activity)'}</option>
                          <option value="Stethoscope">{isRtl ? 'سماعة طبيب (Stethoscope)' : 'Stethoscope'}</option>
                          <option value="ShieldCheck">{isRtl ? 'أمان واعتماد (ShieldCheck)' : 'Security & trust (ShieldCheck)'}</option>
                          <option value="TrendingUp">{isRtl ? 'نمو وإيرادات (TrendingUp)' : 'Growth & revenue (TrendingUp)'}</option>
                          <option value="Sparkles">{isRtl ? 'بريق وذكاء (Sparkles)' : 'Sparkle & smart (Sparkles)'}</option>
                          <option value="Clock">{isRtl ? 'وقت ومواعيد (Clock)' : 'Time & appointments (Clock)'}</option>
                          <option value="CreditCard">{isRtl ? 'فواتير ودفع (CreditCard)' : 'Invoices & payment (CreditCard)'}</option>
                          <option value="Users">{isRtl ? 'طاقم واستقبال (Users)' : 'Staff & reception (Users)'}</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-600 dark:text-slate-400 mb-1">
                          {isRtl ? 'لون البطاقة الأساسي' : 'Card base color'}
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={card.cardColor || '#0284c7'}
                            onChange={(e) => {
                              const cards = [...(config.orbitCards || DEFAULT_ORBIT_CARDS)]
                              cards[idx].cardColor = e.target.value
                              setConfigField('orbitCards', cards)
                            }}
                            className="w-8 h-8 rounded-lg cursor-pointer border-0 p-0"
                          />
                          <input
                            type="text"
                            dir="ltr"
                            value={card.cardColor || '#0284c7'}
                            onChange={(e) => {
                              const cards = [...(config.orbitCards || DEFAULT_ORBIT_CARDS)]
                              cards[idx].cardColor = e.target.value
                              setConfigField('orbitCards', cards)
                            }}
                            className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border text-xs font-mono"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-600 dark:text-slate-400 mb-1">
                          {isRtl ? 'لون التوهج والنيون' : 'Glow & neon color'}
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={card.glowColor || '#38bdf8'}
                            onChange={(e) => {
                              const cards = [...(config.orbitCards || DEFAULT_ORBIT_CARDS)]
                              cards[idx].glowColor = e.target.value
                              setConfigField('orbitCards', cards)
                            }}
                            className="w-8 h-8 rounded-lg cursor-pointer border-0 p-0"
                          />
                          <input
                            type="text"
                            dir="ltr"
                            value={card.glowColor || '#38bdf8'}
                            onChange={(e) => {
                              const cards = [...(config.orbitCards || DEFAULT_ORBIT_CARDS)]
                              cards[idx].glowColor = e.target.value
                              setConfigField('orbitCards', cards)
                            }}
                            className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border text-xs font-mono"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-600 dark:text-slate-400 mb-1">
                          {isRtl ? 'رابط زر الإجراء' : 'Action button link'}
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          placeholder={(isRtl ? '#hero أو #features' : '#hero or #features')}
                          value={card.buttonLink || '#hero'}
                          onChange={(e) => {
                            const cards = [...(config.orbitCards || DEFAULT_ORBIT_CARDS)]
                            cards[idx].buttonLink = e.target.value
                            setConfigField('orbitCards', cards)
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs font-mono"
                        />
                      </div>
                    </div>

                    {/* Bottom row: Default Active selector */}
                    <div className="flex items-center justify-between pt-2">
                      <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="radio"
                          name="default_active_orbit_card"
                          checked={Boolean(card.isDefaultActive)}
                          onChange={() => {
                            const cards = (config.orbitCards || DEFAULT_ORBIT_CARDS).map((c, i) => ({
                              ...c,
                              isDefaultActive: i === idx,
                            }))
                            setConfigField('orbitCards', cards)
                            toast.success(isRtl ? `تم تعيين "${card.title}" كبطاقة نشطة افتراضياً` : `“${card.titleEn || card.title}” set as the default active card`)
                          }}
                          className="w-4 h-4 text-sky-600"
                        />
                        <span>{isRtl ? 'تعيين كبطاقة نشطة أولية عند تحميل المشهد' : 'Set as the active card when the scene loads'}</span>
                      </label>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* TAB 3: SYSTEM GALLERY (DYNAMIC SCREENSHOTS & CAROUSEL SETTINGS) */}
        {activeTab === 'gallery' && (
          <section className="p-6 rounded-3xl bg-white dark:bg-[#081526] border border-sky-100 dark:border-slate-800 shadow-sm space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  {isRtl ? 'معرض صور واجهات النظام (System Screenshots Carousel)' : 'System screenshots carousel'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isRtl ? 'أضف وعدّل لقطات شاشات النظام الحقيقية، مع رفع الملفات مباشرة من جهازك ودعم Lightbox التكبير التلقائي' : 'Add and edit real system screenshots, uploaded directly from your device, with automatic lightbox zoom'}
                </p>
              </div>

              <Button
                type="button"
                onClick={() => {
                  const newShot: ScreenshotItem = {
                    id: 'shot_' + Date.now(),
                    title: 'لقطة شاشة جديدة',
                    subtitle: 'وصف مختصر للوظيفة بالعيادة',
                    category: 'النظام',
                    imageUrl: '',
                    altText: 'شاشة النظام',
                    highlights: ['ميزة 1', 'ميزة 2'],
                    visible: true,
                    titleEn: '',
                    subtitleEn: '',
                    categoryEn: '',
                    highlightsEn: []
                  }
                  setConfigField('screenshots', [...config.screenshots, newShot])
                }}
                className="rounded-xl bg-sky-600 text-white font-bold text-xs"
              >
                <Plus className="w-4 h-4 ml-1" />
                <span>{isRtl ? 'إضافة لقطة شاشة' : 'Add screenshot'}</span>
              </Button>
            </div>

            {/* Carousel Speed & Autoplay Settings */}
            <div className="p-4 rounded-2xl bg-sky-50/60 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Switch
                  checked={config.gallerySettings?.autoplay ?? true}
                  onCheckedChange={(checked) =>
                    setConfigField('gallerySettings', {
                      ...config.gallerySettings,
                      autoplay: checked,
                    })
                  }
                />
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  {isRtl ? 'تشغيل التحريك التلقائي للمعرض' : 'Autoplay the carousel'}
                </span>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  {isRtl ? 'سرعة التبديل:' : 'Slide interval:'} {config.gallerySettings?.intervalSeconds || 6} {isRtl ? 'ثوانٍ' : 'seconds'}
                </span>
                <input
                  type="range"
                  min={3}
                  max={15}
                  step={1}
                  value={config.gallerySettings?.intervalSeconds || 6}
                  onChange={(e) =>
                    setConfigField('gallerySettings', {
                      ...config.gallerySettings,
                      intervalSeconds: Number(e.target.value),
                    })
                  }
                  className="w-28 accent-sky-600 cursor-pointer"
                />
              </div>
            </div>

            {/* Screenshots List */}
            <div className="space-y-4">
              {config.screenshots.map((shot, idx) => (
                <div
                  key={shot.id || idx}
                  className="p-5 rounded-3xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-black text-sky-600 dark:text-sky-400">
                        {isRtl ? 'صورة' : 'Image'} #{idx + 1}: {shot.title}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Switch
                          checked={shot.visible !== false}
                          onCheckedChange={(checked) => {
                            const arr = [...config.screenshots]
                            arr[idx].visible = checked
                            setConfigField('screenshots', arr)
                          }}
                        />
                        <span className="text-[0.6875rem] font-bold text-slate-500">
                          {shot.visible !== false ? (isRtl ? 'ظاهرة بالمعرض' : 'Shown in carousel') : (isRtl ? 'مخفية' : 'Hidden')}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => {
                          const arr = [...config.screenshots]
                          ;[arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]]
                          setConfigField('screenshots', arr)
                        }}
                        className="w-7 h-7 rounded-lg bg-white dark:bg-slate-700 border flex items-center justify-center text-xs disabled:opacity-30 cursor-pointer"
                        title={(isRtl ? 'تحريك لأعلى' : 'Move up')}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        disabled={idx === config.screenshots.length - 1}
                        onClick={() => {
                          const arr = [...config.screenshots]
                          ;[arr[idx], arr[idx + 1]] = [arr[idx + 1], arr[idx]]
                          setConfigField('screenshots', arr)
                        }}
                        className="w-7 h-7 rounded-lg bg-white dark:bg-slate-700 border flex items-center justify-center text-xs disabled:opacity-30 cursor-pointer"
                        title={(isRtl ? 'تحريك لأسفل' : 'Move down')}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if ((await confirmDialog({ title: (isRtl ? 'هل تريد حذف هذه الصورة من المعرض؟' : 'Delete this image from the carousel?'), tone: 'danger', confirmLabel: isRtl ? 'أيوه، كمّل' : 'Yes, continue' }))) {
                            setConfigField(
                              'screenshots',
                              config.screenshots.filter((_, i) => i !== idx)
                            )
                          }
                        }}
                        className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center text-xs hover:bg-rose-100 cursor-pointer"
                        title={(isRtl ? 'حذف' : 'Delete')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                        {isRtl ? 'عنوان الشاشة' : 'Screen title'}
                      </label>
                      <input
                        type="text"
                        value={shot.title}
                        onChange={(e) => {
                          const arr = [...config.screenshots]
                          arr[idx].title = e.target.value
                          setConfigField('screenshots', arr)
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                        {isRtl ? 'التصنيف (مثال: لوحة الطبيب / الروشتة / شاشة TV)' : 'Category (e.g. Doctor dashboard / Prescription / TV screen)'}
                      </label>
                      <input
                        type="text"
                        value={shot.category}
                        onChange={(e) => {
                          const arr = [...config.screenshots]
                          arr[idx].category = e.target.value
                          setConfigField('screenshots', arr)
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                        {isRtl ? 'الوصف المختصر' : 'Short description'}
                      </label>
                      <input
                        type="text"
                        value={shot.subtitle}
                        onChange={(e) => {
                          const arr = [...config.screenshots]
                          arr[idx].subtitle = e.target.value
                          setConfigField('screenshots', arr)
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                      />
                    </div>

                    {/* MediaUploader for this screenshot */}
                    <div className="sm:col-span-2">
                      <MediaUploader
                        label={(isRtl ? 'ملف صورة الشاشة (رفع من الجهاز)' : 'Screenshot file (upload from device)')}
                        value={shot.imageUrl}
                        folder="screenshots"
                        maxSizeMB={2}
                        onChange={(url) => {
                          const arr = [...config.screenshots]
                          arr[idx].imageUrl = url
                          setConfigField('screenshots', arr)
                        }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* TAB 4: FEATURES */}
        {activeTab === 'features' && (
          <section className="p-6 rounded-3xl bg-white dark:bg-[#081526] border border-sky-100 dark:border-slate-800 shadow-sm space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  {isRtl ? 'مميزات المنصة الطبية (5 ركائز سريرية حقيقية)' : 'Platform features (5 real clinical pillars)'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isRtl ? 'مزايا فعلية تعمل بالنظام دون وعود وهمية أو ادعاءات ذكاء اصطناعي غير منفذة' : 'Real working features, with no empty promises or unbuilt AI claims'}
                </p>
              </div>
              <Button
                type="button"
                onClick={() => {
                  const newF: FeatureItem = {
                    id: 'feat_' + Date.now(),
                    iconName: 'CheckCircle2',
                    title: 'ميزة جديدة',
                    description: 'وصف تفصيلي للوظيفة في العيادة',
                    category: 'doctor',
                    badge: 'خاصية',
                    imageUrl: '',
                    practicalBenefit: 'الفائدة العملية للميزة',
                    targetAudience: 'doctor',
                    visible: true,
                    titleEn: '',
                    descriptionEn: '',
                    badgeEn: '',
                    practicalBenefitEn: ''
                  }
                  setConfigField('features', [...config.features, newF])
                }}
                className="rounded-xl bg-sky-600 text-white font-bold text-xs"
              >
                <Plus className="w-4 h-4 ml-1" />
                <span>{isRtl ? 'إضافة ميزة' : 'Add feature'}</span>
              </Button>
            </div>

            <div className="space-y-3">
              {config.features.map((feat, idx) => (
                <div
                  key={feat.id || idx}
                  className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-bold text-sky-600">
                        {isRtl ? 'ميزة' : 'Feature'} #{idx + 1}: {feat.title}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Switch
                          checked={feat.visible !== false}
                          onCheckedChange={(checked) => {
                            const arr = [...config.features]
                            arr[idx].visible = checked
                            setConfigField('features', arr)
                          }}
                        />
                        <span className="text-[0.6875rem] font-bold text-slate-500">
                          {feat.visible !== false ? (isRtl ? 'ظاهرة' : 'Visible') : (isRtl ? 'مخفية' : 'Hidden')}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setConfigField('features', config.features.filter((_, i) => i !== idx))
                      }}
                      className="text-xs text-rose-500 hover:underline cursor-pointer"
                    >
                      {isRtl ? 'حذف' : 'Delete'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">
                        {isRtl ? 'عنوان الميزة' : 'Feature title'}
                      </label>
                      <input
                        type="text"
                        value={feat.title}
                        onChange={(e) => {
                          const arr = [...config.features]
                          arr[idx].title = e.target.value
                          setConfigField('features', arr)
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                      />
                    </div>

                    <div>
                      <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">
                        {isRtl ? 'الشارة الفرعية (Badge)' : 'Sub-badge'}
                      </label>
                      <input
                        type="text"
                        value={feat.badge || ''}
                        onChange={(e) => {
                          const arr = [...config.features]
                          arr[idx].badge = e.target.value
                          setConfigField('features', arr)
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                      />
                    </div>

                    <div>
                      <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">
                        {isRtl ? 'الفئة المستهدفة' : 'Target audience'}
                      </label>
                      <select
                        value={feat.targetAudience || 'all'}
                        onChange={(e) => {
                          const arr = [...config.features]
                          arr[idx].targetAudience = e.target.value as any
                          setConfigField('features', arr)
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs font-bold"
                      >
                        <option value="doctor">{isRtl ? '🩺 للطبيب والعيادة' : '🩺 Doctor & clinic'}</option>
                        <option value="reception">{isRtl ? '📋 للاستقبال والإدارة' : '📋 Reception & admin'}</option>
                        <option value="patient">{isRtl ? '📱 لتجربة المريض' : '📱 Patient experience'}</option>
                        <option value="all">{isRtl ? 'الكل (عامة)' : 'Everyone (general)'}</option>
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">
                        {isRtl ? 'الفائدة العملية المباشرة للميزة (Practical Benefit)' : 'Direct practical benefit'}
                      </label>
                      <input
                        type="text"
                        placeholder={(isRtl ? 'مثال: متابعة الدور من المنزل والرجوع الفوري لتاريخ زيارات المريض' : 'e.g. track the queue from home and instantly review the patient\'s visit history')}
                        value={feat.practicalBenefit || ''}
                        onChange={(e) => {
                          const arr = [...config.features]
                          arr[idx].practicalBenefit = e.target.value
                          setConfigField('features', arr)
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">
                        {isRtl ? 'الوصف' : 'Description'}
                      </label>
                      <textarea
                        rows={2}
                        value={feat.description}
                        onChange={(e) => {
                          const arr = [...config.features]
                          arr[idx].description = e.target.value
                          setConfigField('features', arr)
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* TAB 5: DYNAMIC STEPS BUILDER (HOW IT WORKS) */}
        {activeTab === 'steps' && (
          <section className="p-6 rounded-3xl bg-white dark:bg-[#081526] border border-sky-100 dark:border-slate-800 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Rocket className="w-5 h-5 text-sky-600" />
                  <span>{isRtl ? 'خطوات بدء الاستخدام (How It Works Dynamic Builder)' : 'How it works — step builder'}</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isRtl ? 'بناء خطوات مرن يقبل أي عدد من الخطوات (3 أو 4 أو 5 أو 6+) مع ترقيم تلقائي ذكي وتكيف تلقائي في العرض.' : 'A flexible builder for any number of steps (3, 4, 5 or 6+) with automatic numbering and layout.'}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    if ((await confirmDialog({ title: (isRtl ? 'هل أنت متأكد من استعادة خطوات الاستخدام الافتراضية؟' : 'Restore the default steps?'), tone: 'warning', confirmLabel: isRtl ? 'تأكيد' : 'Confirm' }))) {
                      setConfigField('steps', structuredClone(DEFAULT_LANDING_CONFIG.steps))
                      toast.success((isRtl ? 'تمت استعادة الخطوات الافتراضية' : 'Default steps restored'))
                    }
                  }}
                  className="text-xs font-bold"
                >
                  <RotateCcw className="w-3.5 h-3.5 ml-1" />
                  <span>{isRtl ? 'استعادة الافتراضي' : 'Restore defaults'}</span>
                </Button>

                <Button
                  type="button"
                  onClick={() => {
                    const newStep: StepItem = {
                      id: 'step_' + Date.now(),
                      number: (config.steps || []).length + 1,
                      title: 'خطوة جديدة',
                      titleEn: 'New Step',
                      description: 'شرح مختصر لما يتم في هذه الخطوة لتهيئة وتشغيل العيادة.',
                      descriptionEn: 'Brief explanation of this setup step.',
                      iconName: 'Sparkles',
                      color: '#0284c7',
                      visible: true,
                    }
                    setConfigField('steps', [...(config.steps || []), newStep])
                    toast.success((isRtl ? 'تمت إضافة خطوة جديدة' : 'New step added'))
                  }}
                  className="rounded-xl bg-sky-600 text-white font-bold text-xs"
                >
                  <Plus className="w-4 h-4 ml-1" />
                  <span>{isRtl ? 'إضافة خطوة' : 'Add step'}</span>
                </Button>
              </div>
            </div>

            <div className="space-y-4">
              {(config.steps || []).map((st, idx, allSteps) => {
                const isFirst = idx === 0
                const isLast = idx === allSteps.length - 1

                return (
                  <div key={st.id || idx} className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-slate-700">
                      <div className="flex items-center gap-2">
                        <span className="w-8 h-8 rounded-full bg-sky-100 dark:bg-sky-950 font-mono font-black text-xs text-sky-600 dark:text-sky-400 flex items-center justify-center">
                          0{idx + 1}
                        </span>
                        <strong className="text-sm font-black text-slate-900 dark:text-white">
                          {st.title || (isRtl ? 'خطوة بدون عنوان' : 'Untitled step')}
                        </strong>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isFirst}
                          onClick={() => {
                            const steps = [...config.steps]
                            const temp = steps[idx]
                            steps[idx] = steps[idx - 1]
                            steps[idx - 1] = temp
                            // Auto renumber
                            steps.forEach((s, i) => { s.number = i + 1 })
                            setConfigField('steps', steps)
                          }}
                          className="p-1.5 rounded-lg border bg-white dark:bg-slate-900 disabled:opacity-30 text-slate-600 dark:text-slate-300"
                          title={(isRtl ? 'تقديم للأعلى' : 'Move up')}
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          disabled={isLast}
                          onClick={() => {
                            const steps = [...config.steps]
                            const temp = steps[idx]
                            steps[idx] = steps[idx + 1]
                            steps[idx + 1] = temp
                            // Auto renumber
                            steps.forEach((s, i) => { s.number = i + 1 })
                            setConfigField('steps', steps)
                          }}
                          className="p-1.5 rounded-lg border bg-white dark:bg-slate-900 disabled:opacity-30 text-slate-600 dark:text-slate-300"
                          title={(isRtl ? 'تأخير للأسفل' : 'Move down')}
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            if (config.steps.length <= 1) {
                              toast.error((isRtl ? 'يجب الإبقاء على خطوة واحدة على الأقل' : 'Keep at least one step'))
                              return
                            }
                            const steps = config.steps.filter((_, i) => i !== idx)
                            steps.forEach((s, i) => { s.number = i + 1 })
                            setConfigField('steps', steps)
                            toast.info((isRtl ? 'تم حذف الخطوة' : 'Step deleted'))
                          }}
                          className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-white dark:bg-slate-900 text-rose-600"
                          title={(isRtl ? 'حذف' : 'Delete')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>

                        <div className="flex items-center gap-1.5 pr-2 border-r border-slate-200 dark:border-slate-700">
                          <Switch
                            checked={st.visible !== false}
                            onCheckedChange={(checked) => {
                              const steps = [...config.steps]
                              steps[idx].visible = checked
                              setConfigField('steps', steps)
                            }}
                          />
                          <span className="text-[0.6875rem] font-bold text-slate-500">
                            {st.visible !== false ? (isRtl ? 'مفعلة' : 'Enabled') : (isRtl ? 'معطلة' : 'Disabled')}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'العنوان بالعربية' : 'Arabic title'}</label>
                        <input
                          type="text"
                          value={st.title}
                          onChange={(e) => {
                            const arr = [...config.steps]
                            arr[idx].title = e.target.value
                            setConfigField('steps', arr)
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'العنوان بالإنجليزية (EN)' : 'English title (EN)'}</label>
                        <input
                          type="text"
                          dir="ltr"
                          value={st.titleEn || ''}
                          onChange={(e) => {
                            const arr = [...config.steps]
                            arr[idx].titleEn = e.target.value
                            setConfigField('steps', arr)
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'الوصف بالعربية' : 'Arabic description'}</label>
                        <textarea
                          rows={2}
                          value={st.description}
                          onChange={(e) => {
                            const arr = [...config.steps]
                            arr[idx].description = e.target.value
                            setConfigField('steps', arr)
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs leading-relaxed"
                        />
                      </div>
                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'الوصف بالإنجليزية (EN)' : 'English description (EN)'}</label>
                        <textarea
                          rows={2}
                          dir="ltr"
                          value={st.descriptionEn || ''}
                          onChange={(e) => {
                            const arr = [...config.steps]
                            arr[idx].descriptionEn = e.target.value
                            setConfigField('steps', arr)
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs leading-relaxed"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'الأيقونة' : 'Icon'}</label>
                        <select
                          value={st.iconName || 'CheckCircle2'}
                          onChange={(e) => {
                            const arr = [...config.steps]
                            arr[idx].iconName = e.target.value
                            setConfigField('steps', arr)
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                        >
                          <option value="Rocket">{isRtl ? 'صاروخ البداية (Rocket)' : 'Launch (Rocket)'}</option>
                          <option value="Settings">{isRtl ? 'إعدادات النظام (Settings)' : 'System settings (Settings)'}</option>
                          <option value="CheckCircle2">{isRtl ? 'اكتمال وجاهزية (CheckCircle2)' : 'Complete & ready (CheckCircle2)'}</option>
                          <option value="Sparkles">{isRtl ? 'بريق وتفعيل (Sparkles)' : 'Activation (Sparkles)'}</option>
                          <option value="Users">{isRtl ? 'فريق الاستقبال (Users)' : 'Reception team (Users)'}</option>
                          <option value="Stethoscope">{isRtl ? 'طبيب وكشف (Stethoscope)' : 'Doctor & visit (Stethoscope)'}</option>
                          <option value="Laptop">{isRtl ? 'لوحة تحكم (Laptop)' : 'Dashboard (Laptop)'}</option>
                          <option value="Calendar">{isRtl ? 'مواعيد وحجوزات (Calendar)' : 'Appointments & bookings (Calendar)'}</option>
                          <option value="CreditCard">{isRtl ? 'فواتير واشتراك (CreditCard)' : 'Invoices & subscription (CreditCard)'}</option>
                          <option value="Layers">{isRtl ? 'طبقات المنظومة (Layers)' : 'System layers (Layers)'}</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'لون الأيقونة' : 'Icon color'}</label>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={st.color || '#0284c7'}
                            onChange={(e) => {
                              const arr = [...config.steps]
                              arr[idx].color = e.target.value
                              setConfigField('steps', arr)
                            }}
                            className="w-8 h-8 rounded-lg cursor-pointer border-0 p-0"
                          />
                          <input
                            type="text"
                            dir="ltr"
                            value={st.color || '#0284c7'}
                            onChange={(e) => {
                              const arr = [...config.steps]
                              arr[idx].color = e.target.value
                              setConfigField('steps', arr)
                            }}
                            className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border text-xs font-mono"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* TAB 6: PRICING PLANS (SINGLE SOURCE OF TRUTH) */}
        {activeTab === 'pricing' && (
          <section className="p-6 rounded-3xl bg-white dark:bg-[#081526] border border-sky-100 dark:border-slate-800 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <DollarSign className="w-5 h-5 text-sky-600" />
                  <span>{isRtl ? 'باقات الاشتراك والأسعار (Single Source of Truth)' : 'Subscription plans & pricing (single source of truth)'}</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isRtl ? 'مصدر البيانات الموحد للباقات: يمكنك تعديل الباقات أو مزامنتها مباشرة من قاعدة بيانات النظام دون التأثير على اشتراكات العيادات الحالية.' : 'One source for plans: edit them or sync them from the system database without affecting current clinic subscriptions.'}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    try {
                      toast.loading((isRtl ? 'جاري سحب الباقات من packages...' : 'Fetching plans from packages...'), { id: 'sync-pkgs' })
                      const snap = await getDocs(collection(db, 'packages'))
                      if (snap.empty) {
                        toast.info((isRtl ? 'لا توجد باقات مخزنة حالياً في مجموعات Firestore' : 'No plans are stored in Firestore yet'), { id: 'sync-pkgs' })
                        return
                      }
                      const loadedPkgs: PricingPlanItem[] = snap.docs.map((d, idx) => {
                        const p = d.data()
                        return {
                          id: d.id,
                          name: p.name || `باقة ${idx + 1}`,
                          nameEn: p.nameEn || p.name || '',
                          price: String(p.priceMonthly || p.price || '0'),
                          priceEn: String(p.priceMonthly || p.price || '0'),
                          period: p.period || 'شهرياً',
                          periodEn: p.periodEn || 'monthly',
                          badge: p.badge || (p.isPopular ? 'الأكثر طلباً' : ''),
                          features: Array.isArray(p.features)
                            ? p.features
                            : typeof p.featuresText === 'string'
                            ? p.featuresText.split('\n').map((s: string) => s.trim()).filter(Boolean)
                            : [],
                          featuresEn: Array.isArray(p.featuresEn) ? p.featuresEn : [],
                          popular: Boolean(p.isPopular || p.isRecommended || p.popular),
                          isFree: Boolean(p.isFree || Number(p.priceMonthly || p.price) === 0),
                          visible: p.visible !== false,
                        }
                      })
                      setConfigField('pricingPlans', loadedPkgs)
                      toast.success(isRtl ? `تمت مزامنة ${loadedPkgs.length} باقة بنجاح من باقات المنظومة! 🎯` : `Synced ${loadedPkgs.length} plans from the system! 🎯`, { id: 'sync-pkgs' })
                    } catch (err: any) {
                      toast.error((isRtl ? 'تعذر المزامنة: ' : 'Sync failed: ') + (err?.message || (isRtl ? 'خطأ غير معروف' : 'Unknown error')), { id: 'sync-pkgs' })
                    }
                  }}
                  className="text-xs font-bold"
                >
                  <RefreshCw className="w-3.5 h-3.5 ml-1" />
                  <span>{isRtl ? 'مزامنة من باقات النظام' : 'Sync from system plans'}</span>
                </Button>

                <Button
                  type="button"
                  onClick={() => {
                    const newPlan: PricingPlanItem = {
                      id: 'plan_' + Date.now(),
                      name: 'باقة جديدة',
                      nameEn: 'New Plan',
                      price: '500',
                      priceEn: '500',
                      period: 'شهرياً',
                      periodEn: 'monthly',
                      badge: '',
                      features: ['كافة المزايا الأساسية', 'دعم فني على مدار الساعة'],
                      featuresEn: ['Core Features', '24/7 Support'],
                      popular: false,
                      isFree: false,
                      visible: true,
                    }
                    setConfigField('pricingPlans', [...config.pricingPlans, newPlan])
                    toast.success((isRtl ? 'تمت إضافة باقة جديدة' : 'New plan added'))
                  }}
                  className="rounded-xl bg-sky-600 text-white font-bold text-xs"
                >
                  <Plus className="w-4 h-4 ml-1" />
                  <span>{isRtl ? 'إضافة باقة' : 'Add plan'}</span>
                </Button>
              </div>
            </div>

            <div className="space-y-4">
              {config.pricingPlans.map((plan, idx) => (
                <div key={plan.id || idx} className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-sky-600">
                      {isRtl ? 'باقة:' : 'Plan:'} {plan.name}
                    </span>
                    <div className="flex items-center gap-2">
                      <label className="text-xs font-bold text-slate-500 flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={plan.popular}
                          onChange={(e) => {
                            const arr = [...config.pricingPlans]
                            arr[idx].popular = e.target.checked
                            setConfigField('pricingPlans', arr)
                          }}
                        />
                        <span>{isRtl ? 'تمييز كباقة مفضلة (Popular)' : 'Mark as popular'}</span>
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'اسم الباقة' : 'Plan name'}</label>
                      <input
                        type="text"
                        value={plan.name}
                        onChange={(e) => {
                          const arr = [...config.pricingPlans]
                          arr[idx].name = e.target.value
                          setConfigField('pricingPlans', arr)
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'السعر (ج.م)' : 'Price (EGP)'}</label>
                      <input
                        type="text"
                        value={plan.price}
                        onChange={(e) => {
                          const arr = [...config.pricingPlans]
                          arr[idx].price = e.target.value
                          setConfigField('pricingPlans', arr)
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'الدورية (مثال: شهرياً)' : 'Billing period (e.g. monthly)'}</label>
                      <input
                        type="text"
                        value={plan.period}
                        onChange={(e) => {
                          const arr = [...config.pricingPlans]
                          arr[idx].period = e.target.value
                          setConfigField('pricingPlans', arr)
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">
                      {isRtl ? 'المزايا (اكتب كل ميزة في سطر منفصل)' : 'Features (one per line)'}
                    </label>
                    <textarea
                      rows={4}
                      value={(plan.features || []).join('\n')}
                      onChange={(e) => {
                        const arr = [...config.pricingPlans]
                        arr[idx].features = e.target.value.split('\n').filter((s) => s.trim().length > 0)
                        setConfigField('pricingPlans', arr)
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs leading-relaxed"
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* TAB 7: FAQ */}
        {activeTab === 'faq' && (
          <section className="p-6 rounded-3xl bg-white dark:bg-[#081526] border border-sky-100 dark:border-slate-800 shadow-sm space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  {isRtl ? 'الأسئلة الشائعة (FAQ Accordion)' : 'Frequently asked questions'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isRtl ? 'إضافة وتعديل الأسئلة وإجاباتها بسهولة دون تعديل الكود' : 'Add and edit questions and answers without touching code'}
                </p>
              </div>
              <Button
                type="button"
                onClick={() => {
                  const newFaq: FaqItem = {
                    id: 'faq_' + Date.now(),
                    question: 'سؤال جديد؟',
                    answer: 'إجابة توضيحية مفصلة...',
                    category: 'عام',
                    visible: true,
                    questionEn: '',
                    answerEn: ''
                  }
                  setConfigField('faqItems', [...config.faqItems, newFaq])
                }}
                className="rounded-xl bg-sky-600 text-white font-bold text-xs"
              >
                <Plus className="w-4 h-4 ml-1" />
                <span>{isRtl ? 'إضافة سؤال' : 'Add question'}</span>
              </Button>
            </div>

            <div className="space-y-3">
              {config.faqItems.map((faq, idx) => (
                <div key={faq.id || idx} className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-sky-600">
                      {isRtl ? 'سؤال' : 'Question'} #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setConfigField('faqItems', config.faqItems.filter((_, i) => i !== idx))
                      }}
                      className="text-xs text-rose-500 hover:underline cursor-pointer"
                    >
                      {isRtl ? 'حذف' : 'Delete'}
                    </button>
                  </div>
                  <div>
                    <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'السؤال' : 'Question'}</label>
                    <input
                      type="text"
                      value={faq.question}
                      onChange={(e) => {
                        const arr = [...config.faqItems]
                        arr[idx].question = e.target.value
                        setConfigField('faqItems', arr)
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'الإجابة' : 'Answer'}</label>
                    <textarea
                      rows={2}
                      value={faq.answer}
                      onChange={(e) => {
                        const arr = [...config.faqItems]
                        arr[idx].answer = e.target.value
                        setConfigField('faqItems', arr)
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs leading-relaxed"
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* TAB 8: INBOX (SUGGESTIONS & COMPLAINTS) */}
        {activeTab === 'inbox' && (
          <section className="p-6 rounded-3xl bg-white dark:bg-[#081526] border border-sky-100 dark:border-slate-800 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <MessageSquare className="w-5 h-5 text-sky-600" />
                  <span>{isRtl ? 'صندوق وارد الشكاوى والاقتراحات والاستفسارات' : 'Complaints, suggestions & inquiries inbox'}</span>
                  {newInquiriesCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-rose-500 text-white text-xs font-mono">
                      {newInquiriesCount} {isRtl ? 'رسائل جديدة' : 'new messages'}
                    </span>
                  )}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isRtl ? 'رسائل الزوار والأطباء عبر نموذج التواصل. هذه الرسائل سرية للإدارة فقط ولا تظهر بالواجهة.' : 'Messages from visitors and doctors via the contact form. They are private to management and never shown on the site.'}
                </p>
              </div>

              {/* Filters / Tabs */}
              <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs">
                {[
                  {
                    id: 'all',
                    label: (isRtl ? 'الكل' : 'All'),
                    count: inquiries.filter((i) => !i.isArchived && !i.isDeleted).length,
                  },
                  {
                    id: 'complaint',
                    label: (isRtl ? 'الشكاوى' : 'Complaints'),
                    count: inquiries.filter((i) => !i.isArchived && !i.isDeleted && i.type === 'complaint').length,
                  },
                  {
                    id: 'suggestion',
                    label: (isRtl ? 'الاقتراحات' : 'Suggestions'),
                    count: inquiries.filter((i) => !i.isArchived && !i.isDeleted && i.type === 'suggestion').length,
                  },
                  {
                    id: 'inquiry',
                    label: (isRtl ? 'الاستفسارات' : 'Inquiries'),
                    count: inquiries.filter((i) => !i.isArchived && !i.isDeleted && i.type === 'inquiry').length,
                  },
                  {
                    id: 'archived',
                    label: (isRtl ? 'المؤرشفة' : 'Archived'),
                    count: inquiries.filter((i) => i.isArchived && !i.isDeleted).length,
                  },
                  {
                    id: 'trash',
                    label: (isRtl ? 'المحذوفات' : 'Trash'),
                    count: inquiries.filter((i) => i.isDeleted).length,
                  },
                ].map(({ id, label, count }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setInquiriesFilter(id as any)}
                    className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                      inquiriesFilter === id
                        ? 'bg-white dark:bg-slate-700 text-sky-600 shadow-xs'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
                    }`}
                  >
                    <span>{label}</span>
                    {count > 0 && (
                      <span className="text-[0.625rem] px-1.5 py-0.2 rounded-full bg-slate-200 dark:bg-slate-600 font-mono">
                        {count}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {filteredInquiries.length === 0 ? (
              <div className="p-10 text-center text-slate-400 text-xs space-y-2">
                <MessageSquare className="w-8 h-8 mx-auto opacity-40" />
                <p>
                  {inquiriesFilter === 'archived'
                    ? (isRtl ? 'لا توجد رسائل مؤرشفة حالياً' : 'No archived messages')
                    : inquiriesFilter === 'trash'
                    ? (isRtl ? 'سلة المهملات فارغة' : 'The trash is empty')
                    : (isRtl ? 'لا توجد رسائل واردة في هذا التصنيف حالياً' : 'No messages in this category')}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredInquiries.map((inq: LandingInquiryItem) => {
                  const isNew = inq.status === 'new'
                  const senderWaUrl = getSenderWhatsAppUrl(inq.contact)

                  return (
                    <div
                      key={inq.id}
                      className={`p-5 rounded-2xl border space-y-3.5 transition-colors ${
                        inq.isDeleted
                          ? 'bg-rose-50/20 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/60 opacity-90'
                          : inq.isArchived
                          ? 'bg-slate-50/80 dark:bg-slate-800/20 border-slate-200 dark:border-slate-800 opacity-90'
                          : isNew
                          ? 'bg-sky-50/40 dark:bg-sky-950/30 border-sky-300 dark:border-sky-800'
                          : 'bg-white dark:bg-slate-800/40 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[0.625rem] font-black ${
                              inq.type === 'complaint'
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                                : inq.type === 'suggestion'
                                ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                                : 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300'
                            }`}
                          >
                            {inq.type === 'complaint'
                              ? (isRtl ? 'شكوى' : 'Complaint')
                              : inq.type === 'suggestion'
                              ? (isRtl ? 'اقتراح' : 'Suggestion')
                              : (isRtl ? 'استفسار' : 'Inquiry')}
                          </span>

                          {inq.isArchived && (
                            <span className="px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 text-[0.625rem] font-bold">
                              {isRtl ? 'مؤرشفة' : 'Archived'}
                            </span>
                          )}

                          {inq.isDeleted && (
                            <span className="px-2 py-0.5 rounded-full bg-rose-200 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[0.625rem] font-bold">
                              {isRtl ? 'في سلة المهملات' : 'In trash'}
                            </span>
                          )}

                          <h4 className="font-black text-sm text-slate-900 dark:text-white">
                            {inq.subject}
                          </h4>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          {/* Direct WhatsApp Contact Button */}
                          {senderWaUrl && (
                            <a
                              href={senderWaUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 text-xs font-bold transition-all flex items-center gap-1.5 shadow-xs cursor-pointer"
                              title={(isRtl ? 'فتح محادثة واتساب مع صاحب الرسالة' : 'Open a WhatsApp chat with the sender')}
                            >
                              <MessageCircle className="w-3.5 h-3.5 text-emerald-500" />
                              <span>{isRtl ? 'تواصل عبر واتساب' : 'Contact on WhatsApp'}</span>
                            </a>
                          )}

                          {/* Status Dropdown */}
                          {!inq.isDeleted && (
                            <select
                              value={inq.status || 'new'}
                              onChange={(e) => handleInquiryStatusChange(inq.id, e.target.value)}
                              className="text-xs font-bold rounded-lg px-2 py-1 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600"
                            >
                              <option value="new">{isRtl ? 'جديد' : 'New'}</option>
                              <option value="in_progress">{isRtl ? 'قيد المتابعة' : 'In progress'}</option>
                              <option value="resolved">{isRtl ? 'تم الحل' : 'Resolved'}</option>
                              <option value="closed">{isRtl ? 'مغلق' : 'Closed'}</option>
                            </select>
                          )}

                          {/* Archive/Delete Action Buttons */}
                          {inq.isDeleted ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleRestoreInquiry(inq.id)}
                                className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                                title={(isRtl ? 'استعادة الرسالة' : 'Restore message')}
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>{isRtl ? 'استعادة' : 'Restore'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handlePermanentDeleteInquiry(inq.id)}
                                className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                                title={(isRtl ? 'حذف نهائي' : 'Delete permanently')}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>{isRtl ? 'حذف نهائي' : 'Delete permanently'}</span>
                              </button>
                            </div>
                          ) : inq.isArchived ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleArchiveInquiry(inq.id, false)}
                                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                                title={(isRtl ? 'إلغاء الأرشفة' : 'Unarchive')}
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>{isRtl ? 'إلغاء الأرشفة' : 'Unarchive'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteInquiry(inq.id)}
                                className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                                title={(isRtl ? 'نقل لسلة المهملات' : 'Move to trash')}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>{isRtl ? 'حذف' : 'Delete'}</span>
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleArchiveInquiry(inq.id, true)}
                                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                                title={(isRtl ? 'أرشفة الرسالة' : 'Archive message')}
                              >
                                <Archive className="w-3.5 h-3.5" />
                                <span>{isRtl ? 'أرشفة' : 'Archive'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteInquiry(inq.id)}
                                className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                                title={(isRtl ? 'نقل لسلة المهملات' : 'Move to trash')}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>{isRtl ? 'حذف' : 'Delete'}</span>
                              </button>
                            </div>
                          )}

                          <span className="text-[0.6875rem] text-slate-400 font-mono">
                            {new Date(inq.createdAt || Date.now()).toLocaleDateString('ar-EG')}
                          </span>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                        {inq.message}
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 text-xs text-slate-500">
                        <div>
                          <span>{isRtl ? 'المرسل:' : 'Sender:'}</span>
                          <strong className="text-slate-800 dark:text-slate-200">{inq.name}</strong>
                          <span className="mx-2">•</span>
                          <span>{isRtl ? 'التواصل:' : 'Contact:'}</span>
                          <strong className="font-mono text-slate-800 dark:text-slate-200" dir="ltr">
                            {inq.contact}
                          </strong>
                        </div>

                        {/* Internal Notes input */}
                        <div className="flex-1 max-w-sm">
                          <input
                            type="text"
                            placeholder={(isRtl ? 'ملاحظات داخلية للمالك...' : 'Internal owner notes...')}
                            defaultValue={inq.internalNotes || ''}
                            onBlur={(e) => handleInquiryNotesChange(inq.id, e.target.value)}
                            className="w-full px-2.5 py-1 rounded-lg bg-white dark:bg-slate-700 border text-[0.6875rem]"
                          />
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 9: TESTIMONIALS & CLIENT LOGOS */}
        {activeTab === 'testimonials' && (
          <section className="p-6 rounded-3xl bg-white dark:bg-[#081526] border border-sky-100 dark:border-slate-800 shadow-sm space-y-6">
            {/* Header & Sub-tabs */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <span>{isRtl ? 'آراء الأطباء وشعارات العيادات المتعاونة' : 'Doctors\' reviews & partner clinic logos'}</span>
                  {pendingFeedbackCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-rose-500 text-white text-xs font-mono font-bold animate-pulse">
                      {pendingFeedbackCount} {isRtl ? 'بانتظار المراجعة' : 'awaiting review'}
                    </span>
                  )}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {isRtl ? 'مراجعة آراء الأطباء الواردة عبر الموقع، الموافقة عليها ونشرها، وإدارة قائمة الشهادات المعروضة بالواجهة.' : 'Review doctors\' feedback from the site, approve and publish it, and manage the testimonials shown on the home page.'}
                </p>
              </div>

              {/* Sub-tabs Selector */}
              <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs">
                <button
                  type="button"
                  onClick={() => setFeedbackSubTab('pending')}
                  className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                    feedbackSubTab === 'pending'
                      ? 'bg-white dark:bg-slate-700 text-sky-600 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
                  }`}
                >
                  <span>{isRtl ? 'آراء بانتظار المراجعة' : 'Pending reviews'}</span>
                  {pendingFeedbackCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[0.625rem] font-mono font-bold">
                      {pendingFeedbackCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setFeedbackSubTab('published')}
                  className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                    feedbackSubTab === 'published'
                      ? 'bg-white dark:bg-slate-700 text-sky-600 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
                  }`}
                >
                  <span>{isRtl ? 'الآراء المنشورة' : 'Published reviews'}</span>
                  <span className="px-1.5 py-0.2 rounded-full bg-slate-200 dark:bg-slate-600 text-slate-700 dark:text-slate-300 text-[0.625rem] font-mono">
                    {config.feedbacks.filter((f) => f.approved).length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setFeedbackSubTab('clients')}
                  className={`px-3 py-1.5 rounded-lg font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                    feedbackSubTab === 'clients'
                      ? 'bg-white dark:bg-slate-700 text-sky-600 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
                  }`}
                >
                  <span>{isRtl ? 'شعارات العيادات' : 'Clinic logos'}</span>
                  <span className="px-1.5 py-0.2 rounded-full bg-slate-200 dark:bg-slate-600 text-slate-700 dark:text-slate-300 text-[0.625rem] font-mono">
                    {config.clients.length}
                  </span>
                </button>
              </div>
            </div>

            {/* SUB-TAB 1: PENDING REVIEWS */}
            {feedbackSubTab === 'pending' && (
              <div className="space-y-4">
                {pendingFeedbacks.length === 0 ? (
                  <div className="p-10 text-center text-slate-400 text-xs space-y-3 bg-slate-50/50 dark:bg-slate-900/30 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
                    <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                    <div>
                      <h4 className="font-bold text-sm text-slate-800 dark:text-slate-200">
                        {isRtl ? 'رائع! لا توجد آراء بانتظار المراجعة' : 'Great! No reviews are waiting'}
                      </h4>
                      <p className="text-slate-500 mt-1">
                        {isRtl ? 'جميع تقييمات الأطباء الواردة عبر نموذج الموقع تمت مراجعتها والبت فيها.' : 'All doctors\' reviews from the site form have been reviewed.'}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {pendingFeedbacks.map((fb: FeedbackItem) => {
                      const isEditing = editingFeedbackId === fb.id
                      const curAuthor = editFbForm.authorName ?? fb.authorName
                      const curClinic = editFbForm.clinicName ?? fb.clinicName
                      const curSpecialty = editFbForm.specialty ?? fb.specialty ?? 'طب عام'
                      const curRating = editFbForm.rating ?? fb.rating ?? 5
                      const curComment = editFbForm.comment ?? fb.comment

                      return (
                        <div
                          key={fb.id}
                          className="p-5 rounded-2xl bg-amber-50/30 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/80 space-y-4 shadow-xs"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-xs font-bold">
                                  {isRtl ? 'رأي جديد بانتظار المراجعة' : 'New review awaiting approval'}
                                </span>
                                <h4 className="font-black text-sm text-slate-900 dark:text-white">
                                  {fb.authorName}
                                </h4>
                                <span className="text-xs text-slate-500">
                                  • {fb.clinicName} ({fb.specialty || (isRtl ? 'طب عام' : 'General medicine')})
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <div className="flex items-center text-amber-500">
                                  {Array.from({ length: 5 }).map((_, i) => (
                                    <Star
                                      key={i}
                                      className={`w-3.5 h-3.5 ${
                                        i < (fb.rating || 5)
                                          ? 'fill-amber-400 text-amber-400'
                                          : 'text-slate-300 dark:text-slate-600'
                                      }`}
                                    />
                                  ))}
                                </div>
                                <span className="text-[0.6875rem] text-slate-400 font-mono">
                                  {fb.createdAt ? new Date(fb.createdAt).toLocaleDateString('ar-EG') : (isRtl ? 'الآن' : 'Now')}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap">
                              {/* Approve Button */}
                              <button
                                type="button"
                                onClick={() => handleApproveFeedback(fb.id)}
                                className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>{isRtl ? 'موافقة ونشر بالواجهة' : 'Approve & publish'}</span>
                              </button>

                              {/* Toggle Edit */}
                              <button
                                type="button"
                                onClick={() => {
                                  if (isEditing) {
                                    setEditingFeedbackId(null)
                                    setEditFbForm({})
                                  } else {
                                    setEditingFeedbackId(fb.id)
                                    setEditFbForm({
                                      authorName: fb.authorName,
                                      clinicName: fb.clinicName,
                                      specialty: fb.specialty || 'طب عام',
                                      rating: fb.rating || 5,
                                      comment: fb.comment,
                                    })
                                  }
                                }}
                                className="px-3 py-1.5 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 hover:bg-sky-100 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>{isEditing ? (isRtl ? 'إلغاء التعديل' : 'Cancel editing') : (isRtl ? 'تعديل قبل النشر' : 'Edit before publishing')}</span>
                              </button>

                              {/* Reject / Delete */}
                              <button
                                type="button"
                                onClick={() => handleRejectFeedback(fb.id)}
                                className="px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 hover:bg-rose-100 text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>{isRtl ? 'رفض / حذف' : 'Reject / delete'}</span>
                              </button>
                            </div>
                          </div>

                          {/* Edit Form or Read-only Display */}
                          {isEditing ? (
                            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border space-y-3">
                              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                                <div>
                                  <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'اسم الطبيب' : 'Doctor name'}</label>
                                  <input
                                    type="text"
                                    value={curAuthor}
                                    onChange={(e) => setEditFbForm((p) => ({ ...p, authorName: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border text-xs font-bold"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'اسم العيادة' : 'Clinic name'}</label>
                                  <input
                                    type="text"
                                    value={curClinic}
                                    onChange={(e) => setEditFbForm((p) => ({ ...p, clinicName: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border text-xs"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'التخصص' : 'Specialty'}</label>
                                  <input
                                    type="text"
                                    value={curSpecialty}
                                    onChange={(e) => setEditFbForm((p) => ({ ...p, specialty: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border text-xs"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'التقييم (1-5)' : 'Rating (1-5)'}</label>
                                  <input
                                    type="number"
                                    min={1}
                                    max={5}
                                    value={curRating}
                                    onChange={(e) => setEditFbForm((p) => ({ ...p, rating: Number(e.target.value) }))}
                                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border text-xs font-mono"
                                  />
                                </div>
                              </div>
                              <div>
                                <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'نص الرأي' : 'Review text'}</label>
                                <textarea
                                  rows={3}
                                  value={curComment}
                                  onChange={(e) => setEditFbForm((p) => ({ ...p, comment: e.target.value }))}
                                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border text-xs leading-relaxed"
                                />
                              </div>
                              <div className="flex items-center justify-end gap-2 pt-2">
                                <button
                                  type="button"
                                  onClick={() => handleSaveFeedbackEdits(fb.id)}
                                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold"
                                >
                                  {isRtl ? 'حفظ التعديلات' : 'Save changes'}
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await handleSaveFeedbackEdits(fb.id)
                                    await handleApproveFeedback(fb.id)
                                  }}
                                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                                >
                                  {isRtl ? 'حفظ واعتماد فوري' : 'Save & approve now'}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="p-4 rounded-xl bg-white/80 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 leading-relaxed font-medium">
                              «{fb.comment}»
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {/* SUB-TAB 2: PUBLISHED REVIEWS */}
            {feedbackSubTab === 'published' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-sm text-slate-800 dark:text-slate-200">
                    {isRtl ? 'الشهادات المعروضة في الصفحة الرئيسية' : 'Testimonials shown on the home page'}
                  </h4>
                  <Button
                    type="button"
                    onClick={() => {
                      const newFb: FeedbackItem = {
                        id: 'fb_' + Date.now(),
                        authorName: 'د. اسم الطبيب',
                        clinicName: 'اسم العيادة',
                        specialty: 'استشاري طب عام',
                        rating: 5,
                        comment: 'نص رأي الطبيب وتجربته مع منظومة Yalla Clinic...',
                        avatarUrl: '',
                        createdAt: new Date().toISOString(),
                        approved: true,
                        visible: true,
                      }
                      setConfigField('feedbacks', [...config.feedbacks, newFb])
                    }}
                    className="rounded-xl bg-sky-600 text-white font-bold text-xs"
                  >
                    <Plus className="w-4 h-4 ml-1" />
                    <span>{isRtl ? 'إضافة رأي يدوي' : 'Add a review manually'}</span>
                  </Button>
                </div>

                {config.feedbacks.length === 0 ? (
                  <div className="p-10 text-center text-slate-400 text-xs space-y-2 bg-slate-50 dark:bg-slate-900/30 rounded-2xl border border-dashed">
                    <p>{isRtl ? 'لا توجد آراء منشورة حالياً في الواجهة' : 'No published reviews yet'}</p>
                  </div>
                ) : (
                  config.feedbacks.map((fb, idx) => (
                    <div
                      key={fb.id || idx}
                      className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border space-y-3 transition-colors"
                    >
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-3">
                          <span className="text-xs font-bold text-sky-600">{isRtl ? 'رأي' : 'Review'} #{idx + 1}</span>

                          {/* Approved status */}
                          <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={fb.approved}
                              onChange={(e) => {
                                const arr = [...config.feedbacks]
                                arr[idx].approved = e.target.checked
                                setConfigField('feedbacks', arr)
                              }}
                            />
                            <span>{isRtl ? 'معتمد للنشر (Approved)' : 'Approved'}</span>
                          </label>

                          {/* Visibility status */}
                          <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={fb.visible !== false}
                              onChange={(e) => {
                                const arr = [...config.feedbacks]
                                arr[idx].visible = e.target.checked
                                setConfigField('feedbacks', arr)
                              }}
                            />
                            <span>{isRtl ? 'معروض بالواجهة (Visible)' : 'Visible on site'}</span>
                          </label>
                        </div>

                        <button
                          type="button"
                          onClick={() => setConfigField('feedbacks', config.feedbacks.filter((_, i) => i !== idx))}
                          className="text-xs text-rose-500 hover:underline cursor-pointer"
                        >
                          {isRtl ? 'حذف من المنشورات' : 'Remove from published'}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'اسم الطبيب' : 'Doctor name'}</label>
                          <input
                            type="text"
                            value={fb.authorName}
                            onChange={(e) => {
                              const arr = [...config.feedbacks]
                              arr[idx].authorName = e.target.value
                              setConfigField('feedbacks', arr)
                            }}
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'اسم العيادة' : 'Clinic name'}</label>
                          <input
                            type="text"
                            value={fb.clinicName}
                            onChange={(e) => {
                              const arr = [...config.feedbacks]
                              arr[idx].clinicName = e.target.value
                              setConfigField('feedbacks', arr)
                            }}
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'التخصص' : 'Specialty'}</label>
                          <input
                            type="text"
                            value={fb.specialty || ''}
                            placeholder={(isRtl ? 'مثال: استشاري باطنة' : 'e.g. Internal medicine consultant')}
                            onChange={(e) => {
                              const arr = [...config.feedbacks]
                              arr[idx].specialty = e.target.value
                              setConfigField('feedbacks', arr)
                            }}
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'التقييم (1-5)' : 'Rating (1-5)'}</label>
                          <input
                            type="number"
                            min={1}
                            max={5}
                            value={fb.rating}
                            onChange={(e) => {
                              const arr = [...config.feedbacks]
                              arr[idx].rating = Number(e.target.value)
                              setConfigField('feedbacks', arr)
                            }}
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs font-mono"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'نص الرأي' : 'Review text'}</label>
                        <textarea
                          rows={2}
                          value={fb.comment}
                          onChange={(e) => {
                            const arr = [...config.feedbacks]
                            arr[idx].comment = e.target.value
                            setConfigField('feedbacks', arr)
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                        />
                      </div>

                      {/* Photo Uploader for Doctor Review */}
                      <MediaUploader
                        label={(isRtl ? 'صورة الطبيب (اختياري - رفع من الجهاز)' : 'Doctor\'s photo (optional, upload from device)')}
                        value={fb.avatarUrl || ''}
                        folder="testimonials"
                        maxSizeMB={2}
                        onChange={(url) => {
                          const arr = [...config.feedbacks]
                          arr[idx].avatarUrl = url
                          setConfigField('feedbacks', arr)
                        }}
                      />
                    </div>
                  ))
                )}
              </div>
            )}

            {/* SUB-TAB 3: PARTNER CLINIC LOGOS */}
            {feedbackSubTab === 'clients' && (
              <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-sm text-slate-800 dark:text-slate-200">
                  {isRtl ? 'شعارات العيادات المتعاونة (Partner Logos)' : 'Partner clinic logos'}
                </h4>
                <Button
                  type="button"
                  onClick={() => {
                    const newC: ClientItem = {
                      id: 'cli_' + Date.now(),
                      name: 'عيادة جديدة',
                      specialty: '',
                      city: '',
                      logoUrl: '',
                      link: '',
                      collaborationNote: '',
                      visible: true,
                      nameEn: '',
                      specialtyEn: ''
                    }
                    setConfigField('clients', [...config.clients, newC])
                  }}
                  className="rounded-xl bg-sky-600 text-white font-bold text-xs"
                >
                  <Plus className="w-4 h-4 ml-1" />
                  <span>{isRtl ? 'إضافة شعار' : 'Add logo'}</span>
                </Button>
              </div>

              <div className="space-y-3">
                {config.clients.map((cli, idx) => (
                  <div key={cli.id || idx} className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-sky-600">{isRtl ? 'عيادة' : 'Clinic'} #{idx + 1}</span>
                      <button
                        type="button"
                        onClick={() => setConfigField('clients', config.clients.filter((_, i) => i !== idx))}
                        className="text-xs text-rose-500 hover:underline"
                      >
                        {isRtl ? 'حذف' : 'Delete'}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'اسم العيادة / المركز' : 'Clinic / center name'}</label>
                        <input
                          type="text"
                          value={cli.name}
                          onChange={(e) => {
                            const arr = [...config.clients]
                            arr[idx].name = e.target.value
                            setConfigField('clients', arr)
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">{isRtl ? 'التخصص أو المدينة' : 'Specialty or city'}</label>
                        <input
                          type="text"
                          value={cli.specialty || ''}
                          onChange={(e) => {
                            const arr = [...config.clients]
                            arr[idx].specialty = e.target.value
                            setConfigField('clients', arr)
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                        />
                      </div>
                    </div>

                    {/* Logo Uploader */}
                    <MediaUploader
                      label={(isRtl ? 'شعار العيادة (رفع ملف من الجهاز)' : 'Clinic logo (upload from device)')}
                      value={cli.logoUrl || ''}
                      folder="clients"
                      maxSizeMB={2}
                      onChange={(url) => {
                        const arr = [...config.clients]
                        arr[idx].logoUrl = url
                        setConfigField('clients', arr)
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

        {/* TAB 10: STATS & NUMBERS (Full Manual Control with Optional Automated Mode) */}
        {activeTab === 'stats' && (
          <section className="p-6 rounded-3xl bg-white dark:bg-[#081526] border border-sky-100 dark:border-slate-800 shadow-sm space-y-6">
            {/* Header & Action Toolbar */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                    {isRtl ? 'الإحصائيات والأرقام (Stats)' : 'Statistics'}
                  </h3>
                  <span className="px-2.5 py-0.5 rounded-full text-[0.6875rem] font-bold bg-sky-100 dark:bg-sky-950/80 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                    {isRtl ? 'تحكم يدوي مخصص' : 'Custom manual control'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {isRtl ? 'تحكم كامل ومباشر في الأرقام، الرموز، العناوين، والأيقونات التي تظهر لزوار الموقع في قسم الإحصائيات.' : 'Full, direct control over the numbers, symbols, titles and icons visitors see in the statistics section.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const arr = config.stats.map((s) => ({
                      ...s,
                      sourceType: 'manual' as const,
                      sourceNote: s.sourceNote || 'إحصائية موثقة من إدارة المنظومة',
                      description: s.description || s.sourceNote || 'إحصائية موثقة من إدارة المنظومة',
                    }))
                    setConfigField('stats', arr)
                  }}
                  className="px-3 py-1.5 rounded-xl border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 hover:bg-sky-100 text-xs font-bold transition-all flex items-center gap-1.5"
                  title={(isRtl ? 'تحويل كافة البطاقات إلى الوضع اليدوي المباشر' : 'Switch all cards to manual mode')}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{isRtl ? 'تحويل الكل للوضع اليدوي' : 'Switch all to manual'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const presetStats: StatItem[] = [
                      {
                        id: 'stat-clinics',
                        visible: true,
                        label: 'عيادات ومراكز طبية مسجلة',
                        value: '150',
                        unit: '+',
                        iconName: 'Building2',
                        sourceType: 'manual',
                        sourceNote: 'عيادات ومراكز طبية موثقة في المنظومة',
                        description: 'عيادات ومراكز طبية موثقة في المنظومة',
                        labelEn: 'Registered Clinics & Centers',
                        valueEn: '150+',
                        descriptionEn: 'Verified clinics and medical centers on the platform',
                      },
                      {
                        id: 'stat-doctors',
                        visible: true,
                        label: 'أطباء واستشاريون معتمدون',
                        value: '500',
                        unit: '+',
                        iconName: 'Users',
                        sourceType: 'manual',
                        sourceNote: 'أطباء يديرون كشوفاتهم وروشتاتهم عبر المنصة',
                        description: 'أطباء يديرون كشوفاتهم وروشتاتهم عبر المنصة',
                        labelEn: 'Verified Medical Doctors',
                        valueEn: '500+',
                        descriptionEn: 'Doctors managing visits and prescriptions daily',
                      },
                      {
                        id: 'stat-visits',
                        visible: true,
                        label: 'كشوفات وزيارات منظمة',
                        value: '25,000',
                        unit: '+',
                        iconName: 'TrendingUp',
                        sourceType: 'manual',
                        sourceNote: 'كشوفات وزيارات تم إدارتها بالكامل',
                        description: 'كشوفات وزيارات تم إدارتها بالكامل',
                        labelEn: 'Organized Patient Visits',
                        valueEn: '25,000+',
                        descriptionEn: 'Patient visits organized and completed smoothly',
                      },
                      {
                        id: 'stat-prescriptions',
                        visible: true,
                        label: 'روشتات طبية إلكترونية صادرة',
                        value: '50,000',
                        unit: '+',
                        iconName: 'Award',
                        sourceType: 'manual',
                        sourceNote: 'روشتات A4 إلكترونية معتمدة للمرضى',
                        description: 'روشتات A4 إلكترونية معتمدة للمرضى',
                        labelEn: 'Digital Prescriptions Issued',
                        valueEn: '50,000+',
                        descriptionEn: 'Official A4 digital prescriptions issued to patients',
                      },
                    ]
                    setConfigField('stats', presetStats)
                  }}
                  className="px-3 py-1.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 text-xs font-bold transition-all flex items-center gap-1.5"
                  title={(isRtl ? 'تطبيق أرقام تسويقية مميزة (150+ عيادة، 500+ طبيب، 25,000+ كشف، 50,000+ روشتة)' : 'Apply marketing figures (150+ clinics, 500+ doctors, 25,000+ visits, 50,000+ prescriptions)')}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{isRtl ? 'تطبيق أرقام تسويقية' : 'Apply marketing figures'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setConfigField('stats', structuredClone(DEFAULT_LANDING_CONFIG.stats))}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold transition-all flex items-center gap-1.5"
                  title={(isRtl ? 'استعادة الإحصائيات الافتراضية' : 'Restore default statistics')}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{isRtl ? 'استعادة الافتراضي' : 'Restore defaults'}</span>
                </button>

                <Button
                  type="button"
                  onClick={() => {
                    const newStat: StatItem = {
                      id: 'stat_' + Date.now(),
                      label: 'إحصائية جديدة',
                      value: '100',
                      unit: '+',
                      iconName: 'TrendingUp',
                      sourceType: 'manual',
                      sourceNote: 'إحصائية موثقة من إدارة المنظومة',
                      description: 'وصف مختصر يوضح الإحصائية للزوار',
                      descriptionEn: 'Brief description of the statistic',
                      visible: true,
                      labelEn: 'New Statistic',
                      valueEn: '100+',
                    }
                    setConfigField('stats', [...config.stats, newStat])
                  }}
                  className="rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs shadow-xs"
                >
                  <Plus className="w-4 h-4 ml-1" />
                  <span>{isRtl ? 'إضافة إحصائية' : 'Add statistic'}</span>
                </Button>
              </div>
            </div>

            {/* Section Visibility Switch */}
            <div className="p-4 rounded-2xl bg-sky-50/60 dark:bg-sky-950/30 border border-sky-100 dark:border-sky-900/40 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-sky-100 dark:bg-sky-900/60 text-sky-600 dark:text-sky-300 flex items-center justify-center shrink-0">
                  <TrendingUp className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    {isRtl ? 'ظهور قسم «الإحصائيات والأرقام» في الصفحة الرئيسية' : 'Show the “Statistics” section on the home page'}
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isRtl ? 'عند التعطيل، يتم إخفاء قسم الإحصائيات بالكامل من الصفحة الرئيسية دون حذف بياناتك المحفوظة.' : 'When disabled, the statistics section is hidden from the home page without deleting your saved data.'}
                  </p>
                </div>
              </div>
              <Switch
                checked={config.visibility?.showStats !== false}
                onCheckedChange={(val) => {
                  setConfig((prev) => ({
                    ...prev,
                    visibility: {
                      ...prev.visibility,
                      showStats: val,
                    },
                  }))
                }}
              />
            </div>

            {/* List of Stats Cards */}
            <div className="space-y-4">
              {config.stats.map((st, idx) => {
                const isAuto = st.sourceType === 'automated'
                const PreviewIcon = STAT_ICONS[st.iconName || 'TrendingUp'] || TrendingUp

                return (
                  <div
                    key={st.id || idx}
                    className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-4 shadow-2xs"
                  >
                    {/* Top Bar: Index, Order, Visibility, Duplicate, Delete */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-1.5">
                          <span className="w-7 h-7 rounded-lg bg-sky-100 dark:bg-sky-950 text-sky-600 dark:text-sky-400 font-mono font-bold text-xs flex items-center justify-center">
                            #{idx + 1}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => {
                                const arr = [...config.stats]
                                const temp = arr[idx]
                                arr[idx] = arr[idx - 1]
                                arr[idx - 1] = temp
                                setConfigField('stats', arr)
                              }}
                              className="p-1 rounded border bg-white dark:bg-slate-900 disabled:opacity-30"
                              title={(isRtl ? 'تقديم' : 'Move up')}
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === config.stats.length - 1}
                              onClick={() => {
                                const arr = [...config.stats]
                                const temp = arr[idx]
                                arr[idx] = arr[idx + 1]
                                arr[idx + 1] = temp
                                setConfigField('stats', arr)
                              }}
                              className="p-1 rounded border bg-white dark:bg-slate-900 disabled:opacity-30"
                              title={(isRtl ? 'تأخير' : 'Move down')}
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                        <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={st.visible !== false}
                            onChange={(e) => {
                              const arr = [...config.stats]
                              arr[idx].visible = e.target.checked
                              setConfigField('stats', arr)
                            }}
                          />
                          <span>{isRtl ? 'إظهار في الصفحة' : 'Show on page'}</span>
                        </label>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const copyItem: StatItem = {
                              ...structuredClone(st),
                              id: 'stat_' + Date.now(),
                              label: st.label + ' (نسخة)',
                            }
                            const arr = [...config.stats]
                            arr.splice(idx + 1, 0, copyItem)
                            setConfigField('stats', arr)
                          }}
                          className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-sky-600 text-[0.6875rem] font-bold flex items-center gap-1"
                        >
                          <Copy className="w-3 h-3" />
                          <span>{isRtl ? 'نسخ' : 'Duplicate'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfigField('stats', config.stats.filter((_, i) => i !== idx))}
                          className="px-2 py-1 rounded-lg border border-rose-200 dark:border-rose-900/50 bg-rose-50/50 dark:bg-rose-950/30 text-rose-600 hover:bg-rose-100 text-[0.6875rem] font-bold flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>{isRtl ? 'حذف' : 'Delete'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Mode Selector (Segmented buttons) */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                      <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        {isRtl ? 'طريقة تحديد الإحصائية:' : 'How the value is set:'}
                      </div>
                      <div className="inline-flex rounded-xl p-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            const arr = [...config.stats]
                            arr[idx].sourceType = 'manual'
                            setConfigField('stats', arr)
                          }}
                          className={`px-3 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1.5 ${
                            !isAuto
                              ? 'bg-sky-600 text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                          }`}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>{isRtl ? '✍️ تحكم يدوي بالأرقام (مباشر)' : '✍️ Manual numbers (direct)'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const arr = [...config.stats]
                            arr[idx].sourceType = 'automated'
                            if (!arr[idx].autoMetricKey) arr[idx].autoMetricKey = 'clinics'
                            setConfigField('stats', arr)
                          }}
                          className={`px-3 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1.5 ${
                            isAuto
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                          }`}
                        >
                          <Database className="w-3.5 h-3.5" />
                          <span>{isRtl ? '⚡ حساب تلقائي من قاعدة البيانات' : '⚡ Calculated from the database'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Automated Mode Settings */}
                    {isAuto ? (
                      <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 space-y-2">
                        <div className="flex items-center gap-2 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                          <Sparkles className="w-4 h-4 text-indigo-500" />
                          <span>{isRtl ? 'وضع الحساب التلقائي: يتم جلب القيمة تلقائياً من المنظومة في الوقت الحقيقي.' : 'Automatic mode: the value is fetched from the system in real time.'}</span>
                        </div>
                        <div>
                          <label className="block text-[0.6875rem] font-bold text-indigo-900 dark:text-indigo-200 mb-1">
                            {isRtl ? 'اختر المقياس البرمجي من قاعدة البيانات' : 'Choose the database metric'}
                          </label>
                          <select
                            value={st.autoMetricKey || 'clinics'}
                            onChange={(e) => {
                              const arr = [...config.stats]
                              arr[idx].autoMetricKey = e.target.value as any
                              setConfigField('stats', arr)
                            }}
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs font-bold text-indigo-900 dark:text-indigo-200"
                          >
                            <option value="clinics">{isRtl ? 'عدد العيادات والمراكز المسجلة الحقيقية' : 'Actual number of registered clinics and centers'}</option>
                            <option value="doctors">{isRtl ? 'عدد الأطباء المعتمدين الحقيقيين' : 'Actual number of verified doctors'}</option>
                            <option value="visits">{isRtl ? 'عدد الكشوفات والزيارات المكتملة' : 'Number of completed visits'}</option>
                            <option value="prescriptions">{isRtl ? 'عدد الروشتات الإلكترونية الصادرة' : 'Number of digital prescriptions issued'}</option>
                          </select>
                        </div>
                      </div>
                    ) : (
                      <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                        <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>{isRtl ? 'وضع التحكم اليدوي مفعل: القيمة التي تكتبها أدناه تظهر للزوار فوراً كما هي.' : 'Manual mode is on: the value you enter below is shown to visitors exactly as written.'}</span>
                      </div>
                    )}

                    {/* Inputs Grid: Value, Unit, Arabic Title, Icon */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-700 dark:text-slate-300 mb-1">
                          {isAuto ? (isRtl ? 'قيمة احتياطية' : 'Fallback value') : (isRtl ? 'القيمة الرقمية (الرقم الظاهر يدويًا)' : 'Numeric value (shown as entered)')}
                        </label>
                        <input
                          type="text"
                          value={st.value}
                          placeholder={(isRtl ? 'مثال: 150 أو 25,000 أو 0' : 'e.g. 150, 25,000 or 0')}
                          onChange={(e) => {
                            const arr = [...config.stats]
                            arr[idx].value = e.target.value
                            arr[idx].sourceType = 'manual'
                            setConfigField('stats', arr)
                          }}
                          className="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border text-sm font-mono font-black text-sky-600 dark:text-sky-400 shadow-xs focus:ring-2 focus:ring-sky-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-700 dark:text-slate-300 mb-1">
                          {isRtl ? 'الوحدة أو الرمز (مثال: + أو % أو عيادة)' : 'Unit or symbol (e.g. +, % or clinic)'}
                        </label>
                        <input
                          type="text"
                          value={st.unit || ''}
                          placeholder={(isRtl ? 'مثال: +' : 'e.g. +')}
                          onChange={(e) => {
                            const arr = [...config.stats]
                            arr[idx].unit = e.target.value
                            setConfigField('stats', arr)
                          }}
                          className="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border text-sm font-bold shadow-xs focus:ring-2 focus:ring-sky-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-700 dark:text-slate-300 mb-1">
                          {isRtl ? 'العنوان بالعربية' : 'Arabic title'}
                        </label>
                        <input
                          type="text"
                          value={st.label}
                          placeholder={(isRtl ? 'مثال: عيادات ومراكز طبية مسجلة' : 'e.g. Registered clinics and centers')}
                          onChange={(e) => {
                            const arr = [...config.stats]
                            arr[idx].label = e.target.value
                            setConfigField('stats', arr)
                          }}
                          className="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border text-xs font-bold shadow-xs focus:ring-2 focus:ring-sky-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-700 dark:text-slate-300 mb-1">
                          {isRtl ? 'الأيقونة المعروضة' : 'Displayed icon'}
                        </label>
                        <select
                          value={st.iconName || 'TrendingUp'}
                          onChange={(e) => {
                            const arr = [...config.stats]
                            arr[idx].iconName = e.target.value
                            setConfigField('stats', arr)
                          }}
                          className="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border text-xs font-bold shadow-xs"
                        >
                          <option value="Building2">{isRtl ? '🏢 مبنى وعيادات (Building2)' : '🏢 Buildings & clinics (Building2)'}</option>
                          <option value="Users">{isRtl ? '👥 أطباء ومستخدمين (Users)' : '👥 Doctors & users (Users)'}</option>
                          <option value="TrendingUp">{isRtl ? '📈 معدل نمو وزيارات (TrendingUp)' : '📈 Growth & visits (TrendingUp)'}</option>
                          <option value="Award">{isRtl ? '🏆 روشتات وجوائز (Award)' : '🏆 Prescriptions & awards (Award)'}</option>
                          <option value="Activity">{isRtl ? '💓 فحوصات ونشاط طبي (Activity)' : '💓 Exams & medical activity (Activity)'}</option>
                          <option value="Calendar">{isRtl ? '📅 مواعيد وجدول (Calendar)' : '📅 Appointments & schedule (Calendar)'}</option>
                          <option value="ShieldCheck">{isRtl ? '🛡️ أمان وتشفير (ShieldCheck)' : '🛡️ Security & encryption (ShieldCheck)'}</option>
                          <option value="Clock">{isRtl ? '⏱️ وقت وسرعة (Clock)' : '⏱️ Time & speed (Clock)'}</option>
                          <option value="Sparkles">{isRtl ? '✨ مميزات ذكية (Sparkles)' : '✨ Smart features (Sparkles)'}</option>
                          <option value="Database">{isRtl ? '🗄️ قاعدة بيانات EMR (Database)' : '🗄️ EMR database (Database)'}</option>
                        </select>
                      </div>
                    </div>

                    {/* Secondary Row: Descriptions (Arabic & English) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-700 dark:text-slate-300 mb-1">
                          {isRtl ? 'الوصف المختصر للبطاقة بالعربية (اختياري)' : 'Arabic short description (optional)'}
                        </label>
                        <input
                          type="text"
                          value={st.description ?? st.sourceNote ?? ''}
                          placeholder={(isRtl ? 'مثال: عيادات ومراكز موثقة في المنظومة' : 'e.g. Verified clinics and centers on the platform')}
                          onChange={(e) => {
                            const arr = [...config.stats]
                            arr[idx].description = e.target.value
                            arr[idx].sourceNote = e.target.value
                            setConfigField('stats', arr)
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs text-slate-700 dark:text-slate-200 shadow-xs focus:ring-2 focus:ring-sky-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-700 dark:text-slate-300 mb-1">
                          {isRtl ? 'الوصف المختصر بالإنجليزية (English Description)' : 'English short description'}
                        </label>
                        <input
                          type="text"
                          value={st.descriptionEn || ''}
                          placeholder="e.g. Verified clinics and centers on the platform"
                          onChange={(e) => {
                            const arr = [...config.stats]
                            arr[idx].descriptionEn = e.target.value
                            setConfigField('stats', arr)
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs text-slate-700 dark:text-slate-200 shadow-xs focus:ring-2 focus:ring-sky-500"
                        />
                      </div>
                    </div>

                    {/* Third Row: English Title & English Value */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">
                          {isRtl ? 'العنوان بالإنجليزية (English Title)' : 'English title'}
                        </label>
                        <input
                          type="text"
                          value={st.labelEn || ''}
                          placeholder="e.g. Registered Clinics & Centers"
                          onChange={(e) => {
                            const arr = [...config.stats]
                            arr[idx].labelEn = e.target.value
                            setConfigField('stats', arr)
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs text-slate-600 dark:text-slate-300 shadow-xs focus:ring-2 focus:ring-sky-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[0.6875rem] font-bold text-slate-500 mb-1">
                          {isRtl ? 'الرقم المعروض بالإنجليزية إن اختلف (اختياري)' : 'English display number, if different (optional)'}
                        </label>
                        <input
                          type="text"
                          value={st.valueEn || ''}
                          placeholder={(isRtl ? 'e.g. 150+ (يُترك فارغاً لاستخدام الرقم الأصلي)' : 'e.g. 150+ (leave empty to use the original number)')}
                          onChange={(e) => {
                            const arr = [...config.stats]
                            arr[idx].valueEn = e.target.value
                            setConfigField('stats', arr)
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs text-slate-600 dark:text-slate-300 shadow-xs focus:ring-2 focus:ring-sky-500"
                        />
                      </div>
                    </div>

                    {/* Live Mini Card Preview */}
                    <div className="p-4 rounded-2xl bg-white dark:bg-[#071322] border border-sky-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs">
                      <div className="flex items-start sm:items-center gap-3">
                        <div className="w-12 h-12 rounded-xl bg-sky-50 dark:bg-sky-950/80 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                          <PreviewIcon className="w-6 h-6" />
                        </div>
                        <div className="space-y-0.5">
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-2xl font-black text-slate-900 dark:text-white font-mono tracking-tight">
                              {st.value || '0'}
                            </span>
                            {st.unit && (
                              <span className="text-base font-bold text-sky-600 dark:text-sky-400">
                                {st.unit}
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                            {st.label || (isRtl ? 'عنوان الإحصائية' : 'Statistic title')}
                            {st.labelEn ? <span className="text-slate-400 text-[0.625rem] ml-1.5 font-normal">({st.labelEn})</span> : null}
                          </p>
                          {(st.description || st.sourceNote) ? (
                            <p className="text-[0.6875rem] text-slate-500 dark:text-slate-400">
                              {st.description || st.sourceNote}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`text-[0.6875rem] font-bold px-2.5 py-1 rounded-lg border ${
                          isAuto
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                            : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                        }`}>
                          {isAuto ? (isRtl ? '⚡ حساب تلقائي حي' : '⚡ Live calculation') : (isRtl ? '✍️ إحصائية يدوية ثابتة' : '✍️ Fixed manual statistic')}
                        </span>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* TAB 11: CONTACTS & FOOTER */}
        {activeTab === 'contacts' && (
          <section className="p-6 rounded-3xl bg-white dark:bg-[#081526] border border-sky-100 dark:border-slate-800 shadow-sm space-y-6">
            {/* Header & Add Button */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Phone className="w-5 h-5 text-sky-600" />
                  <span>{isRtl ? 'أرقام التواصل وقنوات الدعم والفوتر' : 'Contact numbers, support channels & footer'}</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {isRtl ? 'إدارة شاملة لكافة أرقام الهواتف وقنوات الواتساب لخدمة العملاء، المبيعات، والدعم الفني المعروضة في الفوتر وقسم التواصل.' : 'Manage all phone numbers and WhatsApp channels for customer service, sales and support shown in the footer and contact section.'}
                </p>
              </div>

              <Button
                type="button"
                onClick={() => {
                  const newContact: ContactItem = {
                    id: 'contact_' + Date.now(),
                    roleTitle: 'خدمة العملاء والدعم الفني',
                    roleTitleEn: 'Customer Support',
                    number: '01000000000',
                    countryCode: '+20',
                    whatsappNumber: '201000000000',
                    whatsappEnabled: true,
                    visible: true,
                    isPrimary: false,
                  }
                  setConfigField('contacts', [...config.contacts, newContact])
                  toast.success((isRtl ? 'تمت إضافة رقم تواصل جديد' : 'New contact number added'))
                }}
                className="rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-md"
              >
                <Plus className="w-4 h-4 ml-1" />
                <span>{isRtl ? 'إضافة رقم تواصل' : 'Add contact number'}</span>
              </Button>
            </div>

            {/* Primary WhatsApp Status Banner */}
            {(() => {
              const primaryContact = config.contacts.find((c) => c.isPrimary)
              if (primaryContact) {
                return (
                  <div className="p-4 rounded-2xl bg-gradient-to-r from-emerald-500/10 via-emerald-500/5 to-transparent border border-emerald-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-sm">
                        <MessageCircle className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-800 dark:text-slate-200 text-xs">
                            {isRtl ? 'رقم واتساب الرئيسي المعتمد للأزرار العامة:' : 'Primary WhatsApp number for general buttons:'}
                          </span>
                          <span className="font-bold text-emerald-700 dark:text-emerald-300">
                            ({primaryContact.roleTitle})
                          </span>
                        </div>
                        <span className="font-mono font-black text-emerald-600 dark:text-emerald-400 text-sm block mt-0.5" dir="ltr">
                          +{primaryContact.whatsappNumber || normalizePhoneNumber(primaryContact.number) || config.primaryWhatsapp}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const arr = config.contacts.map((item) => ({ ...item, isPrimary: false }))
                          setConfigField('contacts', arr)
                          toast.success((isRtl ? 'تم إلغاء تحديد الرقم الرئيسي (ستظهر كافة الأرقام بالتساوي بدون تمييز رقم كرئيسي)' : 'Primary number cleared (all numbers will be shown equally)'))
                        }}
                        className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border text-slate-700 dark:text-slate-300 text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-xs"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>{isRtl ? 'إلغاء التحديد كرئيسي' : 'Unset as primary'}</span>
                      </button>
                    </div>
                  </div>
                )
              }
              return (
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                      <Phone className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="font-bold text-slate-800 dark:text-slate-200 text-xs block">
                        {isRtl ? 'حالة الرقم الرئيسي: غير محدد (اختياري)' : 'Primary number: not set (optional)'}
                      </span>
                      <span className="text-[0.6875rem] text-slate-500 dark:text-slate-400 block mt-0.5">
                        {isRtl ? 'ستظهر جميع أرقام التواصل بشكل متساوٍ في الفوتر وقسم التواصل دون تمييز أي رقم كرئيسي.' : 'All contact numbers will appear equally in the footer and contact section, with none marked as primary.'}
                      </span>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400 text-[0.6875rem] font-bold">
                    {isRtl ? 'عرض متكافئ بدون شارة رئيسي' : 'Equal display without a primary badge'}
                  </span>
                </div>
              )
            })()}

            {/* Contact Cards List */}
            <div className="space-y-4">
              {config.contacts.length === 0 ? (
                <div className="p-10 text-center text-slate-400 text-xs space-y-2 bg-slate-50 dark:bg-slate-900/30 rounded-2xl border border-dashed">
                  <p>{isRtl ? 'لا توجد أرقام تواصل مسجلة حاليًا' : 'No contact numbers yet'}</p>
                </div>
              ) : (
                config.contacts.map((c, idx) => {
                  const moveContact = (dir: 'up' | 'down') => {
                    const arr = [...config.contacts]
                    const target = dir === 'up' ? idx - 1 : idx + 1
                    if (target < 0 || target >= arr.length) return
                    const temp = arr[idx]
                    arr[idx] = arr[target]
                    arr[target] = temp
                    setConfigField('contacts', arr)
                  }

                  const togglePrimary = () => {
                    const isCurrentlyPrimary = Boolean(c.isPrimary)
                    if (isCurrentlyPrimary) {
                      const arr = config.contacts.map((item) => ({
                        ...item,
                        isPrimary: false,
                      }))
                      setConfigField('contacts', arr)
                      toast.success(isRtl ? `تم إلغاء تعيين «${c.roleTitle || 'الرقم'}» كرقم رئيسي` : `“${c.roleTitleEn || c.roleTitle || 'Number'}” is no longer the primary number`)
                    } else {
                      const clean = c.whatsappNumber || normalizePhoneNumber(c.number)
                      const arr = config.contacts.map((item, i) => ({
                        ...item,
                        isPrimary: i === idx,
                      }))
                      setConfig((prev) => ({
                        ...prev,
                        contacts: arr,
                        primaryWhatsapp: clean || prev.primaryWhatsapp,
                      }))
                      toast.success(isRtl ? `تم تعيين «${c.roleTitle}» كرقم واتساب رئيسي` : `“${c.roleTitleEn || c.roleTitle}” set as the primary WhatsApp number`)
                    }
                  }

                  const handleDeleteContact = async () => {
                    if (config.contacts.length <= 1) {
                      toast.error((isRtl ? 'يجب الإبقاء على رقم تواصل واحد على الأقل للمنظومة' : 'Keep at least one contact number'))
                      return
                    }
                    if (!(await confirmDialog({ title: (isRtl ? 'هل أنت متأكد من حذف هذا الرقم؟' : 'Delete this number?'), tone: 'danger', confirmLabel: isRtl ? 'أيوه، كمّل' : 'Yes, continue' }))) return
                    const next = config.contacts.filter((_, i) => i !== idx)
                    setConfigField('contacts', next)
                    toast.success((isRtl ? 'تم حذف الرقم' : 'Number deleted'))
                  }

                  // Check duplicate phone in list
                  const myClean = normalizePhoneNumber(c.number)
                  const isDuplicate = myClean && config.contacts.some((other, otherIdx) => otherIdx !== idx && normalizePhoneNumber(other.number) === myClean)

                  return (
                    <div
                      key={c.id || idx}
                      className={`p-5 rounded-2xl border transition-all space-y-4 ${
                        c.isPrimary
                          ? 'bg-emerald-50/20 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800 shadow-sm'
                          : 'bg-slate-50/80 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700/80'
                      }`}
                    >
                      {/* Card Header */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-black text-sky-600 font-mono">
                            #{idx + 1}
                          </span>
                          <span className="font-black text-sm text-slate-800 dark:text-slate-100">
                            {(isRtl ? c.roleTitle : c.roleTitleEn || c.roleTitle) || (isRtl ? 'رقم تواصل' : 'Contact number')}
                          </span>
                          {c.isPrimary && (
                            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500 text-white text-[0.625rem] font-bold flex items-center gap-1 shadow-xs">
                              <Star className="w-3 h-3 fill-white" />
                              <span>{isRtl ? 'الرقم الرئيسي للواتساب' : 'Primary WhatsApp number'}</span>
                            </span>
                          )}
                          {!c.visible && (
                            <span className="px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[0.625rem] font-bold">
                              {isRtl ? 'مخفي من الموقع' : 'Hidden from site'}
                            </span>
                          )}
                          {isDuplicate && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200 text-[0.625rem] font-bold">
                              {isRtl ? '⚠️ رقم مكرر' : '⚠️ Duplicate number'}
                            </span>
                          )}
                        </div>

                        {/* Top Controls: Reorder, Toggle Primary & Delete */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={togglePrimary}
                            className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                              c.isPrimary
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                                : 'bg-slate-100 hover:bg-emerald-50 dark:bg-slate-700 dark:hover:bg-emerald-950/40 text-slate-700 hover:text-emerald-700 dark:text-slate-300 dark:hover:text-emerald-300 border border-slate-200 dark:border-slate-600'
                            }`}
                            title={c.isPrimary ? (isRtl ? 'انقر لإلغاء التعيين كرقم رئيسي' : 'Click to unset as primary') : (isRtl ? 'تعيين كرقم واتساب رئيسي' : 'Set as primary WhatsApp number')}
                          >
                            <Star className={`w-3.5 h-3.5 ${c.isPrimary ? 'fill-white' : ''}`} />
                            <span>{c.isPrimary ? (isRtl ? 'الرقم الرئيسي (انقر للإلغاء)' : 'Primary (click to unset)') : (isRtl ? 'تعيين كرئيسي' : 'Set as primary')}</span>
                          </button>

                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveContact('up')}
                            className="p-1.5 rounded-lg bg-white dark:bg-slate-700 border text-slate-600 dark:text-slate-300 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                            title={(isRtl ? 'تحريك لأعلى' : 'Move up')}
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === config.contacts.length - 1}
                            onClick={() => moveContact('down')}
                            className="p-1.5 rounded-lg bg-white dark:bg-slate-700 border text-slate-600 dark:text-slate-300 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                            title={(isRtl ? 'تحريك لأسفل' : 'Move down')}
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={handleDeleteContact}
                            className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                            title={(isRtl ? 'حذف الرقم' : 'Delete number')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Input Fields */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        {/* Title Arabic */}
                        <div>
                          <label className="block text-[0.6875rem] font-bold text-slate-500 dark:text-slate-400 mb-1">
                            {isRtl ? 'عنوان الرقم بالعربية (مثل: المبيعات)' : 'Arabic label (e.g. Sales)'}
                          </label>
                          <input
                            type="text"
                            value={c.roleTitle}
                            placeholder={(isRtl ? 'مثال: المبيعات والدعم الفني' : 'e.g. Sales and support')}
                            onChange={(e) => {
                              const arr = [...config.contacts]
                              arr[idx].roleTitle = e.target.value
                              setConfigField('contacts', arr)
                            }}
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs font-bold"
                          />
                        </div>

                        {/* Title English */}
                        <div>
                          <label className="block text-[0.6875rem] font-bold text-slate-500 dark:text-slate-400 mb-1">
                            {isRtl ? 'العنوان بالإنجليزية (Title En)' : 'English label'}
                          </label>
                          <input
                            type="text"
                            value={c.roleTitleEn || ''}
                            placeholder="e.g. Sales & Support"
                            onChange={(e) => {
                              const arr = [...config.contacts]
                              arr[idx].roleTitleEn = e.target.value
                              setConfigField('contacts', arr)
                            }}
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs"
                            dir="ltr"
                          />
                        </div>

                        {/* Country Code */}
                        <div>
                          <label className="block text-[0.6875rem] font-bold text-slate-500 dark:text-slate-400 mb-1">
                            {isRtl ? 'كود الدولة' : 'Country code'}
                          </label>
                          <select
                            value={c.countryCode || '+20'}
                            onChange={(e) => {
                              const arr = [...config.contacts]
                              arr[idx].countryCode = e.target.value
                              arr[idx].whatsappNumber = normalizePhoneNumber(arr[idx].number)
                              setConfigField('contacts', arr)
                            }}
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs font-bold font-mono"
                          >
                            <option value="+20">{isRtl ? '🇪🇬 مصر (+20)' : '🇪🇬 Egypt (+20)'}</option>
                            <option value="+966">{isRtl ? '🇸🇦 السعودية (+966)' : '🇸🇦 Saudi Arabia (+966)'}</option>
                            <option value="+971">{isRtl ? '🇦🇪 الإمارات (+971)' : '🇦🇪 UAE (+971)'}</option>
                            <option value="+965">{isRtl ? '🇰🇼 الكويت (+965)' : '🇰🇼 Kuwait (+965)'}</option>
                            <option value="+974">{isRtl ? '🇶🇦 قطر (+974)' : '🇶🇦 Qatar (+974)'}</option>
                            <option value="+968">{isRtl ? '🇴🇲 عُمان (+968)' : '🇴🇲 Oman (+968)'}</option>
                            <option value="+973">{isRtl ? '🇧🇭 البحرين (+973)' : '🇧🇭 Bahrain (+973)'}</option>
                            <option value="+962">{isRtl ? '🇯🇴 الأردن (+962)' : '🇯🇴 Jordan (+962)'}</option>
                            <option value="+964">{isRtl ? '🇮🇶 العراق (+964)' : '🇮🇶 Iraq (+964)'}</option>
                            <option value="+1">{isRtl ? '🇺🇸 أمريكا / كندا (+1)' : '🇺🇸 USA / Canada (+1)'}</option>
                            <option value="+44">{isRtl ? '🇬🇧 المملكة المتحدة (+44)' : '🇬🇧 United Kingdom (+44)'}</option>
                            <option value="+">{isRtl ? '🌍 دولي آخر' : '🌍 Other international'}</option>
                          </select>
                        </div>

                        {/* Phone Number with Normalization */}
                        <div>
                          <label className="block text-[0.6875rem] font-bold text-slate-500 dark:text-slate-400 mb-1">
                            {isRtl ? 'رقم الهاتف (محلي أو دولي)' : 'Phone number (local or international)'}
                          </label>
                          <input
                            type="text"
                            value={c.number}
                            placeholder={(isRtl ? 'مثال: 01551007018' : 'e.g. 01551007018')}
                            onChange={(e) => {
                              const rawVal = e.target.value
                              // Auto normalize digits
                              const cleanDigits = rawVal
                                .replace(/[٠-٩]/g, (ch) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)))
                                .replace(/[۰-۹]/g, (ch) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(ch)))
                                .replace(/[^\d+]/g, '')
                              const arr = [...config.contacts]
                              arr[idx].number = cleanDigits
                              const cleanWa = normalizePhoneNumber(cleanDigits)
                              arr[idx].whatsappNumber = cleanWa
                              setConfigField('contacts', arr)
                              if (c.isPrimary && cleanWa) {
                                setConfigField('primaryWhatsapp', cleanWa)
                              }
                            }}
                            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border text-xs font-mono font-bold"
                            dir="ltr"
                          />
                        </div>
                      </div>

                      {/* Toggles: Supports WhatsApp & Visible */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                        <div className="flex items-center gap-6 flex-wrap">
                          <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-700 dark:text-slate-300">
                            <Switch
                              checked={c.whatsappEnabled !== false}
                              onCheckedChange={(checked) => {
                                const arr = [...config.contacts]
                                arr[idx].whatsappEnabled = checked
                                setConfigField('contacts', arr)
                              }}
                            />
                            <span>{isRtl ? 'يدعم محادثة واتساب (إظهار زر wa.me)' : 'Supports WhatsApp chat (show wa.me button)'}</span>
                          </label>

                          <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-700 dark:text-slate-300">
                            <Switch
                              checked={c.visible !== false}
                              onCheckedChange={(checked) => {
                                const arr = [...config.contacts]
                                arr[idx].visible = checked
                                setConfigField('contacts', arr)
                              }}
                            />
                            <span>{isRtl ? 'إظهار في الموقع (الفوتر والتواصل)' : 'Show on site (footer & contact)'}</span>
                          </label>
                        </div>

                        {/* Test Links */}
                        <div className="flex items-center gap-2">
                          <a
                            href={`tel:${c.number.replace(/\s+/g, '')}`}
                            className="px-2 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 hover:bg-sky-100 text-[0.6875rem] font-bold flex items-center gap-1"
                            title={(isRtl ? 'تجربة الاتصال' : 'Test call')}
                          >
                            <Phone className="w-3 h-3" />
                            <span>{isRtl ? 'اتصال' : 'Call'}</span>
                          </a>

                          {c.whatsappEnabled && c.whatsappNumber && (
                            <a
                              href={`https://wa.me/${c.whatsappNumber}`}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 text-[0.6875rem] font-bold flex items-center gap-1"
                              title={(isRtl ? 'تجربة الواتساب' : 'Test WhatsApp')}
                            >
                              <MessageCircle className="w-3 h-3" />
                              <span>{isRtl ? 'واتساب' : 'WhatsApp'}</span>
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            <section className="space-y-4 border-t border-slate-100 pt-6 dark:border-slate-800">
              <h4 className="text-sm font-bold">{isRtl ? 'مواعيد الدعم الفني' : 'Support hours'}</h4>
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                {(['first', 'last'] as const).map(key => (
                  <label key={key} className="text-xs font-bold">
                    {key === 'first' ? (isRtl ? 'من يوم' : 'First day') : (isRtl ? 'إلى يوم' : 'Last day')}
                    <select className="mt-2 block w-full rounded-xl border bg-slate-50 p-2 dark:bg-slate-800"
                      value={hours[key]} onChange={e => changeHours({ [key]: Number(e.target.value) })}>
                      {(isRtl ? supportDays.ar : supportDays.en).map((day, i) => <option key={i} value={i}>{day}</option>)}
                    </select>
                  </label>
                ))}
                {(['start', 'end'] as const).map(key => (
                  <label key={key} className="text-xs font-bold">
                    {key === 'start' ? (isRtl ? 'بداية الدعم' : 'Start time') : (isRtl ? 'نهاية الدعم' : 'End time')}
                    <input type="time" dir="ltr" disabled={hours.allDay}
                      className="mt-2 block w-full min-w-0 rounded-xl border bg-slate-50 p-2 disabled:opacity-50 dark:bg-slate-800"
                      value={hours[key]} onChange={e => changeHours({ [key]: e.target.value })} />
                  </label>
                ))}
              </div>
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={hours.allDay} onChange={e => changeHours({
                  allDay: e.target.checked, start: hours.start || defaultSupportHours.start, end: hours.end || defaultSupportHours.end,
                })} />
                {isRtl ? 'دعم على مدار 24 ساعة في الأيام المحددة' : '24-hour support on selected days'}
              </label>
              <div className="space-y-1 rounded-xl bg-sky-50 p-3 text-xs dark:bg-sky-950">
                <p dir="rtl">أوقات العمل والدعم: {formatSupportHours(hours, true)}</p>
                <p dir="ltr">Support hours: {formatSupportHours(hours, false)}</p>
              </div>
            </section>

            {/* Footer Text Settings */}
            <div className="pt-6 border-t border-slate-100 dark:border-slate-800 space-y-4">
              <h4 className="font-bold text-sm text-slate-800 dark:text-slate-200">
                {isRtl ? 'إعدادات نصوص وحقوق الملكية بالفوتر' : 'Footer text & copyright settings'}
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {isRtl ? 'نص حقوق الملكية في الفوتر (بالعربية)' : 'Footer copyright text (Arabic)'}
                  </label>
                  <input
                    type="text"
                    value={config.footerText}
                    onChange={(e) => setConfigField('footerText', e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {isRtl ? 'نص حقوق الملكية في الفوتر (بالإنجليزية)' : 'Footer copyright text (English)'}
                  </label>
                  <input
                    type="text"
                    value={config.english?.footerText || ''}
                    placeholder="e.g. © 2026 Yalla Clinic. All rights reserved."
                    onChange={(e) => {
                      setConfig((prev) => ({
                        ...prev,
                        english: {
                          ...prev.english,
                          footerText: e.target.value,
                        },
                      }))
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border text-xs"
                    dir="ltr"
                  />
                </div>
              </div>
            </div>
          </section>
        )}

        {/* TAB 12: TRIALS INBOX */}
        {activeTab === 'trials' && (
          <section className="p-6 rounded-3xl bg-white dark:bg-[#081526] border border-sky-100 dark:border-slate-800 shadow-sm space-y-5">
            <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
              <FileText className="w-5 h-5 text-sky-600" />
              <span>{isRtl ? 'طلبات التجربة المجانية الواردة' : 'Incoming free trial requests'} ({trials.length})</span>
            </h3>

            {trials.length === 0 ? (
              <p className="text-center text-xs text-slate-400 py-8">{isRtl ? 'لا توجد طلبات تجربة واردة حالياً' : 'No trial requests yet'}</p>
            ) : (
              <div className="space-y-3">
                {trials.map((tr) => (
                  <div key={tr.id} className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <strong className="text-sm font-black text-slate-900 dark:text-white">
                        {tr.doctorName} — {tr.clinicName}
                      </strong>
                      <span className="font-mono text-slate-400">
                        {new Date(tr.createdAt || Date.now()).toLocaleDateString('ar-EG')}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-4 text-slate-600 dark:text-slate-300">
                      <span>{isRtl ? 'التخصص:' : 'Specialty:'} {tr.specialty}</span>
                      <span>{isRtl ? 'الهاتف:' : 'Phone:'}<strong className="font-mono" dir="ltr">{tr.phone}</strong></span>
                      <span>{isRtl ? 'البريد:' : 'Email:'}<strong className="font-mono" dir="ltr">{tr.email}</strong></span>
                    </div>
                    {tr.notes && (
                      <p className="p-2 rounded-xl bg-white dark:bg-slate-900 border text-slate-700 dark:text-slate-300">
                        {tr.notes}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* PERSISTENT LIVE PREVIEW COMPONENT */}
        <LivePreview config={config} isDirty={isDirty} />
      </div>
    </div>
  )
}
