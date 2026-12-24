/** AI replies are counted per Cairo month; free trials get a small allowance. */
export const TRIAL_AI_REPLIES = 50

type Doc = Record<string, any>

export function aiUsageMonth(now: Date = new Date()): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit' })
    .formatToParts(now).map((p) => [p.type, p.value]))
  return `${parts.year}-${parts.month}`
}

/** Replies used this month and the most allowed. A count from an earlier month starts again at zero. */
export function aiQuota(clinic: Doc | null | undefined, now: Date = new Date()): { used: number; limit: number } {
  const own = Number(clinic?.aiResponsesLimit ?? 100) || 0
  return {
    used: clinic?.aiResponsesMonth === aiUsageMonth(now) ? Number(clinic?.aiResponsesCount) || 0 : 0,
    limit: clinic?.isTrial === true ? Math.min(own, TRIAL_AI_REPLIES) : own,
  }
}
