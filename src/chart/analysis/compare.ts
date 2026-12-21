import type { Bounds } from '../../market/api.ts'
import { isSector, sectorLine } from '../../market/sectors.ts'
import { benchmarks, hasToss, priceSource } from '../../market/data.ts'
import { findListing, listings, type Listing } from '../../market/catalog.ts'
import { heikinAshi, marketBars } from '../../market/history.ts'
import { bucket, type Bar, type Interval } from '../../market/series.ts'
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
    v.codes.every(
      (code) => markets.some((m) => m === code) || isSector(code) || !!findListing(code),
    ) &&
    (v.anchor === null || (typeof v.anchor === 'number' && v.anchor >= 0 && v.anchor <= 8.64e15))
  )
}
const colors = ['#28b6b1', '#e79d32', '#e872c7', '#7497fb', '#b4a4fc', '#8bb867']
type Source = {
  stock: Listing
  interval: Interval
  adjusted: boolean
  unified?: boolean
  ha: boolean
  minutePeriod?: Bounds
}
type Closes = readonly (number | null)[]
export type Benchmark = { code: string; name: string; closes: Closes }

// 거래정지와 상장일이 다를 수 있으므로 행 번호끼리 대응시키지 않는다.
export function alignCloses(
  base: readonly Bar[],
  other: readonly Pick<Bar, 'time' | 'close'>[],
  interval: Interval,
) {
  const values = new Map(other.map((b) => [bucket(b.time, interval), b.close]))
  return base.map((b) => values.get(bucket(b.time, interval)) ?? null)
}
export function benchmark(code: string, source: Source): Benchmark {
  const { stock, interval, adjusted, ha } = source
  const listing = findListing(code)
  if (stock.quote) {
    const base = marketBars(stock, interval, source, source.minutePeriod)
    if (isSector(code)) {
      const line = sectorLine(code).read().data
      return {
        code,
        name: line ? line.name + ' 동일가중' : '섹터',
        closes: alignCloses(base, line?.points ?? [], interval),
      }
    }
    const bars = listing ? marketBars(listing, interval, source, source.minutePeriod) : []
    const points = listing
      ? ha
        ? heikinAshi(bars)
        : bars
      : hasToss
        ? (priceSource(code, interval, source, source.minutePeriod).read().data?.get(interval) ??
          [])
        : (benchmarks.read().data?.[code] ?? [])
    return {
      code,
      name: listing?.name ?? code + (hasToss ? ' 지수' : ' 동일가중'),
      closes: alignCloses(base, points, interval),
    }
  }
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
    prices: closes.map((v) =>
      v === null || !closes[anchor] ? null : (v * basePrice) / closes[anchor],
    ),
  }))
}

function returns(values: readonly number[]) {
  return values.slice(1).map((value, i) => rate(values[i] ?? value, value))
}
export function compareMetrics(main: readonly Bar[], closes: Closes, start: number, end: number) {
  const reference = main.map((b) => b.close)
  const base = reference[start],
    latest = reference[end],
    first = closes[start],
    last = closes[end]
  if (!base || !latest || !first || !last) return null
  const profit = rate(base, latest),
    other = rate(first, last)
  const sessions = reference
    .slice(start, end + 1)
    .map((value, i) => ({ value, peer: closes[start + i] }))
    .filter((s) => s.peer != null)
  const changes = returns(sessions.map((s) => s.value))
  const compared = sessions.map((s) => s.peer!)
  const co = pearson(changes, returns(compared))
  const peak = compared.reduce((high, price) => Math.max(high, price), first)
  const recent = closes.slice(Math.max(0, end - 19), end + 1).filter((v) => v !== null)
  return {
    profit,
    other,
    strength: (100 * (latest / base)) / (last / first),
    excess: profit - other,
    correlation: co,
    drawdown: rate(peak, last),
    deviation: recent.length < 20 ? null : rate(mean(recent), last),
  }
}

export function rollingComparison(
  values: readonly number[],
  index: Closes,
  n: number,
  kind: 'strength' | 'excess' | 'correlation',
) {
  const a = returns(values)
  return values.map((v, i) => {
    const then = values[i - n],
      base = index[i - n],
      other = index[i]
    if (!then || !base || !other) return null
    if (kind === 'strength') return (100 * (v / then)) / (other / base)
    if (kind === 'excess') return rate(then, v) - rate(base, other)
    const window = index.slice(i - n, i + 1).filter((x) => x !== null)
    return window.length === n + 1 ? pearson(a.slice(i - n, i), returns(window)) : null
  })
}
