import { timeline } from './timeline.ts'
import type { Rule } from './analysis/rules.ts'
import type { ChartEvent } from './events/events.ts'
import { standard, type Display } from './options.ts'
import { studyLayout } from './studies/lanes.ts'
import { number, percent } from '../market/format.ts'
import { bucket, type Bar, type Interval } from '../market/series.ts'
import type { ChartState, Drawing, Point } from './model.ts'
import type { AnchoredLine } from './drawings/avwap.ts'
import type { Series, StudyValues } from './indicators.ts'

export type Viewport = Pick<ChartState, 'offset' | 'count'>
export type Size = { width: number; height: number }
export type Location = { x: number; y: number }
export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

export function viewport(view: Viewport, total: number) {
  const count = clamp(Math.round(view.count), Math.min(total, 15), total)
  const offset = clamp(Math.round(view.offset), 0, total - count)
  return { count, offset }
}

export function zoom(view: Viewport, total: number, factor: number, anchor: number) {
  const { count } = viewport({ count: view.count * factor, offset: view.offset }, total)
  return viewport({ count, offset: view.offset + (view.count - count) * (1 - anchor) }, total)
}

// 시간, 가격으로 저장된 도형의 위치를 매번 현재 축에 투영한다.
export function barIndex(bars: readonly Pick<Bar, 'time'>[], time: number) {
  let lo = 0,
    hi = bars.length
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if ((bars[mid]?.time ?? 0) < time) lo = mid + 1
    else hi = mid
  }
  return Math.min(lo, bars.length - 1)
}

export function indexForTime(bars: readonly Pick<Bar, 'time'>[], time: number, interval: Interval) {
  const i = barIndex(bars, time)
  const period = bucket(time, interval)
  const previous = bars[i - 1],
    current = bars[i]
  if (previous && bucket(previous.time, interval) === period) return i - 1
  if (!current) return null
  const value = bucket(current.time, interval)
  return (i === 0 && period < value) || period > value ? null : i
}

export function atDate(bars: readonly Bar[], count: number, time: number, position = 0.5) {
  const index = barIndex(bars, time)
  return viewport(
    { count, offset: bars.length - 1 - index - Math.round((count - 1) * (1 - position)) },
    bars.length,
  )
}

export type Comparison = {
  code: string
  name: string
  color: string
  factor?: number
  prices: readonly (number | null)[]
}
// 조회 중이거나 기준 가격이 없어 비교선을 만들지 못한 행은 축을 바꾸지 않는다.
export const hasComparison = (lines: readonly Comparison[]) =>
  lines.some(
    (line) =>
      line.prices.length > 0 && (line.factor != null || line.prices.some((price) => price != null)),
  )
type Options = {
  display?: Display
  focus?: string
  comparisons?: Comparison[]
  avwaps?: ReadonlyMap<Drawing, AnchoredLine>
  basePrice?: number
  events?: readonly ChartEvent[]
  interval?: Interval
  signals?: Map<number, Rule[]>
}

export function geometry(
  size: Size,
  bars: readonly Bar[],
  studies: StudyValues[],
  view: Viewport & { futureBars?: number },
  options: Options = {},
) {
  const { display = standard, focus, comparisons = [] } = options
  const avwaps = options.avwaps ?? new Map<Drawing, AnchoredLine>()
  const { width, height } = size
  const { count, offset } = viewport(view, bars.length)
  const start = bars.length - offset - count
  const visible = count === bars.length ? bars : bars.slice(start, start + count)
  const side = display.axis ? (width > 520 ? 78 : 63) : 0
  const plotWidth = Math.max(1, width - side),
    plotHeight = Math.max(1, height - (display.axis ? 25 : 0))
  const futureBars = offset === 0 ? (view.futureBars ?? 0) : 0
  const step = (plotWidth * (1 - display.padding)) / Math.max(1, count + futureBars)
  const innerWidth = step * count
  const { priceBottom, bands, maximized } = studyLayout(studies, plotHeight, focus)
  const overlays = studies.filter((s) => s.lane === 'price')
  const basePrice = options.basePrice ?? visible[0]?.close ?? 1
  const scale = hasComparison(comparisons) ? '백분율' : display.scale
  function formatPrice(price: number) {
    if (scale !== '백분율') return number(price)
    const change = price / basePrice - 1
    return percent(Math.abs(change) <= Number.EPSILON ? 0 : change * 100)
  }
  function formatComparison(series: Comparison, index: number) {
    const price = series.prices[index]
    return price == null ? '—' : formatPrice(price * (series.factor ?? 1))
  }
  const transform =
    scale === '로그' ? (v: number) => Math.log(Math.max(0.001, v)) : (v: number) => v
  const inverse = scale === '로그' ? (v: number) => Math.exp(clamp(v, -12, 40)) : (v: number) => v
  let bottom = Infinity,
    top = -Infinity
  function include(n: number | null) {
    if (n === null || !Number.isFinite(n) || (scale === '로그' && n <= 0)) return
    bottom = Math.min(bottom, n)
    top = Math.max(top, n)
  }
  function includeSeries(values: Series) {
    for (let i = start; i < start + count; i++) include(values[i] ?? null)
  }
  for (const bar of visible) {
    include(bar.low)
    include(bar.high)
  }
  for (const study of overlays) {
    if (study.def.display === 'profile') continue
    for (const series of study.lines) includeSeries(series)
  }
  for (const { prices, factor = 1 } of comparisons)
    for (let i = start; i < start + count; i++) {
      const value = prices[i]
      if (value != null) include(value * factor)
    }
  for (const { values } of avwaps.values()) includeSeries(values)
  if (bottom === Infinity) {
    bottom = 0
    top = 1
  }
  const legend = priceBottom < 165 ? 35 : priceBottom < 210 ? 54 : 83
  const priceTop = legend + (comparisons.length && priceBottom > 275 ? 21 : 0)
  const events = options.events?.filter((e) => e.index >= start && e.index < start + count) ?? []
  const plotPixels = Math.max(1, priceBottom - priceTop - (events.length ? 33 : 15))
  const span =
    Math.max(scale === '로그' ? 0.0001 : 1, transform(top) - transform(bottom)) / display.yZoom
  const mid = (transform(top) + transform(bottom)) / 2 + span * display.yShift
  const lower = mid - span / 2,
    upper = mid + span / 2
  const min = inverse(lower),
    max = inverse(upper)
  const x = (i: number) => (i - start + 0.5) * step
  const y = (price: number) => priceTop + ((upper - transform(price)) * plotPixels) / span
  const priceAt = (pixel: number) => inverse(upper - ((pixel - priceTop) * span) / plotPixels)
  const indexAt = (pixel: number) =>
    clamp(start + Math.floor(pixel / step), start, start + count - 1)
  const stamps = options.interval
    ? timeline(
        bars,
        options.interval,
        Math.max(0, Math.ceil(plotWidth / step) - count - offset + 1),
      )
    : bars
  const timeIndexAt = (pixel: number) =>
    clamp(start + Math.floor(pixel / step), start, stamps.length - 1)
  const project = (point: Point) => ({
    x: x(
      (options.interval ? indexForTime(stamps, point.time, options.interval) : null) ??
        barIndex(stamps, point.time),
    ),
    y: y(point.price),
  })
  function unproject({ x, y }: Location, snap = false): Point {
    const i = timeIndexAt(clamp(x, 0, plotWidth))
    const bar = i < start + count ? bars[i] : undefined
    const price = priceAt(clamp(y, 0, priceBottom))
    const nearest =
      bar && snap
        ? [bar.open, bar.high, bar.low, bar.close].reduce((best, next) =>
            Math.abs(next - price) < Math.abs(best - price) ? next : best,
          )
        : price
    return { time: stamps[i]?.time ?? 0, price: Math.max(1, Math.round(nearest)) }
  }
  return {
    width,
    height,
    bars,
    interval: options.interval,
    avwaps,
    events,
    signals: options.signals,
    plotWidth,
    plotHeight,
    innerWidth,
    priceBottom,
    priceTop,
    plotPixels,
    bands,
    overlays,
    maximized,
    start,
    visible,
    step,
    x,
    y,
    priceAt,
    indexAt,
    timeIndexAt,
    stamps,
    project,
    unproject,
    min,
    max,
    range: max - min,
    count,
    offset,
    futureBars,
    display,
    basePrice,
    formatPrice,
    formatComparison,
    comparisons,
    scale,
  }
}
export type Geometry = ReturnType<typeof geometry>
