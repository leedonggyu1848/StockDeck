import type { Listing } from './catalog.ts'
import type { MarketContext } from './context.ts'
import { inRange, rangePrecision, readValue, type NumericRange } from './numericFilters.ts'
import type { Market } from './rankings.ts'
import { listRows, type ListOptions } from './stockList.ts'

export const changeGroups = ['새로 충족', '양일 충족', '조건 이탈', '비교 보류'] as const
export type ChangeGroup = (typeof changeGroups)[number]
export type RangeDay = {
  time: number
  stocks: readonly Listing[]
  history?: MarketContext
}

function judgment(value: number, range: NumericRange) {
  if (!Number.isFinite(value)) return '자료 부족'
  if (inRange(value, range)) return '충족'
  if (range.min !== null && value < range.min) return '하한 미달'
  return value === range.max ? '상한과 같음' : '상한 초과'
}

function review(
  stock: Listing | undefined,
  history: MarketContext | undefined,
  ranges: readonly NumericRange[],
  outside: string,
) {
  const metrics = ranges.map((range) => {
    const value = stock ? rangePrecision(readValue(stock, range.field, history)) : Number.NaN
    return { range, value, result: judgment(value, range) }
  })
  const missing = metrics.filter((m) => m.result === '자료 부족')
  const issue =
    outside || (missing.length ? missing.map((m) => m.range.field).join('·') + ' 자료 부족' : '')
  const failed = metrics.filter((m) => m.result !== '충족')
  return { stock, metrics, issue, failed, matched: !issue && !failed.length }
}

function dayResults(
  day: RangeDay,
  market: Market,
  options: ListOptions,
  codes: ReadonlySet<string>,
) {
  const { stocks, history, time } = day
  const valid = stocks.filter((s) => !s.archived && s.quote?.time === time)
  const byCode = new Map(valid.map((s) => [s.code, s]))
  const rows = listRows(valid, market, { ...options, ranges: [] }, codes, history)
  const inspected = new Map(rows.map((s) => [s.code, review(s, history, options.ranges, '')]))
  const matched = rows.filter((s) => inspected.get(s.code)?.matched)
  function get(code: string) {
    const data = inspected.get(code)
    if (data) return data
    const stock = byCode.get(code)
    const reason = !stock
      ? '시세 없음'
      : !stock.quote?.volume
        ? '미거래'
        : market !== '전체' && stock.market !== market
          ? '다른 시장'
          : '목록 조건에서 제외'
    return review(stock, history, options.ranges, reason)
  }
  return { matched, get }
}

type Review = ReturnType<typeof review>

function classify(before: Review, after: Review): ChangeGroup {
  if (before.issue || after.issue) return '비교 보류'
  if (!before.matched) return '새로 충족'
  return after.matched ? '양일 충족' : '조건 이탈'
}

// 어느 한쪽이라도 목록에 들어온 코드만 비교한다. 현재 정렬 순서 뒤에 이전에만 있던 종목을 붙인다.
// 보류 중 어느 날에 충족됐는지도 남겨 각 날짜의 실제 검색 결과와 합계를 맞춘다.
export function rangeChanges(
  previous: RangeDay,
  current: RangeDay,
  market: Market,
  options: ListOptions,
  codes: ReadonlySet<string>,
) {
  const before = dayResults(previous, market, options, codes)
  const after = dayResults(current, market, options, codes)
  const union = new Set([...after.matched, ...before.matched].map((s) => s.code))
  const counts: Record<ChangeGroup, number> = {
    '새로 충족': 0,
    '양일 충족': 0,
    '조건 이탈': 0,
    '비교 보류': 0,
  }
  const rows = Array.from(union, (code) => {
    const from = before.get(code)
    const to = after.get(code)
    const group = classify(from, to)
    counts[group]++
    return { code, group, before: from, after: to, stock: to.stock ?? from.stock! }
  })
  const start = before.matched.length
  const end = after.matched.length
  return {
    rows,
    counts,
    start,
    end,
    heldBefore: start - counts['양일 충족'] - counts['조건 이탈'],
    heldAfter: end - counts['양일 충족'] - counts['새로 충족'],
  }
}

export type RangeChanges = ReturnType<typeof rangeChanges>
export type RangeChange = RangeChanges['rows'][number]
