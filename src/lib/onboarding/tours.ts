/**
 * All onboarding tours in one place. To add a step: add an entry here and
 * its title/body in src/lib/copy/referrals.ts (tours.steps).
 *
 * - selector: element to light up (missing or hidden -> the card shows centered).
 * - navId: sidebar item the step explains; when the clinic's package or the
 *   user's permissions hide that item, the step is skipped automatically.
 * - roles: who sees the step.
 */
export type TourRole = 'doctor' | 'assistant'

export interface TourStep {
  id: string
  selector?: string
  navId?: string
  roles?: TourRole[]
}

export interface TourDefinition {
  key: string
  roles: TourRole[]
  /** Main tours run on the panel home; page tours run when `path` matches. */
  kind: 'main' | 'page'
  /** Path suffix after /clinic/{slug}/admin (page tours). */
  path?: string
  steps: TourStep[]
}

export const TOURS: TourDefinition[] = [
  {
    key: 'owner-main',
    roles: ['doctor'],
    kind: 'main',
    steps: [
      { id: 'owner.welcome' },
      { id: 'owner.bookings', selector: '[data-nav-id="appointments"]', navId: 'appointments' },
      { id: 'owner.queue', selector: '[data-nav-id="waiting-tv"]', navId: 'waiting-tv' },
      { id: 'owner.patients', selector: '[data-nav-id="patients"]', navId: 'patients' },
      { id: 'owner.prescription', selector: '[data-nav-id="doctor-workspace"]', navId: 'doctor-workspace' },
      { id: 'owner.finance', selector: '[data-nav-id="finance"]', navId: 'finance' },
      { id: 'owner.settings', selector: '[data-nav-id="settings"]', navId: 'settings' },
      { id: 'owner.referrals', selector: '[data-nav-id="referrals"]', navId: 'referrals' },
    ],
  },
  {
    key: 'reception-main',
    roles: ['assistant'],
    kind: 'main',
    steps: [
      { id: 'reception.welcome' },
      { id: 'reception.bookings', selector: '[data-nav-id="appointments"]', navId: 'appointments' },
      { id: 'reception.newBooking', selector: '[data-tour="new-booking"]' },
      { id: 'reception.patients', selector: '[data-nav-id="patients"]', navId: 'patients' },
    ],
  },
  {
    key: 'page-rx',
    roles: ['doctor'],
    kind: 'page',
    path: '/doctor',
    steps: [
      { id: 'rx.drug', selector: '[data-tour="rx-drug"]' },
      { id: 'rx.actions', selector: '[data-tour="rx-actions"]' },
    ],
  },
  {
    key: 'page-referrals',
    roles: ['doctor'],
    kind: 'page',
    path: '/referrals',
    steps: [
      { id: 'referrals.slots', selector: '[data-tour="referrals-slots"]' },
      { id: 'referrals.ladder', selector: '[data-tour="referrals-ladder"]' },
    ],
  },
]

export const TOUR_KEYS = new Set(TOURS.map((t) => t.key))

/** Steps this user can see: role filter + nav items hidden by package/permissions. */
export function availableSteps(tour: TourDefinition, role: TourRole, visibleNavIds: ReadonlySet<string>): TourStep[] {
  return tour.steps.filter((s) => (!s.roles || s.roles.includes(role)) && (!s.navId || visibleNavIds.has(s.navId)))
}

export function mainTourFor(role: TourRole): TourDefinition | undefined {
  return TOURS.find((t) => t.kind === 'main' && t.roles.includes(role))
}

export function pageTourFor(role: TourRole, adminSubPath: string): TourDefinition | undefined {
  const clean = adminSubPath.replace(/\/+$/, '')
  return TOURS.find((t) => t.kind === 'page' && t.roles.includes(role) && t.path === clean)
}
