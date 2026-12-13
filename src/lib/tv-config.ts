import {
  DEFAULT_TV_ANNOUNCEMENT_CONTENT,
  type TvAnnouncementContentConfig,
} from './clinic-erp'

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
  updatedAt?: number
}

export const DEFAULT_TV_CONFIG: TvConfig = {
  tickerText: '',
  instructionsText: '',
  showPatientName: false,
  announceName: false,
  displayPrivacyMode: 'turn_only',
  displayMode: 'auto',
  showLabSection: true,
  branchId: 'all',
  themeMode: 'dark',
  motionLevel: 'full',
  callOverlayDurationSec: 6,
  nextCount: 5,
  showBookingQr: true,
  clinicAccentColor: '',
  labAccentColor: '#14B8A6',
  tickerSpeed: 'normal',
  tickerDirection: 'rtl',
  voiceGender: 'female',
  announcementPhrase: 'patient_number',
  chimeSound: 'luxury',
  speechTone: 'calm',
  voiceVolume: 1,
  voiceRepeatCount: 1,
  announcementContent: DEFAULT_TV_ANNOUNCEMENT_CONTENT,
}

export function mergeTvConfig(
  base: TvConfig,
  incoming?: Partial<TvConfig> | Record<string, any> | null,
): TvConfig {
  if (!incoming || typeof incoming !== 'object') return base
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
