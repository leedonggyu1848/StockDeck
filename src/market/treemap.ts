import type { Listing } from './catalog.ts'
import type { MarketContext } from './context.ts'
import { listedChange, rankValue } from './rankings.ts'

export const mapMeasures = ['거래대금', '시가총액'] as const
export type MapMeasure = (typeof mapMeasures)[number]
export const mapPeriods = ['1일', '5일', '20일', '60일'] as const
export type MapPeriod = (typeof mapPeriods)[number]
const prior = { '5일': 5, '20일': 20, '60일': 60 } as const
export const colorLimit = { '1일': 5, '5일': 10, '20일': 20, '60일': 30 } as const

function tileRate(stock: Listing, period: MapPeriod, context?: MarketContext) {
  if (period === '1일') return listedChange(stock)
  if (!context || context.days[0] !== stock.quote?.time) return Number.NaN
  return context.activity[stock.code]?.changes[prior[period]] ?? Number.NaN
}

// 면적은 상위 종목끼리의 비율, 비중은 필터를 통과한 유효 종목 전체 대비다.
// 기간 이력이 부족한 종목도 같은 위치에 남겨 색을 바꿔 가며 읽을 수 있게 한다.
export function mapSummary(
  stocks: readonly Listing[],
  measure: MapMeasure,
  count: number,
  period: MapPeriod,
  context?: MarketContext,
) {
  const valid = stocks
    .filter((s) => !s.archived && s.quote && s.quote.volume > 0)
    .map((stock) => ({ stock, value: rankValue(stock, measure) }))
    .filter(({ value }) => Number.isFinite(value) && value > 0)
    .sort((a, b) => b.value - a.value || a.stock.code.localeCompare(b.stock.code))
  const total = valid.reduce((sum, r) => sum + r.value, 0)
  let rank = 0
  const tiles = valid.slice(0, count).map(({ stock, value }, i) => {
    if (value !== valid[i - 1]?.value) rank = i + 1
    return {
      stock,
      value,
      rank,
      rate: tileRate(stock, period, context),
      share: (100 * value) / total,
    }
  })
  return {
    tiles,
    count: valid.length,
    share: tiles.reduce((sum, tile) => sum + tile.share, 0),
  }
}
export type MapTile = ReturnType<typeof mapSummary>['tiles'][number]
export type Rect = { left: number; top: number; width: number; height: number }

// 큰 값부터 정렬된 묶음을 절반에 가장 가까운 무게로 나눠 긴 축에 배치한다.
// 면적에 최솟값을 강제하지 않고, 작은 칸의 수치는 별도 선택 영역에서도 제공한다.
export function treemap(rows: readonly { value: number }[], width: number, height: number) {
  const result: Rect[] = []
  if (
    width <= 0 ||
    height <= 0 ||
    !rows.length ||
    rows.some((r) => !Number.isFinite(r.value) || r.value <= 0)
  )
    return result
  function layout(start: number, end: number, bounds: Rect) {
    if (end - start === 1) {
      result.push(bounds)
      return
    }
    let total = 0
    for (let i = start; i < end; i++) total += rows[i]!.value
    const half = total / 2
    let split = start + 1
    let sum = rows[start]!.value
    while (split < end - 1 && sum < half) {
      const next = sum + rows[split]!.value
      if (next - half > half - sum) break
      sum = next
      split++
    }
    const ratio = sum / total
    if (bounds.width >= bounds.height) {
      const cut = bounds.width * ratio
      layout(start, split, { ...bounds, width: cut })
      layout(split, end, { ...bounds, left: bounds.left + cut, width: bounds.width - cut })
    } else {
      const cut = bounds.height * ratio
      layout(start, split, { ...bounds, height: cut })
      layout(split, end, { ...bounds, top: bounds.top + cut, height: bounds.height - cut })
    }
  }
  layout(0, rows.length, { left: 0, top: 0, width, height })
  return result
}
