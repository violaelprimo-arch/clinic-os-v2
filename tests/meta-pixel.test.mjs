import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { META_PIXEL_ID, isMetaPixelHost, startMetaPixel, trackTrialLead } from '../src/lib/meta-pixel.ts'
import { securityHeaders } from '../src/lib/security-headers.ts'

function fakeBrowser(hostname) {
  const scripts = []
  globalThis.window = { location: { hostname } }
  globalThis.document = { createElement: () => ({}), head: { appendChild: (s) => scripts.push(s) } }
  return scripts
}
test.afterEach(() => { delete globalThis.window; delete globalThis.document })

test('the pixel runs on the main site only, never on clinic or local addresses', () => {
  assert.equal(isMetaPixelHost('yalla-clinic.com'), true)
  assert.equal(isMetaPixelHost('www.yalla-clinic.com'), true)
  for (const host of ['demo-a.yalla-clinic.com', 'localhost', 'yalla-clinic.com.evil.example']) {
    assert.equal(isMetaPixelHost(host), false)
    const scripts = fakeBrowser(host)
    startMetaPixel()
    trackTrialLead('T-1')
    assert.equal(scripts.length, 0)
    assert.equal(globalThis.window.fbq, undefined)
  }
})

test('one script, automatic collection off, and a lead without any form data', () => {
  const scripts = fakeBrowser('yalla-clinic.com')
  startMetaPixel()
  startMetaPixel()
  trackTrialLead('T-1')
  assert.equal(scripts.length, 1)
  const { fbq } = globalThis.window
  assert.equal(fbq.disablePushState, true)
  assert.deepEqual(fbq.queue, [
    ['set', 'autoConfig', false, META_PIXEL_ID],
    ['init', META_PIXEL_ID],
    ['track', 'PageView'],
    ['track', 'PageView'],
    ['track', 'Lead', {}, { eventID: 'trial-T-1' }],
  ])
})

test('only the trial page loads the pixel, and the browser is allowed to', () => {
  const users = execSync("grep -rl \"lib/meta-pixel'\" src").toString().trim().split('\n')
  assert.deepEqual(users, ['src/components/landing/JoinTrialPage.tsx'])
  assert.doesNotMatch(readFileSync('src/components/landing/JoinTrialPage.tsx', 'utf8'), /trackTrialLead\([^)]*(phone|email|doctorName|clinicName)/)
  const csp = securityHeaders().find(({ key }) => key === 'Content-Security-Policy').value
  assert.match(csp, /script-src [^;]*https:\/\/connect\.facebook\.net/)
  assert.match(csp, /connect-src [^;]*https:\/\/www\.facebook\.com/)
})
