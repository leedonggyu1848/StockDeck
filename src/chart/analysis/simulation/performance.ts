import { day } from '../../../market/format.ts'
import { dayMs, tradingDay } from '../../../market/series.ts'
import type { Execution } from './simulate.ts'

export function summarize(
  times: number[],
  curve: number[],
  fills: Execution[],
  periods = 252,
  begin = times[0]!,
) {
  const first = curve[0]!,
    last = curve.at(-1)!
  let peak = first,
    drawdown = 0,
    previous = first,
    losses = 0,
    maxLosses = 0,
    profit = 0,
    loss = 0,
    wins = 0,
    losers = 0,
    daysHeld = 0,
    closed = 0
  const months: Record<string, number> = {},
    years: Record<string, number> = {}
  const daily = new Map<number, number>()
  times.forEach((t, i) => {
    const amount = curve[i + 1]!
    peak = Math.max(peak, amount)
    drawdown = Math.min(drawdown, 100 * (amount / peak - 1))
    daily.set(tradingDay(t), amount)
    const date = day(t)
    for (const [group, key] of [
      [months, date.slice(0, 7)],
      [years, date.slice(0, 4)],
    ] as const) {
      group[key] = (group[key] ?? 1) * (previous > 0 ? amount / previous : 1)
    }
    previous = amount
  })
  previous = first
  const returns: number[] = []
  for (const amount of daily.values()) {
    if (previous > 0) returns.push(amount / previous - 1)
    previous = amount
  }
  const n = returns.length
  const mean = returns.reduce((s, v) => s + v, 0) / n
  const deviation = Math.sqrt(returns.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1))
  const downside = Math.sqrt(returns.reduce((s, v) => s + Math.min(0, v) ** 2, 0) / n)
  for (const f of fills) {
    if (f.pnl == null) continue
    closed++
    daysHeld += f.days ?? 0
    losses = f.pnl < 0 ? losses + 1 : 0
    maxLosses = Math.max(maxLosses, losses)
    if (f.pnl > 0) {
      profit += f.pnl
      wins++
    }
    if (f.pnl < 0) {
      loss -= f.pnl
      losers++
    }
  }
  const duration = (times.at(-1)! - begin) / dayMs
  const cagr = duration > 0 && last >= 0 ? 100 * ((last / first) ** (365.25 / duration) - 1) : null
  return {
    balance: last,
    profit: 100 * (last / first - 1),
    drawdown,
    cagr: cagr != null && Number.isFinite(cagr) ? cagr : null,
    sharpe: deviation > 0 ? (mean / deviation) * Math.sqrt(periods) : null,
    sortino: n > 1 && downside > 0 ? (mean / downside) * Math.sqrt(periods) : null,
    closed,
    winRate: closed ? (100 * wins) / closed : null,
    payoff: losers && wins ? profit / wins / (loss / losers) : null,
    factor: loss ? profit / loss : null,
    averageDays: closed ? daysHeld / closed : null,
    maxLosses,
    realized: profit - loss,
    months,
    years,
  }
}
export type Stats = ReturnType<typeof summarize>
