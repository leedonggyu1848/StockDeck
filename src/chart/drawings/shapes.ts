import { day, number, percent, signed, won } from '../../market/format.ts'
import { barIndex, clamp, type Geometry, type Location } from '../geometry.ts'
import { anchors, positionResult, type Drawing } from './model.ts'
import { channelShift, duration, extend, handles, regression, type Handle } from './math.ts'
import { anchoredLine } from './avwap.ts'

type Shape =
  | { kind: 'path'; points: Location[]; fill?: boolean; thickness?: number }
  | { kind: 'oval'; a: Location; b: Location }
  | { kind: 'box'; a: Location; b: Location; tone?: 'good' | 'bad' }
  | {
      kind: 'caption'
      point: Location
      label: string
      width: number
      tone?: 'good' | 'bad' | 'plain'
    }

// 렌더링할 선분·영역을 선택 판정에도 그대로 쓴다.
const projected = new WeakMap<Geometry, WeakMap<Drawing, Shape[]>>()
export function shapes(g: Geometry, d: Drawing) {
  let cache = projected.get(g)
  if (!cache) {
    cache = new WeakMap()
    projected.set(g, cache)
  }
  const hit = cache.get(d)
  if (hit) return hit
  const result = project(g, d)
  cache.set(d, result)
  return result
}
function project(g: Geometry, d: Drawing) {
  const output: Shape[] = []
  const pts = anchors(d).map((p) => g.project(p))
  const a = g.project(d.start),
    b = g.project(d.end)
  const at = pts[1] ?? b
  function segment(from: Location, to: Location) {
    output.push({ kind: 'path', points: [from, to] })
  }
  function caption(x: number, y: number, label: string, tone?: 'good' | 'bad' | 'plain') {
    if (d.kind !== 'horizontal' && pts.every((p) => p.x < 0) && !d.right) return
    if (pts.every((p) => p.x > g.plotWidth) && !d.left && d.kind !== 'horizontal') return
    const width = Math.max(
      18,
      Math.min(
        g.plotWidth,
        14 + Array.from(label).reduce((s, c) => s + (c.charCodeAt(0) > 127 ? 11 : 6.3), 0),
      ),
    )
    output.push({
      kind: 'caption',
      point: { x: clamp(x, 0, g.plotWidth - width), y },
      label,
      width,
      tone,
    })
  }
  function channel(one: Location, two: Location, dy: number) {
    const [left, right] = extend(one, two, g, d.left, d.right)
    const shiftedA = { x: left.x, y: left.y + dy },
      shiftedB = { x: right.x, y: right.y + dy }
    output.push({ kind: 'path', fill: true, points: [left, right, shiftedB, shiftedA] })
    segment({ x: left.x, y: left.y + dy / 2 }, { x: right.x, y: right.y + dy / 2 })
  }
  switch (d.kind) {
    case 'avwap': {
      // 이동 중인 미리보기는 아직 저장된 선 목록에 없다.
      const line = g.avwaps.get(d) ?? anchoredLine(g.bars, g.interval ?? d.interval, d.start.time)
      if (!line) break
      const points: Location[] = []
      for (let i = Math.max(g.start, line.first); i < g.start + g.count; i++) {
        const value = line.values[i]
        if (value != null) points.push({ x: g.x(i), y: g.y(value) })
      }
      if (points.length) output.push({ kind: 'path', points })
      break
    }
    case 'trend':
    case 'ray':
    case 'infinite': {
      const reverse = d.kind === 'ray' && a.x > b.x
      segment(...extend(a, b, g, reverse ? d.right : d.left, reverse ? d.left : d.right))
      break
    }
    case 'vertical':
      segment({ x: a.x, y: 0 }, { x: a.x, y: g.priceBottom })
      caption(a.x - 39, g.priceBottom - 13, day(d.start.time))
      break
    case 'horizontal':
      segment({ x: 0, y: a.y }, { x: g.plotWidth, y: a.y })
      caption(
        g.plotWidth,
        a.y,
        (d.origin === 'ai' ? 'AI ' + d.text.slice(0, 16) + ' · ' : '') + number(d.start.price),
      )
      break
    case 'parallel':
      channel(a, at, pts.length > 2 ? channelShift(a, at, b) : -34)
      break
    case 'regression': {
      const x = barIndex(g.bars, d.start.time),
        y = barIndex(g.bars, d.end.time)
      const result = regression(g.bars, x, y)
      const deviation = result.deviation * 2
      const left = { x: g.x(Math.min(x, y)), y: g.y(result.start + deviation) }
      const right = { x: g.x(Math.max(x, y)), y: g.y(result.end + deviation) }
      channel(left, right, g.y(result.start - deviation) - left.y)
      break
    }
    case 'fib':
    case 'extension': {
      const extension = d.kind === 'extension'
      const levels = extension
        ? [0, 0.618, 1, 1.272, 1.618, 2, 2.618]
        : [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]
      const base = d.end.price
      const distance = extension
        ? (d.points[0]?.price ?? d.end.price) - d.start.price
        : d.start.price - d.end.price
      const left = d.left ? 0 : extension ? b.x : Math.min(a.x, b.x)
      const right = d.right || extension ? g.plotWidth : Math.max(a.x, b.x)
      output.push({ kind: 'path', points: pts })
      for (const ratio of levels) {
        const price = base + ratio * distance,
          y = g.y(price)
        if (price <= 0) continue
        segment({ x: left, y }, { x: right, y })
        caption(right + 3, y, Number((ratio * 100).toFixed(1)) + '% · ' + number(price), 'plain')
      }
      break
    }
    case 'zones':
      for (const n of [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144]) {
        const x = a.x + n * (b.x - a.x)
        if (x < 0 || x > g.plotWidth) continue
        segment({ x, y: 0 }, { x, y: g.priceBottom })
        caption(x + 2, g.priceBottom - 14, String(n))
      }
      break
    case 'square':
      output.push({ kind: 'box', a, b })
      break
    case 'circle':
      output.push({ kind: 'oval', a, b })
      break
    case 'triangle':
    case 'polygon':
      output.push({ kind: 'path', points: pts, fill: true })
      break
    case 'pen':
    case 'brush':
    case 'highlight':
      output.push({
        kind: 'path',
        points: pts,
        thickness: d.width * (d.kind === 'highlight' ? 2.8 : 1),
      })
      break
    case 'text':
    case 'bubble':
    case 'note': {
      const x = a.x + 5
      if (d.kind === 'bubble') segment(a, { x: x + 12, y: a.y - 21 })
      const rows = (d.text || '텍스트').split('\n')
      rows.forEach((text, i) =>
        caption(
          x,
          a.y + (i - rows.length + 1) * 21 - (d.kind === 'bubble' ? 29 : 0),
          text,
          d.kind === 'text' ? 'plain' : undefined,
        ),
      )
      break
    }
    case 'price':
      caption(a.x, a.y, won(d.start.price))
      break
    case 'long':
    case 'short': {
      const { ratio, profit, loss } = positionResult(d)
      const y = g.y(d.stop)
      output.push({ kind: 'box', a, b, tone: 'good' })
      output.push({ kind: 'box', a, b: { x: b.x, y }, tone: 'bad' })
      const x = Math.min(a.x, b.x)
      caption(x, b.y, '목표 ' + number(d.end.price) + '  ' + signed(profit) + '원', 'good')
      caption(x, y, '손절 ' + number(d.stop) + '  ' + signed(-loss) + '원', 'bad')
      caption(
        x,
        a.y,
        '진입 ' + number(d.start.price) + ' · ' + d.quantity + '주 · 손익비 ' + ratio.toFixed(2),
      )
      break
    }
    case 'ruler': {
      segment(a, b)
      const n = Math.abs(Math.round((b.x - a.x) / g.step))
      caption(
        (a.x + b.x) / 2 - 88,
        (a.y + b.y) / 2 - 24,
        signed(d.end.price - d.start.price) +
          '원  ' +
          percent((d.end.price / d.start.price - 1) * 100) +
          '  ·  ' +
          n +
          '봉 ' +
          duration(d.start.time, d.end.time),
      )
      break
    }
    case 'elliott':
    case 'correction':
    case 'abcd': {
      const titles = d.kind === 'abcd' ? 'ABCD' : d.kind === 'correction' ? '0ABC' : '012345'
      output.push({ kind: 'path', points: pts })
      pts.forEach((p, i) =>
        caption(p.x - 10, p.y + ((pts[i - 1]?.y ?? Infinity) > p.y ? -17 : 17), titles[i] ?? ''),
      )
      break
    }
  }
  return output
}
function segmentDistance(a: Location, b: Location, p: Location) {
  const dx = b.x - a.x,
    dy = b.y - a.y
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1)
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)
}
function contains(shape: Shape, p: Location) {
  switch (shape.kind) {
    case 'box':
      return (
        p.x >= Math.min(shape.a.x, shape.b.x) - 4 &&
        p.x <= Math.max(shape.a.x, shape.b.x) + 4 &&
        p.y >= Math.min(shape.a.y, shape.b.y) - 4 &&
        p.y <= Math.max(shape.a.y, shape.b.y) + 4
      )
    case 'oval': {
      const { a, b } = shape
      return (
        Math.hypot(
          (2 * p.x - a.x - b.x) / (Math.abs(b.x - a.x) + 8),
          (2 * p.y - a.y - b.y) / (Math.abs(b.y - a.y) + 8),
        ) <= 1
      )
    }
    case 'caption':
      return (
        p.x >= shape.point.x &&
        p.x <= shape.point.x + shape.width &&
        Math.abs(p.y - shape.point.y) < 11
      )
    case 'path': {
      const pts = shape.points
      let inside = false
      for (let i = shape.fill ? 0 : 1; i < pts.length; i++) {
        const a = pts.at(i - 1),
          b = pts[i]
        if (!a || !b) continue
        if (segmentDistance(a, b, p) < Math.max(6, (shape.thickness ?? 0) / 2)) return true
        if (
          shape.fill &&
          a.y > p.y !== b.y > p.y &&
          p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
        )
          inside = !inside
      }
      return inside
    }
  }
}
export function hit(g: Geometry, d: Drawing, pos: Location): Handle | null {
  if (d.hidden) return null
  for (const { point, handle } of handles(g, d))
    if (Math.hypot(pos.x - point.x, pos.y - point.y) < 8) return handle
  return shapes(g, d).some((s) => contains(s, pos)) ? 'body' : null
}
