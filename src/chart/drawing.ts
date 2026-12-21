import { clock, day, number, percent } from '../market/format.ts'
import { isIntraday, type Bar, type Interval } from '../market/series.ts'
import { barIndex, type Geometry, type Location } from './geometry.ts'
import type { Drawing } from './model.ts'
import { badge, context, line, type Palette } from './canvas.ts'

export type Handle = 'start' | 'end' | 'body'

export function hit(g: Geometry, d: Drawing, pos: Location): Handle | null {
  const a = g.project(d.start),
    b = g.project(d.end)
  if (d.kind === 'horizontal') return Math.abs(pos.y - a.y) < 6 ? 'body' : null
  const distance = (x: number, y: number) => Math.hypot(pos.x - x, pos.y - y)
  if (distance(a.x, a.y) < 8) return 'start'
  if (distance(b.x, b.y) < 8) return 'end'
  if (d.kind === 'square') {
    return pos.x >= Math.min(a.x, b.x) - 4 &&
      pos.x <= Math.max(a.x, b.x) + 4 &&
      pos.y >= Math.min(a.y, b.y) - 4 &&
      pos.y <= Math.max(a.y, b.y) + 4
      ? 'body'
      : null
  }
  const dx = b.x - a.x,
    dy = b.y - a.y
  const t = Math.min(
    1,
    Math.max(0, ((pos.x - a.x) * dx + (pos.y - a.y) * dy) / (dx * dx + dy * dy || 1)),
  )
  return distance(a.x + t * dx, a.y + t * dy) < 6 ? 'body' : null
}

export function moveDrawing(
  g: Geometry,
  bars: readonly Bar[],
  drawing: Drawing,
  handle: Handle,
  origin: Location,
  position: Location,
): Drawing {
  if (handle !== 'body') return { ...drawing, [handle]: g.unproject(position) }
  const a = barIndex(bars, drawing.start.time),
    b = barIndex(bars, drawing.end.time)
  const delta = Math.round((position.x - origin.x) / g.step)
  const offset = Math.max(-Math.min(a, b), Math.min(delta, bars.length - 1 - Math.max(a, b)))
  const prices = Math.round(g.priceAt(position.y) - g.priceAt(origin.y))
  return {
    ...drawing,
    start: {
      time: bars[a + offset]?.time ?? drawing.start.time,
      price: Math.max(1, drawing.start.price + prices),
    },
    end: {
      time: bars[b + offset]?.time ?? drawing.end.time,
      price: Math.max(1, drawing.end.price + prices),
    },
  }
}

export function drawShape(
  c: CanvasRenderingContext2D,
  g: Geometry,
  d: Drawing,
  selected: boolean,
  p: Palette,
) {
  const a = g.project(d.start),
    b = g.project(d.end)
  const width = selected ? 2.5 : 1.9
  const color = d.color
  c.save()
  c.beginPath()
  c.rect(0, 0, g.plotWidth, g.priceBottom)
  c.clip()
  switch (d.kind) {
    case 'trend':
    case 'ruler':
      line(c, color, a.x, a.y, b.x, b.y, width)
      if (d.kind === 'ruler') {
        const count = Math.abs(Math.round((a.x - b.x) / g.step))
        const change = percent((d.end.price / d.start.price - 1) * 100)
        badge(
          c,
          change + ' · ' + count + '봉',
          Math.min(g.plotWidth - 110, Math.max(0, (a.x + b.x) / 2 - 55)),
          Math.max(12, (a.y + b.y) / 2 - 15),
          color,
          p.panel,
          110,
        )
      }
      break
    case 'horizontal':
      line(c, color, 0, a.y, g.plotWidth, a.y, width)
      badge(c, number(d.start.price), g.plotWidth - 68, a.y, color, p.panel, 66)
      break
    case 'square':
      c.fillStyle = color + '1b'
      c.fillRect(a.x, a.y, b.x - a.x, b.y - a.y)
      c.strokeStyle = color
      c.lineWidth = width
      c.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y)
  }
  if (selected && d.kind !== 'horizontal') {
    for (const point of [a, b]) {
      c.fillStyle = p.panel
      c.strokeStyle = color
      c.lineWidth = 1.6
      c.beginPath()
      c.arc(point.x, point.y, 4, 0, Math.PI * 2)
      c.fill()
      c.stroke()
    }
  }
  c.restore()
}

type Overlay = {
  interval: Interval
  cursor: Location | null
  lines: readonly Drawing[]
  selected: Drawing | null
  preview: Drawing | null
}

export function paintOverlay(canvas: HTMLCanvasElement, g: Geometry, p: Palette, overlay: Overlay) {
  const c = context(canvas, g)
  const { cursor, lines, selected, preview, interval } = overlay
  for (const d of lines) {
    if (!preview || d !== selected) drawShape(c, g, d, d === selected, p)
  }
  if (preview) drawShape(c, g, preview, true, p)
  if (!cursor || cursor.x > g.plotWidth || cursor.y > g.plotHeight) return
  const i = g.indexAt(cursor.x),
    bar = g.visible[i - g.start]
  if (!bar) return
  const x = g.x(i)
  c.setLineDash([4, 4])
  line(c, p.muted, x, 0, x, g.plotHeight)
  line(c, p.muted, 0, cursor.y, g.plotWidth, cursor.y)
  c.setLineDash([])
  if (!g.display.axis) return
  if (cursor.y < g.priceBottom)
    badge(
      c,
      g.formatPrice(g.priceAt(cursor.y)),
      g.plotWidth,
      cursor.y,
      p.dim,
      p.panel,
      g.width - g.plotWidth,
    )
  const label = day(bar.time) + (isIntraday(interval) ? ' ' + clock(bar.time) : '')
  const width = isIntraday(interval) ? 116 : 84
  badge(
    c,
    label,
    Math.max(0, Math.min(g.plotWidth - width, x - width / 2)),
    g.plotHeight + 12,
    p.dim,
    p.panel,
    width,
  )
}
