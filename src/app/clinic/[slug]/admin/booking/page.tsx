'use client'

import { use, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { PageSkeleton } from '@/components/common/PageSkeleton'

/**
 * The separate in-clinic booking page was replaced by the "حجز جديد" window.
 * Old links and bookmarks land on reception with the window open.
 */
export default function InClinicBookingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const router = useRouter()
  useEffect(() => {
    router.replace(`/clinic/${encodeURIComponent(slug)}/admin?book=1`)
  }, [router, slug])
  return <PageSkeleton />
}
