'use client'

import { AdminDashboard } from '@/components/clinic/AdminDashboard'
import { ClinicLoading } from '@/components/clinic/ClinicLoading'
import { useClinicProfile } from '@/context/ClinicProfileContext'

/**
 * The admin layout already verifies the staff session and loads the clinic
 * profile. Reusing it avoids an extra network request, another full-screen
 * loader, and a momentary disappearance of the dashboard on navigation.
 */
export default function AdminPage() {
  const profile = useClinicProfile()

  if (!profile?.clinic) {
    return <ClinicLoading size="sm" label="جارٍ تجهيز لوحة الاستقبال..." />
  }

  return <AdminDashboard clinic={profile.clinic} />
}
