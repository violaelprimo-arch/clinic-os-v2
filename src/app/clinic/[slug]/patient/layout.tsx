import { PublicFeatureGate } from '@/components/clinic/PublicFeatureGate'

export default async function PatientPortalLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params
  return <PublicFeatureGate slug={slug} feature="patientPortal">{children}</PublicFeatureGate>
}
