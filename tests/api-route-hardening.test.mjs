import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, access } from 'node:fs/promises'
import {
  resolveImageProxyTarget,
  normalizeImageContentType,
} from '../src/lib/image-proxy-policy.ts'

const origin = 'https://dr-test.yalla-clinic.com'
const bucketUrl = 'https://firebasestorage.googleapis.com/v0/b/clinic-os-d2d1b.firebasestorage.app/o/logos%2Fa.png?alt=media&token=x'

test('image proxy allows our own storage bucket and same-origin static images', () => {
  assert.ok(resolveImageProxyTarget(bucketUrl, origin))
  assert.ok(resolveImageProxyTarget('/logo.png', origin))
  assert.ok(resolveImageProxyTarget('https://yalla-clinic.com/brand.png', origin))
  assert.ok(resolveImageProxyTarget('https://storage.googleapis.com/clinic-os-d2d1b.appspot.com/a.jpg', origin))
})

test('image proxy rejects arbitrary hosts, other buckets, internal addresses and API loops', () => {
  for (const url of [
    'https://evil.example.com/a.png',
    'http://169.254.169.254/latest/meta-data/',
    'http://localhost:8080/a.png',
    'https://firebasestorage.googleapis.com/v0/b/someone-else.appspot.com/o/a.png',
    'https://storage.googleapis.com/other-bucket/a.png',
    '/api/patient/record',
    'https://yalla-clinic.com/api/owner/platform-config',
    'https://user:pass@firebasestorage.googleapis.com/v0/b/clinic-os-d2d1b.firebasestorage.app/o/a.png',
    'ftp://firebasestorage.googleapis.com/a.png',
    'https://yalla-clinic.com.evil.com/a.png',
  ]) {
    assert.equal(resolveImageProxyTarget(url, origin), null, url)
  }
})

test('image proxy honours explicitly configured extra hosts only', () => {
  assert.ok(resolveImageProxyTarget('https://cdn.example.org/a.png', origin, { extraHosts: 'cdn.example.org' }))
  assert.equal(resolveImageProxyTarget('https://cdn.example.org/a.png', origin), null)
})

test('image proxy relays only image content types', () => {
  assert.equal(normalizeImageContentType('image/png; charset=binary'), 'image/png')
  assert.equal(normalizeImageContentType('text/html'), null)
  assert.equal(normalizeImageContentType('application/json'), null)
  assert.equal(normalizeImageContentType(null), null)
})

test('image proxy route sends no wildcard CORS header', async () => {
  const src = await readFile(new URL('../src/app/api/image-proxy/route.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(src, /Access-Control-Allow-Origin/)
  assert.match(src, /resolveImageProxyTarget/)
})

test('AI routes use server-side Firestore REST, not the client SDK', async () => {
  for (const file of ['chat', 'ai-train']) {
    const src = await readFile(new URL(`../src/app/api/${file}/route.ts`, import.meta.url), 'utf8')
    assert.doesNotMatch(src, /from ['"]firebase\/firestore['"]/, file)
    assert.doesNotMatch(src, /from ['"]@\/lib\/firebase['"]/, file)
  }
})

test('AI training route requires signed-in clinic staff for the requested slug', async () => {
  const src = await readFile(new URL('../src/app/api/ai-train/route.ts', import.meta.url), 'utf8')
  assert.match(src, /getCurrentClinicStaff\(request, slug\)/)
  assert.match(src, /status: 401/)
})

test('public chat route ignores client-supplied knowledge and reserves quota atomically', async () => {
  const src = await readFile(new URL('../src/app/api/chat/route.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(src, /body\??\.aiKnowledge/)
  assert.match(src, /runFirestoreTransaction/)
  assert.match(src, /isClinicFeatureEnabled\(clinic, 'ai'\)/)
})

test('legacy unauthenticated Meta WhatsApp send route is removed', async () => {
  await assert.rejects(access(new URL('../src/app/api/whatsapp/send/route.ts', import.meta.url)))
})
