import assert from 'node:assert/strict'
import { test } from 'node:test'
import { basisCsv, basisPoints, basisViews } from '../src/chart/analysis/basisPath.ts'
import { dayMs } from '../src/market/series.ts'
import { rangeChange } from '../src/market/dailyChange.ts'

const times = [0, 1, 2, 3, 4].map((i) => Date.UTC(2026, 11, 14) + i * dayMs)
const daily = [90, 120, 45, 60, 132].map((close, i) => ({
  time: times[i],
  open: i ? close : 100,
  close,
  volume: 1,
  reference: [90, 90, 60, 45, 120][i],
}))
const sessions = times.map((time) => ({ time, count: 1 }))
const range = rangeChange(daily, sessions, times[0], times.at(-1))
const points = basisPoints(range.path)

test('두 기준의 첫 시가와 이후 종가로 당일과 누적, 고점 대비를 구별한다', () => {
  assert.deepEqual(
    points.map((p) => p.changed),
    [false, false, true, false, true],
  )
  assert.deepEqual(
    points.map((p) => p['누적 등락률']),
    [
      [-10, -10],
      [20, 20],
      [-55, -10],
      [-40, 20],
      [32, 32],
    ],
  )
  assert.deepEqual(points[0]['하루 등락률'], [-10, -10])
  assert.deepEqual(points[2]['하루 등락률'], [-62.5, -25])
  assert.deepEqual(points[4]['하루 등락률'], [120, 10])
  assert.deepEqual(points[2]['고점 대비'], [-62.5, -25])
  assert.deepEqual(points[3]['고점 대비'], [-50, 0])
  assert.ok(points[0]['고점 대비'].every((v) => Math.abs(v + 10) < 1e-9))
  assert.ok(Math.abs(points.at(-1)['누적 등락률'][1] - range.rate) < 1e-9)
})

test('시가와 첫 기준가가 달라도 첫날을 같은 구간으로 두며 첫 기준가 누락도 계산 가능하다', () => {
  const clipped = rangeChange(daily, sessions, times[2], times[4])
  const rows = basisPoints(clipped.path)
  assert.equal(rows[0].changed, false)
  assert.equal(rows[0].previous, undefined)
  assert.deepEqual(rows[0]['누적 등락률'], [0, 0])
  const bars = [{ ...daily[0], reference: undefined }, ...daily.slice(1)]
  const data = basisPoints(rangeChange(bars, sessions, times[0], times.at(-1)).path)
  for (const view of basisViews)
    assert.deepEqual(
      data.map((r) => r[view]),
      points.map((r) => r[view]),
    )
})

test('비교 CSV가 각 거래일의 원주가, 기준가, 세 지표의 두 값과 차이를 남긴다', () => {
  const file = basisCsv({ code: '005930', name: '=A1' }, points)
  const [header, ...rows] = file.slice(1).split('\r\n')
  assert.equal(header.split(',').length, 20)
  assert.equal(rows.length, 5)
  assert.match(rows[0], /^"005930","'=A1","2026-12-14",100,90,,90,,100,"첫 시가"/)
  assert.match(rows[2], /45,45,120,60,"예",100/)
  assert.match(rows[2], /,-55,-10,45,-62.5,-25,37.5,-62.5,-25,37.5,/)
  assert.ok(rows.every((row) => row.endsWith('현금배당 미포함"')))
  assert.throws(() => basisCsv({ code: '', name: '' }, []))
})
