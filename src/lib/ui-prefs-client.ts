'use client'

import { useEffect, useState } from 'react'

/**
 * Shared client cache for /api/clinic/[slug]/ui-prefs: one request per page
 * load feeds the subscription bar, help icons and help menu. The server copy
 * is the source of truth; localStorage only avoids a flash before it answers.
 */
export interface UiPrefsResponse {
  success?: boolean
  prefs?: { subscriptionBarCollapsed?: boolean; showHelpIcons?: boolean }
  settings?: { renewWarningDays?: number; renewDangerDays?: number }
  supportPhone?: string
  bonusItems?: Array<{ days: number; labelAr: string; labelEn: string }>
  vip?: { until: string; originalPackageName: string } | null
}

const cache = new Map<string, Promise<UiPrefsResponse | null>>()
const listeners = new Set<() => void>()
let currentSlug = ''
let showHelp = true

const HELP_KEY = 'yc_show_help_icons'

export function loadUiPrefs(slug: string): Promise<UiPrefsResponse | null> {
  if (!slug) return Promise.resolve(null)
  let p = cache.get(slug)
  if (!p) {
    p = fetch(`/api/clinic/${encodeURIComponent(slug)}/ui-prefs`, { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: UiPrefsResponse | null) => {
        if (json?.success && typeof json.prefs?.showHelpIcons === 'boolean') {
          setShowHelpLocal(json.prefs.showHelpIcons)
        }
        return json?.success ? json : null
      })
      .catch(() => null)
    cache.set(slug, p)
  }
  return p
}

export async function saveUiPref(slug: string, patch: { subscriptionBarCollapsed?: boolean; showHelpIcons?: boolean }) {
  if (typeof patch.showHelpIcons === 'boolean') setShowHelpLocal(patch.showHelpIcons)
  await fetch(`/api/clinic/${encodeURIComponent(slug)}/ui-prefs`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  }).catch(() => null)
}

function setShowHelpLocal(value: boolean) {
  showHelp = value
  try { localStorage.setItem(HELP_KEY, value ? '1' : '0') } catch { /* ignore */ }
  listeners.forEach((fn) => fn())
}

/** Help icons on/off for the signed-in user (default on). */
export function useShowHelpIcons(): boolean {
  const [value, setValue] = useState(true)
  useEffect(() => {
    try {
      const stored = localStorage.getItem(HELP_KEY)
      if (stored === '0') showHelp = false
    } catch { /* ignore */ }
    setValue(showHelp)
    const fn = () => setValue(showHelp)
    listeners.add(fn)
    return () => { listeners.delete(fn) }
  }, [])
  return value
}

export function setUiPrefsSlug(slug: string) {
  if (slug && slug !== currentSlug) {
    currentSlug = slug
    loadUiPrefs(slug)
  }
}
