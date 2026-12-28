import { median } from './breadth.ts'
import type { Listing } from './catalog.ts'
import { multiple, type Activity, type MarketContext } from './context.ts'
import { listedChange, type Market } from './rankings.ts'

export const comparisons = [
  '5일 등락률',
  '20일 등락률',
  '60일 등락률',
  '거래량 배수',
  '거래대금 배수',
] as const
export type Comparison = (typeof comparisons)[number]
export const conditions = [
  '모든 종목',
  '거래량 2배 이상',
  '거래대금 2배 이상',
  '20일 고가 돌파',
  '20일 저가 이탈',
  '기준가 변경 이력',
] as const
export type Condition = (typeof conditions)[number]

export function activityMetrics(stock: Listing, history: Activity | undefined) {
  const q = stock.quote
  const row = q?.volume ? history : undefined
  return {
    '5일 등락률': row?.changes?.[5] ?? Number.NaN,
    '20일 등락률': row?.changes?.[20] ?? Number.NaN,
    '60일 등락률': row?.changes?.[60] ?? Number.NaN,
    '거래량 배수': multiple(q?.volume, row?.meanVolume),
    '거래대금 배수': multiple(q?.amount, row?.meanAmount),
  }
}
function matches(stock: Listing, history: Activity | undefined, filter: Condition) {
  if (filter === '모든 종목') return true
  if (!history || !stock.quote?.volume) return false
  switch (filter) {
    case '거래량 2배 이상':
      return multiple(stock.quote.volume, history.meanVolume) >= 2
    case '거래대금 2배 이상':
      return multiple(stock.quote.amount, history.meanAmount) >= 2
    case '20일 고가 돌파':
      return history.high20 != null && stock.price > history.high20
    case '기준가 변경 이력':
      return !!history.rebase
    case '20일 저가 이탈':
      return history.low20 != null && stock.price < history.low20
  }
}

export function compareActivity(
  list: readonly Listing[],
  data: MarketContext,
  market: Market,
  sort: Comparison,
  ascending: boolean,
  filter: Condition,
) {
  return list
    .filter(
      (stock) =>
        !stock.archived &&
        stock.quote?.time === data.days[0] &&
        !!stock.quote?.volume &&
        (market === '전체' || stock.market === market) &&
        matches(stock, data.activity[stock.code], filter),
    )
    .map((stock) => ({ stock, value: activityMetrics(stock, data.activity[stock.code])[sort] }))
    .sort((a, b) => {
      // 부족한 이력은 정렬 방향과 무관하게 맨 뒤에 남겨 원인을 표시한다.
      if (!Number.isFinite(a.value)) return Number.isFinite(b.value) ? 1 : 0
      if (!Number.isFinite(b.value)) return -1
      return (ascending ? 1 : -1) * (a.value - b.value)
    })
    .map((row) => row.stock)
}

export function marketPosition(stock: Listing, list: readonly Listing[]) {
  const rate = listedChange(stock)
  if (!stock.quote?.volume || stock.archived || !Number.isFinite(rate)) return null
  let higher = 0,
    lower = 0,
    ties = 0
  for (const s of list) {
    if (
      s.archived ||
      s.market !== stock.market ||
      !s.quote?.volume ||
      s.quote.time !== stock.quote.time
    )
      continue
    const other = listedChange(s)
    if (!Number.isFinite(other)) continue
    if (other > rate) higher++
    else if (other < rate) lower++
    else ties++
  }
  if (!ties) return null
  return { rank: higher + 1, count: higher + lower + ties, ties }
}

// 각 기간의 표본을 독립적으로 계산해 신규 상장 종목이 단기 집계에서 빠지지 않게 한다.
export function peerReturns(stock: Listing, list: readonly Listing[], context: MarketContext) {
  if (stock.archived || !stock.quote?.volume || stock.quote.time !== context.days[0]) return []
  const peers = list.filter(
    (s) =>
      !s.archived &&
      s.market === stock.market &&
      s.quote?.time === stock.quote?.time &&
      !!s.quote?.volume,
  )
  return ([1, 5, 20, 60] as const).map((n) => {
    const value = (s: Listing) =>
      n === 1 ? listedChange(s) : (context.activity[s.code]?.changes?.[n] ?? Number.NaN)
    const rates = peers.map(value).filter(Number.isFinite)
    const rate = value(stock)
    const mid = median(rates)
    return { n, base: context.days[n], rate, median: mid, count: rates.length, gap: rate - mid }
  })
}

// 필터를 통과한 관심 종목을 같은 시장의 모든 거래 종목과 비교한다.
// 기간 등락률이 비어 있으면 양쪽 모두 표본에서 제외한다.
export function watchComparison(
  selected: readonly Listing[],
  reference: readonly Listing[],
  history?: MarketContext,
  sort?: Comparison,
) {
  const period =
    history && (sort === '5일 등락률' || sort === '20일 등락률' || sort === '60일 등락률')
      ? sort
      : null
  const values = (list: readonly Listing[]) =>
    list
      .filter(
        (s) =>
          !s.archived && s.quote?.volume !== 0 && (!history || s.quote?.time === history.days[0]),
      )
      .map((s) =>
        period && history ? activityMetrics(s, history.activity[s.code])[period] : listedChange(s),
      )
      .filter(Number.isFinite)
  const rates = values(selected)
  const market = values(reference)
  const up = rates.filter((value) => value > 0).length
  const down = rates.filter((value) => value < 0).length
  const mid = median(rates)
  const baseline = median(market)
  return {
    period: period ?? '당일 등락률',
    count: rates.length,
    up,
    down,
    flat: rates.length - up - down,
    median: mid,
    baseline,
    total: market.length,
    gap: mid - baseline,
  }
}
