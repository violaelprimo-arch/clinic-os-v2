import 'server-only'
import {
  acquireFirestoreLease,
  createDocument,
  listCollectionDocuments,
  patchDocumentAtVersion,
  queryDocumentsByField,
  readDocument,
  readDocumentBatch,
  readVersionedDocument,
  releaseFirestoreLease,
  writeDocument,
} from '@/lib/server/firebase-rest'
import { sendWpSenderMessage, type SendWpSenderParams, type WpSenderResult } from '@/lib/server/wp-sender'
import { PLATFORM_SENDER_ID, senderConfigPath } from '@/lib/server/platform-whatsapp'
import {
  CAMPAIGN_MAX_ATTEMPTS,
  CAMPAIGN_MAX_GAP_MS,
  CAMPAIGN_MAX_MESSAGE_LENGTH,
  CAMPAIGN_MAX_RECIPIENTS,
  CAMPAIGN_MIN_GAP_MS,
  CAMPAIGN_OPT_OUT_LINE_AR,
  CAMPAIGN_OPT_OUT_LINE_EN,
  buildCampaignAudience,
  countCampaignRecipients,
  isInsideCampaignSendWindow,
  isValidCampaignPhone,
  normalizeCampaignPhone,
  renderCampaignMessage,
  sanitizeAudienceFilters,
  sanitizeImportedContacts,
  type CampaignAudienceFilters,
  type CampaignImportedContact,
  type CampaignAudienceMember,
  type CampaignCounts,
  type CampaignRecipient,
  type CampaignStatus,
} from '@/lib/doctor-campaigns'

/**
 * Storage
 *  - doctor_campaigns/{id}: one campaign with its recipients array (max 1000).
 *  - doctor_campaign_contacts/{phone}: opt-out flag + last campaign message time.
 *  - doctor_campaign_locks/{id}: short lease so only one worker sends a campaign.
 * All three are server-only (Firestore rules deny clients by default).
 *
 * Sending
 *  - Through the WP Sender session of one linked clinic (the "sender clinic"),
 *    because WP Sender sessions belong to clinics; there is no platform session.
 *  - One recipient is claimed (status 'sending', versioned write) before the
 *    provider call, so two workers can never send the same message twice. A
 *    claim left behind by a crash becomes 'uncertain' and is NOT resent
 *    automatically; the owner can choose to retry it.
 *  - Paced (random 4-9 s gap), only 09:00-21:59 Cairo when quiet hours are on.
 *  - Driven by the owner panel while it is open, and by the 5-minute cron so a
 *    campaign keeps going after the owner closes the page.
 */

export const CAMPAIGNS_COLLECTION = 'doctor_campaigns'
export const CONTACTS_COLLECTION = 'doctor_campaign_contacts'
const LOCKS_COLLECTION = 'doctor_campaign_locks'
const STALE_CLAIM_MS = 10 * 60_000
const LEASE_TTL_MS = 60_000

export interface DoctorCampaign {
  id: string
  name: string
  message: string
  includeOptOutLine: boolean
  optOutLanguage: 'ar' | 'en'
  senderClinicId: string
  status: CampaignStatus
  respectQuietHours: boolean
  scheduledAt: string
  filters: CampaignAudienceFilters
  recipients: CampaignRecipient[]
  counts: CampaignCounts
  createdAt: string
  createdBy: string
  startedAt?: string
  completedAt?: string
  cancelledAt?: string
  updatedAt: string
  nextSendAt?: string
  pauseReason?: string
  lastError?: string
}

export interface CampaignDeps {
  readVersioned: (path: string) => Promise<{ data: Record<string, any>; updateTime: string } | null>
  patchAtVersion: (path: string, updateTime: string, data: Record<string, unknown>) => Promise<boolean>
  read: (path: string) => Promise<Record<string, any> | null>
  write: (path: string, data: Record<string, unknown>, merge?: boolean) => Promise<void>
  acquireLease: (path: string, runId: string, by: string, ttlMs: number) => Promise<{ acquired: boolean }>
  releaseLease: (path: string, runId: string) => Promise<boolean>
  send: (params: SendWpSenderParams) => Promise<WpSenderResult>
  sleep: (ms: number) => Promise<void>
  now: () => Date
  random: () => number
}

export const defaultCampaignDeps: CampaignDeps = {
  readVersioned: (p) => readVersionedDocument(p) as Promise<{ data: Record<string, any>; updateTime: string } | null>,
  patchAtVersion: (p, v, d) => patchDocumentAtVersion(p, v, d),
  read: (p) => readDocument(p) as Promise<Record<string, any> | null>,
  write: (p, d, merge) => writeDocument(p, d, merge),
  acquireLease: (p, id, by, ttl) => acquireFirestoreLease(p, id, by, ttl),
  releaseLease: (p, id) => releaseFirestoreLease(p, id),
  send: (params) => sendWpSenderMessage(params),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => new Date(),
  random: () => Math.random(),
}

export function isValidCampaignId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(id)
}

/** seed: same seed = same wording (retries); empty = a random wording (tests, previews). */
export function campaignMessageFor(campaign: Pick<DoctorCampaign, 'message' | 'includeOptOutLine' | 'optOutLanguage'>, r: CampaignAudienceMember, seed = ''): string {
  return renderCampaignMessage(campaign.message, r, {
    seed,
    optOutLine: campaign.includeOptOutLine
      ? campaign.optOutLanguage === 'en' ? CAMPAIGN_OPT_OUT_LINE_EN : CAMPAIGN_OPT_OUT_LINE_AR
      : undefined,
  })
}

/* ------------------------------------------------------------------ */
/* Audience                                                            */
/* ------------------------------------------------------------------ */

export async function loadCampaignAudience(filters: CampaignAudienceFilters, imported: CampaignImportedContact[] = []) {
  // Uploaded numbers that already belong to a registered doctor or trial
  // request keep that record, so both collections are read when importing.
  const needClinics = filters.source !== 'trial_requests' || imported.length > 0
  const needRequests = filters.source === 'trial_requests' || filters.source === 'both' || imported.length > 0
  const [clinics, requests] = await Promise.all([
    needClinics ? listCollectionDocuments('clinics', 3000) : Promise.resolve([]),
    needRequests ? listCollectionDocuments('trial_requests', 3000) : Promise.resolve([]),
  ])
  if (filters.source === 'imported') {
    // Only the sheet: enrich an uploaded number with the matching record, never add others.
    const known = buildCampaignAudience(clinics, requests, { ...filters, source: 'both', clinicStatus: 'all', packageName: '', specialty: '', includeConvertedRequests: true }, new Date())
    const byPhone = new Map(known.map((m) => [m.phone, m]))
    const fromSheet = buildCampaignAudience([], [], filters, new Date(), imported)
    return fromSheet.map((m) => byPhone.get(m.phone) || m)
  }
  return buildCampaignAudience(clinics, requests, filters, new Date(), imported)
}

/** phone -> contact doc for every phone (reads in batches of 100). */
export async function readCampaignContacts(phones: string[]): Promise<Map<string, Record<string, any>>> {
  const out = new Map<string, Record<string, any>>()
  const unique = [...new Set(phones.filter(isValidCampaignPhone))]
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100)
    const found = await readDocumentBatch(chunk.map((p) => `${CONTACTS_COLLECTION}/${p}`))
    for (const [id, data] of found) out.set(id, data as Record<string, any>)
  }
  return out
}

export interface AudienceMemberWithFlags extends CampaignAudienceMember {
  optedOut: boolean
  lastCampaignAt: string
}

export async function previewCampaignAudience(filters: CampaignAudienceFilters, imported: CampaignImportedContact[] = []): Promise<AudienceMemberWithFlags[]> {
  const audience = await loadCampaignAudience(filters, imported)
  const contacts = await readCampaignContacts(audience.map((m) => m.phone))
  return audience.map((m) => {
    const c = contacts.get(m.phone)
    return { ...m, optedOut: c?.optedOut === true, lastCampaignAt: String(c?.lastCampaignAt || '') }
  })
}

/* ------------------------------------------------------------------ */
/* Create                                                              */
/* ------------------------------------------------------------------ */

export interface CreateCampaignInput {
  name: string
  message: string
  senderClinicId: string
  filters: CampaignAudienceFilters
  /** Numbers uploaded from an Excel / CSV sheet. */
  imported: CampaignImportedContact[]
  /** Audience keys chosen in the preview. Empty = whole filtered audience. */
  selectedKeys: string[]
  excludeRecentDays: number
  includeOptOutLine: boolean
  optOutLanguage: 'ar' | 'en'
  respectQuietHours: boolean
  scheduledAt: string
}

export class CampaignInputError extends Error {
  constructor(public code: string, message: string) {
    super(message)
  }
}

export function parseCreateCampaignInput(body: any, now = new Date()): CreateCampaignInput {
  const name = String(body?.name || '').trim().slice(0, 120)
  const message = String(body?.message || '').replace(/\r\n/g, '\n').trim()
  const senderClinicId = String(body?.senderClinicId || '').trim()
  if (!name) throw new CampaignInputError('NAME_REQUIRED', 'اكتب اسم للحملة.')
  if (!message) throw new CampaignInputError('MESSAGE_REQUIRED', 'اكتب نص الرسالة.')
  if (message.length > CAMPAIGN_MAX_MESSAGE_LENGTH) throw new CampaignInputError('MESSAGE_TOO_LONG', 'نص الرسالة أطول من المسموح.')
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(senderClinicId)) throw new CampaignInputError('SENDER_REQUIRED', 'اختار رقم الواتساب اللي هيبعت الحملة.')
  const selectedKeys = Array.isArray(body?.selectedKeys)
    ? body.selectedKeys.filter((k: unknown) => typeof k === 'string' && /^((clinic|request):[A-Za-z0-9_-]{1,128}|import:\d{10,15})$/.test(k)).slice(0, CAMPAIGN_MAX_RECIPIENTS * 2)
    : []
  const recent = Math.round(Number(body?.excludeRecentDays ?? 3))
  let scheduledAt = ''
  if (body?.scheduledAt) {
    const t = new Date(String(body.scheduledAt))
    if (Number.isNaN(t.getTime())) throw new CampaignInputError('INVALID_SCHEDULE', 'ميعاد الإرسال غير صحيح.')
    if (t.getTime() > now.getTime() + 60_000) {
      if (t.getTime() > now.getTime() + 60 * 86_400_000) throw new CampaignInputError('INVALID_SCHEDULE', 'ميعاد الإرسال بعيد جداً.')
      scheduledAt = t.toISOString()
    }
  }
  return {
    name,
    message,
    senderClinicId,
    filters: sanitizeAudienceFilters(body?.filters),
    imported: sanitizeImportedContacts(body?.imported),
    selectedKeys,
    excludeRecentDays: Number.isFinite(recent) && recent >= 0 && recent <= 90 ? recent : 3,
    includeOptOutLine: body?.includeOptOutLine !== false,
    optOutLanguage: body?.optOutLanguage === 'en' ? 'en' : 'ar',
    respectQuietHours: body?.respectQuietHours !== false,
    scheduledAt,
  }
}

/** Pure: decide which audience members become recipients and why the rest were left out. */
export function selectCampaignRecipients(
  audience: CampaignAudienceMember[],
  contacts: Map<string, Record<string, any>>,
  input: Pick<CreateCampaignInput, 'selectedKeys' | 'excludeRecentDays'>,
  now = new Date(),
) {
  const selected = input.selectedKeys.length ? new Set(input.selectedKeys) : null
  const recentCutoff = now.getTime() - input.excludeRecentDays * 86_400_000
  const recipients: CampaignRecipient[] = []
  const excluded = { optedOut: 0, recent: 0, overLimit: 0 }
  const stamp = now.toISOString()
  for (const m of audience) {
    if (selected && !selected.has(m.key)) continue
    const c = contacts.get(m.phone)
    if (c?.optedOut === true) { excluded.optedOut++; continue }
    const last = Date.parse(String(c?.lastCampaignAt || ''))
    if (input.excludeRecentDays > 0 && Number.isFinite(last) && last >= recentCutoff) { excluded.recent++; continue }
    if (recipients.length >= CAMPAIGN_MAX_RECIPIENTS) { excluded.overLimit++; continue }
    recipients.push({ ...m, status: 'pending', attempts: 0, updatedAt: stamp })
  }
  return { recipients, excluded }
}

export async function createDoctorCampaign(input: CreateCampaignInput, ownerEmail: string) {
  const sender = input.senderClinicId === PLATFORM_SENDER_ID
    ? await readDocument(senderConfigPath(PLATFORM_SENDER_ID))
    : await readDocument(`clinics/${input.senderClinicId}`)
  if (!sender) throw new CampaignInputError('SENDER_NOT_FOUND', 'رقم الإرسال مش موجود أو مش مربوط.')
  // The sender number never messages its own clinic.
  if (input.filters.source === 'imported' && !input.imported.length) {
    throw new CampaignInputError('NO_RECIPIENTS', 'ارفع شيت فيه أرقام الأول.')
  }
  const audience = (await loadCampaignAudience(input.filters, input.imported))
    .filter((m) => !(m.source === 'clinic' && m.refId === input.senderClinicId))
  const contacts = await readCampaignContacts(audience.map((m) => m.phone))
  const now = new Date()
  const { recipients, excluded } = selectCampaignRecipients(audience, contacts, input, now)
  if (!recipients.length) throw new CampaignInputError('NO_RECIPIENTS', 'مفيش دكاترة ينفع نبعتلهم بالاختيارات دي.')
  const id = `cmp_${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  const stamp = now.toISOString()
  const campaign: DoctorCampaign = {
    id,
    name: input.name,
    message: input.message,
    includeOptOutLine: input.includeOptOutLine,
    optOutLanguage: input.optOutLanguage,
    senderClinicId: input.senderClinicId,
    status: input.scheduledAt ? 'scheduled' : 'sending',
    respectQuietHours: input.respectQuietHours,
    scheduledAt: input.scheduledAt || stamp,
    filters: input.filters,
    recipients,
    counts: countCampaignRecipients(recipients),
    createdAt: stamp,
    createdBy: ownerEmail,
    ...(input.scheduledAt ? {} : { startedAt: stamp }),
    updatedAt: stamp,
  }
  const { id: _omit, ...data } = campaign
  void _omit
  await createDocument(CAMPAIGNS_COLLECTION, data as unknown as Record<string, unknown>, id)
  return { campaign, excluded }
}

/* ------------------------------------------------------------------ */
/* Read / list                                                         */
/* ------------------------------------------------------------------ */

export function normalizeCampaignDoc(raw: Record<string, any>): DoctorCampaign {
  const recipients = Array.isArray(raw.recipients) ? (raw.recipients as CampaignRecipient[]) : []
  return {
    ...(raw as DoctorCampaign),
    id: String(raw.id || ''),
    recipients,
    counts: countCampaignRecipients(recipients),
  }
}

export function campaignSummary(c: DoctorCampaign) {
  const { recipients, ...rest } = c
  void recipients
  return rest
}

export async function listDoctorCampaigns(limit = 50) {
  const docs = await listCollectionDocuments(CAMPAIGNS_COLLECTION, 500)
  return docs
    .map((d) => normalizeCampaignDoc(d))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .slice(0, limit)
}

/* ------------------------------------------------------------------ */
/* Owner actions                                                       */
/* ------------------------------------------------------------------ */

export type CampaignAction = 'pause' | 'resume' | 'cancel' | 'retry_failed' | 'opt_out'

async function mutateCampaign(
  id: string,
  deps: CampaignDeps,
  fn: (c: DoctorCampaign) => DoctorCampaign | null,
): Promise<DoctorCampaign | null> {
  const path = `${CAMPAIGNS_COLLECTION}/${id}`
  for (let attempt = 0; attempt < 6; attempt++) {
    const snap = await deps.readVersioned(path)
    if (!snap) return null
    const current = normalizeCampaignDoc({ ...snap.data, id })
    const next = fn(current)
    if (!next) return current
    next.counts = countCampaignRecipients(next.recipients)
    next.updatedAt = deps.now().toISOString()
    const { id: _omit, ...data } = next
    void _omit
    if (await deps.patchAtVersion(path, snap.updateTime, data as unknown as Record<string, unknown>)) return next
  }
  throw new Error('CAMPAIGN_WRITE_CONFLICT')
}

export async function applyCampaignAction(
  id: string,
  action: CampaignAction,
  payload: { phone?: string } = {},
  deps: CampaignDeps = defaultCampaignDeps,
) {
  const now = deps.now().toISOString()
  if (action === 'opt_out') {
    const phone = normalizeCampaignPhone(payload.phone)
    if (!isValidCampaignPhone(phone)) throw new CampaignInputError('INVALID_PHONE', 'رقم غير صحيح.')
    await deps.write(`${CONTACTS_COLLECTION}/${phone}`, { phone, optedOut: true, optedOutAt: now, updatedAt: now }, true)
    return mutateCampaign(id, deps, (c) => ({
      ...c,
      recipients: c.recipients.map((r) =>
        r.phone === phone && r.status === 'pending' ? { ...r, status: 'skipped', error: 'OPTED_OUT', updatedAt: now } : r,
      ),
    }))
  }
  return mutateCampaign(id, deps, (c) => {
    switch (action) {
      case 'pause':
        if (c.status !== 'sending' && c.status !== 'scheduled') return null
        return { ...c, status: 'paused', pauseReason: 'OWNER_PAUSED' }
      case 'resume':
        if (c.status !== 'paused') return null
        return { ...c, status: 'sending', pauseReason: '', startedAt: c.startedAt || now, nextSendAt: now }
      case 'cancel':
        if (c.status === 'completed' || c.status === 'cancelled') return null
        return {
          ...c,
          status: 'cancelled',
          cancelledAt: now,
          recipients: c.recipients.map((r) => (r.status === 'pending' ? { ...r, status: 'skipped', error: 'CANCELLED', updatedAt: now } : r)),
        }
      case 'retry_failed': {
        if (c.status === 'cancelled') return null
        let changed = false
        const recipients = c.recipients.map((r) => {
          if (r.status !== 'failed' && r.status !== 'uncertain') return r
          changed = true
          return { ...r, status: 'pending' as const, attempts: 0, error: '', updatedAt: now }
        })
        if (!changed) return null
        return { ...c, recipients, status: c.status === 'completed' ? 'sending' : c.status, completedAt: '', nextSendAt: now }
      }
      default:
        return null
    }
  })
}

/* ------------------------------------------------------------------ */
/* Sending                                                             */
/* ------------------------------------------------------------------ */

export interface ProcessCampaignResult {
  campaignId: string
  status: CampaignStatus | 'missing'
  sent: number
  failed: number
  waiting?: 'quiet_hours' | 'scheduled' | 'pacing' | 'locked'
  counts?: CampaignCounts
  nextSendAt?: string
  pauseReason?: string
}

const PAUSE_ERROR_CLASSES = new Set(['disconnected', 'live_disabled', 'not_configured', 'disabled'])

function gapMs(deps: CampaignDeps) {
  return Math.round(CAMPAIGN_MIN_GAP_MS + deps.random() * (CAMPAIGN_MAX_GAP_MS - CAMPAIGN_MIN_GAP_MS))
}

/**
 * Send up to `maxMessages` messages of one campaign within `budgetMs`.
 * Safe to call from several places at once (lease + versioned claims).
 */
export async function processDoctorCampaign(
  campaignId: string,
  options: { maxMessages?: number; budgetMs?: number; triggeredBy?: string } = {},
  deps: CampaignDeps = defaultCampaignDeps,
): Promise<ProcessCampaignResult> {
  const maxMessages = Math.max(1, Math.min(20, options.maxMessages ?? 2))
  const budgetMs = Math.max(1000, options.budgetMs ?? 20_000)
  const startedAt = deps.now().getTime()
  const path = `${CAMPAIGNS_COLLECTION}/${campaignId}`
  const runId = `${options.triggeredBy || 'run'}_${startedAt}_${Math.floor(deps.random() * 1e9)}`
  const lease = await deps.acquireLease(`${LOCKS_COLLECTION}/${campaignId}`, runId, options.triggeredBy || 'owner', LEASE_TTL_MS)
  if (!lease.acquired) {
    const snap = await deps.read(path)
    const c = snap ? normalizeCampaignDoc({ ...snap, id: campaignId }) : null
    return { campaignId, status: c?.status || 'missing', sent: 0, failed: 0, waiting: 'locked', counts: c?.counts }
  }

  let sent = 0
  let failed = 0
  let waiting: ProcessCampaignResult['waiting']
  let last: DoctorCampaign | null = null
  let senderConfig: Record<string, any> | null | undefined

  try {
    for (let loop = 0; loop < maxMessages * 3 && sent + failed < maxMessages; loop++) {
      const snap = await deps.readVersioned(path)
      if (!snap) return { campaignId, status: 'missing', sent, failed }
      let c = normalizeCampaignDoc({ ...snap.data, id: campaignId })
      last = c
      const now = deps.now()
      const nowIso = now.toISOString()

      if (c.status === 'scheduled') {
        if (Date.parse(c.scheduledAt) > now.getTime()) { waiting = 'scheduled'; break }
        c = { ...c, status: 'sending', startedAt: nowIso }
      }
      if (c.status !== 'sending') break
      if (c.respectQuietHours && !isInsideCampaignSendWindow(now)) { waiting = 'quiet_hours'; break }

      const nextAt = Date.parse(c.nextSendAt || '')
      if (Number.isFinite(nextAt) && nextAt > now.getTime()) {
        const wait = nextAt - now.getTime()
        if (now.getTime() + wait - startedAt > budgetMs) { waiting = 'pacing'; break }
        await deps.sleep(wait)
        continue
      }

      // Claims left by a crashed worker are never resent automatically.
      const recipients = c.recipients.map((r) =>
        r.status === 'sending' && now.getTime() - Date.parse(r.claimedAt || '') > STALE_CLAIM_MS
          ? { ...r, status: 'uncertain' as const, error: 'INTERRUPTED_UNCERTAIN', updatedAt: nowIso }
          : r,
      )
      const idx = recipients.findIndex((r) => r.status === 'pending')
      if (idx < 0) {
        if (!recipients.some((r) => r.status === 'sending')) {
          const done = { ...c, recipients, status: 'completed' as const, completedAt: nowIso }
          const { id: _o, ...data } = { ...done, counts: countCampaignRecipients(recipients), updatedAt: nowIso }
          void _o
          if (await deps.patchAtVersion(path, snap.updateTime, data as unknown as Record<string, unknown>)) last = done
        }
        break
      }

      const target: CampaignRecipient = {
        ...recipients[idx],
        status: 'sending',
        attempts: (recipients[idx].attempts || 0) + 1,
        claimedAt: nowIso,
        updatedAt: nowIso,
      }
      recipients[idx] = target
      const claimed = { ...c, recipients, counts: countCampaignRecipients(recipients), updatedAt: nowIso }
      const { id: _c, ...claimData } = claimed
      void _c
      if (!(await deps.patchAtVersion(path, snap.updateTime, claimData as unknown as Record<string, unknown>))) continue

      // Opt-out can arrive after the campaign was created.
      const contact = await deps.read(`${CONTACTS_COLLECTION}/${target.phone}`).catch(() => null)
      let outcome: Partial<CampaignRecipient> & { status: CampaignRecipient['status'] }
      let pauseReason = ''
      if (contact?.optedOut === true) {
        outcome = { status: 'skipped', error: 'OPTED_OUT' }
      } else {
        if (senderConfig === undefined) {
          senderConfig = await deps.read(senderConfigPath(c.senderClinicId)).catch(() => null)
        }
        const result = await deps.send({
          clinicId: c.senderClinicId,
          phone: target.phone,
          message: campaignMessageFor(c, target, `${campaignId}_${target.phone}`),
          idempotencyKey: `doctor_campaign_${campaignId}_${target.phone}`,
          persistedSessionStatus: typeof senderConfig?.sessionStatus === 'string' ? senderConfig.sessionStatus : undefined,
          persistedConfig: {
            clinicId: c.senderClinicId,
            sessionId: typeof senderConfig?.sessionId === 'string' ? senderConfig.sessionId : null,
            senderNumber: typeof senderConfig?.senderNumber === 'string' ? senderConfig.senderNumber : null,
          },
        }).catch((err: unknown): WpSenderResult => ({
          ok: false, mode: 'live', errorClass: 'uncertain', error: err instanceof Error ? err.message : 'SEND_FAILED',
        }))
        const err = String(result.error || '').slice(0, 160)
        if (result.ok) {
          outcome = { status: 'sent', messageId: result.messageId || '', sentAt: deps.now().toISOString(), error: '' }
        } else if (PAUSE_ERROR_CLASSES.has(String(result.errorClass))) {
          // Sender number is not usable: stop the campaign instead of failing everyone.
          outcome = { status: 'pending', attempts: target.attempts - 1, error: err }
          pauseReason = `SENDER_${String(result.errorClass).toUpperCase()}`
        } else if (result.errorClass === 'uncertain') {
          outcome = { status: 'uncertain', error: err }
        } else if (result.errorClass === 'transient' && target.attempts < CAMPAIGN_MAX_ATTEMPTS) {
          outcome = { status: 'pending', error: err }
        } else {
          outcome = { status: 'failed', error: err }
        }
      }

      const finishedAt = deps.now()
      const updated = await mutateCampaign(campaignId, deps, (cur) => {
        const recs = cur.recipients.map((r) =>
          r.phone === target.phone && r.status === 'sending'
            ? { ...r, ...outcome, updatedAt: finishedAt.toISOString() }
            : r,
        )
        return {
          ...cur,
          recipients: recs,
          status: pauseReason && cur.status === 'sending' ? 'paused' : cur.status === 'scheduled' ? 'sending' : cur.status,
          startedAt: cur.startedAt || nowIso,
          ...(pauseReason ? { pauseReason, lastError: outcome.error || '' } : {}),
          ...(outcome.status === 'failed' ? { lastError: outcome.error || '' } : {}),
          nextSendAt: new Date(finishedAt.getTime() + gapMs(deps)).toISOString(),
        }
      })
      if (updated) last = updated
      if (outcome.status === 'sent') {
        sent++
        await deps.write(`${CONTACTS_COLLECTION}/${target.phone}`, {
          phone: target.phone, lastCampaignAt: finishedAt.toISOString(), lastCampaignId: campaignId, updatedAt: finishedAt.toISOString(),
        }, true).catch(() => null)
      } else if (outcome.status === 'failed' || outcome.status === 'uncertain') {
        failed++
      }
      if (pauseReason) break
    }
  } finally {
    await deps.releaseLease(`${LOCKS_COLLECTION}/${campaignId}`, runId).catch(() => false)
  }

  return {
    campaignId,
    status: last?.status || 'missing',
    sent,
    failed,
    ...(waiting ? { waiting } : {}),
    counts: last ? countCampaignRecipients(last.recipients) : undefined,
    nextSendAt: last?.nextSendAt,
    pauseReason: last?.pauseReason,
  }
}

/** Cron: keep active and due scheduled campaigns moving in the background. */
export async function drainDoctorCampaigns(options: { maxMessagesPerCampaign?: number; budgetMs?: number } = {}) {
  const [sending, scheduled] = await Promise.all([
    queryDocumentsByField(CAMPAIGNS_COLLECTION, 'status', 'sending', 10),
    queryDocumentsByField(CAMPAIGNS_COLLECTION, 'status', 'scheduled', 10),
  ])
  const nowMs = Date.now()
  const due = [...sending, ...scheduled.filter((c) => Date.parse(String(c.scheduledAt || '')) <= nowMs)]
  const results: ProcessCampaignResult[] = []
  for (const c of due.slice(0, 5)) {
    results.push(await processDoctorCampaign(String(c.id), {
      maxMessages: options.maxMessagesPerCampaign ?? 6,
      budgetMs: options.budgetMs ?? 60_000,
      triggeredBy: 'cron',
    }))
  }
  return results
}
