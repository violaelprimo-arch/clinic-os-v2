import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'

import {
  DEFAULT_LAB_SETTINGS, labDisplayName, labSheetUrl, normalizeLabSettings, paginateReport, splitReportText,
} from '../src/lib/lab-settings.ts'
import { clinicToForm, formToClinicPatch } from '../src/lib/owner-clinic-form.ts'

test('a clinic without lab settings keeps the defaults and its own name and sheet', () => {
  const clinic = { clinicName: 'عيادة الاختبار', prescriptionTemplateUrl: 'https://cdn.test/rx.png' }
  assert.deepEqual(normalizeLabSettings(undefined), DEFAULT_LAB_SETTINGS)
  assert.equal(labDisplayName(clinic), 'عيادة الاختبار')
  assert.equal(labSheetUrl(clinic, normalizeLabSettings(undefined).report), 'https://cdn.test/rx.png')
  assert.equal(labDisplayName({ ...clinic, labSettings: { name: ' معمل النيل ' } }), 'معمل النيل')
})

test('bad values are cleaned before they reach the printed page', () => {
  const s = normalizeLabSettings({
    logoUrl: 'javascript:alert(1)', stickerSize: 'huge',
    report: { mode: 'x', topSpace: 9999, sideSpace: -4, bottomSpace: '', accentColor: 'red;}', signatureUrl: 'data:text/html,x' },
  })
  assert.equal(s.logoUrl, '')
  assert.equal(s.stickerSize, 'thermal80')
  assert.equal(s.report.mode, 'standard')
  assert.equal(s.report.topSpace, 120)
  assert.equal(s.report.sideSpace, 0)
  assert.equal(s.report.bottomSpace, 25)
  assert.equal(s.report.accentColor, '')
  assert.equal(s.report.signatureUrl, '')
})

test('long reports split into pages without losing a row, and the signature is never alone', () => {
  const rows = Array.from({ length: 50 }, (_, id) => ({ id, height: 7 }))
  const pages = paginateReport(rows, 200, 30)
  assert.deepEqual(pages.flat().map((r) => r.id), rows.map((r) => r.id))
  for (const page of pages) assert.ok(page.length && page.reduce((s, r) => s + r.height, 0) <= 200)
  assert.ok(pages.at(-1).reduce((s, r) => s + r.height, 0) + 30 <= 200)
  assert.deepEqual(paginateReport([], 200, 30), [[]])

  const text = 'word '.repeat(400).trim()
  const parts = splitReportText(text)
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= 600))
  assert.equal(parts.join(' ').replace(/\s+/g, ' '), text)
})

test('the owner saves only the lab settings that changed', () => {
  const clinic = { id: 'c1', slug: 'demo', clinicName: 'A', packageName: 'P', labEnabled: true }
  const initial = clinicToForm(clinic, '2026-01-01')
  assert.equal('labSettings' in formToClinicPatch(initial, clinic, initial, null), false)
  const form = { ...initial, labSettings: { ...initial.labSettings, report: { ...initial.labSettings.report, mode: 'letterhead', topSpace: 60 } } }
  const patch = formToClinicPatch(form, clinic, initial, null)
  assert.deepEqual(Object.keys(patch), ['labSettings'])
  assert.equal(patch.labSettings.report.topSpace, 60)
})

test('lab settings stay in the owner\'s hands and reach the staff who print', () => {
  const policy = readFileSync('src/lib/clinic-credential-policy.ts', 'utf8')
  assert.equal(/labSettings/.test(policy), false)
  assert.match(readFileSync('src/lib/server/clinic-staff-profile.ts', 'utf8'), /'labSettings'/)
  assert.match(readFileSync('src/app/api/clinic/[slug]/lab/route.ts', 'utf8'), /autoSendResults/)
})
