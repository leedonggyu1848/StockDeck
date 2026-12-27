import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bandIndex, breadth, median } from '../src/market/breadth.ts'

test('등락률 구간은 양쪽 경계와 보합, 미제공을 구분한다', () => {
  assert.deepEqual(
    [-5, -4.99, -2, -1.99, -0, 1.99, 2, 4.99, 5, Number.NaN].map(bandIndex),
    [0, 1, 1, 2, 3, 4, 5, 5, 6, -1],
  )
  assert.equal(median([8, 1, 2, 4, Number.NaN]), 3)
  assert.equal(median([8, 1, 2]), 2)
  assert.ok(Number.isNaN(median([])))
})

test('시장 분포는 거래 종목의 등락률을, 거래대금은 등락률 누락 종목까지 집계한다', () => {
  const stocks = [-5, -2, -0.5, 0, 1, 2, 6, null, 0, 9, 12].map((rate, i) => ({
    market: i === 9 ? 'KOSDAQ' : 'KOSPI',
    archived: i === 10,
    quote: { volume: i === 8 ? 0 : 1, rate, amount: i + 1 },
  }))
  const result = breadth(stocks, 'KOSPI')
  assert.deepEqual(result.bins, [1, 1, 1, 1, 1, 1, 1])
  assert.deepEqual(
    [result.up, result.flat, result.down, result.idle, result.missing],
    [3, 1, 3, 1, 1],
  )
  assert.equal(result.median, 0)
  assert.equal(result.advance, 300 / 7)
  assert.equal(result.amount, 36)
  assert.equal(result.concentration, 3000 / 36)
  assert.equal(breadth(stocks, '전체').count, 8)
  assert.ok(Number.isNaN(breadth([], '전체').advance))
  assert.ok(Number.isNaN(breadth([{ price: 2, previous: 1 }], '전체').amount))
})
