import type { Bar } from '../../market/series.ts'
import { formula } from '../studies/formula.ts'
import type { Period } from './stats.ts'

export const strategies = {
  RSI: { buy: 'RSI(14) < 30', sell: 'RSI(14) > 70' },
  이동평균: { buy: 'SMA(C, 20) > SMA(C, 60)', sell: 'SMA(C, 20) < SMA(C, 60)' },
}
export type Strategy = keyof typeof strategies
export type OrderRules = { buy: string; sell: string }
export type Fill = { time: number; price: number; side: 'buy' | 'sell' }

function performance(curve: number[]): {
  curve: number[]
  positions?: number[]
  drawdown: number
  profit: number
} {
  let peak = 0,
    drawdown = 0
  for (const amount of curve) {
    peak = Math.max(peak, amount)
    drawdown = Math.min(drawdown, (amount / peak - 1) * 100)
  }
  return { curve, drawdown, profit: ((curve.at(-1) ?? 1) - 1) * 100 }
}

// 직전 봉 종가 신호만 받아 다음 봉 시가에 매매한다. 구간 전의 봉은 지표 준비에만 사용한다.
export function backtest(bars: readonly Bar[], range: Period, rules: OrderRules, costPercent = 0) {
  const [from, to] = range
  const first = bars[from],
    last = bars[to]
  if (
    !first ||
    !last ||
    from > to ||
    !Number.isFinite(costPercent) ||
    costPercent < 0 ||
    costPercent >= 100
  )
    return null
  const history = bars.slice(0, to)
  const buy = formula(rules.buy, history),
    sell = formula(rules.sell, history)
  let cash = 1,
    units = 0
  const curve = [1],
    hold = [1]
  const fills: Fill[] = []
  const fee = costPercent / 100
  bars.slice(from, to + 1).forEach((bar, i) => {
    const signal = from + i - 1
    if (buy[signal] && !sell[signal] && cash > 0) {
      units = cash / (bar.open * (1 + fee))
      cash = 0
      fills.push({ time: bar.time, price: bar.open, side: 'buy' })
    } else if (sell[signal] && !buy[signal] && units > 0) {
      cash = units * bar.open * (1 - fee)
      units = 0
      fills.push({ time: bar.time, price: bar.open, side: 'sell' })
    }
    curve.push(cash + units * bar.close)
    hold.push(bar.close / (first.open * (1 + fee)))
  })
  return {
    start: first.time,
    end: last.time,
    fills,
    active: performance(curve),
    hold: performance(hold),
  }
}
