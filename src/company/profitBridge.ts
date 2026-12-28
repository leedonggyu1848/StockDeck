import type { Earnings } from '../market/api.ts'

type Statement = Pick<Earnings, 'sales' | 'profit' | 'consolidated'>

// 이전 이익률을 고정하고 매출을 먼저 바꾼다. 매출과 이익률의 동시 변화분은
// 이번 매출에 이익률 차이를 적용하는 두 번째 단계에 포함된다.
export function profitBridge(before: Statement, after: Statement) {
  const { sales: oldSales, profit: oldProfit } = before
  const { sales, profit } = after
  if (
    before.consolidated !== after.consolidated ||
    oldSales == null ||
    sales == null ||
    oldProfit == null ||
    profit == null ||
    oldSales <= 0 ||
    sales <= 0 ||
    ![oldSales, oldProfit, sales, profit].every(Number.isFinite)
  )
    return null
  const priorMargin = oldProfit / oldSales
  const margin = profit / sales
  const change = profit - oldProfit
  const scaled = (sales - oldSales) * priorMargin
  const rest = change - scaled
  if (![priorMargin, margin, change, scaled, rest].every(Number.isFinite)) return null
  // 매출 배수가 소수인 경우에도 같은 이익률을 미세한 감소로 표시하지 않는다.
  const tolerance =
    Number.EPSILON * 8 * Math.max(Math.abs(oldProfit), Math.abs(profit), Math.abs(scaled))
  const salesEffect =
    Math.abs(scaled) <= tolerance ? 0 : Math.abs(rest) <= tolerance ? change : scaled
  const marginEffect = change - salesEffect
  const atPriorMargin = oldProfit + salesEffect
  const steps = [
    { label: '이전 이익', from: 0, to: oldProfit, value: oldProfit, delta: false },
    { label: '매출 변화', from: oldProfit, to: atPriorMargin, value: salesEffect, delta: true },
    { label: '이익률 변화', from: atPriorMargin, to: profit, value: marginEffect, delta: true },
    { label: '이번 이익', from: 0, to: profit, value: profit, delta: false },
  ]
  const low = Math.min(0, oldProfit, atPriorMargin, profit)
  const high = Math.max(0, oldProfit, atPriorMargin, profit)
  const position = (v: number) => (low === high ? 50 : (100 * (v - low)) / (high - low))
  return {
    oldSales,
    oldProfit,
    sales,
    profit,
    priorMargin,
    margin,
    change,
    atPriorMargin,
    salesEffect,
    marginEffect,
    zero: position(0),
    steps: steps.map((step) => ({
      ...step,
      left: position(Math.min(step.from, step.to)),
      width: Math.abs(position(step.from) - position(step.to)),
      end: position(step.to),
    })),
  }
}
