import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rollingComparison, comparisons } from '../src/chart/analysis/compare.ts'
import { pearson } from '../src/chart/analysis/patterns.ts'
import { csvBlob, priceCsv, rate } from '../src/chart/analysis/stats.ts'
import { mergeMinutes } from '../src/market/data.ts'
import { dayMs, aggregate } from '../src/market/series.ts'
import { smooth, extrema } from '../src/chart/studies/technical.ts'
import { sampleIndices } from '../src/ui/sampling.ts'
import { trace } from '../src/chart/canvas.ts'

test('긴 상관계수와 비교선의 표시 값이 직접 계산 결과와 일치한다', () => {
  const a = Array.from({ length: 3000 }, (_, i) => 100 + Math.sin(i))
  const b = a.map((_, i) => (i === 300 ? null : 10 + Math.cos(i / 3)))
  for (const n of [2, 20, 250]) {
    const results = rollingComparison(a, b, n, 'correlation')
    const returns = (data, i) => {
      return data.slice(i - n + 1, i + 1).map((v, j) => rate(data[i - n + j], v))
    }
    results.forEach((v, i) => {
      if (i < n || b.slice(i - n, i + 1).includes(null)) assert.equal(v, null)
      else assert.ok(v !== null && Math.abs(v - pearson(returns(a, i), returns(b, i))) < 1e-7)
    })
    assert.ok(
      rollingComparison(
        a,
        a.map(() => 100),
        n,
        'correlation',
      )
        .slice(n)
        .every((v) => v === null),
    )
  }
  const data = [{ code: 'a', name: 'a', closes: b }]
  const line = comparisons(data, 99, 2, true)[0]
  assert.equal(line.prices, b)
  assert.ok(
    Math.abs(line.prices[100] * line.factor - comparisons(data, 99, 2)[0].prices[100]) < 1e-10,
  )
})
test('분봉 갱신은 과거 봉을 보존하고 오늘 정정과 빈 거래일을 처리한다', () => {
  const day = 20000 * dayMs
  const bars = Array.from({ length: 100 }, (_, i) => ({
    time: day + (i % 50) * 60000 + (i < 50 ? -dayMs : 0),
    open: i,
    low: i,
    high: i,
    close: i,
    volume: i,
  }))
  const prev = mergeMinutes(bars)
  assert.equal(mergeMinutes(bars.slice(50), prev, day), prev)
  const tail = bars.slice(50, 97)
  const next = mergeMinutes(tail, prev, day)
  for (const [key, data] of next) {
    assert.equal(data[0], prev.get(key)[0])
    assert.deepEqual(data, aggregate(bars.slice(0, 97), key))
    assert.deepEqual(mergeMinutes([], next, day).get(key), aggregate(bars.slice(0, 50), key))
  }
})
test('이동 통계는 결측 직후 준비 구간과 가중치를 보존한다', () => {
  const a = Array.from({ length: 1000 }, (_, i) => (i === 400 ? null : i % 19))
  for (const n of [1, 12, 250]) {
    const values = [
      smooth(a, n),
      smooth(a, n, 'weighted'),
      extrema(a, n, 'min'),
      extrema(a, n, 'max'),
    ]
    a.forEach((_, i) => {
      const row = a.slice(Math.max(0, i - n + 1), i + 1)
      const expected =
        row.length < n || row.includes(null)
          ? Array(4).fill(null)
          : [
              row.reduce((s, x) => s + x, 0) / n,
              row.reduce((s, x, j) => s + (j + 1) * x, 0) / ((n * (n + 1)) / 2),
              Math.min(...row),
              Math.max(...row),
            ]
      assert.deepEqual(
        values.map((v) => v[i]),
        expected,
      )
    })
  }
})
test('표시용 축약은 극값 순서와 결측 구간을 보존하고 CSV는 전체를 내보낸다', async () => {
  const data = Array(100001).fill(10)
  data[80] = -5
  data[81] = 100
  const points = sampleIndices(data, 400)
  assert.ok(points.length <= 802 && points.includes(80) && points.includes(81))
  assert.equal(points[0], 0)
  assert.equal(points.at(-1), 100000)
  const out = []
  trace(
    { start: 0, step: 0.1, x: () => 0 },
    7,
    (i) => [1, 4, 2, null, 1, 5, 1][i],
    (i, v, m) => out.push([i, m]),
  )
  assert.deepEqual(out, [
    [0, true],
    [1, false],
    [2, false],
    [4, true],
    [5, false],
    [6, false],
  ])
  const bars = Array.from({ length: 5002 }, () => ({
    time: 0,
    open: 1,
    high: 1,
    low: 1,
    close: 1,
    volume: 0,
  }))
  assert.deepEqual(
    Buffer.from(await (await csvBlob(bars)).arrayBuffer()),
    Buffer.from(priceCsv(bars)),
  )
})
