export { cn } from "cn"

const ARABIC_TEXT = /[؀-ۿ]/

/**
 * API routes return Arabic error messages. In the English UI, drop an
 * Arabic server message so the caller's English fallback is shown instead.
 */
export function serverMessage(message: unknown, isRtl: boolean): string | undefined {
  if (typeof message !== 'string' || !message.trim()) return undefined
  if (!isRtl && ARABIC_TEXT.test(message)) return undefined
  return message
}

const DOCTOR_PREFIX = /^\s*(?:الدكتور(?:ة)?|دكتور(?:ة)?|د\s*[./]|د(?=\s)|dr\s*\.?|doctor)\s*/i
const PROFESSOR_PREFIX = /^\s*(?:أ\s*\.\s*د|ا\s*\.\s*د|prof)\b/i

/**
 * Doctor name with exactly one honorific in the current language. Stored names
 * often already include "د." or "Dr.", which used to render as "Dr. د. Name".
 * A professor title (أ.د. / Prof.) entered by the clinic is kept as typed.
 */
export function doctorDisplayName(name: unknown, isRtl: boolean, title?: string | null): string {
  const raw = typeof name === 'string' ? name.trim() : ''
  if (!raw) return ''
  if (PROFESSOR_PREFIX.test(raw)) return raw
  const bare = raw.replace(DOCTOR_PREFIX, '').trim() || raw
  const customTitle = typeof title === 'string' ? title.trim() : ''
  const useCustom = customTitle && !DOCTOR_PREFIX.test(customTitle + ' ')
  const prefix = useCustom ? customTitle : (isRtl ? 'د.' : 'Dr.')
  return `${prefix} ${bare}`
}
