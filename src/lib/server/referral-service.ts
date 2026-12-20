import 'server-only'
import {
  createDocument, listCollectionDocuments, queryAllDocumentsByField, queryDocuments,
  queryDocumentsByField, readDocument, runFirestoreTransaction, writeDocument,
} from './firebase-rest'
import { createServerNotification } from './clinic-notifications'
import { fetchBranchesForClinic } from './clinic-branches'
import { readReferralSettings } from './referral-store'
import type { ReferralSettings } from '@/lib/referrals/settings'
import { normalizeEgyptianMobile } from '@/lib/referrals/phone'
import {
  ACTIVE_INVITE_STATUSES, canNudge, canReplace, countRealPatients, effectiveStatus, isValidToken,
  meetsConfirmation, placeReward, refundRevokesConfirmation, rewardsDue, trialDayNumber,
  type ReferralRecord, type ReferralStatus, type RewardDue,
} from '@/lib/referrals/engine'
import { addDays, cairoDate, dayDiff, toCairoDay } from '@/lib/subscription-status'

/**
 * Referral program on the server. Every status change, confirmation and
 * reward happens here (never in the browser). Rewards use deterministic ids
 * inside a Firestore transaction, so a reward is granted exactly once even
 * when the payment hook, the doctor's page and the cron job race.
 */
export class ReferralError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message) }
}

/** Firestore REST rows are untyped; this module validates fields where it uses them. */
const readAny = async (path: string): Promise<any> => readDocument(path)
const txRead = async (tx: { readDoc: (p: string) => Promise<unknown> }, path: string): Promise<any> => tx.readDoc(path)

const nowIso = () => new Date().toISOString()
const today = () => cairoDate(new Date())

export async function logReferralEvent(event: {
  type: string; token?: string | null; clinic_id?: string | null; from?: string | null; to?: string | null
  actor?: string; details?: Record<string, unknown>
}) {
  await createDocument('referral_events', { ...event, at: nowIso() }).catch(() => null)
}

function asReferral(doc: Record<string, any>): ReferralRecord {
  return { ...doc, id: String(doc.id || doc.token), token: String(doc.token || doc.id) } as ReferralRecord
}

export async function readProfile(clinicId: string) {
  const p = await readAny(`referral_profiles/${clinicId}`).catch(() => null)
  return {
    current_cycle: Math.max(1, Number(p?.current_cycle) || 1),
    personal_note: typeof p?.personal_note === 'string' ? p.personal_note : '',
    founder: p?.founder === true,
    last_eval_at: typeof p?.last_eval_at === 'string' ? p.last_eval_at : '',
    inviter_ip_hash: typeof p?.inviter_ip_hash === 'string' ? p.inviter_ip_hash : '',
    inviter_device_id: typeof p?.inviter_device_id === 'string' ? p.inviter_device_id : '',
    inviter_seen_at: typeof p?.inviter_seen_at === 'string' ? p.inviter_seen_at : '',
  }
}

async function patchProfile(clinicId: string, data: Record<string, unknown>) {
  await writeDocument(`referral_profiles/${clinicId}`, { clinic_id: clinicId, ...data, updated_at: nowIso() }, true)
}

/** Every phone a clinic is known by (normalized). */
export function clinicPhones(clinic: Record<string, any> | null): string[] {
  if (!clinic) return []
  const raw = [clinic.doctorPhone, clinic.clinicPhone, clinic.phone, clinic.whatsappNumber, clinic.doctorWhatsapp]
  return [...new Set(raw.map((p) => normalizeEgyptianMobile(String(p || ''))).filter(Boolean) as string[])]
}

const slotId = (clinicId: string, cycle: number, slot: number) => `${clinicId}_c${cycle}_s${slot}`

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Inviter photo/name/specialty for the public invite page (public fields only). */
function publicInviter(clinic: Record<string, any> | null) {
  return {
    doctorName: String(clinic?.doctorName || ''),
    specialty: String(clinic?.specialty || ''),
    clinicName: String(clinic?.clinicName || ''),
    photoUrl: String(clinic?.doctorImage || clinic?.heroImage || clinic?.logoUrl || ''),
  }
}

// ---------------------------------------------------------------------------
// Doctor: referrals tab
// ---------------------------------------------------------------------------

export async function getDoctorReferralState(clinicId: string, clinic: Record<string, any>, origin: string) {
  const settings = await readReferralSettings()
  let profile = await readProfile(clinicId)
  // Re-check confirmations at most every 10 minutes when the doctor opens the tab.
  if (!profile.last_eval_at || Date.now() - Date.parse(profile.last_eval_at) > 10 * 60_000) {
    await evaluateInviter(clinicId).catch(() => null)
    profile = await readProfile(clinicId)
  }
  const [refsRaw, slotsRaw, rewardsRaw] = await Promise.all([
    queryDocumentsByField('referrals', 'inviter_clinic_id', clinicId, 500).catch(() => []),
    queryDocumentsByField('referral_slots', 'clinic_id', clinicId, 500).catch(() => []),
    queryDocumentsByField('rewards', 'clinic_id', clinicId, 300).catch(() => []),
  ])
  const refs = refsRaw.map(asReferral)
  const byToken = new Map(refs.map((r) => [r.token, r]))
  const now = new Date()
  const cycle = profile.current_cycle
  const slots = Array.from({ length: settings.slotsPerCycle }, (_, i) => {
    const no = i + 1
    const slot = slotsRaw.find((s: any) => Number(s.cycle_no) === cycle && Number(s.slot_no) === no) as any
    const ref = slot?.current_referral_id ? byToken.get(String(slot.current_referral_id)) : undefined
    const replacements = Number(slot?.replacements_count) || 0
    if (!ref || ref.status === 'revoked') {
      return { slotNo: no, replacementsUsed: replacements, referral: null }
    }
    const status = effectiveStatus(ref, settings, now)
    return {
      slotNo: no,
      replacementsUsed: replacements,
      referral: {
        token: ref.token,
        name: ref.invitee_name,
        phone: ref.invitee_phone,
        status,
        createdAt: ref.created_at,
        trialDay: status === 'trial' ? trialDayNumber(ref, now) : null,
        link: `${origin}/i/${ref.token}`,
        canReplace: canReplace(status, { replacements_count: replacements }, settings),
        canNudge: canNudge(ref, status, settings, now),
        flagged: ref.flagged_for_review === true && ref.review_status !== 'approved',
      },
    }
  })
  const countable = (r: ReferralRecord) => r.status === 'confirmed' && (!r.flagged_for_review || r.review_status === 'approved')
  const confirmedInCycle = refs.filter((r) => r.cycle_no === cycle && countable(r)).length
  return {
    enabled: settings.enabled,
    cycle,
    slotsPerCycle: settings.slotsPerCycle,
    confirmedInCycle,
    confirmedTotal: refs.filter(countable).length,
    founder: profile.founder,
    personalNote: profile.personal_note,
    inviteeTrialDays: settings.inviteeTrialDays,
    nudgeIntervalDays: settings.nudgeIntervalDays,
    maxReplacements: settings.maxReplacementsPerSlot,
    minRealPatients: settings.minRealPatients,
    ladder: [
      { tier: 1, confirmed: settings.tier1Confirmed, type: 'days', value: settings.tier1Days },
      { tier: 2, confirmed: settings.tier2Confirmed, type: 'plan_month', value: settings.tier2Days },
      { tier: 3, confirmed: settings.tier3Confirmed, type: 'vip_month', value: settings.tier3VipDays },
    ],
    slots,
    rewards: rewardsRaw
      .filter((r: any) => r.status !== 'revoked')
      .map((r: any) => ({ id: r.id, type: r.type, value: r.value, tier: r.tier, cycle: r.cycle_no,
        status: r.status, startsAt: r.starts_at || null, endsAt: r.ends_at || null, appliedAt: r.applied_at || null })),
    doctorName: String(clinic.doctorName || ''),
  }
}

export async function createInvite(input: {
  clinicId: string; clinic: Record<string, any>; slotNo: number; name: string; phone: string
  ipHash: string; deviceId: string
}) {
  const settings = await readReferralSettings()
  if (!settings.enabled) throw new ReferralError(403, 'REFERRALS_DISABLED', 'دعوات الزمالة مقفولة حاليًا.')
  const name = String(input.name || '').trim().replace(/\s+/g, ' ')
  if (name.length < 2 || name.length > 80) throw new ReferralError(400, 'INVALID_NAME', 'اكتب اسم الزميل (من حرفين لـ80 حرف).')
  const phone = normalizeEgyptianMobile(input.phone)
  if (!phone) throw new ReferralError(400, 'INVALID_PHONE', 'رقم الموبايل مش صحيح. اكتبه كده: 01012345678')
  const slotNo = Number(input.slotNo)
  if (!Number.isInteger(slotNo) || slotNo < 1 || slotNo > settings.slotsPerCycle) {
    throw new ReferralError(400, 'INVALID_SLOT', 'الخانة دي مش موجودة.')
  }
  if (clinicPhones(input.clinic).includes(phone)) {
    throw new ReferralError(400, 'SELF_INVITE', 'ده رقمك إنت، ادعُ زميل تاني.')
  }

  const mine = await queryDocumentsByField('referrals', 'inviter_clinic_id', input.clinicId, 500).catch(() => [])
  const dayAgo = Date.now() - 86_400_000
  if (mine.filter((r: any) => Date.parse(r.created_at) > dayAgo).length >= settings.maxInvitesPerDay) {
    throw new ReferralError(429, 'INVITE_RATE_LIMIT', 'وصلت للحد اليومي للدعوات، جرّب بكرة.')
  }

  const samePhone = await queryDocumentsByField('referrals', 'invitee_phone', phone, 50).catch(() => [])
  for (const other of samePhone.map(asReferral)) {
    const st = effectiveStatus(other, settings)
    if (!ACTIVE_INVITE_STATUSES.has(st)) continue
    if (other.inviter_clinic_id === input.clinicId) {
      throw new ReferralError(409, 'ALREADY_INVITED_BY_YOU', 'إنت باعت دعوة للزميل ده بالفعل.')
    }
    throw new ReferralError(409, 'ALREADY_INVITED', 'الزميل ده عنده دعوة بالفعل من دكتور تاني، شكرًا إنك فكرت فيه.')
  }

  const clinics = await queryDocuments('clinics').catch(() => [] as any[])
  if (clinics.some((c: any) => clinicPhones(c).includes(phone))) {
    throw new ReferralError(409, 'ALREADY_CUSTOMER', 'الرقم ده لعيادة مشتركة في يالا كلينك بالفعل.')
  }

  const profile = await readProfile(input.clinicId)
  const cycle = profile.current_cycle
  const sid = slotId(input.clinicId, cycle, slotNo)
  const token = randomToken()
  const created = nowIso()
  await runFirestoreTransaction(async (tx) => {
    const slot = await txRead(tx, `referral_slots/${sid}`)
    if (slot?.current_referral_id) {
      const current = await txRead(tx, `referrals/${slot.current_referral_id}`)
      if (current && current.status !== 'revoked') {
        throw new ReferralError(409, 'SLOT_TAKEN', 'الخانة دي فيها دعوة بالفعل.')
      }
    }
    tx.createOnlyDoc('referrals', token, {
      token, slot_id: sid, inviter_clinic_id: input.clinicId, cycle_no: cycle, slot_no: slotNo,
      invitee_name: name, invitee_phone: phone, status: 'sent',
      created_at: created, sent_at: created, opened_at: null, trial_started_at: null, trial_ends_on: null,
      paid_at: null, confirmed_at: null, revoked_at: null, last_nudge_at: null, nudge_count: 0,
      flagged_for_review: false, review_status: null, flag_reasons: [], invitee_clinic_id: null,
      inviter_ip_hash: input.ipHash, inviter_device_id: input.deviceId, updated_at: created,
    })
    tx.setDoc(`referral_slots/${sid}`, {
      clinic_id: input.clinicId, cycle_no: cycle, slot_no: slotNo,
      replacements_count: Number(slot?.replacements_count) || 0,
      current_referral_id: token,
      history: [...(Array.isArray(slot?.history) ? slot.history : []), token],
      updated_at: created,
    })
  })
  await patchProfile(input.clinicId, {
    inviter_ip_hash: input.ipHash, inviter_device_id: input.deviceId, inviter_seen_at: created,
    current_cycle: cycle,
  })
  await logReferralEvent({ type: 'created', token, clinic_id: input.clinicId, to: 'sent', actor: 'doctor' })
  return { token, phone, cycle, slotNo }
}

export async function nudgeInvite(clinicId: string, token: string) {
  const settings = await readReferralSettings()
  const ref = isValidToken(token) ? await readAny(`referrals/${token}`) : null
  if (!ref || ref.inviter_clinic_id !== clinicId) throw new ReferralError(404, 'NOT_FOUND', 'الدعوة مش موجودة.')
  const record = asReferral(ref)
  const status = effectiveStatus(record, settings)
  if (!canNudge(record, status, settings)) {
    throw new ReferralError(429, 'NUDGE_TOO_SOON', `تقدر تفكّره مرة كل ${settings.nudgeIntervalDays} أيام.`)
  }
  await writeDocument(`referrals/${token}`, {
    last_nudge_at: nowIso(), nudge_count: (Number(ref.nudge_count) || 0) + 1, updated_at: nowIso(),
  }, true)
  await logReferralEvent({ type: 'nudged', token, clinic_id: clinicId, actor: 'doctor' })
  return { phone: record.invitee_phone, name: record.invitee_name, inviteeTrialDays: settings.inviteeTrialDays }
}

export async function replaceInvite(clinicId: string, slotNo: number) {
  const settings = await readReferralSettings()
  const profile = await readProfile(clinicId)
  const sid = slotId(clinicId, profile.current_cycle, Number(slotNo))
  let revokedToken = ''
  await runFirestoreTransaction(async (tx) => {
    const slot = await txRead(tx, `referral_slots/${sid}`)
    if (!slot?.current_referral_id) throw new ReferralError(404, 'EMPTY_SLOT', 'الخانة دي فاضية.')
    const ref = await txRead(tx, `referrals/${slot.current_referral_id}`)
    if (!ref || ref.status === 'revoked') throw new ReferralError(404, 'EMPTY_SLOT', 'الخانة دي فاضية.')
    const status = effectiveStatus(asReferral(ref), settings)
    const replacements = Number(slot.replacements_count) || 0
    if (!canReplace(status, { replacements_count: replacements }, settings)) {
      throw new ReferralError(409, 'CANNOT_REPLACE', replacements >= settings.maxReplacementsPerSlot
        ? 'الخانة دي استنفدت عدد الاستبدالات.'
        : 'الاستبدال متاح بس للدعوة غير المتفاعلة أو اللي تجربتها خلصت.')
    }
    revokedToken = String(ref.token || ref.id)
    tx.setDoc(`referrals/${revokedToken}`, {
      status: 'revoked', revoked_at: nowIso(), revoked_reason: 'replaced', status_before_revoke: status, updated_at: nowIso(),
    }, true)
    tx.setDoc(`referral_slots/${sid}`, {
      current_referral_id: null, replacements_count: replacements + 1, updated_at: nowIso(),
    }, true)
  })
  await logReferralEvent({ type: 'replaced', token: revokedToken, clinic_id: clinicId, to: 'revoked', actor: 'doctor' })
}

export async function savePersonalNote(clinicId: string, note: string) {
  const clean = String(note || '').trim().replace(/\s+/g, ' ').slice(0, 200)
  await patchProfile(clinicId, { personal_note: clean })
  return clean
}

// ---------------------------------------------------------------------------
// Public invite page
// ---------------------------------------------------------------------------

export async function getPublicInvite(token: string, markOpened: boolean) {
  const settings = await readReferralSettings()
  const ref = isValidToken(token) ? await readAny(`referrals/${token}`).catch(() => null) : null
  if (!ref) return { valid: false as const, reason: 'not_found' as const }
  const inviter = await readAny(`clinics/${ref.inviter_clinic_id}`).catch(() => null)
  if (!settings.enabled || !inviter) return { valid: false as const, reason: 'closed' as const, inviter: publicInviter(inviter) }
  if (ref.status === 'revoked') return { valid: false as const, reason: 'closed' as const, inviter: publicInviter(inviter) }
  if (ref.status !== 'sent' && ref.status !== 'opened') return { valid: false as const, reason: 'used' as const, inviter: publicInviter(inviter) }
  if (markOpened && ref.status === 'sent') {
    await writeDocument(`referrals/${token}`, { status: 'opened', opened_at: nowIso(), updated_at: nowIso() }, true)
    await logReferralEvent({ type: 'opened', token, clinic_id: ref.inviter_clinic_id, from: 'sent', to: 'opened', actor: 'visitor' })
  }
  const profile = await readProfile(String(ref.inviter_clinic_id))
  return {
    valid: true as const,
    inviter: publicInviter(inviter),
    personalNote: profile.personal_note,
    inviteeName: String(ref.invitee_name || ''),
    trialDays: settings.inviteeTrialDays,
  }
}

/** Trial form submitted from /i/{token}: remember the token on the request. */
export async function referralFieldsForTrialRequest(token: unknown, ipHash: string, deviceId: string) {
  if (!isValidToken(token)) return {}
  const ref = await readAny(`referrals/${token}`).catch(() => null)
  if (!ref || (ref.status !== 'sent' && ref.status !== 'opened')) return {}
  await logReferralEvent({ type: 'signup_requested', token, clinic_id: ref.inviter_clinic_id, actor: 'visitor' })
  return { referralToken: token, referralIpHash: ipHash, referralDeviceId: deviceId }
}

// ---------------------------------------------------------------------------
// Owner creates the clinic from the request -> 14-day referral trial
// ---------------------------------------------------------------------------

export async function linkClinicFromTrialRequest(requestId: string, clinicId: string) {
  const settings = await readReferralSettings()
  const [req, clinic] = await Promise.all([
    readAny(`trial_requests/${requestId}`), readAny(`clinics/${clinicId}`),
  ])
  if (!req || !clinic) throw new ReferralError(404, 'NOT_FOUND', 'الطلب أو العيادة مش موجودين.')
  const token = req.referralToken
  if (!isValidToken(token)) return { linked: false, reason: 'no_referral' }
  if (clinic.referredBy?.token) return { linked: clinic.referredBy.token === token, reason: 'already_linked' }
  const ref = await readAny(`referrals/${token}`)
  if (!ref || (ref.status !== 'sent' && ref.status !== 'opened')) {
    await logReferralEvent({ type: 'link_refused', token, clinic_id: clinicId, details: { reason: 'invite_not_active' } })
    return { linked: false, reason: 'invite_not_active' }
  }
  const inviter = await readAny(`clinics/${ref.inviter_clinic_id}`)
  // Self-invite: same phone or same email as the inviter -> treated as a normal signup.
  const inviterPhones = clinicPhones(inviter)
  const newPhones = [...clinicPhones(clinic), normalizeEgyptianMobile(String(req.phone || ''))].filter(Boolean) as string[]
  const emails = (c: any) => [c?.doctorEmail, c?.email, c?.clinicEmail].map((e) => String(e || '').trim().toLowerCase()).filter(Boolean)
  const reqEmail = String(req.email || '').trim().toLowerCase()
  const sameEmail = [...emails(clinic), reqEmail].some((e) => e && emails(inviter).includes(e))
  if (ref.inviter_clinic_id === clinicId || newPhones.some((p) => inviterPhones.includes(p)) || sameEmail) {
    await logReferralEvent({ type: 'link_refused', token, clinic_id: clinicId, details: { reason: 'self_invite' } })
    return { linked: false, reason: 'self_invite' }
  }
  // Same IP/device as the inviter in a short window -> reward needs owner review.
  const profile = await readProfile(String(ref.inviter_clinic_id))
  const windowMs = settings.sameDeviceWindowDays * 86_400_000
  const recent = (iso: string) => Boolean(iso) && Date.now() - Date.parse(iso) <= windowMs
  const reasons: string[] = []
  if (req.referralIpHash && (req.referralIpHash === ref.inviter_ip_hash || (req.referralIpHash === profile.inviter_ip_hash && recent(profile.inviter_seen_at)))) reasons.push('same_ip')
  if (req.referralDeviceId && (req.referralDeviceId === ref.inviter_device_id || (req.referralDeviceId === profile.inviter_device_id && recent(profile.inviter_seen_at)))) reasons.push('same_device')
  const start = today()
  const trialEnds = addDays(start, settings.inviteeTrialDays - 1)
  await writeDocument(`referrals/${token}`, {
    status: 'trial', trial_started_at: nowIso(), trial_ends_on: trialEnds, invitee_clinic_id: clinicId,
    invitee_request_id: requestId, flagged_for_review: reasons.length > 0,
    review_status: reasons.length ? 'pending' : null, flag_reasons: reasons, updated_at: nowIso(),
  }, true)
  await writeDocument(`clinics/${clinicId}`, {
    isTrial: true, isPaid: false, paymentStatus: 'unpaid', paidAmount: 0,
    activationDate: start, expirationDate: trialEnds,
    referredBy: { token, inviterClinicId: ref.inviter_clinic_id, linkedAt: nowIso() },
    updatedAt: nowIso(),
  }, true)
  await logReferralEvent({ type: 'trial_started', token, clinic_id: clinicId, from: ref.status, to: 'trial', actor: 'owner', details: { reasons } })
  return { linked: true, trialEnds, flagged: reasons.length > 0 }
}

// ---------------------------------------------------------------------------
// Payments (owner) -> confirmation / refund
// ---------------------------------------------------------------------------

export async function onInviteePaymentChanged(clinicId: string, paid: boolean, at = new Date()) {
  const clinic = await readAny(`clinics/${clinicId}`).catch(() => null)
  const token = clinic?.referredBy?.token
  if (!isValidToken(token)) return
  const ref = await readAny(`referrals/${token}`)
  if (!ref) return
  if (paid) {
    if (!ref.paid_at && ref.status !== 'revoked') {
      await writeDocument(`referrals/${token}`, { paid_at: at.toISOString(), updated_at: nowIso() }, true)
      await logReferralEvent({ type: 'paid', token, clinic_id: clinicId, actor: 'owner' })
    }
  } else if (ref.paid_at) {
    const settings = await readReferralSettings()
    if (refundRevokesConfirmation(ref.paid_at, at, settings)) {
      const wasConfirmed = ref.status === 'confirmed'
      await writeDocument(`referrals/${token}`, {
        paid_at: null, confirmed_at: null, status: wasConfirmed ? 'trial' : ref.status, refunded_at: at.toISOString(), updated_at: nowIso(),
      }, true)
      await logReferralEvent({ type: 'refunded', token, clinic_id: clinicId, from: ref.status, to: wasConfirmed ? 'trial' : ref.status, actor: 'owner' })
      if (wasConfirmed) await revokeUnusedRewards(String(ref.inviter_clinic_id), Number(ref.cycle_no) || 1)
    }
  }
  await evaluateInviter(String(ref.inviter_clinic_id))
}

/**
 * After a refund drops a cycle below a ladder tier, rewards of that tier that
 * have not started yet are cancelled and their days taken off the end.
 */
async function revokeUnusedRewards(inviterId: string, cycle: number) {
  const settings = await readReferralSettings()
  const refs = (await queryDocumentsByField('referrals', 'inviter_clinic_id', inviterId, 500)).map(asReferral)
  const confirmed = refs.filter((r) => r.cycle_no === cycle && r.status === 'confirmed' &&
    (!r.flagged_for_review || r.review_status === 'approved')).length
  const rewards = await queryDocumentsByField('rewards', 'clinic_id', inviterId, 300)
  const day = today()
  const tierMet = (tier: number) => confirmed >= (tier === 1 ? settings.tier1Confirmed : tier === 2 ? settings.tier2Confirmed : settings.tier3Confirmed)
  for (const r of rewards as any[]) {
    if (Number(r.cycle_no) !== cycle || r.status === 'revoked' || tierMet(Number(r.tier))) continue
    if (r.type !== 'days' && r.type !== 'plan_month') continue
    if (!r.starts_at || dayDiff(day, r.starts_at) <= 0) continue // already started = consumed
    await runFirestoreTransaction(async (tx) => {
      const clinic = await txRead(tx, `clinics/${inviterId}`)
      const end = toCairoDay(clinic?.expirationDate)
      tx.setDoc(`rewards/${r.id}`, { status: 'revoked', revoked_at: nowIso() }, true)
      if (end) tx.setDoc(`clinics/${inviterId}`, { expirationDate: addDays(end, -Number(r.value || 0)), updatedAt: nowIso() }, true)
    })
    await logReferralEvent({ type: 'reward_revoked', clinic_id: inviterId, details: { reward: r.id } })
  }
}

// ---------------------------------------------------------------------------
// Confirmation + reward ladder
// ---------------------------------------------------------------------------

export async function evaluateInviter(inviterId: string) {
  const settings = await readReferralSettings()
  const refs = (await queryDocumentsByField('referrals', 'inviter_clinic_id', inviterId, 500)).map(asReferral)
  for (const ref of refs) {
    if (ref.status !== 'trial' || !ref.invitee_clinic_id) continue
    if (!ref.paid_at) {
      // Payment marked from the owner's clinic editor (not the payment dialog) is picked up here.
      const invitee = await readAny(`clinics/${ref.invitee_clinic_id}`).catch(() => null)
      if (invitee?.paymentStatus !== 'paid') continue
      ref.paid_at = /^\d{4}-\d{2}-\d{2}/.test(String(invitee.paidAt || '')) ? new Date(String(invitee.paidAt)).toISOString() : nowIso()
      await writeDocument(`referrals/${ref.token}`, { paid_at: ref.paid_at, updated_at: nowIso() }, true)
      await logReferralEvent({ type: 'paid', token: ref.token, clinic_id: ref.invitee_clinic_id, actor: 'system' })
    }
    const appts = await queryAllDocumentsByField('appointments', 'clinic_id', ref.invitee_clinic_id).catch(() => [])
    const realPatients = countRealPatients(appts)
    if (meetsConfirmation({ paidAt: ref.paid_at, realPatients }, settings)) {
      await writeDocument(`referrals/${ref.token}`, { status: 'confirmed', confirmed_at: nowIso(), real_patients: realPatients, updated_at: nowIso() }, true)
      await logReferralEvent({ type: 'confirmed', token: ref.token, clinic_id: inviterId, from: 'trial', to: 'confirmed', actor: 'system', details: { realPatients } })
      ref.status = 'confirmed'
    } else {
      await writeDocument(`referrals/${ref.token}`, { real_patients: realPatients }, true)
    }
  }
  const countable = refs.filter((r) => r.status === 'confirmed' && (!r.flagged_for_review || r.review_status === 'approved'))
  const cycles = [...new Set(countable.map((r) => r.cycle_no))].sort((a, b) => a - b)
  const existing = await queryDocumentsByField('rewards', 'clinic_id', inviterId, 300).catch(() => [])
  const granted = new Set(existing.filter((r: any) => r.status !== 'revoked').map((r: any) => String(r.id)))
  for (const cycle of cycles) {
    const inCycle = countable.filter((r) => r.cycle_no === cycle)
    for (const due of rewardsDue(inviterId, cycle, inCycle.length, settings, granted)) {
      await grantReward(inviterId, due, inCycle.map((r) => r.token), settings)
    }
  }
  if (!(await readProfile(inviterId)).founder && cycles.length &&
      countable.filter((r) => r.cycle_no === 1).length >= settings.tier3Confirmed) {
    await patchProfile(inviterId, { founder: true })
    await writeDocument(`clinics/${inviterId}`, { referralFounder: true, updatedAt: nowIso() }, true)
  }
  await patchProfile(inviterId, { last_eval_at: nowIso() })
}

const VIP_PACKAGE_KEYS = [
  'allowFinance', 'allowDrugs', 'allowPrescriptions', 'allowCustomTemplate', 'allowBranding',
  'allowPatientAlerts', 'allowAi', 'allowOnlineBooking', 'allowTvScreen', 'allowAnalytics',
] as const

function vipClinicPatch(pkg: Record<string, any>) {
  const perms: Record<string, unknown> = {}
  for (const k of VIP_PACKAGE_KEYS) if (typeof pkg[k] === 'boolean') perms[k] = pkg[k]
  return {
    packageId: pkg.id, packageName: pkg.name, packagePrice: Number(pkg.price) || 0,
    maxBranches: Math.max(1, Number(pkg.maxBranches) || 1),
    branchesEnabled: pkg.allowBranches !== false,
    aiResponsesLimit: Number(pkg.aiResponsesLimit) || undefined,
    ...perms,
  }
}

async function grantReward(inviterId: string, due: RewardDue, tokens: string[], settings: ReferralSettings) {
  const vipPkg = due.type === 'vip_month' && settings.vipPackageId
    ? await readAny(`packages/${settings.vipPackageId}`).catch(() => null) : null
  if (due.type === 'vip_month' && !vipPkg) {
    await logReferralEvent({ type: 'reward_skipped', clinic_id: inviterId, details: { reward: due.id, reason: 'vip_package_not_set' } })
    return
  }
  let applied = false
  await runFirestoreTransaction(async (tx) => {
    const existing = await txRead(tx, `rewards/${due.id}`)
    if (existing && existing.status !== 'revoked') return
    const clinic = await txRead(tx, `clinics/${inviterId}`)
    if (!clinic) return
    const day = today()
    const base = { clinic_id: inviterId, type: due.type, value: due.value, tier: due.tier, cycle_no: due.cycle_no,
      referral_ids: tokens, applied_at: nowIso(), status: 'applied', revoked_at: null }
    if (due.type === 'new_slots') {
      tx.setDoc(`rewards/${due.id}`, { ...base, starts_at: day, ends_at: null })
      tx.setDoc(`referral_profiles/${inviterId}`, { clinic_id: inviterId, current_cycle: due.cycle_no + 1, updated_at: nowIso() }, true)
      applied = true
      return
    }
    const vip = clinic.rewardVip && typeof clinic.rewardVip === 'object' ? clinic.rewardVip : null
    const packageId = clinic.packageId || null
    const place = placeReward(due.type as 'days' | 'plan_month' | 'vip_month', due.value,
      { expirationDate: clinic.expirationDate, packageId, vipUntil: vip?.until || null }, settings.vipPackageId, day)
    const clinicPatch: Record<string, unknown> = { expirationDate: place.expirationDate, updatedAt: nowIso() }
    if (place.vipUntil && vipPkg) {
      const patch = vipClinicPatch({ ...vipPkg, id: settings.vipPackageId })
      const original = vip?.original || Object.fromEntries(Object.keys(patch).map((k) => [k, clinic[k] ?? null]))
      Object.assign(clinicPatch, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)), {
        rewardVip: { until: place.vipUntil, startedOn: vip?.startedOn || day, original,
          originalPackageName: vip?.originalPackageName || String(clinic.packageName || '') },
        rewardVipActive: 'yes',
      })
    }
    tx.setDoc(`clinics/${inviterId}`, clinicPatch, true)
    tx.setDoc(`rewards/${due.id}`, { ...base, starts_at: place.starts_at, ends_at: place.ends_at })
    applied = true
  })
  if (!applied) return
  await logReferralEvent({ type: 'reward_applied', clinic_id: inviterId, details: { reward: due.id, type: due.type, value: due.value } })
  const titles: Record<string, string> = {
    days: `مبروك! كسبت ${due.value} يوم مجانًا من دعوات الزمالة 🎁`,
    plan_month: `مبروك! كسبت ${due.value} يوم مجانًا على باقتك 🎁`,
    vip_month: `مبروك! اتفعّلت لك باقة VIP لمدة ${due.value} يوم 👑`,
    new_slots: `مبروك! عندك ${due.value} دعوات زمالة جديدة`,
  }
  await createServerNotification({
    clinicId: inviterId, recipientType: 'doctor', recipientTarget: inviterId,
    title: titles[due.type], body: 'شكرًا إنك بترشّح يالا كلينك لزمايلك. التفاصيل في تبويب دعوات الزمالة.',
    type: 'system', eventId: `referral_reward_${due.id}`,
  } as any).catch(() => null)
}

/** Ends reward VIP months: back to the original plan, extra branches become read-only. */
export async function revertExpiredVip(clinicId: string) {
  let reverted = false
  await runFirestoreTransaction(async (tx) => {
    const clinic = await txRead(tx, `clinics/${clinicId}`)
    const vip = clinic?.rewardVip
    if (!clinic || !vip?.until || dayDiff(today(), String(vip.until)) >= 0) return
    tx.setDoc(`clinics/${clinicId}`, { ...(vip.original || {}), rewardVip: null, rewardVipActive: 'no', rewardVipEndedOn: today(), updatedAt: nowIso() }, true)
    reverted = true
  })
  if (!reverted) return false
  const clinic = await readAny(`clinics/${clinicId}`)
  const branches = (await fetchBranchesForClinic(clinicId, String(clinic?.slug || '')).catch(() => []) as any[])
    .filter((b: any) => !b.isArchived && b.id)
    .sort((a: any, b: any) => (a.isMain ? -1 : b.isMain ? 1 : String(a.createdAt).localeCompare(String(b.createdAt))))
  const allowed = Math.max(1, Number(clinic?.maxBranches) || 1)
  for (const extra of branches.slice(allowed)) {
    await writeDocument(`branches/${extra.id}`, { vipRewardLocked: true, updatedAt: nowIso() }, true).catch(() => null)
  }
  await logReferralEvent({ type: 'vip_reverted', clinic_id: clinicId, details: { lockedBranches: Math.max(0, branches.length - allowed) } })
  return true
}

/** Periodic job: confirmations that depend on patient counts, expired trials, VIP months. */
export async function runReferralSweep(force = false) {
  const state = await readAny('referral_settings/sweep_state').catch(() => null)
  if (!force && state?.last_run_at && Date.now() - Date.parse(state.last_run_at) < 55 * 60_000) return { skipped: true }
  await writeDocument('referral_settings/sweep_state', { last_run_at: nowIso() })
  const inTrial = await queryDocumentsByField('referrals', 'status', 'trial', 1000).catch(() => [])
  const inviters = [...new Set(inTrial.map((r: any) => String(r.inviter_clinic_id)))]
  for (const id of inviters) await evaluateInviter(id).catch(() => null)
  const vipClinics = await queryDocumentsByField('clinics', 'rewardVipActive', 'yes', 500).catch(() => [])
  let reverted = 0
  for (const c of vipClinics) if (await revertExpiredVip(String(c.id)).catch(() => false)) reverted++
  return { inviters: inviters.length, reverted }
}

/** Bonus days + VIP for the subscription bar (doctor only). */
export async function subscriptionBonusForClinic(clinicId: string, clinic: Record<string, any>) {
  const rewards = await queryDocumentsByField('rewards', 'clinic_id', clinicId, 300).catch(() => [])
  const day = today()
  const items = [] as Array<{ days: number; labelAr: string; labelEn: string }>
  const tokens = [...new Set(rewards.flatMap((r: any) => Array.isArray(r.referral_ids) ? r.referral_ids.slice(-1) : []))]
  const names = new Map<string, string>()
  await Promise.all(tokens.slice(0, 30).map(async (t) => {
    const ref = await readAny(`referrals/${t}`).catch(() => null)
    if (ref) names.set(String(t), String(ref.invitee_name || ''))
  }))
  for (const r of rewards as any[]) {
    if (r.status === 'revoked' || (r.type !== 'days' && r.type !== 'plan_month')) continue
    if (r.ends_at && dayDiff(day, r.ends_at) < 0) continue
    const last = Array.isArray(r.referral_ids) ? String(r.referral_ids[r.referral_ids.length - 1] || '') : ''
    const who = names.get(last)
    items.push({
      days: Number(r.value) || 0,
      labelAr: r.type === 'days' ? `دعوة د. ${who || 'زميل'}` : `${r.tier === 2 ? 'المستوى التاني' : 'مكافأة'} في دعوات الزمالة`,
      labelEn: r.type === 'days' ? `Invite: Dr. ${who || 'colleague'}` : 'Referral level reward',
    })
  }
  const vip = clinic.rewardVip?.until && dayDiff(day, String(clinic.rewardVip.until)) >= 0
    ? { until: String(clinic.rewardVip.until), originalPackageName: String(clinic.rewardVip.originalPackageName || '') }
    : null
  return { bonusItems: items, vip }
}

// ---------------------------------------------------------------------------
// Owner: list, review, report
// ---------------------------------------------------------------------------

export async function ownerReferralOverview() {
  const settings = await readReferralSettings()
  const [refs, rewards, clinics] = await Promise.all([
    listCollectionDocuments('referrals', 3000).catch(() => []),
    listCollectionDocuments('rewards', 3000).catch(() => []),
    queryDocuments('clinics').catch(() => [] as any[]),
  ])
  const clinicName = new Map(clinics.map((c: any) => [String(c.id), String(c.clinicName || c.doctorName || c.slug || c.id)]))
  const list = refs.map(asReferral).map((r) => ({
    token: r.token, inviterClinicId: r.inviter_clinic_id, inviterName: clinicName.get(r.inviter_clinic_id) || r.inviter_clinic_id,
    inviteeName: r.invitee_name, inviteePhone: r.invitee_phone, status: effectiveStatus(r, settings) as ReferralStatus,
    createdAt: r.created_at, openedAt: r.opened_at || null, trialStartedAt: r.trial_started_at || null,
    paidAt: r.paid_at || null, confirmedAt: r.confirmed_at || null,
    flagged: r.flagged_for_review === true, reviewStatus: r.review_status || null,
    flagReasons: Array.isArray((r as any).flag_reasons) ? (r as any).flag_reasons : [],
    inviteeClinicName: r.invitee_clinic_id ? clinicName.get(r.invitee_clinic_id) || '' : '',
  })).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  const sent = list.length
  const pct = (n: number) => (sent ? Math.round((n / sent) * 1000) / 10 : 0)
  const opened = list.filter((r) => r.openedAt || r.trialStartedAt).length
  const trial = list.filter((r) => r.trialStartedAt).length
  const paid = list.filter((r) => r.paidAt).length
  return {
    list,
    report: {
      sent, opened, trial, paid,
      openRate: pct(opened), trialRate: pct(trial), paidRate: pct(paid),
      confirmed: list.filter((r) => r.status === 'confirmed').length,
      rewardsApplied: rewards.filter((r: any) => r.status === 'applied').length,
      pendingReview: list.filter((r) => r.flagged && r.reviewStatus === 'pending').length,
    },
  }
}

export async function ownerReviewReferral(token: string, approve: boolean, ownerEmail: string) {
  const ref = isValidToken(token) ? await readAny(`referrals/${token}`) : null
  if (!ref || !ref.flagged_for_review) throw new ReferralError(404, 'NOT_FOUND', 'الدعوة مش موجودة أو مش محتاجة مراجعة.')
  await writeDocument(`referrals/${token}`, {
    review_status: approve ? 'approved' : 'rejected', reviewed_at: nowIso(), reviewed_by: ownerEmail.slice(0, 200), updated_at: nowIso(),
  }, true)
  await logReferralEvent({ type: approve ? 'review_approved' : 'review_rejected', token, clinic_id: ref.inviter_clinic_id, actor: 'owner' })
  await evaluateInviter(String(ref.inviter_clinic_id))
}
