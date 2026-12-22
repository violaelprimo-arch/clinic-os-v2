import test from 'node:test'
import assert from 'node:assert/strict'
import { isSlugTaken, isValidClinicSlug, movedClinicUrl, slugHistoryAfterChange } from '../src/lib/clinic-slug.ts'

test('a clinic link is a plain subdomain and never a platform one', () => {
  for (const ok of ['dr-ahmed', 'a', 'clinic2']) assert.equal(isValidClinicSlug(ok), true, ok)
  for (const bad of ['', '-a', 'a-', 'A', 'dr.ahmed', 'د-احمد', 'owner', 'www', 'api', 'book', 'a'.repeat(64)]) {
    assert.equal(isValidClinicSlug(bad), false, bad)
  }
})

test('a link used by another clinic, now or before, is taken; the clinic may take its own back', () => {
  const clinics = [{ id: '1', slug: 'new', previousSlugs: ['old'] }, { id: '2', slug: 'other' }]
  assert.equal(isSlugTaken('new', clinics, '2'), true)
  assert.equal(isSlugTaken('old', clinics, '2'), true)
  assert.equal(isSlugTaken('old', clinics, '1'), false)
  assert.equal(isSlugTaken('free', clinics), false)
})

test('every earlier link is remembered, except the one in use', () => {
  assert.deepEqual(slugHistoryAfterChange({ slug: 'a' }, 'b'), ['a'])
  assert.deepEqual(slugHistoryAfterChange({ slug: 'b', previousSlugs: ['a'] }, 'c'), ['a', 'b'])
  assert.deepEqual(slugHistoryAfterChange({ slug: 'b', previousSlugs: ['a'] }, 'a'), ['b'])
})

test('old addresses keep their page and query on the new link', () => {
  const url = (pathname, search = '') => ({ protocol: 'https:', pathname, search })
  assert.equal(
    movedClinicUrl(url('/prescription/7', '?t=x'), 'old.yalla-clinic.com', { subdomain: 'old', subdomainTo: 'new' }),
    'https://new.yalla-clinic.com/prescription/7?t=x')
  assert.equal(
    movedClinicUrl(url('/clinic/old/track/1'), 'yalla-clinic.com', { path: 'old', pathTo: 'new' }),
    'https://yalla-clinic.com/clinic/new/track/1')
  assert.equal(
    movedClinicUrl(url('/api/clinic/old/settings'), 'new.yalla-clinic.com', { path: 'old', pathTo: 'new' }),
    'https://new.yalla-clinic.com/api/clinic/new/settings')
  assert.equal(movedClinicUrl(url('/'), 'new.yalla-clinic.com', { subdomain: 'new' }), null)
})
