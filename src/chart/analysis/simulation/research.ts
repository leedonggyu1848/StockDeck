import { metrics, groups, type Key, type Basis } from '../../../company/indicators.ts'
import type { Bar, Interval, Pricing } from '../../../market/series.ts'
import type { Bounds } from '../../../market/api.ts'
import type { selection } from '../selection.ts'
import { simulate, validate, type Plan, type Simulation, type Asset } from './simulate.ts'
import { formulaLookback, parseFormula } from '../../studies/formula.ts'
import type { Stats } from './performance.ts'

export const tokens = new Map(
  (Object.keys(metrics) as Key[]).map((k) => [
    k.replace(/[A-Z]/g, (v) => '_' + v).toUpperCase(),
    k,
  ]),
)
export const flows = new Set(groups['수급'])
export const market = new Set(groups['시장'])
export type Task = '단일 종목' | '전략 비교' | '일괄 검사' | '포트폴리오' | '최적화'
export type Job = {
  task: Task
  plans: Plan[]
  codes: string[]
  bars: readonly Bar[]
  code: string
  interval: Interval
  pricing: Pricing
  selection?: ReturnType<typeof selection>
  bounds?: Bounds
  range: readonly [number, number]
  basis: Basis
  parameters: string
  train: number
  dividends: string
}
export type Row = { label: string; stats: Stats; plan?: Plan; code?: string }
export type ResearchMessage = { progress: string } | { error: string } | { output: Output }
export type Output = { result?: Simulation; rows: Row[]; warnings: string[]; title: string }
export function dailyWarmup(plan: Plan) {
  const extra = new Set(tokens.keys())
  const prior = Math.max(
    ...[plan.buy, plan.sell].map((rule) => formulaLookback(parseFormula(rule, extra))),
  )
  // 구간 첫 시가의 주문 신호는 직전 봉에서 결정한다.
  return Number.isFinite(prior) && prior < 10000 ? prior + 1 : null
}

export function requested(plans: Plan[], interval: Interval) {
  const used = new Set<Key>()
  for (const p of plans) {
    validate(p)
    for (const text of [p.buy, p.sell]) {
      parseFormula(text, new Set(tokens.keys()))
      for (const word of text.toUpperCase().match(/[A-Z_][A-Z_0-9]*/g) ?? []) {
        const key = tokens.get(word)
        if (key) used.add(key)
        if (
          (word === 'DAY' && ['일', '주', '월'].includes(interval)) ||
          (word === 'WEEK' && ['주', '월'].includes(interval)) ||
          (word === 'MONTH' && interval === '월')
        )
          throw Error('현재 봉보다 긴 주기만 사용할 수 있습니다.')
      }
    }
  }
  return used
}
export function grid(plan: Plan, text: string) {
  const options = text
    .trim()
    .split(/[,\s]+/)
    .map(Number)
  if (
    !/\bPARAM\b/i.test(plan.buy + ' ' + plan.sell) ||
    !text.trim() ||
    options.some((n) => !Number.isFinite(n)) ||
    options.length > 100
  )
    throw Error('조건식에 PARAM을 넣고 후보 숫자를 1~100개 입력하세요.')
  return [...new Set(options)].map((n) => ({
    ...plan,
    name: 'PARAM = ' + n,
    buy: plan.buy.replace(/\bPARAM\b/gi, String(n)),
    sell: plan.sell.replace(/\bPARAM\b/gi, String(n)),
  }))
}
export function optimize(
  asset: Asset,
  range: readonly [number, number],
  plans: Plan[],
  train: number,
) {
  const [from, to] = range
  const cut = from + Math.floor(((to - from + 1) * train) / 100)
  if (!Number.isFinite(cut) || cut <= from || cut > to)
    throw Error('학습과 검증에 각각 한 봉 이상 필요합니다.')
  const start = asset.bars[from]!.time,
    end = asset.bars[to]!.time
  const training = {
    ...asset,
    bars: asset.bars.slice(0, cut),
    extra: new Map([...asset.extra].map(([key, v]) => [key, v.slice(0, cut)])),
  }
  const rows = plans.map((plan) => ({
    label: plan.name,
    plan,
    stats: simulate([training], start, asset.bars[cut - 1]!.time, plan).stats,
  }))
  rows.sort((a, b) => b.stats.profit - a.stats.profit || b.stats.drawdown - a.stats.drawdown)
  const best = rows[0]!.plan
  return {
    rows,
    result: simulate([asset], asset.bars[cut]!.time, end, best),
    title: '구간 외 검증 · ' + best.name,
  }
}
