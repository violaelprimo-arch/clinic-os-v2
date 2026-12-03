import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { normalizeBookingPageConfig } from '../src/lib/booking-page-config.ts'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')

test('map off stays off through booking config normalization', () => {
  assert.equal(normalizeBookingPageConfig({ showLocation: false }).showLocation, false)
  assert.equal(normalizeBookingPageConfig({ showLocation: true }).showLocation, true)
  assert.equal(normalizeBookingPageConfig({}).showLocation, true)
})

test('the real patient page, owner preview and page editor share one map toggle', () => {
  const landing = read('src/components/clinic/PremiumLanding.tsx')
  const editor = read('src/components/clinic/BookingPageEditor.tsx')
  const iframe = read('src/app/clinic-preview/page.tsx')
  const owner = read('src/app/owner/OwnerDashboardClient.tsx')
  assert.ok(landing.includes('{cfg.showLocation && ('))
  assert.ok(editor.includes("updateField('showLocation', checked)"))
  assert.ok(iframe.includes('<PremiumLanding clinic={draft}'))
  assert.ok(owner.includes('<OwnerClinicPreviewDialog'))
  assert.ok(owner.includes("bookingPageConfig: normalizeBookingPageConfig(ownerBookingPageConfig)"))
  assert.ok(!owner.includes('هذه معاينة للهوية والمحتوى وليست نسخة تشغيلية'))
})

test('preview messages are same-origin and cannot submit an appointment', () => {
  const iframe = read('src/app/clinic-preview/page.tsx')
  const dialog = read('src/components/owner/OwnerClinicPreviewDialog.tsx')
  assert.ok(iframe.includes('event.origin !== window.location.origin'))
  assert.ok(iframe.includes('event.source !== window.parent'))
  assert.ok(iframe.includes('[&_button]:pointer-events-none'))
  assert.ok(dialog.includes("postMessage({"))
  assert.ok(dialog.includes("device === 'mobile'"))
})

test('owner saves are synchronized through verified backend to Cloudflare public metadata', () => {
  const api = read('src/app/api/owner/clinics/sync-public/route.ts')
  const owner = read('src/app/owner/OwnerDashboardClient.tsx')
  assert.ok(api.includes('await requireOwner(req)'))
  assert.ok(api.includes("await readDocument(`clinics/${clinicId}`)"))
  assert.ok(api.includes('updateClinicMetaInRoom({ clinicId, clinic })'))
  assert.ok(api.includes('if (!result?.ok)'))
  assert.ok(owner.includes('await syncPublicClinicSettings(editingId)'))
  assert.ok(owner.includes('await syncPublicClinicSettings(newDoc.id)'))
})
