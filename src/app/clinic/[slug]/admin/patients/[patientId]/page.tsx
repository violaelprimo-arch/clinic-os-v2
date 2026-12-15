'use client'

import { use } from 'react'
import dynamic from 'next/dynamic'
import { PageSkeleton } from '@/components/common/PageSkeleton'
import { safeDecodePatientId } from './PatientProfileClient'

// Client-only dynamic import ensures zero heavy SSR execution on Cloudflare Workers edge runtime.
const PatientProfileClient = dynamic(() => import('./PatientProfileClient'), {
  ssr: false,
  loading: () => <PageSkeleton variant="detail" />
})

export { safeDecodePatientId }

// Common Drug Allergies & Chronic Conditions presets
const COMMON_ALLERGIES = ['بنسلين (Penicillin)', 'سلفا (Sulfa)', 'أسبرين (Aspirin)', 'مضادات الالتهاب (NSAIDs)', 'صبغات الأشعة (Contrast Dye)']
const COMMON_CHRONIC = ['ارتفاع ضغط الدم (Hypertension)', 'السكري النوع الثاني (Type 2 Diabetes)', 'حساسية الصدر والربو (Asthma)', 'أمراض القلب (Heart Disease)', 'قصور الكلى (Renal Disease)', 'خمول الغدة الدرقية (Hypothyroidism)']

export default function PatientProfilePage({
  params
}: {
  params: Promise<{ slug: string; patientId: string }>
}) {
  const resolvedParams = use(params)
  const { slug } = resolvedParams
  // Offline, every patient file is served from one stored copy of this page,
  // so the id is read from the address bar (identical to the route param online).
  const fromAddress = typeof window !== 'undefined'
    ? /\/admin\/patients\/([^/?#]+)/.exec(window.location.pathname)?.[1]
    : undefined
  const patientId = fromAddress || resolvedParams.patientId

  return <PatientProfileClient key={patientId} slug={slug} patientId={patientId} />
}
