import { isRecord, oneOf } from '../validation.ts'
import { searchStocks, type Listing } from './catalog.ts'
import { bands, bandIndex } from './breadth.ts'
import {
  comparisons,
  conditions,
  compareActivity,
  type Comparison,
  type Condition,
} from './activity.ts'
import type { MarketContext } from './context.ts'
import { live } from './mode.ts'
import { rankingKeys, marketOverview, listedChange, type Market, type Ranking } from './rankings.ts'
import { applyRanges, restoreRanges, type NumericRange } from './numericFilters.ts'
import { capGroups, capGroup, type CapGroup } from './size.ts'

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
  ranges: NumericRange[]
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
  ranges: [],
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
  const filtered = options.ranges.length
    ? applyRanges(eligible, options.ranges, history).rows
    : eligible
  if (table === '기간 비교')
    return history ? compareActivity(filtered, history, market, sort, ascending, filter) : []
  return marketOverview(filtered, market, order).rows
}

export const markets = ['전체', 'KOSPI', 'KOSDAQ'] as const
export type StockListState = {
  kind: 'market'
  stock: Listing
  market: Market
  options: ListOptions
  page: number
}

export function newStockList(
  stock: Listing,
  market: Market = '전체',
  options: ListOptions = listDefaults,
): StockListState {
  return { kind: 'market', stock, market, options, page: 0 }
}

export function restoreStockList(
  value: Record<string, unknown>,
  stock: Listing,
): StockListState | null {
  const { options: o, market, page } = value
  if (
    !isRecord(o) ||
    !oneOf(market, markets) ||
    typeof page !== 'number' ||
    !Number.isSafeInteger(page) ||
    page < 0
  )
    return null
  const { table, sort, ascending, order, filter, query, onlyStars, band, size } = o
  const ranges = restoreRanges(o.ranges)
  if (
    !ranges ||
    (table !== '당일 시세' && table !== '기간 비교') ||
    !oneOf(sort, comparisons) ||
    !oneOf(order, rankingKeys) ||
    !oneOf(filter, conditions) ||
    typeof query !== 'string' ||
    typeof onlyStars !== 'boolean' ||
    typeof ascending !== 'boolean' ||
    !(size === null || oneOf(size, capGroups)) ||
    !(
      band === null ||
      (typeof band === 'number' && Number.isInteger(band) && band >= 0 && band < bands.length)
    )
  )
    return null
  return {
    kind: 'market',
    stock,
    market,
    page,
    options: { table, sort, ascending, order, filter, query, onlyStars, band, size, ranges },
  }
}
