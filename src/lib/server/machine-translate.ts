import 'server-only'
import { acceptTranslations, type TranslationEntry } from '@/lib/content-translation'

const ENDPOINT = 'https://translate.googleapis.com/translate_a/t?client=gtx&sl=ar&tl=en&format=text'

const placeholders = (text: string) => (text.match(/\{[^{}]*\}/g) || []).sort().join()

/**
 * Arabic to English through Google Translate's keyless endpoint (the one web
 * widgets use). It has no contract or quota of ours, so callers must treat a
 * failure as "try later". Only for texts the clinic shows publicly: never
 * send patient data here.
 */
export async function translateArabic(texts: string[], fetchImpl: typeof fetch = fetch): Promise<TranslationEntry[]> {
  if (!texts.length) return []
  const body = new URLSearchParams()
  for (const text of texts) body.append('q', text)
  const response = await fetchImpl(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: body.toString(),
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new Error(`TRANSLATE_HTTP_${response.status}`)
  const answer: unknown = await response.json()
  // One answer per text, in order; anything else cannot be matched safely.
  if (!Array.isArray(answer) || answer.length !== texts.length) throw new Error('TRANSLATE_BAD_ANSWER')
  return acceptTranslations(texts, { translations: answer.map((en, i) => ({ i, en })) })
    .filter((e) => placeholders(e.ar) === placeholders(e.en))
}
