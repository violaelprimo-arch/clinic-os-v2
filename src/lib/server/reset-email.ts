import 'server-only'
import { readDocument } from '@/lib/server/firebase-rest'

/** Sends one plain-text email from the platform address (Resend, then Brevo). */
export async function sendPlatformEmail(email: string, subject: string, text: string) {
  // The owner panel saves the Resend key in system/config; the env var still wins.
  const stored = process.env.RESEND_API_KEY ? null : await readDocument('system/config').catch(() => null)
  const resend = process.env.RESEND_API_KEY || (typeof stored?.resendApiKey === 'string' ? stored.resendApiKey.trim() : '')
  const brevo = process.env.BREVO_API_KEY
  if (resend) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${resend}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.RESEND_FROM_EMAIL || 'Yalla Clinic <notifications@yalla-clinic.com>', to: [email], subject, text }),
      signal: AbortSignal.timeout(12000),
    })
    if (response.ok) return
  }
  if (brevo) {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST', headers: { 'api-key': brevo, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sender: { name: 'Yalla Clinic', email: 'notifications@yalla-clinic.com' },
        to: [{ email }], subject, textContent: text }), signal: AbortSignal.timeout(12000),
    })
    if (response.ok) return
  }
  throw new Error('RESET_EMAIL_DELIVERY_UNAVAILABLE')
}

export async function sendPasswordResetOtp(email: string, otp: string) {
  // Only called after the reset service resolved the clinic's registered email.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(otp)) throw new Error('INVALID_RESET_EMAIL')
  const text = `رمز استعادة كلمة المرور في Yalla Clinic: ${otp}\nصالح لمدة 10 دقائق ولمرة واحدة. لا تشاركه مع أي شخص.\nإذا لم تطلب التغيير فتجاهل الرسالة.\nhttps://yalla-clinic.com`
  await sendPlatformEmail(email, 'Yalla Clinic — رمز استعادة كلمة المرور', text)
}
