import { clinicOverride, featureChain, getOwnerFeature, isHiddenOnPlatform } from './feature-registry'

/** Features with their own rules below (plans, older fields). */
export type CoreFeatureKey =
  | 'finance'
  | 'expenses'
  | 'inventory'
  | 'purchases'
  | 'lab'
  | 'labBooking'
  | 'dualTvScreen'
  | 'patientPrivacyControls'
  | 'showPatientCodeInBooking'
  | 'drugs'
  | 'prescriptions'
  | 'customTemplate'
  | 'branding'
  | 'patientAlerts'
  | 'ai'
  | 'branches'
  | 'onlineBooking'
  | 'tvScreen'
  | 'analytics'

/** Every id in the owner's feature registry may be checked. */
export type FeatureKey = CoreFeatureKey | (string & {})

/**
 * Server-safe feature flag evaluator (no 'use client', no React/DOM dependencies).
 * Supports both canonical `*Enabled` keys and legacy/package `allow*` keys so
 * Owner toggles, public booking, TV, staff portal, and API routes always agree.
 */
export function isClinicFeatureEnabled(
  clinic: any,
  feature: FeatureKey,
  clinicPackage?: any
): boolean {
  if (!clinic) return false

  // 0. The owner's switches win over the plan and the older fields: hidden for
  // every clinic first, then this clinic's own choice, for the feature and
  // for whatever it belongs to (hiding the lab hides lab booking).
  if (isHiddenOnPlatform(clinic, feature)) return false
  const [, ...ancestors] = featureChain(feature)
  if (ancestors.some((id) => clinicOverride(clinic, id) === false)) return false
  const own = clinicOverride(clinic, feature)
  if (own === false) return false
  const meta = getOwnerFeature(feature)
  if (meta?.ownChoiceOnly) return meta.defaultOn && ancestors.every((id) => isClinicFeatureEnabled(clinic, id, clinicPackage))

  // 1. Direct Owner Hard Locks
  if (feature === 'ai' && clinic.aiLockedByOwner === true) {
    return false
  }
  if (feature === 'tvScreen' && (clinic.tvLockedByOwner === true || clinic.allowTvScreen === false)) {
    return false
  }

  // Direct tab visibility lock via hiddenTabs
  // ("finance" there means the reports page only, see financeReports).
  if (feature !== 'finance' && Array.isArray(clinic.hiddenTabs) && clinic.hiddenTabs.includes(feature)) {
    return false
  }
  if (Array.isArray(clinic.hiddenTabs) && meta?.tabs?.some((tab) => clinic.hiddenTabs.includes(tab))) {
    return false
  }
  if (own === true) {
    return ancestors.every((id) => isClinicFeatureEnabled(clinic, id, clinicPackage))
  }

  // 2. Identify active package
  const pkg = clinicPackage || clinic.activePackage || clinic.packageData || null
  const perms = pkg || clinic.packagePermissions || null

  // 3. Strict Package-Level Disabling
  const planFlag = perms?.featureFlags?.[feature]
  // Off-by-default modules (lab, inventory) may be switched on per clinic, so
  // a plan that leaves them out does not lock them.
  if (planFlag === false && meta?.defaultOn) return false
  if (meta && !meta.planKey) {
    return ancestors.every((id) => isClinicFeatureEnabled(clinic, id, clinicPackage))
  }
  if (perms) {
    switch (feature) {
      case 'ai':
        if (perms.allowAi === false) return false
        break
      case 'branches':
        if (perms.allowBranches === false || (perms.maxBranches !== undefined && Number(perms.maxBranches) <= 1)) return false
        break
      case 'finance':
        if (perms.allowFinance === false) return false
        break
      case 'drugs':
        if (perms.allowDrugs === false) return false
        break
      case 'prescriptions':
        if (perms.allowPrescriptions === false) return false
        break
      case 'customTemplate':
        if (perms.allowCustomTemplate === false) return false
        break
      case 'branding':
        if (perms.allowBranding === false) return false
        break
      case 'patientAlerts':
        if (perms.allowPatientAlerts === false) return false
        break
      case 'onlineBooking':
        if (perms.allowOnlineBooking === false) return false
        break
      case 'tvScreen':
        if (perms.allowTvScreen === false) return false
        break
      case 'analytics':
        if (perms.allowAnalytics === false) return false
        break
    }
  }

  // 4. Direct explicit clinic overrides (and unified ERP keys)
  const hasLab =
    clinic.labEnabled === true ||
    clinic.allowLab === true ||
    perms?.allowLab === true
  const hasInventory =
    clinic.inventoryEnabled === true ||
    clinic.allowInventory === true ||
    perms?.allowInventory === true
  const hasPurchases =
    clinic.purchasesEnabled === true ||
    clinic.allowPurchases === true ||
    perms?.allowPurchases === true

  switch (feature) {
    case 'finance':
      if (clinic.allowFinance === false) return false
      break
    case 'drugs':
      if (clinic.allowDrugs === false) return false
      break
    case 'prescriptions':
      if (clinic.allowPrescriptions === false) return false
      break
    case 'customTemplate':
      if (clinic.allowCustomTemplate === false) return false
      break
    case 'branding':
      if (clinic.allowDoctorEditBranding === false) return false
      break
    case 'patientAlerts':
      if (clinic.allowPatientAlerts === false) return false
      break
    case 'ai':
      if (clinic.aiEnabled === false) return false
      break
    case 'branches':
      if (clinic.branchesEnabled === false) return false
      break
    case 'onlineBooking':
      if (clinic.allowOnlineBooking === false) return false
      break
    case 'tvScreen':
      if (clinic.allowTvScreen === false || clinic.tvLockedByOwner === true) return false
      break
    case 'analytics':
      if (clinic.allowAnalytics === false) return false
      break
    case 'expenses':
      if (
        clinic.expensesEnabled === false ||
        clinic.allowExpenses === false ||
        perms?.allowExpenses === false ||
        clinic.allowFinance === false
      ) {
        return false
      }
      return true
    case 'inventory':
      return hasInventory
    case 'purchases':
      return hasPurchases || hasInventory
    case 'lab':
      return hasLab
    case 'labBooking':
      return (
        hasLab &&
        (clinic.labBookingEnabled === true ||
          clinic.allowLabBooking === true ||
          perms?.allowLabBooking === true)
      )
    case 'dualTvScreen':
      return (
        hasLab &&
        clinic.allowTvScreen !== false &&
        clinic.tvLockedByOwner !== true &&
        (clinic.dualTvEnabled === true ||
          clinic.allowDualTv === true ||
          perms?.allowDualTv === true)
      )
    case 'patientPrivacyControls':
      return (
        clinic.patientPrivacyControlsEnabled !== false &&
        clinic.allowPatientPrivacyControls !== false &&
        perms?.allowPatientPrivacyControls !== false
      )
    case 'showPatientCodeInBooking':
      return (
        clinic.showPatientCodeInBooking !== false &&
        perms?.showPatientCodeInBooking !== false
      )
  }

  // 5. If package explicitly enables it, return true
  if (perms) {
    switch (feature) {
      case 'finance':
        if (perms.allowFinance === true) return true
        break
      case 'drugs':
        if (perms.allowDrugs === true) return true
        break
      case 'prescriptions':
        if (perms.allowPrescriptions === true) return true
        break
      case 'customTemplate':
        if (perms.allowCustomTemplate === true) return true
        break
      case 'branding':
        if (perms.allowBranding === true) return true
        break
      case 'patientAlerts':
        if (perms.allowPatientAlerts === true) return true
        break
      case 'ai':
        if (perms.allowAi === true) return true
        break
      case 'branches':
        if (perms.allowBranches === true && Number(perms.maxBranches || 2) > 1) return true
        break
      case 'onlineBooking':
        if (perms.allowOnlineBooking === true) return true
        break
      case 'tvScreen':
        if (perms.allowTvScreen === true) return true
        break
      case 'analytics':
        if (perms.allowAnalytics === true) return true
        break
    }
  }

  // 6. Direct clinic positive overrides
  switch (feature) {
    case 'finance':
      if (clinic.allowFinance !== undefined) return Boolean(clinic.allowFinance)
      break
    case 'drugs':
      if (clinic.allowDrugs !== undefined) return Boolean(clinic.allowDrugs)
      break
    case 'prescriptions':
      if (clinic.allowPrescriptions !== undefined) return Boolean(clinic.allowPrescriptions)
      break
    case 'analytics':
      if (clinic.allowAnalytics !== undefined) return Boolean(clinic.allowAnalytics)
      break
    case 'customTemplate':
      if (clinic.allowCustomTemplate !== undefined) return Boolean(clinic.allowCustomTemplate)
      break
    case 'branding':
      if (clinic.allowDoctorEditBranding !== undefined) return Boolean(clinic.allowDoctorEditBranding)
      break
    case 'patientAlerts':
      if (clinic.allowPatientAlerts !== undefined) return Boolean(clinic.allowPatientAlerts)
      break
    case 'ai':
      if (clinic.aiEnabled !== undefined) return Boolean(clinic.aiEnabled)
      break
    case 'branches':
      if (clinic.branchesEnabled !== undefined) return Boolean(clinic.branchesEnabled)
      break
    case 'onlineBooking':
      if (clinic.allowOnlineBooking !== undefined) return Boolean(clinic.allowOnlineBooking)
      break
    case 'tvScreen':
      if (clinic.allowTvScreen !== undefined) return Boolean(clinic.allowTvScreen) && !clinic.tvLockedByOwner
      break
  }

  // 7. Fallback defaults based on package tier name if no package document exists
  const pkgName = String(clinic.packageName || '').toLowerCase()
  const isBasic = pkgName.includes('أساس') || pkgName.includes('basic')

  if (isBasic) {
    if (feature === 'customTemplate') return false
    if (feature === 'branches') return false
    if (feature === 'finance') return false
    if (feature === 'patientAlerts') return false
    if (feature === 'ai') return false
  }

  return true
}
