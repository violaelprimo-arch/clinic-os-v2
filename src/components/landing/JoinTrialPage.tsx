'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { CalendarCheck2, CheckCircle2, GraduationCap, ShieldCheck, WifiOff } from 'lucide-react'
import { whatsappNumber, type LandingPageConfig } from '@/lib/landing-config'
import { startMetaPixel, trackTrialLead } from '@/lib/meta-pixel'
import { useLanguage } from '@/context/LanguageContext'
import { LanguageToggle } from '@/components/common/LanguageToggle'
import { TrialRequestForm, useTrialRequestFormState } from './TrialRequestForm'
import './landing.css'

/**
 * Standalone page (/join) with the same free-trial form as the landing modal,
 * so the team can send doctors one direct link.
 */
export function JoinTrialPage({ config }: { config: LandingPageConfig }) {
  const { isRtl } = useLanguage()
  const form = useTrialRequestFormState()

  useEffect(() => { startMetaPixel() }, [])
  useEffect(() => {
    if (form.success) trackTrialLead(form.requestNumber || undefined)
  }, [form.success, form.requestNumber])

  const primaryContact =
    config.contacts.find((c) => c.isPrimary && c.whatsappEnabled) ||
    config.contacts.find((c) => c.whatsappEnabled)
  const number = whatsappNumber(primaryContact?.whatsappNumber || config.primaryWhatsapp || '201551007018')
  const whatsappUrl = number ? `https://wa.me/${number}` : 'https://wa.me/201551007018'
  const motionOn =
    config.themeSettings?.enableBackgroundAnimation !== false && config.themeSettings?.motionLevel !== 'none'

  const perks = isRtl
    ? ['بدون كارت فيزا للتجربة', 'تفعيل في نفس اليوم', 'العيادة بتكمل شغل لو النت قطع', 'بننقل مرضاك القدام وندرّب السكرتيرة مجانًا', 'بيانات مرضاك ملكك وتنزلها Excel وقت ما تحب']
    : ['No card needed for the trial', 'Activated the same day', 'Your clinic keeps working if the internet drops', 'We move your old patients and train your receptionist for free', 'Your patient data is yours to download any time']
  const perkIcons = [CheckCircle2, CalendarCheck2, WifiOff, GraduationCap, ShieldCheck]

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="min-h-screen bg-[#050E22] text-white antialiased relative overflow-hidden">
      {motionOn && (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden z-0">
          <div className="landing-aurora" />
          <div className="landing-ambient-orb landing-ambient-orb-1" />
          <div className="landing-ambient-orb landing-ambient-orb-2" />
        </div>
      )}

      <header className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 pt-5 flex items-center justify-between gap-3">
        <Link href="/" aria-label="Yalla Clinic" className="shrink-0">
          <img
            src="/brand/yalla-clinic/logo-dark-bg.webp"
            alt="Yalla Clinic"
            width={150}
            height={40}
            className="h-9 w-auto"
          />
        </Link>
        <LanguageToggle />
      </header>

      <main className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 pt-8 pb-14 grid lg:grid-cols-[1fr_minmax(0,32rem)] gap-8 lg:gap-12 items-start">
        <section className="lg:pt-10 text-center lg:text-start space-y-4">
          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-sky-400/30 bg-sky-500/10 text-sky-200 text-xs font-bold">
            {isRtl ? `${config.trialDaysCount} يوم مجاناً` : `${config.trialDaysCount}-day free trial`}
          </span>
          <h1 className="text-3xl sm:text-4xl font-black leading-tight">
            {isRtl ? 'سجّل عيادتك وابدأ تجربتك المجانية' : 'Register your clinic and start your free trial'}
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed max-w-md mx-auto lg:mx-0">
            {isRtl
              ? 'املأ بيانات العيادة وارفع صورتك وصورة الفرع وحدد الموقع، وفريق Yalla Clinic هيجهز حسابك ويتواصل معاك لتفعيل النظام.'
              : 'Fill in your clinic details, add your photo and a branch photo, pin the location, and the Yalla Clinic team will set up your account and contact you.'}
          </p>
          <ul className="space-y-2 pt-2 inline-block text-start">
            {perks.map((perk, i) => {
              const Icon = perkIcons[i]
              return (
                <li key={perk} className="flex items-center gap-2 text-xs font-bold text-slate-200">
                  <Icon className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{perk}</span>
                </li>
              )
            })}
          </ul>
          <p>
            <Link href="/privacy" className="inline-flex min-h-11 items-center text-xs font-bold text-sky-300 underline underline-offset-4 hover:text-white">
              {isRtl ? 'سياسة الخصوصية وملكية البيانات' : 'Privacy and data ownership'}
            </Link>
          </p>
        </section>

        <section className="rounded-3xl bg-white dark:bg-[#081526] border border-sky-100 dark:border-slate-800 p-5 sm:p-7 shadow-2xl space-y-4 text-slate-900 dark:text-white">
          <div className="space-y-1">
            <h2 className="text-lg sm:text-xl font-black">
              {isRtl
                ? `طلب تجربة مجانية لعيادتك (${config.trialDaysCount} يوماً)`
                : `Request Free Clinic Trial (${config.trialDaysCount} Days)`}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isRtl
                ? 'املأ بيانات العيادة وسيتم تجهيز حسابك فوراً والتواصل معك لتفعيل النظام.'
                : 'Fill in your clinic info and our team will set up your trial workspace immediately.'}
            </p>
          </div>
          <TrialRequestForm form={form} whatsappUrl={whatsappUrl} />
        </section>
      </main>
    </div>
  )
}
