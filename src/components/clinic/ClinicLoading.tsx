'use client'

import React from 'react'
import { useOptionalLanguage } from '@/context/LanguageContext'
// Keep the frequently shown loader CSS-only so it does not load Framer Motion.

// Loader labels are passed in Arabic across the app; translate them centrally
// so every loading state follows the selected language.
const LOADING_LABELS_EN: Record<string, string> = {
  'جاري التحميل...': 'Loading...',
  'جاري التحقق من صلاحية الوصول...': 'Checking access...',
  'جاري تحميل الحسابات والمالية...': 'Loading accounts and billing...',
  'جاري تحميل محرر الروشتة الطبية...': 'Loading prescription editor...',
  'جاري تحميل ملف المريض...': 'Loading patient record...',
  'جاري تحميل نتائج التحاليل...': 'Loading lab results...',
  'جاري تحميل نظام التحليلات والإحصائيات...': 'Loading analytics...',
  'جارٍ تجهيز لوحة الاستقبال...': 'Preparing reception desk...',
  'جاري تجهيز العيادة...': 'Loading clinic...',
  'جاري تحميل بيانات العيادة...': 'Loading clinic details...',
  'جاري تحميل بوابة المعمل والأشعة...': 'Loading lab and radiology portal...',
  'جاري مزامنة الدور المباشر...': 'Syncing live queue...',
}
const LOADING_LABELS_AR: Record<string, string> = Object.fromEntries(
  Object.entries(LOADING_LABELS_EN).map(([ar, en]) => [en, ar]),
)

interface ClinicLoadingProps {
  label?: string
  fullScreen?: boolean
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

export function ClinicLoading({
  label,
  fullScreen = false,
  size = 'md',
  className = ''
}: ClinicLoadingProps) {
  const lang = useOptionalLanguage()
  // Server HTML is rendered before the saved language is known. When both
  // versions of a label exist, render both and let <html dir> (set by the
  // head script before paint) pick one, so EN users never see an Arabic frame.
  const arLabel = label ? (LOADING_LABELS_AR[label] ?? label) : undefined
  const enLabel = arLabel ? LOADING_LABELS_EN[arLabel] : undefined
  if (label && lang?.language === 'en') label = enLabel ?? label
  const iconSizeClasses = {
    sm: 'w-10 h-10',
    md: 'w-16 h-16',
    lg: 'w-20 h-20'
  }

  const ringSizeClasses = {
    sm: 'w-14 h-14',
    md: 'w-22 h-22',
    lg: 'w-28 h-28'
  }

  const content = (
    <div className={`flex flex-col items-center justify-center gap-4 select-none ${className}`}>
      {/* Icon with Ambient Breathing Glow & Floating Motion */}
      <div className="relative flex items-center justify-center">
        {/* Soft Ambient Cyan/Blue Glow behind Icon */}
        <div className="absolute inset-0 bg-primary/25 dark:bg-[#02CFF3]/30 rounded-full blur-2xl animate-pulse pointer-events-none" />

        {/* Outer Circular Gradient Pulse Ring */}
        <div className={`absolute ${ringSizeClasses[size]} rounded-full border border-primary/20 dark:border-[#02CFF3]/25 animate-ping opacity-25`} />

        {/* Floating Brand Icon */}
        <div className="relative z-10 motion-safe:animate-pulse">
          <img
            src="/brand/yalla-clinic/app-icon.webp"
            alt="Yalla Clinic"
            className={`${iconSizeClasses[size]} rounded-2xl object-contain drop-shadow-[0_8px_20px_rgba(8,124,244,0.35)]`}
          />
        </div>
      </div>

      {/* Loading Spinner & Label */}
      {label && (
        <div className="flex items-center gap-2.5 text-xs sm:text-sm font-bold text-muted-foreground mt-1">
          <div className="w-4 h-4 border-2 border-primary dark:border-[#02CFF3] border-t-transparent rounded-full animate-spin shrink-0" />
          {arLabel && enLabel ? (
            <>
              <span className="tracking-wide text-foreground/80 ltr:hidden" lang="ar">{arLabel}</span>
              <span className="tracking-wide text-foreground/80 rtl:hidden" lang="en">{enLabel}</span>
            </>
          ) : (
            <span className="tracking-wide text-foreground/80">{label}</span>
          )}
        </div>
      )}
    </div>
  )

  if (fullScreen) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4 transition-colors">
        {content}
      </div>
    )
  }

  return content
}
