// tests/lab-insights.test.mjs
// Critical results, previous-result comparison, turnaround time, packages,
// outside labs and the code printed on the report. All data is made up.
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  averageLabTurnaround, criticalLabRows, expandLabPackage, labOrderTiming, labPartnerBalances,
  parseLabDuration, previousLabValues, splitAmount,
} from '../src/lib/lab-insights.ts'
import { createLabCheckToken, parseLabCheckToken, verifyLabCheckToken } from '../src/lib/server/lab-report-check.ts'
import { createInMemoryErpStore, createLabOrderServer, setErpStoreForTesting, settleLabPartnerServer } from '../src/lib/server/erp-store.ts'

test('critical rows need a value and a critical flag', () => {
  const rows = [
    { parameter: 'K', value: '7.1', flag: 'critical' },
    { parameter: 'Na', value: '', critical: true },
    { parameter: 'Hb', value: '10', flag: 'low' },
    { parameter: 'Glucose', value: '30', flag: 'low', critical: true },
  ]
  assert.deepEqual(criticalLabRows(rows).map((r) => r.parameter), ['K', 'Glucose'])
  assert.deepEqual(criticalLabRows(null), [])
})

test('catalog durations are read in Arabic and English', () => {
  const cases = { '4 ساعات': 240, 'ساعتين': 120, 'يومين': 2880, '24-48 hours': 2880, '٣٠ دقيقة': 30, 'ساعة ونص': 90, 'نفس اليوم': 1440, '24': 1440, '': 0, 'حسب الطلب': 0 }
  for (const [text, minutes] of Object.entries(cases)) assert.equal(parseLabDuration(text), minutes, text)
})

test('an order is late only after its slowest test is due', () => {
  const sample = '2026-01-05T08:00:00.000Z'
  const order = { status: 'in_analysis', sampleCompletedAt: sample, tests: [{ testId: 'a' }, { testId: 'b' }] }
  const tests = [{ id: 'a', expectedDuration: '1 hour' }, { id: 'b', expectedDuration: '4 ساعات' }]
  const at = (h) => Date.parse(sample) + h * 3600_000
  assert.deepEqual([labOrderTiming(order, tests, at(3)).late, labOrderTiming(order, tests, at(3)).minutesLeft], [false, 60])
  assert.equal(labOrderTiming(order, tests, at(5)).late, true)
  assert.equal(labOrderTiming({ ...order, status: 'approved' }, tests, at(5)), null)
  assert.equal(labOrderTiming({ ...order, status: 'awaiting_sample' }, tests, at(5)), null)
  assert.equal(labOrderTiming(order, [], at(5)), null)
  assert.equal(averageLabTurnaround([{ ...order, id: 'o' }], [{ orderId: 'o', approvedAt: '2026-01-05T20:00:00.000Z', firstApprovedAt: '2026-01-05T10:00:00.000Z' }]), 120)
  assert.equal(averageLabTurnaround([], []), null)
})

test('previous values: same patient, earlier, approved, same unit', () => {
  const order = { id: 'now', patientId: 'p1', createdAt: '2026-03-01' }
  const orders = [
    order,
    { id: 'old', patientId: 'p1', orderDate: '2026-01-01', createdAt: '2026-01-01' },
    { id: 'mid', patientId: 'p1', orderDate: '2026-02-01', createdAt: '2026-02-01' },
    { id: 'later', patientId: 'p1', orderDate: '2026-04-01', createdAt: '2026-04-01' },
    { id: 'other', patientId: 'p2', orderDate: '2026-02-20', createdAt: '2026-02-20' },
  ]
  const res = (orderId, patientId, value, unit = 'g/dL', approvedAt = 'x') => ({ orderId, patientId, approvedAt, rows: [{ parameter: 'Hemoglobin', value, unit }] })
  const rows = [{ parameter: ' hemoglobin ', value: '12', unit: 'g/dl' }]
  const all = [res('old', 'p1', '9'), res('mid', 'p1', '10'), res('later', 'p1', '15'), res('other', 'p2', '5')]
  assert.deepEqual(previousLabValues(order, rows, all, orders).hemoglobin, { value: '10', unit: 'g/dL', date: '2026-02-01', trend: 'up' })
  // Not approved yet: skipped. Different unit: nothing shown rather than a wrong comparison.
  assert.equal(previousLabValues(order, rows, [res('old', 'p1', '9'), res('mid', 'p1', '10', 'g/dL', '')], orders).hemoglobin.value, '9')
  assert.deepEqual(previousLabValues(order, rows, [res('mid', 'p1', '100', 'g/L')], orders), {})
  assert.deepEqual(previousLabValues({ ...order, patientId: '' }, rows, all, orders), {})
})

test('a package price is split without losing a piastre', () => {
  assert.deepEqual(splitAmount(100, [1, 1, 1]), [33.33, 33.33, 33.34])
  assert.deepEqual(splitAmount(10, [0, 0]), [5, 5])
  const parts = expandLabPackage(
    { testId: 'pk', testName: 'باقة', price: 299.99, discountAmount: 50 },
    { id: 'pk', name: 'باقة' },
    [{ id: 'a', name: 'A', price: 150 }, { id: 'b', name: 'B', price: 80 }, { id: 'c', name: 'C', price: 220 }],
  )
  const sum = (k) => Math.round(parts.reduce((s, p) => s + (p[k] || 0), 0) * 100) / 100
  assert.deepEqual([sum('price'), sum('discountAmount'), parts.length], [299.99, 50, 3])
  assert.ok(parts.every((p) => p.packageId === 'pk'))
})

test('booking a package creates its tests and keeps the package total', async () => {
  const t = (id, clinicId, price, extra = {}) => [`clinic_lab_tests/${id}`, { id, clinicId, name: id, price, category: 'lab', ...extra }]
  setErpStoreForTesting(createInMemoryErpStore(Object.fromEntries([
    t('a', 'c1', 150), t('b', 'c1', 80), t('x', 'c2', 999),
    t('pk', 'c1', 200, { packageTestIds: ['a', 'b', 'x'] }), t('foreign', 'c2', 10, { packageTestIds: ['x', 'a'] }),
  ])))
  try {
    const book = (tests) => createLabOrderServer({ clinicId: 'c1', patientId: 'p1', patientName: 'مريض تجريبي', tests, requestedBy: 'lab', paymentStatus: 'paid' })
    const order = await book([{ testId: 'pk', testName: 'pk', price: 200 }])
    // The test of another clinic is never pulled in.
    assert.deepEqual(order.tests.map((x) => x.testId), ['a', 'b'])
    assert.deepEqual([order.totalPrice, order.paidAmount], [200, 200])
    const other = await book([{ testId: 'foreign', testName: 'foreign', price: 10 }])
    assert.deepEqual(other.tests.map((x) => x.testId), ['foreign'])
  } finally {
    setErpStoreForTesting(null)
  }
})

test('paying an outside lab adds one expense, once, inside the clinic and branch', async () => {
  const o = (id, extra = {}) => [`clinic_lab_orders/${id}`, { id, clinicId: 'c1', branchId: 'main', orderNumber: id, status: 'approved', tests: [], referral: { partnerId: 'l1', partnerName: 'معمل', cost: 100, sentAt: 's' }, ...extra }]
  const store = createInMemoryErpStore(Object.fromEntries([
    o('o1'), o('o2', { status: 'in_analysis' }), o('o3', { status: 'cancelled' }), o('o4', { clinicId: 'c2' }), o('o5', { branchId: 'b2' }),
  ]))
  setErpStoreForTesting(store)
  const pay = (orderIds, extra = {}) => settleLabPartnerServer({ clinicId: 'c1', partnerId: 'l1', orderIds, actor: 'a', actorRole: 'doctor', ...extra })
  const expenses = () => [...store.docs.entries()].filter(([k]) => k.startsWith('clinic_expenses/')).map(([, v]) => v)
  try {
    const mine = [...store.docs.values()].filter((d) => d.clinicId === 'c1')
    assert.deepEqual([labPartnerBalances(mine, [])[0].due, labPartnerBalances(mine, [])[0].orders.length], [300, 3])
    await assert.rejects(pay(['o1', 'o4']), /LAB_ORDER_NOT_FOUND/)
    await assert.rejects(pay(['o1', 'o5'], { branchId: 'main' }), /LAB_PARTNER_WRONG_BRANCH/)
    assert.equal(expenses().length, 0)
    const done = await pay(['o1', 'o2', 'o2', 'o3'])
    assert.deepEqual([done.amount, done.count], [200, 2])
    assert.deepEqual([expenses().length, expenses()[0].amount, expenses()[0].department], [1, 200, 'lab'])
    const saved = store.docs.get('clinic_lab_orders/o1').referral
    assert.ok(saved.paidAt && saved.partnerName === 'معمل' && saved.expenseId === done.expenseId)
    await assert.rejects(pay(['o1', 'o2']), /LAB_PARTNER_NOTHING_DUE/)
    assert.equal(expenses().length, 1)
  } finally {
    setErpStoreForTesting(null)
  }
})

test('the report code only works for its own clinic and result', async () => {
  const token = await createLabCheckToken('c1', 'res_1')
  const { resultId, signature } = parseLabCheckToken(token)
  assert.equal(resultId, 'res_1')
  assert.equal(await verifyLabCheckToken('c1', 'res_1', signature), true)
  assert.equal(await verifyLabCheckToken('c2', 'res_1', signature), false)
  assert.equal(await verifyLabCheckToken('c1', 'res_2', signature), false)
  for (const bad of ['', 'res_1', 'res_1.short', '../x.aaaaaaaaaaaaaaaaaaaaaa', '%']) assert.equal(parseLabCheckToken(bad), null)
})
