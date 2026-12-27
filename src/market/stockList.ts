import { searchStocks, type Listing } from './catalog.ts'
import { bandIndex } from './breadth.ts'
import { compareActivity, type Comparison, type Condition } from './activity.ts'
import type { MarketContext } from './context.ts'
import { live } from './mode.ts'
import { marketOverview, listedChange, type Market, type Ranking } from './rankings.ts'
import { capGroup, type CapGroup } from './size.ts'

export type ListOptions = {
  table: '당일 시세' | '기간 비교'
  sort: Comparison
  ascending: boolean
  order: Ranking
  filter: Condition
  query: string
  onlyStars: boolean
  band: number | null
  size: CapGroup | null
}

export const listDefaults: ListOptions = {
  table: '당일 시세',
  sort: '20일 등락률',
  ascending: false,
  order: live ? '거래대금' : '시가총액',
  filter: '모든 종목',
  query: '',
  onlyStars: false,
  band: null,
  size: null,
}

export function listRows(
  source: readonly Listing[],
  market: Market,
  options: ListOptions,
  codes: ReadonlySet<string>,
  history?: MarketContext,
) {
  const { table, sort, ascending, filter, order, query, onlyStars, band, size } = options
  const eligible = searchStocks(query, source).filter(
    (stock) =>
      (!onlyStars || codes.has(stock.code)) &&
      (size === null || capGroup(stock.capitalization) === size) &&
      stock.quote?.volume !== 0 &&
      (band === null || bandIndex(listedChange(stock)) === band),
  )
  if (table === '기간 비교')
    return history ? compareActivity(eligible, history, market, sort, ascending, filter) : []
  return marketOverview(eligible, market, order).rows
}
