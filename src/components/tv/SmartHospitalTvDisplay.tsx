'use client'

/**
 * The waiting-room screen. Right third: the code being called (C-1001 clinic,
 * L-1005 lab) and who is next. Left two thirds: clinic identity, the media
 * area, phones and the booking QR. Laid out on a fixed canvas that is scaled
 * to the TV, so the settings preview is the same screen, only smaller.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import QRCode from 'qrcode'
import {
  Maximize2,
  Minimize2,
  Moon,
  Settings,
  Stethoscope,
  Sun,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react'
import type { TvConfig } from '@/lib/tv-config'
import { isClinicCurrentlyOpen } from '@/lib/tv-config'
import {
  DEFAULT_TV_INSTRUCTIONS_AR,
  DEFAULT_TV_INSTRUCTIONS_EN,
  effectiveTvMediaMode,
  resolveTvMusicUrl,
  splitTvInstructions,
  type TvMediaMode,
} from '@/lib/tv-media'
import { buildTvPalette, getTvTicket, mergeTvNext, pickTvHero, type TvDestination, type TvNextItem } from '@/lib/tv-ticket'
import { isClinicFeatureEnabled } from '@/lib/featurePermissions'
import { readClinicPhoneEntries } from '@/lib/clinic-phones'
import { doctorDisplayName } from '@/lib/utils'
import { TvCallTakeover, TvPulseLine, TvRollingCode } from './TvCallMotion'
import { TvMediaStage } from './TvMediaStage'
import { tvVolume, useTvMusic } from './tv-sound'

export interface CinematicCallPayload {
  id: string
  turnNumber: string | number
  patientName?: string
  patientCode?: string | number
  destination: 'clinic' | 'lab'
  serviceName?: string
}

export interface SmartHospitalTvDisplayProps {
  slug: string
  clinic: Record<string, any> | null
  tvConfig: TvConfig
  themeMode: 'dark' | 'light'
  activeBranchName: string
  currentTime: string
  currentDateStr: string
  currentPatient: Record<string, any> | null
  nextWaitingPatients: Array<Record<string, any>>
  totalWaitingCount: number | null
  labQueue: {
    currentLabOrder: any | null
    nextWaitingLabOrders: any[]
    totalWaitingLab: number
    estimatedLabWaitMinutes?: number
  } | null
  wsConnected: boolean
  isAudioEnabled: boolean
  audioBlockedWarning?: boolean
  isFullscreen: boolean
  activeAnnouncement: CinematicCallPayload | null
  previewMode?: boolean
  isRtl?: boolean
  tDynamic?: (value: string) => string
  onToggleAudio?: () => void
  onToggleTheme?: () => void
  onOpenSettings?: () => void
  onToggleFullscreen?: () => void
}

/** Measures the box and returns the canvas size plus the scale that makes it fill the box. */
function useTvCanvas() {
  const ref = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 1920, h: 1080 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width > 0 && height > 0) setBox({ w: width, h: height })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const portrait = box.w / box.h < 1.1
  const scale = portrait ? Math.min(box.w / 1080, box.h / 1700) : Math.min(box.w / 1920, box.h / 1000)
  return [ref, { portrait, scale, width: box.w / scale, height: box.h / scale }] as const
}

function BookingQr({ url, color }: { url: string; color: string }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let active = true
    QRCode.toString(url, { type: 'svg', margin: 1, color: { dark: color, light: '#ffffff' } })
      .then((svg) => { if (active) setSrc(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`) })
      .catch(() => {})
    return () => { active = false }
  }, [url, color])
  return src ? <img src={src} alt="" className="tv-qr" /> : <span className="tv-qr" />
}

/** Keeps long codes (or 5-digit ones) inside the tile. */
const codeSize = (label: string, max: number, room: number) => Math.min(max, Math.floor(room / (label.length * 0.5)))

export function SmartHospitalTvDisplay({
  slug,
  clinic,
  tvConfig,
  themeMode,
  activeBranchName,
  currentTime,
  currentDateStr,
  currentPatient,
  nextWaitingPatients,
  totalWaitingCount,
  labQueue,
  wsConnected,
  isAudioEnabled,
  audioBlockedWarning,
  isFullscreen,
  activeAnnouncement,
  previewMode = false,
  isRtl = true,
  tDynamic = (value) => value,
  onToggleAudio,
  onToggleTheme,
  onOpenSettings,
  onToggleFullscreen,
}: SmartHospitalTvDisplayProps) {
  const L = (ar: string, en: string) => (isRtl ? ar : en)
  const [rootRef, canvas] = useTvCanvas()
  const osReducedMotion = useReducedMotion()
  const still = Boolean(osReducedMotion) || tvConfig.motionLevel === 'reduced'
  const isDark = themeMode === 'dark'
  const media = tvConfig.media
  const privacy = tvConfig.displayPrivacyMode

  const palette = useMemo(
    () => buildTvPalette(tvConfig.clinicAccentColor || clinic?.primaryColor, isDark),
    [tvConfig.clinicAccentColor, clinic?.primaryColor, isDark],
  )
  const labColor = useMemo(
    () => (tvConfig.labAccentColor ? buildTvPalette(tvConfig.labAccentColor).panel : palette.panel),
    [tvConfig.labAccentColor, palette.panel],
  )

  // ---- Which rooms are on screen ----
  const labAllowed =
    tvConfig.showLabSection !== false &&
    tvConfig.displayMode !== 'clinic_only' &&
    (isClinicFeatureEnabled(clinic, 'dualTvScreen') ||
      isClinicFeatureEnabled(clinic, 'lab') ||
      isClinicFeatureEnabled(clinic, 'labBooking'))
  const showLab = labAllowed && labQueue !== null
  const showClinic = !(labAllowed && tvConfig.displayMode === 'lab_only')

  const clinicNow = showClinic ? currentPatient : null
  const labNow = showLab ? labQueue?.currentLabOrder || null : null
  const latest = pickTvHero(clinicNow, labNow)
  // While a call is being announced it owns the big tile, even if a newer call is queued behind it.
  const calling = activeAnnouncement
  const hero: TvNextItem | null = calling ? { destination: calling.destination, item: calling } : latest.hero
  const otherItem = hero?.destination === 'lab' ? clinicNow : labNow
  const other: TvNextItem | null = hero && otherItem
    ? { destination: hero.destination === 'lab' ? 'clinic' : 'lab', item: otherItem }
    : null

  const limit = Math.min(10, Math.max(3, tvConfig.nextCount || 5))
  const next = mergeTvNext(
    showClinic ? nextWaitingPatients : [],
    showLab ? labQueue?.nextWaitingLabOrders || [] : [],
    // The small box takes the height of one row.
    other && limit <= 5 ? Math.min(limit, 4) : limit,
  )
  const clinicWaiting = showClinic ? totalWaitingCount ?? nextWaitingPatients.length : 0
  const waitingTotal = clinicWaiting + (showLab ? labQueue?.totalWaitingLab || 0 : 0)

  const roomName = (d: TvDestination) => (d === 'lab' ? L('المعمل', 'Lab') : L('العيادة', 'Clinic'))
  const nameOf = (entry: TvNextItem) =>
    privacy === 'patient_name' && entry.item.patientName ? String(entry.item.patientName) : ''
  const labelOf = (entry: TvNextItem) => getTvTicket(entry.item, entry.destination, privacy)!.label

  // ---- Sound ----
  const [stageMode, setStageMode] = useState<TvMediaMode>(() => effectiveTvMediaMode(media))
  const [mediaBlocked, setMediaBlocked] = useState(false)
  const onBlocked = useCallback(() => setMediaBlocked(true), [])
  useEffect(() => {
    if (!mediaBlocked) return
    const clear = () => setMediaBlocked(false)
    window.addEventListener('pointerdown', clear)
    window.addEventListener('keydown', clear)
    return () => { window.removeEventListener('pointerdown', clear); window.removeEventListener('keydown', clear) }
  }, [mediaBlocked])

  const soundOn = isAudioEnabled && !previewMode && !media.muted
  const ducked = media.duckOnCall && Boolean(activeAnnouncement)
  const videoHasSound = stageMode === 'video' && media.videoSound
  useTvMusic(soundOn && !videoHasSound ? resolveTvMusicUrl(media) : null, tvVolume(media.musicVolume, ducked), onBlocked)

  // ---- Controls: hidden until someone moves the mouse, taps or presses a key ----
  const [controlsVisible, setControlsVisible] = useState(false)
  useEffect(() => {
    if (previewMode) return
    let timer = 0
    const wake = () => {
      setControlsVisible(true)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setControlsVisible(false), 4000)
    }
    const events = ['mousemove', 'touchstart', 'keydown'] as const
    events.forEach((name) => window.addEventListener(name, wake, { passive: true }))
    return () => {
      window.clearTimeout(timer)
      events.forEach((name) => window.removeEventListener(name, wake))
    }
  }, [previewMode])

  // ---- Text ----
  const clinicName = tDynamic(clinic?.clinicName || clinic?.name || '')
  const doctorName = doctorDisplayName(tDynamic(clinic?.doctorName || ''), isRtl, clinic?.doctorTitle)
  const hasBranches = Array.isArray(clinic?.branches) && clinic.branches.length > 1
  const subtitle = [
    clinic?.specialty && tDynamic(clinic.specialty),
    doctorName ? clinicName : '',
    hasBranches ? activeBranchName : '',
  ].filter(Boolean).join(isRtl ? '، ' : ', ')
  const phones = readClinicPhoneEntries(clinic).slice(0, 2)
  const showQr = tvConfig.showBookingQr !== false
  const isOpen = isClinicCurrentlyOpen(clinic)
  const ticker = tvConfig.tickerText?.trim() || L(
    `أهلاً بكم في ${clinicName || 'العيادة'}، نتمنى لكم دوام الصحة والعافية`,
    `Welcome to ${clinicName || 'the clinic'}. We wish you good health`,
  )
  const tickerSeconds = tvConfig.tickerSpeed === 'fast' ? 18 : tvConfig.tickerSpeed === 'slow' ? 40 : 28
  const instructions = splitTvInstructions(
    tvConfig.instructionsText,
    isRtl ? DEFAULT_TV_INSTRUCTIONS_AR : DEFAULT_TV_INSTRUCTIONS_EN,
  )

  const heroLabel = hero ? labelOf(hero) : ''
  const goTo = (d: TvDestination) => d === 'lab'
    ? L('تفضّل إلى المعمل', 'Please go to the lab')
    : L('تفضّل إلى غرفة الكشف', 'Please go to the exam room')
  const lively = !still && tvConfig.motionLevel === 'full'
  const dir = isRtl ? 'rtl' : 'ltr'
  const vars = {
    '--tv-accent': palette.accent,
    '--tv-panel': palette.panel,
    '--tv-panel-deep': palette.panelDeep,
    '--tv-glow': palette.glow,
    '--tv-bg': palette.bg,
    '--tv-ink': palette.ink,
    '--tv-muted': palette.muted,
    '--tv-tint': palette.tint,
    '--tv-line': palette.line,
  } as React.CSSProperties

  return (
    <div ref={rootRef} className={`tv-root ${previewMode ? 'tv-root-preview' : ''}`} style={vars} data-theme={themeMode}>
      <div
        className={`tv-canvas ${canvas.portrait ? 'tv-portrait' : ''}`}
        style={{ width: canvas.width, height: canvas.height, transform: `scale(${canvas.scale})` }}
      >
        <div className="tv-main">
          <header className="tv-head">
            {clinic?.logoUrl
              ? <img src={clinic.logoUrl} alt="" className="tv-logo" referrerPolicy="no-referrer" />
              : <span className="tv-logo tv-logo-empty"><Stethoscope strokeWidth={1.8} /></span>}
            <div className="tv-who" dir={dir}>
              <b>{doctorName || clinicName}</b>
              {subtitle && <span>{subtitle}</span>}
            </div>
            <div className="tv-clock" dir={dir}>
              <b>{currentTime}</b>
              <span>{currentDateStr}</span>
            </div>
          </header>

          <section className="tv-media" dir={dir}>
            <TvMediaStage
              media={media}
              instructions={instructions}
              still={still}
              soundOn={soundOn && media.videoSound}
              volume={tvVolume(media.videoVolume, ducked)}
              onBlocked={onBlocked}
              onModeChange={setStageMode}
            />
          </section>

          {tvConfig.showTicker && (
            <div className="tv-ticker" dir="ltr">
              <div
                className={still ? 'tv-ticker-still' : 'tv-ticker-move'}
                style={{ animationDuration: `${tickerSeconds}s`, animationDirection: tvConfig.tickerDirection === 'ltr' ? 'reverse' : 'normal' }}
              >
                <span dir={dir}>{ticker}</span>
                {!still && <span dir={dir} aria-hidden>{ticker}</span>}
              </div>
            </div>
          )}

          {(showQr || phones.length > 0) && (
            <footer className="tv-foot">
              {showQr && (
                <>
                  <BookingQr url={`https://yalla-clinic.com/clinic/${encodeURIComponent(slug)}`} color={isDark ? '#04122b' : palette.ink} />
                  <div className="tv-scan" dir={dir}>
                    <b>{L('امسح الكود واحجز دورك', 'Scan to book your turn')}</b>
                    <span>{L('صفحة الحجز ومتابعة الدور من موبايلك', 'Book and follow your turn on your phone')}</span>
                  </div>
                </>
              )}
              {phones.length > 0 && (
                <div className="tv-phones" dir={dir}>
                  <span>{L('للحجز والاستفسار', 'Bookings and enquiries')}</span>
                  {phones.map((p) => (
                    <div key={p.phone}>
                      {p.note && <small>{tDynamic(p.note)}</small>}
                      <b dir="ltr">{p.phone}</b>
                    </div>
                  ))}
                </div>
              )}
            </footer>
          )}
        </div>

        <aside className={`tv-call ${calling ? 'is-calling' : ''}`} data-lively={lively} dir={dir}>
          <i className="tv-aura" aria-hidden />
          <div className="tv-now">
            <h2>{L('الدور الآن', 'Now calling')}</h2>
            <div
              className={`tv-tile ${calling ? 'is-calling' : ''} ${still ? 'is-still' : ''}`}
              data-motion={tvConfig.motionLevel}
              style={hero?.destination === 'lab' ? { color: labColor } : undefined}
              aria-live="polite"
            >
              {hero ? (
                <div key={calling?.id || heroLabel} className="tv-tile-body">
                  <TvRollingCode label={heroLabel} roll={Boolean(calling) && !still} style={{ fontSize: codeSize(heroLabel, 164, 500) }} />
                  {nameOf(hero) && <div className="tv-name">{nameOf(hero)}</div>}
                  <div className="tv-go">
                    {goTo(hero.destination)}
                  </div>
                </div>
              ) : (
                <div className="tv-go tv-idle">
                  {isOpen ? L('في انتظار النداء التالي', 'Waiting for the next call') : L('العيادة مغلقة الآن', 'The clinic is closed now')}
                </div>
              )}
            </div>
            {other && (
              <div className="tv-other">
                <span>{other.destination === 'lab' ? L('في المعمل الآن', 'In the lab now') : L('في العيادة الآن', 'In the clinic now')}</span>
                <b className="tv-code" dir="ltr" style={{ fontSize: codeSize(labelOf(other), 68, 250) }}>{labelOf(other)}</b>
              </div>
            )}
          </div>

          {!still && <TvPulseLine key={calling?.id || 'idle'} />}

          <div className="tv-next">
            <h3>
              {L('الدور القادم', 'Up next')}
              {waitingTotal > 0 && <span>{L(`المنتظرون ${waitingTotal}`, `${waitingTotal} waiting`)}</span>}
            </h3>
            {next.length ? (
              <ol data-wide={next.length > 5}>
                {/* Rows slide up when the queue moves; nothing moves on a plain refresh. */}
                <AnimatePresence initial={false} mode="popLayout">
                  {next.map((entry) => (
                    <motion.li
                      key={`${entry.destination}-${entry.item.id}`}
                      layout={still ? false : 'position'}
                      initial={still ? false : { opacity: 0, x: isRtl ? -60 : 60 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={still ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -40 }}
                      transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}
                    >
                      <span>{nameOf(entry) || roomName(entry.destination)}</span>
                      <b className="tv-code" dir="ltr">{labelOf(entry)}</b>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ol>
            ) : (
              <p>{L('لا يوجد منتظرون الآن', 'No one is waiting')}</p>
            )}
          </div>
        </aside>

        {calling && !still && tvConfig.callEffect === 'full' && (
          <TvCallTakeover
            key={calling.id}
            label={heroLabel}
            name={hero ? nameOf(hero) : ''}
            destination={calling.destination}
            message={goTo(calling.destination)}
            seconds={tvConfig.callOverlayDurationSec}
            portrait={canvas.portrait}
          />
        )}
      </div>

      {!previewMode && (
        <div className={`tv-controls ${controlsVisible ? 'is-visible' : ''}`} dir={dir}>
          <span title={wsConnected ? L('تحديث لحظي', 'Live') : L('جاري إعادة الاتصال، والتحديث كل ثواني', 'Reconnecting, refreshing every few seconds')}>
            {wsConnected ? <Wifi /> : <WifiOff />}
          </span>
          <button type="button" onClick={onToggleAudio} title={isAudioEnabled ? L('كتم صوت الشاشة', 'Mute the screen') : L('تشغيل صوت الشاشة', 'Turn sound on')}>
            {isAudioEnabled ? <Volume2 /> : <VolumeX />}
          </button>
          <button type="button" onClick={onToggleTheme} title={isDark ? L('خلفية بيضاء', 'White background') : L('خلفية ليلية', 'Dark background')}>
            {isDark ? <Sun /> : <Moon />}
          </button>
          <button type="button" onClick={onOpenSettings} title={L('إعدادات الشاشة', 'Screen settings')}><Settings /></button>
          <button type="button" onClick={onToggleFullscreen} title={L('ملء الشاشة', 'Full screen')}>
            {isFullscreen ? <Minimize2 /> : <Maximize2 />}
          </button>
        </div>
      )}
      {!previewMode && (!isAudioEnabled || audioBlockedWarning || mediaBlocked) && (
        <button type="button" className="tv-sound-hint" dir={dir} onClick={isAudioEnabled ? undefined : onToggleAudio}>
          <Volume2 />
          {L('اضغط هنا لتشغيل صوت النداء', 'Tap here to turn the sound on')}
        </button>
      )}
    </div>
  )
}
