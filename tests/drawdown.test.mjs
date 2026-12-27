import test from 'node:test'
import assert from 'node:assert/strict'
import { drawdowns, drawdownPoint } from '../src/chart/analysis/drawdown.ts'
import { statistics } from '../src/chart/analysis/stats.ts'

const bars = (prices) =>
  prices.map((close, i) => ({
    time: 100 * i,
    endTime: 100 * i + 99,
    high: 200,
    low: 20,
    open: 100,
    close,
    volume: 1,
  }))
test('최대 낙폭은 최초 시가와 실제 봉 마감값으로 계산하고 첫 회복을 찾는다', () => {
  const source = bars([110, 120, 120, 90, 100, 120, 140, 105, 150])
  const track = drawdowns(source)
  assert.deepEqual(track.worst, { peak: 3, trough: 4, recovered: 6, depth: -25 })
  assert.equal(track.values[4], statistics(source).mdd)
  assert.equal(track.values[6], 0)
  assert.deepEqual(drawdownPoint(source, 0), { time: 0, price: 100, kind: '시가' })
  assert.deepEqual(drawdownPoint(source, 3), { time: 299, price: 120, kind: '종가' })
})
test('이전 낙폭이 회복돼도 더 큰 낙폭이 나타나면 그 구간을 새로 추적한다', () => {
  assert.deepEqual(drawdowns(bars([50])).worst, { peak: 0, trough: 1, recovered: null, depth: -50 })
  assert.deepEqual(drawdowns(bars([80, 110, 120, 60, 90])).worst, {
    peak: 3,
    trough: 4,
    recovered: null,
    depth: -50,
  })
  assert.deepEqual(drawdowns([]), { values: [], worst: null })
  assert.deepEqual(drawdowns(bars([100, 101, 102])), { values: [0, 0, 0, 0], worst: null })
})
test('반복되는 상승·하락에서 각 시점의 낙폭과 회복 구간을 독립 계산으로 검증한다', () => {
  for (let seed = 1; seed < 70; seed++) {
    const series = bars(
      Array.from({ length: seed }, (_, i) => Math.round(100 + 35 * Math.sin(seed + i * 0.75))),
    )
    const prices = [100, ...series.map((b) => b.close)]
    const depths = prices.map((v, i) => 100 * (v / Math.max(...prices.slice(0, i + 1)) - 1))
    const { values, worst } = drawdowns(series)
    assert.deepEqual(depths, values)
    if (Math.min(...depths) === 0) {
      assert.equal(worst, null)
      continue
    }
    const bottom = depths.indexOf(Math.min(...depths))
    const price = Math.max(...prices.slice(0, bottom))
    const start = prices.lastIndexOf(price, bottom)
    const end = prices.findIndex((v, i) => i > bottom && v >= price)
    assert.deepEqual(
      [worst.peak, worst.trough, worst.recovered],
      [start, bottom, end < 0 ? null : end],
    )
  }
})
