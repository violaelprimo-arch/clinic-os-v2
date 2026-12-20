/**
 * Subscription bar math (doctor-only bar at the top of the clinic panel).
 *
 * Works on Cairo calendar days so the count matches isClinicSuspended():
 * a date-only expiry is valid through the end of that Cairo day.
 *
 * Bonus (reward) days always sit at the end of the subscription, so the
 * remaining time splits into paid days first, then bonus days.
 */
export interface SubscriptionBonusItem {
  /** Days granted by this reward. */
  days: number
  /** Inviter-facing reason, e.g. "دعوة د. سارة". */
  labelAr: string
  labelEn: string
}

export interface SubscriptionVipReward {
  /** Last day of the reward VIP month (YYYY-MM-DD or ISO). */
  until: string
  /** Package the clinic returns to afterwards. */
  originalPackageName: string
}

export interface SubscriptionBarInput {
  packageName?: string | null
  activationDate?: string | null
  expirationDate?: string | null
  isActive?: boolean | null
  isTrial?: boolean | null
}

export type SubscriptionTone = 'ok' | 'warning' | 'danger' | 'expired' | 'open'

export interface SubscriptionBarState {
  packageName: string
  isTrial: boolean
  /** YYYY-MM-DD (Cairo) or null for an open-ended subscription. */
  endDate: string | null
  /** Whole days after today (0 = ends today); negative once expired. */
  daysLeft: number | null
  totalDays: number
  remainingPaidDays: number
  remainingBonusDays: number
  bonusDays: number
  /** Bar widths in percent of the whole subscription period (0-100). */
  paidPercent: number
  bonusPercent: number
  tone: SubscriptionTone
  showRenew: boolean
  bonusItems: SubscriptionBonusItem[]
  vip: (SubscriptionVipReward & { untilDate: string }) | null
}

const DAY_MS = 86_400_000

/** Cairo calendar date (YYYY-MM-DD) for an instant. */
export function cairoDate(at: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(at)
  const d = Object.fromEntries(parts.map((p) => [p.type, p.value]))
  return `${d.year}-${d.month}-${d.day}`
}

/** Normalizes stored dates (date-only or ISO) to a Cairo YYYY-MM-DD. */
export function toCairoDay(value: unknown): string | null {
  let s = String(value ?? '').trim()
  if (!s) return null
  // Legacy owner-form typo: five-digit years such as 20266-01-01.
  if (/^20266/.test(s)) s = s.replace(/^20266/, '2026')
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const t = new Date(s)
  return Number.isNaN(t.valueOf()) ? null : cairoDate(t)
}

/** Whole days from day a to day b (both YYYY-MM-DD). */
export function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS)
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)
}

const clampPct = (n: number) => Math.max(0, Math.min(100, Math.round(n * 1000) / 10))

export function computeSubscriptionBar(
  clinic: SubscriptionBarInput | null | undefined,
  options: {
    now?: Date
    warningDays: number
    dangerDays: number
    bonusItems?: SubscriptionBonusItem[]
    vip?: SubscriptionVipReward | null
    fallbackPackageName?: string
  },
): SubscriptionBarState {
  const today = cairoDate(options.now ?? new Date())
  const bonusItems = (options.bonusItems ?? []).filter((b) => Number.isFinite(b.days) && b.days > 0)
  const bonusDays = bonusItems.reduce((sum, b) => sum + Math.floor(b.days), 0)
  const vipUntil = options.vip ? toCairoDay(options.vip.until) : null
  const vip = options.vip && vipUntil && dayDiff(today, vipUntil) >= 0
    ? { ...options.vip, untilDate: vipUntil }
    : null
  const packageName = String(clinic?.packageName || options.fallbackPackageName || '')
  const isTrial = clinic?.isTrial === true
  const endDate = toCairoDay(clinic?.expirationDate)

  if (!endDate) {
    return {
      packageName, isTrial, endDate: null, daysLeft: null, totalDays: 0,
      remainingPaidDays: 0, remainingBonusDays: 0, bonusDays,
      paidPercent: 100, bonusPercent: 0,
      tone: clinic?.isActive === false ? 'expired' : 'open',
      showRenew: clinic?.isActive === false, bonusItems, vip,
    }
  }

  // Whole days after today: expiring today = 0 ("ends today"), -1 = expired
  // yesterday. The bar itself counts today, so it is never empty on the last day.
  const daysLeft = dayDiff(today, endDate)
  let start = toCairoDay(clinic?.activationDate)
  if (!start || dayDiff(start, endDate) < 0) start = addDays(endDate, -29)
  const totalDays = Math.max(1, dayDiff(start, endDate) + 1, daysLeft + 1)
  const left = Math.max(0, daysLeft + 1)
  const remainingBonusDays = Math.min(bonusDays, left)
  const remainingPaidDays = left - remainingBonusDays

  let tone: SubscriptionTone = 'ok'
  if (clinic?.isActive === false || daysLeft < 0) tone = 'expired'
  else if (daysLeft <= options.dangerDays) tone = 'danger'
  else if (daysLeft <= options.warningDays) tone = 'warning'

  return {
    packageName, isTrial, endDate, daysLeft, totalDays,
    remainingPaidDays, remainingBonusDays, bonusDays,
    paidPercent: clampPct(remainingPaidDays / totalDays),
    bonusPercent: clampPct(remainingBonusDays / totalDays),
    tone, showRenew: tone !== 'ok', bonusItems, vip,
  }
}
