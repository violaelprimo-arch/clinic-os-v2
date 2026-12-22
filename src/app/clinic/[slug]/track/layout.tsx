import { PublicFeatureGate } from '@/components/clinic/PublicFeatureGate'

export default async function TrackLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params
  return <PublicFeatureGate slug={slug} feature="liveTracking">{children}</PublicFeatureGate>
}
