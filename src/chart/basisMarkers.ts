import { barEnd, isIntraday, referenceChanges, type Bar, type Interval } from '../market/series.ts'
import { indexForTime, type Viewport } from './geometry.ts'

export type BasisMark = { index: number; time: number; previous: number; base: number }

// 주·월봉의 첫 거래일 이후에 생긴 차이도 표시한다. 화면 시작 직전의 기준가 차이는
// 시작 봉의 시가에 이미 반영돼 있으므로 구간 분석과 동일하게 제외한다.
export function basisMarkers(
  daily: readonly Bar[] | undefined,
  raw: readonly Bar[],
  interval: Interval,
  view: Viewport,
) {
  const result: BasisMark[] = []
  const end = raw.length - view.offset
  const start = end - view.count
  const first = raw[start],
    last = raw[end - 1]
  if (!first || !last || !daily || isIntraday(interval) || view.count <= 0) return result
  for (const change of referenceChanges(daily, first.time, barEnd(last))) {
    const index = indexForTime(raw, change.time, interval)
    if (
      index != null &&
      index >= start &&
      index < end &&
      raw[index]!.time <= change.time &&
      barEnd(raw[index]!) >= change.time
    ) {
      result.push({ ...change, index })
    }
  }
  return result
}
