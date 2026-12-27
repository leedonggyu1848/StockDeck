import test from 'node:test'
import assert from 'node:assert/strict'
import { peerSet, positionOf, positionFields } from '../src/company/stockPosition.ts'

const stock = (id, rate, capitalization = 10000, options = {}) => ({
  code: 'S' + id,
  name: '종목' + id,
  market: 'KOSPI',
  capitalization,
  price: 100,
  quote: { time: 10, volume: 10, rate, amount: id * 1e8, shares: 1000 },
  ...options,
})
const stocks = [
  stock(1, 2),
  stock(2, 2, 99999),
  stock(3, 4, 9999),
  stock(4, 0, 100000),
  stock(5, null),
  stock(6, 8, 10000, { market: 'KOSDAQ' }),
  stock(7, 10, 10000, { archived: true }),
  stock(8, 0, 10000, { quote: { time: 10, volume: 0 } }),
  stock(9, 0, 10000, { quote: { time: 11, volume: 2 } }),
]
const context = {
  days: [10],
  activity: {
    S1: { changes: { 5: 5, 20: 0, 60: null }, meanAmount: 5e7 },
    S2: { changes: { 5: 5.000000000000002, 20: -10 } },
    S3: { changes: { 5: 5.00004 } },
    S4: { changes: { 5: 20 } },
  },
}

test('시장 비교는 기준일과 시장을 맞춰 활성 종목만 남기고 지표별로 분모를 구한다', () => {
  const set = peerSet(stocks[0], stocks, context, '같은 시장')
  assert.deepEqual(
    set.readings.map((r) => r.code),
    ['S1', 'S2', 'S3', 'S4', 'S5'],
  )
  const row = positionOf(set, '당일 등락률')
  assert.deepEqual(
    [row.count, row.missing, row.rank, row.ties, row.lower, row.higher, row.midpoint],
    [4, 1, 2, 2, 1, 1, 50],
  )
  assert.deepEqual([row.q1, row.median, row.q3], [1.5, 2, 2.5])
  assert.deepEqual(
    positionFields.map((field) => positionOf(set, field).count),
    [4, 4, 2, 0, 5, 1, 5, 5],
  )
  assert.equal(positionOf(set, '거래대금').midpoint, 0)
  assert.equal(positionOf(set, '20일 등락률').midpoint, 100)
  assert.ok(Number.isNaN(positionOf(set, '거래대금 배수').midpoint))
  assert.equal(positionOf(set, '거래대금 배수').value, 2)
  assert.equal(positionOf(set, '60일 등락률').rank, null)
})
test('시총 구간은 같은 시장의 하한 포함 상한 미만이며 시총이 없으면 비교하지 않는다', () => {
  const set = peerSet(stocks[0], stocks, context, '같은 시총 구간')
  assert.equal(set.label, 'KOSPI · 시총 1조 ~ 10조')
  assert.deepEqual(
    set.readings.map((s) => s.code),
    ['S1', 'S2', 'S5'],
  )
  const tie = positionOf(set, '회전율')
  assert.deepEqual([tie.start, tie.midpoint, tie.end, tie.rank, tie.ties], [0, 50, 100, 1, 3])
  assert.equal(peerSet(stock(1, 0, 0), stocks, context, '같은 시총 구간'), null)
  for (const s of stocks.slice(-3)) assert.equal(peerSet(s, stocks, context, '같은 시장'), null)
  assert.equal(peerSet(stocks[0], stocks.slice(1), context, '같은 시장'), null)
})
test('계산 오차는 공동 순위로 묶고 표시 자리보다 작은 실제 차이는 구분한다', () => {
  const set = peerSet(stocks[0], stocks, context, '같은 시장')
  const n = positionOf(set, '5일 등락률')
  assert.deepEqual([n.ties, n.rank, n.lower, n.higher], [2, 3, 0, 2])
  const noValue = positionOf(peerSet(stocks[4], stocks, context, '같은 시장'), '당일 등락률')
  assert.equal(noValue.rank, null)
  assert.equal(noValue.median, 2)
  assert.ok(Number.isNaN(noValue.midpoint))
})
