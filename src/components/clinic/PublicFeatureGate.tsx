'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { EyeOff } from 'lucide-react'
import { useLanguage } from '@/context/LanguageContext'
import { watchPublicClinicProfile } from '@/lib/clinic-profile-client'
import { isClinicFeatureEnabled, type FeatureKey } from '@/lib/feature-flags'

/**
 * Closes a patient page while the platform owner has its feature hidden.
 * Children render right away: the page has its own loading state, and private
 * data is checked again on the server.
 */
export function PublicFeatureGate({ slug, feature, children }: { slug: string; feature: FeatureKey; children: React.ReactNode }) {
  const { isRtl, dir } = useLanguage()
  const [hidden, setHidden] = useState(false)

  useEffect(
    () => watchPublicClinicProfile(slug, (clinic) => setHidden(!isClinicFeatureEnabled(clinic, feature)), () => {}),
    [slug, feature],
  )

  if (!hidden) return children
  return (
    <main dir={dir} className="grid min-h-screen place-items-center bg-[#F4FAFF] p-6 dark:bg-[#050d1a]">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-[#081526]">
        <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-slate-800">
          <EyeOff className="size-5" />
        </span>
        <h1 className="mt-4 text-base font-black text-slate-900 dark:text-white">
          {isRtl ? 'الصفحة دي مش متاحة حالياً' : 'This page is not available right now'}
        </h1>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
          {isRtl ? 'كلم العيادة لو محتاج مساعدة.' : 'Contact the clinic if you need help.'}
        </p>
        <Link href={`/clinic/${slug}`} className="mt-5 inline-flex h-11 w-full items-center justify-center rounded-xl bg-[#087CF4] text-sm font-black text-white hover:bg-[#0769D1]">
          {isRtl ? 'صفحة العيادة' : 'Clinic page'}
        </Link>
      </div>
    </main>
  )
}
