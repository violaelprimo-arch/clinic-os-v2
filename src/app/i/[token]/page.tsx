import type { Metadata } from 'next'
import { ReferralInvitePage } from '@/components/landing/ReferralInvitePage'
import { DEFAULT_LANDING_CONFIG } from '@/lib/landing-config'
import { publicLandingConfig } from '@/lib/server/landing-store'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'دعوة زمالة لعيادتك | Yalla Clinic',
  description: 'زميلك بيرشحلك يالا كلينك: تجربة مجانية أطول وتجهيز عيادتك علينا.',
  robots: { index: false, follow: false },
  openGraph: {
    title: 'دعوة زمالة لعيادتك | Yalla Clinic',
    description: 'زميلك بيرشحلك يالا كلينك: تجربة مجانية أطول وتجهيز عيادتك علينا.',
    siteName: 'Yalla Clinic',
    images: ['/brand/yalla-clinic/app-icon.png'],
    locale: 'ar_EG',
    type: 'website',
  },
}

/** Personal referral landing page: /i/{token}. */
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const config = await publicLandingConfig().catch(() => DEFAULT_LANDING_CONFIG)
  return <ReferralInvitePage token={token} config={config} />
}
