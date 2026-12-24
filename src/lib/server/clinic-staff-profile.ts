import 'server-only'
import type { StaffAccess } from '@/lib/staff-permissions'
import { resolveStaffAccess } from '@/lib/staff-permissions'

const STAFF_VIEW_FIELDS = [
  'slug', 'clinicName', 'name', 'doctorName', 'doctorTitle', 'specialty',
  'doctorPhone', 'clinicPhone', 'clinicPhones', 'clinicPhoneEntries', 'clinicAddress', 'address',
  'mapsLink', 'latitude', 'longitude', 'primaryColor', 'secondaryColor',
  'logoUrl', 'thermalMonoLogoUrl', 'heroImage', 'heroTitle', 'heroSubtitle',
  'badge1Title', 'badge1Value', 'badge2Title', 'badge2Value',
  'certificationTitle', 'certificationEntity', 'doctorRating',
  'experienceYears', 'bookingPageConfig', 'bookingAvailability',
  'allowFutureBookings', 'weeklySchedule', 'workingHours', 'services', 'internalServices',
  'averageVisitTime', 'maxDailyBookings', 'queueNormal', 'queueConsult',
  'queueUrgent', 'queuePattern', 'assistantPermissions', 'isActive',
  'expirationDate', 'activationDate', 'packageName', 'packagePermissions',
  'branchesEnabled', 'maxBranches', 'branchCreationAllowed',
  'allowFinance', 'allowDrugs', 'allowPrescriptions', 'allowCustomTemplate',
  'allowDoctorEditBranding', 'allowOnlineBooking', 'allowTvScreen',
  'allowAnalytics', 'allowPatientAlerts', 'aiEnabled', 'aiLockedByOwner',
  'hiddenTabs', 'hiddenSections', 'isClinicOpen', 'showPrices', 'hidePrices',
  'isCashEnabled', 'isWalletEnabled', 'isInstapayEnabled',
  'onlinePaymentEnabled', 'walletNumber', 'instapayHandle',
  'favorite_drugs', 'favoriteDrugs', 'custom_drugs', 'prescriptionTemplateUrl',
  'slogan', 'receiptHeaderNote', 'receiptFooterNote', 'reportHeaderNote',
  'supportNumbers', 'branches', 'hiddenProtocolIds', 'doctorEmail',
  'aiResponsesLimit', 'aiResponsesCount', 'aiResponsesMonth', 'isTrial', 'aiKnowledge', 'tvConfig',
  'allowPatientMedicalView', 'residentialAreas', 'textColor', 'doctorImage',
  'expensesEnabled', 'inventoryEnabled', 'purchasesEnabled', 'labEnabled',
  'labBookingEnabled', 'dualTvEnabled', 'patientPrivacyControlsEnabled',
  'showPatientCodeInBooking', 'patientPrivacy',
  'allowExpenses', 'allowInventory', 'allowPurchases', 'allowLab',
  'allowLabBooking', 'allowDualTv', 'allowPatientPrivacyControls',
  'patientCodeType', 'labPermissions', 'labWhatsappTemplate', 'labSettings',
  'featureOverrides', 'platformHiddenFeatures',
] as const

export function pickStaffFields(clinic: Record<string, unknown>) {
  const safe: Record<string, unknown> = {}
  for (const key of STAFF_VIEW_FIELDS) {
    if (clinic[key] !== undefined) safe[key] = clinic[key]
  }
  return safe
}


/** A minimal, explicitly whitelisted clinic profile for authenticated tenant UI. */
export function toStaffClinicProfile(
  clinic: Record<string, unknown>,
  clinicId: string,
  role: string,
  branchId?: unknown,
  access?: StaffAccess,
): Record<string, unknown> {
  const effective = access || resolveStaffAccess(clinic as Record<string, any>, role)
  const profile: Record<string, unknown> = {
    ...pickStaffFields(clinic),
    id: clinicId,
    hasAiApiKey: Boolean(clinic.aiApiKey),
    staffRole: role,
    staffBranchId: branchId ? String(branchId) : '',
    canViewFinancials: effective.canViewFinancials,
  }
  if (role === 'assistant') {
    // Screens read these two fields; give them this account's own values so a
    // per-assistant grant or restriction applies everywhere without each
    // screen knowing which account is signed in.
    profile.assistantPermissions = effective.sections
    profile.patientPrivacy = effective.privacy
  }
  return profile
}
