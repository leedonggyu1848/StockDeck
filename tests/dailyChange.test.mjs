import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rangeChange, calendarIndex, compoundChange } from '../src/market/dailyChange.ts'
import { dayMs } from '../src/market/series.ts'

const start = Date.UTC(2025, 0, 3)
const t = (i) => start + i * dayMs
const sessions = [0, 3, 4, 5].map((i) => ({ time: t(i), count: i === 4 ? 0 : 1 }))
const bars = [
  { time: t(0), open: 100, close: 110, reference: 200, volume: 5 },
  { time: t(3), open: 51, close: 54, reference: 55, volume: 1 },
  { time: t(5), open: 55, close: 60, reference: 54, volume: 1 },
]
const range = (rows = bars, market = sessions) => rangeChange(rows, market, t(0), t(5))

test('선택 구간의 첫 시가와 이후 등락 기준가를 사용하고 휴장과 주말을 제외한다', () => {
  const { rate, absent, unchecked, noBase } = range()
  assert.deepEqual([absent, unchecked, noBase], [[], [], []])
  assert.ok(Math.abs(rate - 20) < 1e-9)
  const read = calendarIndex(bars, sessions)
  const observed = [0, 3, 5].map((i) => read(t(i)))
  assert.ok(Math.abs(compoundChange(observed, 'reference') + 40) < 1e-9)
  assert.ok(Math.abs(rangeChange(bars, sessions, t(0), t(0)).rate - 10) < 1e-9)
  assert.ok(
    Math.abs(range([{ ...bars[0], reference: undefined }, ...bars.slice(1)]).rate - 20) < 1e-9,
  )
})
test('일봉 부재, 시장 미조회와 기준가 누락을 따로 세고 불완전할 때 누적하지 않는다', () => {
  const absent = range([bars[0], bars[2]])
  const idle = range([bars[0], { ...bars[1], volume: 0 }, bars[2]])
  const unverified = range(
    bars,
    sessions.filter((s) => s.time !== t(4)),
  )
  const mismatch = range(
    bars,
    sessions.map((s) => (s.time === t(3) ? { ...s, count: 0 } : s)),
  )
  const noBase = range([bars[0], { ...bars[1], reference: 0 }, bars[2]])
  assert.deepEqual(absent.absent, [t(3)])
  assert.deepEqual(idle.absent, [t(3)])
  assert.deepEqual(unverified.unchecked, [t(4)])
  assert.deepEqual(mismatch.unchecked, [t(3)])
  assert.deepEqual(noBase.noBase, [t(3)])
  for (const result of [absent, idle, unverified, mismatch, noBase])
    assert.ok(Number.isNaN(result.rate))
  assert.ok(Number.isNaN(rangeChange(bars, sessions, t(1), t(5)).rate))
  assert.ok(Number.isNaN(rangeChange(bars, sessions, t(0), t(4)).rate))
  assert.ok(Number.isNaN(compoundChange([], 'open')))
})
test('등락 기준가가 모두 전일 종가와 같을 때는 장기간에도 종가와 시가의 비율과 일치한다', () => {
  const rows = Array.from({ length: 2000 }, (_, i) => ({
    time: t(i),
    open: i + 10000,
    close: i + 10001,
    reference: i + 10000,
    volume: 1,
  }))
  const sessions = rows.map(({ time }) => ({ time, count: 1 }))
  assert.ok(Math.abs(rangeChange(rows, sessions, t(0), t(1999)).rate - 20) < 1e-8)
})

test('구간의 모든 일봉과 기준가를 검증한 뒤에만 같은 단위의 종가 경로를 돌려준다', () => {
  assert.deepEqual(range().path, { bars, prices: [110, 108, 120] })
  const duplicated = range([...bars, bars[1], bars[1]])
  assert.deepEqual(duplicated.duplicate, [t(3)])
  for (const report of [
    duplicated,
    range([bars[0], bars[2]]),
    range(
      bars,
      sessions.filter((s) => s.time !== t(4)),
    ),
    range([{ ...bars[0], open: 0 }, ...bars.slice(1)]),
    range([bars[0], { ...bars[1], reference: Infinity }, bars[2]]),
    range([bars[0], { ...bars[1], close: Infinity }, bars[2]]),
  ]) {
    assert.equal(report.path, null)
    assert.ok(Number.isNaN(report.rate))
  }
  const back = range([...bars.slice(0, 2), { ...bars[2], reference: 108, close: 100 }])
  assert.equal(back.rate, 0)
  assert.deepEqual(back.path.prices, [110, 108, 100])
})
