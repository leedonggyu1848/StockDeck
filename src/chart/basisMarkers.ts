import { barEnd, isIntraday, referenceChanges, type Bar, type Interval } from '../market/series.ts'
import { indexForTime, type Viewport } from './geometry.ts'

export type BasisMark = { index: number; time: number; previous: number; base: number }

// 화면 폭이 좁거나 주·월봉에 여러 날짜가 포개지면 단추를 묶는다.
// 나머지 날짜는 그래프의 '다음 차이'와 날짜 목록에서 하나씩 확인할 수 있다.
export function basisTargets(marks: readonly BasisMark[], x: (i: number) => number) {
  const targets: { mark: BasisMark; center: number; count: number }[] = []
  for (const mark of marks) {
    const center = x(mark.index)
    const last = targets.at(-1)
    if (last && center - last.center < 20) last.count++
    else targets.push({ mark, center, count: 1 })
  }
  return targets
}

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
