import test from 'node:test'
import assert from 'node:assert/strict'
import { computeAppointmentBill, billFields, hasExtendedBill } from '../src/lib/appointment-billing.ts'
import { resolveAppointmentFinancials } from '../src/lib/financial-reporting.ts'
import { evaluateDayAvailability, validateBookingAvailability, isBookingClosedForDate, getCairoDateString } from '../src/lib/bookingCapacity.ts'
import { computeShiftMetrics, buildShiftWhatsAppMessage } from '../src/lib/shift-report.ts'

const base = { id: 'a1', servicePrice: 300, originalPrice: 300, paymentStatus: 'unpaid', status: 'waiting' }

test('bill = consultation + internal services - per-service and invoice discounts', () => {
  const bill = computeAppointmentBill({
    ...base,
    extraServices: [
      { id: 'x1', name: 'حقنة', price: 50, discountAmount: 10 },
      { id: 'x2', name: 'رسم قلب', price: 150, discountAmount: 500 }, // capped at its price
    ],
    invoiceDiscount: { type: 'percentage', value: 10 },
  })
  assert.equal(bill.extrasGross, 200)
  assert.equal(bill.extrasDiscount, 160)
  assert.equal(bill.subtotal, 340)
  assert.equal(bill.invoiceDiscount.amount, 34)
  assert.equal(bill.netTotal, 306)
  assert.equal(bill.grossTotal, 500)
  assert.equal(bill.discountTotal, 194)
})

test('finance report counts the whole bill and what is still due on exit', () => {
  const bill = computeAppointmentBill({ ...base, extraServices: [{ id: 'x', name: 'غيار', price: 100, discountAmount: 0 }] })
  // Paid the consultation before the visit, the service is due on exit.
  const appt = { ...base, ...billFields(bill), paymentStatus: 'partial', collectedAmount: 300 }
  const fin = resolveAppointmentFinancials(appt)
  assert.equal(fin.grossPrice, 400)
  assert.equal(fin.netPrice, 400)
  assert.equal(fin.paidAmt, 300)
  assert.equal(fin.dueAmt, 100)
  assert.equal(hasExtendedBill(appt), true)
  // Collected on exit: the confirm route sets collectedAmount to the net total.
  const paid = resolveAppointmentFinancials({ ...appt, paymentStatus: 'paid', collectedAmount: 400 })
  assert.equal(paid.paidAmt, 400)
  assert.equal(paid.dueAmt, 0)
})

test('plain visits keep their old financial result', () => {
  const fin = resolveAppointmentFinancials({ ...base, paymentStatus: 'paid' })
  assert.equal(fin.netPrice, 300)
  assert.equal(fin.paidAmt, 300)
  assert.equal(hasExtendedBill(base), false)
})

test('"إغلاق الحجز اليوم" closes that date and sends patients to the next day', () => {
  const today = getCairoDateString()
  const branch = { id: 'b1', bookingClosedDates: [today] }
  assert.equal(isBookingClosedForDate(today, null, branch), true)
  const day = evaluateDayAvailability({ dateStr: today, clinic: {}, branch, limit: 0 })
  assert.equal(day.isSelectable, false)
  const v = validateBookingAvailability({ bookingDate: today, clinic: {}, branch, currentActiveBookings: 0 })
  assert.equal(v.isValid, false)
  assert.ok(v.nextAvailableDate && v.nextAvailableDate > today)
  assert.match(v.error, /اكتفت/)
})

test('shift metrics split money by payment method and subtract petty cash', () => {
  const m = computeShiftMetrics([
    { ...base, status: 'completed', paymentStatus: 'paid', paymentMethod: 'cash' },
    { ...base, id: 'a2', status: 'completed', paymentStatus: 'paid', paymentMethod: 'instapay' },
    { ...base, id: 'a3', status: 'waiting', paymentStatus: 'unpaid' },
    { ...base, id: 'a4', status: 'cancelled', paymentStatus: 'refunded', refundAmount: 300 },
  ], 50)
  assert.equal(m.cash, 300)
  assert.equal(m.instapay, 300)
  assert.equal(m.totalDue, 300)
  assert.equal(m.netCashHandover, 250)
  assert.equal(m.cancelledCount, 1)
  assert.equal(m.refunds, 300)
  const msg = buildShiftWhatsAppMessage({ clinicName: 'عيادة', branchName: 'الرئيسي', date: '2026-12-20', time: '9:00 م', staffName: 'سارة', metrics: m })
  assert.match(msg, /صافي الكاش المطلوب تسليمه: 250/)
})
