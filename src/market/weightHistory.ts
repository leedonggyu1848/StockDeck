import { api } from './api.ts'
import { currentPeriod } from './connectionState.ts'
import type { Contributions } from './contributions.ts'
import { day } from './format.ts'
import type { Market } from './rankings.ts'
import { resource } from './resource.ts'

type Observation = {
  time: number
  market: Exclude<Market, '전체'> | null
  count: number
  up: number
  down: number
  weighted: number
  equal: number
}
export type WeightHistory = {
  days: number[]
  points: Observation[]
  missingWeekday?: number
}
export function weightSource(time: number) {
  return resource(async () => {
    const history = await api<WeightHistory>(
      'market/weights?oldest=' + currentPeriod().oldest + '&latest=' + time,
    )
    if (history.days[0] !== time || history.days.some((t, i, a) => i > 0 && t >= a[i - 1]!))
      throw Error('거래일이 일치하지 않아요. 새로고침 후 다시 시도하세요.')
    return history
  })
}

const clean = (n: number) => (Math.abs(n) < 1e-12 ? 0 : n)

function daily(observation: Observation, base: number) {
  const { time, count, up, down } = observation
  const weighted = clean(observation.weighted)
  const equal = clean(observation.equal)
  return {
    time,
    base,
    count,
    up,
    down,
    weighted,
    equal,
    gap: clean(weighted - equal),
    opposite: weighted * equal < 0,
  }
}
export type WeightDay = ReturnType<typeof daily>

// 기여도 표는 날짜별 시세를 별도로 받아 계산하므로 조회 사이 수집된 결과와 섞이지 않게 한다.
export function sameWeights(point: WeightDay, source: Contributions) {
  return (
    point.time === source.time &&
    point.base === source.base &&
    point.count === source.rows.length &&
    point.up === source.up &&
    point.down === source.down &&
    Math.abs(point.weighted - source.totals['시총 가중']) < 1e-9 &&
    Math.abs(point.equal - source.totals['단순 평균']) < 1e-9
  )
}

export function weightHistory(history: WeightHistory, market: Market, period: 20 | 60) {
  const observations = history.points.filter((p) => (p.market ?? '전체') === market)
  const byTime = new Map(observations.map((p) => [p.time, p]))
  const dates = history.days.slice(0, period + 1).toReversed()
  const base = dates[0]
  const fail = (issue: string) => ({ issue, data: null })
  if (base === undefined || dates.length < 2) return fail('두 거래일 이상의 시세가 필요해요.')
  if (byTime.size !== observations.length) return fail('같은 날짜의 시장 집계가 중복됐어요.')
  const rows = []
  let weighted = 1,
    equal = 1
  for (let i = 1; i < dates.length; i++) {
    const t = dates[i]!
    const point = byTime.get(t)
    if (
      !point ||
      point.count <= 0 ||
      !Number.isFinite(point.weighted) ||
      !Number.isFinite(point.equal)
    )
      return fail(day(t) + '의 비교 자료가 없어 흐름을 이을 수 없어요.')
    const d = daily(point, dates[i - 1]!)
    weighted *= 1 + d.weighted / 100
    equal *= 1 + d.equal / 100
    rows.push({
      ...d,
      totalWeighted: clean(100 * (weighted - 1)),
      totalEqual: clean(100 * (equal - 1)),
      totalGap: clean(100 * (weighted - equal)),
    })
  }
  const last = rows.at(-1)!
  const widest = rows.toSorted((a, b) => Math.abs(b.gap) - Math.abs(a.gap) || b.time - a.time)
  const opposite = widest.filter((r) => r.opposite)
  return { issue: '', data: { market, base, rows, last, widest, opposite, dates } }
}

export type WeightSeries = NonNullable<ReturnType<typeof weightHistory>['data']>
