'use client'

import React, { useEffect, useState } from 'react'
import { useLanguage } from '@/context/LanguageContext'
import { Languages } from 'lucide-react'

export function LanguageToggle({ className = '', variant = 'pill' }: { className?: string; variant?: 'pill' | 'icon' }) {
  const { language, toggleLanguage } = useLanguage()
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  if (!mounted) {
    return (
      <div className={`h-9 ${variant === 'icon' ? 'w-9' : 'w-16'} rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/60 animate-pulse ${className}`} />
    )
  }

  const isAr = language === 'ar'

  if (variant === 'icon') {
    return (
      <button
        type="button"
        onClick={toggleLanguage}
        className={`relative inline-flex items-center justify-center w-9 h-9 rounded-xl transition-all duration-200 cursor-pointer border bg-card border-border text-foreground hover:border-primary/50 hover:text-primary shadow-xs select-none ${className}`}
        title={isAr ? 'Switch to English' : 'التحويل للغة العربية'}
        aria-label={isAr ? 'التحويل للإنجليزية' : 'Switch to Arabic'}
      >
        <span className="text-[0.6875rem] font-black uppercase font-mono">{isAr ? 'EN' : 'AR'}</span>
      </button>
    )
  }

  return (
    <button
      type="button"
      onClick={toggleLanguage}
      className={`inline-flex items-center gap-1.5 h-9 px-2.5 rounded-xl border text-xs font-bold transition-all duration-200 cursor-pointer shadow-xs bg-card border-border text-foreground hover:border-primary/50 hover:text-primary select-none ${className}`}
      title={isAr ? 'Switch to English' : 'التحويل للغة العربية'}
      aria-label={isAr ? 'التحويل للإنجليزية' : 'Switch to Arabic'}
    >
      <Languages className="w-3.5 h-3.5 text-primary" />
      <span className="font-bold">{isAr ? 'English' : 'عربي'}</span>
    </button>
  )
}
