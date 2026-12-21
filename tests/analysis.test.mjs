import test from 'node:test'
import assert from 'node:assert/strict'
import { statistics, priceCsv } from '../src/chart/analysis/stats.ts'
import { backtest } from '../src/chart/analysis/backtest.ts'
import { defaultEvents, isEvents } from '../src/chart/events/model.ts'
import { eventsFor, eventGroups } from '../src/chart/events/events.ts'
import { geometry } from '../src/chart/geometry.ts'
import { samsung } from '../src/market/catalog.ts'
import { getBars } from '../src/market/mock.ts'

const data = [110, 120, 90, 130].map((close, i) => ({
  time: Date.UTC(2025, 10, i + 1),
  open: 100 + i * 5,
  low: 80,
  high: 140,
  close,
  volume: i + 1,
}))
test('구간 통계는 시가를 기준으로 이전 고점 낙폭과 저점 상승률을 비교한다', () => {
  const v = statistics(data)
  assert.equal(v.up, 3)
  assert.equal(v.down, 1)
  assert.equal(v.volume, 2.5)
  assert.ok(Math.abs(v.profit - 30) < 1e-6)
  assert.ok(Math.abs(v.rally - 400 / 9) < 1e-6)
  assert.equal(v.mdd, -25)
  assert.equal(priceCsv(data).split('\r\n').length, 5)
  assert.equal(statistics([]), null)
})
test('이전 봉 신호를 구간 첫 시가에 적용하고 이후 봉을 참조하지 않는다', () => {
  const rules = { buy: 'C > 100', sell: 'C < 100' }
  const a = backtest(data, [1, 3], rules)
  assert.deepEqual(
    a.fills.map((r) => r.price),
    [105, 115],
  )
  assert.deepEqual(backtest(data, [1, 2], rules), backtest(data.slice(0, 3), [1, 2], rules))
  assert.equal(backtest(data, [3, 1], rules), null)
  assert.ok(backtest(data, [1, 3], rules, 1).active.profit < a.active.profit)
  assert.equal(backtest(data, [0, 3], { buy: '1', sell: '1' }).fills.length, 0)
})
test('주봉에 포함된 이벤트와 노트 위치, 다른 봉 주기의 체결 숨김', () => {
  const bars = getBars(samsung, '주')
  const time = getBars(samsung).at(-4).time
  const events = {
    ...defaultEvents,
    memos: [{ time, end: time, code: samsung.code, interval: '일', id: 'abc', text: 'note' }],
    trades: {
      code: samsung.code,
      interval: '일',
      adjusted: true,
      fills: [{ time, price: 1000, side: 'buy' }],
    },
  }
  assert.ok(isEvents(events))
  const rows = eventsFor(samsung, bars, '주', true, events)
  assert.ok(rows.find((row) => row.kind === '노트' && row.index === bars.length - 2))
  assert.ok(rows.some((row) => row.kind === '실적'))
  assert.ok(!rows.some((row) => row.kind === '매수'))
  const g = geometry(
    { width: 560, height: 450 },
    bars,
    [],
    { count: 120, offset: 0 },
    { events: rows },
  )
  assert.equal(eventGroups(g, g.events).flatMap((v) => v.items).length, g.events.length)
})
