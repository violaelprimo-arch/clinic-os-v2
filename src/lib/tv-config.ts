import {
  DEFAULT_TV_ANNOUNCEMENT_CONTENT,
  type TvAnnouncementContentConfig,
} from './clinic-erp'
import { DEFAULT_TV_MEDIA, normalizeTvMedia, type TvMediaConfig } from './tv-media'
import { resolveTvPrivacyMode, TV_LAYOUT_VERSION } from './tv-ticket'

export type TvDisplayMode = 'auto' | 'dual' | 'clinic_only' | 'lab_only'
export type TvPrivacyDisplayMode = 'turn_only' | 'patient_code' | 'patient_name'
export type TvMotionLevel = 'full' | 'balanced' | 'reduced'

export interface TvConfig {
  tickerText: string
  instructionsText: string
  showPatientName: boolean
  announceName: boolean
  displayPrivacyMode: TvPrivacyDisplayMode
  displayMode: TvDisplayMode
  showLabSection: boolean
  branchId: string
  themeMode: 'dark' | 'light'
  motionLevel: TvMotionLevel
  callOverlayDurationSec: number
  /** 'full': a call opens over the whole screen first. 'panel': it stays in its third. */
  callEffect: 'full' | 'panel'
  nextCount: number
  showBookingQr: boolean
  clinicAccentColor?: string
  labAccentColor?: string
  tickerSpeed: 'normal' | 'slow' | 'fast'
  tickerDirection: 'rtl' | 'ltr'
  voiceGender: 'female' | 'male'
  announcementPhrase: 'patient_number' | 'turn_number'
  chimeSound: 'luxury' | 'classic' | 'none'
  speechTone: 'calm' | 'natural' | 'quick'
  voiceVolume: number
  voiceRepeatCount: number
  announcementContent?: TvAnnouncementContentConfig
  media: TvMediaConfig
  /** Scrolling ticker above the phone numbers. */
  showTicker: boolean
  layoutVersion: number
  updatedAt?: number
}

export const DEFAULT_TV_CONFIG: TvConfig = {
  tickerText: '',
  instructionsText: '',
  showPatientName: false,
  announceName: false,
  displayPrivacyMode: 'patient_code',
  displayMode: 'auto',
  showLabSection: true,
  branchId: 'all',
  themeMode: 'light',
  motionLevel: 'full',
  callOverlayDurationSec: 6,
  callEffect: 'full',
  nextCount: 5,
  showBookingQr: true,
  clinicAccentColor: '',
  labAccentColor: '',
  tickerSpeed: 'normal',
  tickerDirection: 'rtl',
  voiceGender: 'female',
  announcementPhrase: 'patient_number',
  chimeSound: 'luxury',
  speechTone: 'calm',
  voiceVolume: 1,
  voiceRepeatCount: 1,
  announcementContent: DEFAULT_TV_ANNOUNCEMENT_CONTENT,
  media: DEFAULT_TV_MEDIA,
  showTicker: false,
  layoutVersion: TV_LAYOUT_VERSION,
}

/**
 * Settings saved for the old screen store its defaults (dark theme, turn number
 * only, teal lab) as if the doctor had picked them. Move those to the new look
 * once; everything the doctor really typed or chose stays.
 */
function upgradeLegacyTvSettings(saved: Record<string, any>): Record<string, any> {
  if (saved.layoutVersion === TV_LAYOUT_VERSION) return saved
  const next: Record<string, any> = { ...saved, layoutVersion: TV_LAYOUT_VERSION }
  if (saved.displayPrivacyMode !== undefined) next.displayPrivacyMode = resolveTvPrivacyMode(saved)
  if (saved.themeMode !== undefined) next.themeMode = 'light'
  if (String(saved.labAccentColor || '').toUpperCase() === '#14B8A6') next.labAccentColor = ''
  if (saved.showTicker === undefined && String(saved.tickerText || '').trim()) next.showTicker = true
  return next
}

export function mergeTvConfig(
  base: TvConfig,
  saved?: Partial<TvConfig> | Record<string, any> | null,
): TvConfig {
  if (!saved || typeof saved !== 'object') return base
  const incoming: Record<string, any> = upgradeLegacyTvSettings(saved)
  const showName =
    incoming.showPatientName !== undefined
      ? Boolean(incoming.showPatientName)
      : base.showPatientName
  const derivedPrivacy: TvPrivacyDisplayMode =
    incoming.displayPrivacyMode === 'patient_name' ||
    incoming.displayPrivacyMode === 'patient_code' ||
    incoming.displayPrivacyMode === 'turn_only'
      ? incoming.displayPrivacyMode
      : showName
      ? 'patient_name'
      : base.displayPrivacyMode

  return {
    ...base,
    ...incoming,
    showPatientName: showName,
    announceName:
      incoming.announceName !== undefined ? Boolean(incoming.announceName) : base.announceName,
    displayPrivacyMode: derivedPrivacy,
    displayMode:
      incoming.displayMode === 'dual' ||
      incoming.displayMode === 'clinic_only' ||
      incoming.displayMode === 'lab_only' ||
      incoming.displayMode === 'auto'
        ? incoming.displayMode
        : base.displayMode,
    showLabSection:
      incoming.showLabSection !== undefined ? Boolean(incoming.showLabSection) : base.showLabSection,
    branchId: typeof incoming.branchId === 'string' && incoming.branchId ? incoming.branchId : base.branchId,
    themeMode: incoming.themeMode === 'light' || incoming.themeMode === 'dark' ? incoming.themeMode : base.themeMode,
    motionLevel:
      incoming.motionLevel === 'reduced' ||
      incoming.motionLevel === 'balanced' ||
      incoming.motionLevel === 'full'
        ? incoming.motionLevel
        : base.motionLevel,
    callOverlayDurationSec: Math.min(
      15,
      Math.max(3, Number(incoming.callOverlayDurationSec ?? base.callOverlayDurationSec) || 6),
    ),
    callEffect: incoming.callEffect === 'panel' || incoming.callEffect === 'full' ? incoming.callEffect : base.callEffect,
    nextCount: Math.min(10, Math.max(3, Number(incoming.nextCount ?? base.nextCount) || 5)),
    showBookingQr:
      incoming.showBookingQr !== undefined ? Boolean(incoming.showBookingQr) : base.showBookingQr,
    voiceVolume: Math.min(1, Math.max(0.2, Number(incoming.voiceVolume ?? base.voiceVolume) || 1)),
    voiceRepeatCount: Math.min(
      3,
      Math.max(1, Math.round(Number(incoming.voiceRepeatCount ?? base.voiceRepeatCount) || 1)),
    ),
    tickerSpeed:
      incoming.tickerSpeed === 'fast' || incoming.tickerSpeed === 'slow' || incoming.tickerSpeed === 'normal'
        ? incoming.tickerSpeed
        : base.tickerSpeed,
    tickerDirection:
      incoming.tickerDirection === 'ltr' || incoming.tickerDirection === 'rtl'
        ? incoming.tickerDirection
        : base.tickerDirection,
    voiceGender:
      incoming.voiceGender === 'male' || incoming.voiceGender === 'female'
        ? incoming.voiceGender
        : base.voiceGender,
    announcementPhrase:
      incoming.announcementPhrase === 'turn_number' || incoming.announcementPhrase === 'patient_number'
        ? incoming.announcementPhrase
        : base.announcementPhrase,
    chimeSound:
      incoming.chimeSound === 'classic' || incoming.chimeSound === 'none' || incoming.chimeSound === 'luxury'
        ? incoming.chimeSound
        : base.chimeSound,
    speechTone:
      incoming.speechTone === 'natural' || incoming.speechTone === 'quick' || incoming.speechTone === 'calm'
        ? incoming.speechTone
        : base.speechTone,
    announcementContent: {
      ...DEFAULT_TV_ANNOUNCEMENT_CONTENT,
      ...(base.announcementContent || {}),
      ...(incoming.announcementContent || {}),
    },
    media: normalizeTvMedia(incoming.media, base.media),
    showTicker: incoming.showTicker !== undefined ? Boolean(incoming.showTicker) : base.showTicker,
    layoutVersion: TV_LAYOUT_VERSION,
  }
}

export function isClinicCurrentlyOpen(clinic: Record<string, any> | null | undefined): boolean {
  if (!clinic) return true
  if (clinic.isClinicOpen === false) return false
  if (!Array.isArray(clinic.weeklySchedule) || clinic.weeklySchedule.length === 0) return true
  try {
    const cairoNow = new Date(
      new Date().toLocaleString('en-US', { timeZone: 'Africa/Cairo' }),
    )
    const dayIndex = cairoNow.getDay()
    const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
    const todayKey = dayNames[dayIndex]
    const entry = clinic.weeklySchedule.find(
      (d: any) =>
        String(d?.day || d?.key || '').toLowerCase() === todayKey ||
        Number(d?.dayIndex) === dayIndex,
    )
    if (!entry) return true
    if (entry.isOpen === false || entry.enabled === false || entry.isClosed === true) return false
    return true
  } catch {
    return true
  }
}
