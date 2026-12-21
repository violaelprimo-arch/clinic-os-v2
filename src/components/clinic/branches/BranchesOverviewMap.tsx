'use client'

import React, { useEffect, useRef, useState } from 'react'
import { MapPin, Navigation, ExternalLink, AlertCircle, Plus, Minus, LocateFixed } from 'lucide-react'
import { useLanguage } from '@/context/LanguageContext'
import { isClinicOpenNow } from '@/lib/branchService'
import type { BranchLocation } from './branchLocation'

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
}

export interface BranchesOverviewMapProps {
  clinic: any
  branches: any[]
  locations: Record<string, BranchLocation>
  onOpenBranch?: (branch: any) => void
  className?: string
}

/**
 * One map with a labelled pin for every branch, plus a side list with an
 * external directions button per branch.
 */
export function BranchesOverviewMap({ clinic, branches, locations, onOpenBranch, className = '' }: BranchesOverviewMapProps) {
  const { isRtl, dir, tDynamic } = useLanguage()
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<any>(null)
  const layerRef = useRef<any>(null)
  const markersRef = useRef<Map<string, any>>(new Map())
  const [ready, setReady] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)

  const pinned = branches.filter((b) => locations[String(b.id)]?.exact)
  const pinnedKey = pinned.map((b) => `${b.id}:${locations[String(b.id)].lat},${locations[String(b.id)].lng}:${b.name}:${b.address}`).join('|')
  const anyResolving = branches.some((b) => locations[String(b.id)]?.resolving)
  const branchName = (b: any) => (b?.name ? tDynamic(b.name) : (isRtl ? 'الفرع الرئيسي' : 'Main Branch'))

  // Create the Leaflet map once.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const L = (await import('leaflet')).default
      await import('leaflet/dist/leaflet.css')
      if (cancelled || !containerRef.current || mapRef.current) return
      const map = L.map(containerRef.current, {
        center: [30.0444, 31.2357],
        zoom: 6,
        minZoom: 4,
        maxZoom: 19,
        zoomControl: false,
        scrollWheelZoom: false,
        attributionControl: true,
      })
      L.tileLayer('https://mt{s}.google.com/vt/lyrs=m&hl=' + (isRtl ? 'ar' : 'en') + '&x={x}&y={y}&z={z}', {
        subdomains: ['0', '1', '2', '3'],
        attribution: '&copy; Google Maps',
        maxZoom: 19,
      }).addTo(map)
      layerRef.current = L.layerGroup().addTo(map)
      mapRef.current = map
      setReady(true)
    })().catch((err) => console.warn('Branches map failed to load', err))
    return () => {
      cancelled = true
      mapRef.current?.remove()
      mapRef.current = null
      layerRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // (Re)draw one labelled pin per branch and fit them all in view.
  useEffect(() => {
    if (!ready || !mapRef.current || !layerRef.current) return
    let cancelled = false
    ;(async () => {
      const L = (await import('leaflet')).default
      if (cancelled || !mapRef.current) return
      const layer = layerRef.current
      layer.clearLayers()
      markersRef.current.clear()
      const points: [number, number][] = []
      pinned.forEach((b, index) => {
        const loc = locations[String(b.id)]
        const lat = loc.lat as number
        const lng = loc.lng as number
        points.push([lat, lng])
        const open = b.isOpen !== false
        const icon = L.divIcon({
          className: 'yc-branch-pin',
          html: `<div style="position:relative;width:34px;height:44px;transform:translate(-17px,-44px)">
            <svg viewBox="0 0 24 32" width="34" height="44" style="filter:drop-shadow(0 4px 6px rgba(2,32,71,.35))"><path d="M12 0C5.4 0 0 5.3 0 11.9 0 20.8 12 32 12 32s12-11.2 12-20.1C24 5.3 18.6 0 12 0z" fill="${open ? '#0284c7' : '#e11d48'}"/><circle cx="12" cy="12" r="7.5" fill="#fff"/></svg>
            <span style="position:absolute;top:7px;left:0;width:34px;text-align:center;font:800 13px/18px system-ui,sans-serif;color:${open ? '#0369a1' : '#be123c'}">${index + 1}</span>
          </div>`,
          iconSize: [0, 0],
        })
        const marker = L.marker([lat, lng], { icon, title: String(b.name || '') }).addTo(layer)
        const label = `<div dir="${dir}" style="font-family:inherit;text-align:${isRtl ? 'right' : 'left'};width:max-content;max-width:230px;white-space:normal">
            <div style="font-weight:900;font-size:12px;color:#0f172a;white-space:nowrap">${escapeHtml(branchName(b))}</div>
            ${loc.address ? `<div style="font-weight:600;font-size:11px;color:#475569;margin-top:2px;min-width:150px">${escapeHtml(loc.address)}</div>` : ''}
          </div>`
        marker.bindTooltip(label, { permanent: true, direction: 'top', offset: [0, -46], className: 'yc-branch-label', opacity: 1 })
        marker.on('click', () => setActiveId(String(b.id)))
        markersRef.current.set(String(b.id), marker)
      })
      const map = mapRef.current
      map.invalidateSize()
      if (points.length === 1) map.setView(points[0], 15)
      else if (points.length > 1) map.fitBounds(L.latLngBounds(points), { paddingTopLeft: [50, 120], paddingBottomRight: [50, 30], maxZoom: 15 })
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, pinnedKey, isRtl])

  const focusBranch = (b: any) => {
    const id = String(b.id)
    setActiveId(id)
    const loc = locations[id]
    if (loc?.exact && mapRef.current) {
      mapRef.current.flyTo([loc.lat, loc.lng], 16, { duration: 0.8 })
      markersRef.current.get(id)?.openTooltip()
    }
  }

  const zoom = (delta: number) => mapRef.current?.setZoom(mapRef.current.getZoom() + delta)
  const showAll = () => {
    if (!mapRef.current || pinned.length === 0) return
    import('leaflet').then(({ default: L }) => {
      const pts = pinned.map((b) => [locations[String(b.id)].lat, locations[String(b.id)].lng] as [number, number])
      if (pts.length === 1) mapRef.current.setView(pts[0], 15)
      else mapRef.current.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [50, 120], paddingBottomRight: [50, 30], maxZoom: 15 })
    })
  }

  return (
    <div className={`grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch ${className}`} dir={dir}>
      {/* Map with every branch pinned */}
      <div className="lg:col-span-8 relative rounded-[26px] overflow-hidden border border-border bg-card shadow-lg min-h-[380px] lg:min-h-[480px]">
        <div ref={containerRef} dir="ltr" className="absolute inset-0 z-0" aria-label={isRtl ? 'خريطة فروع العيادة' : 'Clinic branches map'} />
        <div className="absolute top-3 end-3 z-[400] flex flex-col gap-1.5">
          <button type="button" onClick={() => zoom(1)} className="w-9 h-9 rounded-xl bg-white/95 text-slate-700 shadow-md border border-slate-200 flex items-center justify-center hover:bg-white" aria-label={isRtl ? 'تكبير' : 'Zoom in'}>
            <Plus className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => zoom(-1)} className="w-9 h-9 rounded-xl bg-white/95 text-slate-700 shadow-md border border-slate-200 flex items-center justify-center hover:bg-white" aria-label={isRtl ? 'تصغير' : 'Zoom out'}>
            <Minus className="w-4 h-4" />
          </button>
          {pinned.length > 1 && (
            <button type="button" onClick={showAll} className="w-9 h-9 rounded-xl bg-white/95 text-primary shadow-md border border-slate-200 flex items-center justify-center hover:bg-white" aria-label={isRtl ? 'عرض كل الفروع' : 'Show all branches'} title={isRtl ? 'عرض كل الفروع' : 'Show all branches'}>
              <LocateFixed className="w-4 h-4" />
            </button>
          )}
        </div>
        {ready && pinned.length === 0 && (
          <div className="absolute inset-x-4 bottom-4 z-[400] rounded-2xl bg-amber-50/95 border border-amber-200 text-amber-800 text-xs font-bold p-3 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              {anyResolving
                ? (isRtl ? 'جارٍ تحديد مواقع الفروع على الخريطة...' : 'Locating branches on the map...')
                : (isRtl ? 'لم يتم تأكيد إحداثيات الفروع بعد. استخدم زر الاتجاهات بجانب كل فرع.' : 'Branch coordinates are not confirmed yet. Use the directions button next to each branch.')}
            </span>
          </div>
        )}
      </div>

      {/* Side list: directions per branch */}
      <div className="lg:col-span-4 rounded-[26px] border border-border bg-card shadow-lg p-4 flex flex-col">
        <h3 className="text-sm font-black text-foreground px-1 pb-3 border-b border-border flex items-center gap-2">
          <MapPin className="w-4 h-4 text-primary" />
          {isRtl ? `الفروع (${branches.length})` : `Branches (${branches.length})`}
        </h3>
        <ul className="mt-3 space-y-2.5 overflow-y-auto lg:max-h-[400px] pe-1">
          {branches.map((b) => {
            const id = String(b.id)
            const loc = locations[id]
            const pinIndex = pinned.findIndex((p) => String(p.id) === id)
            const open = b.isOpen !== false && isClinicOpenNow(b.weeklySchedule || clinic?.weeklySchedule)
            const active = activeId === id
            return (
              <li key={id} className={`rounded-2xl border p-3 transition-colors ${active ? 'border-primary/60 bg-primary/5' : 'border-border bg-muted/30 hover:bg-muted/50'}`}>
                <button type="button" onClick={() => focusBranch(b)} className="w-full text-start flex items-start gap-2.5 cursor-pointer">
                  <span className={`w-7 h-7 shrink-0 rounded-lg flex items-center justify-center text-xs font-black ${pinIndex >= 0 ? (b.isOpen !== false ? 'bg-sky-600 text-white' : 'bg-rose-600 text-white') : 'bg-muted text-muted-foreground'}`}>
                    {pinIndex >= 0 ? pinIndex + 1 : <MapPin className="w-3.5 h-3.5" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-black text-sm text-foreground">{branchName(b)}</span>
                      <span className={`text-[0.625rem] font-bold px-1.5 py-0.5 rounded-md ${open ? 'bg-emerald-500/10 text-emerald-600' : 'bg-rose-500/10 text-rose-600'}`}>
                        {open ? (isRtl ? 'مفتوح الآن' : 'Open now') : (isRtl ? 'مغلق الآن' : 'Closed now')}
                      </span>
                    </span>
                    {loc?.address && <span className="block text-xs text-muted-foreground font-semibold mt-0.5 leading-relaxed">{loc.address}</span>}
                    {loc && !loc.exact && (
                      <span className="block text-[0.625rem] text-amber-600 font-bold mt-1">
                        {loc.resolving ? (isRtl ? 'جارٍ تحديد الموقع...' : 'Locating...') : (isRtl ? 'غير محدد على الخريطة' : 'Not pinned on the map')}
                      </span>
                    )}
                  </span>
                </button>
                <div className="mt-2.5 flex items-center gap-2">
                  {loc?.directionsUrl && (
                    <a
                      href={loc.directionsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-primary text-white text-xs font-bold shadow-sm hover:bg-primary/90 transition-colors"
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      <span>{isRtl ? 'الاتجاهات' : 'Directions'}</span>
                      <ExternalLink className="w-3 h-3 opacity-70" />
                    </a>
                  )}
                  {onOpenBranch && (
                    <button
                      type="button"
                      onClick={() => onOpenBranch(b)}
                      className="inline-flex items-center justify-center py-2 px-3 rounded-xl border border-border bg-card text-foreground text-xs font-bold hover:bg-muted transition-colors"
                    >
                      {isRtl ? 'التفاصيل' : 'Details'}
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
