import 'server-only'
import { readDocument, writeDocument } from './firebase-rest'
import {
  DEFAULT_REFERRAL_SETTINGS, normalizeReferralSettings, type ReferralSettings,
} from '@/lib/referrals/settings'

/**
 * Server-only storage for the referral program and per-user UI preferences.
 * These collections fall under the default-deny Firestore rule, so browsers
 * never read or write them directly.
 */
export const REFERRAL_SETTINGS_PATH = 'referral_settings/main'

export async function readReferralSettings(): Promise<ReferralSettings> {
  const stored = await readDocument(REFERRAL_SETTINGS_PATH).catch(() => null)
  const parsed = normalizeReferralSettings(stored)
  if (parsed.ok) return parsed.value
  return { ...DEFAULT_REFERRAL_SETTINGS }
}

export async function writeReferralSettings(value: ReferralSettings, updatedBy: string) {
  await writeDocument(REFERRAL_SETTINGS_PATH, {
    ...value,
    updatedAt: new Date().toISOString(),
    updatedBy: updatedBy.slice(0, 200),
  })
}

export interface UserUiPrefs {
  subscriptionBarCollapsed: boolean
  showHelpIcons: boolean
}

export const DEFAULT_UI_PREFS: Readonly<UserUiPrefs> = Object.freeze({
  subscriptionBarCollapsed: false,
  showHelpIcons: true,
})

/** One preferences document per staff account (doctor, each assistant, lab). */
export function uiPrefsUserId(clinicId: string, role: string, accountKey: string): string {
  const safe = (v: string) => String(v || '').toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 120)
  return `${safe(clinicId)}__${safe(role)}__${safe(accountKey)}`
}

export function normalizeUiPrefs(input: unknown): UserUiPrefs {
  const src = input && typeof input === 'object' ? input as Record<string, unknown> : {}
  return {
    subscriptionBarCollapsed: typeof src.subscriptionBarCollapsed === 'boolean'
      ? src.subscriptionBarCollapsed : DEFAULT_UI_PREFS.subscriptionBarCollapsed,
    showHelpIcons: typeof src.showHelpIcons === 'boolean'
      ? src.showHelpIcons : DEFAULT_UI_PREFS.showHelpIcons,
  }
}

export async function readUiPrefs(userId: string): Promise<UserUiPrefs> {
  return normalizeUiPrefs(await readDocument(`user_ui_prefs/${userId}`).catch(() => null))
}

export async function writeUiPrefs(
  userId: string, clinicId: string, patch: Partial<UserUiPrefs>,
): Promise<UserUiPrefs> {
  const next = normalizeUiPrefs({ ...(await readUiPrefs(userId)), ...patch })
  await writeDocument(`user_ui_prefs/${userId}`, {
    user_id: userId,
    clinic_id: clinicId,
    ...next,
    updatedAt: new Date().toISOString(),
  })
  return next
}
