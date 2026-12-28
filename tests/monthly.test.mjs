import { test } from 'node:test'
import assert from 'node:assert/strict'
import { yearlyCalendar } from '../src/market/calendarYears.ts'
import { monthlyCalendar } from '../src/company/monthly.ts'
import { dayMs } from '../src/market/series.ts'

const t = Date.UTC(2025, 11, 30)
const bar = (n, close, reference) => ({
  time: t + n * dayMs,
  close,
  reference,
  volume: 20,
  amount: close * 20,
})
const market = [1, 1, 0, 1, 0, 0, 1].map((count, i) => ({ time: t + i * dayMs, count }))
const bars = [bar(0, 110, 100), bar(1, 990, 1100), bar(3, 990, 990), bar(6, 1020, 990)]
const span = { oldest: t, latest: t + 6 * dayMs }

test('월별 누적 등락은 퍼센트를 더하지 않고 기준가 변경과 연도 경계를 처리한다', () => {
  const months = monthlyCalendar(bars, market, span)
  assert.deepEqual(
    months.map((m) => m.key),
    ['2025.12', '2026.01'],
  )
  const [dec, jan] = months
  assert.equal(dec.count, 2)
  assert.ok(Math.abs(dec.rate + 1) < 1e-9)
  assert.ok(dec.partial && jan.partial)
  assert.deepEqual([dec.up, dec.flat, dec.down, dec.amount], [1, 0, 1, 22000])
  assert.deepEqual([jan.up, jan.flat, jan.down], [1, 1, 0])
  const rows = yearlyCalendar(months)
  assert.deepEqual(
    rows.map(([year]) => year),
    ['2026', '2025'],
  )
  assert.equal(rows[1][1][11], dec)
  assert.equal(rows[0][1][0], jan)
  assert.equal(rows[0][1][1], undefined)
})
test('휴장, 미조회, 일봉 없음, 미제공 기준가를 구분해 빈 날을 보합으로 간주하지 않는다', () => {
  const [, month] = monthlyCalendar(bars.slice(0, -1), market, span)
  assert.equal(month.days.length, 2)
  assert.equal(month.days[1].bar, undefined)
  assert.equal(month.days[1].unchecked, false)
  assert.ok(Number.isNaN(month.rate) && Number.isNaN(month.amount))
  assert.equal(month.flat, 1)
  const [dec] = monthlyCalendar(bars, market.slice(1), span)
  assert.ok(dec.days[0].unchecked && Number.isNaN(dec.rate))
  const [noBase] = monthlyCalendar([bar(0, 100, 0), ...bars.slice(1)], market, span)
  assert.ok(Number.isNaN(noBase.rate))
  assert.equal(noBase.amount, 21800)
  assert.deepEqual(monthlyCalendar([], market, span), [])
})
