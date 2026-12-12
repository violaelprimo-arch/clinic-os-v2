'use client'

import { use, useEffect, useState, useMemo, useRef } from 'react'
import { watchPublicClinicProfile } from '@/lib/clinic-profile-client'
import { db } from '@/lib/firebase'

import { useSearchParams } from 'next/navigation'
import { getCairoDateString } from '@/lib/bookingCapacity'
import {
  Tv, Volume2, VolumeX, Maximize2, Minimize2, Clock,
  Calendar, Building2, User, Sparkles, CheckCircle2,
  AlertCircle, ChevronRight, Stethoscope, ArrowRight,
  Sun, Moon, Settings, X, Save, RotateCcw, Megaphone,
  ArrowLeftRight, Mic, FlaskConical
} from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import { toast } from 'sonner'
import { useLanguage } from '@/context/LanguageContext'
import Link from 'next/link'
import { isClinicFeatureEnabled } from '@/lib/featurePermissions'
import {
  buildVoiceAnnouncementText,
  DEFAULT_TV_ANNOUNCEMENT_CONTENT,
  type TvAnnouncementContentConfig,
} from '@/lib/clinic-erp'
import { sortQueue } from '@/lib/queueCalculations'
import {
  connectClinicQueueWebSocket,
  mergeQueueWatermark,
  shouldAcceptQueueSnapshot,
  subscribeClinicQueueSignal,
  type QueueWatermark,
} from '@/lib/queueSync'
import { doctorDisplayName } from '@/lib/utils'

interface TvConfig {
  tickerText: string
  instructionsText: string
  showPatientName: boolean
  announceName: boolean
  tickerSpeed: 'normal' | 'slow' | 'fast'
  tickerDirection: 'rtl' | 'ltr'
  voiceGender: 'female' | 'male'
  announcementPhrase: 'patient_number' | 'turn_number'
  chimeSound: 'luxury' | 'classic' | 'none'
  speechTone: 'calm' | 'natural' | 'quick'
  announcementContent?: TvAnnouncementContentConfig
}

// Capped/LRU In-memory cache for decoded audio buffers (max 25 entries)
const MAX_AUDIO_CACHE_SIZE = 25
const ttsAudioCache = new Map<string, AudioBuffer>()

function getCachedAudio(key: string): AudioBuffer | undefined {
  const buffer = ttsAudioCache.get(key)
  if (buffer) {
    // Refresh key position for LRU
    ttsAudioCache.delete(key)
    ttsAudioCache.set(key, buffer)
  }
  return buffer
}

function setCachedAudio(key: string, buffer: AudioBuffer): void {
  if (ttsAudioCache.has(key)) {
    ttsAudioCache.delete(key)
  } else if (ttsAudioCache.size >= MAX_AUDIO_CACHE_SIZE) {
    const oldestKey = ttsAudioCache.keys().next().value
    if (oldestKey) {
      ttsAudioCache.delete(oldestKey)
    }
  }
  ttsAudioCache.set(key, buffer)
}

// Convert digits to spelled-out Arabic words with vocalized diacritics (تشكيل فصيح)
function numberToArabicWords(num: number | string | undefined | null): string {
  if (num === undefined || num === null || num === 'undefined' || num === 'null') return 'واحد'
  const clean = String(num).replace(/[^0-9]/g, '')
  const n = parseInt(clean, 10)
  if (isNaN(n) || n <= 0) return 'واحد'

  const ones = [
    '', 'وَاحِد', 'اثْنَان', 'ثَلَاثَة', 'أَرْبَعَة', 'خَمْسَة', 'سِتَّة', 'سَبْعَة', 'ثَمَانِيَة', 'تِسْعَة', 'عَشَرَة',
    'أَحَدَ عَشَر', 'اثْنَا عَشَر', 'ثَلَاثَةَ عَشَر', 'أَرْبَعَةَ عَشَر', 'خَمْسَةَ عَشَر', 'سِتَّةَ عَشَر', 'سَبْعَةَ عَشَر', 'ثَمَانِيَةَ عَشَر', 'تِسْعَةَ عَشَر'
  ]
  const tens = ['', '', 'عِشْرُونَ', 'ثَلَاثُونَ', 'أَرْبَعُونَ', 'خَمْسُونَ', 'سِتُّونَ', 'سَبْعُونَ', 'ثَمَانُونَ', 'تِسْعُونَ']
  const hundreds = ['', 'مِائَة', 'مِائَتَان', 'ثَلَاثُمِائَة', 'أَرْبَعُمِائَة', 'خَمْسُمِائَة', 'سِتُّمِائَة', 'سَبْعُمِائَة', 'ثَمَانُمِائَة', 'تِسْعُمِائَة']

  if (n < 20) return ones[n]
  if (n < 100) {
    const one = n % 10
    const ten = Math.floor(n / 10)
    return one === 0 ? tens[ten] : `${ones[one]} وَ${tens[ten]}`
  }
  if (n < 1000) {
    const hundred = Math.floor(n / 100)
    const remainder = n % 100
    if (remainder === 0) return hundreds[hundred]
    return `${hundreds[hundred]} وَ${numberToArabicWords(remainder)}`
  }
  return String(num)
}

function getPatientQueueDisplay(p: any, fallbackIndex?: number): string {
  if (!p) return fallbackIndex !== undefined ? String(fallbackIndex) : '1'
  const raw = p.queue_number ?? p.queueNumber ?? p.queue ?? p.turn ?? p.turn_number ?? p.ticketNumber ?? p.ticket_number
  if (raw === undefined || raw === null || raw === '' || raw === 'undefined' || raw === 'null' || raw === '-') {
    return fallbackIndex !== undefined ? String(fallbackIndex) : '1'
  }
  return String(raw)
}

export default function WaitingRoomTvClient({ slug }: { slug: string }) {
  // Visual UI follows the selected language; voice announcements stay Arabic (ar-EG).
  const { isRtl, dir, tDynamic } = useLanguage()

  const searchParams = useSearchParams()
  const branchFromUrl = searchParams.get('branch')

  const [clinic, setClinic] = useState<any>(null)
  const [branches, setBranches] = useState<any[]>([])
  const [appointments, setAppointments] = useState<any[]>([])
  const [totalWaitingCount, setTotalWaitingCount] = useState<number | null>(null)
  const [selectedBranchId, setSelectedBranchId] = useState<string>(branchFromUrl || 'all')
  const [currentTime, setCurrentTime] = useState<string>('')
  const [currentDateStr, setCurrentDateStr] = useState<string>('')
  const [isAudioEnabled, setIsAudioEnabled] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)

  // Tracking refs for real-time patient announcements
  const lastAnnouncedCallKeyRef = useRef<string | null>(null)
  const isFirstDataLoadRef = useRef<boolean>(true)

  // Light / Dark Mode State
  const [themeMode, setThemeMode] = useState<'dark' | 'light'>('dark')

  // Screen Settings Modal State
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [isSavingSettings, setIsSavingSettings] = useState(false)

  // Default texts
  const defaultTickerText = useMemo(() => {
    const cName = clinic?.clinicName || (isRtl ? 'العيادة الطبية' : 'the clinic')
    return isRtl
      ? `أهلاً بكم في ${cName} • نرجو من السادة المرضى الكرام الالتزام بأرقام الدور الموضحة بالشاشة • نعتذر عن أي انتظار ونتمنى لكم الشفاء العاجل ودوام الصحة والعافية • للاستفسارات والحجز يرجى مراجعة موظف الاستقبال.`
      : `Welcome to ${cName} • Dear patients, please follow the queue numbers shown on the screen • We apologize for any wait and wish you a speedy recovery and good health • For inquiries and bookings, please see reception.`
  }, [clinic?.clinicName, isRtl])

  const defaultInstructionsText = isRtl
    ? 'يُرجى الالتزام بالهدوء داخل صالة الانتظار وتجهيز كارت الكشف أو رسالة الواتساب. سيتم إطلاق تنبيه صوتي والنداء التلقائي على المريض عند استدعاء كل دور.'
    : 'Please keep the waiting area quiet and have your booking card or WhatsApp message ready. A chime and an automatic voice call will sound each time a turn is called.'

  // TV Screen Config
  const [tvConfig, setTvConfig] = useState<TvConfig>({
    tickerText: '',
    instructionsText: '',
    showPatientName: false,
    announceName: false,
    tickerSpeed: 'normal',
    tickerDirection: 'rtl',
    voiceGender: 'female',
    announcementPhrase: 'patient_number',
    chimeSound: 'luxury',
    speechTone: 'calm',
    announcementContent: DEFAULT_TV_ANNOUNCEMENT_CONTENT,
  })
  const [labQueue, setLabQueue] = useState<{
    currentLabOrder: any | null
    nextWaitingLabOrders: any[]
    totalWaitingLab: number
  } | null>(null)
  const lastLabCallKeyRef = useRef<string | null>(null)
  const audioQueueRef = useRef<Array<{
    turnNumber: string | number
    patientName?: string
    patientCode?: string | number
    destination: 'clinic' | 'lab'
    genderOverride?: 'female' | 'male'
    toneOverride?: 'calm' | 'natural' | 'quick'
  }>>([])
  const isAudioQueueRunningRef = useRef(false)

  // Audio Context Ref
  const audioCtxRef = useRef<AudioContext | null>(null)

  const voiceSequence = useRef(0)
  const playingVoice = useRef<AudioBufferSourceNode | null>(null)
  const stopVoice = () => {
    voiceSequence.current++
    playingVoice.current?.stop()
    playingVoice.current = null
    window.speechSynthesis?.cancel()
  }
  useEffect(() => () => stopVoice(), [])

  // Toggle audio state with persistent storage
  const setAudioState = (enabled: boolean) => {
    if (!enabled) stopVoice()
    setIsAudioEnabled(enabled)
    if (typeof window !== 'undefined') {
      localStorage.setItem(`clinic_${slug}_tv_audio`, enabled ? 'true' : 'false')
    }
  }

  const getPatientCallKey = (patient: any) => {
    const displayQ = getPatientQueueDisplay(patient)
    const qNum = displayQ !== '-' ? displayQ : '1'
    return `${patient.id}_${patient.calledAt || patient.startedAt || qNum}`
  }

  const resumeTvAudioContext = () => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
      if (AudioCtx) {
        if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
          audioCtxRef.current = new AudioCtx()
        }
        if (audioCtxRef.current.state === 'suspended') {
          void audioCtxRef.current.resume().catch(() => {})
        }
      }
    } catch {}
  }

  const toggleTvAudio = (nextState: boolean) => {
    if (nextState) {
      resumeTvAudioContext()
      if (displayedPatient) {
        lastAnnouncedCallKeyRef.current = getPatientCallKey(displayedPatient)
        triggerPatientVoiceCall(
          getPatientQueueDisplay(displayedPatient),
          displayedPatient.patientName
        )
      }
    }
    setAudioState(nextState)
  }

  // Auto-unlock Web Audio Context on first user interaction anywhere on the screen
  useEffect(() => {
    const unlockAudio = () => {
      resumeTvAudioContext()
      setIsAudioEnabled(prev => {
        if (!prev) {
          if (typeof window !== 'undefined') {
            localStorage.setItem(`clinic_${slug}_tv_audio`, 'true')
          }
          return true
        }
        return prev
      })
    }

    window.addEventListener('click', unlockAudio, { once: true })
    window.addEventListener('touchstart', unlockAudio, { once: true })
    window.addEventListener('keydown', unlockAudio, { once: true })

    return () => {
      window.removeEventListener('click', unlockAudio)
      window.removeEventListener('touchstart', unlockAudio)
      window.removeEventListener('keydown', unlockAudio)
    }
  }, [slug])

  // Load Saved Theme, Settings, and Audio state from localStorage
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedTheme = localStorage.getItem(`clinic_${slug}_tv_theme`) as 'dark' | 'light'
      if (savedTheme) {
        setThemeMode(savedTheme)
      }

      const savedAudio = localStorage.getItem(`clinic_${slug}_tv_audio`)
      if (savedAudio === 'true') {
        try {
          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
          if (AudioCtx) {
            if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
              audioCtxRef.current = new AudioCtx()
            }
            if (audioCtxRef.current.state === 'running') {
              setIsAudioEnabled(true)
            } else {
              void audioCtxRef.current.resume().then(() => {
                if (audioCtxRef.current?.state === 'running') {
                  setIsAudioEnabled(true)
                }
              }).catch(() => {})
            }
          }
        } catch (e) {}
      }

      const savedConfig = localStorage.getItem(`clinic_${slug}_tv_settings`)
      if (savedConfig) {
        try {
          const parsed = JSON.parse(savedConfig)
          setTvConfig(prev => ({
            ...prev,
            ...parsed,
            showPatientName: parsed.showPatientName ?? false,
            announceName: parsed.announceName ?? false,
            tickerDirection: parsed.tickerDirection || 'rtl',
            voiceGender: parsed.voiceGender || 'female',
            announcementPhrase: parsed.announcementPhrase || 'patient_number',
            chimeSound: parsed.chimeSound || 'luxury',
            speechTone: parsed.speechTone || 'calm',
            announcementContent: {
              ...DEFAULT_TV_ANNOUNCEMENT_CONTENT,
              ...(parsed.announcementContent || {}),
            },
          }))
        } catch (e) {}
      }
    }
  }, [slug])

  // Sync settings with Firestore clinic doc if available
  useEffect(() => {
    if (clinic?.tvSettings) {
      setTvConfig(prev => ({
        ...prev,
        tickerText: clinic.tvSettings.tickerText || prev.tickerText,
        instructionsText: clinic.tvSettings.instructionsText || prev.instructionsText,
        showPatientName: clinic.tvSettings.showPatientName !== undefined ? clinic.tvSettings.showPatientName : prev.showPatientName,
        announceName: clinic.tvSettings.announceName !== undefined ? clinic.tvSettings.announceName : prev.announceName,
        tickerSpeed: clinic.tvSettings.tickerSpeed || prev.tickerSpeed,
        tickerDirection: clinic.tvSettings.tickerDirection || prev.tickerDirection || 'rtl',
        voiceGender: clinic.tvSettings.voiceGender || prev.voiceGender || 'female',
        announcementPhrase: clinic.tvSettings.announcementPhrase || prev.announcementPhrase || 'patient_number',
        chimeSound: clinic.tvSettings.chimeSound || prev.chimeSound || 'luxury',
        speechTone: clinic.tvSettings.speechTone || prev.speechTone || 'calm',
        announcementContent: {
          ...DEFAULT_TV_ANNOUNCEMENT_CONTENT,
          ...(prev.announcementContent || {}),
          ...(clinic.tvSettings.announcementContent || {}),
        },
      }))
    }
  }, [clinic?.tvSettings])

  // Cairo today date string - reactive across midnight Cairo time (A11 Fix)
  const [cairoTodayDate, setCairoTodayDate] = useState<string>(() => {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())
    } catch (e) {
      const d = new Date()
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }
  })

  // Clock Ticker (Runs every second)
  useEffect(() => {
    const updateClock = () => {
      const now = new Date()
      const timeStr = new Intl.DateTimeFormat(isRtl ? 'ar-EG' : 'en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
        timeZone: 'Africa/Cairo'
      }).format(now)

      const dateText = new Intl.DateTimeFormat(isRtl ? 'ar-EG' : 'en-US', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'Africa/Cairo'
      }).format(now)

      setCurrentTime(timeStr)
      setCurrentDateStr(dateText)

      try {
        const todayCairo = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(now)
        setCairoTodayDate(prev => prev !== todayCairo ? todayCairo : prev)
      } catch (e) {}
    }

    updateClock()
    const interval = setInterval(updateClock, 1000)
    return () => clearInterval(interval)
  }, [isRtl])

  // Web Audio API Synthesized Luxury Hospital & Airport Chimes
  const playChimeSound = (style: 'luxury' | 'classic' | 'none' = tvConfig.chimeSound || 'luxury') => {
    if (style === 'none') return
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
      if (!AudioCtx) return
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx()
      }
      const ctx = audioCtxRef.current
      if (ctx.state === 'suspended') {
        ctx.resume()
      }

      const now = ctx.currentTime

      if (style === 'classic') {
        // Classic Airport Double-Ding (D5 -> A5)
        const osc1 = ctx.createOscillator()
        const g1 = ctx.createGain()
        osc1.type = 'sine'
        osc1.frequency.setValueAtTime(587.33, now)
        g1.gain.setValueAtTime(0.001, now)
        g1.gain.exponentialRampToValueAtTime(0.22, now + 0.03)
        g1.gain.exponentialRampToValueAtTime(0.001, now + 0.5)
        osc1.connect(g1)
        g1.connect(ctx.destination)
        osc1.start(now)
        osc1.stop(now + 0.5)

        const osc2 = ctx.createOscillator()
        const g2 = ctx.createGain()
        osc2.type = 'sine'
        osc2.frequency.setValueAtTime(880.0, now + 0.22)
        g2.gain.setValueAtTime(0.001, now + 0.22)
        g2.gain.exponentialRampToValueAtTime(0.25, now + 0.25)
        g2.gain.exponentialRampToValueAtTime(0.001, now + 0.8)
        osc2.connect(g2)
        g2.connect(ctx.destination)
        osc2.start(now + 0.22)
        osc2.stop(now + 0.8)
        return
      }

      // Luxury 3-Tone Pentatonic Harmonic Bell (F5 -> A5 -> C6)
      // Produces an ultra-soothing, premium medical center chime
      const notes = [
        { freq: 698.46, time: 0.0, duration: 0.75, vol: 0.22 },
        { freq: 880.00, time: 0.22, duration: 0.85, vol: 0.24 },
        { freq: 1046.50, time: 0.46, duration: 1.15, vol: 0.26 }
      ]

      notes.forEach(({ freq, time, duration, vol }) => {
        const noteStart = now + time
        const noteEnd = noteStart + duration

        // Fundamental pure sine tone
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(freq, noteStart)

        gain.gain.setValueAtTime(0.0001, noteStart)
        gain.gain.exponentialRampToValueAtTime(vol, noteStart + 0.035)
        gain.gain.exponentialRampToValueAtTime(0.0001, noteEnd)

        osc.connect(gain)

        // Soft harmonic overtone for crystalline warmth
        const harmOsc = ctx.createOscillator()
        const harmGain = ctx.createGain()
        harmOsc.type = 'triangle'
        harmOsc.frequency.setValueAtTime(freq * 2, noteStart)
        harmGain.gain.setValueAtTime(0.0001, noteStart)
        harmGain.gain.exponentialRampToValueAtTime(vol * 0.18, noteStart + 0.03)
        harmGain.gain.exponentialRampToValueAtTime(0.0001, noteEnd - 0.2)

        harmOsc.connect(harmGain)

        gain.connect(ctx.destination)
        harmGain.connect(ctx.destination)

        osc.start(noteStart)
        osc.stop(noteEnd)
        harmOsc.start(noteStart)
        harmOsc.stop(noteEnd)
      })
    } catch (e) {
      console.warn('Audio chime error:', e)
    }
  }

  async function loadVoiceClip(url: string, ctx: AudioContext) {
    const cached = getCachedAudio(url)
    if (cached) return cached
    const response = await fetch(url, { signal: AbortSignal.timeout(9000) })
    if (!response.ok) throw new Error('CALL_AUDIO_UNAVAILABLE')
    const buffer = await ctx.decodeAudioData(await response.arrayBuffer())
    setCachedAudio(url, buffer)
    return buffer
  }

  async function speakAnnouncement(
    turnNumber: string | number, patientName: string | undefined, callName: boolean,
    gender: 'female' | 'male', phraseType: TvConfig['announcementPhrase'],
    tone: TvConfig['speechTone'], sequence: number,
    options?: { patientCode?: string | number; destination?: 'clinic' | 'lab' }
  ) {
    const ctx = audioCtxRef.current
    if (!ctx || sequence !== voiceSequence.current) return
    const contentCfg = tvConfig.announcementContent || DEFAULT_TV_ANNOUNCEMENT_CONTENT
    const prefix = phraseType === 'turn_number' ? 'دور رقم' : 'مريض رقم'
    const allowedName = (callName || contentCfg.includePatientName) && tvConfig.showPatientName ? patientName?.trim() : ''
    const ticket = buildVoiceAnnouncementText(
      {
        ...contentCfg,
        includePatientName: Boolean(allowedName),
      },
      {
        turnNumber: numberToArabicWords(turnNumber),
        patientName: allowedName || undefined,
        patientCode: options?.patientCode !== undefined ? String(options.patientCode) : undefined,
        destination: options?.destination || 'clinic',
      },
    )
    const rate = tone === 'calm' ? 0.96 : tone === 'quick' ? 1.05 : 1
    const [number, recording] = await Promise.allSettled([
      loadVoiceClip(`/api/tts?text=${encodeURIComponent(ticket)}&gender=${gender}&tl=ar`, ctx),
      loadVoiceClip(`/audio/queue/${gender}.mp3`, ctx)
    ])
    if (sequence !== voiceSequence.current) return
    for (const clip of [number, recording]) {
      if (sequence !== voiceSequence.current) return
      if (clip.status !== 'fulfilled') continue
      const source = ctx.createBufferSource()
      source.buffer = clip.value
      source.playbackRate.value = rate
      source.connect(ctx.destination)
      playingVoice.current = source
      await new Promise<void>(resolve => {
        source.onended = () => { source.disconnect(); resolve() }
        source.start()
      })
    }
    if (sequence !== voiceSequence.current) return
    playingVoice.current = null
    if (number.status === 'rejected' && 'speechSynthesis' in window) {
      const utterance = new SpeechSynthesisUtterance(ticket)
      utterance.lang = 'ar-EG'
      const keywords = gender === 'male' ? /\b(male|shakir|hamed|maged|tarik)\b/i : /\b(female|salma|hoda|laila|zeina)\b/i
      utterance.voice = window.speechSynthesis.getVoices().find(v => /^ar/i.test(v.lang) && keywords.test(v.name)) || null
      await new Promise<void>(resolve => {
        utterance.onend = () => resolve()
        utterance.onerror = () => resolve()
        window.speechSynthesis.speak(utterance)
      })
    }
  }

  const processAudioQueue = async () => {
    if (isAudioQueueRunningRef.current) return
    isAudioQueueRunningRef.current = true
    try {
      while (audioQueueRef.current.length > 0) {
        const nextCall = audioQueueRef.current.shift()
        if (!nextCall) continue
        const sequence = voiceSequence.current
        resumeTvAudioContext()
        const chimeType = tvConfig.chimeSound || 'luxury'
        playChimeSound(chimeType)
        const delayMs = chimeType === 'none' ? 120 : 1050
        await new Promise((r) => setTimeout(r, delayMs))
        await speakAnnouncement(
          nextCall.turnNumber,
          nextCall.patientName,
          tvConfig.announceName,
          nextCall.genderOverride || tvConfig.voiceGender,
          tvConfig.announcementPhrase,
          nextCall.toneOverride || tvConfig.speechTone,
          sequence,
          { patientCode: nextCall.patientCode, destination: nextCall.destination }
        )
      }
    } finally {
      isAudioQueueRunningRef.current = false
    }
  }

  // Combined Chime + Voice Call Trigger (Sequential non-overlapping queue)
  const triggerPatientVoiceCall = (
    turnNumber: string | number,
    patientName?: string,
    genderOverride?: 'female' | 'male',
    toneOverride?: 'calm' | 'natural' | 'quick',
    extra?: { patientCode?: string | number; destination?: 'clinic' | 'lab' }
  ) => {
    audioQueueRef.current.push({
      turnNumber,
      patientName,
      patientCode: extra?.patientCode,
      destination: extra?.destination || 'clinic',
      genderOverride,
      toneOverride,
    })
    void processAudioQueue()
  }

  // 1. Real-time Clinic Document Listener
  useEffect(() => {
    if (!slug) return
    const unsubClinic = watchPublicClinicProfile(slug, (data) => { setClinic(data) })
    return () => unsubClinic()
  }, [slug])

  // 2. Public branch listing. Do not use a second Firestore listener that
  // races against the TV queue API and renders stale or foreign branches.
  useEffect(() => {
    if (!slug) return
    let cancelled = false
    const loadBranches = async () => {
      try {
        const res = await fetch(`/api/clinic/${encodeURIComponent(slug)}/branches`, { cache: 'no-store' })
        if (!res.ok) return
        const data = await res.json()
        if (!cancelled && Array.isArray(data.branches)) {
          setBranches(data.branches.filter((b: any) => !b.isArchived))
        }
      } catch (error) {
        console.warn('[TV] Could not refresh registered branches:', error)
      }
    }
    void loadBranches()
    return () => { cancelled = true }
  }, [slug])

  // 3. One authoritative queue feed via Durable Object WebSocket push with
  // strict monotonic watermark protection and fallback polling only when WS is closed.
  useEffect(() => {
    if (!slug) return
    let cancelled = false
    let requestInFlight = false
    let pendingPoll = false
    let scheduledTimer: number | null = null
    let bootFallbackTimer: number | null = null
    let currentController: AbortController | null = null
    let tvWatermark: QueueWatermark | null = null
    let pollSeq = 0
    let lastAcceptedSeq = 0
    let hasReceivedSnapshot = false
    let wsConnected = false
    isFirstDataLoadRef.current = true
    lastAnnouncedCallKeyRef.current = null

    const clearScheduled = () => {
      if (scheduledTimer !== null) {
        window.clearTimeout(scheduledTimer)
        scheduledTimer = null
      }
    }

    let retryingQueue = false

    const scheduleNext = () => {
      clearScheduled()
      if (cancelled || wsConnected) return
      if (document.visibilityState !== 'visible') return
      const delayMs = retryingQueue ? 30000 : 4000
      scheduledTimer = window.setTimeout(() => void pollTvApi(false), delayMs)
    }

    const applyTvPayload = (data: Record<string, any>, reqSeq: number) => {
      if (cancelled || !data.tvQueue) return
      hasReceivedSnapshot = true
      if (bootFallbackTimer !== null) {
        window.clearTimeout(bootFallbackTimer)
        bootFallbackTimer = null
      }
      const incomingWatermark: QueueWatermark | null = data.queueWatermark || null
      if (
        !shouldAcceptQueueSnapshot(tvWatermark, incomingWatermark, {
          reqSeq,
          lastAcceptedSeq,
        })
      ) {
        return
      }
      lastAcceptedSeq = Math.max(lastAcceptedSeq, reqSeq)
      tvWatermark = mergeQueueWatermark(tvWatermark, incomingWatermark)

      const list: any[] = []
      const current = data.tvQueue.currentPatient
      if (current && current.id) {
        list.push({
          ...current,
          queue_number: current.queueNumber,
          branch_id: current.branchId || current.branch_id,
        })
      }
      if (Array.isArray(data.tvQueue.nextWaitingPatients)) {
        for (const patient of data.tvQueue.nextWaitingPatients) {
          if (!patient?.id || list.some(existing => existing.id === patient.id)) continue
          list.push({
            ...patient,
            queue_number: patient.queueNumber,
            branch_id: patient.branchId || patient.branch_id,
          })
        }
      }
      // The initial snapshot is not a new call. It must not unexpectedly
      // play the announcement when a TV is opened midway through a visit.
      if (isFirstDataLoadRef.current) {
        isFirstDataLoadRef.current = false
        const initial = list.find(a => a.status === 'in_progress' || a.status === 'examining')
        if (initial) {
          const num = getPatientQueueDisplay(initial)
          lastAnnouncedCallKeyRef.current =
            `${initial.id}_${initial.calledAt || initial.startedAt || num}`
        }
      }
      setTotalWaitingCount(typeof data.totalWaiting === 'number' ? data.totalWaiting : null)
      setAppointments(list)
      if (data.labQueue) {
        setLabQueue(data.labQueue)
        const currentLab = data.labQueue.currentLabOrder
        if (currentLab) {
          const labKey = `${currentLab.id}_${currentLab.calledAt || currentLab.labQueueNumber}`
          if (lastLabCallKeyRef.current === null) {
            lastLabCallKeyRef.current = labKey
          } else if (lastLabCallKeyRef.current !== labKey) {
            lastLabCallKeyRef.current = labKey
            if (isAudioEnabled) {
              triggerPatientVoiceCall(
                currentLab.labQueueNumber,
                currentLab.patientName,
                undefined,
                undefined,
                { patientCode: currentLab.patientCode, destination: 'lab' }
              )
            }
          }
        }
      } else {
        setLabQueue(null)
      }
    }

    const pollTvApi = async (immediate = false) => {
      if (cancelled) return
      if (document.visibilityState !== 'visible') return
      if (immediate) clearScheduled()
      if (requestInFlight) {
        pendingPoll = true
        return
      }
      requestInFlight = true
      const reqSeq = ++pollSeq
      const controller = new AbortController()
      currentController = controller
      try {
        const branchParam = selectedBranchId !== 'all'
          ? `&branchId=${encodeURIComponent(selectedBranchId)}` : ''
        const res = await fetch(
          `/api/clinic/${encodeURIComponent(slug)}/queue?tv=1${branchParam}`,
          { cache: 'no-store', credentials: 'same-origin', signal: controller.signal },
        )
        if (!res.ok) throw new Error(`QUEUE_HTTP_${res.status}`)
        const data = await res.json()
        if (cancelled || !data.success || !data.tvQueue) return

        retryingQueue = false
        applyTvPayload(data, reqSeq)
      } catch (error) {
        retryingQueue = true
        if (!cancelled && !(error instanceof Error && error.name === 'AbortError')) {
          // Preserve last valid state on network failure. Never blank the
          // screen just because a single HTTP request failed.
          console.warn('[TV] Queue refresh failed; keeping last valid state:', error)
        }
      } finally {
        if (currentController === controller) currentController = null
        requestInFlight = false
        if (pendingPoll && !cancelled) {
          pendingPoll = false
          void pollTvApi(true)
        } else {
          scheduleNext()
        }
      }
    }

    const wsHandle = connectClinicQueueWebSocket({
      slug,
      role: 'tv',
      branchId: selectedBranchId,
      onSnapshot: (payload) => {
        if (cancelled || !payload.tvQueue) return
        const reqSeq = ++pollSeq
        applyTvPayload(payload, reqSeq)
      },
      onConnectionChange: (connected) => {
        if (cancelled) return
        wsConnected = connected
        if (connected) {
          clearScheduled()
        } else if (document.visibilityState === 'visible') {
          scheduleNext()
        }
      },
    })

    bootFallbackTimer = window.setTimeout(() => {
      bootFallbackTimer = null
      if (!cancelled && !hasReceivedSnapshot && !wsHandle.isConnected()) {
        void pollTvApi(true)
      }
    }, 1200)

    const onSignal = () => {
      if (!wsHandle.isConnected()) void pollTvApi(true)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        if (!wsHandle.isConnected()) void pollTvApi(true)
      } else {
        clearScheduled()
      }
    }
    const unsubscribeSignal = subscribeClinicQueueSignal(slug, onSignal)
    window.addEventListener('focus', onSignal)
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      cancelled = true
      if (bootFallbackTimer !== null) {
        window.clearTimeout(bootFallbackTimer)
        bootFallbackTimer = null
      }
      clearScheduled()
      wsHandle.close()
      currentController?.abort()
      unsubscribeSignal()
      window.removeEventListener('focus', onSignal)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [slug, selectedBranchId])

  // Filter for Active Branch
  const branchAppointments = useMemo(() => {
    return appointments.filter(a => {
      if (selectedBranchId && selectedBranchId !== 'all') {
        const apptBranch = a.branch_id || a.branchId
        const isMain = selectedBranchId === 'main' || branches?.find((b: any) => b.isMain)?.id === selectedBranchId || clinic?.branches?.find((b: any) => b.isMain)?.id === selectedBranchId
        return apptBranch ? apptBranch === selectedBranchId : isMain
      }
      return true
    })
  }, [appointments, selectedBranchId, clinic, branches])

  // Current Patient (Status: in_progress or examining)
  const currentPatient = useMemo(() => {
    return branchAppointments.find(a => a.status === 'in_progress' || a.status === 'examining') || null
  }, [branchAppointments])

  useEffect(() => {
    setTotalWaitingCount(null)
  }, [selectedBranchId])
  const displayedPatient = currentPatient

  // Next Waiting Patients (use unified sortQueue clinical engine to match doctor's order)
  const nextWaitingPatients = useMemo(() => {
    return sortQueue(branchAppointments, clinic).slice(0, 5)
  }, [branchAppointments, clinic])

    // Trigger Voice Call when serving patient changes, enters, or is recalled (A10 Fix)
  useEffect(() => {
    if (!currentPatient) return

    const displayQ = getPatientQueueDisplay(currentPatient)
    const qNum = displayQ !== '-' ? displayQ : '1'
    const currentCallKey = getPatientCallKey(currentPatient)

    // When first patient enters, turn changes, or patient is called/recalled, trigger announcement
    if (lastAnnouncedCallKeyRef.current !== currentCallKey) {
      if (!isAudioEnabled) return
      lastAnnouncedCallKeyRef.current = currentCallKey
      triggerPatientVoiceCall(qNum, currentPatient.patientName)
    }
  }, [currentPatient, isAudioEnabled, tvConfig.announceName, tvConfig.voiceGender, tvConfig.announcementPhrase, tvConfig.speechTone, tvConfig.chimeSound])

  // Toggle Theme Mode (Dark <-> Light)
  const toggleTheme = () => {
    const nextMode = themeMode === 'dark' ? 'light' : 'dark'
    setThemeMode(nextMode)
    if (typeof window !== 'undefined') {
      localStorage.setItem(`clinic_${slug}_tv_theme`, nextMode)
    }
  }

  // Toggle Fullscreen
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {})
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {})
    }
  }

  // Save Settings (Local + Cloud Firestore)
  const handleSaveSettings = async () => {
    setIsSavingSettings(true)
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem(`clinic_${slug}_tv_settings`, JSON.stringify(tvConfig))
      }

      const token = typeof window !== 'undefined' ? localStorage.getItem('clinic_session_token') : null
      if (token && clinic?.id) {
        const response = await fetch(
          `/api/clinic/${encodeURIComponent(slug)}/settings`,
          {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tvSettings: tvConfig }),
          },
        )
        if (!response.ok) throw new Error('TV_SETTINGS_NOT_SAVED_ON_SERVER')
        toast.success((isRtl ? 'تم حفظ إعدادات الشاشة والنداء الصوتي بنجاح' : 'Screen and voice calling settings saved'))
      } else {
        toast.success((isRtl ? 'تم حفظ الإعدادات محلياً للشاشة بنجاح' : 'Settings saved locally for this screen'))
      }
      setIsSettingsOpen(false)
    } catch (e) {
      toast.success((isRtl ? 'تم حفظ الإعدادات محلياً للشاشة بنجاح' : 'Settings saved locally for this screen'))
      setIsSettingsOpen(false)
    } finally {
      setIsSavingSettings(false)
    }
  }

  // Check if TV Screen feature is enabled for clinic by Owner / Package
  const isTvEnabled = useMemo(() => {
    if (!clinic) return true
    return isClinicFeatureEnabled(clinic, 'tvScreen')
  }, [clinic])

  // Active branch label
  const activeBranchName = useMemo(() => {
    if (selectedBranchId !== 'all') {
      const bObj = branches?.find((b: any) => b.id === selectedBranchId) || clinic?.branches?.find((b: any) => b.id === selectedBranchId)
      return bObj?.name ? tDynamic(bObj.name) : (isRtl ? 'الفرع المحدد' : 'Selected branch')
    }
    return clinic?.branchName ? tDynamic(clinic.branchName) : (isRtl ? 'الفرع الرئيسي' : 'Main Branch')
  }, [selectedBranchId, branches, clinic, isRtl, tDynamic])

  // Computed display texts
  const activeTickerText = tvConfig.tickerText && tvConfig.tickerText.trim() ? tvConfig.tickerText.trim() : defaultTickerText
  const activeInstructionsText = tvConfig.instructionsText && tvConfig.instructionsText.trim() ? tvConfig.instructionsText.trim() : defaultInstructionsText

  const marqueeDuration = tvConfig.tickerSpeed === 'fast' ? '18s' : tvConfig.tickerSpeed === 'slow' ? '40s' : '28s'
  const marqueeAnimationClass = tvConfig.tickerDirection === 'ltr' ? 'animate-marquee-ltr' : 'animate-marquee-rtl'

  const isDark = themeMode === 'dark'

  if (clinic && !isTvEnabled) {
    return (
      <div className={`min-h-screen w-full flex flex-col items-center justify-center p-6 text-center select-none ${
        isDark ? 'bg-slate-950 text-white' : 'bg-slate-100 text-slate-900'
      }`} dir={dir}>
        <div className="max-w-md w-full p-8 rounded-3xl border border-rose-500/20 bg-rose-500/5 backdrop-blur-xl shadow-2xl space-y-5">
          <div className="w-20 h-20 rounded-3xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center mx-auto text-rose-500 shadow-lg">
            <Tv className="w-10 h-10" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-black text-foreground">{isRtl ? 'شاشة التلفزيون الذكية غير مفعلة' : 'Smart TV screen is not enabled'}</h2>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {isRtl ? 'تم إيقاف خدمة شاشة الانتظار والنداء الصوتي لهذه العيادة من قبل إدارة المنصة أو باقة الاشتراك الحالية. يرجى التواصل مع إدارة النظام لتفعيل الشاشة أو ترقية الباقة.' : 'The waiting room screen and voice calling are disabled for this clinic by the platform administrator or the current plan. Please contact the system administrator to enable the screen or upgrade your plan.'}
            </p>
          </div>
          <div className="pt-2">
            <Link
              href={`/clinic/${slug}`}
              className="inline-flex items-center justify-center w-full h-11 rounded-2xl bg-primary hover:bg-primary-hover text-white text-xs font-black shadow-md transition-all active:scale-95"
            >
              {isRtl ? 'العودة لصفحة العيادة' : 'Back to clinic page'}
            </Link>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      dir={dir}
      className={`min-h-screen font-sans overflow-hidden flex flex-col justify-between select-none relative transition-colors duration-300 ${
        isDark ? 'bg-slate-950 text-white' : 'bg-slate-100 text-slate-900'
      }`}
    >
      {/* Dynamic Ambient Background Glow */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        {isDark ? (
          <>
            <div className="absolute -top-40 -right-40 w-96 h-96 bg-blue-600/20 rounded-full blur-[140px] animate-pulse" />
            <div className="absolute top-1/2 left-1/4 w-96 h-96 bg-cyan-500/15 rounded-full blur-[160px] animate-pulse" />
            <div className="absolute -bottom-40 right-1/3 w-96 h-96 bg-emerald-500/15 rounded-full blur-[150px] animate-pulse" />
          </>
        ) : (
          <>
            <div className="absolute -top-40 -right-40 w-96 h-96 bg-blue-200/50 rounded-full blur-[120px]" />
            <div className="absolute top-1/2 left-1/4 w-96 h-96 bg-cyan-100/60 rounded-full blur-[140px]" />
            <div className="absolute -bottom-40 right-1/3 w-96 h-96 bg-emerald-100/50 rounded-full blur-[130px]" />
          </>
        )}
      </div>

      {/* TOP HEADER */}
      <header className={`relative z-20 px-8 py-5 border-b backdrop-blur-xl flex items-center justify-between shadow-lg transition-colors ${
        isDark
          ? 'border-white/10 bg-slate-900/70 text-white'
          : 'border-slate-200/90 bg-white/85 text-slate-900'
      }`}>
        <div className="flex items-center gap-4">
          <div className={`w-14 h-14 rounded-2xl border p-2 flex items-center justify-center shadow-md ${
            isDark ? 'bg-white/10 border-white/15' : 'bg-slate-50 border-slate-200'
          }`}>
            {clinic?.logoUrl ? (
              <img src={clinic.logoUrl} alt={clinic.clinicName} className="w-full h-full object-contain" />
            ) : (
              <Stethoscope className={`w-8 h-8 ${isDark ? 'text-cyan-400' : 'text-blue-600'}`} />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className={`text-2xl font-black tracking-wide ${isDark ? 'text-white' : 'text-slate-900'}`}>
                {clinic?.clinicName || (isRtl ? 'العيادة الطبية' : 'Medical Clinic')}
              </h1>
              <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${
                isDark
                  ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30'
                  : 'bg-blue-50 text-blue-700 border-blue-200'
              }`}>
                {activeBranchName}
              </span>
            </div>
            <p className={`text-sm font-semibold mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
              {clinic?.doctorName ? doctorDisplayName(clinic.doctorName, isRtl) : (isRtl ? 'العيادة' : 'Clinic')} {clinic?.specialty ? `• ${clinic.specialty}` : ''}
            </p>
          </div>
        </div>

        {/* Digital Clock & Date */}
        <div className="flex items-center gap-6 sm:gap-8">
          <div className="text-center font-mono">
            <div className={`text-3xl font-black tracking-widest ${
              isDark
                ? 'text-cyan-400 drop-shadow-[0_0_15px_rgba(34,211,238,0.4)]'
                : 'text-blue-600 drop-shadow-sm'
            }`}>
              {currentTime || '--:--:--'}
            </div>
            <div className={`text-xs font-bold mt-0.5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              {currentDateStr}
            </div>
          </div>

          {/* Quick Controls: Voice Audio, Theme Mode, Settings, Fullscreen */}
          <div className="flex items-center gap-2">
            
            {/* Audio Toggle Button */}
            <button
              onClick={() => toggleTvAudio(!isAudioEnabled)}
              className={`p-3 rounded-2xl border transition-all cursor-pointer ${
                isAudioEnabled
                  ? isDark
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300 shadow-[0_0_15px_rgba(16,185,129,0.3)]'
                    : 'bg-emerald-50 border-emerald-300 text-emerald-700 shadow-sm'
                  : isDark
                    ? 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
                    : 'bg-slate-100 border-slate-200 text-slate-600 hover:text-slate-900'
              }`}
              title={isAudioEnabled ? (isRtl ? 'النداء الصوتي مفعل' : 'Voice calling is on') : (isRtl ? 'تفعيل النداء الصوتي للشاشة' : 'Enable voice calling for this screen')}
            >
              {isAudioEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
            </button>

            {/* Dark / Light Mode Switcher */}
            <button
              onClick={toggleTheme}
              className={`p-3 rounded-2xl border transition-all cursor-pointer ${
                isDark
                  ? 'bg-white/5 hover:bg-white/10 border-white/10 text-amber-300'
                  : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-amber-600 shadow-xs'
              }`}
              title={isDark ? (isRtl ? 'التحويل إلى الوضع الفاتح (Light Mode)' : 'Switch to light mode') : (isRtl ? 'التحويل إلى الوضع الليلي (Dark Mode)' : 'Switch to dark mode')}
            >
              {isDark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>

            {/* Screen Customization Settings Button */}
            <button
              onClick={() => setIsSettingsOpen(true)}
              className={`p-3 rounded-2xl border transition-all cursor-pointer ${
                isDark
                  ? 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300 hover:text-white'
                  : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700 shadow-xs'
              }`}
              title={(isRtl ? 'تخصيص شريط التنبيهات والنداء الصوتي والتعليمات' : 'Customize the ticker, voice calling, and instructions')}
            >
              <Settings className="w-5 h-5" />
            </button>

            {/* Fullscreen Button */}
            <button
              onClick={toggleFullscreen}
              className={`p-3 rounded-2xl border transition-all cursor-pointer ${
                isDark
                  ? 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300 hover:text-white'
                  : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700 shadow-xs'
              }`}
              title={(isRtl ? 'ملء الشاشة للتلفزيون' : 'Full screen for TV')}
            >
              {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </header>

      {/* Audio Enable Prompt Banner if not enabled yet */}
      {!isAudioEnabled && (
        <div className={`relative z-20 border-b px-6 py-2.5 text-center text-xs font-bold flex items-center justify-center gap-3 shadow-sm ${
          isDark
            ? 'bg-blue-600/30 border-blue-500/30 text-blue-200'
            : 'bg-blue-50 border-blue-200 text-blue-800'
        }`}>
          <Megaphone className="w-4 h-4 text-blue-500 animate-bounce" />
          <span>{isRtl ? 'انقر هنا لتفعيل النداء الصوتي الآلي للمرضى والرنين التنبيهي عند استدعاء كل دور 📢' : 'Click here to enable automatic voice calling and the alert chime for each turn 📢'}</span>
          <button
            onClick={() => toggleTvAudio(true)}
            className="px-3 py-1 rounded-xl bg-blue-600 text-white font-black text-xs cursor-pointer hover:bg-blue-700 shadow-xs transition-transform active:scale-95"
          >
            {isRtl ? 'تفعيل النداء الصوتي الآن 🔊' : 'Enable voice calling now 🔊'}
          </button>
        </div>
      )}

      {/* MAIN SCREEN BODY */}
      <main className="relative z-10 flex-1 p-6 md:p-10 grid lg:grid-cols-12 gap-8 items-stretch">
        
        {/* RIGHT COLUMN: HERO (الدور الحالي الآن - 7 cols) */}
        <section className="lg:col-span-7 flex flex-col justify-center">
          <motion.div
            layout
            className={`h-full rounded-3xl p-8 sm:p-10 border-2 backdrop-blur-2xl shadow-2xl flex flex-col justify-between relative overflow-hidden transition-colors ${
              isDark
                ? 'bg-slate-900/80 border-white/15'
                : 'bg-white/95 border-slate-200/90'
            }`}
          >
            {/* Glowing Border Accent */}
            <div className="absolute top-0 right-0 left-0 h-2 bg-gradient-to-r from-cyan-500 via-blue-500 to-emerald-500" />

            {/* Status Heading */}
            <div className={`flex items-center justify-between pb-4 border-b ${
              isDark ? 'border-white/10' : 'border-slate-200'
            }`}>
              <div className="flex items-center gap-3">
                <span className="relative flex h-4 w-4">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-4 w-4 bg-emerald-500 shadow-[0_0_12px_rgba(16,185,129,0.8)]"></span>
                </span>
                <span className="text-xl font-black text-emerald-500 tracking-wider uppercase">
                  {isRtl ? 'الدور الحالي • تفضل بالدخول الآن' : 'Current turn • Please come in now'}
                </span>
              </div>
              <span className={`text-sm font-bold px-3 py-1 rounded-xl border ${
                isDark
                  ? 'bg-white/10 text-slate-300 border-white/10'
                  : 'bg-slate-100 text-slate-700 border-slate-200'
              }`}>
                {isRtl ? 'غرفة الكشف' : 'Consultation room'}
              </span>
            </div>

            {/* Giant Serving Turn Card */}
            {displayedPatient ? (
              <div className="py-8 my-auto text-center space-y-6">
                <div>
                  <span className={`text-base font-bold block tracking-widest uppercase ${
                    isDark ? 'text-slate-400' : 'text-slate-500'
                  }`}>
                    {isRtl ? 'رقم الدور' : 'Queue No.'}
                  </span>
                  <motion.div
                    key={displayedPatient.id + '_' + getPatientQueueDisplay(displayedPatient, 1)}
                    initial={{ scale: 0.85, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 200, damping: 15 }}
                    className={`text-8xl sm:text-9xl font-black font-mono my-2 ${
                      isDark
                        ? 'text-cyan-400 drop-shadow-[0_0_35px_rgba(34,211,238,0.5)]'
                        : 'text-blue-600 drop-shadow-md'
                    }`}
                  >
                    #{getPatientQueueDisplay(displayedPatient, 1)}
                  </motion.div>
                </div>

                <div className="space-y-3">
                  {tvConfig.showPatientName && displayedPatient.patientName && (
                    <h2 className={`text-3xl sm:text-4xl font-black tracking-wide ${
                      isDark ? 'text-white' : 'text-slate-900'
                    }`}>
                      {displayedPatient.patientName}
                    </h2>
                  )}
                  <div className="flex items-center justify-center gap-3 flex-wrap">
                    <span className={`text-lg sm:text-xl font-black px-6 py-2 rounded-2xl border shadow-sm ${
                      isDark
                        ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                        : 'bg-blue-50 text-blue-700 border-blue-200'
                    }`}>
                      {tDynamic(displayedPatient.serviceName) || (isRtl ? 'كشف طبي' : 'Medical Consultation')}
                    </span>
                    {displayedPatient.branchName && (
                      <span className={`text-sm font-bold ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                        • {displayedPatient.branchName}
                      </span>
                    )}
                  </div>
                  <p className={`text-sm font-bold ${isDark ? 'text-emerald-400/90' : 'text-emerald-700'}`}>
                    {isRtl ? '✓ يُرجى التوجه لغرفة الكشف مباشرة' : '✓ Please go directly to the consultation room'}
                  </p>
                </div>
              </div>
            ) : (
              <div className="py-16 my-auto text-center space-y-4">
                <div className={`w-24 h-24 rounded-full border mx-auto flex items-center justify-center ${
                  isDark ? 'bg-white/5 border-white/10 text-slate-500' : 'bg-slate-100 border-slate-200 text-slate-400'
                }`}>
                  <User className="w-12 h-12" />
                </div>
                <h3 className={`text-2xl font-black ${isDark ? 'text-slate-300' : 'text-slate-800'}`}>
                  {isRtl ? 'عيادة الطبيب بانتظار استدعاء المريض القادم' : 'The doctor\'s room is waiting to call the next patient'}
                </h3>
                <p className={`text-sm ${isDark ? 'text-slate-500' : 'text-slate-600'}`}>
                  {isRtl ? 'يرجى من السادة المرضى الكرام التواجد في صالة الانتظار ومتابعة الشاشة' : 'Dear patients, please stay in the waiting area and follow the screen'}
                </p>
              </div>
            )}

            {/* Doctor Card Footer */}
            <div className={`pt-4 border-t flex items-center justify-between text-sm ${
              isDark ? 'border-white/10 text-slate-400' : 'border-slate-200 text-slate-600'
            }`}>
              <div className="flex items-center gap-2 font-bold">
                <Stethoscope className={`w-4 h-4 ${isDark ? 'text-cyan-400' : 'text-blue-600'}`} />
                <span>{clinic?.doctorName ? doctorDisplayName(clinic.doctorName, isRtl, isRtl ? clinic?.doctorTitle : null) : (clinic?.clinicName || (isRtl ? 'طبيب العيادة' : 'Clinic doctor'))}</span>
              </div>
              <div className="font-mono text-xs font-semibold">
                {displayedPatient ? (isRtl ? 'جارٍ الكشف الآن • يرجى الانتظار' : 'Consultation in progress • Please wait') : (isRtl ? 'العيادة جاهزة لاستقبال المرضى' : 'The clinic is ready to receive patients')}
              </div>
            </div>
          </motion.div>

          {isClinicFeatureEnabled(clinic, 'dualTvScreen') && labQueue && (
            <div className={`mt-5 rounded-3xl p-5 border-2 shadow-xl transition-colors ${
              isDark
                ? 'bg-teal-950/60 border-teal-500/40 text-white'
                : 'bg-gradient-to-br from-teal-50 to-emerald-50 border-teal-300 text-teal-950'
            }`}>
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-teal-500/20">
                <div className="flex items-center gap-2">
                  <FlaskConical className="w-5 h-5 text-teal-500" />
                  <span className="text-sm font-black">{isRtl ? 'طابور المعمل والتحاليل' : 'Lab & tests queue'}</span>
                </div>
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-teal-600 text-white">
                  {labQueue.totalWaitingLab} {isRtl ? 'بالانتظار' : 'waiting'}
                </span>
              </div>
              <div className="mt-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-[11px] font-bold opacity-75">{isRtl ? 'الدور الحالي بالمعمل' : 'Current lab turn'}</div>
                  <div className="text-4xl font-black font-mono text-teal-600 dark:text-teal-300">
                    {labQueue.currentLabOrder ? `#${labQueue.currentLabOrder.labQueueNumber}` : '--'}
                  </div>
                  {labQueue.currentLabOrder && tvConfig.showPatientName && (
                    <div className="text-sm font-bold mt-1">{labQueue.currentLabOrder.patientName}</div>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 justify-end">
                  {(labQueue.nextWaitingLabOrders || []).slice(0, 4).map((o: any) => (
                    <span
                      key={o.id}
                      className="px-2.5 py-1 rounded-xl bg-white/80 dark:bg-teal-900/60 border border-teal-200 dark:border-teal-700 text-xs font-black font-mono"
                    >
                      #{o.labQueueNumber}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* LEFT COLUMN: UPCOMING QUEUE (قائمة الانتظار القادمة - 5 cols) */}
        <section className="lg:col-span-5 flex flex-col justify-between">
          <div className={`h-full rounded-3xl p-6 sm:p-7 border backdrop-blur-xl shadow-2xl flex flex-col justify-between space-y-4 transition-colors ${
            isDark
              ? 'bg-slate-900/60 border-white/10 text-white'
              : 'bg-white/90 border-slate-200/90 text-slate-900'
          }`}>
            
            {/* Heading */}
            <div className={`flex items-center justify-between pb-3 border-b ${
              isDark ? 'border-white/10' : 'border-slate-200'
            }`}>
              <div className="flex items-center gap-2">
                <Clock className="w-5 h-5 text-amber-500" />
                <h3 className={`text-lg font-black ${isDark ? 'text-white' : 'text-slate-900'}`}>
                  {isRtl ? 'الأدوار القادمة بالانتظار' : 'Upcoming turns'}
                </h3>
              </div>
              <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full border font-mono ${
                isDark
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}>
                {totalWaitingCount ?? nextWaitingPatients.length} {isRtl ? 'بالانتظار' : 'waiting'}
              </span>
            </div>

            {/* Next Patients List */}
            <div className="flex-1 space-y-3 overflow-hidden">
              <AnimatePresence mode="popLayout">
                {nextWaitingPatients.length > 0 ? (
                  nextWaitingPatients.map((p, idx) => (
                    <motion.div
                      key={p.id}
                      initial={{ opacity: 0, x: 20 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -20 }}
                      transition={{ delay: idx * 0.08 }}
                      className={`p-4 rounded-2xl border transition-all flex items-center justify-between ${
                        idx === 0
                          ? isDark
                            ? 'bg-blue-600/20 border-blue-500/40 shadow-lg shadow-blue-600/10'
                            : 'bg-blue-50/90 border-blue-300 text-blue-950 shadow-sm'
                          : isDark
                            ? 'bg-white/5 border-white/10 text-white'
                            : 'bg-slate-50 border-slate-200 text-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <div className={`w-12 h-12 rounded-xl flex items-center justify-center font-black font-mono text-xl ${
                          idx === 0
                            ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                            : isDark
                              ? 'bg-white/10 text-slate-300'
                              : 'bg-slate-200 text-slate-700'
                        }`}>
                          #{getPatientQueueDisplay(p, idx + 1)}
                        </div>
                        <div>
                          <h4 className={`text-base font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>
                            {tvConfig.showPatientName && p.patientName ? p.patientName : ((isRtl ? 'تذكرة دور #' : 'Ticket #') + getPatientQueueDisplay(p, idx + 1))}
                          </h4>
                          <p className={`text-xs font-semibold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            {tDynamic(p.serviceName) || (isRtl ? 'كشف طبي' : 'Medical Consultation')}
                          </p>
                        </div>
                      </div>

                      <div className="text-end font-mono">
                        {idx === 0 ? (
                          <span className={`text-xs font-bold px-2.5 py-1 rounded-lg border animate-pulse ${
                            isDark
                              ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                              : 'bg-amber-100 text-amber-900 border-amber-300'
                          }`}>
                            {p.priorityNext ? (isRtl ? 'الدور القادم ⚡' : 'Next up ⚡') : (isRtl ? 'التالي في الدور' : 'Next in line')}
                          </span>
                        ) : (
                          <span className={`text-xs font-bold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                            {isRtl ? 'قريباً' : 'Soon'}
                          </span>
                        )}
                      </div>
                    </motion.div>
                  ))
                ) : (
                  <div className={`h-full flex flex-col items-center justify-center text-center p-8 space-y-2 ${
                    isDark ? 'text-slate-500' : 'text-slate-400'
                  }`}>
                    <CheckCircle2 className="w-10 h-10 text-emerald-500/60" />
                    <p className="text-sm font-bold">{isRtl ? 'لا يوجد مرضى آخرين في قائمة الانتظار حالياً' : 'No other patients are waiting right now'}</p>
                  </div>
                )}
              </AnimatePresence>
            </div>

            {/* Editable Instructions Box with Clear Visuals */}
            <div className={`p-4 rounded-2xl border text-xs space-y-1.5 transition-colors ${
              isDark
                ? 'bg-white/5 border-white/10 text-slate-300'
                : 'bg-blue-50/70 border-blue-200/80 text-slate-700 shadow-xs'
            }`}>
              <div className="flex items-center justify-between font-black">
                <div className="flex items-center gap-1.5">
                  <Sparkles className={`w-4 h-4 ${isDark ? 'text-cyan-400' : 'text-blue-600'}`} />
                  <span className={isDark ? 'text-cyan-300' : 'text-blue-800'}>{isRtl ? 'تعليمات صالة الانتظار:' : 'Waiting room instructions:'}</span>
                </div>
                <button
                  onClick={() => setIsSettingsOpen(true)}
                  className="text-[10px] text-primary hover:underline cursor-pointer font-bold"
                >
                  {isRtl ? 'تعديل ✍️' : 'Edit ✍️'}
                </button>
              </div>
              <p className="text-xs leading-relaxed font-medium">
                {activeInstructionsText}
              </p>
            </div>

          </div>
        </section>

      </main>

      {/* BOTTOM TICKER / MARQUEE BANNER (الكلمة اللي ماشية تحت) */}
      <footer className={`relative z-20 border-t px-6 py-3.5 flex items-center overflow-hidden transition-colors ${
        isDark
          ? 'bg-slate-900/95 border-white/10 text-slate-300'
          : 'bg-white/95 border-slate-200 text-slate-800 shadow-lg'
      }`}>
        <div className={`shrink-0 flex items-center gap-2 font-black text-xs pe-4 border-e ${
          isDark ? 'text-cyan-400 border-white/10' : 'text-blue-600 border-slate-200'
        }`}>
          <Sparkles className="w-4 h-4" />
          <span>{isRtl ? 'تنويه العيادة:' : 'Clinic notice:'}</span>
        </div>
        <div className="flex-1 overflow-hidden whitespace-nowrap ps-4">
          <div
            className={`inline-block text-xs font-black tracking-wide ${marqueeAnimationClass}`}
            style={{ animationDuration: marqueeDuration }}
          >
            {activeTickerText}
          </div>
        </div>
      </footer>

      {/* CUSTOMIZE TV SCREEN MODAL */}
      {isSettingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
          <div className={`w-full max-w-xl rounded-3xl border shadow-2xl overflow-hidden my-auto p-6 space-y-4 transition-colors max-h-[92vh] overflow-y-auto ${
            isDark ? 'bg-slate-900 border-white/15 text-white' : 'bg-white border-slate-200 text-slate-900'
          }`}>
            
            {/* Modal Header */}
            <div className={`flex items-center justify-between pb-3 border-b ${
              isDark ? 'border-white/10' : 'border-slate-200'
            }`}>
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-600/20 text-blue-500 flex items-center justify-center">
                  <Settings className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black">{isRtl ? 'إعدادات الشاشة الذكية والنداء الصوتي' : 'Smart screen & voice calling settings'}</h3>
                  <p className="text-xs text-muted-foreground">{isRtl ? 'تخصيص شريط التنبيهات، اتجاه الحركة، وصوت النداء (ذكر / أنثى)' : 'Customize the ticker, scroll direction, and calling voice (male / female)'}</p>
                </div>
              </div>
              <button
                onClick={() => setIsSettingsOpen(false)}
                className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-slate-500/10 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="space-y-4 text-xs font-semibold">
              
              {/* Ticker Text Input */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold block">
                  {isRtl ? 'شريط التنبيهات المتحرك في الأسفل:' : 'Scrolling ticker at the bottom:'}
                </label>
                <textarea
                  rows={2}
                  value={tvConfig.tickerText}
                  onChange={(e) => setTvConfig({ ...tvConfig, tickerText: e.target.value })}
                  placeholder={defaultTickerText}
                  className={`w-full p-3 rounded-2xl border text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 leading-relaxed ${
                    isDark ? 'bg-slate-800/80 border-white/10 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                />
                <p className="text-[11px] text-muted-foreground">
                  {isRtl ? 'اتركه فارغاً لاستخدام النص الترحيبي الافتراضي باسم العيادة.' : 'Leave empty to use the default welcome text with the clinic name.'}
                </p>
              </div>

              {/* Ticker Direction & Speed */}
              <div className="grid sm:grid-cols-2 gap-3">
                
                {/* Ticker Direction (تحديد اتجاه حركة الشريط) */}
                <div className={`p-3 rounded-2xl border space-y-1.5 ${
                  isDark ? 'bg-slate-800/40 border-white/10' : 'bg-slate-50 border-slate-200'
                }`}>
                  <label className="text-xs font-bold block flex items-center gap-1.5">
                    <ArrowLeftRight className="w-3.5 h-3.5 text-blue-500" />
                    <span>{isRtl ? 'اتجاه حركة الشريط:' : 'Ticker direction:'}</span>
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => setTvConfig({ ...tvConfig, tickerDirection: 'rtl' })}
                      className={`py-1.5 rounded-xl text-center text-[11px] font-bold border transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                        tvConfig.tickerDirection === 'rtl'
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : isDark
                            ? 'bg-white/5 border-white/10 text-slate-300'
                            : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <span>{isRtl ? 'يمين لـ يسار ⬅️' : 'Right to left ⬅️'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTvConfig({ ...tvConfig, tickerDirection: 'ltr' })}
                      className={`py-1.5 rounded-xl text-center text-[11px] font-bold border transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                        tvConfig.tickerDirection === 'ltr'
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : isDark
                            ? 'bg-white/5 border-white/10 text-slate-300'
                            : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <span>{isRtl ? 'يسار لـ يمين ➡️' : 'Left to right ➡️'}</span>
                    </button>
                  </div>
                </div>

                {/* Ticker Speed */}
                <div className={`p-3 rounded-2xl border space-y-1.5 ${
                  isDark ? 'bg-slate-800/40 border-white/10' : 'bg-slate-50 border-slate-200'
                }`}>
                  <label className="text-xs font-bold block">{isRtl ? 'سرعة حركة الشريط:' : 'Ticker speed:'}</label>
                  <div className="grid grid-cols-3 gap-1 pt-0.5">
                    {(['slow', 'normal', 'fast'] as const).map(speed => (
                      <button
                        key={speed}
                        type="button"
                        onClick={() => setTvConfig({ ...tvConfig, tickerSpeed: speed })}
                        className={`py-1.5 rounded-xl text-center text-[11px] font-bold border transition-colors cursor-pointer ${
                          tvConfig.tickerSpeed === speed
                            ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                            : isDark
                              ? 'bg-white/5 border-white/10 text-slate-300'
                              : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        {speed === 'slow' ? (isRtl ? 'هادئ 🐢' : 'Slow 🐢') : speed === 'fast' ? (isRtl ? 'سريع ⚡' : 'Fast ⚡') : (isRtl ? 'معتدل 🎯' : 'Medium 🎯')}
                      </button>
                    ))}
                  </div>
                </div>

              </div>

              {/* Voice Gender Selection & Phrasing (تحديد صوت النطق ذكر أو أنثى) */}
              <div className="grid sm:grid-cols-2 gap-3">
                
                {/* Voice Gender Selector */}
                <div className={`p-3 rounded-2xl border space-y-1.5 ${
                  isDark ? 'bg-slate-800/40 border-white/10' : 'bg-slate-50 border-slate-200'
                }`}>
                  <label className="text-xs font-bold block flex items-center gap-1.5">
                    <Mic className="w-3.5 h-3.5 text-purple-500" />
                    <span>{isRtl ? 'صوت النداء (ذكر / أنثى):' : 'Calling voice (male / female):'}</span>
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => setTvConfig({ ...tvConfig, voiceGender: 'female' })}
                      className={`py-1.5 rounded-xl text-center text-[11px] font-bold border transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                        tvConfig.voiceGender === 'female'
                          ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                          : isDark
                            ? 'bg-white/5 border-white/10 text-slate-300'
                            : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <span>{isRtl ? '👩 صوت أنثوي' : '👩 Female voice'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTvConfig({ ...tvConfig, voiceGender: 'male' })}
                      className={`py-1.5 rounded-xl text-center text-[11px] font-bold border transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                        tvConfig.voiceGender === 'male'
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : isDark
                            ? 'bg-white/5 border-white/10 text-slate-300'
                            : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <span>{isRtl ? '👨 صوت ذكوري' : '👨 Male voice'}</span>
                    </button>
                  </div>
                </div>

                {/* Announcement Phrasing */}
                <div className={`p-3 rounded-2xl border space-y-1.5 ${
                  isDark ? 'bg-slate-800/40 border-white/10' : 'bg-slate-50 border-slate-200'
                }`}>
                  <label className="text-xs font-bold block">{isRtl ? 'صيغة النداء:' : 'Calling phrase:'}</label>
                  <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => setTvConfig({ ...tvConfig, announcementPhrase: 'patient_number' })}
                      className={`py-1.5 rounded-xl text-center text-[11px] font-bold border transition-colors cursor-pointer ${
                        tvConfig.announcementPhrase === 'patient_number'
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : isDark
                            ? 'bg-white/5 border-white/10 text-slate-300'
                            : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <span>{isRtl ? 'مريض رقم كذا 🩺' : '"Patient number …" 🩺'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTvConfig({ ...tvConfig, announcementPhrase: 'turn_number' })}
                      className={`py-1.5 rounded-xl text-center text-[11px] font-bold border transition-colors cursor-pointer ${
                        tvConfig.announcementPhrase === 'turn_number'
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : isDark
                            ? 'bg-white/5 border-white/10 text-slate-300'
                            : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <span>{isRtl ? 'دور رقم كذا 🔢' : '"Turn number …" 🔢'}</span>
                    </button>
                  </div>
                </div>

              </div>

              {/* Chime Sound Style & Voice Tone Controls */}
              <div className="grid sm:grid-cols-2 gap-3">
                
                {/* Chime Style Selector */}
                <div className={`p-3 rounded-2xl border space-y-1.5 ${
                  isDark ? 'bg-slate-800/40 border-white/10' : 'bg-slate-50 border-slate-200'
                }`}>
                  <label className="text-xs font-bold block flex items-center justify-between">
                    <span>{isRtl ? 'رنين التنبيه قبل النداء:' : 'Chime before calling:'}</span>
                    <button
                      type="button"
                      onClick={() => playChimeSound(tvConfig.chimeSound || 'luxury')}
                      className="text-[10px] text-blue-500 hover:underline font-bold cursor-pointer"
                    >
                      {isRtl ? 'تجربة الرنة 🔔' : 'Test chime 🔔'}
                    </button>
                  </label>
                  <div className="grid grid-cols-3 gap-1 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setTvConfig({ ...tvConfig, chimeSound: 'luxury' })
                        playChimeSound('luxury')
                      }}
                      className={`py-1.5 rounded-xl text-center text-[10px] font-bold border transition-colors cursor-pointer ${
                        (tvConfig.chimeSound || 'luxury') === 'luxury'
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : isDark
                            ? 'bg-white/5 border-white/10 text-slate-300'
                            : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <span>{isRtl ? 'فاخر 3 نغمات 🔔' : 'Premium 3-tone 🔔'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTvConfig({ ...tvConfig, chimeSound: 'classic' })
                        playChimeSound('classic')
                      }}
                      className={`py-1.5 rounded-xl text-center text-[10px] font-bold border transition-colors cursor-pointer ${
                        tvConfig.chimeSound === 'classic'
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : isDark
                            ? 'bg-white/5 border-white/10 text-slate-300'
                            : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <span>{isRtl ? 'كلاسيكي 🛎️' : 'Classic 🛎️'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTvConfig({ ...tvConfig, chimeSound: 'none' })}
                      className={`py-1.5 rounded-xl text-center text-[10px] font-bold border transition-colors cursor-pointer ${
                        tvConfig.chimeSound === 'none'
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : isDark
                            ? 'bg-white/5 border-white/10 text-slate-300'
                            : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <span>{isRtl ? 'بدون رنين 🔕' : 'No chime 🔕'}</span>
                    </button>
                  </div>
                </div>

                {/* Voice Tone & Cadence */}
                <div className={`p-3 rounded-2xl border space-y-1.5 ${
                  isDark ? 'bg-slate-800/40 border-white/10' : 'bg-slate-50 border-slate-200'
                }`}>
                  <label className="text-xs font-bold block">{isRtl ? 'نبرة وسرعة النطق:' : 'Speech tone & speed:'}</label>
                  <div className="grid grid-cols-3 gap-1 pt-0.5">
                    <button
                      type="button"
                      onClick={() => setTvConfig({ ...tvConfig, speechTone: 'calm' })}
                      className={`py-1.5 rounded-xl text-center text-[10px] font-bold border transition-colors cursor-pointer ${
                        (tvConfig.speechTone || 'calm') === 'calm'
                          ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                          : isDark
                            ? 'bg-white/5 border-white/10 text-slate-300'
                            : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <span>{isRtl ? 'هادئ وناعم 🌸' : 'Calm & soft 🌸'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTvConfig({ ...tvConfig, speechTone: 'natural' })}
                      className={`py-1.5 rounded-xl text-center text-[10px] font-bold border transition-colors cursor-pointer ${
                        tvConfig.speechTone === 'natural'
                          ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                          : isDark
                            ? 'bg-white/5 border-white/10 text-slate-300'
                            : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <span>{isRtl ? 'معتدل إذاعي 🎙️' : 'Natural broadcast 🎙️'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTvConfig({ ...tvConfig, speechTone: 'quick' })}
                      className={`py-1.5 rounded-xl text-center text-[10px] font-bold border transition-colors cursor-pointer ${
                        tvConfig.speechTone === 'quick'
                          ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                          : isDark
                            ? 'bg-white/5 border-white/10 text-slate-300'
                            : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      <span>{isRtl ? 'سريع ⚡' : 'Fast ⚡'}</span>
                    </button>
                  </div>
                </div>

              </div>

              {/* Show Patient Name on Screen Toggle */}
              <div className={`p-3 rounded-2xl border flex items-center justify-between ${
                isDark ? 'bg-slate-800/40 border-white/10' : 'bg-slate-50 border-slate-200'
              }`}>
                <div>
                  <span className="font-bold text-xs block">{isRtl ? 'إظهار اسم المريض على الشاشة' : 'Show patient\'s name on screen'}</span>
                  <span className="text-[11px] text-muted-foreground">
                    {tvConfig.showPatientName ? (isRtl ? 'معروض حالياً على الشاشة' : 'Currently shown on screen') : (isRtl ? 'مخفي تماماً لحفظ خصوصية المرضى (معروض رقم الدور فقط)' : 'Hidden for patient privacy (queue number only)')}
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={tvConfig.showPatientName}
                  onChange={(e) => setTvConfig({ ...tvConfig, showPatientName: e.target.checked })}
                  className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                />
              </div>

              {/* Patient Name Voice Toggle */}
              <div className={`p-3 rounded-2xl border flex items-center justify-between ${
                isDark ? 'bg-slate-800/40 border-white/10' : 'bg-slate-50 border-slate-200'
              }`}>
                <div>
                  <span className="font-bold text-xs block">{isRtl ? 'مناداة اسم المريض بالصوت' : 'Announce the patient\'s name'}</span>
                  <span className="text-[11px] text-muted-foreground">
                    {tvConfig.announceName ? (isRtl ? 'ينطق: مريض رقم 5، [الاسم]، تفضل بالدخول' : 'Says: "Patient number 5, [name], please come in" (in Arabic)') : (isRtl ? 'ينطق: مريض رقم 5، تفضل بالدخول (لحفظ الخصوصية وعدم كشف الاسم)' : 'Says: "Patient number 5, please come in" (in Arabic; keeps the name private)')}
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={tvConfig.announceName}
                  onChange={(e) => setTvConfig({ ...tvConfig, announceName: e.target.checked })}
                  className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                />
              </div>

              {/* Voice Announcement Content Customization */}
              <div className={`p-3 rounded-2xl border space-y-2 ${
                isDark ? 'bg-slate-800/40 border-white/10' : 'bg-slate-50 border-slate-200'
              }`}>
                <span className="font-bold text-xs block">{isRtl ? 'ماذا تريد أن يذكر النداء؟' : 'What should the call include?'}</span>
                <div className="grid grid-cols-2 gap-2 text-[11px] font-bold">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tvConfig.announcementContent?.includeTurnNumber !== false}
                      onChange={(e) =>
                        setTvConfig({
                          ...tvConfig,
                          announcementContent: {
                            ...DEFAULT_TV_ANNOUNCEMENT_CONTENT,
                            ...(tvConfig.announcementContent || {}),
                            includeTurnNumber: e.target.checked,
                          },
                        })
                      }
                      className="w-3.5 h-3.5 rounded text-blue-600"
                    />
                    {isRtl ? 'رقم الدور' : 'Queue No.'}
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(tvConfig.announcementContent?.includePatientName)}
                      onChange={(e) =>
                        setTvConfig({
                          ...tvConfig,
                          announcementContent: {
                            ...DEFAULT_TV_ANNOUNCEMENT_CONTENT,
                            ...(tvConfig.announcementContent || {}),
                            includePatientName: e.target.checked,
                          },
                        })
                      }
                      className="w-3.5 h-3.5 rounded text-blue-600"
                    />
                    {isRtl ? 'اسم المريض' : 'Patient name'}
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(tvConfig.announcementContent?.includePatientCode)}
                      onChange={(e) =>
                        setTvConfig({
                          ...tvConfig,
                          announcementContent: {
                            ...DEFAULT_TV_ANNOUNCEMENT_CONTENT,
                            ...(tvConfig.announcementContent || {}),
                            includePatientCode: e.target.checked,
                          },
                        })
                      }
                      className="w-3.5 h-3.5 rounded text-blue-600"
                    />
                    {isRtl ? 'كود المريض' : 'Patient code'}
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tvConfig.announcementContent?.includeDestination !== false}
                      onChange={(e) =>
                        setTvConfig({
                          ...tvConfig,
                          announcementContent: {
                            ...DEFAULT_TV_ANNOUNCEMENT_CONTENT,
                            ...(tvConfig.announcementContent || {}),
                            includeDestination: e.target.checked,
                          },
                        })
                      }
                      className="w-3.5 h-3.5 rounded text-blue-600"
                    />
                    {isRtl ? 'الوجهة (العيادة / المعمل)' : 'Destination (clinic / lab)'}
                  </label>
                </div>
              </div>

              {/* Instructions Text Input */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold block">
                  {isRtl ? 'تعليمات صالة الانتظار (البطاقة الجانبية بالشاشة):' : 'Waiting room instructions (side card on screen):'}
                </label>
                <textarea
                  rows={2}
                  value={tvConfig.instructionsText}
                  onChange={(e) => setTvConfig({ ...tvConfig, instructionsText: e.target.value })}
                  placeholder={defaultInstructionsText}
                  className={`w-full p-3 rounded-2xl border text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 leading-relaxed ${
                    isDark ? 'bg-slate-800/80 border-white/10 text-white' : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                />
              </div>

              {/* Live Audio Test Buttons for Both Genders */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setAudioState(true)
                    triggerPatientVoiceCall(
                      getPatientQueueDisplay(currentPatient, 5),
                      currentPatient?.patientName || 'أحمد علي',
                      'female'
                    )
                  }}
                  className="py-2.5 px-3 rounded-2xl bg-purple-600/15 hover:bg-purple-600/25 text-purple-700 dark:text-purple-300 border border-purple-500/30 flex items-center justify-center gap-1.5 font-black cursor-pointer transition-colors"
                >
                  <Megaphone className="w-4 h-4" />
                  <span>{isRtl ? 'تجربة صوت أنثوي ناعم 👩' : 'Test soft female voice 👩'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAudioState(true)
                    triggerPatientVoiceCall(
                      getPatientQueueDisplay(currentPatient, 5),
                      currentPatient?.patientName || 'أحمد علي',
                      'male'
                    )
                  }}
                  className="py-2.5 px-3 rounded-2xl bg-blue-600/15 hover:bg-blue-600/25 text-blue-700 dark:text-blue-300 border border-blue-500/30 flex items-center justify-center gap-1.5 font-black cursor-pointer transition-colors"
                >
                  <Megaphone className="w-4 h-4" />
                  <span>{isRtl ? 'تجربة صوت ذكوري وقور 👨' : 'Test calm male voice 👨'}</span>
                </button>
              </div>

            </div>

            {/* Modal Footer */}
            <div className={`pt-3 border-t flex items-center justify-between gap-3 ${
              isDark ? 'border-white/10' : 'border-slate-200'
            }`}>
              <button
                type="button"
                onClick={() => {
                  setTvConfig({
                    tickerText: '',
                    instructionsText: '',
                    showPatientName: false,
                    announceName: false,
                    tickerSpeed: 'normal',
                    tickerDirection: 'rtl',
                    voiceGender: 'female',
                    announcementPhrase: 'patient_number',
                    chimeSound: 'luxury',
                    speechTone: 'calm'
                  })
                  toast.info((isRtl ? 'تم استعادة النصوص والإعدادات الافتراضية' : 'Default texts and settings restored'))
                }}
                className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 cursor-pointer font-bold"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isRtl ? 'استعادة الافتراضي' : 'Restore defaults'}</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen(false)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                    isDark ? 'border-white/10 text-slate-300 hover:bg-white/5' : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={handleSaveSettings}
                  disabled={isSavingSettings}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs flex items-center gap-1.5 shadow-md shadow-blue-600/25 cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSavingSettings ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : (isRtl ? 'حفظ التعديلات' : 'Save changes')}</span>
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* Marquee Keyframes for RTL and LTR */}
      <style jsx global>{`
        @keyframes marquee-rtl {
          0% { transform: translateX(100%); }
          100% { transform: translateX(-100%); }
        }
        @keyframes marquee-ltr {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(100%); }
        }
        .animate-marquee-rtl {
          animation: marquee-rtl 28s linear infinite;
        }
        .animate-marquee-ltr {
          animation: marquee-ltr 28s linear infinite;
        }
      `}</style>
    </div>
  )
}
