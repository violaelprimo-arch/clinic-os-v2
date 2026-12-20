/**
 * Onboarding tour rules (pure). Stored per user on the server in
 * `user_onboarding/{userId}__{tourKey}` so the choice follows the user.
 *
 * - "Skip" closes the tour for now; it comes back on the next sign-in,
 *   and after MAX_TOUR_SKIPS skips it stops for good.
 * - "Don't show again" and finishing the tour close it for good.
 * - "Replay" (help menu) resets it.
 */
export type TourStatus = 'completed' | 'dismissed' | 'skipped'
export type TourAction = 'skip' | 'dismiss' | 'complete' | 'reset'

export interface TourRecord {
  status: TourStatus | null
  skip_count: number
  updated_at?: string
}

export const MAX_TOUR_SKIPS = 2

export function shouldShowTour(record: TourRecord | null | undefined): boolean {
  if (!record || !record.status) return true
  if (record.status === 'completed' || record.status === 'dismissed') return false
  return record.skip_count < MAX_TOUR_SKIPS
}

export function applyTourAction(record: TourRecord | null | undefined, action: TourAction, now = new Date()): TourRecord {
  const prev: TourRecord = record && record.status !== undefined ? record : { status: null, skip_count: 0 }
  const at = now.toISOString()
  switch (action) {
    case 'reset': return { status: null, skip_count: 0, updated_at: at }
    case 'complete': return { status: 'completed', skip_count: prev.skip_count, updated_at: at }
    case 'dismiss': return { status: 'dismissed', skip_count: prev.skip_count, updated_at: at }
    case 'skip': return { status: 'skipped', skip_count: (prev.skip_count || 0) + 1, updated_at: at }
  }
}

export function isTourAction(v: unknown): v is TourAction {
  return v === 'skip' || v === 'dismiss' || v === 'complete' || v === 'reset'
}
