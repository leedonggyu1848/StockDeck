import type { Listing } from './catalog.ts'
import { priceChange } from './context.ts'
import type { Market } from './rankings.ts'

export const contributionFields = ['시총 가중', '단순 평균', '차이'] as const
export type ContributionField = (typeof contributionFields)[number]
export type Impact = Record<ContributionField, number>

type Candidate = {
  stock: Listing
  previous: Listing
  rate: number
}
type Omission = {
  stock: Listing
  reason: '미거래' | '등락 기준가 없음' | '전일 시세 없음' | '시장 변경' | '전일 시총 없음'
}

const impact = (weighted: number, equal: number): Impact => ({
  '시총 가중': weighted,
  '단순 평균': equal,
  차이: weighted - equal,
})

// 같은 거래 종목 집합에서 종목별 비중만 바꾼다. 당일 종가가 이미 반영된 시총은 쓰지 않는다.
// 등락률은 반올림한 공표값 대신 종가와 그날의 등락 기준가로 계산한다.
export function contributions(
  stocks: readonly Listing[],
  prior: readonly Listing[],
  market: Market,
  time: number,
  base: number,
) {
  const previous = new Map(
    prior
      .filter((s) => !s.archived && s.quote?.time === base && base < time)
      .map((s) => [s.code, s]),
  )
  const candidates: Candidate[] = []
  const excluded: Omission[] = []
  for (const stock of stocks) {
    const q = stock.quote
    if (stock.archived || q?.time !== time || (market !== '전체' && stock.market !== market))
      continue
    const before = previous.get(stock.code)
    const rate = priceChange(stock.price, stock.previous)
    if (!(q.volume > 0)) excluded.push({ stock, reason: '미거래' })
    else if (!Number.isFinite(rate)) excluded.push({ stock, reason: '등락 기준가 없음' })
    else if (!before) excluded.push({ stock, reason: '전일 시세 없음' })
    else if (before.market !== stock.market) excluded.push({ stock, reason: '시장 변경' })
    else if (!Number.isFinite(before.capitalization) || before.capitalization <= 0)
      excluded.push({ stock, reason: '전일 시총 없음' })
    else candidates.push({ stock, previous: before, rate })
  }
  const count = candidates.length
  const capital = candidates.reduce((sum, s) => sum + s.previous.capitalization, 0)
  candidates.sort(
    (a, b) =>
      b.previous.capitalization - a.previous.capitalization ||
      a.stock.code.localeCompare(b.stock.code),
  )
  const rows = candidates.map((s, i) => {
    const weight = s.previous.capitalization / capital
    return { ...s, weight, order: i + 1, impact: impact(weight * s.rate, s.rate / count) }
  })
  const totals = impact(
    count ? rows.reduce((sum, r) => sum + r.impact['시총 가중'], 0) : Number.NaN,
    count ? rows.reduce((sum, r) => sum + r.impact['단순 평균'], 0) : Number.NaN,
  )
  return {
    time,
    base,
    market,
    capital,
    rows,
    excluded,
    totals,
    up: rows.filter((r) => r.rate > 0).length,
    down: rows.filter((r) => r.rate < 0).length,
  }
}

export type Contributions = ReturnType<typeof contributions>
export type Contributor = Contributions['rows'][number]

// 기존 비중에서 차지한 기여도와 해당 종목을 빼고 다시 나눈 평균을 구분한다.
export function leaveOut(data: Contributions, omit: (r: Contributor) => boolean) {
  let capital = 0,
    weighted = 0,
    total = 0,
    count = 0
  let contribution = 0,
    equal = 0,
    weight = 0
  for (const r of data.rows) {
    if (omit(r)) {
      contribution += r.impact['시총 가중']
      equal += r.impact['단순 평균']
      weight += r.weight
    } else {
      capital += r.previous.capitalization
      weighted += r.previous.capitalization * r.rate
      total += r.rate
      count++
    }
  }
  return {
    count,
    weight,
    removed: impact(contribution, equal),
    remaining: impact(
      capital ? weighted / capital : Number.NaN,
      count ? total / count : Number.NaN,
    ),
  }
}
