'use client'

import { AdminDashboard } from '@/components/clinic/AdminDashboard'
import { PageSkeleton } from '@/components/common/PageSkeleton'
import { useClinicProfile } from '@/context/ClinicProfileContext'

/**
 * The admin layout already verifies the staff session and loads the clinic
 * profile. Reusing it avoids an extra network request, another full-screen
 * loader, and a momentary disappearance of the dashboard on navigation.
 */
export default function AdminPage() {
  const profile = useClinicProfile()

  if (!profile?.clinic) {
    return <PageSkeleton variant="dashboard" />
  }

  return <AdminDashboard clinic={profile.clinic} />
}
