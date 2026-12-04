'use client'

import { createContext, useContext, type ReactNode } from 'react'

type ClinicProfileContextValue = {
  clinic: Record<string, any>
}

const ClinicProfileContext = createContext<ClinicProfileContextValue | null>(null)

/**
 * The authenticated admin layout has already fetched the staff-safe clinic
 * profile. Share it with nested pages instead of repeating the same request
 * every time the user opens Reception or Prescriptions.
 */
export function ClinicProfileProvider({
  clinic,
  children,
}: {
  clinic: Record<string, any>
  children: ReactNode
}) {
  return (
    <ClinicProfileContext.Provider value={{ clinic }}>
      {children}
    </ClinicProfileContext.Provider>
  )
}

export function useClinicProfile(): ClinicProfileContextValue | null {
  return useContext(ClinicProfileContext)
}
