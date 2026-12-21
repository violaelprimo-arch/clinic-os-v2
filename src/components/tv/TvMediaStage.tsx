'use client'

/** The large area of the waiting-room screen: promo videos, a photo slideshow, or the doctor's instructions. */

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { BellOff, ClipboardList, Clock, Pill } from 'lucide-react'
import {
  effectiveTvMediaMode,
  resolveTvVideos,
  type TvMediaConfig,
  type TvMediaMode,
  type TvVideoSource,
} from '@/lib/tv-media'
import { onUserGesture, rampVolume } from './tv-sound'

interface SoundProps {
  soundOn: boolean
  /** 0..1, already lowered while a patient is being called. */
  volume: number
  onBlocked: () => void
}

interface VideoProps extends SoundProps {
  /** Replay when it ends (the only video in the list). */
  loop: boolean
  onEnded: () => void
  onError: () => void
}

/** Always calls the newest callback without restarting the effect that uses it. */
function useLatest<T>(value: T) {
  const ref = useRef(value)
  useEffect(() => { ref.current = value })
  return ref
}

function FileVideo({ url, loop, soundOn, volume, onEnded, onError, onBlocked }: VideoProps & { url: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  const blocked = useLatest(onBlocked)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const apply = () => {
      el.muted = !soundOn
      el.play().catch((err) => {
        if (err?.name !== 'NotAllowedError' || el.muted) return
        // The browser refuses sound before the first tap: keep the picture moving.
        el.muted = true
        blocked.current()
        void el.play().catch(() => {})
      })
    }
    apply()
    return soundOn ? onUserGesture(apply) : undefined
  }, [soundOn, url, blocked])

  useEffect(() => {
    const el = ref.current
    return el ? rampVolume(el.volume, volume, (v) => { el.volume = v }) : undefined
  }, [volume])

  return (
    <video ref={ref} src={url} className="tv-fill" autoPlay muted playsInline loop={loop} preload="auto" onEnded={onEnded} onError={onError} />
  )
}

let youTubeApi: Promise<any> | null = null
function loadYouTubeApi(): Promise<any> {
  const w = window as any
  if (w.YT?.Player) return Promise.resolve(w.YT)
  youTubeApi ??= new Promise((resolve, reject) => {
    const previous = w.onYouTubeIframeAPIReady
    w.onYouTubeIframeAPIReady = () => { previous?.(); resolve(w.YT) }
    const script = document.createElement('script')
    script.src = 'https://www.youtube.com/iframe_api'
    script.onerror = () => { youTubeApi = null; script.remove(); reject(new Error('YOUTUBE_API_UNAVAILABLE')) }
    document.head.appendChild(script)
  })
  return youTubeApi
}

const YT_PLAYING = 1
const YT_BUFFERING = 3
const YT_ENDED = 0
const YT_START_TIMEOUT_MS = 20_000

function YouTubeVideo({ id, loop, soundOn, volume, onEnded, onError, onBlocked }: VideoProps & { id: string }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [player, setPlayer] = useState<any>(null)
  const latest = useLatest({ loop, onEnded, onError, onBlocked })

  useEffect(() => {
    let instance: any = null
    let cancelled = false
    let started = false
    const fail = () => { if (!cancelled) latest.current.onError() }
    const timer = window.setTimeout(() => { if (!started) fail() }, YT_START_TIMEOUT_MS)

    loadYouTubeApi().then((YT) => {
      if (cancelled || !hostRef.current) return
      // The API replaces this node with its iframe, so React must not own it.
      const mount = document.createElement('div')
      hostRef.current.replaceChildren(mount)
      instance = new YT.Player(mount, {
        width: '100%',
        height: '100%',
        videoId: id,
        host: 'https://www.youtube-nocookie.com',
        playerVars: { autoplay: 1, mute: 1, controls: 0, disablekb: 1, fs: 0, rel: 0, playsinline: 1, iv_load_policy: 3, origin: window.location.origin },
        events: {
          onReady: () => {
            if (cancelled) return
            instance.playVideo()
            setPlayer(instance)
          },
          onStateChange: (event: any) => {
            if (cancelled) return
            if (event.data === YT_PLAYING) started = true
            if (event.data !== YT_ENDED) return
            if (latest.current.loop) { instance.seekTo(0, true); instance.playVideo() } else latest.current.onEnded()
          },
          // Removed, private, or embedding not allowed by its owner.
          onError: fail,
        },
      })
    }).catch(fail)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
      setPlayer(null)
      try { instance?.destroy?.() } catch {}
    }
  }, [id, latest])

  useEffect(() => {
    if (!player) return
    let check = 0
    const apply = () => {
      if (!soundOn) { player.mute(); return }
      player.unMute()
      player.playVideo()
      window.clearTimeout(check)
      // YouTube pauses instead of rejecting when the browser refuses sound.
      check = window.setTimeout(() => {
        const state = player.getPlayerState?.()
        if (state === YT_PLAYING || state === YT_BUFFERING) return
        player.mute()
        player.playVideo()
        latest.current.onBlocked()
      }, 1800)
    }
    apply()
    const off = soundOn ? onUserGesture(apply) : undefined
    return () => { window.clearTimeout(check); off?.() }
  }, [player, soundOn, latest])

  useEffect(() => {
    if (!player) return
    return rampVolume((player.getVolume?.() ?? 100) / 100, volume, (v) => player.setVolume(Math.round(v * 100)))
  }, [player, volume])

  return <div ref={hostRef} className="tv-fill tv-youtube" />
}

const RETRY_FAILED_MS = 5 * 60_000

/** Failed items are skipped, then tried again later (the network may be back). */
function useFailedItems(resetKey: string) {
  const [state, setState] = useState<{ key: string; failed: string[] }>({ key: resetKey, failed: [] })
  const failed = state.key === resetKey ? state.failed : []
  useEffect(() => {
    if (!failed.length) return
    const timer = window.setTimeout(() => setState({ key: resetKey, failed: [] }), RETRY_FAILED_MS)
    return () => window.clearTimeout(timer)
  }, [failed.length, resetKey])
  const markFailed = (item: string) =>
    setState((s) => ({ key: resetKey, failed: [...(s.key === resetKey ? s.failed : []), item] }))
  return { failed, markFailed }
}

const videoKey = (v: TvVideoSource) => (v.kind === 'youtube' ? v.id : v.url)

function VideoPlaylist({ videos, onFailed, ...sound }: SoundProps & { videos: TvVideoSource[]; onFailed: (key: string) => void }) {
  const [turn, setTurn] = useState(0)
  const video = videos[turn % videos.length]
  const key = videoKey(video)
  const shared = {
    ...sound,
    loop: videos.length === 1,
    onEnded: () => setTurn((n) => n + 1),
    onError: () => onFailed(key),
  }
  return video.kind === 'youtube'
    ? <YouTubeVideo key={`${turn}-${key}`} id={video.id} {...shared} />
    : <FileVideo key={`${turn}-${key}`} url={video.url} {...shared} />
}

function Slideshow({ images, media, still, onFailed }: { images: string[]; media: TvMediaConfig; still: boolean; onFailed: (url: string) => void }) {
  const [turn, setTurn] = useState(0)
  const { slideSeconds, slideTransition, imageFit } = media
  const effect = still ? 'none' : slideTransition

  useEffect(() => {
    if (images.length < 2) return
    const timer = window.setInterval(() => setTurn((n) => n + 1), slideSeconds * 1000)
    return () => window.clearInterval(timer)
  }, [images.length, slideSeconds])

  // The previous photo stays underneath while the new one comes in; the next one is preloaded.
  const layers = [turn - 1, turn].filter((n) => n >= 0)
  return (
    <>
      {layers.map((n) => {
        const url = images[n % images.length]
        return (
          <div key={n} className={`tv-fill tv-slide ${n === turn ? `tv-slide-${effect}` : ''}`}>
            {imageFit === 'contain' && <img src={url} alt="" className="tv-fill tv-slide-backdrop" referrerPolicy="no-referrer" />}
            <img
              src={url}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => onFailed(url)}
              className={`tv-fill ${effect === 'zoom' ? 'tv-kenburns' : ''}`}
              style={{ objectFit: imageFit, animationDuration: `${slideSeconds + 2}s` }}
            />
          </div>
        )
      })}
      {images.length > 1 && <img src={images[(turn + 1) % images.length]} alt="" className="hidden" referrerPolicy="no-referrer" />}
    </>
  )
}

const TIP_ICONS = [ClipboardList, BellOff, Pill, Clock]

function Instructions({ lines, seconds, still }: { lines: string[]; seconds: number; still: boolean }) {
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    if (lines.length < 2) return
    const timer = window.setInterval(() => setTurn((n) => n + 1), seconds * 1000)
    return () => window.clearInterval(timer)
  }, [lines.length, seconds])

  const index = turn % lines.length
  const text = lines[index]
  const Icon = TIP_ICONS[index % TIP_ICONS.length]
  return (
    <div className="tv-fill tv-tips">
      <div key={turn} className={still ? 'tv-tip' : 'tv-tip tv-tip-in'}>
        <span className="tv-tip-icon"><Icon strokeWidth={1.8} /></span>
        <p style={{ fontSize: text.length > 160 ? 38 : text.length > 80 ? 48 : 62 }}>{text}</p>
      </div>
      {lines.length > 1 && lines.length <= 12 && (
        <div className="tv-dots" aria-hidden>
          {lines.map((_, i) => <i key={i} data-on={i === index} />)}
        </div>
      )}
    </div>
  )
}

export interface TvMediaStageProps extends SoundProps {
  media: TvMediaConfig
  instructions: string[]
  /** No movement: reduced-motion devices or the "light" motion setting. */
  still: boolean
  /** Reports what is really on screen after fallbacks. */
  onModeChange: (mode: TvMediaMode) => void
}

export function TvMediaStage({ media, instructions, still, onModeChange, ...sound }: TvMediaStageProps) {
  const listKey = `${media.videoUrls.join('\n')}|${media.images.join('\n')}`
  const { failed, markFailed } = useFailedItems(listKey)
  const videos = useMemo(() => resolveTvVideos(media).filter((v) => !failed.includes(videoKey(v))), [media, failed])
  const images = useMemo(() => media.images.filter((u) => !failed.includes(u)), [media.images, failed])

  const wanted = effectiveTvMediaMode(media)
  const mode: TvMediaMode =
    (wanted === 'video' && !videos.length) || (wanted === 'images' && !images.length) ? 'instructions' : wanted
  useEffect(() => { onModeChange(mode) }, [mode, onModeChange])

  if (mode === 'video') return <VideoPlaylist key={listKey} videos={videos} onFailed={markFailed} {...sound} />
  if (mode === 'images') return <Slideshow key={listKey} images={images} media={media} still={still} onFailed={markFailed} />
  return <Instructions lines={instructions} seconds={media.instructionSeconds} still={still} />
}
