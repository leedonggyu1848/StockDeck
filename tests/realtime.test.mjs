import test from 'node:test'
import assert from 'node:assert/strict'
import { readUpdate } from '../src/market/realtime.ts'

test('실시간 체결·호가·구독 상태를 구분하고 잘못된 이벤트는 재연결 경로로 보낸다', () => {
  const code = '005930'
  const timestamp = '2026-09-02T09:12:43+09:00'
  const book = { timestamp, asks: [{ price: '12510', volume: '56' }], bids: [] }
  for (const update of [
    { kind: 'trade', code, timestamp, price: '12510' },
    { kind: 'book', code, book },
    { kind: 'state', subscribed: ['trade:kr:005930'] },
  ])
    assert.deepEqual(readUpdate(JSON.stringify(update)), update)
  for (const raw of [
    '{',
    'null',
    '{"kind":"state","subscribed":[1]}',
    JSON.stringify({ kind: 'trade', code, price: 0 }),
    JSON.stringify({ kind: 'book', code, book: { ...book, bids: [null] } }),
  ]) {
    assert.deepEqual(readUpdate(raw), { kind: 'retry' })
  }
})
