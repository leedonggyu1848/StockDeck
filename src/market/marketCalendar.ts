import { api, type Bounds } from './api.ts'
import { currentPeriod } from './connectionState.ts'
import { dailyTotals, type Daily } from './context.ts'
import { day } from './format.ts'
import type { Market } from './rankings.ts'
import { resource } from './resource.ts'
import { dayMs } from './series.ts'
import type { Session } from './sessions.ts'

export const calendarSource = resource(async () => {
  const { oldest, latest } = currentPeriod()
  return api<Daily[]>('market/calendar?oldest=' + oldest + '&latest=' + latest)
})

export type MarketDate = {
  time: number
  counts?: Omit<Daily, 'market'>
  advance: number
  amount: number
  unchecked: boolean
}
export type MarketMonth = {
  key: string
  start: number
  partial: boolean
  days: MarketDate[]
  observed: number
  majority: number
  advance: number
  amount: number
}

function mean(list: readonly number[]) {
  const values = list.filter(Number.isFinite)
  return values.length ? values.reduce((sum, n) => sum + n, 0) / values.length : Number.NaN
}

// 전체 시장의 하루 비율은 두 시장의 거래 종목 수로 가중한다.
// 월평균은 매 거래일의 비율에 같은 가중치를 둔다. 일부 기간과 미확인 날짜를 표시한다.
export function marketCalendar(
  rows: readonly Daily[],
  sessions: readonly Session[],
  market: Market,
  period: Bounds,
) {
  const totals = dailyTotals(rows, market)
  const calendar = new Map(sessions.map((s) => [s.time, s.count]))
  const first = new Date(period.oldest)
  const months: MarketMonth[] = []
  for (let m = first.getUTCMonth(); ; m++) {
    const start = Date.UTC(first.getUTCFullYear(), m, 1)
    if (start > period.latest) break
    const end = Date.UTC(first.getUTCFullYear(), m + 1, 1)
    const days: MarketDate[] = []
    let partial = false
    for (let time = start; time < end; time += dayMs) {
      const session = calendar.get(time)
      if (session === 0) continue
      if (session === undefined) {
        const wd = new Date(time).getUTCDay()
        if (wd === 0 || wd === 6) continue
      }
      if (time < period.oldest || time > period.latest) {
        partial = true
        continue
      }
      const counts = session ? totals.get(time) : undefined
      const n = counts ? counts.up + counts.flat + counts.down : 0
      if (!counts || !n) partial = true
      days.push({
        time,
        counts,
        unchecked: session === undefined,
        advance: counts && n ? (counts.up * 100) / n : Number.NaN,
        amount: counts?.amount ?? Number.NaN,
      })
    }
    if (!days.length) continue
    months.push({
      key: day(start).slice(0, 7),
      start,
      partial,
      days,
      observed: days.filter((d) => Number.isFinite(d.advance)).length,
      majority: days.filter((d) => d.advance > 50).length,
      advance: mean(days.map((d) => d.advance)),
      amount: mean(days.map((d) => d.amount)),
    })
  }
  return months
}
