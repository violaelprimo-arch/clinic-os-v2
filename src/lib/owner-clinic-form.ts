import {
  clinicFeaturePatch, clinicFeatureValues, planClinicPatch, planFeatureValues, OWNER_FEATURES,
} from './feature-registry'
import { normalizeBookingPageConfig, type BookingPageConfig } from './booking-page-config'
import { DEFAULT_TV_CONFIG, mergeTvConfig, type TvConfig } from './tv-config'
import { readClinicPhoneEntries, type ClinicPhoneEntry } from './clinic-phones'
import { normalizeInternalServices, type InternalServiceDef } from './appointment-billing'
import { normalizePatientPrivacySettings, type PatientPrivacySettings } from './clinic-erp'

/**
 * The owner's clinic editor as plain data: a clinic document becomes a form,
 * and the form becomes the fields to write. Saving writes only what the owner
 * changed, so it never undoes a change the doctor made in the meantime.
 */
export const EDITOR_WEEK = [
  { id: 'saturday', day: 'السبت', en: 'Saturday' },
  { id: 'sunday', day: 'الأحد', en: 'Sunday' },
  { id: 'monday', day: 'الاثنين', en: 'Monday' },
  { id: 'tuesday', day: 'الثلاثاء', en: 'Tuesday' },
  { id: 'wednesday', day: 'الأربعاء', en: 'Wednesday' },
  { id: 'thursday', day: 'الخميس', en: 'Thursday' },
  { id: 'friday', day: 'الجمعة', en: 'Friday' },
] as const

type Doc = Record<string, any>
export type ScheduleDay = { id: string; day: string; isOpen: boolean; start: string; end: string } & Doc
export type ServiceRow = { id: string; name: string; price: number } & Doc
export type QueueRule = { serviceId: string; serviceName?: string; quota: number }

export interface ClinicForm {
  clinicName: string
  doctorName: string
  doctorTitle: string
  specialty: string
  certificationTitle: string
  certificationEntity: string
  heroSubtitle: string
  experienceYears: number
  doctorRating: string
  heroImage: string
  slug: string
  doctorPhone: string
  phones: ClinicPhoneEntry[]
  clinicAddress: string
  mapsLink: string
  doctorEmail: string
  doctorUsername: string
  doctorPassword: string
  assistantEmail: string
  assistantUsername: string
  assistantPassword: string
  weeklySchedule: ScheduleDay[]
  averageVisitTime: number
  maxDailyBookings: number
  bookingAvailability: 'all_days' | 'today_only'
  queuePattern: QueueRule[]
  services: ServiceRow[]
  internalServices: InternalServiceDef[]
  showPrices: boolean
  isCashEnabled: boolean
  isWalletEnabled: boolean
  walletNumber: string
  isInstapayEnabled: boolean
  instapayHandle: string
  onlinePaymentEnabled: boolean
  packageName: string
  activationDate: string
  expirationDate: string
  isActive: boolean
  isPaid: boolean
  ownerMessage: string
  features: Record<string, boolean>
  maxBranches: number
  branchCreationAllowed: boolean
  aiResponsesLimit: number
  aiApiKey: string
  assistantPermissions: string[]
  patientPrivacy: PatientPrivacySettings
  allowPatientMedicalView: boolean
  patientCodeType: 'qr' | 'barcode'
  logoUrl: string
  thermalMonoLogoUrl: string
  primaryColor: string
  secondaryColor: string
  slogan: string
  receiptHeaderNote: string
  receiptFooterNote: string
  reportHeaderNote: string
  prescriptionTemplateUrl: string
  bookingPageConfig: BookingPageConfig
  tvSettings: TvConfig
}

const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : v === undefined || v === null ? fallback : String(v))
const num = (v: unknown, fallback: number) => (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : fallback)

export function defaultWeek(): ScheduleDay[] {
  return EDITOR_WEEK.map(({ id, day }) => ({ id, day, isOpen: id !== 'friday', start: '09:00', end: '22:00' }))
}

/** The clinic's saved week; saved rows keep every extra field (day services). */
function readWeek(raw: unknown): ScheduleDay[] {
  if (!Array.isArray(raw) || raw.length === 0) return defaultWeek()
  return raw.map((d: any) => ({ ...d, id: str(d?.id), day: str(d?.day), isOpen: d?.isOpen !== false, start: str(d?.start, '09:00'), end: str(d?.end, '22:00') }))
}

export const planPrice = (plan: Doc | null | undefined, packageName = '') =>
  Number(plan?.price) || (packageName.includes('ماس') ? 1800 : packageName.includes('احتراف') ? 950 : 450)

export function clinicToForm(c: Doc, today: string): ClinicForm {
  return {
    clinicName: str(c.clinicName),
    doctorName: str(c.doctorName),
    doctorTitle: str(c.doctorTitle, 'د.'),
    specialty: str(c.specialty),
    certificationTitle: str(c.certificationTitle),
    certificationEntity: str(c.certificationEntity),
    heroSubtitle: str(c.heroSubtitle),
    experienceYears: num(c.experienceYears, 10),
    doctorRating: str(c.doctorRating, '4.9'),
    heroImage: str(c.heroImage),
    slug: str(c.slug),
    doctorPhone: str(c.doctorPhone),
    phones: readClinicPhoneEntries(c).length ? readClinicPhoneEntries(c) : [{ phone: '', note: '' }],
    clinicAddress: str(c.clinicAddress || c.address),
    mapsLink: str(c.mapsLink),
    doctorEmail: str(c.doctorEmail),
    doctorUsername: str(c.doctorUsername),
    doctorPassword: '',
    assistantEmail: str(c.assistantEmail),
    assistantUsername: str(c.assistantUsername),
    assistantPassword: '',
    weeklySchedule: readWeek(c.weeklySchedule),
    averageVisitTime: num(c.averageVisitTime, 15),
    maxDailyBookings: num(c.maxDailyBookings, 0),
    bookingAvailability: c.bookingAvailability === 'today_only' || (!c.bookingAvailability && c.allowFutureBookings === false) ? 'today_only' : 'all_days',
    queuePattern: Array.isArray(c.queuePattern) ? c.queuePattern : [],
    services: Array.isArray(c.services) ? c.services : [],
    internalServices: normalizeInternalServices(c.internalServices),
    showPrices: c.hidePrices !== true && c.showPrices !== false,
    isCashEnabled: c.isCashEnabled !== false,
    isWalletEnabled: c.isWalletEnabled === true,
    walletNumber: str(c.walletNumber),
    isInstapayEnabled: c.isInstapayEnabled === true,
    instapayHandle: str(c.instapayHandle),
    onlinePaymentEnabled: c.onlinePaymentEnabled === true,
    packageName: str(c.packageName, 'الباقة الأساسية'),
    activationDate: str(c.activationDate) || today,
    expirationDate: str(c.expirationDate),
    isActive: c.isActive !== false,
    isPaid: c.paidAmount !== undefined && c.paidAmount !== null ? Number(c.paidAmount) >= (Number(c.packagePrice) || 450) : c.isPaid !== false,
    ownerMessage: str(c.ownerMessage),
    features: clinicFeatureValues(c),
    maxBranches: num(c.maxBranches, 3),
    branchCreationAllowed: c.branchCreationAllowed !== false,
    aiResponsesLimit: num(c.aiResponsesLimit, 100),
    aiApiKey: str(c.aiApiKey),
    assistantPermissions: Array.isArray(c.assistantPermissions) ? c.assistantPermissions.map(String) : ['appointments'],
    patientPrivacy: normalizePatientPrivacySettings(c.patientPrivacy),
    allowPatientMedicalView: c.allowPatientMedicalView === true,
    patientCodeType: c.patientCodeType === 'barcode' ? 'barcode' : 'qr',
    logoUrl: str(c.logoUrl),
    thermalMonoLogoUrl: str(c.thermalMonoLogoUrl),
    primaryColor: str(c.primaryColor, '#087CF4') || '#087CF4',
    secondaryColor: str(c.secondaryColor, '#02CFF3') || '#02CFF3',
    slogan: str(c.slogan),
    receiptHeaderNote: str(c.receiptHeaderNote),
    receiptFooterNote: str(c.receiptFooterNote),
    reportHeaderNote: str(c.reportHeaderNote),
    prescriptionTemplateUrl: str(c.prescriptionTemplateUrl),
    bookingPageConfig: normalizeBookingPageConfig(c.bookingPageConfig),
    tvSettings: mergeTvConfig(DEFAULT_TV_CONFIG, c.tvSettings || c.tvConfig),
  }
}

/** Choosing a plan sets its features and limits; the owner may still change them. */
export function applyPlanToForm(form: ClinicForm, plan: Doc): ClinicForm {
  return {
    ...form,
    packageName: str(plan.name),
    features: { ...form.features, ...planFeatureValues(plan) },
    maxBranches: Math.max(1, num(plan.maxBranches, 1)),
    aiResponsesLimit: num(plan.aiResponsesLimit, 100),
  }
}

/** Form fields that map one-to-one, with the clinic fields each one writes. */
const WRITERS: { [K in keyof ClinicForm]?: (form: ClinicForm) => Doc } = {
  clinicName: (f) => ({ clinicName: f.clinicName.trim() }),
  doctorName: (f) => ({ doctorName: f.doctorName.trim() }),
  doctorTitle: (f) => ({ doctorTitle: f.doctorTitle }),
  specialty: (f) => ({ specialty: f.specialty }),
  certificationTitle: (f) => ({ certificationTitle: f.certificationTitle }),
  certificationEntity: (f) => ({ certificationEntity: f.certificationEntity }),
  heroSubtitle: (f) => ({ heroSubtitle: f.heroSubtitle }),
  experienceYears: (f) => ({ experienceYears: f.experienceYears }),
  doctorRating: (f) => ({ doctorRating: f.doctorRating }),
  heroImage: (f) => ({ heroImage: f.heroImage }),
  doctorPhone: (f) => ({ doctorPhone: f.doctorPhone }),
  phones: (f) => {
    const entries = f.phones.map((p) => ({ phone: p.phone.trim(), note: p.note.trim() })).filter((p) => p.phone)
    return { clinicPhoneEntries: entries, clinicPhones: entries.map((p) => p.phone), clinicPhone: entries[0]?.phone || '' }
  },
  clinicAddress: (f) => ({ clinicAddress: f.clinicAddress, address: f.clinicAddress }),
  mapsLink: (f) => ({ mapsLink: f.mapsLink.trim() }),
  doctorEmail: (f) => ({ doctorEmail: f.doctorEmail.trim().toLowerCase() }),
  doctorUsername: (f) => ({ doctorUsername: f.doctorUsername.trim().toLowerCase() }),
  assistantEmail: (f) => ({ assistantEmail: f.assistantEmail.trim().toLowerCase() }),
  assistantUsername: (f) => ({ assistantUsername: f.assistantUsername.trim().toLowerCase() }),
  weeklySchedule: (f) => ({ weeklySchedule: f.weeklySchedule }),
  averageVisitTime: (f) => ({ averageVisitTime: Math.max(1, f.averageVisitTime || 15) }),
  maxDailyBookings: (f) => ({ maxDailyBookings: Math.max(0, f.maxDailyBookings || 0) }),
  bookingAvailability: (f) => ({ bookingAvailability: f.bookingAvailability, allowFutureBookings: f.bookingAvailability !== 'today_only' }),
  queuePattern: (f) => ({ queuePattern: f.queuePattern.map((r) => ({ serviceId: String(r.serviceId), serviceName: r.serviceName || '', quota: Math.max(0, Number(r.quota) || 0) })) }),
  services: (f) => ({ services: f.services.filter((s) => s.name.trim()).map((s) => ({ ...s, name: s.name.trim(), price: Math.max(0, Number(s.price) || 0) })) }),
  internalServices: (f) => ({ internalServices: normalizeInternalServices(f.internalServices).map((s) => Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined))) }),
  showPrices: (f) => ({ showPrices: f.showPrices, hidePrices: !f.showPrices }),
  isCashEnabled: (f) => ({ isCashEnabled: f.isCashEnabled }),
  isWalletEnabled: (f) => ({ isWalletEnabled: f.isWalletEnabled }),
  walletNumber: (f) => ({ walletNumber: f.walletNumber.trim() }),
  isInstapayEnabled: (f) => ({ isInstapayEnabled: f.isInstapayEnabled }),
  instapayHandle: (f) => ({ instapayHandle: f.instapayHandle.trim() }),
  onlinePaymentEnabled: (f) => ({ onlinePaymentEnabled: f.onlinePaymentEnabled }),
  activationDate: (f) => ({ activationDate: f.activationDate }),
  expirationDate: (f) => ({ expirationDate: f.expirationDate }),
  isActive: (f) => ({ isActive: f.isActive }),
  ownerMessage: (f) => ({ ownerMessage: f.ownerMessage }),
  branchCreationAllowed: (f) => ({ branchCreationAllowed: f.branchCreationAllowed }),
  aiResponsesLimit: (f) => ({ aiResponsesLimit: Math.max(0, f.aiResponsesLimit || 0) }),
  aiApiKey: (f) => ({ aiApiKey: f.aiApiKey }),
  assistantPermissions: (f) => ({ assistantPermissions: f.assistantPermissions }),
  patientPrivacy: (f) => ({ patientPrivacy: f.patientPrivacy }),
  allowPatientMedicalView: (f) => ({ allowPatientMedicalView: f.allowPatientMedicalView }),
  patientCodeType: (f) => ({ patientCodeType: f.patientCodeType }),
  logoUrl: (f) => ({ logoUrl: f.logoUrl }),
  thermalMonoLogoUrl: (f) => ({ thermalMonoLogoUrl: f.thermalMonoLogoUrl }),
  primaryColor: (f) => ({ primaryColor: f.primaryColor }),
  secondaryColor: (f) => ({ secondaryColor: f.secondaryColor }),
  slogan: (f) => ({ slogan: f.slogan }),
  receiptHeaderNote: (f) => ({ receiptHeaderNote: f.receiptHeaderNote }),
  receiptFooterNote: (f) => ({ receiptFooterNote: f.receiptFooterNote }),
  reportHeaderNote: (f) => ({ reportHeaderNote: f.reportHeaderNote }),
  prescriptionTemplateUrl: (f) => ({ prescriptionTemplateUrl: f.prescriptionTemplateUrl }),
  bookingPageConfig: (f) => ({ bookingPageConfig: normalizeBookingPageConfig(f.bookingPageConfig) }),
  tvSettings: (f) => ({ tvSettings: f.tvSettings }),
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export function isFormDirty(form: ClinicForm, initial: ClinicForm) {
  return !same(form, initial)
}

/**
 * Fields to write for this form. `clinic` is the document being edited, or
 * null for a new clinic (then every field is written).
 */
export function formToClinicPatch(form: ClinicForm, clinic: Doc | null, initial: ClinicForm, plan: Doc | null): Doc {
  const out: Doc = {}
  const changed = (key: keyof ClinicForm) => !clinic || !same(form[key], initial[key])

  for (const key of Object.keys(WRITERS) as (keyof ClinicForm)[]) {
    if (changed(key)) Object.assign(out, WRITERS[key]!(form))
  }
  if (!clinic) {
    // A new clinic starts without fake "saved" values for what was left empty.
    if (form.services.length === 0) delete out.services
    if (form.queuePattern.length === 0) delete out.queuePattern
    if (!form.receiptFooterNote) delete out.receiptFooterNote
  }

  const planChanged = !clinic || form.packageName !== initial.packageName
  if (planChanged) {
    const keep = plan ? choicesAgainst(form.features, planFeatureValues(plan)) : form.features
    const base = clinic || {}
    Object.assign(out, planClinicPatch(base, plan || {}, keep))
    // Settings-page and platform-only switches are not part of a plan.
    const own = choicesAgainst(form.features, clinicFeatureValues({ ...base, ...out }))
    if (Object.keys(own).length) Object.assign(out, clinicFeaturePatch({ ...base, ...out }, own))
    out.packageName = form.packageName
    out.packagePrice = planPrice(plan, form.packageName)
  } else if (!same(form.features, initial.features)) {
    Object.assign(out, clinicFeaturePatch(clinic, choicesAgainst(form.features, initial.features)))
  }

  if (planChanged || changed('maxBranches') || form.features.branches !== initial.features.branches) {
    out.maxBranches = form.features.branches === false ? 1 : Math.max(1, form.maxBranches || 1)
    out.packagePermissions = { ...(out.packagePermissions || clinic?.packagePermissions || {}), maxBranches: out.maxBranches }
  }
  if (changed('isPaid') || (planChanged && form.isPaid)) {
    const price = out.packagePrice ?? (Number(clinic?.packagePrice) || planPrice(plan, form.packageName))
    Object.assign(out, { isPaid: form.isPaid, paidAmount: form.isPaid ? price : 0, paymentStatus: form.isPaid ? 'paid' : 'unpaid' })
  }
  return out
}

function choicesAgainst(values: Record<string, boolean>, base: Record<string, boolean>) {
  return Object.fromEntries(OWNER_FEATURES
    .filter((x) => typeof values[x.id] === 'boolean' && typeof base[x.id] === 'boolean' && values[x.id] !== base[x.id])
    .map((x) => [x.id, values[x.id]]))
}

