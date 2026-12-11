import { readDocument } from '@/lib/server/firebase-rest'

/**
 * Resolves the platform OpenAI key on the server only, through the
 * service-account Firestore REST client. The key never reaches the browser.
 */
export async function getPlatformAiKey(): Promise<string> {
  try {
    const config = await readDocument('system/config')
    const stored = typeof config?.globalAiKey === 'string' ? config.globalAiKey.trim() : ''
    if (stored) return stored
  } catch (error) {
    console.warn('AI config read failed:', error instanceof Error ? error.message : 'unknown')
  }
  return (process.env.OPENAI_API_KEY || '').trim()
}

export type AiChatTurn = { role: 'user' | 'assistant'; content: string }

/**
 * Normalizes untrusted chat history into bounded OpenAI messages. Keeps the
 * most recent turns that fit inside the character budget.
 */
export function normalizeAiHistory(
  raw: unknown,
  { maxTurns = 40, maxTurnChars = 4000, maxTotalChars = 24000 } = {},
): AiChatTurn[] {
  if (!Array.isArray(raw)) return []
  const turns: AiChatTurn[] = []
  let total = 0
  for (const item of raw.slice(-maxTurns).reverse()) {
    if (!item || typeof item !== 'object') continue
    const entry = item as Record<string, unknown>
    if (typeof entry.text !== 'string') continue
    const content = entry.text.trim().slice(0, maxTurnChars)
    if (!content) continue
    if (total + content.length > maxTotalChars) break
    total += content.length
    const role = ['model', 'bot', 'assistant'].includes(String(entry.role)) ? 'assistant' : 'user'
    turns.push({ role, content })
  }
  return turns.reverse()
}
