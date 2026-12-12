'use client'

import dynamic from 'next/dynamic'
import { ClinicLoading } from '@/components/clinic/ClinicLoading'
import { useLanguage } from '@/context/LanguageContext'

function OwnerDashboardLoading() {
  const { isRtl } = useLanguage()
  return (
    <ClinicLoading
      fullScreen
      size="lg"
      label={isRtl ? 'جاري تحميل لوحة إدارة المنصة...' : 'Loading the platform dashboard...'}
    />
  )
}

// Client-only dynamic import ensures zero heavy SSR execution on Cloudflare Workers edge runtime.
// The 5,000+ line Owner Dashboard is loaded client-side after client authentication.
const OwnerDashboardClient = dynamic(() => import('./OwnerDashboardClient'), {
  ssr: false,
  loading: () => <OwnerDashboardLoading />
})

export default function OwnerPage() {
  return <OwnerDashboardClient />
}
