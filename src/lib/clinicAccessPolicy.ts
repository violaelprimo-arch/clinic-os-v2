/**
 * Owner-owned clinic access policy. Keep the policy independent of React and
 * Firestore so it can be applied consistently by UI, routes and tests.
 */
import { OWNER_FEATURES, clinicFeatureValue, featureOfTab, isHiddenOnPlatform, isSettingsSection } from '@/lib/feature-registry'

export interface ClinicAccessRecord {
  isActive?: boolean
  expirationDate?: string | null
  hiddenTabs?: string[]
  hiddenSections?: string[]
  platformHiddenFeatures?: string[]
  featureOverrides?: Record<string, boolean>
}

/** The subscription suspension state is different from daily branch open hours. */
export function isClinicSuspended(source: unknown, now: Date = new Date()): boolean {
  if (!source || typeof source !== 'object') return false
  const clinic = source as ClinicAccessRecord
  if (clinic.isActive === false) return true
  const expires = String(clinic.expirationDate || '').trim()
  if (!expires) return false
  // Date-only subscriptions are valid through the end of the chosen Cairo day.
  if (/^\d{4}-\d{2}-\d{2}$/.test(expires)) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(now)
    const d = Object.fromEntries(parts.map((part) => [part.type, part.value]))
    return expires < `${d.year}-${d.month}-${d.day}`
  }
  const expiry = new Date(expires)
  return !Number.isNaN(expiry.valueOf()) && expiry.valueOf() <= now.valueOf()
}

/**
 * Suspended doctors can inspect past records, but not operate the clinic.
 * Never use a startsWith check which could allow /admin/accounts/reset, etc.
 */
export function isSuspendedReadOnlyPath(pathname: string, slug: string): boolean {
  const prefix = `/clinic/${slug}/admin/`
  if (!pathname.startsWith(prefix)) return false
  const relative = pathname.slice(prefix.length).replace(/\/+$/, '')
  return relative === 'accounts' || relative === 'finance' ||
    relative === 'patients' || /^patients\/[^/]+$/.test(relative)
}

/** Strict allowlist; not supplying a section id must never grant access. */
export const OWNER_CONTROLLED_SECTIONS = OWNER_FEATURES
  .filter((x) => isSettingsSection(x.id))
  .map((x) => ({ id: x.id, label: x.labelAr, labelEn: x.labelEn }))

export function isOwnerSectionVisible(source: unknown, sectionId: string): boolean {
  if (!sectionId || !source || typeof source !== 'object') return true
  const clinic = source as ClinicAccessRecord
  const hidden = [
    ...(Array.isArray(clinic.hiddenSections) ? clinic.hiddenSections : []),
    ...(Array.isArray(clinic.platformHiddenFeatures) ? clinic.platformHiddenFeatures : []),
    ...Object.entries(clinic.featureOverrides || {}).filter(([, on]) => on === false).map(([id]) => id),
  ]
  const parts = sectionId.split('.')
  return !parts.some((_, index) => hidden.includes(parts.slice(0, index + 1).join('.')))
}

/** Whether the doctor may change branch hours (the owner can lock them). */
export function canDoctorEditHours(source: unknown): boolean {
  const clinic = (source || {}) as Record<string, any>
  const id = 'settings.queue.schedule'
  return clinicFeatureValue(clinic, id) && !isHiddenOnPlatform(clinic, id)
}

export function isOwnerTabVisible(source: unknown, tabId: string): boolean {
  if (!tabId || !source || typeof source !== 'object') return true
  const clinic = source as ClinicAccessRecord
  const hidden = Array.isArray(clinic.hiddenTabs) ? clinic.hiddenTabs : []
  const feature = featureOfTab(tabId)
  if (feature?.ownChoiceOnly) return clinicFeatureValue(clinic as Record<string, any>, feature.id) && !isHiddenOnPlatform(clinic as Record<string, any>, feature.id)
  return !hidden.includes(tabId) && !(feature && isHiddenOnPlatform(clinic as Record<string, any>, feature.id))
}

export function isClinicFeatureEnabled(source: unknown, feature: string): boolean {
  return isOwnerTabVisible(source, feature) && isOwnerSectionVisible(source, feature)
}
