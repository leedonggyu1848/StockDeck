import { rsi, sma } from '../chart/indicators.ts'
import type { Bar } from '../market/series.ts'

export type Strategy = 'RSI' | '이동평균'
type Signal = 'buy' | 'sell' | 'wait'

function signals(bars: readonly Bar[], strategy: Strategy): Signal[] {
  const data = bars.map((bar) => bar.close)
  if (strategy === 'RSI')
    return rsi(data, 14).map((v) =>
      v === null ? 'wait' : v < 30 ? 'buy' : v > 70 ? 'sell' : 'wait',
    )
  const fast = sma(data, 20)
  const slow = sma(data, 60)
  return fast.map((v, i) => {
    const other = slow[i]
    return v == null || other == null || v === other ? 'wait' : v > other ? 'buy' : 'sell'
  })
}

function performance(curve: number[]) {
  let peak = 0,
    drawdown = 0
  for (const amount of curve) {
    peak = Math.max(peak, amount)
    drawdown = Math.min(drawdown, (amount / peak - 1) * 100)
  }
  return { curve, drawdown, profit: ((curve.at(-1) ?? 1) - 1) * 100 }
}

// 전일 종가로 판단하고 다음 거래일 시가에만 매매한다. 마지막 날에는 종가로 평가한다.
export function simulate(bars: readonly Bar[], strategy: Strategy, years: number) {
  const last = bars.at(-1)
  if (!last) return null
  const start = new Date(last.time)
  start.setUTCFullYear(start.getUTCFullYear() - years)
  const from = bars.findIndex((b) => b.time >= start.getTime())
  const first = bars[from]
  if (!first) return null
  const decisions = signals(bars, strategy)
  let cash = 1,
    units = 0
  const curve = [1],
    hold = [1]
  const fills: { time: number; price: number; side: 'buy' | 'sell' }[] = []
  bars.slice(from).forEach((bar, i) => {
    const side = decisions[from + i - 1]
    if (side === 'buy' && cash > 0) {
      units = cash / bar.open
      cash = 0
      fills.push({ time: bar.time, price: bar.open, side })
    } else if (side === 'sell' && units > 0) {
      cash = units * bar.open
      units = 0
      fills.push({ time: bar.time, price: bar.open, side })
    }
    curve.push(cash + units * bar.close)
    hold.push(bar.close / first.open)
  })
  return {
    strategy,
    years,
    start: first.time,
    end: last.time,
    fills,
    active: performance(curve),
    hold: performance(hold),
  }
}
export type Report = NonNullable<ReturnType<typeof simulate>>
