import { chartTint } from '../ui/tokens/chart.ts'
import { paintMarks } from './analysis/rules.ts'
import { clock, day } from '../market/format.ts'
import { dayMs, isIntraday, type Interval } from '../market/series.ts'
import { badge, clip, context, line, path, trace, type Palette, type Pen } from './canvas.ts'
import type { Geometry } from './geometry.ts'
import { stroke } from './studies/config.ts'
import { paintBands, paintStudies } from './studies/paintStudies.ts'

function drawDates(c: Pen, g: Geometry, p: Palette, interval: Interval) {
  const n = Math.max(2, Math.floor(g.dataWidth / (isIntraday(interval) ? 112 : 94)))
  const span = (g.visible.at(-1)?.time ?? 0) - (g.visible[0]?.time ?? 0)
  const showMonth = interval === '월' || interval === '주' || span >= 365 * dayMs
  c.textAlign = 'center'
  for (let i = 0; i < n; i++) {
    const position = Math.floor(((i + 0.5) * g.count) / n)
    const x = Math.round(g.x(position + g.start)) + 0.5
    const bar = g.visible[position]
    if (!bar) continue
    if (g.display.grid) line(c, p.grid, x, 0, x, g.plotHeight)
    if (!g.display.axis) continue
    const date = day(bar.time)
    const label = isIntraday(interval)
      ? date.slice(5) + ' ' + clock(bar.time)
      : showMonth
        ? date.slice(0, 7)
        : date.slice(5)
    c.fillStyle = p.muted
    c.fillText(label, x, g.plotHeight + 13)
  }
  c.textAlign = 'left'
  if (!g.display.axis) return
  line(c, p.border, 0, g.plotHeight + 0.5, g.width, g.plotHeight + 0.5)
  line(c, p.border, g.plotWidth + 0.5, 0, g.plotWidth + 0.5, g.plotHeight)
}
function paintBases(c: Pen, g: Geometry, p: Palette) {
  if (!g.basisMarks.length || g.priceBottom - g.priceTop < 15) return
  c.save()
  c.fillStyle = p.gold
  c.setLineDash([3, 5])
  const columns = new Set(g.basisMarks.map((m) => Math.floor(g.x(m.index)) + 0.5))
  for (const x of columns) {
    const y = g.priceTop + 2
    line(c, p.gold, x, y + 6, x, g.priceBottom)
    c.beginPath()
    c.moveTo(x - 4, y)
    c.lineTo(x + 4, y)
    c.lineTo(x, y + 6)
    c.closePath()
    c.fill()
  }
  c.restore()
}

function prices(c: Pen, g: Geometry, p: Palette) {
  const latest = g.visible.at(-1)
  if (!latest || !g.priceBottom) return
  const partitions = Math.max(2, Math.floor(g.plotPixels / 45))
  const relative = g.scale === '백분율'
  const factor = relative ? g.basePrice / 100 : 1
  const origin = relative ? g.basePrice : 0
  const raw = g.range / partitions / factor
  if (raw > 0 && Number.isFinite(raw)) {
    const scale = 10 ** Math.floor(Math.log10(raw))
    const step =
      scale * ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * scale >= raw) ?? 10) * factor
    const start = origin + Math.ceil((g.min - origin) / step) * step
    let previous = g.priceBottom + 40
    for (let i = 0; i <= partitions + 1; i++) {
      const price = start + i * step
      if (price > g.max) break
      const y = Math.round(g.y(price)) + 0.5
      if (previous - y < 29) continue
      previous = y
      if (g.display.grid) line(c, p.grid, 0, y, g.plotWidth, y)
      c.fillStyle = p.muted
      if (g.display.axis && (!g.display.lastPrice || Math.abs(y - g.y(latest.close)) > 16))
        c.fillText(g.formatPrice(price), g.plotWidth + 8, y, g.width - g.plotWidth - 11)
    }
  }
  c.save()
  clip(c, g.plotWidth, 0, g.priceBottom)
  paintMarks(c, g, true, p.markFont)
  const type = g.display.type
  if (type === '선' || type === '영역') {
    const shade = c.createLinearGradient(0, g.priceTop, 0, g.priceBottom)
    shade.addColorStop(0, chartTint(p.blue, 'areaTop'))
    shade.addColorStop(1, chartTint(p.blue, 'areaBottom'))
    c.strokeStyle = p.blue
    c.lineWidth = 1.8
    c.beginPath()
    trace(
      g,
      g.start + g.count,
      (i) => g.bars[i]?.close,
      (i, v) => c.lineTo(g.x(i), g.y(v)),
    )
    c.stroke()
    if (type === '영역') {
      c.fillStyle = shade
      c.lineTo(g.x(g.start + g.count - 1), g.priceBottom)
      c.lineTo(g.x(g.start), g.priceBottom)
      c.fill()
    }
  } else {
    const width = Math.max(1, Math.floor(g.step * 0.69))
    for (let i = 0; i < g.count;) {
      const first = g.visible[i]!
      const x = Math.floor(g.x(g.start + i)) + 0.5
      let high = first.high,
        low = first.low
      let last = i
      while (last + 1 < g.count && Math.floor(g.x(g.start + last + 1)) === x - 0.5) {
        const next = g.visible[++last]!
        high = Math.max(high, next.high)
        low = Math.min(low, next.low)
      }
      const bar = g.visible[last]!
      const y = g.y(first.open),
        end = g.y(bar.close)
      i = last + 1
      const color =
        g.signals?.get(g.start + last)?.findLast((r) => r.style === '캔들 색')?.color ??
        (bar.close >= first.open ? p.red : p.blue)
      line(c, color, x, g.y(high), x, g.y(low))
      c.fillStyle = color
      c.fillRect(Math.round(x - width / 2), Math.min(y, end), width, Math.max(1, Math.abs(y - end)))
    }
  }
  for (const study of g.overlays) paintStudies(c, g, study, g.y)
  for (const other of g.comparisons)
    path(c, g, other.prices, { ...stroke(other.color), width: 1.9 }, (v) =>
      g.y(v * (other.factor ?? 1)),
    )
  paintMarks(c, g, false, p.markFont)
  paintBases(c, g, p)
  const color = latest.close >= latest.open ? p.red : p.blue
  const y = g.y(latest.close)
  if (g.display.lastPrice) {
    c.setLineDash([3, 4])
    line(c, chartTint(color, 'lastPrice'), 0, y, g.plotWidth, y)
  }
  c.restore()
  if (g.display.axis && g.display.lastPrice && y > 8 && y < g.priceBottom - 8)
    badge(
      c,
      g.formatPrice(latest.close),
      g.plotWidth + 1,
      y,
      color,
      p.panel,
      g.width - g.plotWidth - 1,
    )
}

export function paintChart(canvas: HTMLCanvasElement, g: Geometry, interval: Interval, p: Palette) {
  const c = context(canvas, g, p)
  c.fillStyle = p.panel
  c.fillRect(0, 0, g.width, g.height)
  drawDates(c, g, p, interval)
  prices(c, g, p)
  paintBands(c, g, p)
}
