import { test } from 'node:test'
import assert from 'node:assert/strict'
import { marketBaseline } from '../src/market/marketBaseline.ts'
import { dayMs } from '../src/market/series.ts'

const t = (i) => Date.UTC(2026, 0, 5) + i * dayMs
const records = Array.from({ length: 6 }, (_, i) => ({ time: t(i), count: 10 }))
const bounds = { oldest: t(0), latest: t(4) }
const days = [4, 3, 2, 1, 0].map(t)
const breadth = [0, 1, 2, 3, 4].flatMap((i) => [
  { time: t(i), market: 'KOSPI', up: i, flat: 1, down: 4 - i, amount: [50, 100, 100, 150, 200][i] },
  { time: t(i), market: 'KOSDAQ', up: 2, flat: 2, down: 1, amount: 100 },
])
test('평소와 비교는 두 시장의 종목 수로 일별 비율을 구한 뒤 기준일을 빼고 날짜별로 평균낸다', () => {
  const { baseline: b } = marketBaseline({ days, breadth }, records, bounds, '전체', 4)
  assert.deepEqual(
    b.previous.map((p) => p.advance),
    [20, 30, 40, 50],
  )
  assert.equal(b.today.time, t(4))
  assert.equal(b.advance.mean, 35)
  assert.equal(b.advance.median, 35)
  assert.equal(b.advance.below, 4)
  assert.equal(b.amount.mean, 200)
  assert.equal(b.amountDiff, 50)
  assert.equal(b.advanceDiff, 25)
  assert.match(b.summary, /25.0%p 높고 거래대금은 50.0% 많아요/)
  const byMarket = marketBaseline({ days, breadth }, records, bounds, 'KOSDAQ', 4).baseline
  assert.equal(byMarket.advance.equal, 4)
  assert.equal(byMarket.advance.below, 0)
  assert.equal(byMarket.advance.above, 0)
  assert.doesNotMatch(byMarket.summary, /-0|NaN|%/)
})
test('상승 종목 수가 다른 거래일을 합쳐 평균을 왜곡하지 않고 거래대금 0원은 배수에서 뺀다', () => {
  const altered = breadth.map((r) => ({ ...r, amount: 0, ...(r.time === t(0) ? { up: 180 } : {}) }))
  const b = marketBaseline({ days, breadth: altered }, records, bounds, '전체', 4).baseline
  assert.ok(Math.abs(b.advance.mean - ((360 / 368) * 100 + 30 + 40 + 50) / 4) < 1e-10)
  assert.equal(b.amountDiff, null)
  assert.doesNotMatch(b.summary, /NaN|Infinity/)
})
test('평소와 비교는 미확인 평일, 거래일 부족, 기준일 불일치, 집계 누락을 건너뛰지 않는다', () => {
  const data = { days, breadth }
  assert.match(marketBaseline(data, records, bounds, '전체', 5).issue, /4일/)
  assert.match(
    marketBaseline(
      data,
      records.filter((r) => r.time !== t(2)),
      bounds,
      '전체',
      3,
    ).issue,
    /확인하지/,
  )
  const oneMarketMissing = {
    days,
    breadth: breadth.filter((r) => r.time !== t(2) || r.market !== 'KOSDAQ'),
  }
  assert.equal(marketBaseline(oneMarketMissing, records, bounds, '전체', 4).baseline, null)
  assert.ok(marketBaseline(oneMarketMissing, records, bounds, 'KOSPI', 4).baseline)
  const missing = { days, breadth: breadth.filter((r) => r.time !== t(2)) }
  assert.match(marketBaseline(missing, records, bounds, '전체', 4).issue, /요약이 부족/)
  assert.equal(marketBaseline(data, records, { ...bounds, latest: t(3) }, '전체', 3).baseline, null)
})

test('기준일 시세가 집계와 다르면 평소 대비 변화를 표시하지 않는다', () => {
  const expected = { up: 6, flat: 3, down: 1, count: 10, amount: 300 }
  const calculate = (summary) =>
    marketBaseline({ days, breadth }, records, bounds, '전체', 4, summary)
  assert.ok(calculate(expected).baseline)
  assert.match(calculate({ ...expected, flat: 2, down: 2 }).issue, /종목별 시세가 달라요/)
  assert.match(calculate({ ...expected, amount: 310 }).issue, /종목별 시세가 달라요/)
})
