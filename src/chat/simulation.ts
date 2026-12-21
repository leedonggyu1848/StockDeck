import { backtest, strategies, type Strategy } from '../chart/analysis/backtest.ts'
import type { Bar } from '../market/series.ts'
export type { Strategy } from '../chart/analysis/backtest.ts'

export function simulate(bars: readonly Bar[], strategy: Strategy, years: number) {
  const last = bars.at(-1)
  if (!last) return null
  const start = new Date(last.time)
  start.setUTCFullYear(start.getUTCFullYear() - years)
  const from = bars.findIndex((b) => b.time >= start.getTime())
  const result = backtest(bars, [from, bars.length - 1], strategies[strategy])
  return result ? { ...result, strategy, years } : null
}
export type Report = NonNullable<ReturnType<typeof simulate>>
