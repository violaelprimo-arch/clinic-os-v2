/**
 * Referral ("دعوات الزمالة") settings. Every number used by the referral
 * program and the subscription bar lives here and is editable by the platform
 * owner; nothing else in the code hard-codes these values.
 *
 * Stored server-side only at Firestore `referral_settings/main` (default-deny
 * in rules, read and written through owner APIs with the service account).
 */
export interface ReferralSettings {
  /** Master switch for the doctor "Referrals" tab and invite page. */
  enabled: boolean
  /** Trial length for a clinic that joins through a referral invite. */
  inviteeTrialDays: number
  /** Patients with at least one attended visit needed to confirm an invite. */
  minRealPatients: number
  /** Invite slots per cycle (the ladder top equals this). */
  slotsPerCycle: number
  /** Days without signup before an invite becomes `stale` (replaceable). */
  staleDays: number
  /** Replacements allowed per slot. */
  maxReplacementsPerSlot: number
  /** Minimum days between two "remind" nudges for the same invite. */
  nudgeIntervalDays: number
  /** A refund within this many days after payment un-confirms the invite. */
  refundWindowDays: number
  /** Max invites a clinic may create per day (abuse limit). */
  maxInvitesPerDay: number
  /** Signups from the inviter's IP/device within this many days are flagged. */
  sameDeviceWindowDays: number
  /** Reward ladder. */
  tier1Confirmed: number
  tier1Days: number
  tier2Confirmed: number
  tier2Days: number
  tier3Confirmed: number
  tier3VipDays: number
  /** Package id used for the VIP reward month ('' = not chosen yet). */
  vipPackageId: string
  /** Subscription bar turns orange this many days before expiry. */
  renewWarningDays: number
  /** Subscription bar turns red in the last N days. */
  renewDangerDays: number
}

export const DEFAULT_REFERRAL_SETTINGS: Readonly<ReferralSettings> = Object.freeze({
  enabled: true,
  inviteeTrialDays: 14,
  minRealPatients: 20,
  slotsPerCycle: 5,
  staleDays: 7,
  maxReplacementsPerSlot: 2,
  nudgeIntervalDays: 3,
  refundWindowDays: 14,
  maxInvitesPerDay: 10,
  sameDeviceWindowDays: 30,
  tier1Confirmed: 1,
  tier1Days: 14,
  tier2Confirmed: 3,
  tier2Days: 30,
  tier3Confirmed: 5,
  tier3VipDays: 30,
  vipPackageId: '',
  renewWarningDays: 7,
  renewDangerDays: 3,
})

type NumericKey = Exclude<keyof ReferralSettings, 'enabled' | 'vipPackageId'>

/** Inclusive bounds for each numeric setting. */
export const REFERRAL_SETTING_LIMITS: Record<NumericKey, [number, number]> = {
  inviteeTrialDays: [1, 90],
  minRealPatients: [0, 1000],
  slotsPerCycle: [1, 20],
  staleDays: [1, 60],
  maxReplacementsPerSlot: [0, 10],
  nudgeIntervalDays: [1, 30],
  refundWindowDays: [0, 90],
  maxInvitesPerDay: [1, 100],
  sameDeviceWindowDays: [0, 365],
  tier1Confirmed: [1, 20],
  tier1Days: [0, 365],
  tier2Confirmed: [1, 20],
  tier2Days: [0, 365],
  tier3Confirmed: [1, 20],
  tier3VipDays: [0, 365],
  renewWarningDays: [1, 60],
  renewDangerDays: [0, 30],
}

export const REFERRAL_NUMERIC_KEYS = Object.keys(REFERRAL_SETTING_LIMITS) as NumericKey[]

export type ReferralSettingsError =
  | { key: keyof ReferralSettings | 'ladder' | 'renew'; code: 'invalid' | 'range' | 'order' }

/**
 * Merge stored/posted values over the defaults. `strict` rejects bad values
 * (used when the owner saves); non-strict silently falls back to defaults
 * (used when reading a stored document).
 */
export function normalizeReferralSettings(
  input: unknown,
  strict = false,
): { ok: true; value: ReferralSettings } | { ok: false; errors: ReferralSettingsError[] } {
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {}
  const out: ReferralSettings = { ...DEFAULT_REFERRAL_SETTINGS }
  const errors: ReferralSettingsError[] = []

  if (src.enabled !== undefined) {
    if (typeof src.enabled === 'boolean') out.enabled = src.enabled
    else if (strict) errors.push({ key: 'enabled', code: 'invalid' })
  }
  if (src.vipPackageId !== undefined) {
    const v = src.vipPackageId
    if (typeof v === 'string' && (v === '' || /^[A-Za-z0-9_-]{1,128}$/.test(v))) out.vipPackageId = v
    else if (strict) errors.push({ key: 'vipPackageId', code: 'invalid' })
  }
  for (const key of REFERRAL_NUMERIC_KEYS) {
    if (src[key] === undefined) continue
    const n = typeof src[key] === 'string' && String(src[key]).trim() !== '' ? Number(src[key]) : src[key]
    const [min, max] = REFERRAL_SETTING_LIMITS[key]
    if (typeof n !== 'number' || !Number.isInteger(n)) {
      if (strict) errors.push({ key, code: 'invalid' })
      continue
    }
    if (n < min || n > max) {
      if (strict) errors.push({ key, code: 'range' })
      continue
    }
    out[key] = n
  }

  const ladderOk = out.tier1Confirmed < out.tier2Confirmed &&
    out.tier2Confirmed < out.tier3Confirmed && out.tier3Confirmed <= out.slotsPerCycle
  const renewOk = out.renewDangerDays < out.renewWarningDays
  if (strict) {
    if (!ladderOk) errors.push({ key: 'ladder', code: 'order' })
    if (!renewOk) errors.push({ key: 'renew', code: 'order' })
    if (errors.length) return { ok: false, errors }
  } else {
    if (!ladderOk) {
      out.tier1Confirmed = DEFAULT_REFERRAL_SETTINGS.tier1Confirmed
      out.tier2Confirmed = DEFAULT_REFERRAL_SETTINGS.tier2Confirmed
      out.tier3Confirmed = DEFAULT_REFERRAL_SETTINGS.tier3Confirmed
      out.slotsPerCycle = Math.max(out.slotsPerCycle, out.tier3Confirmed)
    }
    if (!renewOk) {
      out.renewWarningDays = DEFAULT_REFERRAL_SETTINGS.renewWarningDays
      out.renewDangerDays = DEFAULT_REFERRAL_SETTINGS.renewDangerDays
    }
  }
  return { ok: true, value: out }
}

/** Settings the clinic UI needs (subscription bar); never the whole document. */
export function publicReferralSettings(s: ReferralSettings) {
  return {
    enabled: s.enabled,
    renewWarningDays: s.renewWarningDays,
    renewDangerDays: s.renewDangerDays,
    slotsPerCycle: s.slotsPerCycle,
    inviteeTrialDays: s.inviteeTrialDays,
  }
}
export type PublicReferralSettings = ReturnType<typeof publicReferralSettings>
