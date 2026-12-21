import { clock, day } from '../../market/format.ts'
import { isIntraday, type Bar, type Interval } from '../../market/series.ts'
import { indexForTime } from '../geometry.ts'
import type { Series } from '../studies/averages.ts'
import { anchoredVwap, typical } from '../studies/technical.ts'
import type { Drawing, Point } from './model.ts'

export type AnchoredLine = { first: number; values: Series }

const palette = ['#e264a9', '#359ad9', '#86aa39', '#ed7e46', '#8b79e8']
export function nextAnchorColor(drawings: readonly Drawing[]) {
  const used = drawings.filter((d) => d.kind === 'avwap').map((d) => d.color)
  return palette.find((color) => !used.includes(color)) ?? palette[used.length % palette.length]
}

export function anchorPoint(bar: Bar): Point {
  return { time: bar.time, price: typical(bar) }
}

export function anchorCaption(d: Drawing) {
  return (
    'AVWAP ' +
    (isIntraday(d.interval)
      ? day(d.start.time).slice(5) + ' ' + clock(d.start.time)
      : day(d.start.time).slice(2))
  )
}

export function anchoredLine(
  bars: readonly Bar[],
  interval: Interval,
  time: number,
): AnchoredLine | null {
  const first = indexForTime(bars, time, interval)
  if (first === null) return null
  return { first, values: anchoredVwap(bars, first) }
}

// 화면을 옮기거나 확대해도 같은 시세·시작점의 누적값을 재사용한다.
export function anchoredLines(
  bars: readonly Bar[],
  interval: Interval,
  drawings: readonly Drawing[],
) {
  const lines = new Map<Drawing, AnchoredLine>()
  for (const d of drawings) {
    if (d.kind !== 'avwap' || d.hidden) continue
    const line = anchoredLine(bars, interval, d.start.time)
    if (line) lines.set(d, line)
  }
  return lines
}
