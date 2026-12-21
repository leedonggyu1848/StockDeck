import { dayMs, minuteMs, type Bar } from '../../market/series.ts'
import { barIndex, clamp, indexForTime, type Geometry, type Location } from '../geometry.ts'
import { anchorPoint } from './avwap.ts'
import {
  anchorCount,
  anchors,
  isFreehand,
  isPosition,
  positionResult,
  withAnchors,
  type Drawing,
} from './model.ts'

export function regression(bars: readonly Bar[], first: number, last: number) {
  const a = Math.min(first, last),
    b = Math.max(first, last)
  const n = b - a + 1,
    mid = (n - 1) / 2
  let sum = 0,
    cov = 0,
    variance = 0
  for (let i = 0; i < n; i++) {
    const y = bars[a + i]?.close ?? 0
    sum += y
    cov += (i - mid) * y
    variance += (i - mid) ** 2
  }
  const slope = variance ? cov / variance : 0
  const start = sum / n - slope * mid
  let squared = 0
  for (let i = 0; i < n; i++) squared += ((bars[a + i]?.close ?? 0) - start - slope * i) ** 2
  return { start, end: start + slope * (n - 1), deviation: Math.sqrt(squared / n), slope }
}
export function duration(from: number, to: number) {
  const ms = Math.abs(to - from)
  const days = Math.floor(ms / dayMs),
    hours = Math.floor((ms % dayMs) / minuteMs / 60),
    minutes = Math.round(ms / minuteMs) % 60
  return [
    days ? days + '일' : '',
    hours ? hours + '시간' : '',
    minutes || !ms ? minutes + '분' : '',
  ]
    .filter(Boolean)
    .join(' ')
}

export type Handle = number | 'stop' | 'body'
export function handles(g: Geometry, d: Drawing): { point: Location; handle: Handle }[] {
  if (d.kind === 'avwap') {
    const i = indexForTime(g.bars, d.start.time, g.interval ?? d.interval)
    if (i === null || i < g.start || i >= g.start + g.count) return []
    const bar = g.bars[i]
    return bar ? [{ point: g.project(anchorPoint(bar)), handle: 0 }] : []
  }
  const items = anchors(d)
  const result: { point: Location; handle: Handle }[] = []
  items.forEach((p, i) => {
    if (isFreehand(d.kind) && i && i !== items.length - 1) return
    const point = g.project(p)
    result.push({ point, handle: i })
  })
  if (isPosition(d.kind))
    result.push({ point: g.project({ time: d.end.time, price: d.stop }), handle: 'stop' })
  return result
}
export function translate(
  bars: readonly Pick<Bar, 'time'>[],
  d: Drawing,
  delta: number,
  change: number,
): Drawing {
  const points = anchors(d)
  const indices = points.map((p) => barIndex(bars, p.time))
  const shift = clamp(delta, -Math.min(...indices), bars.length - 1 - Math.max(...indices))
  const floor = Math.min(isPosition(d.kind) ? d.stop : Infinity, ...points.map((p) => p.price))
  const price = Math.max(1 - floor, change)
  return withAnchors(
    { ...d, stop: Math.max(1, d.stop + price) },
    points.map((p, i) => ({
      time: shift ? (bars[(indices[i] ?? 0) + shift]?.time ?? p.time) : p.time,
      price: p.price + price,
    })),
  )
}
export function moveDrawing(
  g: Geometry,
  d: Drawing,
  handle: Handle,
  origin: Location,
  position: Location,
  snap = false,
): Drawing {
  if (d.kind === 'avwap') {
    const first = indexForTime(g.bars, d.start.time, g.interval ?? d.interval)
    if (first === null) return d
    const shift = Math.round((position.x - origin.x) / g.step)
    const index =
      handle === 0 ? g.indexAt(position.x) : clamp(first + shift, 0, g.start + g.count - 1)
    const bar = g.bars[index]
    return bar && index !== first
      ? withAnchors({ ...d, interval: g.interval ?? d.interval }, [anchorPoint(bar)])
      : d
  }
  const p = g.unproject(position, snap)
  if (handle === 'body' || anchorCount(d.kind) === 1) {
    const steps = Math.round((position.x - origin.x) / g.step)
    const price = Math.round(g.priceAt(position.y) - g.priceAt(origin.y))
    return translate(
      g.stamps,
      d,
      steps,
      snap && anchorCount(d.kind) === 1 ? p.price - d.start.price : price,
    )
  }
  if (isPosition(d.kind)) {
    const candidate =
      handle === 'stop'
        ? { ...d, stop: p.price }
        : handle === 0
          ? { ...d, start: p }
          : { ...d, end: p }
    if (!positionResult(candidate).valid) return d
    return candidate
  }
  const items = anchors(d)
  if (handle !== 'stop') items[handle] = p
  return withAnchors(d, items)
}

export function extend(a: Location, b: Location, g: Geometry, left: boolean, right: boolean) {
  const start = a.x <= b.x ? a : b,
    end = start === a ? b : a
  if (start.x === end.x)
    return [
      { x: start.x, y: left ? 0 : Math.min(a.y, b.y) },
      { x: start.x, y: right ? g.priceBottom : Math.max(a.y, b.y) },
    ] as const
  const slope = (end.y - start.y) / (end.x - start.x)
  return [
    left ? { x: 0, y: start.y - slope * start.x } : start,
    right ? { x: g.plotWidth, y: start.y + (g.plotWidth - start.x) * slope } : end,
  ] as const
}
export function channelShift(a: Location, b: Location, point: Location) {
  return point.y - a.y - ((point.x - a.x) * (b.y - a.y)) / (b.x - a.x || 1)
}
