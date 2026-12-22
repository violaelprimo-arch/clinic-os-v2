import 'server-only'
import { signCompactMessage, verifyCompactMessage } from '@/lib/auth-crypto'

/**
 * The QR printed on an approved report opens /lab-check/{token}, which shows
 * the result saved in the system, so a changed paper is easy to spot. The
 * signature can't be guessed: only someone holding the report has the link.
 */
const PURPOSE = 'lab-report-check'
const message = (clinicId: string, resultId: string) => `${clinicId}|${resultId}`

export async function createLabCheckToken(clinicId: string, resultId: string): Promise<string> {
  return `${resultId}.${await signCompactMessage(PURPOSE, message(clinicId, resultId))}`
}

export function parseLabCheckToken(token: string): { resultId: string; signature: string } | null {
  const m = /^([A-Za-z0-9_-]{1,128})\.([A-Za-z0-9_-]{22})$/.exec(token)
  return m ? { resultId: m[1], signature: m[2] } : null
}

export function verifyLabCheckToken(clinicId: string, resultId: string, signature: string): Promise<boolean> {
  return verifyCompactMessage(PURPOSE, message(clinicId, resultId), signature)
}
