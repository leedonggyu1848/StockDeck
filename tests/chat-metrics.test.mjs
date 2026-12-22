import test from 'node:test'
import assert from 'node:assert/strict'
import { initialWorkspace } from '../src/workspace/state.ts'
import { samsung } from '../src/market/catalog.ts'
import { marketBars } from '../src/market/history.ts'
import { mean, rate } from '../src/chart/analysis/stats.ts'
import { rsi, macd, sma } from '../src/chart/indicators.ts'
import { project } from '../src/chat/project.ts'
import { stamp } from '../src/chat/chartData.ts'
import { priceLevels, priceMetrics, indicatorData } from '../src/chat/chartMetrics.ts'
import { earningsComparison, flowTotals } from '../src/chat/businessMetrics.ts'

async function read(kind, count, until = null, interval = '일', state = initialWorkspace()) {
  const { query } = project(state, samsung)
  const { result } = await query(
    { kind, count, until, subject: '', interval },
    AbortSignal.timeout(3000),
  )
  return result
}

test('기준일의 연속 종가로 수익률·지표·거래량을 계산하고 한 봉 조회와 표본 조회에 같은 값을 준다', async () => {
  const until = '2026-11-20'
  const full = await read('candles', 250, until)
  const one = await read('candles', 1, until)
  assert.deepEqual(full.metrics, one.metrics)
  assert.deepEqual(full.indicators, one.indicators)
  assert.equal(full.through, until)
  assert.equal(full.rows.length <= 64, true)
  const bars = marketBars(samsung, '일').filter((b) => stamp(b.time) <= until)
  const close = bars.map((b) => b.close)
  const average = mean(bars.slice(-21, -1).map((b) => b.volume))
  assert.equal(full.metrics.prior20MeanVolume, average)
  assert.equal(full.metrics.volumeRatio, bars.at(-1).volume / average)
  for (const r of full.metrics.returns) {
    assert.equal(r.returnPct, rate(close.at(-1 - r.bars), close.at(-1)))
    assert.equal(r.from, stamp(bars.at(-1 - r.bars).time))
    assert.equal(r.comparisons.length, 2)
    for (const other of r.comparisons) {
      assert.match(other.name, /예시 .*동일가중/)
      assert.equal(other.excessPp, r.returnPct - other.returnPct)
    }
  }
  const averages = full.indicators.find((s) => s.key === 'ma')
  const moving = sma(close, averages.periods[0])
  assert.equal(averages.slopePerBar5[0], (moving.at(-1) - moving.at(-6)) / 5)
  assert.equal(averages.deviationPct[0], rate(moving.at(-1), close.at(-1)))
  const strength = full.indicators.find((s) => s.key === 'rsi')
  const line = rsi(close, 14)
  assert.deepEqual(
    strength.recent.map((r) => r.values[0]),
    line.slice(-6),
  )
  assert.equal(strength.delta1[0], line.at(-1) - line.at(-2))
  const momentum = full.indicators.find((s) => s.key === 'macd')
  assert.deepEqual(
    momentum.delta5,
    macd(close, 12, 26, 9).map((l) => l.at(-1) - l.at(-6)),
  )
  for (const study of [strength, averages, momentum]) {
    assert.ok(study.crosses.every((c) => c.date <= until && c.date >= stamp(bars.at(-20).time)))
    assert.equal(study.recent.at(-1).date, until)
  }
})
test('교차는 연속된 유효 관측치에서만 확인하며 종가 기준일을 표시한다', () => {
  const bars = Array.from({ length: 7 }, (_, time) => ({ time, endTime: time + 10, close: 20 }))
  const [a, b, c] = indicatorData(
    [
      { key: 'rsi', def: {}, lines: [[null, 29, 30, 31, 70, 71, 68]] },
      {
        key: 'macd',
        def: {},
        lines: [
          [-2, -1, null, 1, 1, 0, -1],
          [0, 0, 0, 0, 0, 0, 0],
        ],
      },
      {
        key: 'ma',
        def: {},
        periods: [5, 20],
        lines: [
          [null, null, null, 1, 2, 3, 4],
          [null, null, null, 2, 2, 2, 2],
        ],
      },
    ],
    bars,
    String,
  )
  assert.deepEqual(a.crosses, [
    { date: '13', pair: 'RSI/30', direction: '상향' },
    { date: '15', pair: 'RSI/70', direction: '상향' },
    { date: '16', pair: 'RSI/70', direction: '하향' },
  ])
  assert.deepEqual(b.crosses, [{ date: '16', pair: 'MACD/시그널', direction: '하향' }])
  assert.deepEqual(c.crosses, [{ date: '15', pair: 'MA5/MA20', direction: '상향' }])
  assert.equal(c.slopePerBar5[0], null)
})
test('비교 양 끝 값·관측일·거래량이 부족할 때 비율과 매물대를 만들지 않는다', () => {
  const bars = Array.from({ length: 21 }, (_, time) => ({
    time,
    close: 2,
    high: 2,
    low: 2,
    volume: 0,
  }))
  const ref = { name: '시장', closes: bars.map((_b, i) => (i === 15 ? null : 2)) }
  const result = priceMetrics(bars, [ref], String)
  assert.equal(result.volumeRatio, null)
  assert.equal(result.returns[1].comparisons[0].returnPct, null)
  assert.equal(result.returns[2].comparisons[0].excessPp, 0)
  assert.equal(result.returns[3].returnPct, null)
  assert.equal(priceMetrics(bars.slice(1), [], String).prior20MeanVolume, null)
  assert.deepEqual(priceLevels(bars, String, 24).volumeProfile.zones, [])
})
test('후행 두 봉으로 확인한 지지·저항만 선택하고 표본에 원래 봉을 유지한다', async () => {
  const { pivots, volumeProfile, rows } = await read('candles', 500)
  assert.ok(pivots.length > 0 && pivots.length <= 4)
  assert.ok(rows.length <= 64)
  for (const p of pivots) {
    const column = p.kind === '지지' ? 3 : 2
    assert.ok(rows.some((r) => r[0] === p.date && r[column] === p.price))
  }
  assert.equal(volumeProfile.zones.length, 3)
  assert.ok(
    volumeProfile.zones.every(
      (z) => z.low < z.high && z.volumeSharePct > 0 && z.volumeSharePct <= 100,
    ),
  )
  const bars = [3, 4, 1, 2, 3, 2].map((low, time) => ({
    time,
    low,
    high: 4,
    close: 3,
    volume: 100,
  }))
  assert.deepEqual(priceLevels(bars.slice(0, 4), String, 8).pivots, [])
  assert.deepEqual(priceLevels(bars, String, 8).pivots, [{ kind: '지지', date: '2', price: 1 }])
  const short = await read('candles', 64)
  assert.equal(short.rows.length, 64)
  assert.ok(!short.sampled)
})
test('주봉은 실제 마지막 거래일까지 반영하며 하이킨 아시가 기초 수익률을 바꾸지 않는다', async () => {
  const state = initialWorkspace()
  state.panels['tab-chart'].display.type = '하이킨 아시'
  const base = await read('candles', 52, '2026-11-25', '주')
  const shown = await read('candles', 52, '2026-11-25', '주', state)
  assert.deepEqual(base.metrics, shown.metrics)
  assert.equal(shown.metrics.through, '2026-11-20')
  assert.deepEqual(shown.metrics.returns[0].comparisons, [])
  assert.notEqual(shown.metrics.close, shown.rows.at(-1)[4])
  assert.notDeepEqual(shown.indicators, base.indicators)
})
test('수급 합계에 조회한 기간만 포함하고 결측값이 있는 투자 주체를 구분한다', async () => {
  const { totals, rows } = await read('flows', 5, '2026-10-30')
  assert.equal(totals.count, 5)
  assert.equal(totals.from, rows[4].date)
  assert.equal(totals.through, '2026-10-30')
  assert.equal(
    totals.foreign,
    rows.reduce((n, r) => n + r.foreign, 0),
  )
  rows[2].retail = null
  assert.equal(flowTotals(rows).retail, null)
  assert.equal(flowTotals(rows).institute, totals.institute)
  assert.equal(flowTotals([]), null)
})
test('공개일과 회계 기간을 구별하고 전년 동기 적자·0·별도 기준·결측을 처리한다', async () => {
  for (const kind of ['financials', 'quarters']) {
    const until = '2026-11-13'
    const { yoy, rows } = await read(kind, 1, until)
    const earlier = (await read(kind, 6, until)).rows.find(
      (r) => r.year === rows[0].year - 1 && r.quarter === rows[0].quarter,
    )
    assert.equal(rows.length, 1)
    assert.ok(yoy.date <= until)
    assert.equal(yoy.baseDate, earlier.date)
    assert.equal(yoy.profit.growthPct, rate(earlier.profit, rows[0].profit))
    assert.equal(yoy.marginDeltaPp, rows[0].margin - earlier.margin)
    assert.equal(yoy.quarter, kind === 'financials' ? undefined : 2)
  }
  const current = { year: 2025, quarter: 1, profit: 5, sales: 10, consolidated: true }
  const base = { ...current, year: 2024, profit: -5, sales: 0 }
  const change = earningsComparison([current, base])
  assert.equal(change.profit.delta, 10)
  assert.equal(change.profit.growthPct, null)
  assert.equal(change.sales.growthPct, null)
  assert.equal(change.net, null)
  assert.equal(earningsComparison([current, { ...base, consolidated: false }]), null)
  assert.equal(earningsComparison([current, { ...base, quarter: 2 }]), null)
})
