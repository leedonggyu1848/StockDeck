import { chartTint } from '../ui/tokens/chart.ts'
import { clock, day } from '../market/format.ts'
import { isIntraday, type Interval } from '../market/series.ts'
import type { Geometry, Location } from './geometry.ts'
import type { Drawing } from './model.ts'
import { badge, context, line, type Palette } from './canvas.ts'
import { drawShape } from './drawings/paintDrawing.ts'

type Overlay = {
  interval: Interval
  cursor: Location | null
  lines: readonly Drawing[]
  selected: readonly Drawing[]
  preview: Drawing[]
  range: [number, number] | null
}

export function paintOverlay(canvas: HTMLCanvasElement, g: Geometry, p: Palette, overlay: Overlay) {
  const c = context(canvas, g, p)
  const { cursor, lines, selected, preview, interval } = overlay
  for (const d of lines) {
    if (!preview.some((next) => next.id === d.id)) drawShape(c, g, d, selected.includes(d), p)
  }
  for (const d of preview) drawShape(c, g, d, true, p)
  if (overlay.range) {
    const [from, to] = overlay.range
    c.fillStyle = chartTint(p.range, 'range')
    c.fillRect(from, 0, to - from, g.plotHeight)
    line(c, p.range, from, 0, from, g.plotHeight)
    line(c, p.range, to, 0, to, g.plotHeight)
  }
  if (!cursor || cursor.x > g.plotWidth || cursor.y > g.plotHeight) return
  const i = g.timeIndexAt(cursor.x),
    bar = g.stamps[i]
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
