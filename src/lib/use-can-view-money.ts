'use client'

import { useEffect, useState } from 'react'
import { loadClinicProfile } from '@/lib/clinic-profile-client'
import { canProfileViewFinancials } from '@/lib/staff-permissions'

/**
 * True when the signed-in staff account may see money amounts. Starts false
 * so a restricted account never sees a figure flash in before the profile
 * arrives. Doctors and accounts with the accounts/finance permission get true.
 */
export function useCanViewMoney(slug: string | null | undefined): boolean {
  const [allowed, setAllowed] = useState(false)
  useEffect(() => {
    if (!slug) return
    let active = true
    loadClinicProfile(slug)
      .then((profile) => { if (active) setAllowed(canProfileViewFinancials(profile)) })
      .catch(() => { if (active) setAllowed(false) })
    return () => { active = false }
  }, [slug])
  return allowed
}
