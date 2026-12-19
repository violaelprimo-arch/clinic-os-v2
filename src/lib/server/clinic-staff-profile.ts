import 'server-only'

const STAFF_VIEW_FIELDS = [
  'slug', 'clinicName', 'name', 'doctorName', 'doctorTitle', 'specialty',
  'doctorPhone', 'clinicPhone', 'clinicPhones', 'clinicAddress', 'address',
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
  'aiResponsesLimit', 'aiResponsesCount', 'aiKnowledge', 'tvConfig',
  'allowPatientMedicalView', 'residentialAreas', 'textColor', 'doctorImage',
  'expensesEnabled', 'inventoryEnabled', 'purchasesEnabled', 'labEnabled',
  'labBookingEnabled', 'dualTvEnabled', 'patientPrivacyControlsEnabled',
  'showPatientCodeInBooking', 'patientPrivacy',
  'allowExpenses', 'allowInventory', 'allowPurchases', 'allowLab',
  'allowLabBooking', 'allowDualTv', 'allowPatientPrivacyControls',
  'patientCodeType', 'labPermissions', 'labWhatsappTemplate',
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
): Record<string, unknown> {
  return {
    ...pickStaffFields(clinic),
    id: clinicId,
    hasAiApiKey: Boolean(clinic.aiApiKey),
    staffRole: role,
    staffBranchId: branchId ? String(branchId) : '',
  }
}
