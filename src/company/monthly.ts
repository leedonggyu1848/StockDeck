import type { Bounds } from '../market/api.ts'
import { calendarIndex, compoundChange, type CalendarDay } from '../market/dailyChange.ts'
import { day } from '../market/format.ts'
import type { Session } from '../market/sessions.ts'
import { dayMs, type Bar } from '../market/series.ts'

export type { CalendarDay }
export type PriceMonth = {
  key: string
  start: number
  days: CalendarDay[]
  count: number
  up: number
  down: number
  flat: number
  amount: number
  rate: number
  partial: boolean
}

function summarize(start: number, days: CalendarDay[], partial: boolean): PriceMonth {
  let count = 0,
    up = 0,
    down = 0,
    flat = 0,
    amount = 0
  for (const entry of days) {
    const bar = entry.bar
    if (bar) {
      amount += bar.amount ?? Number.NaN
      count++
    }
    if (!bar || !Number.isFinite(entry.rate) || !bar.reference) continue
    if (entry.rate > 0) up++
    else if (entry.rate < 0) down++
    else flat++
  }
  return {
    key: day(start).slice(0, 7),
    start,
    days,
    count,
    up,
    down,
    flat,
    amount: count && count === days.length ? amount : Number.NaN,
    rate: compoundChange(days, 'reference'),
    partial,
  }
}

// 거래량 0 또는 시·고·저가가 없는 날은 봉 API에서 빠진다.
// 시장 거래일과 대조해 비어 있는 날을 보합으로 채우지 않는다.
export function monthlyCalendar(
  daily: readonly Bar[],
  sessions: readonly Session[],
  period: Bounds,
) {
  const read = calendarIndex(daily, sessions)
  const first = daily.find((b) => b.time >= period.oldest && b.time <= period.latest)
  if (!first) return []
  const start = new Date(first.time)
  const months: PriceMonth[] = []
  for (let m = start.getUTCMonth(); ; m++) {
    const from = Date.UTC(start.getUTCFullYear(), m, 1)
    if (from > period.latest) break
    const end = Date.UTC(start.getUTCFullYear(), m + 1, 1)
    const days: CalendarDay[] = []
    let partial = false
    for (let time = from; time < end; time += dayMs) {
      const entry = read(time)
      if (!entry) continue
      if (time < period.oldest || time > period.latest) partial = true
      else days.push(entry)
    }
    if (days.length) months.push(summarize(from, days, partial))
  }
  return months
}

export function yearlyCalendar(months: readonly PriceMonth[]) {
  const byYear = new Map<string, (PriceMonth | undefined)[]>()
  for (const item of months) {
    const year = item.key.slice(0, 4)
    const row = byYear.get(year) ?? Array<PriceMonth | undefined>(12).fill(undefined)
    row[new Date(item.start).getUTCMonth()] = item
    byYear.set(year, row)
  }
  return [...byYear].reverse()
}
