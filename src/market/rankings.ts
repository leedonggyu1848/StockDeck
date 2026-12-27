import type { Listing, Quote } from './catalog.ts'
import { change } from './format.ts'
import { getBars } from './mock.ts'

export const rankingKeys = ['시가총액', '거래대금', '거래량', '상승률', '하락률'] as const
export type Ranking = (typeof rankingKeys)[number]
export type Market = '전체' | Listing['market']

export const turnover = (q: Quote | undefined) =>
  q && q.shares > 0 ? (100 * q.volume) / q.shares : Number.NaN

// 보합(0)과 KRX가 등락률을 제공하지 않은 종목을 구분한다.
export function listedChange(stock: Listing) {
  return stock.quote ? (stock.quote.rate ?? Number.NaN) : change(stock)
}
export function rankValue(stock: Listing, key: Ranking) {
  switch (key) {
    case '시가총액':
      return stock.capitalization
    case '거래량':
      return (stock.quote ? stock.quote.volume : getBars(stock).at(-1)?.volume) ?? Number.NaN
    case '거래대금':
      return stock.quote?.amount ?? Number.NaN
    case '상승률':
    case '하락률':
      return stock.quote?.volume === 0 ? Number.NaN : listedChange(stock)
  }
}

export function marketOverview(list: readonly Listing[], market: Market, order: Ranking | '기본') {
  const active = list.filter((s) => !s.archived && (market === '전체' || s.market === market))
  const counts = { up: 0, flat: 0, down: 0, missing: 0, idle: 0 }
  for (const stock of active) {
    const rate = listedChange(stock)
    if (stock.quote?.volume === 0) counts.idle++
    else if (!Number.isFinite(rate)) counts.missing++
    else if (rate > 0) counts.up++
    else if (rate < 0) counts.down++
    else counts.flat++
  }
  if (order === '기본') return { counts, rows: active }
  const direction = order === '하락률' ? 1 : -1
  const rows = active
    .map((stock) => ({ stock, value: rankValue(stock, order) }))
    .filter(({ value }) => Number.isFinite(value))
    .sort((a, b) => direction * (a.value - b.value))
    .map(({ stock }) => stock)
  return { counts, rows }
}

// 정렬 후 표시할 상위 목록에만 순위를 붙인다. 동률은 KRX 시총 순위처럼 1, 1, 3으로 센다.
export function ranks(rows: readonly Listing[], key: Ranking) {
  let last: number | undefined,
    rank = 0
  return rows.map((s, i) => {
    const value = rankValue(s, key)
    if (last !== value) rank = i + 1
    last = value
    return rank
  })
}
