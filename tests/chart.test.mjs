import test from 'node:test'
import assert from 'node:assert/strict'
import { sma, ema, bollinger, macd, rsi, calculate } from '../src/chart/indicators.ts'
import { geometry, viewport, zoom } from '../src/chart/geometry.ts'
import { samsung } from '../src/market/catalog.ts'
import { getBars } from '../src/market/mock.ts'
import { definitions, defaultStudy } from '../src/chart/model.ts'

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
  const { standard } = await import('../src/chart/options.ts')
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
  assert.ok(drag('pan', 100, 250).display.padding > standard.padding)
  assert.ok(drag('pan', 200, 250).display.yShift > 0)
  assert.equal(atDate(data, 101, data.at(-200).time).offset, 149)
})

test('오른쪽 여백에 그린 도형은 실제 시세와 분리되고 드래그를 되돌리면 배율이 유지된다', async () => {
  const { standard } = await import('../src/chart/options.ts')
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
  const moved = pan(initial, -20)
  const g = geometry(size, data, [], moved, {
    interval: '일',
    display: { ...standard, ...moved.display },
  })
  const point = g.unproject({ x: g.x(data.length + 5), y: 227 })
  assert.equal(point.time, Date.UTC(2026, 11, 8))
  assert.equal(g.bars.length, data.length)
  assert.ok(Math.abs(g.project(point).x - g.x(data.length + 5)) < 0.00001)
  const restored = pan(g, 20)
  assert.equal(restored.count, view.count)
  assert.equal(restored.offset, 0)
  assert.ok(Math.abs(restored.display.padding - standard.padding) < 0.00001)
  assert.equal(nextTime(Date.UTC(2026, 10, 27, 6, 25), '5분'), Date.UTC(2026, 10, 30))
  assert.equal(nextTime(Date.UTC(2026, 10, 30), '주'), Date.UTC(2026, 11, 7))
})
