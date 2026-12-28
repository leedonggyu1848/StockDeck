import test from 'node:test'
import assert from 'node:assert/strict'
import { aggregate, dayMs } from '../src/market/series.ts'
import { basisMarkers, basisTargets } from '../src/chart/basisMarkers.ts'

const start = Date.UTC(2025, 0, 6)
const daily = [100, 100, 50, 50, 50, 100, 90].map((close, i) => ({
  time: start + i * dayMs,
  open: close,
  low: close,
  high: close,
  close,
  volume: 50,
  reference: i === 6 ? 100 : close,
}))
test('기준가 단추끼리 겹치면 첫 날짜와 함께 겹친 날 수를 안내한다', () => {
  const visible = basisMarkers(daily, daily, '일', { offset: 0, count: daily.length })
  assert.deepEqual(
    basisTargets(visible, (i) => i * 6),
    [{ center: 12, count: 2, mark: visible[0] }],
  )
  assert.deepEqual(
    basisTargets(visible, (i) => i * 7).map((t) => t.center),
    [14, 35],
  )
  const monthly = aggregate(daily, '월')
  const marks = basisMarkers(daily, monthly, '월', { offset: 0, count: 1 })
  assert.deepEqual(
    basisTargets(marks, () => 12),
    [{ center: 12, count: 2, mark: marks[0] }],
  )
})
test('구간 시작 전 기준가는 제외하고 같은 주·월봉에 묶인 두 변경일을 유지한다', () => {
  const full = { offset: 0, count: daily.length }
  const indices = (bars, period, v) => basisMarkers(daily, bars, period, v).map((x) => x.index)
  assert.deepEqual(indices(daily, '일', full), [2, 5])
  assert.deepEqual(indices(daily, '일', { offset: 0, count: 5 }), [5])
  assert.deepEqual(indices(daily, '일', { offset: 2, count: 3 }), [])
  assert.deepEqual(indices(daily, '일', { offset: 2, count: 4 }), [2])
  for (const interval of ['주', '월']) {
    const bars = aggregate(daily, interval)
    assert.deepEqual(indices(bars, interval, { count: 1, offset: 0 }), [0, 0])
  }
  assert.deepEqual(basisMarkers(undefined, daily, '일', full), [])
  assert.deepEqual(basisMarkers(daily, daily, '1분', full), [])
})
test('빈 캔들을 다른 날짜에 대신 표시하지 않으며 잘못된 기준가를 변경으로 세지 않는다', () => {
  const raw = daily.filter((_, i) => i !== 2)
  assert.deepEqual(
    basisMarkers(daily, raw, '일', { count: 6, offset: 0 }).map((m) => m.time),
    [daily[5].time],
  )
  assert.deepEqual(
    basisMarkers(
      daily.map((r) => ({ ...r, reference: 0 })),
      daily,
      '일',
      { count: 7, offset: 0 },
    ),
    [],
  )
})
