import { NextRequest, NextResponse } from 'next/server'
import OpenAI from 'openai'
import { aiQuota, aiUsageMonth } from '@/lib/ai-quota'
import { checkEdgeRateLimit, getClientIp } from '@/lib/server/edge-resilience'
import { tooManyAttempts } from '@/lib/server/login-guard'
import { readDocument, runFirestoreTransaction } from '@/lib/server/firebase-rest'
import { createServerNotification } from '@/lib/server/clinic-notifications'
import { getPlatformAiKey, normalizeAiHistory } from '@/lib/server/platform-ai'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'private, no-store' }
const CLINIC_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/
const MAX_MESSAGE_CHARS = 1000

const disabledReply =
  'خدمة المساعد الذكي معطلة لهذه العيادة حالياً. يرجى التواصل مع العيادة هاتفياً أو عبر واتساب مباشرة.'

function clinicContactPhone(clinic: Record<string, any>): string {
  const phone = clinic.clinicPhone ||
    (Array.isArray(clinic.clinicPhones) ? clinic.clinicPhones[0] : '') ||
    clinic.doctorPhone || ''
  return typeof phone === 'string' ? phone : ''
}

/**
 * Public patient assistant for a clinic. Patients are not signed in, so this
 * route trusts nothing from the browser except the question and clinic id:
 * the knowledge base, AI switch and quota all come from the clinic document
 * on the server, and each reply reserves one unit of quota atomically before
 * the OpenAI call so concurrent requests cannot overspend the platform key.
 */
export async function POST(request: NextRequest) {
  const limit = checkEdgeRateLimit({ key: `chat:${getClientIp(request)}`, limit: 12, windowMs: 60_000 })
  if (!limit.allowed) return tooManyAttempts(limit.retryAfterSec)
  let body: Record<string, unknown>
  try {
    const raw = await request.text()
    if (raw.length > 16_384) {
      return NextResponse.json({ error: 'PAYLOAD_TOO_LARGE' }, { status: 413, headers: noStore })
    }
    body = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400, headers: noStore })
  }

  const clinicId = typeof body?.clinicId === 'string' ? body.clinicId.trim() : ''
  const message = typeof body?.message === 'string' ? body.message.trim() : ''
  if (!CLINIC_ID_PATTERN.test(clinicId)) {
    return NextResponse.json({ error: 'INVALID_CLINIC' }, { status: 400, headers: noStore })
  }
  if (!message || message.length > MAX_MESSAGE_CHARS) {
    return NextResponse.json({ error: 'INVALID_MESSAGE' }, { status: 400, headers: noStore })
  }

  try {
    const clinic = await readDocument(`clinics/${clinicId}`) as Record<string, any> | null
    if (!clinic) {
      return NextResponse.json({ error: 'CLINIC_NOT_FOUND' }, { status: 404, headers: noStore })
    }
    if (clinic.aiEnabled === false || !isClinicFeatureEnabled(clinic, 'ai')) {
      return NextResponse.json({ reply: disabledReply }, { headers: noStore })
    }

    const aiApiKey = await getPlatformAiKey()
    if (!aiApiKey) {
      return NextResponse.json({ reply: disabledReply }, { headers: noStore })
    }

    const quota = await runFirestoreTransaction(async (tx) => {
      const current = await tx.readDoc(`clinics/${clinicId}`)
      if (!current) return { ok: false as const, limit: 0 }
      const { used, limit } = aiQuota(current)
      if (!(used < limit)) return { ok: false as const, limit }
      tx.setDoc(`clinics/${clinicId}`, { aiResponsesCount: used + 1, aiResponsesMonth: aiUsageMonth() }, true)
      return { ok: true as const, limit }
    })

    if (!quota.ok) {
      try {
        await createServerNotification({
          clinicId,
          recipientType: 'staff',
          recipientTarget: clinicId,
          type: 'system',
          title: '⚠️ تنبيه: انتهاء رصيد ردود المساعد الذكي (AI Bot)',
          body: `لقد تم استهلاك كامل رصيد الردود المخصص لعيادتكم (${quota.limit} رد). تم إيقاف المساعد الذكي تلقائياً لحين بداية الشهر الجديد أو زيادة الرصيد من مالك المنصة.`,
          eventId: `ai_quota_${clinicId}_${Math.floor(Date.now() / (1000 * 60 * 60 * 12))}`,
        })
      } catch (notifErr) {
        console.warn('Failed to send AI quota notification:', notifErr instanceof Error ? notifErr.message : 'unknown')
      }
      const contactPhone = clinicContactPhone(clinic)
      return NextResponse.json({
        reply: `عذراً، تم الوصول للحد الأقصى لخدمة المساعد الذكي مؤقتاً. يرجى التواصل مع العيادة هاتفياً أو عبر واتساب مباشرة${contactPhone ? ` على الرقم: ${contactPhone}` : ''} وسيسعدنا خدمتكم.`,
      }, { headers: noStore })
    }

    const knowledge = normalizeAiHistory(clinic.aiKnowledge, { maxTurns: 80, maxTotalChars: 20000 })
      .map((turn) => ({ role: turn.role === 'assistant' ? 'model' : 'user', text: turn.content }))

    const systemPrompt = `
أنت المساعد الذكي الرسمي للعيادة.
سترد على استفسارات المرضى بأسلوب احترافي وودود جداً.
هذه هي معلومات العيادة وتعليمات الطبيب (Knowledge Base):
${JSON.stringify(knowledge)}

قواعد صارمة:
1. أجب فقط بناءً على المعلومات المتوفرة في سجل التعليمات أعلاه.
2. إذا سأل المريض عن شيء غير موجود في السجل، اعتذر بلطف واطلب منه التواصل مع العيادة.
3. لا تخترع أي أسعار أو مواعيد غير موجودة.
4. إجابتك يجب أن تكون قصيرة ومباشرة ومفيدة للمريض.
`

    const openai = new OpenAI({ apiKey: aiApiKey })
    const completion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: message },
      ],
      temperature: 0.3,
      max_tokens: 250,
    })
    const replyText = completion.choices[0]?.message?.content || 'لم أتمكن من الرد.'
    return NextResponse.json({ reply: replyText }, { headers: noStore })
  } catch (error) {
    console.error('Chat API Error:', error instanceof Error ? error.message : 'unknown')
    return NextResponse.json(
      { reply: 'عذراً، لم أتمكن من الرد في الوقت الحالي. يرجى مراجعة العيادة مباشرة.' },
      { status: 502, headers: noStore },
    )
  }
}
