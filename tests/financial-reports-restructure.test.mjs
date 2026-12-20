// tests/financial-reports-restructure.test.mjs
// Period comparison, insights, payment-status and per-service / per-test
// breakdowns added to the unified financial report.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

import {
  buildUnifiedFinancialReport,
  getPreviousPeriodRange,
  percentChange,
} from '../src/lib/financial-reporting.ts'

const appt = (over) => ({
  clinic_id: 'c1',
  branch_id: 'main',
  status: 'completed',
  serviceName: 'كشف',
  paymentMethod: 'cash',
  ...over,
})

const appointments = [
  // Current period: 2026-12-08 .. 2026-12-14
  appt({ id: 'a1', date: '2026-12-08', servicePrice: 300, netTotal: 300, paymentStatus: 'paid' }),
  appt({ id: 'a2', date: '2026-12-08', originalPrice: 300, netTotal: 250, discountApplied: 50, paymentStatus: 'paid', paymentMethod: 'instapay' }),
  appt({ id: 'a3', date: '2026-12-09', serviceName: 'استشارة', servicePrice: 200, netTotal: 200, paymentStatus: 'unpaid' }),
  appt({ id: 'a4', date: '2026-12-10', serviceName: 'استشارة', servicePrice: 200, netTotal: 200, paymentStatus: 'partial', paidAmount: 50 }),
  appt({ id: 'a5', date: '2026-12-10', servicePrice: 300, netTotal: 300, paymentStatus: 'pending_verification', paymentMethod: 'wallet' }),
  // Deleted from the finance report (PR 58): must not count anywhere.
  appt({ id: 'a6', date: '2026-12-11', servicePrice: 900, netTotal: 900, paymentStatus: 'paid', financeRemoved: true }),
  // Previous period: 2026-12-01 .. 2026-12-07
  appt({ id: 'p1', date: '2026-12-03', servicePrice: 300, netTotal: 300, paymentStatus: 'paid' }),
  appt({ id: 'p2', date: '2026-12-05', servicePrice: 300, netTotal: 300, paymentStatus: 'paid' }),
]

const expenses = [
  { id: 'e1', clinicId: 'c1', branchId: 'main', category: 'rent', amount: 100, expenseDate: '2026-12-09', isPaid: true, status: 'active' },
]

const labOrders = [
  {
    id: 'l1', clinicId: 'c1', branchId: 'main', status: 'delivered', orderDate: '2026-12-09',
    totalPrice: 150, paidAmount: 150, paymentStatus: 'paid', suppliesConsumptionCost: 20,
    tests: [{ testName: 'CBC', price: 100 }, { testName: 'ESR', price: 50 }],
  },
]

const build = (fromDate, toDate) =>
  buildUnifiedFinancialReport({ appointments, expenses, purchases: [], labOrders, fromDate, toDate, branchId: 'all' })

test('previous period has the same length and ends the day before', () => {
  assert.deepEqual(getPreviousPeriodRange('2026-12-08', '2026-12-14'), { from: '2026-12-01', to: '2026-12-07' })
  assert.deepEqual(getPreviousPeriodRange('2026-12-16', '2026-12-16'), { from: '2026-12-15', to: '2026-12-15' })
  // Month boundary + leap year
  assert.deepEqual(getPreviousPeriodRange('2028-03-01', '2028-03-31'), { from: '2028-01-30', to: '2028-02-29' })
  assert.equal(getPreviousPeriodRange('', ''), null)
  assert.equal(getPreviousPeriodRange('2026-12-10', '2026-12-01'), null)
})

test('percentChange handles zero bases', () => {
  assert.equal(percentChange(150, 100), 50)
  assert.equal(percentChange(50, 100), -50)
  assert.equal(percentChange(0, 0), 0)
  assert.equal(percentChange(10, 0), null)
  assert.equal(percentChange(-50, -100), 50)
})

test('insights: average ticket, collection, discount and expense ratios', () => {
  const r = build('2026-12-08', '2026-12-14')
  // Clinic revenue 300+250+200+200+300 = 1250, lab 150 -> 1400
  assert.equal(r.summary.totalRevenue, 1400)
  // Collected: 300 + 250 + 50 (partial) + lab 150 = 750
  assert.equal(r.summary.totalCollected, 750)
  assert.equal(r.insights.billableCount, 6) // 5 visits + 1 lab order
  assert.equal(r.insights.averageTicket, Number((1400 / 6).toFixed(2)))
  assert.equal(r.insights.collectionRate, Math.round((750 / 1400) * 1000) / 10)
  assert.equal(r.insights.discountedCount, 1)
  assert.equal(r.insights.discountRate, Math.round((50 / 1450) * 1000) / 10)
  assert.equal(r.insights.expenseRatio, Math.round((100 / 1400) * 1000) / 10)
  assert.ok(r.insights.activeDays >= 3)
})

test('payment status buckets count visits and their amounts', () => {
  const r = build('2026-12-08', '2026-12-14')
  assert.deepEqual(r.paymentStatus.paid, { count: 2, amount: 550 })
  assert.deepEqual(r.paymentStatus.unpaid, { count: 1, amount: 200 })
  assert.deepEqual(r.paymentStatus.partial, { count: 1, amount: 150 })
  assert.deepEqual(r.paymentStatus.pending_verification, { count: 1, amount: 300 })
  assert.equal(r.paymentStatus.refunded.count, 0)
})

test('services carry collected, discount and average; lab tests are listed', () => {
  const r = build('2026-12-08', '2026-12-14')
  const kashf = r.services.find((s) => s.name === 'كشف')
  assert.equal(kashf.count, 3)
  assert.equal(kashf.total, 850)
  assert.equal(kashf.collected, 550)
  assert.equal(kashf.discount, 50)
  assert.equal(kashf.average, Number((850 / 3).toFixed(2)))
  const consult = r.services.find((s) => s.name === 'استشارة')
  assert.equal(consult.collected, 50)
  assert.deepEqual(r.labTests.map((t) => t.name), ['CBC', 'ESR'])
  assert.equal(r.labTests[0].total, 100)
})

test('financeRemoved revenue stays out of totals, services and status buckets', () => {
  const r = build('2026-12-08', '2026-12-14')
  const total = Object.values(r.paymentStatus).reduce((s, b) => s + b.count, 0)
  assert.equal(total, 5)
  assert.ok(!r.timeline.some((pt) => pt.revenue >= 900))
})

test('previous period report gives the comparison base', () => {
  const range = getPreviousPeriodRange('2026-12-08', '2026-12-14')
  const prev = build(range.from, range.to)
  assert.equal(prev.summary.totalRevenue, 600)
  assert.equal(prev.summary.totalCollected, 600)
  assert.equal(prev.insights.collectionRate, 100)
})

test('finance API returns the previous-period summary next to the report', () => {
  const src = fs.readFileSync(new URL('../src/app/api/clinic/[slug]/finance/route.ts', import.meta.url), 'utf8')
  assert.match(src, /getPreviousPeriodRange\(report\.period\.from, report\.period\.to\)/)
  assert.match(src, /previous,\n\s+appointments: periodAppointments/)
})

test('finance page keeps doctor-only edit/delete and opens sections from ?tab=', () => {
  const page = fs.readFileSync(new URL('../src/app/clinic/[slug]/admin/finance/page.tsx', import.meta.url), 'utf8')
  assert.match(page, /canManage=\{canManageEntries\}/)
  assert.match(page, /action: 'remove_revenues'/)
  assert.match(page, /action: 'delete_purchases'/)
  assert.match(page, /\.get\('tab'\)/)
  for (const id of ['overview', 'revenues', 'daily', 'expenses', 'purchases', 'lab', 'branches']) {
    assert.ok(page.includes(`'${id}'`), `tab ${id}`)
  }
})
