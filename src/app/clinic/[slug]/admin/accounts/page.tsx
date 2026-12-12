'use client'

import { use } from 'react'
import dynamic from 'next/dynamic'
import { PageSkeleton } from '@/components/common/PageSkeleton'

// Client-only dynamic import ensures zero heavy SSR execution on Cloudflare Workers edge runtime.
const AccountsClient = dynamic(() => import('./AccountsClient'), {
  ssr: false,
  loading: () => <PageSkeleton variant="table" />
})

export default function AccountsPage({ params }: { params: Promise<{ slug: string }> }) {
  const resolvedParams = use(params)
  const slug = resolvedParams.slug

  return <AccountsClient slug={slug} />
}
