'use client'

import React from 'react'
import { ArrowLeft, ArrowRight, CalendarCheck, CheckCircle2, Play, ShieldCheck } from 'lucide-react'
import { useLanguage } from '@/context/LanguageContext'
import { HeroProductPreview } from './HeroProductPreview'

interface LandingHeroSectionProps {
  badge?: string
  title?: string
  highlight?: string
  subtitle?: string
  heroImage?: string
  trialButtonText?: string
  galleryButtonText?: string
  loginButtonText?: string
  loginUrl?: string
  trialDaysCount?: number
  enable3DTilt?: boolean
  enableHero3D?: boolean
  motionLevel?: 'none' | 'subtle' | 'normal' | 'advanced'
  motionSpeed?: 'slow' | 'normal' | 'fast'
  onOpenTrial: () => void
}

/**
 * Landing hero: CMS-driven copy over a dark navy stage, with a lightweight
 * HTML/CSS product preview (replaces the heavier 3D scene).
 */
export function LandingHeroSection({
  badge,
  title,
  highlight,
  subtitle,
  trialButtonText = 'طلب تجربة مجانية',
  galleryButtonText = 'شاهد صور النظام الحقيقية',
  trialDaysCount = 7,
  motionLevel = 'subtle',
  onOpenTrial,
}: LandingHeroSectionProps) {
  const { isRtl } = useLanguage()

  const effectiveTrialText =
    trialButtonText && trialButtonText.trim() ? trialButtonText : isRtl ? 'طلب تجربة مجانية' : 'Request Free Trial'
  const effectiveDaysCount = trialDaysCount && trialDaysCount > 0 ? trialDaysCount : 7

  const scrollToGallery = () => {
    document.getElementById('gallery')?.scrollIntoView({ behavior: 'smooth' })
  }

  return (
    <section
      aria-label={isRtl ? 'القسم الرئيسي' : 'Hero section'}
      className="relative overflow-hidden bg-[#050E22] px-4 pb-24 pt-10 text-white sm:px-6 sm:pt-16 lg:px-8"
    >
      {/* Ambient background: grid + glows (static, GPU-cheap) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.35] [background-image:linear-gradient(rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.04)_1px,transparent_1px)] [background-size:56px_56px] [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_75%)]"
      />
      <div aria-hidden="true" className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[900px] -translate-x-1/2 rounded-full bg-[#087CF4]/25 blur-[120px]" />

      <div className="hero-text-enter relative mx-auto max-w-4xl space-y-6 text-center sm:space-y-7">
        {badge ? (
          <div className="inline-flex items-center gap-2 rounded-full border border-[#02CFF3]/25 bg-white/[0.04] py-1 pe-4 ps-1 text-xs font-bold text-white/80 sm:text-sm">
            <span className="rounded-full bg-[#02CFF3] px-2.5 py-0.5 text-[0.6875rem] font-black text-[#050E22]">
              {isRtl ? 'جديد' : 'New'}
            </span>
            <span>{badge}</span>
          </div>
        ) : (
          <span />
        )}

        <h1 className="text-4xl font-black leading-[1.15] tracking-tight sm:text-6xl lg:text-7xl">
          {title}{' '}
          <span className="bg-gradient-to-r from-[#3BA0FF] via-[#02CFF3] to-[#7FE8FF] bg-clip-text text-transparent">
            {highlight}
          </span>
        </h1>

        <p className="mx-auto max-w-2xl text-base font-medium leading-relaxed text-white/65 sm:text-lg">{subtitle}</p>

        <div className="flex flex-col items-center justify-center gap-3 pt-2 sm:flex-row">
          <button
            type="button"
            onClick={onOpenTrial}
            className="motion-press flex w-full items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-b from-[#1A8BFF] to-[#0A6FE6] px-8 py-4 text-sm font-black text-white shadow-[0_18px_50px_-12px_rgba(8,124,244,0.8)] hover:brightness-110 sm:w-auto sm:text-base"
          >
            <span>{effectiveTrialText}</span>
            {effectiveDaysCount > 0 && (
              <span className="rounded-lg bg-white/20 px-2.5 py-0.5 font-mono text-xs font-bold">
                {effectiveDaysCount} {isRtl ? 'يوم مجاناً' : 'days free'}
              </span>
            )}
            {isRtl ? <ArrowLeft className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={scrollToGallery}
            className="motion-press flex w-full items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/[0.04] px-7 py-4 text-sm font-bold text-white hover:bg-white/[0.08] sm:w-auto sm:text-base"
          >
            <Play className="h-4 w-4 fill-current rtl:rotate-180" />
            <span>{galleryButtonText}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-4 pt-1 text-xs font-bold text-white/50 sm:gap-6">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            {isRtl ? 'بدون كارت فيزا للتجربة' : 'No credit card needed'}
          </span>
          <span className="flex items-center gap-1.5">
            <CalendarCheck className="h-4 w-4 shrink-0 text-[#02CFF3]" />
            {isRtl ? 'تفعيل في نفس اليوم' : 'Same-day activation'}
          </span>
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 shrink-0 text-indigo-300" />
            {isRtl ? 'بيانات المرضى مشفّرة ومعزولة لكل عيادة' : 'Patient data encrypted and isolated per clinic'}
          </span>
        </div>
      </div>

      <div className="relative mt-14 sm:mt-20">
        <HeroProductPreview isRtl={isRtl} animate={motionLevel !== 'none'} />
      </div>

      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-b from-transparent to-[#050E22]" />
    </section>
  )
}

export default LandingHeroSection
