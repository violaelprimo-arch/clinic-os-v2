import test from 'node:test'
import assert from 'node:assert/strict'
import { translateArabic } from '../src/lib/server/machine-translate.ts'

const answer = (body, status = 200) => async (_url, init) => {
  answer.sent = new URLSearchParams(init.body).getAll('q')
  return new Response(JSON.stringify(body), { status })
}

test('texts go in one request and come back matched in order', async () => {
  const out = await translateArabic(['كشف', 'عيادة & أشعة'], answer(['Checkup', 'Clinic & X-ray']))
  assert.deepEqual(answer.sent, ['كشف', 'عيادة & أشعة'])
  assert.deepEqual(out, [{ ar: 'كشف', en: 'Checkup' }, { ar: 'عيادة & أشعة', en: 'Clinic & X-ray' }])
})

test('answers with Arabic left, or a changed {variable}, are not used', async () => {
  const out = await translateArabic(['كشف', 'أهلاً {name}', 'متابعة'], answer(['كشف', 'Hello {the name}', 'Follow-up']))
  assert.deepEqual(out, [{ ar: 'متابعة', en: 'Follow-up' }])
})

test('a refused or incomplete answer fails, so it is tried again later', async () => {
  await assert.rejects(translateArabic(['كشف'], answer({}, 429)), /TRANSLATE_HTTP_429/)
  await assert.rejects(translateArabic(['كشف', 'متابعة'], answer(['Checkup'])), /TRANSLATE_BAD_ANSWER/)
})
