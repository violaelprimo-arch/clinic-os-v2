/**
 * One rule for every NEW password (doctor, assistant, lab, patient).
 * Existing passwords keep working until their owner changes them.
 * Shared by the server routes and the forms, so both show the same message.
 */
export const MIN_PASSWORD_LENGTH = 8
export const MAX_PASSWORD_LENGTH = 128

const COMMON_PASSWORDS = new Set([
  '12345678', '123456789', '1234567890', '0123456789', '87654321', '987654321', '11223344', '12341234',
  '12344321', '123123123', '147258369', '123qwe123', '1q2w3e4r', '1qaz2wsx', 'q1w2e3r4', 'qwerty12',
  'qwerty123', 'qwertyuiop', 'qwer1234', 'asdfghjkl', 'zxcvbnm1', 'abcd1234', 'abc12345', 'abcdefgh',
  'password', 'password1', 'password12', 'password123', 'passw0rd', 'p@ssw0rd', 'p@ssword', 'patient123',
  'doctor123', 'doctor1234', 'clinic123', 'clinic1234', 'admin123', 'admin1234', 'assistant123', 'assistant1',
  'welcome1', 'welcome123', 'iloveyou', 'letmein1', 'changeme', 'sunshine', 'princess', 'football',
  'egypt123', 'egypt2026', 'mohamed123', 'mohamed1', 'ahmed123', 'ahmed1234', 'mahmoud123', 'mostafa123',
  'yalla123', 'yallaclinic', 'yallaclinic123',
])

export interface PasswordProblem {
  ar: string
  en: string
}

/** Returns null when the password is acceptable. */
export function findPasswordProblem(password: unknown, identities: Array<unknown> = []): PasswordProblem | null {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    return {
      ar: `كلمة المرور لازم تكون ${MIN_PASSWORD_LENGTH} خانات على الأقل`,
      en: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
    }
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return { ar: 'كلمة المرور طويلة جدًا', en: 'Password is too long' }
  }
  const lower = password.trim().toLowerCase()
  const isIdentity = identities.some((value) => {
    const identity = String(value ?? '').trim().toLowerCase()
    return identity.length >= 4 && (lower === identity || lower === identity.split('@')[0])
  })
  if (COMMON_PASSWORDS.has(lower) || new Set(lower).size < 4 || isIdentity) {
    return {
      ar: 'كلمة المرور دي سهلة التخمين. اختار كلمة أصعب مش شبه اسمك أو رقمك',
      en: 'This password is easy to guess. Choose one that is not your name or number',
    }
  }
  return null
}
