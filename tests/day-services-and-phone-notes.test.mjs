import test from 'node:test'
import assert from 'node:assert/strict'
import {
  evaluateDayAvailability,
  validateBookingAvailability,
  findNearestAvailableDate,
  serviceDaysLabel,
  clinicServiceIdOf,
} from '../src/lib/bookingCapacity.ts'
import { readClinicPhoneEntries, clinicPhoneNote } from '../src/lib/clinic-phones.ts'

// 2027-01-01 is a Friday. "Now" = Thursday 2026-12-31 08:00 Cairo.
const NOW = new Date('2026-12-31T06:00:00Z')
const day = (id, extra = {}) => ({ id, isOpen: true, start: '09:00', end: '22:00', ...extra })
const clinic = {
  services: [{ id: '1', name: 'كشف' }, { id: '3', name: 'طوارئ' }],
  weeklySchedule: [
    day('saturday'), day('sunday'), day('monday'), day('tuesday'), day('wednesday'),
    day('thursday', { serviceIds: ['1'] }),
    day('friday', { serviceIds: ['3'] }),
  ],
}

test('a service the doctor did not pick for that weekday is not bookable', () => {
  const fri = evaluateDayAvailability({ dateStr: '2027-01-01', clinic, limit: 0, customNowDate: NOW, serviceId: '1' })
  assert.equal(fri.status, 'service_unavailable')
  assert.equal(fri.isSelectable, false)
  const friEmergency = evaluateDayAvailability({ dateStr: '2027-01-01', clinic, limit: 0, customNowDate: NOW, serviceId: '3' })
  assert.equal(friEmergency.isSelectable, true)
  // No service given (e.g. lab bookings) = old behaviour.
  assert.equal(evaluateDayAvailability({ dateStr: '2027-01-01', clinic, limit: 0, customNowDate: NOW }).isSelectable, true)
  // Days with no list stay open to every service.
  assert.equal(evaluateDayAvailability({ dateStr: '2027-01-02', clinic, limit: 0, customNowDate: NOW, serviceId: '3' }).isSelectable, true)
})

test('server validation rejects it and suggests the next day that offers the service', () => {
  const res = validateBookingAvailability({ bookingDate: '2027-01-01', clinic, currentActiveBookings: 0, customNowDate: NOW, serviceId: '1' })
  assert.equal(res.isValid, false)
  assert.equal(res.status, 'service_unavailable')
  assert.match(res.error, /الخدمة المختارة غير متاحة/)
  assert.equal(res.nextAvailableDate, '2027-01-02')
  const nearest = findNearestAvailableDate({ requestedDateStr: '2026-12-31', limit: 0, clinic, customNowDate: NOW, serviceId: '3' })
  assert.equal(nearest.nearestDateStr, '2027-01-01')
})

test('booking shows the days a limited service is offered', () => {
  assert.equal(serviceDaysLabel(clinic.weeklySchedule, '3', true), 'السبت، الأحد، الإثنين، الثلاثاء، الأربعاء، الجمعة')
  const onlyFri = clinic.weeklySchedule.map((d) => (d.id === 'friday' ? d : { ...d, serviceIds: ['1'] }))
  assert.equal(serviceDaysLabel(onlyFri, '3', false), 'Friday')
  assert.equal(serviceDaysLabel(onlyFri, '1', true), 'السبت، الأحد، الإثنين، الثلاثاء، الأربعاء، الخميس')
  assert.equal(serviceDaysLabel([day('monday')], '1', true), '')
})

test('reschedule only checks real clinic services (lab bookings untouched)', () => {
  assert.equal(clinicServiceIdOf({ serviceId: '3' }, clinic), '3')
  assert.equal(clinicServiceIdOf({ serviceId: 'lab_cbc' }, clinic), undefined)
  assert.equal(clinicServiceIdOf({}, clinic), undefined)
})

test('clinic phone numbers keep a note each and fall back to old fields', () => {
  const c = { clinicPhoneEntries: [{ phone: '01012345678', note: 'للطوارئ فقط' }, { phone: '01198765432', note: '' }] }
  assert.deepEqual(readClinicPhoneEntries(c).map((e) => e.note), ['للطوارئ فقط', ''])
  assert.equal(clinicPhoneNote(c, '+20 101 234 5678'), 'للطوارئ فقط')
  assert.equal(clinicPhoneNote(c, '01198765432'), '')
  assert.deepEqual(readClinicPhoneEntries({ clinicPhones: ['0100'], clinicPhone: '0200' }), [{ phone: '0100', note: '' }])
  assert.deepEqual(readClinicPhoneEntries({ clinicPhone: '0200' }), [{ phone: '0200', note: '' }])
})
