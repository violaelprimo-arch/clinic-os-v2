import { LandingHome } from '@/components/landing/LandingHome'
import { DEFAULT_LANDING_CONFIG } from '@/lib/landing-config'
import { publicLandingConfig } from '@/lib/server/landing-store'

export const dynamic = 'force-dynamic'

export default async function Home() {
  const initialConfig = await publicLandingConfig().catch(() => DEFAULT_LANDING_CONFIG)
  return <LandingHome initialConfig={initialConfig} />
}
