'use client'

import { use, useState, useEffect } from 'react'
import { PremiumLanding } from '@/components/clinic/PremiumLanding'
import { DynamicTheme } from '@/components/DynamicTheme'
import { ShieldAlert } from 'lucide-react'
import { useLanguage } from '@/context/LanguageContext'
import { ClinicLoading } from '@/components/clinic/ClinicLoading'

export default function ClinicPage({ params }: { params: Promise<{ slug: string }> }) {
  const resolvedParams = use(params)
  const slug = resolvedParams.slug
  const { isRtl, dir, t } = useLanguage()
  
  const [clinic, setClinic] = useState<any>(null)
  const [liveServices, setLiveServices] = useState<any[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let isCancelled = false
    const isPreviewMode =
      typeof window !== 'undefined' &&
      (window.self !== window.top || new URLSearchParams(window.location.search).get('preview') === '1')

    const hydratePreviewFromLocalStorage = (): any | null => {
      if (!isPreviewMode || typeof window === 'undefined') return null
      try {
        const stored = localStorage.getItem(`clinic_live_preview_${slug}`)
        if (stored) {
          return JSON.parse(stored)
        }
      } catch {}
      return null
    }

    const fetchClinicData = async () => {
      const localDraft = hydratePreviewFromLocalStorage()

      try {
        const res = await fetch(`/api/clinic/${slug}/settings`, { cache: isPreviewMode ? 'no-store' : 'default' })
        if (res.ok) {
          const json = await res.json()
          if (json.success && json.clinic) {
            if (isCancelled) return
            const clinicData = json.clinic

            // Subscription Check (allow Owner/Doctor live preview even if suspended so they can inspect before reactivating)
            if (!isPreviewMode && clinicData.isActive === false) {
              setError(isRtl ? 'العيادة غير موجودة' : 'Clinic Not Found')
              setClinic(null)
              setLoading(false)
              return
            }

            if (!isPreviewMode && clinicData.expirationDate && new Date(clinicData.expirationDate) < new Date()) {
              setError(isRtl ? 'العيادة غير موجودة' : 'Clinic Not Found')
              setClinic(null)
              setLoading(false)
              return
            }

            let finalData = clinicData
            if (isPreviewMode && localDraft) {
              finalData = { ...clinicData, ...localDraft }
              if (localDraft.services && Array.isArray(localDraft.services)) {
                setLiveServices(localDraft.services)
              }
            }

            setError('')
            setClinic(finalData)
            setLoading(false)
            return
          }
        }

        // If previewing an unsaved/new clinic and draft exists in localStorage, render it immediately
        if (isPreviewMode && localDraft) {
          if (isCancelled) return
          setClinic(localDraft)
          if (localDraft.services && Array.isArray(localDraft.services)) {
            setLiveServices(localDraft.services)
          }
          setError('')
          setLoading(false)
          return
        }

        if (slug === 'demo' || isPreviewMode) {
          if (isCancelled) return
          setClinic({
            id: 'demo',
            slug: 'demo',
            clinicName: isRtl ? 'العيادة التخصصية' : 'Specialized Clinic',
            doctorName: isRtl ? 'الطبيب' : 'Physician',
            specialty: isRtl ? 'استشاري الطب المتخصص وعلاج الحالات المتقدمة' : 'Consultant Physician & Specialist',
            heroImage: 'https://images.unsplash.com/photo-1622253692010-333f2da6031d?q=80&w=1000&auto=format&fit=crop',
            clinicPhone: '01012345678',
            clinicAddress: isRtl ? 'شارع التسعين الشمالي، التجمع الخامس، القاهرة' : '90th North St, 5th Settlement, New Cairo',
            primaryColor: '#087CF4',
            isActive: true,
            aiEnabled: true,
            services: [
              { id: '1', name: isRtl ? 'كشف عادي' : 'Standard Examination', price: 250, desc: isRtl ? 'كشف طبي شامل مع تشخيص دقيق' : 'Comprehensive exam with accurate diagnosis', duration: isRtl ? 'حوالي 15 دقيقة' : 'Approx. 15 mins' },
              { id: '2', name: isRtl ? 'استشارة' : 'Consultation', price: 150, desc: isRtl ? 'استشارة ومراجعة تحاليل' : 'Consultation and lab review', duration: isRtl ? 'حوالي 10 دقائق' : 'Approx. 10 mins' },
              { id: '3', name: isRtl ? 'كشف مستعجل' : 'Urgent Examination', price: 400, desc: isRtl ? 'أولوية فورية في الدور والدخول' : 'Immediate queue priority and fast entry', duration: isRtl ? 'كشف فوري مباشر' : 'Immediate entry' },
              { id: '4', name: isRtl ? 'متابعة' : 'Follow-up', price: 100, desc: isRtl ? 'متابعة لحالة سابقة وتعديل الجرعات' : 'Follow-up for previous condition', duration: isRtl ? 'حوالي 10 دقائق' : 'Approx. 10 mins' },
            ]
          })
          setError('')
          setLoading(false)
          return
        }

        if (isCancelled) return
        setError(isRtl ? 'العيادة غير موجودة' : 'Clinic Not Found')
        setClinic(null)
      } catch (err) {
        console.error(err)
        if (isCancelled) return
        setError(isRtl ? 'حدث خطأ أثناء تحميل بيانات العيادة.' : 'Error loading clinic information.')
      } finally {
        if (!isCancelled) setLoading(false)
      }
    }

    fetchClinicData()
    return () => {
      isCancelled = true
    }
  }, [slug, isRtl])

  const [isEmbedded, setIsEmbedded] = useState(false)

  // Real-time synchronization for settings live preview (iframe)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const embedded = window.self !== window.top || new URLSearchParams(window.location.search).get('preview') === '1'
    setIsEmbedded(embedded)
    if (!embedded) return

    // 1. Initial hydration from localStorage
    try {
      const stored = localStorage.getItem(`clinic_live_preview_${slug}`)
      if (stored) {
        const parsed = JSON.parse(stored)
        setClinic((prev: any) => ({ ...(prev || {}), ...parsed }))
        if (parsed.services && Array.isArray(parsed.services)) {
          setLiveServices(parsed.services)
        }
      }
    } catch (e) {}

    // 2. Real-time postMessage listener
    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === 'CLINIC_PREVIEW_UPDATE' && event.data?.data) {
        const update = event.data.data
        setClinic((prev: any) => ({ ...(prev || {}), ...update }))
        setError('')
        setLoading(false)
        if (update.services && Array.isArray(update.services)) {
          setLiveServices(update.services)
        }
      }
    }

    window.addEventListener('message', handleMessage)
    try {
      window.parent?.postMessage({ type: 'CLINIC_PREVIEW_READY' }, '*')
    } catch (e) {}
    return () => window.removeEventListener('message', handleMessage)
  }, [slug])

  useEffect(() => {
    if (!isEmbedded || loading) return
    try {
      if (error || !clinic) {
        window.parent?.postMessage({ type: 'CLINIC_PREVIEW_ERROR', error: error || 'تعذر تحميل العيادة' }, '*')
      } else {
        window.parent?.postMessage({ type: 'CLINIC_PREVIEW_LOADED' }, '*')
      }
    } catch {}
  }, [isEmbedded, loading, error, clinic])

  if (loading) {
    return <ClinicLoading fullScreen size="lg" label={isRtl ? 'جاري تجهيز العيادة...' : 'Loading clinic...'} />
  }

  if (error || !clinic) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background font-sans p-4" dir={dir}>
        <div className="text-center space-y-4 p-8 bg-card text-card-foreground rounded-3xl shadow-xl max-w-md w-full border border-border border-t-4 border-t-destructive">
          <ShieldAlert className="w-16 h-16 text-destructive mx-auto" />
          <h1 className="text-2xl font-bold text-foreground">
            {isRtl ? 'عذراً، لا يمكن الوصول' : 'Access Restricted'}
          </h1>
          <p className="text-muted-foreground text-sm">{error}</p>
        </div>
      </div>
    )
  }

  // Define fallback services if the clinic didn't set any yet
  const services = liveServices || clinic.services || [
    { id: '1', name: isRtl ? 'كشف عام' : 'General Exam', price: 250 },
    { id: '2', name: isRtl ? 'استشارة' : 'Consultation', price: 100 },
    { id: '3', name: isRtl ? 'كشف مستعجل' : 'Urgent Exam', price: 400 }
  ]

  return (
    <>
      <DynamicTheme color={clinic.primaryColor} />
      <PremiumLanding clinic={clinic} services={services} isPreview={isEmbedded} />
    </>
  )
}
