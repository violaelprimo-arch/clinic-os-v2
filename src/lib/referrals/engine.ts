/**
 * Referral program rules as pure functions (no Firestore, no React), so the
 * server, the UI and the tests all agree. Dates are Cairo calendar days
 * (YYYY-MM-DD) unless a name ends in `At` (ISO timestamp).
 */
import type { ReferralSettings } from './settings'
import { addDays, cairoDate, dayDiff, toCairoDay } from '@/lib/subscription-status'

export type StoredReferralStatus = 'sent' | 'opened' | 'trial' | 'confirmed' | 'expired' | 'revoked'
export type ReferralStatus = StoredReferralStatus | 'stale'

export interface ReferralRecord {
  id: string
  token: string
  slot_id: string
  inviter_clinic_id: string
  cycle_no: number
  slot_no: number
  invitee_name: string
  invitee_phone: string
  status: StoredReferralStatus
  created_at: string
  opened_at?: string | null
  trial_started_at?: string | null
  trial_ends_on?: string | null
  paid_at?: string | null
  confirmed_at?: string | null
  revoked_at?: string | null
  last_nudge_at?: string | null
  flagged_for_review?: boolean
  review_status?: 'pending' | 'approved' | 'rejected' | null
  invitee_clinic_id?: string | null
}

export interface ReferralSlot {
  id: string
  clinic_id: string
  cycle_no: number
  slot_no: number
  replacements_count: number
  current_referral_id: string | null
}

const DAY_MS = 86_400_000
const ms = (iso: string | null | undefined) => {
  const t = Date.parse(String(iso || ''))
  return Number.isFinite(t) ? t : NaN
}

export const ACTIVE_INVITE_STATUSES: ReadonlySet<ReferralStatus> = new Set(['sent', 'opened', 'stale', 'trial'])

/** Status shown to people: `stale` and `expired` are derived from time. */
export function effectiveStatus(ref: Pick<ReferralRecord, 'status' | 'created_at' | 'trial_ends_on' | 'paid_at'>,
  settings: Pick<ReferralSettings, 'staleDays'>, now = new Date()): ReferralStatus {
  if (ref.status === 'sent' || ref.status === 'opened') {
    const age = now.valueOf() - ms(ref.created_at)
    return Number.isFinite(age) && age >= settings.staleDays * DAY_MS ? 'stale' : ref.status
  }
  if (ref.status === 'trial' && !ref.paid_at && ref.trial_ends_on && dayDiff(ref.trial_ends_on, cairoDate(now)) > 0) {
    return 'expired'
  }
  return ref.status
}

/** Trial day number (1-based) for the "day X" label. */
export function trialDayNumber(ref: Pick<ReferralRecord, 'trial_started_at'>, now = new Date()): number | null {
  const start = toCairoDay(ref.trial_started_at)
  return start ? Math.max(1, dayDiff(start, cairoDate(now)) + 1) : null
}

export function canReplace(status: ReferralStatus, slot: Pick<ReferralSlot, 'replacements_count'>,
  settings: Pick<ReferralSettings, 'maxReplacementsPerSlot'>): boolean {
  return (status === 'stale' || status === 'expired') && slot.replacements_count < settings.maxReplacementsPerSlot
}

/** "Remind" is offered after `nudgeIntervalDays` without interaction, once per interval. */
export function canNudge(ref: Pick<ReferralRecord, 'status' | 'created_at' | 'last_nudge_at'>,
  status: ReferralStatus, settings: Pick<ReferralSettings, 'nudgeIntervalDays'>, now = new Date()): boolean {
  if (!(status === 'sent' || status === 'opened' || status === 'stale')) return false
  const last = Math.max(ms(ref.created_at) || 0, ms(ref.last_nudge_at) || 0)
  return now.valueOf() - last >= settings.nudgeIntervalDays * DAY_MS
}

/** Both conditions: first subscription actually paid + enough real patients. */
export function meetsConfirmation(input: { paidAt?: string | null; realPatients: number },
  settings: Pick<ReferralSettings, 'minRealPatients'>): boolean {
  return Boolean(input.paidAt) && input.realPatients >= settings.minRealPatients
}

/** A refund within the window after payment takes the confirmation back. */
export function refundRevokesConfirmation(paidAt: string | null | undefined, refundAt: Date,
  settings: Pick<ReferralSettings, 'refundWindowDays'>): boolean {
  const paid = ms(paidAt)
  return Number.isFinite(paid) && refundAt.valueOf() - paid <= settings.refundWindowDays * DAY_MS
}

/** Distinct patients (by phone, else name) with an attended visit. */
export function countRealPatients(appointments: Array<Record<string, any>>): number {
  const seen = new Set<string>()
  for (const a of appointments) {
    const status = String(a?.status || '')
    if (status !== 'completed' && status !== 'in_progress') continue
    const key = String(a.phone || a.patientPhone || a.patientId || a.patientName || '').trim()
    if (key) seen.add(key)
  }
  return seen.size
}

export type RewardType = 'days' | 'plan_month' | 'vip_month' | 'new_slots'

export interface RewardDue {
  id: string
  tier: 1 | 2 | 3
  type: RewardType
  value: number
  cycle_no: number
}

/** Deterministic reward id: the same tier in the same cycle can never be granted twice. */
export function rewardId(clinicId: string, cycle: number, tier: number, type: RewardType): string {
  return `${clinicId}_c${cycle}_t${tier}_${type}`
}

/** Rewards owed for a cycle given its confirmed count (cumulative ladder). */
export function rewardsDue(clinicId: string, cycle: number, confirmedInCycle: number,
  settings: ReferralSettings, alreadyGranted: ReadonlySet<string>): RewardDue[] {
  const out: RewardDue[] = []
  const push = (tier: 1 | 2 | 3, type: RewardType, value: number) => {
    const id = rewardId(clinicId, cycle, tier, type)
    if (!alreadyGranted.has(id) && value > 0) out.push({ id, tier, type, value, cycle_no: cycle })
  }
  if (confirmedInCycle >= settings.tier1Confirmed) push(1, 'days', settings.tier1Days)
  if (confirmedInCycle >= settings.tier2Confirmed) push(2, 'plan_month', settings.tier2Days)
  if (confirmedInCycle >= settings.tier3Confirmed) {
    push(3, 'vip_month', settings.tier3VipDays)
    push(3, 'new_slots', settings.slotsPerCycle)
  }
  return out
}

export interface SubscriptionSnapshot {
  expirationDate?: string | null
  packageId?: string | null
  /** Active reward VIP override, if any. */
  vipUntil?: string | null
}

export interface RewardApplication {
  /** New clinic expiration (YYYY-MM-DD). */
  expirationDate: string
  starts_at: string
  ends_at: string
  /** Set when the reward switches the clinic to VIP now. */
  vipUntil?: string
}

/**
 * Where a reward lands on the calendar:
 * - free days / plan month: appended after the subscription end, and after
 *   an active reward VIP month if that ends later;
 * - VIP month: starts today for 30 days; a clinic already on VIP gets it
 *   appended like free days instead.
 */
export function placeReward(type: Exclude<RewardType, 'new_slots'>, days: number,
  sub: SubscriptionSnapshot, vipPackageId: string, today: string): RewardApplication {
  const currentEnd = toCairoDay(sub.expirationDate) || addDays(today, -1)
  const vipEnd = toCairoDay(sub.vipUntil)
  const appendAfter = (base: string) => {
    const from = dayDiff(today, base) >= 0 ? base : addDays(today, -1)
    const starts = addDays(from, 1)
    const ends = addDays(from, days)
    return { expirationDate: ends, starts_at: starts, ends_at: ends }
  }
  const alreadyVip = Boolean(vipPackageId) && sub.packageId === vipPackageId && !vipEnd
  if (type === 'vip_month' && !alreadyVip) {
    const until = vipEnd && dayDiff(today, vipEnd) >= 0 ? addDays(vipEnd, days) : addDays(today, days - 1)
    const starts = vipEnd && dayDiff(today, vipEnd) >= 0 ? addDays(vipEnd, 1) : today
    return {
      expirationDate: dayDiff(currentEnd, until) > 0 ? until : currentEnd,
      starts_at: starts, ends_at: until, vipUntil: until,
    }
  }
  const base = vipEnd && dayDiff(currentEnd, vipEnd) > 0 ? vipEnd : currentEnd
  return appendAfter(base)
}

export function whatsappUrl(phone201: string, text: string): string {
  return `https://wa.me/${phone201}?text=${encodeURIComponent(text)}`
}

export function inviteLink(origin: string, token: string): string {
  return `${origin.replace(/\/$/, '')}/i/${token}`
}

export function isValidToken(token: unknown): token is string {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{20,64}$/.test(token)
}
