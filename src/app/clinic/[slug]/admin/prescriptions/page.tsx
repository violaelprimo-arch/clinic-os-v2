'use client'

import { use } from 'react'
import { PrescriptionEditor } from '@/components/clinic/PrescriptionEditor'

export default function PrescriptionsPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = use(params)
  return <PrescriptionEditor slug={slug} />
}
