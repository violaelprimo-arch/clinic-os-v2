'use client'

import React from 'react'

// Deterministic Code-39-like scannable SVG barcode renderer (zero external dependencies)
const CODE39_MAP: Record<string, string> = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn', '9': 'nnwwnnwnn', 'A': 'wnnnnwnnw', 'B': 'nnwnnwnnw',
  'C': 'wnwnnwnnn', 'D': 'nnnnwwnnw', 'E': 'wnnnwwnnn', 'F': 'nnwnwwnnn',
  'G': 'nnnnnwwnw', 'H': 'wnnnnwwnn', 'I': 'nnwnnwwnn', 'J': 'nnnnwwwnn',
  'K': 'wnnnnnnww', 'L': 'nnwnnnnww', 'M': 'wnwnnnnwn', 'N': 'nnnnwnnww',
  'O': 'wnnnwnnwn', 'P': 'nnwnwnnwn', 'Q': 'nnnnnnwww', 'R': 'wnnnnnwwn',
  'S': 'nnwnnnwwn', 'T': 'nnnnwnwwn', 'U': 'wwnnnnnnw', 'V': 'nwwnnnnnw',
  'W': 'wwwnnnnnn', 'X': 'nwnnwnnnw', 'Y': 'wwnnwnnnn', 'Z': 'nwwnwnnnn',
  '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '*': 'nwnnwnwnn',
}

export function BarcodeSvg({
  value,
  height = 44,
  showText = true,
  className = '',
}: {
  value: string
  height?: number
  showText?: boolean
  className?: string
}) {
  const clean = String(value || '0000')
    .toUpperCase()
    .replace(/[^0-9A-Z.\- ]/g, '')
    .slice(0, 24) || '0000'
  const encoded = `*${clean}*`

  const bars: Array<{ x: number; w: number }> = []
  let cursor = 4
  for (const ch of encoded) {
    const pattern = CODE39_MAP[ch] || CODE39_MAP['0']
    for (let i = 0; i < pattern.length; i++) {
      const w = pattern[i] === 'w' ? 3 : 1.2
      if (i % 2 === 0) {
        bars.push({ x: cursor, w })
      }
      cursor += w
    }
    cursor += 1.5
  }
  const totalWidth = Math.ceil(cursor + 4)

  return (
    <div className={`inline-flex flex-col items-center bg-white px-2.5 py-1.5 rounded-lg border border-slate-200 ${className}`}>
      <svg
        viewBox={`0 0 ${totalWidth} ${height}`}
        width={Math.min(240, totalWidth)}
        height={height}
        className="block"
        role="img"
        aria-label={`Barcode ${clean}`}
      >
        <rect x="0" y="0" width={totalWidth} height={height} fill="#ffffff" />
        {bars.map((b, idx) => (
          <rect key={idx} x={b.x} y={2} width={b.w} height={height - 4} fill="#0f172a" />
        ))}
      </svg>
      {showText && (
        <span className="text-[10px] font-mono font-bold tracking-[0.2em] text-slate-800 mt-0.5">
          {clean}
        </span>
      )}
    </div>
  )
}
