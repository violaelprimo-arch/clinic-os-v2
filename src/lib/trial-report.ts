import { addDays, dayDiff, toCairoDay, cairoDate } from '@/lib/subscription-status'

/** What the clinic got out of its free trial, from its own records only. */
export interface TrialReport {
  startDate: string
  endDate: string
  daysLeft: number
  onlineBookings: number
  /** Online bookings created outside the clinic's busy hours, 9 PM to 9 AM. */
  nightBookings: number
  trackedPatients: number
  completedVisits: number
  prescriptions: number
  patients: number
}

/** The report card appears for the last days of the trial and a week after. */
export const TRIAL_REPORT_LAST_DAYS = 2
export const TRIAL_REPORT_AFTER_DAYS = 7

export function trialReportWindow(clinic: Record<string, any> | null | undefined, now = new Date()) {
  if (clinic?.isTrial !== true) return null
  const endDate = toCairoDay(clinic.expirationDate)
  if (!endDate) return null
  const start = toCairoDay(clinic.activationDate) || toCairoDay(clinic.createdAt)
  const startDate = start && dayDiff(start, endDate) >= 0 ? start : addDays(endDate, -6)
  const daysLeft = dayDiff(cairoDate(now), endDate)
  return { startDate, endDate, daysLeft, visible: daysLeft <= TRIAL_REPORT_LAST_DAYS && daysLeft >= -TRIAL_REPORT_AFTER_DAYS }
}

const isOnline = (a: Record<string, any>) => a.source === 'online' || (!a.source && !a.bookedBy)

function cairoHour(iso: unknown): number | null {
  const t = new Date(String(iso || ''))
  if (Number.isNaN(t.valueOf())) return null
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', hour12: false }).format(t)) % 24
}

export function buildTrialReport(
  range: { startDate: string; endDate: string; daysLeft: number },
  appointments: Array<Record<string, any>>,
  prescriptions: Array<Record<string, any>>,
): TrialReport {
  const within = (value: unknown) => {
    const day = toCairoDay(value)
    return Boolean(day && day >= range.startDate && day <= range.endDate)
  }
  // Counted by when the booking was made, not by the visit date.
  const made = appointments.filter((a) => within(a.createdAt || a.date))
  const online = made.filter((a) => isOnline(a) && a.status !== 'cancelled')
  const patients = new Set(made.map((a) => `${String(a.phone || '').replace(/\D/g, '').slice(-10)}|${String(a.patientName || '').trim()}`))
  return {
    ...range,
    onlineBookings: online.length,
    nightBookings: online.filter((a) => { const h = cairoHour(a.createdAt); return h !== null && (h >= 21 || h < 9) }).length,
    trackedPatients: made.filter((a) => a.trackOpenedAt).length,
    completedVisits: made.filter((a) => a.status === 'completed').length,
    prescriptions: prescriptions.filter((r) => within(r.createdAt || r.date)).length,
    patients: patients.size,
  }
}
