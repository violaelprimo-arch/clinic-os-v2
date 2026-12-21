'use client'

import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { VitalsPoint } from '@/lib/doctor-case-history'

/*
 * Small-multiple line charts for vital signs across visits (one y-scale per
 * chart, never dual-axis). Brand blue for the primary series, orange for the
 * second (validated pair, ΔE 30+ under CVD). Lines 2px, markers 8px, a
 * crosshair + tooltip on hover/focus, and a table view for every chart.
 */

const BLUE = '#087CF4'
const ORANGE = '#E8590C'

type SeriesKey = 'systolic' | 'diastolic' | 'glucose' | 'weight' | 'pulse'

interface ChartSpec {
  id: string
  title: string
  unit: string
  series: Array<{ key: SeriesKey; label: string; color: string }>
}

function fmtDate(d: string, isRtl: boolean) {
  const [y, m, day] = d.split('-').map(Number)
  if (!y || !m || !day) return d
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString(isRtl ? 'ar-EG' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
}

function niceBounds(values: number[]): [number, number] {
  let min = Math.min(...values)
  let max = Math.max(...values)
  if (min === max) {
    min -= 5
    max += 5
  }
  const pad = (max - min) * 0.15
  return [Math.floor(min - pad), Math.ceil(max + pad)]
}

function MiniChart({ spec, points, isRtl }: { spec: ChartSpec; points: VitalsPoint[]; isRtl: boolean }) {
  const [hover, setHover] = useState<number | null>(null)
  const [showTable, setShowTable] = useState(false)
  const uid = useId()
  const rows = points.filter((p) => spec.series.some((s) => p[s.key] !== null))
  // Draw at the real pixel width so text and markers keep their size on wide screens.
  const [boxW, setBoxW] = useState(320)
  const boxRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = boxRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0]?.contentRect.width || 0)
      if (w > 0) setBoxW(w)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [showTable])
  const W = Math.max(200, boxW)
  const H = 150
  const padX = 14
  const padTop = 12
  const padBottom = 22
  const labelRoom = spec.series.length > 1 ? 58 : 10

  const values = rows.flatMap((p) => spec.series.map((s) => p[s.key]).filter((v): v is number => v !== null))
  if (rows.length === 0 || values.length === 0) {
    return (
      <div className="yc-sec p-4">
        <h4 className="text-xs font-black text-foreground">{spec.title}</h4>
        <p className="mt-6 text-center text-xs font-semibold text-muted-foreground">{isRtl ? 'مفيش قياسات لسه' : 'No readings yet'}</p>
      </div>
    )
  }
  const [lo, hi] = niceBounds(values)
  const plotW = W - padX * 2 - labelRoom
  // Oldest → newest runs in reading direction (right → left in Arabic).
  const xPos = (i: number) => {
    const t = rows.length === 1 ? 0.5 : i / (rows.length - 1)
    return isRtl ? padX + labelRoom + (1 - t) * plotW : padX + t * plotW
  }
  const yPos = (v: number) => padTop + (1 - (v - lo) / (hi - lo)) * (H - padTop - padBottom)

  const latest = rows[rows.length - 1]
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - rect.left) / rect.width) * W
    let best = 0
    let bestD = Infinity
    rows.forEach((_, i) => {
      const d = Math.abs(xPos(i) - x)
      if (d < bestD) {
        bestD = d
        best = i
      }
    })
    setHover(best)
  }
  const onKey = (e: React.KeyboardEvent) => {
    const towardNewer = isRtl ? 'ArrowLeft' : 'ArrowRight'
    const towardOlder = isRtl ? 'ArrowRight' : 'ArrowLeft'
    if (e.key === towardNewer) setHover((h) => Math.min(rows.length - 1, (h ?? rows.length - 1) + 1))
    else if (e.key === towardOlder) setHover((h) => Math.max(0, (h ?? rows.length - 1) - 1))
    else return
    e.preventDefault()
  }
  const active = hover !== null ? rows[hover] : null

  return (
    <div className="yc-sec p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="text-xs font-black text-foreground">{spec.title}</h4>
          <p className="mt-0.5 text-[0.6875rem] font-semibold text-muted-foreground">
            {isRtl ? 'آخر قراءة' : 'Latest'}{' '}
            <bdi className="font-mono font-black text-foreground">
              {spec.series.map((s) => latest[s.key] ?? '—').join('/')}
            </bdi>{' '}
            {spec.unit}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowTable((v) => !v)}
          className="rounded-lg px-2 py-1 text-[0.6875rem] font-bold text-primary hover:bg-primary/10"
          aria-expanded={showTable}
          aria-controls={`${uid}-table`}
        >
          {showTable ? (isRtl ? 'رسم' : 'Chart') : isRtl ? 'جدول' : 'Table'}
        </button>
      </div>

      {spec.series.length > 1 && (
        <div className="mt-2 flex items-center gap-3 text-[0.6875rem] font-bold text-muted-foreground">
          {spec.series.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ background: s.color }} aria-hidden />
              {s.label}
            </span>
          ))}
        </div>
      )}

      {showTable ? (
        <table id={`${uid}-table`} className="mt-3 w-full text-start text-xs">
          <thead>
            <tr className="text-[0.6875rem] text-muted-foreground">
              <th className="py-1 text-start font-bold">{isRtl ? 'التاريخ' : 'Date'}</th>
              {spec.series.map((s) => (
                <th key={s.key} className="py-1 text-start font-bold">{s.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...rows].reverse().map((p) => (
              <tr key={p.date} className="border-t border-border/60">
                <td className="py-1.5 font-semibold text-muted-foreground">{fmtDate(p.date, isRtl)}</td>
                {spec.series.map((s) => (
                  <td key={s.key} className="py-1.5 font-mono font-bold text-foreground">{p[s.key] ?? '—'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div ref={boxRef} className="relative mt-2">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            width={W}
            height={H}
            direction="ltr"
            style={{ direction: 'ltr' }}
            className="block max-w-full touch-none outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg"
            role="img"
            aria-label={`${spec.title}: ${rows.map((p) => `${p.date} ${spec.series.map((s) => p[s.key] ?? '-').join('/')}`).join('، ')}`}
            tabIndex={0}
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
            onFocus={() => setHover(rows.length - 1)}
            onBlur={() => setHover(null)}
            onKeyDown={onKey}
          >
            {/* recessive grid: min / max only */}
            {[lo, hi].map((v) => (
              <g key={v}>
                <line x1={padX} x2={W - padX} y1={yPos(v)} y2={yPos(v)} stroke="currentColor" className="text-border" strokeWidth={1} />
                <text x={isRtl ? W - padX : padX} y={yPos(v) - 3} textAnchor={isRtl ? 'end' : 'start'} className="fill-muted-foreground" fontSize={11} fontWeight={600}>
                  {v}
                </text>
              </g>
            ))}
            {/* first / last date */}
            <text x={xPos(0)} y={H - 6} textAnchor={rows.length === 1 ? 'middle' : isRtl ? 'end' : 'start'} className="fill-muted-foreground" fontSize={11} fontWeight={600}>
              {fmtDate(rows[0].date, isRtl)}
            </text>
            {rows.length > 1 && (
              <text x={xPos(rows.length - 1)} y={H - 6} textAnchor={isRtl ? 'start' : 'end'} className="fill-muted-foreground" fontSize={11} fontWeight={600}>
                {fmtDate(rows[rows.length - 1].date, isRtl)}
              </text>
            )}
            {hover !== null && (
              <line x1={xPos(hover)} x2={xPos(hover)} y1={padTop - 4} y2={H - padBottom} stroke="currentColor" className="text-muted-foreground/50" strokeWidth={1} />
            )}
            {spec.series.map((s) => {
              const pts = rows
                .map((p, i) => (p[s.key] !== null ? { x: xPos(i), y: yPos(p[s.key] as number), i } : null))
                .filter((v): v is { x: number; y: number; i: number } => v !== null)
              const d = pts.map((p, k) => `${k === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
              const last = pts[pts.length - 1]
              return (
                <g key={s.key}>
                  <path d={d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                  {pts.map((p) => (
                    <circle key={p.i} cx={p.x} cy={p.y} r={hover === p.i ? 5 : 4} fill={s.color} stroke="var(--card)" strokeWidth={2} />
                  ))}
                  {spec.series.length > 1 && last && (
                    <text
                      x={isRtl ? last.x - 8 : last.x + 8}
                      y={last.y + 3}
                      textAnchor={isRtl ? 'end' : 'start'}
                      className="fill-foreground"
                      fontSize={11}
                      fontWeight={700}
                    >
                      {s.label}
                    </text>
                  )}
                </g>
              )
            })}
          </svg>
          {active && hover !== null && (
            <div
              className="pointer-events-none absolute top-0 z-10 rounded-xl border border-border bg-popover px-2.5 py-1.5 text-[0.6875rem] shadow-lg"
              style={{ insetInlineStart: `${Math.min(70, Math.max(0, ((isRtl ? W - xPos(hover) : xPos(hover)) / W) * 100 - 15))}%` }}
              role="status"
            >
              <div className="font-bold text-muted-foreground">{fmtDate(active.date, isRtl)}</div>
              {spec.series.map((s) => (
                <div key={s.key} className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: s.color }} aria-hidden />
                  <b className="font-mono text-foreground">{active[s.key] ?? '—'}</b>
                  <span className="text-muted-foreground">{s.label}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function VitalsTrendChart({ points, isRtl }: { points: VitalsPoint[]; isRtl: boolean }) {
  const specs: ChartSpec[] = useMemo(
    () => [
      {
        id: 'bp',
        title: isRtl ? 'الضغط' : 'Blood pressure',
        unit: 'mmHg',
        series: [
          { key: 'systolic', label: isRtl ? 'انقباضي' : 'Systolic', color: BLUE },
          { key: 'diastolic', label: isRtl ? 'انبساطي' : 'Diastolic', color: ORANGE },
        ],
      },
      { id: 'glu', title: isRtl ? 'السكر' : 'Glucose', unit: 'mg/dL', series: [{ key: 'glucose', label: isRtl ? 'السكر' : 'Glucose', color: BLUE }] },
      { id: 'wt', title: isRtl ? 'الوزن' : 'Weight', unit: isRtl ? 'كجم' : 'kg', series: [{ key: 'weight', label: isRtl ? 'الوزن' : 'Weight', color: BLUE }] },
      { id: 'hr', title: isRtl ? 'النبض' : 'Pulse', unit: 'bpm', series: [{ key: 'pulse', label: isRtl ? 'النبض' : 'Pulse', color: BLUE }] },
    ],
    [isRtl],
  )
  if (points.length === 0) {
    return (
      <div className="yc-sec p-5 text-center text-sm font-semibold text-muted-foreground">
        {isRtl ? 'لسه مفيش قياسات متسجلة في زيارات قبل كده.' : 'No vital signs recorded in earlier visits yet.'}
      </div>
    )
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {specs.map((spec) => (
        <MiniChart key={spec.id} spec={spec} points={points} isRtl={isRtl} />
      ))}
    </div>
  )
}

/** Tiny trend line for the case summary (one series, no axes). */
export function VitalsSparkline({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2) return null
  const W = 72
  const H = 22
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const d = values
    .map((v, i) => `${i === 0 ? 'M' : 'L'}${((i / (values.length - 1)) * (W - 6) + 3).toFixed(1)},${(H - 3 - ((v - min) / span) * (H - 6)).toFixed(1)}`)
    .join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={label} className="shrink-0 ltr:scale-x-100 rtl:-scale-x-100">
      <path d={d} fill="none" stroke={BLUE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
