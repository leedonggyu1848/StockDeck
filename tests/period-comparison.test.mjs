import { test } from 'node:test'
import assert from 'node:assert/strict'
import { percentAxis } from '../src/market/percentAxis.ts'
import { periodCsv } from '../src/market/periodExport.ts'
import { periodDates } from '../src/market/sessions.ts'
import { dayMs } from '../src/market/series.ts'
import {
  periodLine,
  periodValues,
  shorterPeriod,
  widestGap,
} from '../src/market/periodComparison.ts'

const t = (i) => Date.UTC(2024, 10, 4) + dayMs * i
const times = [0, 1, 2, 3, 4, 7].map(t)
const series = (prices) =>
  prices.map((close, i) => ({ time: times[i], volume: 10, reference: prices[i - 1], close }))
const build = (daily, price = daily.at(-1)?.close) =>
  periodLine(times, daily, { time: t(7), price })
test('기간 흐름은 N거래일 전 종가에서 시작하며 휴장일, 미확인 평일과 조회일 이후를 구분한다', () => {
  const records = times.map((time) => ({ time, count: 2 }))
  const bounds = { oldest: t(0), latest: t(7) }
  const days = (rows) => periodDates(rows, bounds, 5)
  assert.deepEqual(days([...records, { time: t(8), count: 2 }]).times, times)
  assert.match(days(records.slice(0, 4)).issue, /기준일/)
  assert.match(days(records.slice(1)).issue, /4일/)
  assert.match(days([...records, records[4]]).issue, /중복/)
  const partial = records.filter((r) => r.time !== t(3))
  assert.match(periodDates(partial, bounds, 4).issue, /2024.11.07/)
  assert.deepEqual(
    periodDates([...partial, { time: t(3), count: 0 }], bounds, 4).times,
    partial.map((r) => r.time),
  )
})
test('기준가가 바뀌어도 누적 등락과 고점·저점·회복을 같은 축으로 계산한다', () => {
  const prices = series([100, 120, 45, 50, 60, 132])
  prices[2].reference = 60
  prices[5].reference = 120
  prices.push({ time: t(8), volume: 5, close: 1, reference: 132 })
  const { line } = build(prices, 132)
  assert.deepEqual(line.changes, [0, 20, -10, 0, 20, 32])
  assert.deepEqual(line.rebased, [
    { time: t(2), previous: 120, base: 60 },
    { time: t(7), previous: 60, base: 120 },
  ])
  assert.deepEqual(line.drawdown.worst, { peak: 1, trough: 2, recovered: 4, depth: -25 })
  const base = build(series([10, 10, 10, 10, 11, 12])).line
  assert.deepEqual(periodValues(line, '종목 간 차이', base), [0, 20, -10, 0, 10, 12])
  assert.deepEqual(periodValues(line, '누적 등락률', base), line.changes)
  assert.equal(periodValues(line, '고점 대비', base)[2], -25)
  assert.deepEqual(widestGap([base, line]), { index: 1, gap: 20, high: 1, low: 0 })
  assert.equal(widestGap([line, line]), null)
})
test('시세 일부나 등락 기준가가 빠지면 다른 거래일을 대신 쓰지 않는다', () => {
  const bars = series([20, 21, 22, 23, 24, 25])
  assert.match(build(bars.filter((_, i) => i !== 3)).issue, /2024.11.07 거래 일봉 없음/)
  assert.match(build(bars, 30).issue, /종가 불일치/)
  assert.match(
    build([...bars.slice(-1), { ...bars.at(-1), time: t(8) }]).issue,
    /첫 거래 일봉 2024.11.11 · 기준일까지 1개/,
  )
  assert.match(build([{ ...bars.at(-1), time: t(8) }]).issue, /기준일까지 거래 일봉 없음/)
  assert.match(build([...bars, bars[5]]).issue, /일봉 중복/)
  assert.match(build([...bars, { ...bars[2], time: t(5) }]).issue, /날짜 불일치/)
  for (const missing of [
    { volume: 0 },
    { close: 0 },
    { reference: 0 },
    { reference: undefined },
    { reference: Infinity },
  ]) {
    const rows = bars.with(4, { ...bars[4], ...missing })
    assert.equal(build(rows).line, null)
  }
})
test('250일 누적 등락은 기준가를 여러 차례 변경한 일별 배율의 곱과 일치한다', () => {
  const daily = Array.from({ length: 251 }, (_, i) => ({
    time: t(i),
    close: 100 + Math.round(15 * Math.cos(i * 0.36)),
    volume: 10,
  }))
  daily.forEach((b, i) => {
    if (i) b.reference = daily[i - 1].close + (i % 27 === 0 ? 5 : 0)
  })
  const { line } = periodLine(
    daily.map((b) => b.time),
    daily,
    { time: t(250), price: daily.at(-1).close },
  )
  let value = 1,
    peak = 1
  for (const [i, bar] of daily.entries()) {
    if (i) value *= bar.close / bar.reference
    peak = Math.max(peak, value)
    assert.ok(Math.abs(line.changes[i] - (value - 1) * 100) < 1e-9)
    assert.ok(Math.abs(line.drawdown.values[i] - (value / peak - 1) * 100) < 1e-9)
  }
})

test('퍼센트 축은 표시 중인 모든 선과 0을 포함하고 범위에 맞게 눈금 간격을 고른다', () => {
  for (const rates of [
    [0],
    [0.00197, 0.007],
    [-95.7, -0.2],
    [50, 0, 120000],
    [-7.87, 8.45, 0],
    [-0.037, 0.09],
  ]) {
    const { ticks, y } = percentAxis(rates)
    assert.ok(ticks.includes(0))
    assert.ok(ticks.length >= 3 && ticks.length <= 7)
    assert.equal(new Set(ticks).size, ticks.length)
    assert.ok(Math.abs(y(ticks.at(-1))) < 1e-9)
    assert.ok(Math.abs(y(ticks[0]) - 100) < 1e-9)
    for (const rate of rates) assert.ok(y(rate) >= 0 && y(rate) <= 100)
  }
})

test('기간 제안은 더 짧은 선택지 중 모든 종목이 동일하게 비교되는 가장 긴 기간이다', () => {
  const daily = Array.from({ length: 86 }, (_, i) => ({
    time: t(i),
    close: 100,
    volume: 1,
    reference: 100,
  }))
  const sessions = daily.map(({ time }) => ({ time, count: 2 }))
  const quote = { time: t(85), price: 100 }
  const compare = (other) =>
    shorterPeriod(sessions, { oldest: t(0), latest: t(85) }, 120, [
      { daily, quote },
      { daily: other, quote },
    ])
  assert.equal(compare(daily), 60)
  assert.equal(compare(daily.slice(26)), 20)
  assert.equal(compare(daily.filter((_, i) => i !== 78)), 5)
  assert.equal(compare(daily.slice(-5)), undefined)
})

test('기간 흐름 CSV는 거래일 순으로 선택한 기준과 차이를 쓰고 해당일 이후의 낙폭을 반영하지 않는다', () => {
  const prices = series([100, 120, 45, 50, 60, 66])
  prices[2].reference = 60
  const rows = [
    { stock: { code: '01000A', name: '+첫째', market: 'KOSPI' }, line: build(prices).line },
    {
      stock: { code: '003321', name: '둘째', market: 'KOSDAQ' },
      line: build(series([10, 10, 10, 10, 11, 12])).line,
    },
  ]
  const data = periodCsv(rows, '003321').split('\r\n')
  assert.equal(data.length, 13)
  assert.match(data[1], /"01000A","'\+첫째","KOSPI","003321","둘째",100,,,10,,0,0,0,0,/)
  assert.match(data[3], /120,100,"동일",10,,20,20,0,0,/)
  assert.match(data[5], /45,60,"변경",10,,-10,-10,-25,-25,/)
  assert.match(data[11], /66,60,"동일",10,,32,12,0,-25,/)
  assert.throws(() => periodCsv(rows, '000001'))
  rows[0].line.bars[2].time = t(3)
  assert.throws(() => periodCsv(rows, '003321'))
})
