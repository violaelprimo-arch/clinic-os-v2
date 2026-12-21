'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  resolveEffectiveLocation,
  extractCoordsFromLink,
  isValidCoords,
  isPlaceholderAddress,
} from '@/lib/mapsHelper'

export interface BranchLocation {
  lat: number | null
  lng: number | null
  address: string
  mapsLink: string
  /** External link that opens turn-by-turn directions to this branch. */
  directionsUrl: string
  /** Google embed URL for a single-branch map, or null when nothing can be shown. */
  embedUrl: string | null
  /** True when the pin comes from verified coordinates (not an address search). */
  exact: boolean
  /** True while a short Google Maps link is still being resolved. */
  resolving: boolean
}

type Resolved = Record<string, { lat: number; lng: number }>

function mapsLinkFor(branch: any, clinic: any): string {
  // A link for the main clinic must never be silently reused for another branch.
  return branch?.mapsLink || ((branch?.isMain || !branch) ? (clinic?.mapsLink || '') : '')
}

/**
 * Same pin rules as ClinicLocationMap: the branch's Google Maps link is the
 * authority, stored coordinates are only trusted when verified for that link.
 */
export function computeBranchLocation(branch: any, clinic: any, resolved: Resolved, pending: Set<string>): BranchLocation {
  const effective = resolveEffectiveLocation(branch, clinic)
  const link = mapsLinkFor(branch, clinic)
  const direct = link ? extractCoordsFromLink(link) : null
  const fromResolve = link ? resolved[link] : undefined
  const verified =
    branch?.locationVerified === true &&
    String(branch?.verifiedMapsLink || '') === String(link || '') &&
    isValidCoords(Number(branch?.latitude), Number(branch?.longitude))
      ? { lat: Number(branch.latitude), lng: Number(branch.longitude) }
      : null

  const lat = link ? (direct?.lat ?? fromResolve?.lat ?? verified?.lat ?? null) : effective.lat
  const lng = link ? (direct?.lng ?? fromResolve?.lng ?? verified?.lng ?? null) : effective.lng
  const exact = lat !== null && lng !== null
  const address = effective.address
  const mapsLink = link || effective.mapsLink

  const directionsUrl = exact
    ? `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`
    : link || effective.directionsUrl

  const canSearch = !!address && !isPlaceholderAddress(address)
  const embedUrl = exact
    ? `https://maps.google.com/maps?q=${lat},${lng}&t=&z=16&ie=UTF8&iwloc=&output=embed`
    : canSearch
      ? `https://maps.google.com/maps?q=${encodeURIComponent([address, branch?.city || branch?.governorate || 'مصر'].filter(Boolean).join('، '))}&output=embed`
      : null

  return { lat, lng, address, mapsLink, directionsUrl, embedUrl, exact, resolving: !!link && !direct && pending.has(link) }
}

/** Resolves short Google Maps links for every branch once, then computes locations. */
export function useBranchLocations(branches: any[], clinic: any): Record<string, BranchLocation> {
  const [resolved, setResolved] = useState<Resolved>({})
  const [settled, setSettled] = useState<Record<string, true>>({})

  const linksToResolve = useMemo(() => {
    const set = new Set<string>()
    for (const b of branches || []) {
      const link = mapsLinkFor(b, clinic)
      if (link && !extractCoordsFromLink(link)) set.add(link)
    }
    return Array.from(set).sort()
  }, [branches, clinic])

  const key = linksToResolve.join('|')

  useEffect(() => {
    if (linksToResolve.length === 0) return
    let alive = true
    Promise.all(
      linksToResolve.map((url) =>
        fetch(`/api/resolve-maps-coords?url=${encodeURIComponent(url)}`, { cache: 'no-store' })
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => {
            if (!alive || !data?.success || !Number.isFinite(data.lat) || !Number.isFinite(data.lng)) return
            setResolved((prev) => ({ ...prev, [url]: { lat: data.lat, lng: data.lng } }))
          })
          .catch(() => { /* never show a guessed pin */ })
          .finally(() => {
            if (!alive) return
            setSettled((prev) => ({ ...prev, [url]: true }))
          })
      )
    )
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return useMemo(() => {
    const pending = new Set(linksToResolve.filter((url) => !settled[url]))
    const out: Record<string, BranchLocation> = {}
    for (const b of branches || []) out[String(b.id)] = computeBranchLocation(b, clinic, resolved, pending)
    return out
  }, [branches, clinic, resolved, settled, linksToResolve])
}

export function branchPhone(branch: any, clinic: any): string {
  return String(branch?.phone || clinic?.clinicPhone || '').trim()
}

/** International WhatsApp number (Egypt default) or '' when none is set. */
export function branchWhatsapp(branch: any, clinic: any): string {
  const raw = String(branch?.whatsapp || branch?.phone || clinic?.whatsappNumber || clinic?.clinicPhone || '')
  const digits = raw.replace(/[^0-9]/g, '')
  if (!digits) return ''
  return digits.replace(/^0+/, '20')
}
