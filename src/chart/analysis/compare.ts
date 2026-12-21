import { findListing, listings, type Listing } from '../../market/catalog.ts'
import { heikinAshi, marketBars } from '../../market/history.ts'
import type { Bar, Interval } from '../../market/series.ts'
import { isRecord } from '../../validation.ts'
import type { Comparison } from '../geometry.ts'
import { pearson } from './patterns.ts'
import { mean, rate } from './stats.ts'

export const markets = ['KOSPI', 'KOSDAQ', 'sector'] as const
export type Compare = { codes: readonly string[]; anchor: number | null }
export const noCompare: Compare = { codes: [], anchor: null }
export function isCompare(v: unknown): v is Compare {
  return (
    isRecord(v) &&
    Array.isArray(v.codes) &&
    new Set(v.codes).size === v.codes.length &&
    v.codes.every((code) => markets.some((m) => m === code) || !!findListing(code)) &&
    (v.anchor === null || (typeof v.anchor === 'number' && v.anchor >= 0 && v.anchor <= 8.64e15))
  )
}
const colors = ['#28b6b1', '#e79d32', '#e872c7', '#7497fb', '#b4a4fc', '#8bb867']
type Source = { stock: Listing; interval: Interval; adjusted: boolean; ha: boolean }
export type Benchmark = { code: string; name: string; closes: number[] }
export function benchmark(code: string, source: Source): Benchmark {
  const { stock, interval, adjusted, ha } = source
  const listing = findListing(code)
  function prices(s: Listing) {
    const data = marketBars(s, interval, adjusted)
    return (ha ? heikinAshi(data) : data).map((bar) => bar.close)
  }
  if (listing) return { code, name: listing.name, closes: prices(listing) }
  // 가상 종목들의 봉별 수익률을 동일 비중으로 결합해 기준값 1,000의 모의 지수를 만든다.
  const members = listings
    .filter((s) => (code === 'sector' ? stock.sector === s.sector : s.market === code))
    .map(prices)
  let level = 1000
  const closes = (members[0] ?? []).map((_, i) => {
    if (i) level *= mean(members.map((v) => (v[i] ?? 1) / (v[i - 1] ?? 1)))
    return level
  })
  return { code, name: code === 'sector' ? stock.sector + ' 업종' : code, closes }
}
export function comparisons(
  data: readonly Benchmark[],
  basePrice: number,
  anchor: number,
): Comparison[] {
  return data.map(({ code, name, closes }, i) => ({
    code,
    name,
    color: colors[i % colors.length] ?? '#8560d9',
    prices: closes.map((v) => (v * basePrice) / (closes[anchor] ?? 1)),
  }))
}

function returns(values: readonly number[]) {
  return values.slice(1).map((value, i) => rate(values[i] ?? value, value))
}
export function compareMetrics(
  main: readonly Bar[],
  closes: readonly number[],
  start: number,
  end: number,
) {
  const reference = main.map((b) => b.close)
  const base = reference[start],
    latest = reference[end],
    first = closes[start],
    last = closes[end]
  if (!base || !latest || !first || !last) return null
  const profit = rate(base, latest),
    other = rate(first, last)
  const changes = returns(reference.slice(start, end + 1))
  const compared = closes.slice(start, end + 1)
  const co = pearson(changes, returns(compared))
  const peak = compared.reduce((high, price) => Math.max(high, price), first)
  return {
    profit,
    other,
    strength: (100 * (latest / base)) / (last / first),
    excess: profit - other,
    correlation: co,
    drawdown: rate(peak, last),
    deviation: end < 19 ? null : rate(mean(closes.slice(end - 19, end + 1)), last),
  }
}

export function rollingComparison(
  values: readonly number[],
  index: readonly number[],
  n: number,
  kind: 'strength' | 'excess' | 'correlation',
) {
  const a = returns(values),
    b = returns(index)
  return values.map((v, i) => {
    const then = values[i - n],
      base = index[i - n],
      other = index[i]
    if (!then || !base || !other) return null
    if (kind === 'strength') return (100 * (v / then)) / (other / base)
    if (kind === 'excess') return rate(then, v) - rate(base, other)
    return pearson(a.slice(i - n, i), b.slice(i - n, i))
  })
}
