import { barEnd, type Bar } from '../../market/series.ts'
import { drawdownPath } from '../../market/drawdown.ts'
export type { Episode } from '../../market/drawdown.ts'

// 구간 분석의 0은 첫 시가, i+1은 i번째 봉의 종가다. 장중 고가·저가는 사용하지 않는다.
export function drawdowns(bars: readonly Bar[]) {
  return drawdownPath(bars.length ? bars.length + 1 : 0, (i) =>
    i === 0 ? bars[0]!.open : bars[i - 1]!.close,
  )
}

export type Drawdowns = ReturnType<typeof drawdowns>

export function drawdownPoint(bars: readonly Bar[], index: number) {
  const bar = bars[Math.max(0, index - 1)]!
  return index === 0
    ? { time: bar.time, price: bar.open, kind: '시가' }
    : { time: barEnd(bar), price: bar.close, kind: '종가' }
}
