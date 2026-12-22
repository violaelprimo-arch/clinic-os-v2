'use client'

import { createContext, useContext, type Dispatch, type SetStateAction } from 'react'

export type OwnerTab =
  | 'home'
  | 'clinics'
  | 'doctors'
  | 'packages'
  | 'features'
  | 'add'
  | 'settings'
  | 'landing'
  | 'clinic-requests'
  | 'whatsapp'
  | 'campaigns'
  | 'referrals'

export interface OwnerNavigationContextType {
  activeTab: OwnerTab
  /** Changes the page and records it in the address bar (?tab=), so Back works. */
  setActiveTab: (tab: OwnerTab) => void
  newRequestsCount: number
  setNewRequestsCount: Dispatch<SetStateAction<number>>
}

export const OwnerNavigationContext = createContext<OwnerNavigationContextType | null>(null)

export function useOwnerNavigation() {
  const navigation = useContext(OwnerNavigationContext)
  if (!navigation) throw new Error('Owner navigation provider is missing')
  return navigation
}
