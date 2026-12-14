import test from 'node:test'
import assert from 'node:assert/strict'
import { findDrugInteractions, matchDrugGroups } from '../src/lib/drug-interactions.ts'
import {
  buildLastVisitSummary,
  buildVitalsSeries,
  summarizeLabResult,
  computeQueuePace,
  tallyFrequentDrugs,
} from '../src/lib/doctor-case-history.ts'
import { tidyClinicalDictation } from '../src/lib/clinicalDictation.ts'
import { formatPhoneForDisplay } from '../src/lib/countryPhoneHelper.ts'

test('interactions: warfarin + NSAID brand is a major bleeding warning (Latin and Arabic names)', () => {
  const latin = findDrugInteractions(['Marevan 5mg', 'Cataflam 50mg'], true)
  assert.equal(latin.length, 1)
  assert.equal(latin[0].severity, 'major')
  const arabic = findDrugInteractions(['ماريفان ٥', 'بروفين ٤٠٠'], false)
  assert.equal(arabic.length, 1)
  assert.match(arabic[0].message, /bleeding/i)
})

test('interactions: sildenafil + nitrate, clarithromycin + atorvastatin, SSRI + tramadol', () => {
  assert.equal(findDrugInteractions(['Viagra 50', 'Isordil 10'], false)[0].severity, 'major')
  assert.equal(findDrugInteractions(['Klacid 500', 'Lipitor 20'], false)[0].severity, 'major')
  assert.equal(findDrugInteractions(['Cipralex 10', 'Tramal 50'], false)[0].severity, 'major')
})

test('interactions: two NSAIDs or two paracetamol brands are flagged as duplicates', () => {
  const dup = findDrugInteractions(['Brufen 400', 'Voltaren 50'], false)
  assert.ok(dup.some((d) => d.kind === 'duplicate'))
  assert.ok(findDrugInteractions(['Panadol Extra', 'Cetal 500'], false).some((d) => d.kind === 'duplicate'))
})

test('interactions: safe combinations and short-name look-alikes stay quiet', () => {
  assert.deepEqual(findDrugInteractions(['Augmentin 1g', 'Panadol 500', 'Omeprazole 20'], false), [])
  // "rivo" (aspirin brand) must not match Rivotril, "ator" must not match "Atorvastatin" twice.
  assert.ok(!matchDrugGroups('Rivotril 0.5').includes('aspirin'))
  assert.deepEqual(matchDrugGroups('Atorvastatin 20'), ['statin_cyp3a4'])
})

test('case history: last visit skips the current appointment and cancelled visits', () => {
  const visits = [
    { id: 'now', date: '2026-12-14', status: 'in_progress' },
    { id: 'a', date: '2026-10-02', status: 'completed', diagnosis: 'GERD', drugs: [{ name: 'Omeprazole' }, 'Gaviscon'] },
    { id: 'b', date: '2026-11-01', status: 'cancelled', diagnosis: 'x' },
    { id: 'c', date: '2026-08-01', status: 'completed', diagnosis: 'old' },
  ]
  const last = buildLastVisitSummary(visits, 'now')
  assert.equal(last.appointmentId, 'a')
  assert.deepEqual(last.drugs, ['Omeprazole', 'Gaviscon'])
  assert.equal(buildLastVisitSummary([], 'now'), null)
})

test('case history: vitals series is oldest→newest, one point per day, numbers only', () => {
  const s = buildVitalsSeries([
    { date: '2026-10-02', status: 'completed', vitalSigns: { bloodPressureSystolic: '130', bloodPressureDiastolic: '85', weightKg: '82' } },
    { date: '2026-08-01', status: 'completed', vitalSigns: { bloodPressureSystolic: '140', bloodPressureDiastolic: '90' } },
    { date: '2026-09-01', status: 'completed', vitalSigns: {} },
  ])
  assert.deepEqual(s.map((p) => p.date), ['2026-08-01', '2026-10-02'])
  assert.equal(s[1].weight, 82)
  assert.equal(s[0].weight, null)
})

test('lab summary puts abnormal rows first with arrows', () => {
  const sum = summarizeLabResult({
    approvedAt: '2026-11-20T10:00:00Z',
    testNames: ['CBC'],
    rows: [
      { parameter: 'WBC', value: '7', unit: '10^3/uL', flag: 'normal' },
      { parameter: 'Hb', value: '9.8', unit: 'g/dL', flag: 'low' },
    ],
  })
  assert.equal(sum.date, '2026-11-20')
  assert.equal(sum.abnormalCount, 1)
  assert.equal(sum.highlights[0], 'Hb 9.8 g/dL ↓')
})

test('queue pace: over-average minutes, remaining time and longest wait', () => {
  const now = Date.parse('2026-12-14T12:00:00Z')
  const pace = computeQueuePace({
    avgConsultMin: 10,
    currentElapsedMin: 16,
    waitingCreatedAt: ['2026-12-14T11:10:00Z', '2026-12-14T11:40:00Z', null],
    nowMs: now,
  })
  assert.equal(pace.overByMin, 6)
  assert.equal(pace.waitingCount, 3)
  assert.equal(pace.remainingMin, 30)
  assert.equal(pace.longestWaitMin, 50)
})

test('frequent drugs: counts names case-insensitively and keeps the usual dose', () => {
  const top = tallyFrequentDrugs([
    { drugs: [{ name: 'Panadol 500', dosage: 'قرص كل 8 ساعات', duration: '5 أيام' }, { name: 'Augmentin 1g', dosage: 'قرص كل 12 ساعة' }] },
    { drugs: [{ name: 'panadol 500', dosage: 'قرص كل 8 ساعات', duration: '3 أيام' }] },
    { drugs: [{ name: 'PANADOL 500', dosage: 'قرص عند اللزوم', duration: '5 أيام' }] },
  ], 10)
  assert.equal(top[0].name, 'Panadol 500')
  assert.equal(top[0].count, 3)
  assert.equal(top[0].dosage, 'قرص كل 8 ساعات')
  assert.equal(top[0].duration, '5 أيام')
})

test('dictation tidy: fillers out, punctuation, abbreviations; drops stay drops', () => {
  assert.equal(
    tidyClinicalDictation('يعني المريض عنده جي اي ار دي فاصلة و اتش بايلوري', 'ar-EG'),
    'المريض عنده GERD، و H. pylori',
  )
  assert.equal(tidyClinicalDictation('نقطة في كل عين مرتين', 'ar-EG'), 'نقطة في كل عين مرتين')
  assert.equal(
    tidyClinicalDictation('um patient has uti comma for a period of 5 days new line repeat cbc', 'en-US'),
    'Patient has UTI, for a period of 5 days\nRepeat CBC',
  )
})

test('formatPhoneForDisplay shows Egyptian mobiles in local form and keeps masks', () => {
  assert.equal(formatPhoneForDisplay('+201121320507'), '0112 132 0507')
  assert.equal(formatPhoneForDisplay('201557540188'), '0155 754 0188')
  assert.equal(formatPhoneForDisplay('00201011112222'), '0101 111 2222')
  assert.equal(formatPhoneForDisplay('01011112222'), '0101 111 2222')
  assert.equal(formatPhoneForDisplay('+966501234567'), '+966501234567')
  assert.equal(formatPhoneForDisplay('010****2222'), '010****2222')
  assert.equal(formatPhoneForDisplay(''), '')
})
