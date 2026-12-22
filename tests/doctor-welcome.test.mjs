import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_WELCOME_TEMPLATE, REVIEW_LINK, WELCOME_VARIABLES, renderWelcomeMessage, unknownWelcomeTokens } from '../src/lib/doctor-welcome.ts'

const doctor = {
  doctorName: 'د. أحمد سمير', clinicName: 'عيادة سمير', specialty: 'عظام', packageName: 'برو', expirationDate: '2027-01-31',
  slug: 'dr-samir', username: 'samir', password: 'Ab{username}$&9',
}

test('the standard welcome message carries both links, the sign-in details and ends with the review link', () => {
  const text = renderWelcomeMessage(DEFAULT_WELCOME_TEMPLATE, doctor)
  assert.match(text, /د\. أحمد سمير/)
  assert.doesNotMatch(text, /د\. د\./)
  assert.match(text, /^https:\/\/dr-samir\.yalla-clinic\.com$/m)
  assert.match(text, /^https:\/\/dr-samir\.yalla-clinic\.com\/admin$/m)
  assert.ok(text.includes('اسم المستخدم: samir'))
  assert.ok(text.endsWith(REVIEW_LINK))
})

test('a password is sent exactly as it is, even when it looks like a variable', () => {
  assert.equal(renderWelcomeMessage('{password}', doctor), doctor.password)
})

test('every offered variable is filled, and a mistyped one is reported', () => {
  const all = WELCOME_VARIABLES.map((v) => v.token).join('\n')
  assert.deepEqual(unknownWelcomeTokens(all), [])
  assert.doesNotMatch(renderWelcomeMessage(all, { ...doctor, password: 'x' }), /[{}]/)
  assert.deepEqual(unknownWelcomeTokens('{doctor_name} {pasword}'), ['{pasword}'])
  assert.deepEqual(unknownWelcomeTokens('{أهلاً|مرحباً}'), [])
})
