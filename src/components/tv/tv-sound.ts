'use client'

import { useEffect, useRef } from 'react'

const DUCKED_LEVEL = 0.12

/** Media volume right now: lowered while a patient is being called. */
export function tvVolume(volume: number, ducked: boolean): number {
  return ducked ? volume * DUCKED_LEVEL : volume
}

/** Moves a volume smoothly to its target. Returns a cancel function. */
export function rampVolume(from: number, to: number, apply: (value: number) => void, ms = 450): () => void {
  const steps = 9
  let step = 0
  const timer = window.setInterval(() => {
    step += 1
    apply(Math.min(1, Math.max(0, from + ((to - from) * step) / steps)))
    if (step >= steps) window.clearInterval(timer)
  }, ms / steps)
  return () => window.clearInterval(timer)
}

/** Browsers only allow sound after a tap or key press: run `fn` on each one until cancelled. */
export function onUserGesture(fn: () => void): () => void {
  window.addEventListener('pointerup', fn)
  window.addEventListener('keydown', fn)
  return () => {
    window.removeEventListener('pointerup', fn)
    window.removeEventListener('keydown', fn)
  }
}

/** Looping background music. `url` null means silence. */
export function useTvMusic(url: string | null, volume: number, onBlocked: () => void) {
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const volumeRef = useRef(volume)
  const blockedRef = useRef(onBlocked)
  useEffect(() => { blockedRef.current = onBlocked })

  useEffect(() => {
    if (!url) return
    const audio = new Audio(url)
    audio.loop = true
    audio.volume = volumeRef.current
    audioRef.current = audio
    let retry = 0
    const play = () => {
      if (!audio.paused) return
      audio.play().catch((err) => { if (err?.name === 'NotAllowedError') blockedRef.current() })
    }
    // Offline or a failed download: try again in a minute.
    audio.onerror = () => { retry = window.setTimeout(() => { audio.load(); play() }, 60_000) }
    play()
    const off = onUserGesture(play)
    return () => {
      off()
      window.clearTimeout(retry)
      audio.onerror = null
      audio.pause()
      audio.removeAttribute('src')
      audioRef.current = null
    }
  }, [url])

  useEffect(() => {
    volumeRef.current = volume
    const audio = audioRef.current
    return audio ? rampVolume(audio.volume, volume, (v) => { audio.volume = v }) : undefined
  }, [volume])
}
