'use client'

import { usePathname } from 'next/navigation'
import { ClinicLoading } from '@/components/clinic/ClinicLoading'
import { ClinicAdminBootShell } from '@/components/clinic/ClinicAdminBootShell'

// The root boundary also shows while a clinic route segment resolves. For the
// staff panel it must look like the final shell (sidebar + top bar skeleton),
// otherwise a full-screen spinner flashes between two shell paints.
const STAFF_SHELL = /^\/(clinic\/[^/]+\/)?admin(\/|$)/

export default function GlobalLoading() {
  const pathname = usePathname() || ''
  if (STAFF_SHELL.test(pathname)) return <ClinicAdminBootShell />
  return <ClinicLoading fullScreen size="lg" label="جاري التحميل..." />
}
