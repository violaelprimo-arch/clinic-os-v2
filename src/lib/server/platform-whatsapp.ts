import 'server-only'
import { readDocument, writeDocument } from '@/lib/server/firebase-rest'
import {
  checkWpSenderSessionHealth,
  createWpSenderSession,
  getWpSenderQrCode,
  isMockSessionId,
  sendWpSenderMessage,
  type WpSenderResult,
} from '@/lib/server/wp-sender'

/**
 * The platform owner's own WhatsApp number (one WP Sender session that does
 * not belong to any clinic). Used for doctor campaigns, doctors' password
 * reset codes and platform alerts.
 *
 * WP Sender helpers are keyed by an id + persisted session, so the owner
 * number uses the fixed id below. It is not a clinic: nothing in clinics/,
 * clinic_whatsapp_configs/ or clinic usage limits refers to it.
 * Stored in platform_whatsapp/owner (server-only, default-deny rules).
 */
export const PLATFORM_SENDER_ID = 'platform-owner'
const DOC_PATH = 'platform_whatsapp/owner'

export interface PlatformWhatsAppStatus {
  linked: boolean
  connected: boolean
  senderNumber: string
  state: string
  mode: string
  updatedAt: string
  lastError: string
}

export async function readPlatformWhatsAppDoc(): Promise<Record<string, any> | null> {
  return (await readDocument(DOC_PATH).catch(() => null)) as Record<string, any> | null
}

export function platformPersistedConfig(doc: Record<string, any> | null) {
  const sessionId = typeof doc?.sessionId === 'string' && !isMockSessionId(doc.sessionId) ? doc.sessionId : null
  return {
    clinicId: PLATFORM_SENDER_ID,
    sessionId,
    senderNumber: typeof doc?.senderNumber === 'string' ? doc.senderNumber : null,
  }
}

/** Live status from WP Sender; also keeps the stored status in step. */
export async function getPlatformWhatsAppStatus(): Promise<PlatformWhatsAppStatus> {
  const doc = await readPlatformWhatsAppDoc()
  const persisted = platformPersistedConfig(doc)
  const health = await checkWpSenderSessionHealth(PLATFORM_SENDER_ID, {
    persistedStatus: typeof doc?.sessionStatus === 'string' ? doc.sessionStatus : undefined,
    persistedConfig: persisted,
  })
  const connected = health.connected
  const senderNumber = connected ? health.senderNumber || persisted.senderNumber || '' : ''
  if (doc && (doc.sessionStatus !== (connected ? 'connected' : 'disconnected') || (senderNumber && doc.senderNumber !== senderNumber))) {
    await writeDocument(DOC_PATH, {
      sessionStatus: connected ? 'connected' : 'disconnected',
      ...(senderNumber ? { senderNumber } : {}),
      lastCheckedAt: new Date().toISOString(),
    }, true).catch(() => null)
  }
  return {
    linked: Boolean(persisted.sessionId) || health.mode === 'mock',
    connected,
    senderNumber,
    state: health.state,
    mode: health.mode,
    updatedAt: String(doc?.updatedAt || ''),
    lastError: String(doc?.lastError || health.reason || ''),
  }
}

/**
 * Create the owner session if there is none, or return a fresh QR for the
 * existing one. Never adopts another session by name.
 */
export async function linkPlatformWhatsApp(ownerEmail: string) {
  const doc = await readPlatformWhatsAppDoc()
  const persisted = platformPersistedConfig(doc)
  let result
  if (persisted.sessionId) {
    const health = await checkWpSenderSessionHealth(PLATFORM_SENDER_ID, { persistedConfig: persisted })
    if (health.connected) {
      result = { success: true, sessionId: persisted.sessionId, senderNumber: health.senderNumber, connected: true, qrCode: undefined as string | undefined, error: undefined as string | undefined }
    } else if (health.reason === 'SESSION_NOT_FOUND_IN_PROVIDER') {
      result = await createWpSenderSession(PLATFORM_SENDER_ID, undefined, {
        sessionName: 'yalla-platform-owner',
        persistedConfig: { clinicId: PLATFORM_SENDER_ID, sessionId: null, senderNumber: null },
      })
    } else {
      result = await getWpSenderQrCode(PLATFORM_SENDER_ID, { persistedConfig: persisted })
    }
  } else {
    result = await createWpSenderSession(PLATFORM_SENDER_ID, undefined, {
      sessionName: 'yalla-platform-owner',
      persistedConfig: { clinicId: PLATFORM_SENDER_ID, sessionId: null, senderNumber: null },
    })
  }

  const sessionId = result.sessionId || persisted.sessionId || null
  let qrCode = result.qrCode
  if (result.success && !result.connected && !qrCode && sessionId) {
    const qr = await getWpSenderQrCode(PLATFORM_SENDER_ID, {
      persistedConfig: { clinicId: PLATFORM_SENDER_ID, sessionId, senderNumber: null },
    }).catch(() => null)
    qrCode = qr?.qrCode
  }

  const now = new Date().toISOString()
  if (sessionId) {
    await writeDocument(DOC_PATH, {
      sessionId,
      senderNumber: result.connected ? result.senderNumber || null : null,
      sessionStatus: result.connected ? 'connected' : 'disconnected',
      status: result.connected ? 'connected' : 'linking',
      lastError: result.error || null,
      updatedAt: now,
      updatedBy: ownerEmail,
      ...(doc ? {} : { createdAt: now }),
    }, true)
  }
  return {
    success: Boolean(result.success && sessionId),
    connected: Boolean(result.connected),
    senderNumber: result.connected ? result.senderNumber || '' : '',
    qrCode: qrCode || null,
    error: result.error || (sessionId ? null : 'WPSENDER_LINK_FAILED'),
  }
}

/** Forget the stored session (the number can then be linked again). */
export async function unlinkPlatformWhatsApp(ownerEmail: string) {
  await writeDocument(DOC_PATH, {
    sessionId: null,
    senderNumber: null,
    sessionStatus: 'disconnected',
    status: 'unlinked',
    updatedAt: new Date().toISOString(),
    updatedBy: ownerEmail,
  }, true)
}

/** Send one message from the owner number. */
export async function sendFromPlatformNumber(params: { phone: string; message: string; idempotencyKey?: string }): Promise<WpSenderResult> {
  const doc = await readPlatformWhatsAppDoc()
  return sendWpSenderMessage({
    clinicId: PLATFORM_SENDER_ID,
    phone: params.phone,
    message: params.message,
    idempotencyKey: params.idempotencyKey,
    persistedSessionStatus: typeof doc?.sessionStatus === 'string' ? doc.sessionStatus : undefined,
    persistedConfig: platformPersistedConfig(doc),
  })
}

/**
 * Stored WP Sender config for any campaign sender id: the owner number or a
 * clinic's linked number.
 */
export function senderConfigPath(senderId: string): string {
  return senderId === PLATFORM_SENDER_ID ? DOC_PATH : `clinic_whatsapp_configs/${senderId}`
}

export async function readSenderConfig(senderId: string): Promise<Record<string, any> | null> {
  return (await readDocument(senderConfigPath(senderId)).catch(() => null)) as Record<string, any> | null
}
