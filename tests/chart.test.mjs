import test from 'node:test'
import assert from 'node:assert/strict'
import { sma, ema, bollinger, macd, rsi, calculate } from '../src/chart/indicators.ts'
import { geometry, viewport, zoom } from '../src/chart/geometry.ts'
import { standard } from '../src/chart/options.ts'
import { samsung } from '../src/market/catalog.ts'
import { getBars } from '../src/market/mock.ts'
import { intervals } from '../src/market/series.ts'
import { definitions, defaultStudy } from '../src/chart/model.ts'

test('화면과 PNG가 공통으로 쓰는 비교 범례는 결측과 실제 수익률 0%를 구별한다', () => {
  // (803 / 50) * 50은 802.9999999999999가 된다. 같은 가격에 음수 부호가 붙지 않아야 한다.
  const series = { code: 'test', name: '비교', color: '', prices: [50, 55, null], factor: 803 / 50 }
  const g = geometry(
    { width: 800, height: 500 },
    getBars(samsung),
    [],
    { count: 30, offset: 0 },
    {
      comparisons: [series],
      basePrice: 803,
    },
  )
  assert.equal(g.formatComparison(series, 0), '0.00%')
  assert.equal(g.formatComparison(series, 1), '+10.00%')
  assert.equal(g.formatComparison(series, 2), '—')
  assert.equal(g.formatComparison(series, 3), '—')
  assert.equal(g.formatComparison({ ...series, prices: [] }, 0), '—')
  const empty = geometry(
    { width: 800, height: 500 },
    getBars(samsung),
    [],
    { count: 30, offset: 0 },
    {
      comparisons: [{ ...series, prices: [] }],
      display: { ...standard, scale: '로그' },
    },
  )
  assert.equal(empty.scale, '로그')
})

test('지표의 초기 구간은 비우고 평균과 표준편차 및 RSI를 계산한다', () => {
  const prices = [1, 2, 3, 4, 5]
  assert.deepEqual(sma(prices, 3), [null, null, 2, 3, 4])
  assert.deepEqual(ema([null, ...prices], 3), [null, null, null, 2, 3, 4])
  assert.deepEqual(rsi(prices, 3), [null, null, null, 100, 100])
  assert.deepEqual(rsi([3, 3, 3, 3], 2), [null, null, 50, 50])
  assert.deepEqual(rsi([1, 3, 1, 2], 2), [null, null, 50, 200 / 3])
  assert.ok(Math.abs(bollinger(prices, 3, 2)[2][2] - (2 - 2 * Math.sqrt(2 / 3))) < 1e-10)
  assert.deepEqual(macd(prices, 2, 3, 2), [
    [null, null, 0.5, 0.5, 0.5],
    [null, null, null, 0.5, 0.5],
    [null, null, null, 0, 0],
  ])
})

test('확대 시 기준점과 과거 조회 범위를 유지한다', () => {
  assert.deepEqual(zoom({ count: 120, offset: 0 }, 500, 0.5, 0.25), { count: 60, offset: 45 })
  assert.deepEqual(viewport({ count: 600, offset: -20 }, 110), { count: 110, offset: 0 })
  assert.deepEqual(viewport({ count: 1, offset: 2000 }, 110), { count: 15, offset: 95 })
})

test('축소하면 모든 주기에서 과거 위치와 무관하게 첫 봉부터 마지막 봉까지 표시한다', () => {
  for (const interval of intervals) {
    const bars = getBars(samsung, interval)
    const total = bars.length
    for (const anchor of [0, 0.5, 1]) {
      let view = viewport({ count: 60, offset: Math.floor(total / 3) }, total)
      for (let i = 0; i < 40 && view.count < total; i++) view = zoom(view, total, 1.16, anchor)
      assert.deepEqual(view, { count: total, offset: 0 })
      assert.deepEqual(zoom(view, total, 1.3, anchor), view)
      const g = geometry({ width: 380, height: 440 }, bars, [], view, { interval })
      assert.equal(g.visible[0], bars[0])
      assert.equal(g.visible.at(-1), bars.at(-1))
      assert.equal(g.indexAt(g.x(total - 1)), total - 1)
      assert.equal(g.indexAt(g.x(0)), 0)
    }
  }
  assert.deepEqual(viewport({ count: 50000, offset: 1000 }, 48000), { count: 48000, offset: 0 })
})

test('전체 구간을 표시해도 오른쪽 최대 여백 끝까지 도형의 시간 좌표를 구분한다', () => {
  const bars = getBars(samsung, '5분')
  const g = geometry(
    { width: 820, height: 480 },
    bars,
    [],
    { count: bars.length, offset: 0 },
    { interval: '5분', display: { ...standard, padding: 0.6 } },
  )
  const x = g.plotWidth - g.step / 2
  const point = g.unproject({ x, y: 180 })
  assert.ok(point.time > bars.at(-1).time)
  assert.ok(Math.abs(g.project(point).x - x) < 1e-6)
  assert.equal(g.timeIndexAt(x) - g.timeIndexAt(x - g.step), 1)
  assert.equal(g.visible.length, bars.length)
})

test('도형 좌표는 너비와 보조지표 영역이 바뀌어도 같은 시점·가격으로 돌아온다', () => {
  const bars = getBars(samsung)
  const mark = { time: bars.at(-55).time, price: bars.at(-55).close }
  for (const width of [380, 1380]) {
    for (const studies of [[], calculate(bars, definitions.map(defaultStudy))]) {
      const g = geometry({ width, height: 640 }, bars, studies, { count: 100, offset: 0 })
      assert.deepEqual(g.unproject(g.project(mark)), mark)
    }
  }
})

test('로그·백분율 축과 여백, 가격 및 시간 축 드래그, 자석과 날짜 이동', async () => {
  const { atDate } = await import('../src/chart/geometry.ts')
  const { dragView } = await import('../src/chart/navigation.ts')
  const data = getBars(samsung)
  const view = { count: 120, offset: 0 },
    size = { width: 720, height: 470 }
  const bar = data.at(-85)
  const log = geometry(size, data, [], view, { display: { ...standard, scale: '로그' } })
  const mark = { time: bar.time, price: bar.low }
  assert.deepEqual(log.unproject(log.project(mark)), mark)
  assert.deepEqual(log.unproject(log.project({ ...mark, price: bar.high + 3 }), true), {
    ...mark,
    price: bar.high,
  })
  const pct = geometry(size, data, [], view, { display: { ...standard, scale: '백분율' } })
  assert.equal(pct.formatPrice(pct.visible[0].close), '0.00%')
  const from = { geometry: pct, origin: { x: 200, y: 220 } }
  const drag = (kind, x, y) => dragView({ ...from, kind }, { x, y }, data.length)
  assert.ok(drag('price', 200, 110).display.yZoom > 1)
  assert.ok(drag('time', 160, 220).count < 120)
  assert.ok(drag('pan', 100, 250).futureBars > 0)
  assert.equal(drag('pan', 100, 250).display.padding, undefined)
  assert.ok(drag('pan', 200, 250).display.yShift > 0)
  assert.equal(atDate(data, 101, data.at(-200).time).offset, 149)
})

test('오른쪽 여백에 그린 도형은 실제 시세와 분리되고 드래그를 되돌리면 배율이 유지된다', async () => {
  const { nextTime } = await import('../src/chart/timeline.ts')
  const { dragView } = await import('../src/chart/navigation.ts')
  const data = getBars(samsung)
  const size = { width: 800, height: 600 },
    view = { count: 120, offset: 0 }
  const initial = geometry(size, data, [], view, { interval: '일' })
  const pan = (g, by) =>
    dragView(
      { origin: { x: 220, y: 180 }, geometry: g, kind: 'pan' },
      { x: 220 + by * g.step, y: 180 },
      data.length,
    )
  const moved = pan(initial, -8)
  const g = geometry(size, data, [], moved, {
    interval: '일',
    display: { ...standard, ...moved.display },
  })
  const point = g.unproject({ x: g.x(data.length + 5), y: 227 })
  assert.equal(point.time, Date.UTC(2026, 11, 8))
  assert.equal(g.bars.length, data.length)
  assert.ok(Math.abs(g.project(point).x - g.x(data.length + 5)) < 0.00001)
  const restored = pan(g, 8)
  assert.equal(restored.count, view.count)
  assert.equal(restored.offset, 0)
  assert.equal(restored.futureBars, 0)
  assert.equal(nextTime(Date.UTC(2026, 10, 27, 6, 25), '5분'), Date.UTC(2026, 10, 30))
  assert.equal(nextTime(Date.UTC(2026, 10, 30), '주'), Date.UTC(2026, 11, 7))
})

test('양 끝을 넘어 끌어도 봉 간격과 첫 봉의 왼쪽 여백은 일정하다', async () => {
  const { dragView } = await import('../src/chart/navigation.ts')
  const data = getBars(samsung)
  for (const total of [8, 24, data.length]) {
    const bars = data.slice(0, total)
    const make = (view) =>
      geometry({ width: 1078, height: 520 }, bars, [], view, {
        display: { ...standard, ...view.display },
      })
    for (const count of [15, 20, 30, 120, total]) {
      const initial = make({ count, offset: 0 })
      const pan = (g, x) => {
        const next = make(
          dragView({ kind: 'pan', origin: { x: 0, y: 180 }, geometry: g }, { x, y: 180 }, total),
        )
        assert.ok(Math.abs(next.step - initial.step) < 1e-8)
        assert.ok(Math.abs(next.x(next.start) - initial.step / 2) < 1e-8)
        assert.equal(next.display.padding, standard.padding)
        assert.ok(next.innerWidth >= 0.9 * next.plotWidth - 1e-8)
        return next
      }
      const right = pan(initial, -2000)
      assert.equal(right.offset, 0)
      assert.equal(pan(right, -2000).count, right.count)
      const left = pan(right, 1000000)
      assert.equal(left.start, 0)
      assert.equal(left.count, initial.count)
      assert.equal(pan(left, 2000).start, 0)
    }
  }
})

test('여백을 직접 지정하면 끝을 넘어 반복해서 끌어도 설정을 침범하지 않는다', async () => {
  const { dragView } = await import('../src/chart/navigation.ts')
  const data = getBars(samsung)
  for (const padding of [0, 0.035, 0.08, 0.1, 0.35, 0.6]) {
    const make = (view) =>
      geometry({ width: 1078, height: 520 }, data, [], view, {
        display: { ...standard, padding, ...view.display },
      })
    const initial = make({ count: 120, offset: 0 })
    const pan = (g, x) =>
      make(
        dragView(
          { kind: 'pan', origin: { x: 0, y: 160 }, geometry: g },
          { x, y: 160 },
          data.length,
        ),
      )
    let g = initial
    for (let i = 0; i < 5; i++) g = pan(g, -620)
    assert.equal(g.display.padding, padding)
    assert.equal(g.step, initial.step)
    assert.ok(g.innerWidth >= g.plotWidth * (1 - Math.max(0.1, padding)) - 1e-8)
    assert.equal(pan(g, 300).innerWidth, initial.innerWidth)
    assert.equal(make(zoom(g, data.length, 0.75, 0.5)).futureBars, 0)
  }
})
