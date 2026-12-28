import type { Bounds } from './api.ts'
import { median } from './breadth.ts'
import { marketSeries, type MarketContext } from './context.ts'
import { day } from './format.ts'
import type { Market } from './rankings.ts'
import { periodDates, type Session } from './sessions.ts'

export type MarketPoint = NonNullable<ReturnType<typeof marketSeries>[number]>
export type DailyCounts = Pick<MarketPoint, 'count' | 'up' | 'down' | 'flat' | 'amount'>

function distribution(values: number[], current: number) {
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length
  const below = values.filter((v) => v < current).length
  const above = values.filter((v) => v > current).length
  return {
    current,
    mean,
    median: median(values),
    below,
    above,
    equal: values.length - below - above,
    min: Math.min(...values),
    max: Math.max(...values),
  }
}

function describe(n: number, advance: number, amount: number | null) {
  const magnitude = (v: number, unit: string) =>
    Math.abs(v) < 0.05 ? '0.1' + unit + ' 미만' : Math.abs(v).toFixed(1) + unit
  const higher =
    Math.abs(advance) < 1e-10
      ? '같고'
      : magnitude(advance, '%p') + (advance > 0 ? ' 높고' : ' 낮고')
  const larger =
    amount == null
      ? '비교할 수 없어요.'
      : Math.abs(amount) < 1e-10
        ? '같아요.'
        : magnitude(amount, '%') + (amount > 0 ? ' 많아요.' : ' 적어요.')
  return '직전 ' + n + '거래일 평균 대비 상승 비율은 ' + higher + ' 거래대금은 ' + larger
}

// 각 거래일의 비율을 같은 가중치로 평균 낸다. 기준일은 평균과 분포에 포함하지 않는다.
export function marketBaseline(
  data: MarketContext,
  records: readonly Session[],
  bounds: Bounds,
  market: Market,
  n: number,
  observed?: DailyCounts,
) {
  const fail = (issue: string) => ({ issue, baseline: null })
  if (!Number.isInteger(n) || n < 1) return fail('비교 기간을 확인하세요.')
  const { times, issue } = periodDates(records, bounds, n)
  if (issue) return fail(issue)
  const series = marketSeries(data, market).slice(-n - 1)
  const points: MarketPoint[] = []
  for (const [i, t] of times.entries()) {
    const p = series[i]
    const markets = data.breadth.filter(
      (r) => r.time === t && (market === '전체' || r.market === market),
    )
    const unique = new Set(markets.map((r) => r.market))
    if (
      markets.length !== unique.size ||
      unique.size !== (market === '전체' ? 2 : 1) ||
      !p ||
      p.time !== t ||
      p.count <= 0 ||
      !Number.isFinite(p.advance) ||
      p.advance < 0 ||
      p.advance > 100 ||
      !Number.isFinite(p.amount) ||
      p.amount < 0
    ) {
      return fail(day(t) + ' 시장 요약이 부족해요.')
    }
    points.push(p)
  }
  const today = points.at(-1)!
  if (
    observed &&
    (['up', 'flat', 'down', 'count', 'amount'] as const).some(
      (field) => today[field] !== observed[field],
    )
  ) {
    return fail('선택일의 시장 요약과 종목별 시세가 달라요. 시세를 다시 확인하세요.')
  }
  const previous = points.slice(0, -1)
  const advance = distribution(
    previous.map((p) => p.advance),
    today.advance,
  )
  const amount = distribution(
    previous.map((p) => p.amount),
    today.amount,
  )
  const advanceDiff = advance.current - advance.mean
  const amountDiff = amount.mean > 0 ? 100 * (amount.current / amount.mean - 1) : null
  return {
    issue: '',
    baseline: {
      points,
      today,
      previous,
      market,
      n,
      advance,
      amount,
      advanceDiff,
      amountDiff,
      summary: describe(n, advanceDiff, amountDiff),
    },
  }
}
export type Baseline = NonNullable<ReturnType<typeof marketBaseline>['baseline']>
