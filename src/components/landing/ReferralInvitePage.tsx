'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { CalendarCheck2, FileText, Gift, Loader2, Quote, Users } from 'lucide-react'
import { whatsappNumber, type LandingPageConfig } from '@/lib/landing-config'
import { useLanguage } from '@/context/LanguageContext'
import { LanguageToggle } from '@/components/common/LanguageToggle'
import { referralCopy } from '@/lib/copy/referrals'
import { TrialRequestForm, useTrialRequestFormState } from './TrialRequestForm'
import './landing.css'

interface InviteData {
  valid: boolean
  reason?: 'not_found' | 'closed' | 'used'
  inviter?: { doctorName: string; specialty: string; clinicName: string; photoUrl: string }
  personalNote?: string
  trialDays?: number
  normalTrialDays: number
}

const bareName = (name: string) => String(name || '').trim().replace(/^(د\s*\.?|دكتور|دكتورة|dr\.?)\s*/i, '')

export function ReferralInvitePage({ token, config }: { token: string; config: LandingPageConfig }) {
  const { language, isRtl } = useLanguage()
  const copy = referralCopy(language).invite
  const form = useTrialRequestFormState()
  const [data, setData] = useState<InviteData | null>(null)
  const formRef = useRef<HTMLElement>(null)

  useEffect(() => {
    let alive = true
    fetch(`/api/referrals/invite/${encodeURIComponent(token)}?open=1`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((json) => { if (alive) setData(json?.success ? json : { valid: false, reason: 'not_found', normalTrialDays: config.trialDaysCount || 7 }) })
      .catch(() => { if (alive) setData({ valid: false, reason: 'not_found', normalTrialDays: config.trialDaysCount || 7 }) })
    return () => { alive = false }
  }, [token, config.trialDaysCount])

  const primaryContact = config.contacts.find((c) => c.isPrimary && c.whatsappEnabled) || config.contacts.find((c) => c.whatsappEnabled)
  const number = whatsappNumber(primaryContact?.whatsappNumber || config.primaryWhatsapp || '201551007018')
  const whatsappUrl = number ? `https://wa.me/${number}` : 'https://wa.me/201551007018'
  const icons = [CalendarCheck2, FileText, Users]

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="min-h-screen bg-[#061A38] text-white antialiased" data-invite-page="">
      <header className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 pt-5 sm:px-6">
        <Link href="/" aria-label="Yalla Clinic" className="shrink-0">
          <img src="/brand/yalla-clinic/logo-dark-bg.webp" alt="Yalla Clinic" width={150} height={40} className="h-9 w-auto" />
        </Link>
        <LanguageToggle />
      </header>

      {!data ? (
        <div className="flex min-h-[60vh] items-center justify-center gap-2 text-sm text-slate-300">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> {copy.loading}
        </div>
      ) : !data.valid ? (
        <main className="mx-auto max-w-lg px-4 py-16 text-center">
          <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/10"><Gift className="h-7 w-7 text-[#77E7FF]" aria-hidden /></span>
          <h1 className="text-2xl font-black">{copy.closedTitle}</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">{copy.closedBody(data.normalTrialDays)}</p>
          <Link href="/join" className="mt-6 inline-flex h-12 items-center rounded-2xl bg-[#087CF4] px-6 text-sm font-black text-white hover:bg-[#0769D1]">
            {copy.closedCta}
          </Link>
        </main>
      ) : (
        <main className="mx-auto grid max-w-5xl items-start gap-8 px-4 pb-14 pt-8 sm:px-6 lg:grid-cols-[1fr_minmax(0,32rem)] lg:gap-12">
          <section className="space-y-5 text-center lg:pt-6 lg:text-start">
            <div className="flex flex-col items-center gap-3 lg:flex-row lg:items-center">
              {data.inviter?.photoUrl ? (
                <img src={data.inviter.photoUrl} alt="" className="h-20 w-20 rounded-2xl border-2 border-[#77E7FF]/40 object-cover" />
              ) : (
                <span className="flex h-20 w-20 items-center justify-center rounded-2xl bg-[#087CF4] text-3xl font-black">{bareName(data.inviter?.doctorName || '').slice(0, 1)}</span>
              )}
              <div>
                <p className="text-lg font-black">د. {bareName(data.inviter?.doctorName || '')}</p>
                {data.inviter?.specialty && <p className="text-xs font-bold text-[#77E7FF]">{data.inviter.specialty}</p>}
              </div>
            </div>
            <h1 className="text-3xl font-black leading-tight sm:text-4xl">{copy.recommends(bareName(data.inviter?.doctorName || ''))}</h1>
            {data.personalNote && (
              <blockquote className="relative rounded-2xl border border-white/10 bg-white/5 p-4 text-sm leading-relaxed text-slate-200">
                <Quote className="absolute -top-2 start-3 h-5 w-5 text-[#77E7FF]" aria-hidden />
                {data.personalNote}
              </blockquote>
            )}
            <p className="inline-flex items-center gap-2 rounded-full border border-[#77E7FF]/30 bg-[#77E7FF]/10 px-4 py-1.5 text-sm font-black text-[#77E7FF]">
              <Gift className="h-4 w-4" aria-hidden /> {copy.offer(data.trialDays || 14)}
            </p>
            <ul className="space-y-3 text-start">
              {copy.benefits.map((b, i) => {
                const Icon = icons[i]
                return (
                  <li key={b.title} className="flex gap-3 rounded-2xl bg-white/5 p-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#087CF4]/20 text-[#77E7FF]"><Icon className="h-4.5 w-4.5" aria-hidden /></span>
                    <span>
                      <span className="block text-sm font-black">{b.title}</span>
                      <span className="block text-xs leading-relaxed text-slate-300">{b.body}</span>
                    </span>
                  </li>
                )
              })}
            </ul>
            <button
              type="button"
              onClick={() => formRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })}
              className="inline-flex h-12 items-center rounded-2xl bg-[#087CF4] px-8 text-base font-black text-white shadow-lg shadow-[#087CF4]/30 hover:bg-[#0769D1] lg:hidden"
            >
              {copy.start}
            </button>
          </section>

          <section ref={formRef} id="invite-form" className="space-y-4 rounded-3xl border border-sky-100 bg-white p-5 text-slate-900 shadow-2xl sm:p-7 dark:border-slate-800 dark:bg-[#081526] dark:text-white">
            <h2 className="text-lg font-black sm:text-xl">{copy.formTitle(data.trialDays || 14)}</h2>
            <TrialRequestForm form={form} whatsappUrl={whatsappUrl} referralToken={token} />
          </section>
        </main>
      )}
    </div>
  )
}
