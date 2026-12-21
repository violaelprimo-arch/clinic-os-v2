/**
 * What the left two thirds of the waiting-room screen plays: promo videos,
 * the doctor's instructions, or a photo slideshow, plus the background music.
 * Shared by the screen, the settings form and the settings API.
 */

export type TvMediaMode = 'video' | 'instructions' | 'images'
export type TvSlideTransition = 'fade' | 'slide' | 'zoom' | 'none'
export type TvMusicSource = 'none' | 'preset' | 'custom'

export interface TvMediaConfig {
  mode: TvMediaMode
  videoUrls: string[]
  videoSound: boolean
  videoVolume: number
  images: string[]
  slideSeconds: number
  slideTransition: TvSlideTransition
  imageFit: 'cover' | 'contain'
  instructionSeconds: number
  music: TvMusicSource
  musicTrack: string
  musicUrl: string
  musicName: string
  musicVolume: number
  /** Lower the video or music while a patient is being called. */
  duckOnCall: boolean
  /** Silences the video and the music; patient calls are still heard. */
  muted: boolean
}

/** Original tracks rendered by scripts/generate-tv-music.py, so no licence is needed. */
export const TV_MUSIC_TRACKS = [
  { id: 'soft-piano', ar: 'بيانو هادي', en: 'Soft piano', hintAr: 'بيانو خفيف وبطيء', hintEn: 'Slow, light piano' },
  { id: 'warm-breeze', ar: 'نسيم دافي', en: 'Warm breeze', hintAr: 'نغمات ممتدة للاسترخاء', hintEn: 'Long, relaxing tones' },
  { id: 'calm-strings', ar: 'أوتار رايقة', en: 'Calm strings', hintAr: 'عزف أوتار هادي', hintEn: 'Gentle plucked strings' },
  { id: 'gentle-bells', ar: 'أجراس ناعمة', en: 'Gentle bells', hintAr: 'مناسبة لعيادات الأطفال', hintEn: 'Good for children’s clinics' },
  { id: 'sea-calm', ar: 'هدوء البحر', en: 'Calm sea', hintAr: 'صوت موج مع بيانو', hintEn: 'Soft waves with piano' },
] as const

export const MAX_TV_VIDEOS = 10
export const MAX_TV_IMAGES = 20
export const MAX_TV_MUSIC_BYTES = 12 * 1024 * 1024
export const TV_MUSIC_MIME_TYPES = ['audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/wav'] as const

export const DEFAULT_TV_MEDIA: TvMediaConfig = {
  mode: 'video',
  videoUrls: [],
  videoSound: true,
  videoVolume: 0.5,
  images: [],
  slideSeconds: 8,
  slideTransition: 'fade',
  imageFit: 'cover',
  instructionSeconds: 8,
  music: 'none',
  musicTrack: TV_MUSIC_TRACKS[0].id,
  musicUrl: '',
  musicName: '',
  musicVolume: 0.35,
  duckOnCall: true,
  muted: false,
}

export const DEFAULT_TV_INSTRUCTIONS_AR = [
  'جهّز التحاليل والأشعة القديمة قبل الدخول',
  'من فضلك حوّل موبايلك لوضع الصامت',
  'اكتب أسماء الأدوية اللي بتاخدها وجرعاتها',
  'تابع كود دورك على الشاشة',
]
export const DEFAULT_TV_INSTRUCTIONS_EN = [
  'Have your old lab results and scans ready before you go in',
  'Please switch your phone to silent',
  'Write down the medicines you take and their doses',
  'Follow your code on the screen',
]

export type TvVideoSource = { kind: 'youtube'; id: string } | { kind: 'file'; url: string }

function httpsUrl(value: unknown): URL | null {
  try {
    const url = new URL(String(value ?? '').trim())
    return url.protocol === 'https:' && !url.username && !url.password ? url : null
  } catch {
    return null
  }
}

/** YouTube links (watch, share, shorts, live, embed) and direct MP4/WebM links. Anything else is null. */
export function parseTvVideoUrl(value: unknown): TvVideoSource | null {
  const url = httpsUrl(value)
  if (!url) return null
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '')
  if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const parts = url.pathname.split('/').filter(Boolean)
    const id =
      host === 'youtu.be'
        ? parts[0]
        : parts[0] === 'watch'
        ? url.searchParams.get('v')
        : ['shorts', 'live', 'embed', 'v'].includes(parts[0] || '')
        ? parts[1]
        : null
    return id && /^[\w-]{11}$/.test(id) ? { kind: 'youtube', id } : null
  }
  if (/\.(mp4|webm|m4v)$/i.test(url.pathname)) return { kind: 'file', url: url.href }
  return null
}

export function resolveTvVideos(media: Pick<TvMediaConfig, 'videoUrls'>): TvVideoSource[] {
  return media.videoUrls.map(parseTvVideoUrl).filter((v): v is TvVideoSource => v !== null)
}

/** The mode the screen really shows: an empty video or photo list falls back to the instructions. */
export function effectiveTvMediaMode(media: TvMediaConfig): TvMediaMode {
  if (media.mode === 'video' && resolveTvVideos(media).length > 0) return 'video'
  if (media.mode === 'images' && media.images.length > 0) return 'images'
  return 'instructions'
}

export function resolveTvMusicUrl(media: TvMediaConfig): string | null {
  if (media.music === 'custom') return media.musicUrl || null
  if (media.music === 'preset') return `/audio/tv/${media.musicTrack}.mp3`
  return null
}

/** One instruction per line. */
export function splitTvInstructions(text: string | undefined, fallback: string[]): string[] {
  const lines = String(text || '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 20)
  return lines.length ? lines : fallback
}

const clamp = (value: unknown, min: number, max: number, fallback: number) => {
  const n = value === null || value === '' ? NaN : Number(value)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback

export function normalizeTvMedia(incoming: unknown, base: TvMediaConfig = DEFAULT_TV_MEDIA): TvMediaConfig {
  if (!incoming || typeof incoming !== 'object') return base
  const m = incoming as Partial<Record<keyof TvMediaConfig, unknown>>
  const strings = (value: unknown, fallback: string[], max: number) =>
    Array.isArray(value) ? value.map((v) => String(v ?? '').trim().slice(0, 1000)).filter(Boolean).slice(0, max) : fallback
  return {
    mode: oneOf(m.mode, ['video', 'instructions', 'images'], base.mode),
    // Unsupported links stay in the form (so the doctor sees the warning); the screen skips them.
    videoUrls: strings(m.videoUrls, base.videoUrls, MAX_TV_VIDEOS),
    videoSound: m.videoSound === undefined ? base.videoSound : Boolean(m.videoSound),
    videoVolume: clamp(m.videoVolume, 0.05, 1, base.videoVolume),
    images: strings(m.images, base.images, MAX_TV_IMAGES).filter((u) => httpsUrl(u)),
    slideSeconds: Math.round(clamp(m.slideSeconds, 3, 60, base.slideSeconds)),
    slideTransition: oneOf(m.slideTransition, ['fade', 'slide', 'zoom', 'none'], base.slideTransition),
    imageFit: oneOf(m.imageFit, ['cover', 'contain'], base.imageFit),
    instructionSeconds: Math.round(clamp(m.instructionSeconds, 4, 60, base.instructionSeconds)),
    music: oneOf(m.music, ['none', 'preset', 'custom'], base.music),
    musicTrack: oneOf(m.musicTrack, TV_MUSIC_TRACKS.map((t) => t.id as string), base.musicTrack),
    musicUrl: m.musicUrl === undefined ? base.musicUrl : httpsUrl(m.musicUrl)?.href || '',
    musicName: m.musicName === undefined ? base.musicName : String(m.musicName ?? '').slice(0, 80),
    musicVolume: clamp(m.musicVolume, 0.05, 1, base.musicVolume),
    duckOnCall: m.duckOnCall === undefined ? base.duckOnCall : Boolean(m.duckOnCall),
    muted: m.muted === undefined ? base.muted : Boolean(m.muted),
  }
}

/** Detects the audio container from its first bytes; the file name and MIME type are not trusted. */
export function detectAudioType(bytes: Uint8Array): (typeof TV_MUSIC_MIME_TYPES)[number] | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to))
  if (bytes.length < 12) return null
  if (ascii(0, 3) === 'ID3') return 'audio/mpeg'
  if (ascii(0, 4) === 'OggS') return 'audio/ogg'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return 'audio/wav'
  if (ascii(4, 8) === 'ftyp' && ['M4A ', 'M4B ', 'mp42', 'mp41', 'isom', 'iso2', 'dash'].includes(ascii(8, 12))) return 'audio/mp4'
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return (bytes[1] & 0x06) === 0 ? 'audio/aac' : 'audio/mpeg'
  return null
}
