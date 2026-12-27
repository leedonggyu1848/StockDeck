import { dayMs, referenceChanges, type Bar } from '../market/series.ts'
import { priceChange } from '../market/context.ts'

export const rangeWindows = ['20일', '60일', '52주'] as const
export type RangeWindow = (typeof rangeWindows)[number]

// 20·60일은 유효한 일봉 수, 52주는 기준일을 포함하는 364일이다.
// 같은 가격이 반복되면 가장 최근에 기록한 날짜로 이동한다.
export function priceRange(daily: readonly Bar[], through: number, period: RangeWindow) {
  const valid = daily.filter(
    (b) =>
      b.time <= through &&
      b.volume > 0 &&
      b.low > 0 &&
      b.low <= b.close &&
      b.close <= b.high &&
      b.low <= b.open &&
      b.open <= b.high,
  )
  const start = through - 363 * dayMs
  const n = period === '20일' ? 20 : 60
  const year = period === '52주'
  const bars = year ? valid.filter((b) => b.time >= start) : valid.slice(-n)
  const first = bars[0]
  const last = bars.at(-1)
  if (!first || !last) return null
  let low = first
  let high = first
  for (const b of bars) {
    if (b.low <= low.low) low = b
    if (b.high >= high.high) high = b
  }
  return {
    first,
    last,
    low,
    high,
    count: bars.length,
    changes: referenceChanges(bars, first.time, last.time),
    partial: year ? valid[0]!.time > start : bars.length < n,
    position: high.high === low.low ? null : (100 * (last.close - low.low)) / (high.high - low.low),
    fromLow: priceChange(last.close, low.low),
    fromHigh: priceChange(last.close, high.high),
  }
}
