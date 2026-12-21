'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLanguage } from '@/context/LanguageContext'
import { referralCopy } from '@/lib/copy/referrals'
import { shouldShowTour, type TourRecord } from '@/lib/onboarding/tour-state'
import { availableSteps, mainTourFor, pageTourFor, TOURS, type TourDefinition, type TourRole } from '@/lib/onboarding/tours'
import { OnboardingTour, visibleTarget, type ResolvedTourStep } from './OnboardingTour'

export const TOUR_EVENT = 'yc:tour'

/** Ask the host to replay a tour: 'main' or 'page'. */
export function requestTour(kind: 'main' | 'page') {
  window.dispatchEvent(new CustomEvent(TOUR_EVENT, { detail: { kind } }))
}

interface TourHostProps {
  slug: string
  role: TourRole
  displayName: string
  visibleNavIds: string[]
  pathname: string
}

const sessionKey = (key: string) => `yc_tour_seen:${key}`

/**
 * Decides which tour to show: the role's main tour on first visits to the
 * panel, and a short page tour the first time a page with one is opened.
 * Progress is saved per user on the server; a session flag keeps a skipped
 * tour from coming back until the next sign-in.
 */
export function TourHost({ slug, role, displayName, visibleNavIds, pathname }: TourHostProps) {
  const { language } = useLanguage()
  const copy = referralCopy(language).tours
  const [records, setRecords] = useState<Record<string, TourRecord> | null>(null)
  const [active, setActive] = useState<{ tour: TourDefinition; steps: ResolvedTourStep[] } | null>(null)
  const startTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const navSet = useMemo(() => new Set(visibleNavIds), [visibleNavIds])
  const base = `/clinic/${slug}/admin`
  const subPath = pathname.startsWith(base) ? pathname.slice(base.length) : ''

  useEffect(() => {
    let alive = true
    fetch(`/api/clinic/${encodeURIComponent(slug)}/onboarding`, { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => { if (alive) setRecords(json?.success ? json.tours || {} : null) })
      .catch(() => {})
    return () => { alive = false }
  }, [slug])

  const save = useCallback((tourKey: string, action: 'skip' | 'dismiss' | 'complete' | 'reset') => {
    setRecords((prev) => ({ ...(prev || {}), [tourKey]: action === 'reset' ? { status: null, skip_count: 0 }
      : { status: action === 'skip' ? 'skipped' : action === 'dismiss' ? 'dismissed' : 'completed',
          skip_count: (prev?.[tourKey]?.skip_count || 0) + (action === 'skip' ? 1 : 0) } }))
    return fetch(`/api/clinic/${encodeURIComponent(slug)}/onboarding`, {
      method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tourKey, action }),
    }).catch(() => null)
  }, [slug])

  const resolve = useCallback((tour: TourDefinition): ResolvedTourStep[] =>
    availableSteps(tour, role, navSet).flatMap((s) => {
      const text = copy.steps[s.id]
      if (!text) return []
      const title = typeof text.title === 'function' ? text.title(displayName) : text.title
      return [{ id: s.id, selector: s.selector, title, body: text.body }]
    }), [role, navSet, copy, displayName])

  const startWhenReady = useCallback((tour: TourDefinition, requireTarget: boolean) => {
    if (startTimer.current) clearTimeout(startTimer.current)
    let tries = 0
    const attempt = () => {
      const all = resolve(tour)
      const ready = !requireTarget || all.some((s) => s.selector && visibleTarget(s.selector))
      // Steps whose element is not on this screen (hidden feature, phone layout) are left out.
      const steps = ready ? all.filter((s) => !s.selector || visibleTarget(s.selector)) : []
      if (steps.length && ready) { setActive({ tour, steps }); return }
      if (++tries < 12) startTimer.current = setTimeout(attempt, 500)
    }
    startTimer.current = setTimeout(attempt, 700)
  }, [resolve])

  // Automatic start (first visit).
  useEffect(() => {
    if (!records || active) return
    let seen = false
    // Home: the main tour. Other pages: only page tours marked auto; the rest open from the "?".
    const pick = (): TourDefinition | undefined => {
      if (subPath === '' || subPath === '/') return mainTourFor(role)
      const page = pageTourFor(role, subPath)
      return page?.auto ? page : undefined
    }
    const tour = pick()
    if (!tour) return
    try { seen = sessionStorage.getItem(sessionKey(tour.key)) === '1' } catch { /* ignore */ }
    if (seen || !shouldShowTour(records[tour.key])) return
    startWhenReady(tour, tour.kind === 'page')
    return () => { if (startTimer.current) clearTimeout(startTimer.current) }
  }, [records, active, role, subPath, startWhenReady])

  // Replay from the help menu.
  useEffect(() => {
    const onReplay = (e: Event) => {
      const kind = (e as CustomEvent).detail?.kind
      const tour = (kind === 'page' ? pageTourFor(role, subPath) : undefined) || mainTourFor(role)
      if (!tour) return
      save(tour.key, 'reset')
      setActive(null)
      startWhenReady(tour, tour.kind === 'page')
    }
    window.addEventListener(TOUR_EVENT, onReplay)
    return () => window.removeEventListener(TOUR_EVENT, onReplay)
  }, [role, subPath, save, startWhenReady])

  if (!active) return null
  const { tour, steps } = active
  return (
    <OnboardingTour
      key={tour.key}
      steps={steps}
      onClose={(result, dontShow) => {
        try { sessionStorage.setItem(sessionKey(tour.key), '1') } catch { /* ignore */ }
        save(tour.key, dontShow ? 'dismiss' : result === 'complete' ? 'complete' : 'skip')
        setActive(null)
      }}
    />
  )
}

export function hasPageTour(role: TourRole, subPath: string) {
  return Boolean(pageTourFor(role, subPath))
}
export { TOURS }
