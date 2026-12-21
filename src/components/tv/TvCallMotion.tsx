'use client'

/** Motion pieces of the call panel: rolling code, heartbeat line and the full-screen call moment. */

import React, { useEffect, useState } from 'react'
import { FlaskConical, Stethoscope } from 'lucide-react'
import type { TvDestination } from '@/lib/tv-ticket'

const REEL = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9]

/** The code, with each digit rolling into place like a counter when `roll` is on. */
export function TvRollingCode({ label, roll, className = '', style }: { label: string; roll: boolean; className?: string; style?: React.CSSProperties }) {
  return (
    <div className={`tv-code ${className}`} dir="ltr" style={style} aria-label={label}>
      {Array.from(label).map((char, i) => (
        <span key={i} className={`tv-char ${roll ? 'is-rolling' : ''}`} style={{ '--i': i } as React.CSSProperties} aria-hidden>
          {roll && /\d/.test(char) ? (
            <>
              <span className="tv-char-size">{char}</span>
              <span className="tv-reel" style={{ '--to': 10 + Number(char) } as React.CSSProperties}>
                {REEL.map((digit, n) => <span key={n}>{digit}</span>)}
              </span>
            </>
          ) : (
            <span className="tv-char-fixed">{char}</span>
          )}
        </span>
      ))}
    </div>
  )
}

/** Heartbeat line that draws itself across its box. */
export function TvPulseLine({ className = '' }: { className?: string }) {
  return (
    <svg className={`tv-pulse ${className}`} viewBox="0 0 640 120" preserveAspectRatio="none" aria-hidden>
      <path pathLength={1} d="M0 60H190l18-14 16 14h26l14 18 24-74 26 108 18-52h34l20-18 20 18H640" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

const CLOSE_MS = 700

/** For the first seconds of a call the panel opens over the whole screen, then folds back to its third. */
export function TvCallTakeover({ label, name, destination, message, seconds, portrait }: {
  label: string
  name: string
  destination: TvDestination
  message: string
  seconds: number
  portrait: boolean
}) {
  const [phase, setPhase] = useState<'open' | 'closing' | 'done'>('open')
  useEffect(() => {
    const close = window.setTimeout(() => setPhase('closing'), Math.max(1500, seconds * 1000 - CLOSE_MS))
    const done = window.setTimeout(() => setPhase('done'), Math.max(1500, seconds * 1000 - CLOSE_MS) + CLOSE_MS)
    return () => { window.clearTimeout(close); window.clearTimeout(done) }
  }, [seconds])
  if (phase === 'done') return null

  const Icon = destination === 'lab' ? FlaskConical : Stethoscope
  const room = portrait ? 960 : 1500
  return (
    <div className={`tv-takeover ${phase === 'closing' ? 'is-closing' : ''}`} aria-hidden>
      <i className="tv-takeover-band" />
      <i className="tv-takeover-band" />
      <TvPulseLine />
      <div className="tv-takeover-body">
        <span className="tv-takeover-icon"><Icon strokeWidth={1.8} /></span>
        <TvRollingCode label={label} roll style={{ fontSize: Math.min(portrait ? 320 : 500, Math.floor(room / (label.length * 0.5))) }} />
        {name && <strong>{name}</strong>}
        <p>{message}</p>
      </div>
    </div>
  )
}
