import type { Metadata } from 'next'
import { JoinTrialPage } from '@/components/landing/JoinTrialPage'
import { DEFAULT_LANDING_CONFIG } from '@/lib/landing-config'
import { publicLandingConfig } from '@/lib/server/landing-store'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'طلب تجربة مجانية لعيادتك | Yalla Clinic',
  description: 'سجّل بيانات عيادتك وابدأ تجربة مجانية لنظام Yalla Clinic لإدارة الحجوزات والدور والروشتات.',
  openGraph: {
    title: 'طلب تجربة مجانية لعيادتك | Yalla Clinic',
    description: 'سجّل بيانات عيادتك وابدأ تجربة مجانية لنظام Yalla Clinic.',
    url: 'https://yalla-clinic.com/join',
    siteName: 'Yalla Clinic',
    images: ['/brand/yalla-clinic/app-icon.png'],
    locale: 'ar_EG',
    type: 'website',
  },
}

/** Shareable direct link to the free-trial / clinic registration form. */
export default async function JoinPage() {
  const config = await publicLandingConfig().catch(() => DEFAULT_LANDING_CONFIG)
  return <JoinTrialPage config={config} />
}
