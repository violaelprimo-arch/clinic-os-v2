'use client'

import { use } from 'react'
import dynamic from 'next/dynamic'
import { ClinicLoading } from '@/components/clinic/ClinicLoading'

const DoctorWorkspaceClient = dynamic(() => import('./DoctorWorkspaceClient'), {
  ssr: false,
  loading: () => <ClinicLoading fullScreen size="lg" label="جاري تحميل لوحة الدكتور..." />,
})

export default function DoctorWorkspacePage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = use(params)
  return <DoctorWorkspaceClient slug={slug} />
}
