import {
  clinicFeaturePatch, clinicFeatureValues, planClinicPatch, planFeatureValues, OWNER_FEATURES,
} from './feature-registry'
import { normalizeBookingPageConfig, type BookingPageConfig } from './booking-page-config'
import { DEFAULT_TV_CONFIG, mergeTvConfig, type TvConfig } from './tv-config'
import { readClinicPhoneEntries, type ClinicPhoneEntry } from './clinic-phones'
import { normalizePatientPrivacySettings } from './clinic-erp'
import { normalizeLabSettings, type LabSettings } from './lab-settings'
import { CLINIC_TEXT_DEFAULTS, NEW_CLINIC_SETTINGS } from './clinic-registration'
import { DEFAULT_WEEKLY_SCHEDULE, formatWeeklyScheduleSummary } from './branchService'

/**
 * The owner's clinic editor as plain data: a clinic document becomes a form,
 * and the form becomes the fields to write. Saving writes only what the owner
 * changed, so it never undoes a change the doctor made in the meantime.
 *
 * What belongs to the doctor (services, assistants, payment numbers, capacity)
 * is not here, and working hours belong to the branches.
 */

type Doc = Record<string, any>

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
  labSettings: LabSettings
}

const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : v === undefined || v === null ? fallback : String(v))
const num = (v: unknown, fallback: number) => (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : fallback)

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
    labSettings: normalizeLabSettings(c.labSettings),
  }
}

/** Fills the texts that are still empty with the platform's standard ones. */
export function withDefaultTexts(form: ClinicForm): ClinicForm {
  const empty = Object.entries(CLINIC_TEXT_DEFAULTS).filter(([key]) => !String(form[key as keyof ClinicForm] || '').trim())
  return empty.length ? { ...form, ...Object.fromEntries(empty) } : form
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
  activationDate: (f) => ({ activationDate: f.activationDate }),
  expirationDate: (f) => ({ expirationDate: f.expirationDate }),
  isActive: (f) => ({ isActive: f.isActive }),
  ownerMessage: (f) => ({ ownerMessage: f.ownerMessage }),
  branchCreationAllowed: (f) => ({ branchCreationAllowed: f.branchCreationAllowed }),
  aiResponsesLimit: (f) => ({ aiResponsesLimit: Math.max(0, f.aiResponsesLimit || 0) }),
  aiApiKey: (f) => ({ aiApiKey: f.aiApiKey }),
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
  labSettings: (f) => ({ labSettings: normalizeLabSettings(f.labSettings) }),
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
    Object.assign(out, NEW_CLINIC_SETTINGS, {
      patientPrivacy: normalizePatientPrivacySettings(undefined),
      weeklySchedule: DEFAULT_WEEKLY_SCHEDULE,
      workingHours: formatWeeklyScheduleSummary(DEFAULT_WEEKLY_SCHEDULE, true),
    })
  }

  const planChanged = !clinic || form.packageName !== initial.packageName
  if (planChanged) {
    const keep = plan ? choicesAgainst(form.features, planFeatureValues(plan)) : form.features
    const base = clinic || {}
    Object.assign(out, planClinicPatch(base, plan || {}, keep))
    // Platform-only switches are not part of a plan.
    const own = choicesAgainst(form.features, clinicFeatureValues({ ...base, ...out }))
    if (Object.keys(own).length) Object.assign(out, clinicFeaturePatch({ ...base, ...out }, own))
    out.packageName = form.packageName
    if (plan?.id) out.packageId = plan.id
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

