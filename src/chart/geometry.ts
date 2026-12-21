import type { Bar } from '../market/series.ts'
import type { ChartState, Point } from './model.ts'
import type { StudyValues } from './indicators.ts'

export type Viewport = Pick<ChartState, 'offset' | 'count'>
export type Size = { width: number; height: number }
export type Location = { x: number; y: number }
type Strip = { top: number; height: number; values: StudyValues }
export const auxiliary = (s: { key: string }) =>
  s.key === 'vol' || s.key === 'macd' || s.key === 'rsi'
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

export function viewport(view: Viewport, total: number) {
  const count = clamp(Math.round(view.count), Math.min(total, 15), Math.min(total, 500))
  const offset = clamp(Math.round(view.offset), 0, total - count)
  return { count, offset }
}

export function zoom(view: Viewport, total: number, factor: number, anchor: number) {
  const { count } = viewport({ count: view.count * factor, offset: view.offset }, total)
  return viewport({ count, offset: view.offset + (view.count - count) * (1 - anchor) }, total)
}

// 시간, 가격으로 저장된 도형의 위치를 매번 현재 축에 투영한다.
export function barIndex(bars: readonly Bar[], time: number) {
  let lo = 0,
    hi = bars.length
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if ((bars[mid]?.time ?? 0) < time) lo = mid + 1
    else hi = mid
  }
  return Math.min(lo, bars.length - 1)
}

export function geometry(size: Size, bars: readonly Bar[], studies: StudyValues[], view: Viewport) {
  const { width, height } = size
  const { count, offset } = viewport(view, bars.length)
  const start = bars.length - offset - count
  const visible = bars.slice(start, start + count)
  const side = width > 520 ? 78 : 63
  const plotWidth = width - side,
    plotHeight = height - 25
  const innerWidth = plotWidth - (width > 480 ? 24 : 9)
  const step = innerWidth / count
  const strips = studies.filter(auxiliary)
  const overlays = studies.filter((s) => !auxiliary(s))
  const band = Math.max(
    43,
    Math.floor(plotHeight * Math.min(0.2, 0.49 / Math.max(1, strips.length))),
  )
  const priceBottom = plotHeight - band * strips.length
  const bands: Strip[] = strips.map((values, i) => ({
    values,
    top: priceBottom + i * band,
    height: band,
  }))

  let min = Infinity,
    max = -Infinity
  for (const bar of visible) {
    min = Math.min(min, bar.low)
    max = Math.max(max, bar.high)
  }
  for (const study of overlays)
    for (const line of study.lines) {
      for (const v of line.slice(start, start + count))
        if (v !== null) {
          min = Math.min(min, v)
          max = Math.max(max, v)
        }
    }
  const range = Math.max(1, max - min)
  const priceTop = priceBottom < 165 ? 35 : priceBottom < 210 ? 54 : 83
  const plotPixels = Math.max(1, priceBottom - priceTop - 15)
  const x = (i: number) => (i - start + 0.5) * step
  const y = (price: number) => priceTop + ((max - price) * plotPixels) / range
  const priceAt = (pixel: number) => max - ((pixel - priceTop) * range) / plotPixels
  const indexAt = (pixel: number) =>
    clamp(start + Math.floor(pixel / step), start, start + count - 1)
  const project = (point: Point) => ({ x: x(barIndex(bars, point.time)), y: y(point.price) })
  const unproject = ({ x, y }: Location): Point => ({
    time: bars[indexAt(x)]?.time ?? 0,
    price: Math.max(1, Math.round(priceAt(clamp(y, 0, priceBottom)))),
  })
  return {
    width,
    height,
    plotWidth,
    plotHeight,
    innerWidth,
    priceBottom,
    priceTop,
    bands,
    overlays,
    start,
    visible,
    step,
    x,
    y,
    priceAt,
    indexAt,
    project,
    unproject,
    min,
    max,
    range,
    count,
    offset,
  }
}
export type Geometry = ReturnType<typeof geometry>
