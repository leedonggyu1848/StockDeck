import { test } from 'node:test'
import assert from 'node:assert/strict'
import { treemap, mapSummary } from '../src/market/treemap.ts'

const stock = (code, amount, capitalization, rate = 2, volume = 1) => ({
  code,
  capitalization,
  quote: { time: 1, rate, amount, volume },
})
const rows = [
  stock('B', 10, 7, null),
  stock('A', 10, 9, 0),
  stock('D', 50, 40, 10, 0),
  stock('C', 20, 3),
  stock('E', -1, 0),
]
test('종목 지도의 분모는 목록에서 거래된 유효 시세 전체로 정하고 동률과 결측을 구별한다', () => {
  const amount = mapSummary(rows, '거래대금', 2, '1일')
  assert.equal(amount.count, 3)
  assert.equal(amount.share, 75)
  assert.deepEqual(
    amount.tiles.map((t) => [t.stock.code, t.rank, t.share, t.rate]),
    [
      ['C', 1, 50, 2],
      ['A', 2, 25, 0],
    ],
  )
  const all = mapSummary(rows, '거래대금', 10, '1일')
  assert.equal(all.tiles[2].rank, 2)
  assert.ok(Number.isNaN(all.tiles[2].rate))
  assert.equal(mapSummary(rows, '시가총액', 1, '1일').tiles[0].stock.code, 'A')
  assert.equal(rows[0].code, 'B')
  assert.deepEqual(mapSummary([], '거래대금', 20, '1일'), { count: 0, tiles: [], share: 0 })
})
test('색상 기간을 바꾸어도 순서와 면적이 유지되고 다른 날짜의 등락률은 섞이지 않는다', () => {
  const data = {
    days: [1],
    activity: { A: { changes: { 5: 2, 20: -4, 60: 0 } }, B: { changes: { 20: null } } },
  }
  const summary = (p, d = data) => mapSummary(rows, '거래대금', 10, p, d).tiles
  assert.deepEqual(
    summary('20일').map((t) => t.stock.code),
    ['C', 'A', 'B'],
  )
  assert.deepEqual(
    summary('20일').map((t) => t.rate),
    [Number.NaN, -4, Number.NaN],
  )
  assert.equal(summary('60일')[1].rate, 0)
  assert.equal(summary('5일')[1].rate, 2)
  assert.ok(Number.isNaN(summary('20일', { ...data, days: [2] })[1].rate))
})
test('가로·세로와 값의 편차가 달라도 각 칸의 면적은 금액에 비례하고 다른 칸과 겹치지 않는다', () => {
  for (const [w, h] of [
    [880, 288],
    [296, 410],
    [100, 100],
  ]) {
    for (const n of [1, 2, 7, 20, 40, 100]) {
      for (const power of [0, 1, 2.5]) {
        const data = Array.from({ length: n }, (_, i) => ({ value: 3e12 / (i + 1) ** power }))
        const total = data.reduce((sum, row) => sum + row.value, 0)
        const boxes = treemap(data, w, h)
        assert.equal(boxes.length, n)
        boxes.forEach(({ left, top, width, height }, i) => {
          assert.ok(width > 0 && height > 0 && left >= 0 && top >= 0)
          assert.ok(left + width <= w + 1e-7 && top + height <= h + 1e-7)
          assert.ok(Math.abs((width * height) / (w * h) - data[i].value / total) < 1e-12)
          for (const other of boxes.slice(i + 1)) {
            assert.ok(
              left + width <= other.left + 1e-8 ||
                other.left + other.width <= left + 1e-8 ||
                top + height <= other.top + 1e-8 ||
                other.top + other.height <= top + 1e-8,
            )
          }
        })
      }
    }
  }
  assert.deepEqual(treemap([{ value: 1 }], 0, 300), [])
  assert.deepEqual(treemap([{ value: 0 }], 200, 300), [])
})
