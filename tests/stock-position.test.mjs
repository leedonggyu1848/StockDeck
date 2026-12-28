import test from 'node:test'
import assert from 'node:assert/strict'
import { peerSet, positionOf, positionFields } from '../src/company/stockPosition.ts'
import { ownHistory } from '../src/company/positionHistory.ts'
import { dayMs } from '../src/market/series.ts'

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

function stored() {
  const start = Date.UTC(2023, 0, 2)
  const bars = Array.from({ length: 312 }, (_, i) => ({
    time: start + i * dayMs,
    open: 100,
    low: 90,
    high: 120,
    close: 100,
    reference: 100,
    amount: i === 310 ? 3e8 : 1e8,
    volume: 20,
    cap: 1e12,
    shares: 1000,
  }))
  const sessions = bars.map(({ time }) => ({ time, count: 1 }))
  const last = bars[310]
  const item = stock(1, 0, 1e4, {
    quote: { ...last, price: last.close, previous: last.reference, capitalization: 1e4, rate: 0 },
  })
  return { bars, sessions, item, start }
}

test('과거 250일 위치는 기준일을 포함하고 더 이전의 60일을 계산에만 사용한다', () => {
  const { bars, sessions, item, start } = stored()
  bars[311].amount = 1e12
  bars[0].close = 80
  const { set, issue } = ownHistory(item, bars, sessions, start, 250)
  assert.equal(issue, '')
  assert.equal(set.readings.length, 250)
  assert.equal(set.readings[0].time, bars[61].time)
  assert.equal(set.selected.time, bars[310].time)
  assert.equal(positionOf(set, '60일 등락률').count, 250)
  assert.equal(positionOf(set, '거래대금').rank, 1)
  assert.equal(positionOf(set, '거래대금 배수').value, 3)
  assert.equal(positionOf(set, '시가총액').value, 1e4)
  assert.equal(positionOf(set, '회전율').value, 2)
})
test('하루 등락률은 과거일 시세처럼 반올림하고 누적 등락률은 기준가 변경을 반영한다', () => {
  const { bars, sessions, item, start } = stored()
  Object.assign(bars[306], { reference: 20000, close: 19999 })
  Object.assign(bars[307], { reference: 210, close: 231 })
  const { set } = ownHistory(item, bars, sessions, start, 60)
  assert.equal(set.readings.at(-5).metrics['당일 등락률'], -0.01)
  assert.ok(Math.abs(set.selected.metrics['5일 등락률'] - 9.9945) < 1e-9)
  assert.equal(set.selected.metrics['당일 등락률'], 0)
})
test('빈 거래일은 순위를 채우지 않고 미확인 평일에서는 관측을 끊는다', () => {
  const { bars, sessions, item, start } = stored()
  const missing = bars[308].time
  const gaps = bars.filter((b) => b.time !== missing)
  const { set } = ownHistory(item, gaps, sessions, start, 60)
  assert.equal(set.readings.length, 60)
  assert.equal(positionOf(set, '회전율').missing, 1)
  assert.equal(positionOf(set, '거래대금 배수').missing, 3)
  assert.equal(positionOf(set, '5일 등락률').rank, null)
  const gap = ownHistory(
    item,
    gaps,
    sessions.filter((s) => s.time !== missing),
    start,
    60,
  )
  assert.match(gap.issue, /거래 여부/)
  assert.equal(gap.set.readings.length, 2)
  const holiday = ownHistory(
    item,
    gaps,
    sessions.map((s) => (s.time === missing ? { ...s, count: 0 } : s)),
    start,
    60,
  )
  assert.equal(holiday.set.readings.length, 60)
  assert.equal(positionOf(holiday.set, '5일 등락률').count, 60)
  assert.equal(ownHistory(item, bars.slice(0, 310), sessions, start, 60).set, null)
  bars[310].amount += 10
  assert.match(ownHistory(item, bars, sessions, start, 60).issue, /달라요/)
})

test('미거래일 공표 가격은 기간 중간에서만 연결하고 양 끝과 거래대금 평균에서는 제외한다', () => {
  const { bars, sessions, item, start } = stored()
  const price = { time: bars[308].time, close: 110, reference: 100 }
  const gaps = bars.filter((b) => b.time !== price.time)
  const { set } = ownHistory(item, gaps, sessions, start, 60, [price])
  assert.ok(Math.abs(set.selected.metrics['5일 등락률'] - 10) < 1e-9)
  assert.ok(Number.isNaN(set.readings.at(-3).metrics['5일 등락률']))
  assert.equal(positionOf(set, '거래대금 배수').missing, 3)
  assert.equal(positionOf(set, '당일 등락률').missing, 1)
  assert.equal(positionOf(set, '5일 등락률').missing, 1)
  const first = bars[305].time
  const startGap = ownHistory(
    item,
    bars.filter((b) => b.time !== first),
    sessions,
    start,
    60,
    [{ ...price, time: first }],
  )
  assert.equal(positionOf(startGap.set, '5일 등락률').rank, null)
  assert.match(ownHistory(item, bars, sessions, start, 60, [price]).issue, /겹쳐요/)
})
