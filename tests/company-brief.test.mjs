import test from 'node:test'
import assert from 'node:assert/strict'
import { briefReports, briefMarket } from '../src/company/companyBrief.ts'
const annual = (year, time, profit = 1) => ({
  year,
  time,
  sales: 500,
  profit,
  margin: profit / 5,
  net: 10,
  details: { operating: 10, capex: 35 },
  consolidated: true,
})
const samples = [
  annual(2020, 11),
  annual(2021, 20),
  annual(2023, 44),
  annual(2024, 51, -10),
  annual(2025, 60, 70),
  annual(2025, 61, 80),
  annual(2025, 58, 60),
  annual(2026, 71),
]
test('종목 요약은 시세 기준일 당시 공개된 5년과 그때까지의 정정값을 사용한다', () => {
  assert.equal(briefReports(samples, 10), null)
  const d = briefReports(samples, 60)
  assert.equal(d.end.profit, 70)
  assert.equal(d.change.profit.label, '흑자 전환')
  assert.equal(d.change.margin.label, '+16.00%p')
  assert.deepEqual(
    d.rows.map((r) => r.report?.year),
    [2021, undefined, 2023, 2024, 2025],
  )
  assert.equal(d.net, 2)
  assert.equal(d.free, -5)
  assert.equal(briefReports(samples, 70).end.profit, 80)
})
test('사업연도 누락·회계 기준 변경·매출 0과 현금흐름 누락을 각각 구분한다', () => {
  const a = { ...annual(2024, 40), consolidated: false }
  const b = { ...annual(2025, 50), sales: 0, details: { capex: 0 } }
  const d = briefReports([a, b], 50)
  assert.ok(d.rows[0].mixed)
  assert.equal(d.rows[0].report, undefined)
  assert.equal(d.change, null)
  assert.equal(d.net, null)
  assert.equal(d.free, null)
  assert.equal(briefReports([annual(2023, 10), b], 50).change, null)
})

const stock = { market: 'KOSPI', code: 'a', quote: { time: 60, volume: 1, rate: 1, amount: 500 } }
const rows = [stock, { ...stock, code: 'b' }]
const context = (rate = 5) => ({
  days: Array.from({ length: 61 }, (_, i) => 60 - i),
  activity: {
    a: {
      changes: { 20: 5 },
      meanAmount: 1000,
      trend20Bps: Array.from({ length: 21 }, (_, i) => 25 * i),
    },
    b: { changes: { 20: rate } },
  },
})
test('종목 요약의 20거래일 누적선은 시작과 끝이 표의 기준 기간과 일치한다', () => {
  const d = briefMarket(stock, rows, context(8))
  assert.equal(d.ratio, 0.5)
  assert.deepEqual(d.trend[0], { time: 40, value: 0 })
  assert.deepEqual(d.trend.at(-1), { time: 60, value: 5 })
  assert.match(d.heading, /2종목 중앙값보다 1.50%p 낮아요/)
  for (const [n, re] of [
    [4, /높아요/],
    [5, /같아요/],
    [5.001, /0.01%p 미만/],
  ])
    assert.match(briefMarket(stock, rows, context(n)).heading, re)
})
test('시세 날짜가 다르거나 거래가 없으면 비교를 생략하고 기간값과 어긋나는 선은 그리지 않는다', () => {
  assert.equal(briefMarket({ ...stock, archived: true }, rows, context()), null)
  assert.equal(
    briefMarket({ ...stock, quote: { ...stock.quote, volume: 0 } }, rows, context()),
    null,
  )
  assert.equal(briefMarket(stock, rows, { ...context(), days: [59] }), null)
  const c = context()
  c.activity.a.trend20Bps[20] = 501
  assert.equal(briefMarket(stock, [stock], c).trend, null)
  assert.equal(briefMarket(stock, [stock], c).heading, null)
})
