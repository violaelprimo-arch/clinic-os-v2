'use client'

import React, { useState, useEffect, useRef, useMemo } from 'react'
import { LandingNavbar } from './LandingNavbar'
import { LandingHeroSection } from './LandingHeroSection'
import { LandingStatsSection } from './LandingStatsSection'
import { LandingFeaturesSection } from './LandingFeaturesSection'
import { SystemGalleryCarousel } from './SystemGalleryCarousel'
import { LandingStepsSection } from './LandingStepsSection'
import { LandingGuaranteesSection } from './LandingGuaranteesSection'
import { LandingTestimonialsSection } from './LandingTestimonialsSection'
import { LandingPricingSection } from './LandingPricingSection'
import { LandingFaqSection } from './LandingFaqSection'
import { LandingContactSection } from './LandingContactSection'
import { LandingCtaSection } from './LandingCtaSection'
import { LandingFooter } from './LandingFooter'
import { MessageCircle } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { TrialRequestForm, useTrialRequestFormState } from './TrialRequestForm'
import { autoEnglish } from '@/lib/content-translation'
import { DEFAULT_LANDING_CONFIG, whatsappNumber, type LandingPageConfig } from '@/lib/landing-config'
import { useLanguage } from '@/context/LanguageContext'
import { useScrollReveal } from './useScrollReveal'
import './landing.css'

interface LandingPageContentProps {
  config: LandingPageConfig
  isPreview?: boolean
}

export function LandingPageContent({ config: savedConfig, isPreview = false }: LandingPageContentProps) {
  const config = useMemo(() => autoEnglish(savedConfig, DEFAULT_LANDING_CONFIG), [savedConfig])
  const { isRtl } = useLanguage()
  const [trialOpen, setTrialOpen] = useState(false)
  const [selectedPlanName, setSelectedPlanName] = useState<string>('')

  // Trial form state (kept here so closing the modal keeps typed data)
  const trialForm = useTrialRequestFormState()

  const primaryContact =
    config.contacts.find((c) => c.isPrimary && c.whatsappEnabled) ||
    config.contacts.find((c) => c.whatsappEnabled)
  const number = whatsappNumber(primaryContact?.whatsappNumber || config.primaryWhatsapp || '201551007018')
  const whatsappUrl = number ? `https://wa.me/${number}` : 'https://wa.me/201551007018'

  // Scroll Progress Bar
  useEffect(() => {
    const handleScroll = () => {
      const totalScroll = document.documentElement.scrollHeight - window.innerHeight
      if (totalScroll <= 0) return
      const progress = Math.min(1, Math.max(0, window.scrollY / totalScroll))
      const bar = document.getElementById('landing-scroll-progress')
      if (bar) {
        bar.style.transform = `scaleX(${progress})`
      }
    }
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  // Desktop Ambient Cursor Spotlight
  const cursorRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (
      config.themeSettings?.motionLevel === 'none' ||
      config.themeSettings?.enableBackgroundAnimation === false
    )
      return
    const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0
    if (isTouch) return

    let rafId: number
    let targetX = -1000
    let targetY = -1000
    let curX = -1000
    let curY = -1000

    const onPointerMove = (e: MouseEvent) => {
      targetX = e.clientX
      targetY = e.clientY
    }

    const updateCursor = () => {
      curX += (targetX - curX) * 0.15
      curY += (targetY - curY) * 0.15
      if (cursorRef.current) {
        cursorRef.current.style.left = `${curX}px`
        cursorRef.current.style.top = `${curY}px`
      }
      rafId = requestAnimationFrame(updateCursor)
    }

    window.addEventListener('pointermove', onPointerMove, { passive: true })
    rafId = requestAnimationFrame(updateCursor)

    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      cancelAnimationFrame(rafId)
    }
  }, [config.themeSettings?.motionLevel, config.themeSettings?.enableBackgroundAnimation])

  // Scroll reveal trigger
  useScrollReveal(
    config.themeSettings?.enableSectionMotion !== false &&
      config.themeSettings?.motionLevel !== 'none'
  )

  const vis = config.visibility
  const order = config.sectionOrder || [
    'navbar',
    'hero',
    'stats',
    'features',
    'gallery',
    'steps',
    'guarantees',
    'testimonials',
    'partners',
    'pricing',
    'faq',
    'contact',
    'cta',
    'footer',
  ]

  // Render individual sections based on key
  const renderSectionInner = (sectionKey: string) => {
    switch (sectionKey) {
      case 'navbar':
        if (!vis.showNavbar) return null
        return (
          <LandingNavbar
            key="navbar"
            config={config}
            onOpenTrial={() => {
              setSelectedPlanName('')
              setTrialOpen(true)
            }}
          />
        )

      case 'hero':
        if (!vis.showHero) return null
        return (
          <LandingHeroSection
            key="hero"
            badge={isRtl ? config.heroBadge : config.english.heroBadge || config.heroBadge}
            title={isRtl ? config.heroTitle : config.english.heroTitle || config.heroTitle}
            highlight={isRtl ? config.heroHighlight : config.english.heroHighlight || config.heroHighlight}
            subtitle={isRtl ? config.heroSubtitle : config.english.heroSubtitle || config.heroSubtitle}
            heroImage={config.heroImage}
            trialButtonText={isRtl ? config.trialButtonText : config.english.trialButtonText || config.trialButtonText}
            galleryButtonText={isRtl ? config.galleryButtonText : config.english.galleryButtonText || config.galleryButtonText}
            loginButtonText={isRtl ? config.loginButtonText : config.english.loginButtonText || config.loginButtonText}
            loginUrl={config.loginUrl}
            trialDaysCount={config.trialDaysCount}
            enable3DTilt={config.themeSettings?.enable3DTilt !== false}
            enableHero3D={config.themeSettings?.enableHero3D !== false}
            motionLevel={config.themeSettings?.motionLevel || 'subtle'}
            motionSpeed={config.themeSettings?.motionSpeed || 'normal'}
            onOpenTrial={() => {
              setSelectedPlanName('')
              setTrialOpen(true)
            }}
          />
        )

      case 'stats':
        if (!vis.showStats) return null
        return <LandingStatsSection key="stats" stats={config.stats} />

      case 'features':
        if (!vis.showFeatures) return null
        return <LandingFeaturesSection key="features" features={config.features} />

      case 'gallery': {
        if (!vis.showScreenshots) return null
        // Screenshots the owner hid in the dashboard must never reach the public page.
        const visibleScreenshots = config.screenshots.filter((shot) => shot.visible !== false)
        if (visibleScreenshots.length === 0) return null
        return (
          <SystemGalleryCarousel
            key="gallery"
            screenshots={visibleScreenshots}
            autoplay={config.gallerySettings?.autoplay}
            intervalSeconds={config.gallerySettings?.intervalSeconds}
            sectionTitle={isRtl ? config.demoSectionTitle : config.english.demoSectionTitle || config.demoSectionTitle}
            sectionSubtitle={isRtl ? config.demoSectionSubtitle : config.english.demoSectionSubtitle || config.demoSectionSubtitle}
          />
        )
      }

      case 'steps':
        if (!vis.showSteps) return null
        return <LandingStepsSection key="steps" steps={config.steps} />

      case 'guarantees':
        if (vis.showGuarantees === false) return null
        return <LandingGuaranteesSection key="guarantees" />

      case 'testimonials':
      case 'partners':
        // Testimonials handles both feedbacks and partner client logos smoothly
        if (sectionKey === 'testimonials' && !vis.showFeedback && !vis.showClients) return null
        if (sectionKey === 'partners' && order.includes('testimonials')) return null // avoid duplicate
        return (
          <LandingTestimonialsSection
            key="testimonials"
            feedbacks={config.feedbacks}
            clients={config.clients}
            showFeedback={vis.showFeedback}
            showClients={vis.showClients}
          />
        )

      case 'pricing':
        if (!vis.showPricing) return null
        return (
          <LandingPricingSection
            key="pricing"
            plans={config.pricingPlans}
            onSelectPlan={(plan) => {
              setSelectedPlanName(plan)
              setTrialOpen(true)
            }}
          />
        )

      case 'faq':
        if (!vis.showFaq) return null
        return <LandingFaqSection key="faq" faqItems={config.faqItems} />

      case 'contact':
        if (!vis.showContactForm) return null
        return (
          <LandingContactSection
            key="contact"
            supportHours={config.supportHours}
            contacts={config.contacts}
            primaryWhatsapp={config.primaryWhatsapp}
          />
        )

      case 'cta':
        if (!vis.showTrialBanner) return null
        return (
          <LandingCtaSection
            key="cta"
            trialDaysCount={config.trialDaysCount}
            whatsappUrl={whatsappUrl}
            onOpenTrial={() => {
              setSelectedPlanName('')
              setTrialOpen(true)
            }}
          />
        )

      case 'footer':
        if (!vis.showFooter) return null
        return <LandingFooter key="footer" config={config} />

      default:
        return null
    }
  }

  const renderSection = (sectionKey: string) => {
    const el = renderSectionInner(sectionKey)
    if (!el) return null
    return (
      <div
        key={sectionKey}
        data-section-id={sectionKey}
        onClick={
          isPreview
            ? (e) => {
                e.stopPropagation()
                if (window.parent && window.parent !== window) {
                  window.parent.postMessage(
                    { type: 'section-selected', sectionId: sectionKey },
                    location.origin
                  )
                }
              }
            : undefined
        }
        className={
          isPreview
            ? 'group relative transition-all duration-200 hover:outline-2 hover:outline-sky-500 hover:outline-offset-2 cursor-pointer'
            : undefined
        }
      >
        {isPreview && (
          <div className="absolute top-2 left-2 z-30 opacity-0 group-hover:opacity-100 transition-opacity bg-sky-600 text-white text-[0.625rem] font-bold px-2 py-0.5 rounded shadow pointer-events-none">
            {isRtl ? 'انقر للتعديل:' : 'Click to edit:'} {sectionKey}
          </div>
        )}
        {el}
      </div>
    )
  }

  const motionClass = `motion-${config.themeSettings?.motionLevel || 'subtle'}`
  const speedClass = `speed-${config.themeSettings?.motionSpeed || 'normal'}`
  const radiusClass = config.themeSettings?.borderRadiusPreset || 'rounded-2xl'
  const sectionMotionClass =
    config.themeSettings?.enableSectionMotion === false ? 'no-section-motion' : ''

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className={`dark min-h-screen bg-[#050E22] text-white antialiased relative overflow-hidden ${motionClass} ${speedClass} ${radiusClass} ${sectionMotionClass}`}
    >
      {/* Top Scroll Progress Indicator */}
      <div
        id="landing-scroll-progress"
        aria-hidden="true"
        className="landing-scroll-progress-bar"
      />

      {/* Desktop Ambient Cursor Spotlight */}
      {config.themeSettings?.enableBackgroundAnimation !== false &&
        config.themeSettings?.motionLevel !== 'none' && (
          <div
            ref={cursorRef}
            aria-hidden="true"
            className="landing-cursor-glow hidden lg:block"
          />
        )}

      {/* Multi-Layer Ambient Background: Aurora, Grid & Floating Diffuse Orbs */}
      {config.themeSettings?.enableBackgroundAnimation !== false &&
        config.themeSettings?.motionLevel !== 'none' && (
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 overflow-hidden z-0"
          >
            <div className="landing-aurora" />
            <div className="landing-perspective-grid" />
            <div className="landing-ambient-orb landing-ambient-orb-1" />
            <div className="landing-ambient-orb landing-ambient-orb-2" />
            <div className="landing-ambient-orb landing-ambient-orb-3" />
          </div>
        )}

      {/* Dynamic Ordered Sections */}
      <div className="relative z-10">
        {order.map((key) => renderSection(key))}
      </div>

      {/* Floating WhatsApp Action Button */}
      {vis.showFloatingWhatsapp && (
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noreferrer"
          className="fixed bottom-6 right-6 z-40 w-14 h-14 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white shadow-2xl flex items-center justify-center hover:scale-110 active:scale-95 transition-all cursor-pointer group"
          title={(isRtl ? 'محادثة واتساب مباشرة' : 'Direct WhatsApp chat')}
        >
          <MessageCircle className="w-7 h-7" />
          <span className="sr-only">{isRtl ? 'واتساب' : 'WhatsApp'}</span>
        </a>
      )}

      {/* ============================================================ */}
      {/* FREE TRIAL REQUEST MODAL */}
      {/* ============================================================ */}
      <Dialog open={trialOpen} onOpenChange={setTrialOpen}>
        <DialogContent className="max-w-lg p-6 sm:p-8 rounded-3xl bg-white dark:bg-[#081526] border border-sky-100 dark:border-slate-800 space-y-4">
          <DialogHeader className="text-right">
            <DialogTitle className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
              {isRtl
                ? `طلب تجربة مجانية لعيادتك (${config.trialDaysCount} يوماً)`
                : `Request Free Clinic Trial (${config.trialDaysCount} Days)`}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500 dark:text-slate-400">
              {isRtl
                ? 'املأ بيانات العيادة وسيتم تجهيز حسابك فوراً والتواصل معك لتفعيل النظام.'
                : 'Fill in your clinic info and our team will set up your trial workspace immediately.'}
            </DialogDescription>
          </DialogHeader>

          <TrialRequestForm
            form={trialForm}
            whatsappUrl={whatsappUrl}
            selectedPlanName={selectedPlanName}
            onClearPlan={() => setSelectedPlanName('')}
            onClose={() => setTrialOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}
