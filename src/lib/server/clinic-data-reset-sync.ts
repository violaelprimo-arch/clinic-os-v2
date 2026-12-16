import 'server-only'

import { createDocument } from './firebase-rest'
import { getOrHydrateDayFromRoom, getOrHydrateLabDayFromRoom } from './queue-room-client'
import type { ClinicDeletionResult } from './clinic-data-reset'

function cairoYmd(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d)
}

/**
 * The live queue (reception, doctor, TV) is served from the clinic's Durable
 * Object cache. After deleting appointments / lab orders, rebuild the cached
 * days from Firestore so deleted patients disappear from open screens too.
 * Only recent and upcoming days are cached, so older dates are skipped.
 */
export async function refreshQueueAfterDeletion(clinicId: string, result: Pick<ClinicDeletionResult, 'affectedDates' | 'affectedLabDates'>) {
  const floor = cairoYmd(-2)
  const today = cairoYmd()
  const pick = (dates: string[]) =>
    Array.from(new Set([today, ...dates.filter((d) => d >= floor)])).sort().slice(0, 40)
  for (const date of pick(result.affectedDates)) {
    await getOrHydrateDayFromRoom(clinicId, date, true).catch(() => null)
  }
  for (const date of pick(result.affectedLabDates)) {
    await getOrHydrateLabDayFromRoom(clinicId, date, true).catch(() => null)
  }
}

/** Best-effort audit entry: a completed deletion must not turn into an error. */
export async function auditClinicDeletion(params: {
  clinicId: string
  action: string
  actorName: string
  actorRole: string
  details: Record<string, unknown>
}) {
  try {
    await createDocument('audit_logs', {
      action: params.action,
      actorName: params.actorName,
      actorRole: params.actorRole,
      clinicId: params.clinicId,
      details: params.details,
      createdAt: new Date().toISOString(),
    })
  } catch {
    /* audit is best effort */
  }
}
