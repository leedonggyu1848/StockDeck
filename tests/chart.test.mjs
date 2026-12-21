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
