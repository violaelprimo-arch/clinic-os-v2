'use client'

import { useState, useEffect, useCallback } from 'react'
import {
  resolveEffectiveWhatsAppPolicy,
  type EffectiveWhatsAppPolicy,
} from '@/lib/whatsapp-policy'

export interface ClinicWhatsAppPolicyState {
  policy: EffectiveWhatsAppPolicy
  loaded: boolean
  sessionStatus: string
  wpSenderMode: string
  refresh: () => Promise<void>
}

interface CachedPolicyData {
  policy: EffectiveWhatsAppPolicy | null
  sessionStatus: string
  wpSenderMode: string
  expiresAt: number
}

const POLICY_TTL_MS = 30_000
const policyCache = new Map<string, CachedPolicyData>()
const policyInFlight = new Map<string, Promise<CachedPolicyData>>()

async function fetchWhatsAppPolicyDedup(slug: string, force = false): Promise<CachedPolicyData> {
  const now = Date.now()
  if (!force) {
    const cached = policyCache.get(slug)
    if (cached && cached.expiresAt > now) return cached
    const pending = policyInFlight.get(slug)
    if (pending) return pending
  }

  const req = (async (): Promise<CachedPolicyData> => {
    const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/whatsapp/policy`, {
      cache: 'no-store',
      credentials: 'same-origin',
    })
    const entry: CachedPolicyData = {
      policy: null,
      sessionStatus: 'unknown',
      wpSenderMode: 'off',
      expiresAt: Date.now() + POLICY_TTL_MS,
    }
    if (res.ok) {
      const data = await res.json()
      if (data?.policy) entry.policy = data.policy
      if (data?.sessionStatus) entry.sessionStatus = String(data.sessionStatus)
      if (data?.wpSender?.mode) entry.wpSenderMode = String(data.wpSender.mode)
    }
    policyCache.set(slug, entry)
    return entry
  })()

  policyInFlight.set(slug, req)
  try {
    return await req
  } finally {
    policyInFlight.delete(slug)
  }
}

export function useClinicWhatsAppPolicy(slug?: string | null, clinic?: any): ClinicWhatsAppPolicyState {
  const [serverPolicy, setServerPolicy] = useState<EffectiveWhatsAppPolicy | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [sessionStatus, setSessionStatus] = useState('unknown')
  const [wpSenderMode, setWpSenderMode] = useState('off')

  const applyData = useCallback((entry: CachedPolicyData) => {
    if (entry.policy) setServerPolicy(entry.policy)
    setSessionStatus(entry.sessionStatus)
    setWpSenderMode(entry.wpSenderMode)
  }, [])

  const refresh = useCallback(async () => {
    if (!slug) return
    try {
      const entry = await fetchWhatsAppPolicyDedup(slug, true)
      applyData(entry)
    } catch {
      // Fall back to resolved clinic metadata cleanly
    } finally {
      setLoaded(true)
    }
  }, [slug, applyData])

  useEffect(() => {
    if (!slug) return
    let cancelled = false
    fetchWhatsAppPolicyDedup(slug, false)
      .then((entry) => {
        if (!cancelled) applyData(entry)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [slug, applyData])

  const fallbackPolicy = resolveEffectiveWhatsAppPolicy({ clinic })
  return {
    policy: serverPolicy || fallbackPolicy,
    loaded,
    sessionStatus,
    wpSenderMode,
    refresh,
  }
}
