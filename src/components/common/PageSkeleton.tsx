'use client'

import React from 'react'
import { useOptionalLanguage } from '@/context/LanguageContext'

type SkeletonVariant = 'dashboard' | 'table' | 'cards' | 'detail'

interface PageSkeletonProps {
  variant?: SkeletonVariant
  className?: string
}

function Block({ className = '' }: { className?: string }) {
  return <div className={`rounded-xl bg-muted/70 dark:bg-white/[0.06] ${className}`} />
}

/**
 * Layout-shaped placeholder shown while a screen loads. It mirrors the real
 * page structure so content appears in place instead of after a spinner.
 * Animation is a CSS pulse that stops under prefers-reduced-motion.
 */
export function PageSkeleton({ variant = 'dashboard', className = '' }: PageSkeletonProps) {
  const lang = useOptionalLanguage()
  const label = lang?.language === 'en' ? 'Loading' : 'جاري التحميل'

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={`w-full space-y-5 p-1 motion-safe:animate-pulse ${className}`}
    >
      <span className="sr-only">{label}</span>

      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2">
          <Block className="h-7 w-48" />
          <Block className="h-4 w-72 max-w-[60vw]" />
        </div>
        <Block className="h-10 w-32 shrink-0" />
      </div>

      {variant === 'dashboard' && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Block key={i} className="h-28" />
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Block className="h-80 lg:col-span-2" />
            <Block className="h-80" />
          </div>
        </>
      )}

      {variant === 'table' && (
        <div className="overflow-hidden rounded-2xl border border-border/60">
          <Block className="h-12 rounded-none" />
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="flex items-center gap-4 border-t border-border/40 px-4 py-3">
              <Block className="h-9 w-9 shrink-0 rounded-full" />
              <Block className="h-4 flex-1" />
              <Block className="hidden h-4 w-24 sm:block" />
              <Block className="h-7 w-20" />
            </div>
          ))}
        </div>
      )}

      {variant === 'cards' && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Block key={i} className="h-40" />
          ))}
        </div>
      )}

      {variant === 'detail' && (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <Block className="h-96" />
          <div className="space-y-4">
            <Block className="h-24" />
            <Block className="h-64" />
          </div>
        </div>
      )}
    </div>
  )
}

export default PageSkeleton
