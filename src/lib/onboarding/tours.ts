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
  /** Path suffix after /clinic/{slug}/admin (page tours); `*` matches one segment. */
  path?: string
  /** Page tour that also starts by itself the first time the page opens. */
  auto?: boolean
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
      { id: 'main.help', selector: '[data-help-menu]' },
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
      { id: 'main.help', selector: '[data-help-menu]' },
    ],
  },
  {
    key: 'page-home',
    roles: ['doctor', 'assistant'],
    kind: 'page',
    path: '',
    steps: [
      { id: 'home.intro' },
      { id: 'home.day', selector: '[data-tour="home-day"]' },
      { id: 'home.stats', selector: '[data-tour="home-stats"]' },
      { id: 'home.live', selector: '[data-tour="home-live"]' },
      { id: 'home.queueTools', selector: '[data-tour="home-queue-tools"]' },
      { id: 'home.newBooking', selector: '[data-tour="new-booking"]' },
    ],
  },
  {
    key: 'page-rx',
    roles: ['doctor'],
    kind: 'page',
    path: '/doctor',
    auto: true,
    steps: [
      { id: 'doctor.intro' },
      { id: 'doctor.hero', selector: '[data-tour="dw-hero"]' },
      { id: 'doctor.workspace', selector: '[data-tour="dw-workspace"]' },
      { id: 'rx.drug', selector: '[data-tour="rx-drug"]' },
      { id: 'rx.actions', selector: '[data-tour="rx-actions"]' },
    ],
  },
  {
    key: 'page-prescriptions',
    roles: ['doctor', 'assistant'],
    kind: 'page',
    path: '/prescriptions',
    steps: [
      { id: 'prescriptions.intro' },
      { id: 'rx.drug', selector: '[data-tour="rx-drug"]' },
      { id: 'rx.actions', selector: '[data-tour="rx-actions"]' },
    ],
  },
  {
    key: 'page-patients',
    roles: ['doctor', 'assistant'],
    kind: 'page',
    path: '/patients',
    steps: [
      { id: 'patients.intro' },
      { id: 'patients.header', selector: '[data-tour="patients-header"]' },
      { id: 'patients.kpis', selector: '[data-tour="patients-kpis"]' },
      { id: 'patients.search', selector: '[data-tour="patients-search"]' },
      { id: 'patients.table', selector: '[data-tour="patients-table"]' },
    ],
  },
  {
    key: 'page-patient-file',
    roles: ['doctor', 'assistant'],
    kind: 'page',
    path: '/patients/*',
    steps: [
      { id: 'patientFile.intro' },
      { id: 'patientFile.header', selector: '[data-tour="pf-header"]' },
      { id: 'patientFile.safety', selector: '[data-tour="pf-safety"]' },
      { id: 'patientFile.tabs', selector: '[data-tour="pf-tabs"]' },
    ],
  },
  {
    key: 'page-drugs',
    roles: ['doctor', 'assistant'],
    kind: 'page',
    path: '/drugs',
    steps: [
      { id: 'drugs.intro' },
      { id: 'drugs.actions', selector: '[data-tour="drugs-actions"]' },
      { id: 'drugs.search', selector: '[data-tour="drugs-search"]' },
      { id: 'drugs.table', selector: '[data-tour="drugs-table"]' },
    ],
  },
  {
    key: 'page-lab',
    roles: ['doctor', 'assistant'],
    kind: 'page',
    path: '/lab',
    steps: [
      { id: 'lab.intro' },
      { id: 'lab.tabs', selector: '[data-tour="lab-tabs"]' },
    ],
  },
  {
    key: 'page-inventory',
    roles: ['doctor', 'assistant'],
    kind: 'page',
    path: '/inventory',
    steps: [
      { id: 'inventory.intro' },
      { id: 'inventory.book', selector: '[data-tour="inv-book"]' },
      { id: 'inventory.tabs', selector: '[data-tour="inv-tabs"]' },
    ],
  },
  {
    key: 'page-accounts',
    roles: ['doctor', 'assistant'],
    kind: 'page',
    path: '/accounts',
    steps: [
      { id: 'accounts.intro' },
      { id: 'accounts.tabs', selector: '[data-tour="acc-tabs"]' },
      { id: 'accounts.dates', selector: '[data-tour="acc-dates"]' },
      { id: 'accounts.kpis', selector: '[data-tour="acc-kpis"]' },
      { id: 'accounts.table', selector: '[data-tour="acc-table"]' },
    ],
  },
  {
    key: 'page-finance',
    roles: ['doctor', 'assistant'],
    kind: 'page',
    path: '/finance',
    steps: [
      { id: 'finance.intro' },
      { id: 'finance.filters', selector: '[data-tour="fin-filters"]' },
      { id: 'finance.tabs', selector: '[data-tour="fin-tabs"]' },
    ],
  },
  {
    key: 'page-analytics',
    roles: ['doctor', 'assistant'],
    kind: 'page',
    path: '/analytics',
    steps: [
      { id: 'analytics.intro' },
      { id: 'analytics.header', selector: '[data-tour="an-header"]' },
      { id: 'analytics.charts', selector: '[data-tour="an-charts"]' },
    ],
  },
  {
    key: 'page-ai',
    roles: ['doctor', 'assistant'],
    kind: 'page',
    path: '/ai-training',
    steps: [
      { id: 'ai.intro' },
      { id: 'ai.quota', selector: '[data-tour="ai-quota"]' },
      { id: 'ai.chat', selector: '[data-tour="ai-chat"]' },
    ],
  },
  {
    key: 'page-branches',
    roles: ['doctor', 'assistant'],
    kind: 'page',
    path: '/branches',
    steps: [
      { id: 'branches.intro' },
      { id: 'branches.header', selector: '[data-tour="br-header"]' },
      { id: 'branches.grid', selector: '[data-tour="br-grid"]' },
    ],
  },
  {
    key: 'page-whatsapp',
    roles: ['doctor', 'assistant'],
    kind: 'page',
    path: '/whatsapp',
    steps: [
      { id: 'whatsapp.intro' },
      { id: 'whatsapp.header', selector: '[data-tour="wa-header"]' },
      { id: 'whatsapp.types', selector: '[data-tour="wa-types"]' },
      { id: 'whatsapp.editor', selector: '[data-tour="wa-editor"]' },
      { id: 'whatsapp.jobs', selector: '[data-tour="wa-jobs"]' },
    ],
  },
  {
    key: 'page-referrals',
    roles: ['doctor'],
    kind: 'page',
    path: '/referrals',
    auto: true,
    steps: [
      { id: 'referrals.intro' },
      { id: 'referrals.counter', selector: '[data-tour="referrals-counter"]' },
      { id: 'referrals.slots', selector: '[data-tour="referrals-slots"]' },
      { id: 'referrals.ladder', selector: '[data-tour="referrals-ladder"]' },
    ],
  },
  {
    key: 'page-settings',
    roles: ['doctor', 'assistant'],
    kind: 'page',
    path: '/settings',
    auto: true,
    steps: [
      { id: 'settings.intro' },
      { id: 'settings.tab.profile', selector: '[data-tour="settings-tab-profile"]' },
      { id: 'settings.tab.branding', selector: '[data-tour="settings-tab-branding"]' },
      { id: 'settings.tab.booking_design', selector: '[data-tour="settings-tab-booking_design"]' },
      { id: 'settings.tab.queue', selector: '[data-tour="settings-tab-queue"]' },
      { id: 'settings.tab.tv', selector: '[data-tour="settings-tab-tv"]' },
      { id: 'settings.tab.services', selector: '[data-tour="settings-tab-services"]' },
      { id: 'settings.tab.payment', selector: '[data-tour="settings-tab-payment"]' },
      { id: 'settings.tab.staff', selector: '[data-tour="settings-tab-staff"]' },
      { id: 'settings.tab.print', selector: '[data-tour="settings-tab-print"]' },
      { id: 'settings.tab.ai', selector: '[data-tour="settings-tab-ai"]' },
      { id: 'settings.tab.security', selector: '[data-tour="settings-tab-security"]' },
      { id: 'settings.save', selector: '[data-tour="settings-save"]' },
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

function pathMatches(pattern: string, path: string) {
  const a = pattern.split('/')
  const b = path.split('/')
  return a.length === b.length && a.every((part, i) => part === '*' ? Boolean(b[i]) : part === b[i])
}

export function pageTourFor(role: TourRole, adminSubPath: string): TourDefinition | undefined {
  const clean = adminSubPath.split('?')[0].replace(/\/+$/, '')
  return TOURS.find((t) => t.kind === 'page' && t.roles.includes(role) && t.path !== undefined && pathMatches(t.path, clean))
}

/** Every step id used by any tour (each needs a title/body in the copy file). */
export function allTourStepIds(): string[] {
  return Array.from(new Set(TOURS.flatMap((t) => t.steps.map((s) => s.id))))
}
