import type { Listing } from '../market/catalog.ts'
import type { MarketContext } from '../market/context.ts'
import { rangePrecision, readValue } from '../market/numericFilters.ts'
import { capGroup } from '../market/size.ts'

export const positionFields = [
  '당일 등락률',
  '5일 등락률',
  '20일 등락률',
  '60일 등락률',
  '거래대금',
  '거래대금 배수',
  '회전율',
  '시가총액',
] as const
export type PositionField = (typeof positionFields)[number]
export const positionScopes = ['같은 시장', '같은 시총 구간', '이 종목의 과거'] as const
export type PositionScope = (typeof positionScopes)[number]
export type Reading = {
  time: number
  code: string
  name: string
  metrics: Record<PositionField, number>
}
export type PositionSet = {
  scope: PositionScope
  label: string
  selected: Reading
  readings: Reading[]
}

function quoteReading(s: Listing, context: MarketContext): Reading {
  const metrics = {} as Reading['metrics']
  for (const field of positionFields) metrics[field] = readValue(s, field, context)
  return { time: s.quote!.time, code: s.code, name: s.name, metrics }
}

export function peerSet(
  stock: Listing,
  list: readonly Listing[],
  context: MarketContext,
  scope: Exclude<PositionScope, '이 종목의 과거'>,
): PositionSet | null {
  const sameSize = scope === '같은 시총 구간'
  const size = capGroup(stock.capitalization)
  if (
    stock.archived ||
    !stock.quote?.volume ||
    stock.quote.time !== context.days[0] ||
    (sameSize && size === '시총 미제공')
  )
    return null
  const readings = list
    .filter(
      (s) =>
        s.market === stock.market &&
        !s.archived &&
        !!s.quote?.volume &&
        s.quote.time === context.days[0] &&
        (!sameSize || capGroup(s.capitalization) === size),
    )
    .map((s) => quoteReading(s, context))
  const selected = readings.find((r) => r.code === stock.code)
  if (!selected) return null
  return { scope, label: stock.market + (sameSize ? ' · 시총 ' + size : ''), selected, readings }
}

function quantile(sorted: number[], q: number) {
  if (!sorted.length) return Number.NaN
  const index = q * (sorted.length - 1)
  const left = Math.floor(index)
  const first = sorted[left]!
  return first + (sorted[Math.ceil(index)]! - first) * (index - left)
}

// 1위가 맨 오른쪽이다. 공동 순위는 차지하는 자리의 양 끝과 가운데를 함께 반환한다.
// 가격 비율 계산 순서에서 생긴 오차만 걷어내고 두 자리 표시값으로 순위를 매기지 않는다.
export function positionOf(set: PositionSet, field: PositionField) {
  const values = set.readings
    .map((r) => r.metrics[field])
    .filter(Number.isFinite)
    .sort((a, b) => a - b)
  const value = set.selected.metrics[field]
  const count = values.length
  const key = rangePrecision(value)
  let lower = 0,
    ties = 0
  for (const v of values) {
    const n = rangePrecision(v)
    if (n < key) lower++
    if (n === key) ties++
  }
  const higher = count - ties - lower
  const start = count > 1 && ties ? (100 * lower) / (count - 1) : Number.NaN
  const end = count > 1 && ties ? (100 * (lower + ties - 1)) / (count - 1) : Number.NaN
  return {
    field,
    value,
    count,
    missing: set.readings.length - count,
    rank: ties ? higher + 1 : null,
    lower: ties ? lower : 0,
    higher: ties ? higher : 0,
    ties,
    start,
    end,
    midpoint: (start + end) / 2,
    low: quantile(values, 0.1),
    q1: quantile(values, 0.25),
    median: quantile(values, 0.5),
    q3: quantile(values, 0.75),
    high: quantile(values, 0.9),
  }
}
export type Position = ReturnType<typeof positionOf>
