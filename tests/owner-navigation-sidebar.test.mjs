import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  OWNER_NAVIGATION_SECTIONS,
  ALL_OWNER_NAV_ITEMS,
  OWNER_EDITOR_PAGE,
  parseOwnerTab,
} from '../src/components/owner/OwnerNavigationConfig.ts'

const dashboard = readFileSync(new URL('../src/app/owner/OwnerDashboardClient.tsx', import.meta.url), 'utf8')

test('owner menu has four groups: overview, clinics & subscriptions, marketing, settings', () => {
  assert.deepEqual(
    OWNER_NAVIGATION_SECTIONS.map((s) => s.id),
    ['overview', 'platform', 'marketing', 'settings'],
  )
  for (const section of OWNER_NAVIGATION_SECTIONS) {
    assert.ok(section.titleAr && section.titleEn, `section ${section.id} needs AR and EN titles`)
  }
})

test('every owner page is one menu item, in a fixed order', () => {
  assert.deepEqual(
    ALL_OWNER_NAV_ITEMS.map((i) => i.id),
    ['home', 'clinics', 'clinic-requests', 'doctors', 'packages', 'features', 'landing', 'whatsapp', 'campaigns', 'referrals', 'settings'],
  )
})

test('every menu item has a label and a one-line hint in Arabic and English', () => {
  for (const item of ALL_OWNER_NAV_ITEMS) {
    for (const key of ['labelAr', 'labelEn', 'hintAr', 'hintEn']) {
      assert.ok(String(item[key] || '').trim(), `${item.id}.${key} is empty`)
    }
    assert.doesNotMatch(item.labelEn + item.hintEn, /[؀-ۿ]/, `${item.id} English text has Arabic letters`)
  }
})

test('join requests show the new-requests badge', () => {
  const requests = ALL_OWNER_NAV_ITEMS.find((i) => i.id === 'clinic-requests')
  assert.equal(requests.showBadge, true)
})

test('the clinic editor and the backup are not menu items (no menu button opens a random clinic)', () => {
  const ids = ALL_OWNER_NAV_ITEMS.map((i) => i.id)
  assert.ok(!ids.includes('add'))
  assert.ok(!ids.includes('backup'))
  assert.equal(OWNER_EDITOR_PAGE.parent, 'clinics')
})

test('every menu page is rendered by the dashboard', () => {
  for (const item of ALL_OWNER_NAV_ITEMS) {
    assert.ok(dashboard.includes(`activeTab === '${item.id}'`), `no screen renders tab ${item.id}`)
  }
  assert.ok(dashboard.includes("activeTab === 'add'"), 'clinic editor must render')
})

test('?tab= deep links: known pages, aliases, unknown values and the editor on first load', () => {
  assert.equal(parseOwnerTab(null), 'home')
  assert.equal(parseOwnerTab(''), 'home')
  assert.equal(parseOwnerTab('clinics'), 'clinics')
  assert.equal(parseOwnerTab('campaigns'), 'campaigns')
  assert.equal(parseOwnerTab('requests'), 'clinic-requests')
  assert.equal(parseOwnerTab('billing'), 'doctors')
  assert.equal(parseOwnerTab('nope'), 'home')
  assert.equal(parseOwnerTab('add'), 'add')
  // A reload loses the unsaved form, so the editor URL opens the clinics list.
  assert.equal(parseOwnerTab('add', true), 'clinics')
})

test('"Add clinic" starts from an empty form, never from the clinic edited before', () => {
  const start = dashboard.slice(dashboard.indexOf('const startNewClinic'), dashboard.indexOf('const cancelEdit'))
  assert.match(start, /setEditingId\(null\)/)
  assert.match(start, /populateClinicForm\(\{\}\)/)
  assert.doesNotMatch(dashboard, /onClick=\{\(\) => \{\s*setEditingId\(null\)\s*setActiveTab\('add'\)/)
})

test('error toasts keep the error text in both languages', () => {
  // `isRtl ? 'A: ' : 'B: ' + err.message` drops the message in Arabic.
  assert.doesNotMatch(dashboard, /isRtl \? '[^']*' : '[^']*' \+ err/)
})
