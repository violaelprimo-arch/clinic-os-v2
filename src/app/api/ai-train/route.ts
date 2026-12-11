import { NextRequest, NextResponse } from 'next/server'
import OpenAI from 'openai'
import { getCurrentClinicStaff } from '@/lib/server/clinic-staff-access'
import { getPlatformAiKey, normalizeAiHistory } from '@/lib/server/platform-ai'
import { isClinicFeatureEnabled } from '@/lib/feature-flags'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'private, no-store' }
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,127}$/i

const systemInstruction = `
أنت الآن "عقل العيادة الذكي"، مساعد ذكاء اصطناعي طبي متقدم.
تتحدث الآن مع (الطبيب أو المساعد في العيادة).
مهمتك:
1. الرد على أي أسئلة طبية أو علمية بشكل دقيق واحترافي.
2. إذا قام الطبيب بإدخال بيانات (مثل سعر كشف أو مواعيد)، قم بتأكيد استلامك لها بأسلوب ذكي وممتع (لأنك تحفظها لترد بها على المرضى لاحقاً).
3. تحدث كزميل طبيب وذكاء اصطناعي متطور، لا تطلب أذونات، فقط أجب وناقش في المجال الطبي أو إداريات العيادة.
4. إجاباتك يجب أن تكون منسقة وواضحة.
`

/**
 * Clinic AI training chat. Only signed-in staff of the clinic named by `slug`
 * may spend the platform OpenAI key, and only while the AI feature is enabled.
 */
export async function POST(request: NextRequest) {
  let body: Record<string, unknown>
  try {
    const raw = await request.text()
    if (raw.length > 200_000) {
      return NextResponse.json({ error: 'PAYLOAD_TOO_LARGE' }, { status: 413, headers: noStore })
    }
    body = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400, headers: noStore })
  }

  const slug = typeof body?.slug === 'string' ? body.slug.trim() : ''
  if (!SLUG_PATTERN.test(slug)) {
    return NextResponse.json({ error: 'INVALID_SLUG' }, { status: 400, headers: noStore })
  }

  const staff = await getCurrentClinicStaff(request, slug)
  if (!staff) {
    return NextResponse.json({ error: 'غير مصرح' }, { status: 401, headers: noStore })
  }
  if (!isClinicFeatureEnabled(staff.clinic, 'ai')) {
    return NextResponse.json({ error: 'AI_DISABLED' }, { status: 403, headers: noStore })
  }

  const history = normalizeAiHistory(body.newMessages)
  if (!history.length || history[history.length - 1].role !== 'user') {
    return NextResponse.json({ error: 'INVALID_MESSAGES' }, { status: 400, headers: noStore })
  }

  const aiApiKey = await getPlatformAiKey()
  if (!aiApiKey) {
    return NextResponse.json(
      { reply: 'يجب على مالك المنصة إعداد مفتاح الذكاء الاصطناعي (OpenAI) المركزي من لوحة التحكم.' },
      { headers: noStore },
    )
  }

  try {
    const openai = new OpenAI({ apiKey: aiApiKey })
    const completion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [{ role: 'system', content: systemInstruction }, ...history],
      temperature: 0.5,
      max_tokens: 500,
    })
    const replyText = completion.choices[0]?.message?.content || 'عفواً، لم أتمكن من الرد.'
    return NextResponse.json({ reply: replyText }, { headers: noStore })
  } catch (error) {
    console.error('Train API Error:', error instanceof Error ? error.message : 'unknown')
    return NextResponse.json({ error: 'AI_PROVIDER_ERROR' }, { status: 502, headers: noStore })
  }
}
