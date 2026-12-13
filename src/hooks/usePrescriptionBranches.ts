import { useEffect, useState } from 'react'
import type { Branch } from '@/types/clinic'

const BRANCHES_TTL_MS = 20_000
const branchesCache = new Map<string, { branches: Branch[]; expiresAt: number }>()
const branchesInFlight = new Map<string, Promise<Branch[]>>()

async function fetchBranchesDedup(slug: string): Promise<Branch[]> {
  const now = Date.now()
  const cached = branchesCache.get(slug)
  if (cached && cached.expiresAt > now) return cached.branches
  const pending = branchesInFlight.get(slug)
  if (pending) return pending

  const req = (async () => {
    const response = await fetch(`/api/clinic/${encodeURIComponent(slug)}/branches`, {
      credentials: 'same-origin',
    })
    if (!response.ok) return []
    const { branches } = await response.json()
    const list = Array.isArray(branches) ? branches : []
    branchesCache.set(slug, { branches: list, expiresAt: Date.now() + BRANCHES_TTL_MS })
    return list
  })()

  branchesInFlight.set(slug, req)
  try {
    return await req
  } finally {
    branchesInFlight.delete(slug)
  }
}

export function usePrescriptionBranches(slug: string, enabled = true) {
  const [result, setResult] = useState<{ slug: string; branches: Branch[] }>()
  useEffect(() => {
    if (!slug || !enabled) return
    let cancelled = false
    void fetchBranchesDedup(slug)
      .then((branches) => {
        if (!cancelled) setResult({ slug, branches })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [slug, enabled])
  return result?.slug === slug ? result.branches : undefined
}
