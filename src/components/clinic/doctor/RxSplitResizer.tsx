'use client'

import { useCallback, useEffect, useState, type RefObject } from 'react'
import { clampRxSplit, RX_SPLIT_DEFAULT, RX_SPLIT_MAX, RX_SPLIT_MIN, RX_SPLIT_STORAGE_KEY } from '@/lib/rx-split'

/**
 * Width (percent) of the Rx writing column next to the live preview.
 * Persisted per browser so the doctor's chosen split survives reloads.
 */
export function useRxSplit() {
  const [split, setSplit] = useState<number>(RX_SPLIT_DEFAULT)

  useEffect(() => {
    let cancelled = false
    // Read after mount so server and first client render match.
    void Promise.resolve().then(() => {
      if (cancelled) return
      try {
        const saved = Number(window.localStorage.getItem(RX_SPLIT_STORAGE_KEY))
        if (Number.isFinite(saved) && saved > 0) setSplit(clampRxSplit(saved))
      } catch {
        /* storage blocked: keep default */
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  const update = useCallback((next: number, persist = false) => {
    const value = clampRxSplit(next)
    setSplit(value)
    if (persist) {
      try {
        window.localStorage.setItem(RX_SPLIT_STORAGE_KEY, String(Math.round(value * 10) / 10))
      } catch {
        /* ignore */
      }
    }
  }, [])

  return [split, update] as const
}

type Props = {
  containerRef: RefObject<HTMLElement | null>
  value: number
  onChange: (next: number, persist?: boolean) => void
  isRtl: boolean
  label: string
}

/**
 * Drag handle between the Rx form and the preview column (desktop only).
 * Pointer drag, keyboard arrows and double-click to reset.
 */
export function RxSplitResizer({ containerRef, value, onChange, isRtl, label }: Props) {
  const [dragging, setDragging] = useState(false)
  const valueFromPointer = useCallback(
    (clientX: number) => {
      const el = containerRef.current
      if (!el) return value
      const rect = el.getBoundingClientRect()
      if (rect.width <= 0) return value
      // The form column is the first grid column: on the right in RTL, on the left in LTR.
      const fromStart = isRtl ? rect.right - clientX : clientX - rect.left
      return (fromStart / rect.width) * 100
    },
    [containerRef, isRtl, value],
  )

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
  }

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return
    onChange(valueFromPointer(event.clientX))
  }

  const finish = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return
    setDragging(false)
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      /* already released */
    }
    onChange(valueFromPointer(event.clientX), true)
  }

  useEffect(() => {
    if (!dragging) return
    const root = document.documentElement
    root.classList.add('yc-rx-resizing')
    return () => root.classList.remove('yc-rx-resizing')
  }, [dragging])

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 5 : 2
    // Arrow pointing away from the form column grows it.
    const growKey = isRtl ? 'ArrowLeft' : 'ArrowRight'
    const shrinkKey = isRtl ? 'ArrowRight' : 'ArrowLeft'
    if (event.key === growKey) onChange(value + step, true)
    else if (event.key === shrinkKey) onChange(value - step, true)
    else if (event.key === 'Home') onChange(RX_SPLIT_MIN, true)
    else if (event.key === 'End') onChange(RX_SPLIT_MAX, true)
    else return
    event.preventDefault()
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={RX_SPLIT_MIN}
      aria-valuemax={RX_SPLIT_MAX}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      title={label}
      data-dragging={dragging || undefined}
      className="yc-rx-resizer"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      onDoubleClick={() => onChange(RX_SPLIT_DEFAULT, true)}
      onKeyDown={onKeyDown}
    >
      <span className="yc-rx-resizer-grip" aria-hidden="true" />
    </div>
  )
}
