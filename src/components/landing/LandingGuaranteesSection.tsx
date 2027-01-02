'use client'

import Link from 'next/link'
import { ArrowLeft, Download, FileUp, GraduationCap, Wallet, WifiOff } from 'lucide-react'
import { useLanguage } from '@/context/LanguageContext'
import { GUARANTEES } from '@/lib/copy/guarantees'

const icons = { offline: WifiOff, ownership: Download, transfer: FileUp, training: GraduationCap, accounts: Wallet }

/** Answers the worries doctors raise before trying a new system. */
export function LandingGuaranteesSection() {
  const { isRtl } = useLanguage()
  const lang = isRtl ? 'ar' : 'en'
  const copy = GUARANTEES[lang]
  return (
    <section id="guarantees" className="mx-auto max-w-7xl scroll-mt-20 px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,22rem)_1fr] lg:gap-16">
        <div className="space-y-4 lg:sticky lg:top-28">
          <h2 className="text-2xl font-black leading-tight text-white sm:text-4xl">{copy.title}</h2>
          <p className="text-sm font-medium leading-7 text-slate-300 sm:text-base">{copy.subtitle}</p>
          <Link href="/privacy" className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-sky-300 hover:text-white">
            {copy.link}<ArrowLeft className="h-4 w-4 ltr:rotate-180" aria-hidden="true" />
          </Link>
        </div>
        <dl className="divide-y divide-slate-700/60 border-y border-slate-700/60">
          {copy.items.map((item) => {
            const Icon = icons[item.id]
            return (
              <div key={item.id} className="landing-reveal grid grid-cols-[2.5rem_1fr] gap-x-4 py-6 sm:gap-x-6">
                <Icon className="mt-1 h-7 w-7 text-sky-400" aria-hidden="true" />
                <div>
                  <dt className="text-base font-black text-white sm:text-lg">{item.title}</dt>
                  <dd className="mt-1.5 max-w-prose text-sm leading-7 text-slate-300">{item.body}</dd>
                </div>
              </div>
            )
          })}
        </dl>
      </div>
    </section>
  )
}
