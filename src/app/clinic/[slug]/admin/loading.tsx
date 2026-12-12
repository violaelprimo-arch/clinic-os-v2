import { PageSkeleton } from '@/components/common/PageSkeleton'

// Rendered inside the admin layout, so the sidebar and header stay visible
// while the next screen loads.
export default function AdminLoading() {
  return <PageSkeleton variant="dashboard" />
}
