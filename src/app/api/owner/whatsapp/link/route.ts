import { NextRequest, NextResponse } from 'next/server'
import { authenticateOwnerRequest, readJson, apiFailure } from '@/lib/server/owner-access'
import { readDocument, writeDocument } from '@/lib/server/firebase-rest'
import { checkWpSenderSessionHealth, createWpSenderSession, getWpSenderQrCode, isMockSessionId } from '@/lib/server/wp-sender'
import { DEFAULT_WHATSAPP_SETTINGS } from '@/lib/server/whatsapp-scheduler'
import { invalidateClinicWhatsAppConfigCache } from '@/lib/server/whatsapp-scheduler'

export const dynamic = 'force-dynamic'

const noStore = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'Content-Type': 'application/json',
}

export async function POST(req: NextRequest) {
  // Queue paths cache WhatsApp opt-in settings briefly; drop it on any settings change.
  invalidateClinicWhatsAppConfigCache()
  try {
    // 1. Authenticate Platform Owner
    await authenticateOwnerRequest(req)

    const body = await readJson(req)
    const clinicId = String(body?.clinicId || '').trim()
    const senderNumber = body?.senderNumber ? String(body.senderNumber).trim() : undefined

    if (!clinicId) {
      return NextResponse.json({ error: 'clinicId مطلوب' }, { status: 400, headers: noStore })
    }

    // 2. Verify clinic exists in database
    const [clinic, existingConfig] = await Promise.all([
      readDocument(`clinics/${clinicId}`),
      readDocument(`clinic_whatsapp_configs/${clinicId}`).catch(() => null),
    ])
    if (!clinic) {
      return NextResponse.json({ error: 'العيادة غير موجودة' }, { status: 404, headers: noStore })
    }

    // 3. Prevent duplicate session creation if clinic already has a saved sessionId
    const rawExistingSessionId = typeof existingConfig?.sessionId === 'string' ? existingConfig.sessionId.trim() : ''
    const cleanExistingSessionId = isMockSessionId(rawExistingSessionId) ? null : (rawExistingSessionId || null)
    const persistedConfig = existingConfig
      ? {
          clinicId,
          sessionId: cleanExistingSessionId,
          senderNumber: typeof existingConfig.senderNumber === 'string' && !existingConfig.senderNumber.includes('201000000000') ? existingConfig.senderNumber : null,
        }
      : null

    let result: any
    if (persistedConfig?.sessionId) {
      const health = await checkWpSenderSessionHealth(clinicId, { persistedConfig })
      if (health.connected) {
        result = {
          success: true,
          sessionId: persistedConfig.sessionId,
          senderNumber: health.senderNumber || persistedConfig.senderNumber,
          connected: true,
        }
      } else if (health.reason === 'SESSION_NOT_FOUND_IN_PROVIDER') {
        result = await createWpSenderSession(clinicId, senderNumber, {
          sessionName: String(clinic.slug || clinicId),
          persistedConfig: { clinicId, sessionId: null, senderNumber: null },
        })
      } else {
        result = await getWpSenderQrCode(clinicId, { persistedConfig })
      }
    } else {
      result = await createWpSenderSession(clinicId, senderNumber, {
        sessionName: String(clinic.slug || clinicId),
        persistedConfig,
      })
    }

    if (!result.success || !result.sessionId) {
      return NextResponse.json({ success: false, clinicId, connected: false, error: result.error || 'WPSENDER_LINK_FAILED' }, { status: 502, headers: noStore })
    }

    let qr = result.qrCode
    if (!qr && result.success && !result.connected) {
      const qrRes = await getWpSenderQrCode(clinicId, {
        persistedConfig: {
          clinicId,
          sessionId: result.sessionId || persistedConfig?.sessionId || null,
          senderNumber: result.senderNumber || persistedConfig?.senderNumber || null,
        },
      })
      qr = qrRes.qrCode
      if (!qr && qrRes.error && !result.error) {
        result.error = qrRes.error
      }
    }

    // 4. Persist real sessionId & status in clinic_whatsapp_configs
    const now = new Date().toISOString()
    await writeDocument(
      `clinic_whatsapp_configs/${clinicId}`,
      {
        clinicId,
        clinicSlug: clinic.slug || '',
        businessName: clinic.clinicName || clinic.name || null,
        sessionId: result.sessionId || null,
        senderNumber: result.connected ? (result.senderNumber || null) : null,
        connected: Boolean(result.connected),
        sessionStatus: result.connected ? 'connected' : 'disconnected',
        status: result.connected ? 'connected' : 'linking',
        lastSyncAt: now,
        lastError: result.error || null,
        settings: existingConfig?.settings || DEFAULT_WHATSAPP_SETTINGS,
      },
      true,
    )

    return NextResponse.json(
      {
        success: Boolean(result.success),
        clinicId,
        sessionId: result.sessionId || null,
        senderNumber: result.connected ? (result.senderNumber || null) : null,
        qrCode: qr || null,
        connected: Boolean(result.connected),
        error: result.error || null,
      },
      { status: result.success ? 200 : 502, headers: noStore },
    )
  } catch (err) {
    return apiFailure(err)
  }
}
