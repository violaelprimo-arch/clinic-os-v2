'use client'

import React, { useEffect, useState } from 'react'
import QRCode from 'qrcode'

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

export function LinearBarcodeSvg({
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
  const clean =
    String(value || '0000')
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
      if (i % 2 === 0) bars.push({ x: cursor, w })
      cursor += w
    }
    cursor += 1.5
  }
  const totalWidth = Math.ceil(cursor + 4)

  return (
    <div className={`inline-flex flex-col items-center bg-white px-2.5 py-1.5 rounded-xl border border-slate-200 ${className}`}>
      <svg
        viewBox={`0 0 ${totalWidth} ${height}`}
        width={Math.min(220, totalWidth)}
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
        <span className="text-[0.625rem] font-mono font-black tracking-[0.18em] text-slate-800 mt-0.5" dir="ltr">
          #{clean}
        </span>
      )}
    </div>
  )
}

function isQrLink(raw: string): boolean {
  return /^https?:\/\/[^\s]{1,240}$/.test(raw)
}

export function PatientQrCode({
  value,
  size = 84,
  showText = true,
  className = '',
}: {
  value: string
  size?: number
  showText?: boolean
  className?: string
}) {
  const raw = String(value || '').trim()
  // Full links (e.g. the signed patient-file link) are encoded as-is;
  // plain codes keep the old strict cleaning.
  const isLink = isQrLink(raw)
  const clean = isLink
    ? raw
    : raw.replace(/[^0-9A-Za-z._-]/g, '').slice(0, 32) || '0000'

  const [svgDataUrl, setSvgDataUrl] = useState<string>('')

  useEffect(() => {
    let active = true
    QRCode.toString(clean, { type: 'svg', margin: 1, width: size, color: { dark: '#0f172a', light: '#ffffff' } })
      .then((svgStr) => {
        if (active) {
          setSvgDataUrl(`data:image/svg+xml;utf8,${encodeURIComponent(svgStr)}`)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [clean, size])

  return (
    <div
      className={`inline-flex flex-col items-center bg-white p-2 rounded-xl border border-slate-200 shadow-2xs ${className}`}
    >
      {svgDataUrl ? (
        <img
          src={svgDataUrl}
          alt={isLink ? 'QR Code' : `QR Code ${clean}`}
          width={size}
          height={size}
          className="block rounded-md"
          loading="eager"
          decoding="sync"
        />
      ) : (
        <div
          style={{ width: size, height: size }}
          className="bg-slate-100 rounded-md flex items-center justify-center text-[0.5625rem] font-mono text-slate-500"
        >
          QR
        </div>
      )}
      {showText && !isLink && (
        <span className="text-[0.6875rem] font-mono font-black tracking-wider text-slate-800 mt-1" dir="ltr">
          #{clean}
        </span>
      )}
    </div>
  )
}

/** Unified patient code badge: renders QR Code (default) or Code39 Barcode based on clinic setting. */
export function BarcodeSvg({
  value,
  height = 44,
  showText = true,
  mode = 'qr',
  className = '',
}: {
  value: string
  height?: number
  showText?: boolean
  mode?: 'qr' | 'barcode'
  className?: string
}) {
  if (mode === 'barcode') {
    return <LinearBarcodeSvg value={value} height={height} showText={showText} className={className} />
  }
  // Links carry more data, so they need a bigger QR to stay easy to scan.
  const size = isQrLink(String(value || '').trim()) ? 132 : Math.max(64, Math.min(120, Math.round(height * 1.8)))
  return <PatientQrCode value={value} size={size} showText={showText} className={className} />
}

export async function generateCodeSvgMarkup(
  value: string,
  mode: 'qr' | 'barcode' = 'qr',
  size = 76,
): Promise<string> {
  if (mode === 'barcode') {
    const clean =
      String(value || '0000')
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
        if (i % 2 === 0) bars.push({ x: cursor, w })
        cursor += w
      }
      cursor += 1.5
    }
    const totalWidth = Math.ceil(cursor + 4)
    const h = Math.max(24, Math.min(44, Math.round(size * 0.45)))
    const rects = bars.map((b) => `<rect x="${b.x}" y="2" width="${b.w}" height="${h - 4}" fill="#0f172a"/>`).join('')
    return `<svg viewBox="0 0 ${totalWidth} ${h}" width="${Math.min(130, totalWidth)}" height="${h}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${totalWidth}" height="${h}" fill="#ffffff"/>${rects}</svg>`
  }
  const cleanQr =
    String(value || '0000')
      .trim()
      .replace(/[^0-9A-Za-z._-]/g, '')
      .slice(0, 32) || '0000'
  return QRCode.toString(cleanQr, {
    type: 'svg',
    margin: 1,
    width: size,
    color: { dark: '#0f172a', light: '#ffffff' },
  })
}
