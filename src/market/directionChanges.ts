import type { Listing } from './catalog.ts'
import { dailyTotals, type MarketContext } from './context.ts'
import { listedChange, type Market } from './rankings.ts'

export const directions = ['상승', '보합', '하락'] as const
export type Direction = (typeof directions)[number]
export type DirectionPair = {
  before: Listing
  after: Listing
  from: Direction
  to: Direction
}

const invalid = '시장 요약과 종목별 시세가 일치하지 않아요. 기준일을 다시 확인하세요.'

function classify(
  stocks: readonly Listing[],
  time: number,
  market: Market,
  context: MarketContext,
) {
  const byCode = new Map<string, { stock: Listing; direction: Direction }>()
  const seen = new Set<string>()
  const counts = { 상승: 0, 보합: 0, 하락: 0 }
  let amount = 0
  for (const stock of stocks) {
    if (stock.archived || (market !== '전체' && stock.market !== market)) continue
    const q = stock.quote
    if (!q || q.time !== time || seen.has(stock.code)) throw Error(invalid)
    seen.add(stock.code)
    if (!(q.volume > 0)) continue
    amount += q.amount
    const rate = listedChange(stock)
    if (!Number.isFinite(rate)) continue
    const direction = rate > 0 ? '상승' : rate < 0 ? '하락' : '보합'
    counts[direction]++
    byCode.set(stock.code, { stock, direction })
  }
  const total = dailyTotals(context.breadth, market).get(time)
  if (
    counts.상승 !== (total?.up ?? 0) ||
    counts.보합 !== (total?.flat ?? 0) ||
    counts.하락 !== (total?.down ?? 0) ||
    amount !== (total?.amount ?? 0)
  )
    throw Error(invalid)
  return byCode
}

// 서버가 누락 평일에서 자른 연속 거래일만 허용한다. 양일에 모두 거래된 같은 코드끼리 짝짓는다.
export function directionChanges(
  context: MarketContext,
  market: Market,
  time: number,
  previous: readonly Listing[],
  current: readonly Listing[],
) {
  const index = context.days.indexOf(time)
  const base = context.days[index + 1]
  if (index < 0 || base == null || base >= time) throw Error('직전 거래일이 필요해요.')
  const old = classify(previous, base, market, context)
  const now = classify(current, time, market, context)
  const before = { 상승: 0, 보합: 0, 하락: 0 }
  const after = { 상승: 0, 보합: 0, 하락: 0 }
  const rows: DirectionPair[] = []
  for (const [code, point] of now) {
    const prior = old.get(code)
    if (!prior) continue
    const from = prior.direction,
      to = point.direction
    before[from]++
    after[to]++
    rows.push({ before: prior.stock, after: point.stock, from, to })
  }
  rows.sort(
    (a, b) =>
      b.after.quote!.amount - a.after.quote!.amount || a.after.code.localeCompare(b.after.code),
  )
  const cells = directions.flatMap((from) =>
    directions.map((to) => {
      const members = rows.filter((r) => r.from === from && r.to === to)
      return { from, to, members, count: members.length }
    }),
  )
  const entered = rows.filter((r) => r.to === '상승' && r.from !== '상승').length
  const left = rows.filter((r) => r.from === '상승' && r.to !== '상승').length
  return {
    market,
    base,
    time,
    rows,
    cells,
    before,
    after,
    entered,
    left,
    onlyBefore: old.size - rows.length,
    onlyAfter: now.size - rows.length,
  }
}
export type DirectionChanges = ReturnType<typeof directionChanges>

export function directionShare(count: number, total: number) {
  if (!total) return '—'
  const value = (count * 100) / total
  if (count && value < 0.05) return '<0.1%'
  if (count < total && value >= 99.95) return '>99.9%'
  return value.toFixed(1) + '%'
}
