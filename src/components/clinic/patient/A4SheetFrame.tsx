'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'

const SHEET_WIDTH = 794 // A4 at 96 dpi

/**
 * Shows a paper-size sheet (A4 prescription / lab report) scaled to the width
 * of its container, so a document can be read inside a popup or a panel.
 * The sheet itself keeps its real size, which is what PDF capture needs.
 */
export function A4SheetFrame({ children, maxScale = 1 }: { children: ReactNode; maxScale?: number }) {
  const outerRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0.6)
  const [height, setHeight] = useState(1123)

  useEffect(() => {
    const outer = outerRef.current
    const inner = innerRef.current
    if (!outer || !inner) return
    const measure = () => {
      const width = outer.clientWidth
      if (width > 0) setScale(Math.min(maxScale, width / SHEET_WIDTH))
      setHeight(Math.max(inner.scrollHeight, 400))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(outer)
    observer.observe(inner)
    return () => observer.disconnect()
  }, [maxScale])

  return (
    <div ref={outerRef} className="w-full">
      <div className="relative mx-auto overflow-hidden" style={{ width: SHEET_WIDTH * scale, height: height * scale }}>
        <div
          ref={innerRef}
          dir="ltr"
          className="yc-paper absolute top-0 left-0 origin-top-left bg-white shadow-sm"
          style={{ width: SHEET_WIDTH, transform: `scale(${scale})` }}
        >
          {children}
        </div>
      </div>
    </div>
  )
}

/** Turns a rendered sheet into a PDF and opens the browser print dialog for it. */
export async function printSheetElement(element: HTMLElement): Promise<void> {
  const { renderElementToPdfBlob } = await import('@/lib/pdfGenerator')
  const { url } = await renderElementToPdfBlob(element, { format: 'a4', orientation: 'portrait' })
  document.querySelectorAll('iframe[data-yc-sheet-print]').forEach((el) => el.remove())
  const frame = document.createElement('iframe')
  frame.setAttribute('data-yc-sheet-print', 'true')
  Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0', opacity: '0' })
  frame.src = url
  frame.onload = () => {
    try {
      frame.contentWindow?.focus()
      frame.contentWindow?.print()
    } catch {
      // Some browsers block printing a PDF frame: open it in a tab instead.
      window.open(url, '_blank', 'noopener')
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
  document.body.appendChild(frame)
}
