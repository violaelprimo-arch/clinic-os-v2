'use client'

import Link from 'next/link'
import { LanguageToggle } from '@/components/common/LanguageToggle'
import { useLanguage } from '@/context/LanguageContext'
import { PRIVACY } from '@/lib/copy/privacy'

export function PrivacyPage() {
  const { isRtl } = useLanguage()
  const copy = PRIVACY[isRtl ? 'ar' : 'en']
  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="min-h-screen bg-[#050E22] text-white antialiased">
      <header className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 pt-5 sm:px-6">
        <Link href="/" aria-label={copy.home}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/yalla-clinic/logo-dark-bg.webp" alt="Yalla Clinic" width={150} height={40} className="h-9 w-auto" />
        </Link>
        <LanguageToggle />
      </header>
      <main className="mx-auto max-w-3xl px-4 pb-20 pt-12 sm:px-6">
        <h1 className="text-3xl font-black leading-tight sm:text-4xl">{copy.title}</h1>
        <p className="mt-4 text-base leading-8 text-slate-200">{copy.intro}</p>
        <p className="mt-2 text-xs text-slate-400">{copy.updated}</p>
        {copy.sections.map((section) => (
          <section key={section.title} className="mt-10 border-t border-slate-700/60 pt-6">
            <h2 className="text-lg font-black text-white">{section.title}</h2>
            <ul className="mt-3 list-disc space-y-2 ps-5 text-sm leading-7 text-slate-300 marker:text-sky-400">
              {section.points.map((point) => <li key={point}>{point}</li>)}
            </ul>
          </section>
        ))}
        <Link href="/join" className="mt-12 inline-flex min-h-11 items-center rounded-xl bg-[#087CF4] px-6 text-sm font-black text-white hover:bg-[#0769D1]">{copy.cta}</Link>
      </main>
    </div>
  )
}
