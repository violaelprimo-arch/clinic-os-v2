'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, CornerDownLeft, FileText, Loader2, Search, User } from 'lucide-react'
import { Modal } from '@/components/ui/modal'

export interface CommandPaletteNavItem {
  id: string
  name: string
  href?: string
  icon?: React.ComponentType<{ className?: string }>
  target?: string
}

interface PaletteResult {
  key: string
  group: 'page' | 'patient' | 'action'
  label: string
  hint?: string
  href: string
  target?: string
  icon: React.ComponentType<{ className?: string }>
}

interface CommandPaletteProps {
  slug: string
  isRtl: boolean
  navItems: CommandPaletteNavItem[]
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Patient list to search in when it is not the clinic's (the lab portal). */
  patientsHref?: string
}

const normalize = (value: string) =>
  value
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[ً-ٟ]/g, '')
    .trim()

/**
 * Ctrl/Cmd + K quick search: jump to any screen or open a patient record
 * from the keyboard. Patient lookup uses the staff-scoped search API.
 */
export function CommandPalette({ slug, isRtl, navItems, open, onOpenChange, patientsHref }: CommandPaletteProps) {
  const router = useRouter()
  const [query, setQuery] = useState('')
  const [patients, setPatients] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  const [activeRaw, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  // Global shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K' || e.code === 'KeyK')) {
        e.preventDefault()
        onOpenChange(!open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onOpenChange])

  useEffect(() => {
    if (!open) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the palette each time it opens
    setQuery('')
    setPatients([])
    setActive(0)
    const id = window.setTimeout(() => inputRef.current?.focus(), 10)
    return () => window.clearTimeout(id)
  }, [open])

  // Debounced patient search
  useEffect(() => {
    if (!open) return
    const q = query.trim()
    if (q.length < 2) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear stale results for short queries
      setPatients([])
      setLoading(false)
      return
    }
    const controller = new AbortController()
    setLoading(true)
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/clinic/${encodeURIComponent(slug)}/patients/search?q=${encodeURIComponent(q)}`,
          { credentials: 'same-origin', cache: 'no-store', signal: controller.signal },
        )
        const data = await res.json().catch(() => ({}))
        setPatients(Array.isArray(data?.patients) ? data.patients.slice(0, 6) : [])
      } catch (err) {
        if (!(err instanceof Error && err.name === 'AbortError')) setPatients([])
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, 300)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [query, open, slug])

  const results = useMemo<PaletteResult[]>(() => {
    const q = normalize(query)
    const pages: PaletteResult[] = navItems
      .filter((item) => item.href && (!q || normalize(item.name).includes(q)))
      .map((item) => ({
        key: `page-${item.id}`,
        group: 'page',
        label: item.name,
        href: item.href!,
        target: item.target,
        icon: item.icon || FileText,
      }))
    const people: PaletteResult[] = patients.map((p, i) => ({
      key: `patient-${p.id || p.phone || i}`,
      group: 'patient',
      label: p.name || p.patientName || (isRtl ? 'مريض' : 'Patient'),
      hint: [p.phone, p.patientCode].filter(Boolean).join(' • '),
      href: patientsHref
        ? `${patientsHref}?search=${encodeURIComponent(p.patientCode || p.phone || p.name || '')}`
        : `/clinic/${slug}/admin/patients/${encodeURIComponent(p.id || p.phone || '')}`,
      icon: User,
    }))
    const all: PaletteResult[] = query.trim().length >= 2
      ? [{
          key: 'search-all',
          group: 'action',
          label: isRtl ? `دور على "${query.trim()}" في سجل المرضى` : `Search "${query.trim()}" in patient records`,
          href: `${patientsHref || `/clinic/${slug}/admin/patients`}?search=${encodeURIComponent(query.trim())}`,
          icon: Search,
        }]
      : []
    return [...people, ...pages, ...all]
  }, [navItems, patients, query, slug, isRtl, patientsHref])

  // Keep the highlighted row inside the current results without an extra render pass
  const active = Math.min(activeRaw, Math.max(0, results.length - 1))

  const go = useCallback(
    (r: PaletteResult) => {
      onOpenChange(false)
      if (r.target === '_blank') window.open(r.href, '_blank', 'noopener')
      else router.push(r.href)
    },
    [onOpenChange, router],
  )

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((i) => (results.length ? (i + 1) % results.length : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => (results.length ? (i - 1 + results.length) % results.length : 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const r = results[active]
      if (r) go(r)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onOpenChange(false)
    }
  }

  const groupTitle: Record<PaletteResult['group'], string> = {
    patient: isRtl ? 'المرضى' : 'Patients',
    page: isRtl ? 'الشاشات' : 'Screens',
    action: isRtl ? 'بحث' : 'Search',
  }

  let lastGroup: string | null = null

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      size="md"
      mobile="fullscreen"
      showClose={false}
      edge={false}
      initialFocus={inputRef}
      dir={isRtl ? 'rtl' : 'ltr'}
      aria-label={isRtl ? 'بحث سريع' : 'Quick search'}
      className="bg-popover sm:mt-[12vh] sm:max-w-xl"
    >
      <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
        <div className="flex items-center gap-3 border-b border-border px-4">
          {loading ? (
            <Loader2 className="h-5 w-5 shrink-0 animate-spin text-primary" />
          ) : (
            <Search className="h-5 w-5 shrink-0 text-muted-foreground" />
          )}
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
            }}
            placeholder={isRtl ? 'اكتب اسم مريض، تليفون، أو اسم شاشة...' : 'Type a patient, phone, or screen...'}
            className="h-14 w-full bg-transparent text-base font-semibold text-foreground placeholder:text-muted-foreground focus:outline-none"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-list"
            aria-activedescendant={results[active] ? `cp-${results[active].key}` : undefined}
          />
          <kbd className="shrink-0 rounded-md border border-border bg-secondary px-1.5 py-0.5 font-mono text-[0.625rem] font-bold text-muted-foreground">Esc</kbd>
        </div>

        <div ref={listRef} id="command-palette-list" role="listbox" className="max-h-[50vh] overflow-y-auto p-2">
          {results.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm font-bold text-muted-foreground">
              {loading ? (isRtl ? 'بندوّر...' : 'Searching...') : (isRtl ? 'مفيش نتائج' : 'No results')}
            </p>
          ) : (
            results.map((r, index) => {
              const showGroup = r.group !== lastGroup
              lastGroup = r.group
              const Icon = r.icon
              const isActive = index === active
              return (
                <React.Fragment key={r.key}>
                  {showGroup && (
                    <p className="px-3 pb-1 pt-3 text-[0.6875rem] font-black uppercase tracking-wide text-muted-foreground first:pt-1">
                      {groupTitle[r.group]}
                    </p>
                  )}
                  <button
                    type="button"
                    id={`cp-${r.key}`}
                    role="option"
                    aria-selected={isActive}
                    data-index={index}
                    onMouseMove={() => setActive(index)}
                    onClick={() => go(r)}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start transition-colors ${
                      isActive ? 'bg-primary/10 text-foreground' : 'text-foreground/85'
                    }`}
                  >
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${isActive ? 'bg-primary text-white' : 'bg-secondary text-muted-foreground'}`}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold">{r.label}</span>
                      {r.hint && <span className="block truncate font-mono text-[0.6875rem] text-muted-foreground" dir="ltr">{r.hint}</span>}
                    </span>
                    {isActive ? (
                      <CornerDownLeft className="h-4 w-4 shrink-0 text-primary" />
                    ) : (
                      <ArrowLeft className="h-4 w-4 shrink-0 text-muted-foreground/50 ltr:rotate-180" />
                    )}
                  </button>
                </React.Fragment>
              )
            })
          )}
        </div>

        <div className="flex items-center gap-4 border-t border-border bg-secondary/40 px-4 py-2 text-[0.6875rem] font-bold text-muted-foreground">
          <span><kbd className="font-mono">↑↓</kbd> {isRtl ? 'تنقّل' : 'navigate'}</span>
          <span><kbd className="font-mono">Enter</kbd> {isRtl ? 'فتح' : 'open'}</span>
          <span className="ms-auto"><kbd className="font-mono" dir="ltr">Ctrl K</kbd></span>
        </div>
      </div>
    </Modal>
  )
}

export default CommandPalette
