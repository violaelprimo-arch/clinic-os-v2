import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildCampaignAudience,
  renderCampaignMessage,
  unknownCampaignTokens,
  sanitizeAudienceFilters,
  normalizeCampaignPhone,
  isInsideCampaignSendWindow,
  DEFAULT_AUDIENCE_FILTERS,
  spinCampaignText,
  countCampaignVariants,
} from '../src/lib/doctor-campaigns.ts'
import {
  parseCreateCampaignInput,
  selectCampaignRecipients,
  processDoctorCampaign,
  applyCampaignAction,
  normalizeCampaignDoc,
} from '../src/lib/server/doctor-campaigns.ts'
import { sendDoctorResetOtpWhatsApp, doctorResetOtpMessage } from '../src/lib/server/doctor-reset-whatsapp.ts'
import { OWNER_NAVIGATION_SECTIONS } from '../src/components/owner/OwnerNavigationConfig.ts'

// Fake doctors only (no real people or numbers).
const NOW = new Date('2026-06-10T10:00:00Z') // 13:00 Cairo
const day = (n) => new Date(NOW.getTime() + n * 86_400_000).toISOString()
const clinics = [
  { id: 'c1', doctorName: 'د. تجربة أول', clinicName: 'عيادة ألف', doctorPhone: '01000000001', specialty: 'باطنة', packageName: 'Pro', expirationDate: day(5), slug: 'alef' },
  { id: 'c2', doctorName: 'د. تجربة ثاني', clinicName: 'عيادة باء', clinicPhone: '01000000002', specialty: 'أطفال', packageName: 'Basic', expirationDate: day(60) },
  { id: 'c3', doctorName: 'د. موقوف', clinicName: 'عيادة جيم', doctorPhone: '01000000003', isActive: false },
  { id: 'c4', doctorName: 'د. منتهي', clinicName: 'عيادة دال', doctorPhone: '01000000004', expirationDate: day(-3) },
  { id: 'c5', doctorName: 'بدون رقم', clinicName: 'عيادة هاء' },
  { id: 'c6', doctorName: 'د. مكرر', clinicName: 'عيادة واو', doctorPhone: '+20 100 000 0001' },
]
const requests = [
  { id: 'r1', doctorName: 'د. طلب جديد', clinicName: 'عيادة طلب', phone: '01000000010', status: 'new', specialty: 'جلدية' },
  { id: 'r2', doctorName: 'د. اتحول', clinicName: 'عيادة ألف', phone: '01000000001', status: 'clinic_created', createdClinicId: 'c1' },
  { id: 'r3', doctorName: 'د. مرفوض', clinicName: 'x', phone: '01000000011', status: 'rejected' },
]

test('phone normalisation matches WP Sender format', () => {
  assert.equal(normalizeCampaignPhone('01000000001'), '201000000001')
  assert.equal(normalizeCampaignPhone('+20 100 000 0001'), '201000000001')
  assert.equal(normalizeCampaignPhone('00201000000001'), '201000000001')
})

test('audience filters: status, expiring, package, dedupe by phone, trial requests', () => {
  const f = (o) => ({ ...DEFAULT_AUDIENCE_FILTERS, ...o })
  const all = buildCampaignAudience(clinics, requests, f({}), NOW)
  assert.deepEqual(all.map((m) => m.refId).sort(), ['c1', 'c2', 'c3', 'c4'], 'no phone dropped, duplicate phone kept once')
  assert.deepEqual(buildCampaignAudience(clinics, requests, f({ clinicStatus: 'active' }), NOW).map((m) => m.refId).sort(), ['c1', 'c2'])
  assert.deepEqual(buildCampaignAudience(clinics, requests, f({ clinicStatus: 'inactive' }), NOW).map((m) => m.refId), ['c3'])
  assert.deepEqual(buildCampaignAudience(clinics, requests, f({ clinicStatus: 'expiring', expiringWithinDays: 7 }), NOW).map((m) => m.refId), ['c1'])
  assert.deepEqual(buildCampaignAudience(clinics, requests, f({ clinicStatus: 'expired' }), NOW).map((m) => m.refId), ['c4'])
  assert.deepEqual(buildCampaignAudience(clinics, requests, f({ packageName: 'Basic' }), NOW).map((m) => m.refId), ['c2'])
  assert.deepEqual(buildCampaignAudience(clinics, requests, f({ source: 'trial_requests' }), NOW).map((m) => m.refId), ['r1'])
  const both = buildCampaignAudience(clinics, requests, f({ source: 'both', includeConvertedRequests: true }), NOW)
  assert.equal(both.filter((m) => m.phone === '201000000001').length, 1, 'clinic and its own request are one recipient')
  assert.equal(both.find((m) => m.phone === '201000000001').source, 'clinic')
})

test('message variables render; unknown tokens are reported; opt-out line appended', () => {
  const [m] = buildCampaignAudience([clinics[0]], [], DEFAULT_AUDIENCE_FILTERS, NOW)
  const text = renderCampaignMessage('أهلاً د. {doctor_name} - {clinic_name} ({specialty}) {package}\n{clinic_link}', m, { optOutLine: 'رد بإلغاء' })
  assert.equal(text, 'أهلاً د. تجربة أول - عيادة ألف (باطنة) Pro\nhttps://yalla-clinic.com/clinic/alef\n\nرد بإلغاء')
  assert.deepEqual(unknownCampaignTokens('hi {doctor_name} {name}'), ['{name}'])
})

test('sanitizeAudienceFilters rejects bad values', () => {
  const f = sanitizeAudienceFilters({ source: 'everyone', clinicStatus: 'x', expiringWithinDays: 9999, specialty: 5 })
  assert.equal(f.source, 'clinics')
  assert.equal(f.clinicStatus, 'all')
  assert.equal(f.expiringWithinDays, 14)
})

test('create input validation', () => {
  assert.throws(() => parseCreateCampaignInput({ name: '', message: 'x', senderClinicId: 'c1' }), /اسم/)
  assert.throws(() => parseCreateCampaignInput({ name: 'a', message: '', senderClinicId: 'c1' }), /نص/)
  assert.throws(() => parseCreateCampaignInput({ name: 'a', message: 'x', senderClinicId: '../x' }))
  const ok = parseCreateCampaignInput({ name: 'a', message: 'x', senderClinicId: 'c1', selectedKeys: ['clinic:c1', 'bad key', 'request:r1'] }, NOW)
  assert.deepEqual(ok.selectedKeys, ['clinic:c1', 'request:r1'])
  assert.equal(ok.scheduledAt, '')
  assert.equal(parseCreateCampaignInput({ name: 'a', message: 'x', senderClinicId: 'c1', scheduledAt: day(1) }, NOW).scheduledAt, day(1))
})

test('recipient selection skips opted-out and recently messaged doctors, honours manual selection', () => {
  const audience = buildCampaignAudience(clinics, [], DEFAULT_AUDIENCE_FILTERS, NOW)
  const contacts = new Map([
    ['201000000002', { optedOut: true }],
    ['201000000003', { lastCampaignAt: day(-1) }],
    ['201000000004', { lastCampaignAt: day(-10) }],
  ])
  const r = selectCampaignRecipients(audience, contacts, { selectedKeys: [], excludeRecentDays: 3 }, NOW)
  assert.deepEqual(r.recipients.map((x) => x.refId).sort(), ['c1', 'c4'])
  assert.deepEqual(r.excluded, { optedOut: 1, recent: 1, overLimit: 0 })
  const manual = selectCampaignRecipients(audience, contacts, { selectedKeys: ['clinic:c4'], excludeRecentDays: 0 }, NOW)
  assert.deepEqual(manual.recipients.map((x) => x.refId), ['c4'])
})

function memoryDeps(initial, sendImpl, startAt = NOW) {
  const docs = new Map(Object.entries(initial).map(([k, v]) => [k, { data: structuredClone(v), v: 1 }]))
  let clock = startAt.getTime()
  const sends = []
  return {
    docs, sends,
    deps: {
      readVersioned: async (p) => (docs.has(p) ? { data: structuredClone(docs.get(p).data), updateTime: String(docs.get(p).v) } : null),
      patchAtVersion: async (p, ver, data) => {
        const cur = docs.get(p)
        if (!cur || String(cur.v) !== ver) return false
        docs.set(p, { data: { ...cur.data, ...structuredClone(data) }, v: cur.v + 1 })
        return true
      },
      read: async (p) => (docs.has(p) ? structuredClone(docs.get(p).data) : null),
      write: async (p, data) => { const cur = docs.get(p); docs.set(p, { data: { ...(cur?.data || {}), ...data }, v: (cur?.v || 0) + 1 }) },
      acquireLease: async (p) => { if (docs.has(p)) return { acquired: false }; docs.set(p, { data: {}, v: 1 }); return { acquired: true } },
      releaseLease: async (p) => docs.delete(p),
      send: async (params) => { sends.push(params); return sendImpl(params, sends.length) },
      sleep: async (ms) => { clock += ms },
      now: () => new Date(clock),
      random: () => 0,
    },
  }
}

function campaignDoc(extra = {}) {
  const audience = buildCampaignAudience(clinics.slice(0, 4), [], DEFAULT_AUDIENCE_FILTERS, NOW)
  return {
    name: 'test', message: 'أهلاً د. {doctor_name}', includeOptOutLine: true, optOutLanguage: 'ar',
    senderClinicId: 'sender', status: 'sending', respectQuietHours: true, scheduledAt: NOW.toISOString(),
    filters: DEFAULT_AUDIENCE_FILTERS,
    recipients: audience.map((m) => ({ ...m, status: 'pending', attempts: 0 })),
    createdAt: NOW.toISOString(), createdBy: 'owner', updatedAt: NOW.toISOString(),
    ...extra,
  }
}

test('processing sends each doctor once, paces messages, records contacts and completes', async () => {
  const { docs, sends, deps } = memoryDeps({ 'doctor_campaigns/cmp_test1': campaignDoc() }, () => ({ ok: true, mode: 'mock', messageId: 'm' }))
  let res = await processDoctorCampaign('cmp_test1', { maxMessages: 2, budgetMs: 60_000 }, deps)
  assert.equal(res.sent, 2)
  res = await processDoctorCampaign('cmp_test1', { maxMessages: 5, budgetMs: 60_000 }, deps)
  assert.equal(res.status, 'completed')
  assert.equal(sends.length, 4)
  assert.equal(new Set(sends.map((s) => s.phone)).size, 4, 'never the same doctor twice')
  assert.ok(sends.every((s) => s.idempotencyKey.startsWith('doctor_campaign_cmp_test1_')))
  assert.ok(sends[0].message.includes('إلغاء'), 'opt-out line included')
  assert.ok(!sends[0].message.includes('{doctor_name}'))
  assert.ok(docs.get('doctor_campaign_contacts/201000000001').data.lastCampaignAt)
  const c = normalizeCampaignDoc({ ...docs.get('doctor_campaigns/cmp_test1').data, id: 'cmp_test1' })
  assert.equal(c.counts.sent, 4)
  // Running again sends nothing.
  await processDoctorCampaign('cmp_test1', { maxMessages: 5 }, deps)
  assert.equal(sends.length, 4)
})

test('a disconnected sender pauses the campaign without burning recipients', async () => {
  const { docs, sends, deps } = memoryDeps({ 'doctor_campaigns/cmp_test2': campaignDoc() }, () => ({ ok: false, mode: 'live', errorClass: 'disconnected', error: 'SESSION_DISCONNECTED' }))
  const res = await processDoctorCampaign('cmp_test2', { maxMessages: 4 }, deps)
  assert.equal(res.status, 'paused')
  assert.equal(sends.length, 1)
  const c = normalizeCampaignDoc({ ...docs.get('doctor_campaigns/cmp_test2').data, id: 'cmp_test2' })
  assert.equal(c.counts.pending, 4)
  assert.equal(c.pauseReason, 'SENDER_DISCONNECTED')
})

test('quiet hours, schedule, opt-out at send time, uncertain results are not resent', async () => {
  const night = new Date('2026-06-10T21:30:00Z') // 00:30 Cairo
  let m = memoryDeps({ 'doctor_campaigns/cmp_test3': campaignDoc() }, () => ({ ok: true, mode: 'mock', messageId: 'm' }), night)
  let res = await processDoctorCampaign('cmp_test3', {}, m.deps)
  assert.equal(res.waiting, 'quiet_hours')
  assert.equal(m.sends.length, 0)
  assert.equal(isInsideCampaignSendWindow(NOW), true)

  m = memoryDeps({ 'doctor_campaigns/cmp_test4': campaignDoc({ status: 'scheduled', scheduledAt: day(1) }) }, () => ({ ok: true, mode: 'mock', messageId: 'm' }))
  res = await processDoctorCampaign('cmp_test4', {}, m.deps)
  assert.equal(res.waiting, 'scheduled')
  assert.equal(m.sends.length, 0)

  m = memoryDeps({
    'doctor_campaigns/cmp_test5': campaignDoc(),
    'doctor_campaign_contacts/201000000001': { optedOut: true },
  }, () => ({ ok: false, mode: 'live', errorClass: 'uncertain', error: 'PROVIDER_RESPONSE_TIMEOUT_UNCERTAIN' }))
  res = await processDoctorCampaign('cmp_test5', { maxMessages: 10, budgetMs: 120_000 }, m.deps)
  const c = normalizeCampaignDoc({ ...m.docs.get('doctor_campaigns/cmp_test5').data, id: 'cmp_test5' })
  assert.equal(c.recipients.find((r) => r.phone === '201000000001').status, 'skipped')
  assert.equal(c.counts.uncertain, 3)
  assert.equal(m.sends.length, 3)
  assert.equal(c.status, 'completed')
  await processDoctorCampaign('cmp_test5', { maxMessages: 10 }, m.deps)
  assert.equal(m.sends.length, 3, 'uncertain messages are never resent automatically')
})

test('owner actions: pause, resume, retry failed, cancel, opt-out', async () => {
  const doc = campaignDoc()
  doc.recipients[0].status = 'failed'
  const { docs, deps } = memoryDeps({ 'doctor_campaigns/cmp_test6': doc }, () => ({ ok: true }))
  assert.equal((await applyCampaignAction('cmp_test6', 'pause', {}, deps)).status, 'paused')
  assert.equal((await applyCampaignAction('cmp_test6', 'resume', {}, deps)).status, 'sending')
  const retried = await applyCampaignAction('cmp_test6', 'retry_failed', {}, deps)
  assert.equal(retried.counts.pending, 4)
  const opted = await applyCampaignAction('cmp_test6', 'opt_out', { phone: '01000000002' }, deps)
  assert.equal(opted.counts.skipped, 1)
  assert.equal(docs.get('doctor_campaign_contacts/201000000002').data.optedOut, true)
  const cancelled = await applyCampaignAction('cmp_test6', 'cancel', {}, deps)
  assert.equal(cancelled.status, 'cancelled')
  assert.equal(cancelled.counts.pending, 0)
})

test('campaigns tab sits in the marketing section of the owner sidebar', () => {
  const marketing = OWNER_NAVIGATION_SECTIONS.find((s) => s.id === 'marketing')
  const item = marketing.items.find((i) => i.id === 'campaigns')
  assert.ok(item)
  assert.equal(item.labelAr, 'حملات واتساب للأطباء')
})

test('Excel/CSV import: header detection, Excel numbers without leading zero, invalid and duplicate rows', async () => {
  const { parseContactRows, parseCsvText, sanitizeImportedContacts } = await import('../src/lib/doctor-campaigns.ts')
  const withHeader = parseContactRows([
    ['قائمة دكاترة'],
    ['الاسم', 'رقم الموبايل', 'العيادة', 'التخصص'],
    ['د. تجربة', '1000000021', 'عيادة س', 'باطنة'], // Excel number cell lost the 0
    ['د. تجربة ٢', '010-0000-0022', 'عيادة ص', ''],
    ['د. مكرر', '01000000021', '', ''],
    ['بدون رقم', 'لا يوجد', '', ''],
  ])
  assert.equal(withHeader.hasHeader, true)
  assert.deepEqual(withHeader.contacts.map((c) => c.phone), ['201000000021', '201000000022'])
  assert.equal(withHeader.contacts[0].clinicName, 'عيادة س')
  assert.equal(withHeader.contacts[0].specialty, 'باطنة')
  assert.equal(withHeader.duplicateRows, 1)
  assert.equal(withHeader.invalidRows, 1)

  const noHeader = parseContactRows([['د. أ', '01000000031'], ['د. ب', '+201000000032']])
  assert.equal(noHeader.hasHeader, false)
  assert.deepEqual(noHeader.contacts.map((c) => [c.doctorName, c.phone]), [['د. أ', '201000000031'], ['د. ب', '201000000032']])

  const english = parseContactRows(parseCsvText('﻿Name;Mobile;Clinic\r\n"Dr. Test, Jr";01000000041;Clinic A\r\n'))
  assert.deepEqual(english.contacts, [{ phone: '201000000041', doctorName: 'Dr. Test, Jr', clinicName: 'Clinic A', specialty: '' }])

  assert.equal(parseContactRows([['الاسم', 'العنوان'], ['x', 'y']]).phoneColumnFound, false)
  assert.deepEqual(sanitizeImportedContacts([{ phone: '01000000051' }, { phone: 'bad' }, { phone: '01000000051' }, 'x']).map((c) => c.phone), ['201000000051'])
})

test('uploaded numbers join the audience; a registered doctor keeps its record; "sheet only" source', () => {
  const imported = [
    { phone: '01000000061', doctorName: 'د. من الشيت', clinicName: '', specialty: '' },
    { phone: '01000000001', doctorName: 'اسم في الشيت', clinicName: '', specialty: '' },
  ]
  const both = buildCampaignAudience(clinics, [], DEFAULT_AUDIENCE_FILTERS, NOW, imported)
  assert.ok(both.find((m) => m.key === 'import:201000000061'))
  assert.equal(both.find((m) => m.phone === '201000000001').source, 'clinic')
  const only = buildCampaignAudience(clinics, requests, { ...DEFAULT_AUDIENCE_FILTERS, source: 'imported' }, NOW, imported)
  assert.deepEqual(only.map((m) => m.key).sort(), ['import:201000000001', 'import:201000000061'])
  const input = parseCreateCampaignInput({ name: 'a', message: 'x', senderClinicId: 'c1', filters: { source: 'imported' }, imported, selectedKeys: ['import:201000000061'] }, NOW)
  assert.equal(input.imported.length, 2)
  assert.deepEqual(input.selectedKeys, ['import:201000000061'])
  assert.equal(input.filters.source, 'imported')
})

test('spintax: seeded, stable per doctor, varies across doctors, leaves variables alone', () => {
  const t = '{أهلاً|مرحباً|السلام عليكم} د. {doctor_name}، {عندنا عرض|في عرض جديد} {ليك|لحضرتك}'
  assert.equal(countCampaignVariants(t), 12)
  assert.equal(countCampaignVariants('بدون تنويع {doctor_name}'), 1)
  const a = spinCampaignText(t, 'cmp_1_201000000001')
  assert.equal(a, spinCampaignText(t, 'cmp_1_201000000001'), 'same seed, same text (safe retries)')
  assert.ok(a.includes('{doctor_name}'))
  assert.ok(!/\{[^{}]*\|/.test(a))
  const outs = new Set(Array.from({ length: 40 }, (_, i) => spinCampaignText(t, `cmp_1_2010000000${i}`)))
  assert.ok(outs.size >= 4, `expected several variants, got ${outs.size}`)
  assert.equal(spinCampaignText('{a|{b|c}}', 's').length, 1, 'nested groups resolve')
  assert.deepEqual(unknownCampaignTokens(t), [])
  const rendered = renderCampaignMessage(t, { doctorName: 'د. تجربة', clinicName: 'x', phone: '201000000001' }, { seed: 'k' })
  assert.ok(rendered.includes('تجربة') && !rendered.includes('{') && !rendered.includes('|'))
})

test('campaign messages use different wording per doctor and the owner number config', async () => {
  const msg = '{أهلاً|مرحباً|السلام عليكم|إزيك} {يا دكتور|د.} {doctor_name}'
  const { sends, deps } = memoryDeps({
    'doctor_campaigns/cmp_spin': campaignDoc({ message: msg, senderClinicId: 'platform-owner' }),
    'platform_whatsapp/owner': { sessionId: 'sess-owner', senderNumber: '201555555555', sessionStatus: 'connected' },
  }, () => ({ ok: true, mode: 'live', messageId: 'm' }))
  await processDoctorCampaign('cmp_spin', { maxMessages: 4, budgetMs: 60_000 }, deps)
  assert.equal(sends.length, 4)
  assert.ok(sends.every((s) => s.clinicId === 'platform-owner' && s.persistedConfig?.sessionId === 'sess-owner'))
  assert.ok(new Set(sends.map((s) => s.message.split('\n')[0])).size > 1, 'not every doctor gets the same text')
})

test('doctor reset code goes on WhatsApp from the owner number, then the clinic number', async () => {
  const calls = []
  const ok = await sendDoctorResetOtpWhatsApp({ clinicId: 'c1', phone: '01000000001', otp: '123456', deps: {
    sendPlatform: async (p) => { calls.push(['platform', p]); return { ok: true, mode: 'live' } },
    sendClinic: async (p) => { calls.push(['clinic', p]); return { ok: true, mode: 'live' } },
    read: async () => null,
  } })
  assert.equal(ok, true)
  assert.deepEqual(calls.map((c) => c[0]), ['platform'])
  assert.ok(calls[0][1].message.includes('123456'))

  calls.length = 0
  const viaClinic = await sendDoctorResetOtpWhatsApp({ clinicId: 'c1', phone: '01000000001', otp: '123456', deps: {
    sendPlatform: async (p) => { calls.push(['platform', p]); return { ok: false, mode: 'live', errorClass: 'disconnected' } },
    sendClinic: async (p) => { calls.push(['clinic', p]); return { ok: true, mode: 'live' } },
    read: async (path) => (path === 'clinic_whatsapp_configs/c1' ? { sessionId: 'sess-c1' } : null),
  } })
  assert.equal(viaClinic, true)
  assert.deepEqual(calls.map((c) => c[0]), ['platform', 'clinic'])
  assert.equal(calls[1][1].persistedConfig.sessionId, 'sess-c1')

  const none = await sendDoctorResetOtpWhatsApp({ clinicId: 'c1', phone: '01000000001', otp: '123456', deps: {
    sendPlatform: async () => ({ ok: false }), sendClinic: async () => ({ ok: true }), read: async () => null,
  } })
  assert.equal(none, false, 'no linked number: caller falls back to email')
  assert.equal(await sendDoctorResetOtpWhatsApp({ clinicId: 'c1', phone: '0100', otp: 'abc' }), false)
  assert.ok(doctorResetOtpMessage('654321').includes('654321'))
})

test('patient forgot-password code is sent from the clinic own WhatsApp number', async () => {
  const { readFile } = await import('node:fs/promises')
  const route = await readFile(new URL('../src/app/api/patient/forgot-password/send-otp/route.ts', import.meta.url), 'utf8')
  assert.match(route, /sendPatientCodeOnWhatsApp\(\{\s*clinicId/)
  const src = await readFile(new URL('../src/lib/server/patient-code-delivery.ts', import.meta.url), 'utf8')
  assert.match(src, /clinic_whatsapp_configs\/\$\{clinicId\}/)
  assert.match(src, /sendWpSenderMessage\(\{\s*clinicId/)
  assert.doesNotMatch(src, /sendFromPlatformNumber|platform-owner/)
})
