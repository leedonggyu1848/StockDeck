import { test } from 'node:test'
import assert from 'node:assert/strict'
import { marketCalendar } from '../src/market/marketCalendar.ts'
import { dayMs } from '../src/market/series.ts'

const oldest = Date.UTC(2025, 11, 30)
const time = (n) => oldest + n * dayMs
const period = { oldest, latest: time(6) }
const row = (n, market, up, flat, down, amount) => ({
  time: time(n),
  market,
  up,
  flat,
  down,
  amount,
})
const sessions = [1, 1, 0, 1, undefined, undefined, 1].flatMap((count, i) =>
  count == null ? [] : [{ time: time(i), count }],
)
const data = [
  row(0, 'KOSPI', 3, 0, 0, 100),
  row(0, 'KOSDAQ', 0, 0, 1, 500),
  row(1, 'KOSPI', 0, 0, 1, 200),
  row(3, 'KOSPI', 1, 1, 0, 100),
  row(6, 'KOSDAQ', 1, 0, 0, 50),
]

test('시장 달력은 날짜별 상승 비율을 계산한 뒤 일평균을 구하고 두 시장의 거래대금을 합산한다', () => {
  const [dec, jan] = marketCalendar(data, sessions, '전체', period)
  assert.equal(dec.key, '2025.12')
  assert.equal(jan.key, '2026.01')
  assert.deepEqual(
    dec.days.map((d) => d.advance),
    [75, 0],
  )
  assert.equal(dec.advance, 37.5)
  assert.equal(dec.amount, 400)
  assert.equal(dec.majority, 1)
  assert.equal(dec.observed, 2)
  assert.ok(dec.partial && jan.partial)
  assert.deepEqual(
    jan.days.map((d) => d.time),
    [time(3), time(6)],
  )
  assert.equal(jan.advance, 75)
  assert.equal(jan.majority, 1)
  const [kospi] = marketCalendar(data, sessions, 'KOSPI', period)
  assert.equal(kospi.advance, 50)
  assert.equal(kospi.amount, 150)
})
test('거래일 누락과 미확인은 보합으로 채우지 않고 등락률이 비어 있어도 거래대금을 유지한다', () => {
  const days = sessions.filter((r) => r.time !== time(1))
  const [dec, jan] = marketCalendar([row(0, 'KOSPI', 0, 0, 0, 600)], days, '전체', period)
  assert.equal(dec.days[1].unchecked, true)
  assert.ok(Number.isNaN(dec.advance))
  assert.equal(dec.observed, 0)
  assert.equal(dec.amount, 600)
  assert.equal(jan.days[0].unchecked, false)
  assert.ok(!jan.days[0].counts)
  assert.ok(Number.isNaN(jan.amount))
})
test('검사한 빈 날짜와 주말은 월평균의 분모에 들어가지 않는다', () => {
  const start = Date.UTC(2025, 8, 1)
  const days = Array.from({ length: 30 }, (_, i) => ({
    time: start + i * dayMs,
    count: i === 0 ? 1 : 0,
  }))
  const [month] = marketCalendar([{ ...data[0], time: start }], days, '전체', {
    oldest: start,
    latest: start + 29 * dayMs,
  })
  assert.equal(month.partial, false)
  assert.equal(month.advance, 100)
  assert.equal(month.days.length, 1)
})
