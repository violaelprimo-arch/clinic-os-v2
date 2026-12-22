'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { registerTranslations } from '@/lib/arabic-to-english'
import { scopeOfLocation, scopeParam, type TranslationEntry } from '@/lib/content-translation'

/** Fired when the owner signs in, because the owner texts need that session. */
export const CONTENT_ACCESS_EVENT = 'yc:content-access'

const POLL_MS = [3000, 5000, 8000, 15000, 30000]

/**
 * In English mode, loads the English of texts that were typed in Arabic and
 * adds them to the dictionary. Returns a number that changes when new
 * translations arrive, so the page renders again with them.
 */
export function useContentTranslations(language: 'ar' | 'en'): number {
  const pathname = usePathname() || '/'
  const scope = typeof window === 'undefined' ? null : scopeOfLocation(window.location.hostname, pathname)
  const param = scope ? scopeParam(scope) : ''
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (language !== 'en' || !param) return
    let stopped = false
    let timer = 0
    const storeKey = `yc_tr_${param}`
    const add = (entries: TranslationEntry[]) => { if (registerTranslations(entries)) setVersion((v) => v + 1) }
    try { add(JSON.parse(sessionStorage.getItem(storeKey) || '[]')) } catch { /* a broken cache is refetched */ }

    const load = async (attempt: number) => {
      const data = await fetch(`/api/content-translations?scope=${encodeURIComponent(param)}`, { credentials: 'same-origin', cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null)
      if (stopped || !Array.isArray(data?.entries)) return
      add(data.entries)
      try { sessionStorage.setItem(storeKey, JSON.stringify(data.entries)) } catch { /* storage full: keep in memory */ }
      if (data.status === 'translating' && attempt < POLL_MS.length) timer = window.setTimeout(() => void load(attempt + 1), POLL_MS[attempt])
    }
    const reload = () => { window.clearTimeout(timer); void load(0) }
    void load(0)
    window.addEventListener(CONTENT_ACCESS_EVENT, reload)
    return () => { stopped = true; window.clearTimeout(timer); window.removeEventListener(CONTENT_ACCESS_EVENT, reload) }
  }, [language, param])

  return version
}
