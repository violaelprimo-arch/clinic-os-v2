'use client'

import { use } from 'react'
import { DoctorReferrals } from '@/components/clinic/referrals/DoctorReferrals'

/** Doctor-only tab: referral invites ("دعوات الزمالة"). The API enforces the doctor role. */
export default function ReferralsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  return <DoctorReferrals slug={slug} />
}
