import type { Listing } from './catalog.ts'
import type { MarketContext } from './context.ts'
import { median } from './breadth.ts'
import {
  inRange,
  readValue,
  rangePrecision,
  type NumericField,
  type NumericRange,
} from './numericFilters.ts'

// 같은 지표는 시장이나 날짜를 바꿔도 같은 경계로 읽는다. 금액 단위는 억원이다.
const edges: Record<NumericField, number[]> = {
  거래대금: [1, 5, 10, 30, 100, 300, 1000],
  시가총액: [500, 1000, 3000, 10000, 30000, 100000],
  '당일 등락률': [-5, -2, -1, 0, 1, 2, 5],
  종가: [1000, 5000, 10000, 30000, 50000, 100000],
  거래량: [10000, 50000, 100000, 300000, 1000000, 5000000],
  회전율: [0.1, 0.5, 1, 2, 5, 10],
  '5일 등락률': [-10, -5, -2, 0, 2, 5, 10],
  '20일 등락률': [-20, -10, -5, 0, 5, 10, 20],
  '60일 등락률': [-30, -15, -5, 0, 5, 15, 30],
  '거래량 배수': [0.25, 0.5, 0.75, 1, 1.5, 2, 3],
  '거래대금 배수': [0.25, 0.5, 0.75, 1, 1.5, 2, 3],
}

export function rangeDistribution(
  stocks: readonly Listing[],
  field: NumericField,
  range: NumericRange | null,
  history?: MarketContext,
) {
  const bounds = edges[field]
  const bins = Array.from({ length: bounds.length + 1 }, (_, i) => ({
    range: {
      field,
      min: bounds[i - 1] ?? null,
      max: bounds[i] ?? null,
      exclusive: i < bounds.length,
    },
    count: 0,
    selected: 0,
  }))
  const valid: number[] = []
  let matched = 0
  for (const s of stocks) {
    const value = readValue(s, field, history)
    if (!Number.isFinite(value)) continue
    valid.push(value)
    const normalized = rangePrecision(value)
    const i = bounds.findIndex((n) => normalized < n)
    const bin = bins[i < 0 ? bounds.length : i]!
    bin.count++
    if (!range || inRange(value, range)) {
      bin.selected++
      matched++
    }
  }
  return {
    bins,
    median: median(valid),
    missing: stocks.length - valid.length,
    matched,
    valid: valid.length,
  }
}
