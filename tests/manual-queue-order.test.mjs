import test from 'node:test'
import assert from 'node:assert/strict'
import { sortQueue, applyManualQueueOrder } from '../src/lib/queueCalculations.ts'

const w = (id, n, extra = {}) => ({ id, queue_number: n, status: 'waiting', patientName: id, serviceName: 'كشف', ...extra })

test('without manual ranks the automatic order is unchanged', () => {
  const list = [w('a', 1), w('b', 2), w('c', 3)]
  assert.deepEqual(sortQueue(list).map((x) => x.id), ['a', 'b', 'c'])
})

test('latest reorder batch wins and ticket numbers stay the same', () => {
  const at = '2026-12-12T10:00:00.000Z'
  const list = [
    w('a', 1, { queueRank: 2, queueRankedAt: at }),
    w('b', 2, { queueRank: 0, queueRankedAt: at }),
    w('c', 3, { queueRank: 1, queueRankedAt: at }),
  ]
  const out = sortQueue(list)
  assert.deepEqual(out.map((x) => x.id), ['b', 'c', 'a'])
  assert.deepEqual(out.map((x) => x.queue_number), [2, 3, 1])
})

test('patients who arrived after the reorder follow the ranked ones', () => {
  const at = '2026-12-12T10:00:00.000Z'
  const list = [w('a', 1, { queueRank: 1, queueRankedAt: at }), w('b', 2, { queueRank: 0, queueRankedAt: at }), w('d', 4)]
  assert.deepEqual(sortQueue(list).map((x) => x.id), ['b', 'a', 'd'])
})

test('stale ranks from an older batch are ignored', () => {
  const list = [
    w('a', 1, { queueRank: 1, queueRankedAt: '2026-12-12T10:00:00.000Z' }),
    w('b', 2, { queueRank: 0, queueRankedAt: '2026-12-12T10:00:00.000Z' }),
    w('c', 3, { queueRank: 5, queueRankedAt: '2026-12-12T09:00:00.000Z' }),
  ]
  assert.deepEqual(sortQueue(list).map((x) => x.id), ['b', 'a', 'c'])
})

test('late-arrival priority patients stay at the front', () => {
  const at = '2026-12-12T10:00:00.000Z'
  const list = [w('p', 9, { priorityNext: true }), w('a', 1, { queueRank: 1, queueRankedAt: at }), w('b', 2, { queueRank: 0, queueRankedAt: at })]
  assert.deepEqual(applyManualQueueOrder(sortQueue(list)).map((x) => x.id), ['p', 'b', 'a'])
})
