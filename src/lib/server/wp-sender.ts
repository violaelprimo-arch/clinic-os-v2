import 'server-only'
import QRCode from 'qrcode'

export const WPSENDER_API_BASE = 'https://backendapi.wpsenderx.com/api'

export type WpSenderMode = 'off' | 'mock' | 'live'

export interface WpSenderClinicEntry {
  clinicId: string
  mode: WpSenderMode
  senderNumber: string
  sessionId: string
  apiKey: string
}

export type WpSenderErrorClass =
  | 'not_configured'
  | 'disabled'
  | 'live_disabled'
  | 'disconnected'
  | 'transient'
  | 'uncertain'
  | 'permanent'

export interface WpSenderResult {
  ok: boolean
  mode: WpSenderMode | 'unconfigured'
  mocked?: boolean
  /** 'sent' means provider API accepted the message; never equals confirmed 'delivered' */
  deliveryState?: 'sent'
  messageId?: string
  senderNumber?: string
  sessionId?: string
  errorClass?: WpSenderErrorClass
  error?: string
  httpStatus?: number
}

export interface WpSenderSessionHealth {
  configured: boolean
  mode: WpSenderMode | 'unconfigured'
  connected: boolean
  sessionId: string
  senderNumber: string
  state: 'connected' | 'disconnected' | 'mock' | 'unconfigured' | 'off' | 'unknown'
  reason?: string
}

export interface WpSenderSessionResult {
  success: boolean
  sessionId?: string
  senderNumber?: string
  qrCode?: string
  connected?: boolean
  state?: string
  error?: string
}

export interface WpSenderBalanceResult {
  success: boolean
  balance?: number
  currency?: string
  raw?: any
  error?: string
}

export interface WpSenderListedSession {
  sessionId: string
  name?: string
  phone?: string
  status?: string
  connected?: boolean
}

const SEND_TIMEOUT_MS = 12_000
const STATUS_TIMEOUT_MS = 6_000

const DISCONNECTED_HINTS = [
  'disconnect',
  'not connected',
  'session_not_found',
  'session not found',
  'session expired',
  'logged out',
  'logout',
  'scan qr',
  'qr',
  'offline',
  'inactive session',
  'client not ready',
]

const TRANSIENT_HINTS = [
  'timeout',
  'temporarily',
  'rate limit',
  'too many requests',
  'bad gateway',
  'service unavailable',
  'gateway timeout',
  'econnreset',
  'fetch failed',
  'network',
]

function normalizeClinicKey(clinicId: string): string {
  return String(clinicId || '').trim()
}

export function isMockSessionId(sessionId?: string | null): boolean {
  return /^mock[-_]/i.test(String(sessionId || '').trim())
}

function maskSensitiveText(text: string): string {
  return String(text || '')
    .replace(/(x-api-key|api[_-]?key|bearer|token)\s*[:=]\s*["']?[A-Za-z0-9._-]+["']?/gi, '$1=[REDACTED]')
    .slice(0, 220)
}

function getSafeWpSenderError(data: any, raw: string, apiKey: string): string {
  const candidate = [data?.message, data?.error?.message, data?.error, data?.detail, data?.code]
    .find((v) => typeof v === 'string' && v.trim())
  let detail = typeof candidate === 'string' ? candidate : (raw && !data ? raw : 'Provider returned no error description')
  if (apiKey) detail = detail.split(apiKey).join('[REDACTED]')
  return maskSensitiveText(detail).replace(/\b\+?\d{8,}\b/g, '[REDACTED]').replace(/[A-Za-z0-9_-]{32,}/g, '[REDACTED]')
}

export function getPlatformWpSenderApiKey(): string {
  return String(process.env.WPSENDER_API_KEY || '').trim()
}

export function getAllWpSenderClinics(): Record<string, any> {
  const raw = process.env.WPSENDER_CLINICS_JSON || '{}'
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

/**
 * Strictly resolve credentials for ONE specific clinic.
 * Never falls back to another clinic's session, sender number, or API key.
 * Supports both WPSENDER_CLINICS_JSON and per-clinic Firebase sessionId + platform WPSENDER_API_KEY secret.
 */
export function getWpSenderConfig(
  clinicId: string,
  persisted?: { sessionId?: string | null; senderNumber?: string | null; clinicId?: string | null; mode?: string | null } | null,
): WpSenderClinicEntry | null {
  const id = normalizeClinicKey(clinicId)
  if (!id) return null

  const all = getAllWpSenderClinics()
  const entry = Object.prototype.hasOwnProperty.call(all, id) ? all[id] : undefined
  const platformKey = getPlatformWpSenderApiKey()
  const liveEnabled = process.env.WPSENDER_LIVE_ENABLED === 'true'
  const isProdLive = liveEnabled && process.env.NODE_ENV === 'production' && Boolean(platformKey)

  const rawPersistedSession =
    persisted?.clinicId && String(persisted.clinicId).trim() !== id
      ? ''
      : String(persisted?.sessionId || '').trim()
  const persistedSession = isMockSessionId(rawPersistedSession) ? '' : rawPersistedSession
  const rawPersistedSender =
    persisted?.clinicId && String(persisted.clinicId).trim() !== id
      ? ''
      : String(persisted?.senderNumber || '').trim()
  const persistedSender = rawPersistedSender.replace(/^\+/, '') === '201000000000' ? '' : rawPersistedSender

  // In production live mode, never allow old WPSENDER_CLINICS_JSON mock/stale entries to override Firebase sessions
  if (isProdLive) {
    if (entry && typeof entry === 'object' && entry.mode === 'off') {
      return {
        clinicId: id,
        mode: 'off',
        senderNumber: '',
        sessionId: '',
        apiKey: '',
      }
    }
    return {
      clinicId: id,
      mode: 'live',
      senderNumber: persistedSender,
      sessionId: persistedSession,
      apiKey: platformKey,
    }
  }

  if (entry && typeof entry === 'object') {
    if (entry.clinicId && String(entry.clinicId).trim() !== id) {
      return null
    }
    let mode: WpSenderMode =
      entry.mode === 'live' || entry.mode === 'mock' ? entry.mode : 'off'
    if (mode === 'live' && !liveEnabled) {
      mode = 'off'
    }
    const rawEntrySender = String(entry.senderNumber || '').trim()
    const cleanEntrySender = rawEntrySender.replace(/^\+/, '') === '201000000000' ? '' : rawEntrySender
    const rawEntrySession = String(entry.sessionId || '').trim()
    const cleanEntrySession = mode === 'live' && isMockSessionId(rawEntrySession) ? '' : rawEntrySession

    return {
      clinicId: id,
      mode,
      senderNumber: cleanEntrySender || persistedSender,
      sessionId: cleanEntrySession || persistedSession,
      apiKey: String(entry.apiKey || platformKey).trim(),
    }
  }

  // Dynamic per-clinic Firebase-persisted session using Cloudflare Secret WPSENDER_API_KEY
  if (persisted) {
    if (persisted.clinicId && String(persisted.clinicId).trim() !== id) {
      return null
    }
    if (persistedSession || platformKey) {
      return {
        clinicId: id,
        mode: liveEnabled && platformKey ? 'live' : 'off',
        senderNumber: persistedSender,
        sessionId: persistedSession,
        apiKey: platformKey,
      }
    }
  }

  return null
}

export function getPublicWpSenderSummary(
  clinicId: string,
  persisted?: { sessionId?: string | null; senderNumber?: string | null; clinicId?: string | null } | null,
) {
  const cfg = getWpSenderConfig(clinicId, persisted)
  const hasPlatformKey = Boolean(getPlatformWpSenderApiKey())
  return {
    configured: Boolean(cfg && cfg.mode !== 'off' && (cfg.senderNumber || cfg.sessionId)),
    mode: cfg ? cfg.mode : 'off',
    hasSession: Boolean(cfg?.sessionId),
    sessionId: cfg?.sessionId || '',
    senderNumber: cfg?.senderNumber ? cfg.senderNumber : '',
    livePlatformEnabled: process.env.WPSENDER_LIVE_ENABLED === 'true',
    canAutoCreateSession: process.env.WPSENDER_LIVE_ENABLED === 'true' && Boolean(cfg?.apiKey || hasPlatformKey),
  }
}

export function normalizeWpPhone(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '')
  if (!digits) return ''
  if (digits.startsWith('00')) return digits.slice(2)
  if (digits.startsWith('01') && digits.length === 11) return `20${digits.slice(1)}`
  if (digits.startsWith('0') && digits.length >= 10) return `20${digits.slice(1)}`
  return digits
}

function classifyProviderError(status: number, bodyText: string): WpSenderErrorClass {
  const lower = String(bodyText || '').toLowerCase()
  if (DISCONNECTED_HINTS.some((h) => lower.includes(h)) || status === 409 || status === 424) {
    return 'disconnected'
  }
  if (status === 429 || status >= 500 || TRANSIENT_HINTS.some((h) => lower.includes(h))) {
    return 'transient'
  }
  if (status === 401 || status === 403) {
    return lower.includes('api key') || lower.includes('token') ? 'permanent' : 'disconnected'
  }
  return 'permanent'
}

async function resolveQrDataUri(rawQr: string | undefined): Promise<string | undefined> {
  if (!rawQr) return undefined
  const trimmed = rawQr.trim()
  if (!trimmed) return undefined
  if (trimmed.startsWith('data:image/') || trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed
  }
  try {
    return await QRCode.toDataURL(trimmed, { width: 280, margin: 2 })
  } catch {
    return trimmed
  }
}

function extractQrFromJson(data: any): string | undefined {
  const raw =
    data?.qr ||
    data?.qrcode ||
    data?.qrCode ||
    data?.base64 ||
    data?.qr_code ||
    data?.data?.qr ||
    data?.data?.qrcode ||
    data?.data?.qrCode ||
    data?.data?.base64
  if (!raw || typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  if (trimmed.startsWith('data:image/') || trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed
  }
  if (trimmed.startsWith('<svg')) {
    return `data:image/svg+xml;utf8,${encodeURIComponent(trimmed)}`
  }
  // Base64 PNG/SVG payload without data URI prefix
  if (/^[A-Za-z0-9+/=]{80,}$/.test(trimmed) && !trimmed.includes('@')) {
    return `data:image/png;base64,${trimmed}`
  }
  return trimmed
}

function extractSessionId(data: any): string {
  return String(
    data?.sessionId ||
      data?.session_id ||
      data?.data?.sessionId ||
      data?.data?.session_id ||
      data?.data?.session?.session_id ||
      data?.data?.session?.sessionId ||
      data?.session?.sessionId ||
      data?.session?.session_id ||
      data?.data?.id ||
      data?.session?.id ||
      data?.id ||
      '',
  ).trim()
}

function extractConnectedPhone(data: any): string {
  return String(
    data?.phone ||
      data?.phoneNumber ||
      data?.phone_number ||
      data?.sender_number ||
      data?.number ||
      data?.me?.id ||
      data?.data?.phone ||
      data?.data?.phoneNumber ||
      data?.data?.phone_number ||
      data?.data?.me?.id ||
      '',
  )
    .replace(/@.*$/, '')
    .trim()
}

/**
 * Check real session health via GET /whatsapp-session/{sessionId}/status
 */
export async function checkWpSenderSessionHealth(
  clinicId: string,
  options?: {
    fetchImpl?: typeof fetch
    persistedStatus?: string
    persistedConfig?: { sessionId?: string | null; senderNumber?: string | null; clinicId?: string | null } | null
  },
): Promise<WpSenderSessionHealth> {
  const cfg = getWpSenderConfig(clinicId, options?.persistedConfig)
  if (!cfg || !cfg.clinicId || (cfg.mode === 'off' && !cfg.senderNumber && !cfg.sessionId && !cfg.apiKey)) {
    return {
      configured: false,
      mode: 'unconfigured',
      connected: false,
      sessionId: '',
      senderNumber: '',
      state: 'unconfigured',
      reason: 'CLINIC_WPSENDER_NOT_CONFIGURED',
    }
  }
  if (cfg.mode === 'off') {
    return {
      configured: true,
      mode: 'off',
      connected: false,
      sessionId: cfg.sessionId,
      senderNumber: cfg.senderNumber,
      state: 'off',
      reason: 'CLINIC_WPSENDER_MODE_OFF',
    }
  }
  if (cfg.mode === 'mock') {
    if (options?.persistedStatus === 'disconnected') {
      return {
        configured: true,
        mode: 'mock',
        connected: false,
        sessionId: cfg.sessionId || `mock-${cfg.clinicId}`,
        senderNumber: cfg.senderNumber || 'mock-sender',
        state: 'disconnected',
        reason: 'SESSION_DISCONNECTED',
      }
    }
    return {
      configured: true,
      mode: 'mock',
      connected: true,
      sessionId: cfg.sessionId || `mock-${cfg.clinicId}`,
      senderNumber: cfg.senderNumber || 'mock-sender',
      state: 'mock',
    }
  }
  if (process.env.WPSENDER_LIVE_ENABLED !== 'true') {
    return {
      configured: true,
      mode: 'live',
      connected: false,
      sessionId: cfg.sessionId,
      senderNumber: cfg.senderNumber,
      state: 'off',
      reason: 'WPSENDER_LIVE_DISABLED',
    }
  }
  if (!cfg.apiKey) {
    return {
      configured: false,
      mode: 'live',
      connected: false,
      sessionId: cfg.sessionId,
      senderNumber: cfg.senderNumber,
      state: 'unconfigured',
      reason: 'MISSING_CLINIC_CREDENTIALS',
    }
  }
  if (!cfg.sessionId || isMockSessionId(cfg.sessionId)) {
    return {
      configured: Boolean(cfg.senderNumber),
      mode: 'live',
      connected: false,
      sessionId: '',
      senderNumber: cfg.senderNumber,
      state: 'disconnected',
      reason: 'MISSING_SESSION_ID',
    }
  }

  const doFetch = options?.fetchImpl || fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), STATUS_TIMEOUT_MS)
  try {
    const res = await doFetch(
      `${WPSENDER_API_BASE}/whatsapp-session/${encodeURIComponent(cfg.sessionId)}/status`,
      {
        method: 'GET',
        headers: { 'X-API-Key': cfg.apiKey, Accept: 'application/json' },
        signal: controller.signal,
      },
    )
    if (!res.ok) {
      const txt = await res.text().catch(() => '')
      const listed = await listWpSenderSessions({ fetchImpl: doFetch, apiKey: cfg.apiKey }).catch(() => ({ success: false, sessions: [] as WpSenderListedSession[] }))
      if (listed.success) {
        const match = listed.sessions.find((s) => s.sessionId === cfg.sessionId)
        if (!match) {
          return {
            configured: true,
            mode: 'live',
            connected: false,
            sessionId: cfg.sessionId,
            senderNumber: '',
            state: 'disconnected',
            reason: 'SESSION_NOT_FOUND_IN_PROVIDER',
          }
        }
        return {
          configured: true,
          mode: 'live',
          connected: Boolean(match.connected && match.phone),
          sessionId: match.sessionId,
          senderNumber: match.connected ? match.phone || '' : '',
          state: match.connected && match.phone ? 'connected' : 'disconnected',
          reason: match.connected && match.phone ? undefined : match.status || 'SESSION_DISCONNECTED',
        }
      }
      return {
        configured: true,
        mode: 'live',
        connected: false,
        sessionId: cfg.sessionId,
        senderNumber: '',
        state: 'unknown',
        reason: `WPSENDER_STATUS_HTTP_${res.status}`,
      }
    }

    const data = await res.json().catch(() => ({} as any))
    // The provider wraps the session state in data.status; top-level "success"
    // only describes the HTTP operation, not whether the phone is paired.
    const rawState = String(
      data?.data?.status || data?.data?.state || data?.data?.session?.status ||
      data?.session?.status || data?.state || data?.status || '',
    ).toLowerCase()
    const detectedPhone = extractConnectedPhone(data) || cfg.senderNumber

    const explicitFalse =
      data?.connected === false ||
      data?.isConnected === false ||
      data?.data?.connected === false ||
      data?.data?.isConnected === false ||
      ['disconnected', 'closed', 'qr', 'qr_ready', 'need_scan', 'logged_out', 'offline', 'unpaired'].includes(rawState)

    if (explicitFalse) {
      return {
        configured: true,
        mode: 'live',
        connected: false,
        sessionId: cfg.sessionId,
        senderNumber: detectedPhone,
        state: 'disconnected',
        reason: rawState || 'SESSION_DISCONNECTED',
      }
    }

    const explicitTrue =
      data?.connected === true ||
      data?.isConnected === true ||
      data?.data?.connected === true ||
      data?.data?.isConnected === true ||
      ['connected', 'ready', 'open', 'authenticated', 'working', 'online'].includes(rawState)

    if (!explicitTrue || !detectedPhone) {
      const listed = await listWpSenderSessions({ fetchImpl: doFetch, apiKey: cfg.apiKey })
      if (listed.success) {
        const match = listed.sessions.find(item => item.sessionId === cfg.sessionId)
        if (!match) return { configured: true, mode: 'live', connected: false, sessionId: cfg.sessionId, senderNumber: '', state: 'disconnected', reason: 'SESSION_NOT_FOUND_IN_PROVIDER' }
        const connected = Boolean(match.connected && match.phone)
        return { configured: true, mode: 'live', connected, sessionId: cfg.sessionId, senderNumber: connected ? match.phone! : '', state: connected ? 'connected' : 'disconnected', reason: connected ? undefined : 'SESSION_DISCONNECTED' }
      }
      return { configured: true, mode: 'live', connected: false, sessionId: cfg.sessionId, senderNumber: '', state: 'unknown', reason: 'SESSION_STATUS_UNVERIFIED' }
    }

    return {
      configured: true,
      mode: 'live',
      connected: explicitTrue,
      sessionId: cfg.sessionId,
      senderNumber: detectedPhone,
      state: explicitTrue ? 'connected' : 'disconnected',
    }
  } catch (err: any) {
    const listed = await listWpSenderSessions({ fetchImpl: doFetch, apiKey: cfg.apiKey }).catch(() => ({ success: false, sessions: [] as WpSenderListedSession[] }))
    if (listed.success) {
      const match = listed.sessions.find((s) => s.sessionId === cfg.sessionId)
      if (!match) {
        return {
          configured: true,
          mode: 'live',
          connected: false,
          sessionId: cfg.sessionId,
          senderNumber: '',
          state: 'disconnected',
          reason: 'SESSION_NOT_FOUND_IN_PROVIDER',
        }
      }
      return {
        configured: true,
        mode: 'live',
        connected: Boolean(match.connected && match.phone),
        sessionId: match.sessionId,
        senderNumber: match.connected ? match.phone || '' : '',
        state: match.connected && match.phone ? 'connected' : 'disconnected',
        reason: match.connected ? undefined : match.status || 'SESSION_DISCONNECTED',
      }
    }
    return {
      configured: true,
      mode: 'live',
      connected: false,
      sessionId: cfg.sessionId,
      senderNumber: '',
      state: 'unknown',
      reason: err?.message || 'STATUS_CHECK_FAILED',
    }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Create a dedicated WP Sender session for ONE clinic via POST /whatsapp-session/create.
 * Fails closed in production if WPSENDER_LIVE_ENABLED !== 'true' or WPSENDER_API_KEY is missing.
 */
export async function createWpSenderSession(
  clinicId: string,
  senderNumber?: string,
  options?: {
    fetchImpl?: typeof fetch
    sessionName?: string
    persistedConfig?: { sessionId?: string | null; senderNumber?: string | null; clinicId?: string | null } | null
  },
): Promise<WpSenderSessionResult> {
  const id = normalizeClinicKey(clinicId)
  if (!id) return { success: false, error: 'CLINIC_ID_REQUIRED' }

  const cfg = getWpSenderConfig(id, options?.persistedConfig)
  const phone = senderNumber ? normalizeWpPhone(senderNumber) : cfg?.senderNumber || ''

  // Only allow mock SVG when explicitly configured as mock mode
  if (cfg?.mode === 'mock') {
    const mockId = cfg.sessionId || `mock_${id}`
    return {
      success: true,
      sessionId: mockId,
      senderNumber: phone || cfg.senderNumber || 'mock-sender',
      qrCode: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="100%" height="100%" fill="%23f3f4f6"/><text x="50%" y="50%" text-anchor="middle" fill="%23111827" font-size="14" font-family="sans-serif">QR Mock: ${mockId}</text></svg>`,
      connected: false,
    }
  }

  if (process.env.WPSENDER_LIVE_ENABLED !== 'true') {
    return { success: false, error: 'WPSENDER_LIVE_DISABLED' }
  }

  const apiKey = cfg?.apiKey || getPlatformWpSenderApiKey()
  if (!apiKey) {
    return { success: false, error: 'MISSING_WPSENDER_API_KEY' }
  }

  if (cfg?.mode === 'off') return { success: false, error: 'CLINIC_WPSENDER_MODE_OFF' }
  const doFetch = options?.fetchImpl || fetch

  // A saved provider ID is the only valid identity for reusing a clinic session.
  // Never adopt a session only because its name matches.
  if (cfg?.sessionId && !isMockSessionId(cfg.sessionId)) {
    return getWpSenderQrCode(id, { fetchImpl: doFetch, persistedConfig: options?.persistedConfig })
  }

  const listed = await listWpSenderSessions({ fetchImpl: doFetch, apiKey })
  if (!listed.success) {
    return { success: false, error: `WPSENDER_LIST_FAILED: ${listed.error || 'UNKNOWN'}` }
  }
  if (listed.sessions.length >= 5) {
    return { success: false, error: 'تم الوصول للحد الأقصى للجلسات (5 جلسات) في باقة WP Sender الحالية' }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), STATUS_TIMEOUT_MS * 2)

  try {
    const res = await doFetch(`${WPSENDER_API_BASE}/whatsapp-session/create`, {
      method: 'POST',
      headers: { 'X-API-Key': apiKey, Accept: 'application/json' },
      redirect: 'error',
      signal: controller.signal,
    })
    const raw = await res.text().catch(() => '')
    let data: any = null
    try { data = raw ? JSON.parse(raw) : null } catch { /* malformed provider response */ }
    if (!res.ok || String(data?.status || '').toLowerCase() === 'error' || data?.success === false) {
      const detail = getSafeWpSenderError(data, raw, apiKey)
      const error = `WPSENDER_CREATE_HTTP_${res.status}: ${detail}`
      console.warn('[WP Sender] create rejected:', error)
      return { success: false, connected: false, error }
    }

    const providerSessionId = extractSessionId(data)
    if (!providerSessionId || isMockSessionId(providerSessionId)) {
      return {
        success: false,
        error: 'PROVIDER_DID_NOT_RETURN_SESSION_ID',
      }
    }

    let qr = await resolveQrDataUri(extractQrFromJson(data))
    const connected = Boolean(
      data?.connected === true ||
        data?.data?.connected === true ||
        String(data?.data?.status || data?.data?.state || data?.status || '').toLowerCase() === 'connected',
    )

    if (!qr && !connected) {
      const qrRes = await getWpSenderQrCode(id, {
        fetchImpl: doFetch,
        persistedConfig: { clinicId: id, sessionId: providerSessionId, senderNumber: extractConnectedPhone(data) || phone },
      }).catch(() => null)
      if (qrRes?.qrCode) qr = qrRes.qrCode
    }

    return {
      success: true,
      sessionId: providerSessionId,
      senderNumber: connected ? extractConnectedPhone(data) : '',
      qrCode: qr,
      connected: connected && Boolean(extractConnectedPhone(data)),
      state: connected && extractConnectedPhone(data) ? 'connected' : 'linking',
    }
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'FAILED_TO_CREATE_WPSENDER_SESSION',
    }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Fetch the active QR code for a clinic's WP Sender session via GET /whatsapp-session/{sessionId}/qr.
 */
export async function getWpSenderQrCode(
  clinicId: string,
  options?: {
    fetchImpl?: typeof fetch
    persistedConfig?: { sessionId?: string | null; senderNumber?: string | null; clinicId?: string | null } | null
  },
): Promise<WpSenderSessionResult> {
  const id = normalizeClinicKey(clinicId)
  const cfg = getWpSenderConfig(id, options?.persistedConfig)

  if (cfg?.mode === 'mock') {
    const mockId = cfg.sessionId || `mock_${id}`
    return {
      success: true,
      sessionId: mockId,
      senderNumber: cfg.senderNumber || 'mock-sender',
      qrCode: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="100%" height="100%" fill="%23f3f4f6"/><text x="50%" y="50%" text-anchor="middle" fill="%23111827" font-size="14" font-family="sans-serif">QR Mock: ${mockId}</text></svg>`,
      connected: false,
    }
  }

  if (process.env.WPSENDER_LIVE_ENABLED !== 'true') {
    return { success: false, error: 'WPSENDER_LIVE_DISABLED' }
  }

  const apiKey = cfg?.apiKey || getPlatformWpSenderApiKey()
  const sessionId = cfg?.sessionId && !isMockSessionId(cfg.sessionId) ? cfg.sessionId : ''
  if (!apiKey) return { success: false, error: 'MISSING_WPSENDER_API_KEY' }
  if (!sessionId) return { success: false, error: 'MISSING_SESSION_ID' }

  const doFetch = options?.fetchImpl || fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), STATUS_TIMEOUT_MS)

  try {
    const res = await doFetch(
      `${WPSENDER_API_BASE}/whatsapp-session/${encodeURIComponent(sessionId)}/qr`,
      {
        method: 'GET',
        headers: {
          'X-API-Key': apiKey,
          Accept: 'application/json, image/png, image/svg+xml',
        },
        signal: controller.signal,
      },
    )

    const contentType = res.headers.get('content-type') || ''
    if (res.ok && contentType.startsWith('image/')) {
      const buf = Buffer.from(await res.arrayBuffer())
      return {
        success: true,
        sessionId,
        senderNumber: cfg?.senderNumber || '',
        qrCode: `data:${contentType};base64,${buf.toString('base64')}`,
        connected: false,
      }
    }

    const raw = await res.text().catch(() => '')
    let data: any = null
    try {
      data = raw ? JSON.parse(raw) : {}
    } catch {
      data = null
    }

    if (!res.ok) {
      const detail =
        data?.message ||
        data?.error ||
        data?.detail ||
        maskSensitiveText(raw)
      console.error('[WP Sender] fetch QR failed:', res.status, sessionId, maskSensitiveText(raw))
      return {
        success: false,
        sessionId,
        error: `HTTP_${res.status}${detail ? `: ${maskSensitiveText(String(detail))}` : ''}`,
      }
    }

    const qr = await resolveQrDataUri(extractQrFromJson(data))
    const connected = Boolean(
      data?.connected === true ||
        data?.data?.connected === true ||
        String(data?.data?.status || data?.data?.state || data?.status || '').toLowerCase() === 'connected',
    )

    return {
      success: true,
      sessionId,
      senderNumber: extractConnectedPhone(data) || cfg?.senderNumber || '',
      qrCode: qr,
      connected,
      state: connected ? 'connected' : 'linking',
    }
  } catch (err: any) {
    return {
      success: false,
      sessionId,
      error: err?.message || 'FAILED_TO_FETCH_QR',
    }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Reconnect a clinic's existing WP Sender session via POST /whatsapp-session/{sessionId}/reconnect.
 */
export async function reconnectWpSenderSession(
  clinicId: string,
  options?: {
    fetchImpl?: typeof fetch
    persistedConfig?: { sessionId?: string | null; senderNumber?: string | null; clinicId?: string | null } | null
  },
): Promise<WpSenderSessionResult> {
  const id = normalizeClinicKey(clinicId)
  const cfg = getWpSenderConfig(id, options?.persistedConfig)

  if (cfg?.mode === 'mock') {
    return { success: true, sessionId: cfg.sessionId || `mock_${id}`, connected: true }
  }
  if (process.env.WPSENDER_LIVE_ENABLED !== 'true') {
    return { success: false, error: 'WPSENDER_LIVE_DISABLED' }
  }
  const apiKey = cfg?.apiKey || getPlatformWpSenderApiKey()
  const sessionId = cfg?.sessionId && !isMockSessionId(cfg.sessionId) ? cfg.sessionId : ''
  if (!apiKey) return { success: false, error: 'MISSING_WPSENDER_API_KEY' }
  if (!sessionId) return { success: false, error: 'MISSING_SESSION_ID' }

  const doFetch = options?.fetchImpl || fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), STATUS_TIMEOUT_MS * 2)

  try {
    const res = await doFetch(
      `${WPSENDER_API_BASE}/whatsapp-session/${encodeURIComponent(sessionId)}/reconnect`,
      {
        method: 'POST',
        headers: { 'X-API-Key': apiKey, Accept: 'application/json' },
        signal: controller.signal,
      },
    )
    const raw = await res.text().catch(() => '')
    let data: any = null
    try {
      data = raw ? JSON.parse(raw) : {}
    } catch {
      data = null
    }
    if (!res.ok) {
      return { success: false, sessionId, error: data?.message || data?.error || `HTTP_${res.status}` }
    }
    const qr = extractQrFromJson(data)
    const connected = Boolean(
      data?.connected === true ||
        data?.data?.connected === true ||
        String(data?.data?.status || data?.data?.state || data?.status || '').toLowerCase() === 'connected',
    )
    return {
      success: true,
      sessionId,
      senderNumber: extractConnectedPhone(data) || cfg?.senderNumber || '',
      qrCode: qr,
      connected,
    }
  } catch (err: any) {
    return { success: false, sessionId, error: err?.message || 'RECONNECT_FAILED' }
  } finally {
    clearTimeout(timer)
  }
}

export async function unlinkWpSenderSession(
  clinicId: string,
  options?: {
    fetchImpl?: typeof fetch
    persistedConfig?: { sessionId?: string | null; senderNumber?: string | null; clinicId?: string | null } | null
  },
): Promise<{ success: boolean; error?: string }> {
  const cfg = getWpSenderConfig(clinicId, options?.persistedConfig)
  if (!cfg || cfg.mode === 'off' || cfg.mode === 'mock') {
    return { success: true }
  }
  return { success: true }
}

export async function relinkWpSenderSession(
  clinicId: string,
  options?: {
    fetchImpl?: typeof fetch
    persistedConfig?: { sessionId?: string | null; senderNumber?: string | null; clinicId?: string | null } | null
  },
): Promise<WpSenderSessionResult> {
  const cfg = getWpSenderConfig(clinicId, options?.persistedConfig)
  if (cfg?.sessionId) {
    const rec = await reconnectWpSenderSession(clinicId, options)
    if (rec.success) return rec
  }
  return createWpSenderSession(clinicId, undefined, options)
}

/**
 * List all sessions on the WP Sender account via GET /whatsapp-session/list (Owner monitoring).
 */
export async function listWpSenderSessions(options?: {
  fetchImpl?: typeof fetch
  apiKey?: string
}): Promise<{ success: boolean; sessions: WpSenderListedSession[]; error?: string }> {
  const apiKey = options?.apiKey || getPlatformWpSenderApiKey()
  if (!apiKey) {
    return { success: false, sessions: [], error: 'MISSING_WPSENDER_API_KEY' }
  }
  const doFetch = options?.fetchImpl || fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), STATUS_TIMEOUT_MS)
  try {
    const res = await doFetch(`${WPSENDER_API_BASE}/whatsapp-session/list`, {
      method: 'GET',
      headers: { 'X-API-Key': apiKey, Accept: 'application/json' },
      redirect: 'error',
      signal: controller.signal,
    })
    const raw = await res.text().catch(() => '')
    let data: any = null
    try { data = raw ? JSON.parse(raw) : null } catch { /* response may be a gateway error */ }
    if (!res.ok) {
      const contentType = (res.headers.get('content-type') || 'unknown').split(';')[0]
      const detail = data ? getSafeWpSenderError(data, '', apiKey) : 'Non-JSON or empty provider response'
      const keyFormat = /^wps_[A-Za-z0-9_-]+$/.test(apiKey) ? 'wps-format' : 'unexpected-format'
      const error = `HTTP_${res.status}: ${detail}; response=${contentType}; keyFormat=${keyFormat}`
      console.warn('[WP Sender] list request failed:', error)
      return { success: false, sessions: [], error }
    }
    const list = [data, data?.data, data?.sessions, data?.data?.sessions, data?.data?.data].find(Array.isArray)
    if (!list) return { success: false, sessions: [], error: 'UNRECOGNIZED_SESSION_LIST_RESPONSE' }
    return {
      success: true,
      sessions: list.map((s: any) => ({
        sessionId: String(s?.sessionId || s?.session_id || s?.id || ''),
        name: s?.name || s?.pushname ? String(s.name || s.pushname) : undefined,
        phone: extractConnectedPhone(s) || undefined,
        status: String(s?.status || s?.state || ''),
        connected: Boolean(s?.connected === true || ['connected', 'ready', 'open', 'authenticated'].includes(String(s?.status || '').toLowerCase())),
      })),
    }
  } catch (err: any) {
    return { success: false, sessions: [], error: err?.message || 'FAILED_TO_LIST_SESSIONS' }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Fetch WP Sender message balance via GET /messages/balance (Owner monitoring).
 */
export async function getWpSenderBalance(options?: {
  fetchImpl?: typeof fetch
}): Promise<WpSenderBalanceResult> {
  const apiKey = getPlatformWpSenderApiKey()
  if (!apiKey) {
    return { success: false, error: 'MISSING_WPSENDER_API_KEY' }
  }
  const doFetch = options?.fetchImpl || fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), STATUS_TIMEOUT_MS)
  try {
    const res = await doFetch(`${WPSENDER_API_BASE}/messages/balance`, {
      method: 'GET',
      headers: { 'X-API-Key': apiKey, Accept: 'application/json' },
      signal: controller.signal,
    })
    const data = await res.json().catch(() => ({} as any))
    if (!res.ok) {
      return { success: false, error: data?.message || data?.error || `HTTP_${res.status}` }
    }
    const bal = Number(
      data?.balance ?? data?.remaining ?? data?.credits ?? data?.data?.balance ?? data?.data?.remaining ?? 0,
    )
    return {
      success: true,
      balance: Number.isFinite(bal) ? bal : 0,
      currency: data?.currency || data?.data?.currency,
      raw: data,
    }
  } catch (err: any) {
    return { success: false, error: err?.message || 'FAILED_TO_FETCH_BALANCE' }
  } finally {
    clearTimeout(timer)
  }
}

export type WpSenderConfig = WpSenderClinicEntry

export interface SendWpSenderParams {
  clinicId: string
  phone: string
  message: string
  idempotencyKey?: string
  fetchImpl?: typeof fetch
  persistedSessionStatus?: string
  persistedConfig?: { sessionId?: string | null; senderNumber?: string | null; clinicId?: string | null } | null
}

/**
 * Send a WhatsApp message strictly through the target clinic's WP Sender session.
 * Uses the documented POST /messages/send payload:
 * { recipients, message, contentType: "string", sessionId, no_duplication: false }
 */
export async function sendWpSenderMessage(params: SendWpSenderParams): Promise<WpSenderResult>
export async function sendWpSenderMessage(
  clinicOrEntry: string | WpSenderClinicEntry,
  phone: string,
  message: string,
): Promise<{ id?: string; status: string; mocked?: boolean }>
export async function sendWpSenderMessage(
  paramsOrEntry: SendWpSenderParams | string | WpSenderClinicEntry,
  legacyPhone?: string,
  legacyMessage?: string,
): Promise<any> {
  if (typeof paramsOrEntry === 'string' || (paramsOrEntry && !('clinicId' in paramsOrEntry && 'phone' in paramsOrEntry))) {
    const isEntryObj = typeof paramsOrEntry === 'object' && paramsOrEntry !== null
    const clinicId = isEntryObj
      ? String((paramsOrEntry as WpSenderClinicEntry).clinicId || '')
      : String(paramsOrEntry || '')
    const res = await dispatchWpSenderMessage({
      clinicId,
      phone: legacyPhone || '',
      message: legacyMessage || '',
      persistedConfig: isEntryObj
        ? {
            clinicId,
            sessionId: (paramsOrEntry as WpSenderClinicEntry).sessionId,
            senderNumber: (paramsOrEntry as WpSenderClinicEntry).senderNumber,
          }
        : undefined,
    })
    if (!res.ok) {
      throw new Error(res.error || 'WPSENDER_SEND_FAILED')
    }
    const ret: { id?: string; status: string; mocked?: boolean } = {
      id: res.messageId,
      status: res.mocked ? 'mock_sent' : 'accepted',
    }
    if (res.mocked) {
      ret.mocked = true
    }
    return ret
  }
  return dispatchWpSenderMessage(paramsOrEntry as SendWpSenderParams)
}

async function dispatchWpSenderMessage(params: SendWpSenderParams): Promise<WpSenderResult> {
  const cfg = getWpSenderConfig(params.clinicId, params.persistedConfig)
  if (!cfg || !cfg.clinicId) {
    return { ok: false, mode: 'unconfigured', errorClass: 'not_configured', error: 'CLINIC_ID_REQUIRED' }
  }
  if (cfg.mode === 'off') {
    return {
      ok: false,
      mode: 'off',
      errorClass: 'disabled',
      error: 'WPSENDER_DISABLED: clinic mode is off or platform live messaging is disabled',
    }
  }

  const normalizedPhone = normalizeWpPhone(params.phone)
  if (!normalizedPhone || normalizedPhone.length < 10) {
    return {
      ok: false,
      mode: cfg.mode,
      errorClass: 'permanent',
      error: 'INVALID_RECIPIENT_PHONE',
    }
  }

  const cleanMessage = String(params.message || '').trim()
  if (!cleanMessage) {
    return {
      ok: false,
      mode: cfg.mode,
      errorClass: 'permanent',
      error: 'EMPTY_MESSAGE_TEXT',
    }
  }

  if (cfg.mode === 'mock') {
    if (params.persistedSessionStatus === 'disconnected') {
      return {
        ok: false,
        mode: 'mock',
        senderNumber: cfg.senderNumber,
        sessionId: cfg.sessionId,
        errorClass: 'disconnected',
        error: 'SESSION_DISCONNECTED',
      }
    }
    return {
      ok: true,
      mode: 'mock',
      mocked: true,
      deliveryState: 'sent',
      senderNumber: cfg.senderNumber || 'mock-sender',
      sessionId: cfg.sessionId || `mock-${cfg.clinicId}`,
      messageId: `mock_${cfg.clinicId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    }
  }

  if (process.env.WPSENDER_LIVE_ENABLED !== 'true') {
    return {
      ok: false,
      mode: 'live',
      errorClass: 'live_disabled',
      error: 'WPSENDER_LIVE_DISABLED',
    }
  }

  if (!cfg.apiKey || !cfg.sessionId) {
    return {
      ok: false,
      mode: 'live',
      errorClass: 'not_configured',
      error: !cfg.apiKey ? 'MISSING_CLINIC_WPSENDER_API_KEY' : 'MISSING_CLINIC_SESSION_ID',
    }
  }

  if (params.persistedSessionStatus === 'disconnected') {
    const health = await checkWpSenderSessionHealth(cfg.clinicId, {
      fetchImpl: params.fetchImpl,
      persistedStatus: params.persistedSessionStatus,
      persistedConfig: params.persistedConfig,
    })
    if (!health.connected) {
      return {
        ok: false,
        mode: 'live',
        senderNumber: cfg.senderNumber,
        sessionId: cfg.sessionId,
        errorClass: 'disconnected',
        error: health.reason || 'SESSION_DISCONNECTED',
      }
    }
  }

  const doFetch = params.fetchImpl || fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS)

  let response: Response
  try {
    response = await doFetch(`${WPSENDER_API_BASE}/messages/send`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': cfg.apiKey,
        ...(params.idempotencyKey ? { 'X-Idempotency-Key': params.idempotencyKey } : {}),
      },
      redirect: 'error',
      body: JSON.stringify({
        recipients: normalizedPhone,
        message: cleanMessage,
        contentType: 'string',
        sessionId: cfg.sessionId,
        no_duplication: false,
      }),
      signal: controller.signal,
    })
  } catch (err: any) {
    clearTimeout(timer)
    const msg = err instanceof Error ? err.message : String(err || 'NETWORK_ERROR')
    return {
      ok: false,
      mode: 'live',
      senderNumber: cfg.senderNumber,
      sessionId: cfg.sessionId,
      errorClass: 'uncertain',
      error: err?.name === 'AbortError' ? 'PROVIDER_RESPONSE_TIMEOUT_UNCERTAIN' : `UNCERTAIN_TRANSPORT_${msg}`,
    }
  } finally {
    clearTimeout(timer)
  }

  const rawText = await response.text().catch(() => '')
  let data: any = null
  try {
    data = rawText ? JSON.parse(rawText) : {}
  } catch {
    data = null
  }

  if (response.ok) {
    const msgId =
      data?.data?.message_id ||
      data?.data?.messageId ||
      data?.data?.id ||
      data?.message_id ||
      data?.messageId ||
      data?.id
    if (data && (data.status === 'success' || data.success === true || data.ok === true || msgId)) {
      if (!msgId) {
        return {
          ok: false,
          mode: 'live',
          senderNumber: cfg.senderNumber,
          sessionId: cfg.sessionId,
          httpStatus: response.status,
          errorClass: 'uncertain',
          error: 'PROVIDER_ACCEPTED_WITHOUT_MESSAGE_ID',
        }
      }
      return {
        ok: true,
        mode: 'live',
        deliveryState: 'sent',
        senderNumber: cfg.senderNumber,
        sessionId: cfg.sessionId,
        httpStatus: response.status,
        messageId: String(msgId),
      }
    }
    if (!data) {
      return {
        ok: false,
        mode: 'live',
        senderNumber: cfg.senderNumber,
        sessionId: cfg.sessionId,
        httpStatus: response.status,
        errorClass: 'uncertain',
        error: 'PROVIDER_NON_JSON_2XX_UNCERTAIN',
      }
    }
  }

  const errorText = String(data?.message || data?.error || rawText || `HTTP_${response.status}`)
  const errorClass = classifyProviderError(response.status, errorText)
  return {
    ok: false,
    mode: 'live',
    senderNumber: cfg.senderNumber,
    sessionId: cfg.sessionId,
    httpStatus: response.status,
    errorClass,
    error: errorText.slice(0, 300),
  }
}
