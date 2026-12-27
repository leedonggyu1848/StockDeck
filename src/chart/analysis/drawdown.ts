import { barEnd, type Bar } from '../../market/series.ts'

export type Episode = { peak: number; trough: number; recovered: number | null; depth: number }

// 0은 첫 시가, i+1은 i번째 봉의 종가다. 장중 고가·저가는 사용하지 않는다.
// 같은 고점을 다시 기록하면 마지막 시점부터 세고, 최대 낙폭이 같으면 첫 구간을 택한다.
export function drawdowns(bars: readonly Bar[]) {
  const values: number[] = []
  let worst: Episode | null = null
  const first = bars[0]
  if (!first) return { values, worst }
  let peak = first.open
  let index = 0
  values.push(0)
  for (let i = 0; i < bars.length; i++) {
    const price = bars[i]!.close
    if (price >= peak) {
      if (worst && worst.recovered == null) worst.recovered = i + 1
      peak = price
      index = i + 1
    }
    const depth = (price / peak - 1) * 100
    values.push(depth)
    if (depth < (worst?.depth ?? 0)) {
      worst = { peak: index, trough: i + 1, recovered: null, depth }
    }
  }
  return { values, worst }
}

export type Drawdowns = ReturnType<typeof drawdowns>

export function drawdownPoint(bars: readonly Bar[], index: number) {
  const bar = bars[Math.max(0, index - 1)]!
  return index === 0
    ? { time: bar.time, price: bar.open, kind: '시가' }
    : { time: barEnd(bar), price: bar.close, kind: '종가' }
}
