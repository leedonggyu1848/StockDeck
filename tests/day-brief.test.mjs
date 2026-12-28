import assert from 'node:assert/strict'
import test from 'node:test'
import { dailyBrief } from '../src/market/dayBrief.ts'
import { dayMs } from '../src/market/series.ts'
const t = (i) => Date.UTC(2026, 0, 1) + dayMs * i
const records = Array.from({ length: 21 }, (_, i) => ({ time: t(i), count: 12 }))
const bounds = { oldest: t(0), latest: t(20) }
const quote = (id, market, rate, amount, n = 20) => ({
  code: String(id),
  name: '이름' + id,
  market,
  price: 100 + (rate ?? 0),
  previous: 100,
  capitalization: id + 1,
  quote: { time: t(n), rate, volume: amount > 0 ? 1 : 0, amount },
})
const main = [1, 2, 3, 4, 5, 6].map((i) => quote(i, 'KOSPI', i - 1, i * 10))
const stocks = [
  ...main,
  quote(7, 'KOSPI', -50, 0),
  quote(8, 'KOSDAQ', -1, 50),
  quote(9, 'KOSDAQ', null, 100),
  { ...quote(10, 'KOSDAQ', 20, 500), archived: true },
  quote(11, 'KOSPI', -20, 1000, 19),
]
const previous = main.map((x, i) => quote(i + 1, x.market, 0, 10, 19))
const context = {
  days: records.map((d) => d.time).reverse(),
  breadth: records.flatMap(({ time }) => [
    {
      time,
      market: 'KOSPI',
      up: time === t(20) ? 5 : 2,
      flat: 1,
      down: time === t(20) ? 0 : 3,
      amount: time === t(20) ? 210 : 300,
    },
    { time, market: 'KOSDAQ', up: 0, flat: 0, down: 1, amount: 150 },
  ]),
}
const data = { stocks, previous, bounds, context, records }

test('하루 요약은 선택일 시세만 쓰고 등락률이 없어도 거래대금은 집계한다', () => {
  const result = dailyBrief(data),
    [a, b] = result.columns
  assert.equal(result.overall.count, 7)
  assert.equal(result.overall.amount, 360)
  assert.equal(result.overall.missing, 1)
  assert.equal(a.summary.idle, 1)
  assert.ok(Math.abs(a.reference.baseline.advanceDiff - 50) < 1e-8)
  assert.ok(Math.abs(a.reference.baseline.amountDiff + 30) < 1e-8)
  assert.equal(b.reference.baseline.amountDiff, 0)
  assert.deepEqual(
    a.leaders.map((s) => s.code),
    ['6', '5', '4', '3', '2'],
  )
  assert.deepEqual(
    b.leaders.map((s) => s.code),
    ['9', '8'],
  )
  assert.equal(a.weights.rows.length, 6)
  assert.equal(b.weights, null)
  assert.match(result.heading, /KOSPI.*KOSDAQ.*83.3%p/)
})
test('시장 집계와 종목 시세가 다르면 평소 대비를 비우고 일자가 끊기면 시총 가중도 생략한다', () => {
  const changed = dailyBrief({ ...data, stocks: stocks.slice(1) })
  assert.equal(changed.columns[0].reference.baseline, null)
  assert.ok(changed.columns[1].reference.baseline)
  const gap = dailyBrief({ ...data, records: records.filter((r) => r.time !== t(19)) })
  assert.equal(gap.columns[0].weights, null)
  assert.equal(gap.columns[0].reference.baseline, null)
  assert.equal(gap.columns[0].leaders.length, 5)
  assert.equal(dailyBrief({ ...data, previous: main }).columns[0].weights, null)
})
test('시장 비율을 비교할 수 없는 경우와 비율이 정확히 같은 경우를 나눈다', () => {
  const heading = (a, b) =>
    dailyBrief({ stocks: [quote(1, 'KOSPI', a, 20), quote(2, 'KOSDAQ', b, 20)], bounds }).heading
  assert.match(heading(1, 2), /같아요/)
  assert.match(heading(-1, 2), /KOSDAQ.*KOSPI.*100.0%p/)
  assert.match(heading(null, 0), /1종목 중 0종목/)
  assert.doesNotMatch(heading(null, null), /NaN|0%/)
})
