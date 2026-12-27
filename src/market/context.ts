import { api } from './api.ts'
import { currentPeriod } from './connectionState.ts'
import { resource } from './resource.ts'
import type { Listing } from './catalog.ts'
import type { Market } from './rankings.ts'

export type Rebase = { time: number; previous: number; base: number }
export type Activity = {
  changes: Record<5 | 20 | 60, number | null>
  trend20Bps?: number[] | null
  rebase: Rebase | null
  close5: number | null
  close20: number | null
  close60: number | null
  meanVolume: number | null
  meanAmount: number | null
  high20: number | null
  low20: number | null
}
export type Daily = {
  time: number
  market: Listing['market']
  up: number
  flat: number
  down: number
  amount: number
}
export type MarketContext = {
  missingWeekday?: number
  days: number[]
  breadth: Daily[]
  activity: Record<string, Activity>
}
export function historySource(until?: number) {
  return resource(async () => {
    const { oldest, latest: applied } = currentPeriod()
    const latest = until ?? applied
    const data = await api<MarketContext>('market/context?oldest=' + oldest + '&latest=' + latest)
    if (data.days[0] !== latest) throw Error('시세 기준일이 달라요. 새로고침 후 다시 시도하세요.')
    return data
  })
}
export const contextSource = historySource()

export function dailyTotals(rows: readonly Daily[], market: Market) {
  const byDate = new Map<number, Omit<Daily, 'market'>>()
  for (const row of rows) {
    if (market !== '전체' && market !== row.market) continue
    const point = byDate.get(row.time) ?? { time: row.time, up: 0, flat: 0, down: 0, amount: 0 }
    point.up += row.up
    point.down += row.down
    point.flat += row.flat
    point.amount += row.amount
    byDate.set(row.time, point)
  }
  return byDate
}

export function marketSeries(data: MarketContext, market: Market) {
  const byDate = dailyTotals(data.breadth, market)
  const series = data.days.toReversed().map((time) => {
    const row = byDate.get(time)
    if (!row) return null
    const count = row.up + row.flat + row.down
    return count ? { ...row, advance: (100 * row.up) / count, count } : null
  })
  // 먼저 전체 범위에서 비교한 뒤 화면을 자른다. 왼쪽 끝에도 선택일 이전의 자료만 쓴다.
  return series.map((point, i) => {
    if (!point) return null
    const previous = series[i - 1]
    const prior = series.slice(Math.max(i - 20, 0), i)
    const mean =
      prior.length === 20 && prior.every((p) => p && Number.isFinite(p.amount))
        ? prior.reduce((sum, p) => sum + p!.amount, 0) / 20
        : null
    return {
      ...point,
      previous: previous?.advance ?? null,
      difference: previous ? point.advance - previous.advance : Number.NaN,
      mean,
      amountRatio: multiple(point.amount, mean),
    }
  })
}

export function pointDifference(diff: number) {
  if (!Number.isFinite(diff)) return '—'
  const rounded = Math.round(diff * 10) / 10
  return (rounded > 0 ? '+' : '') + rounded.toFixed(1) + '%p'
}

export const periods = [5, 20, 60] as const
export function priceChange(price: number, base: number | undefined | null) {
  return base != null && base > 0 && price > 0 ? ((price - base) / base) * 100 : Number.NaN
}
export function multiple(value: number | undefined, mean: number | null | undefined) {
  return value != null && mean != null && mean > 0 ? value / mean : Number.NaN
}
