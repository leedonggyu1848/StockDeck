import { clock, day, number, volume } from '../market/format.ts'
import { isIntraday, type Interval } from '../market/series.ts'
import type { Geometry } from './geometry.ts'
import type { Series } from './indicators.ts'
import type { Study } from './model.ts'

export function context(canvas: HTMLCanvasElement, g: Geometry) {
  const scale = window.devicePixelRatio || 1
  const w = Math.round(g.width * scale)
  const h = Math.round(g.height * scale)
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D가 필요합니다.')
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.clearRect(0, 0, g.width, g.height)
  ctx.font = '11px Arial, sans-serif'
  ctx.textBaseline = 'middle'
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  return ctx
}
export function palette() {
  const style = getComputedStyle(document.documentElement)
  const get = (key: string) => style.getPropertyValue('--' + key).trim()
  return {
    red: get('red'),
    blue: get('blue'),
    muted: get('muted'),
    grid: get('grid'),
    border: get('border'),
    dim: get('dim'),
    panel: get('panel'),
    text: get('text'),
  }
}
export type Palette = ReturnType<typeof palette>
type Pen = CanvasRenderingContext2D
export function line(
  c: Pen,
  color: string,
  x: number,
  y: number,
  x2: number,
  y2: number,
  width = 1,
) {
  c.lineWidth = width
  c.strokeStyle = color
  c.beginPath()
  c.moveTo(x, y)
  c.lineTo(x2, y2)
  c.stroke()
}
export function badge(
  c: Pen,
  label: string,
  x: number,
  y: number,
  fill: string,
  color: string,
  width: number,
) {
  c.fillStyle = fill
  c.beginPath()
  c.roundRect(x, y - 10, width, 20, 3)
  c.fill()
  c.fillStyle = color
  c.textAlign = 'center'
  c.fillText(label, x + width / 2, y + 0.5, width - 5)
  c.textAlign = 'left'
}
export function studyColors(study: Study) {
  if (study.key === 'ma') return [study.color, '#9a78f8', '#13ada0']
  if (study.key === 'macd') return [study.color, '#e7a332']
  return [study.color]
}
function path(
  c: Pen,
  g: Geometry,
  data: Series,
  color: string,
  project: (n: number) => number,
  width: number,
) {
  c.strokeStyle = color
  c.lineWidth = width
  c.beginPath()
  for (let i = g.start; i < g.start + g.count; i++) {
    const v = data[i]
    if (v != null) c.lineTo(g.x(i), project(v))
  }
  c.stroke()
}
function drawDates(c: Pen, g: Geometry, p: Palette, interval: Interval) {
  const n = Math.max(2, Math.floor(g.innerWidth / (isIntraday(interval) ? 112 : 94)))
  c.textAlign = 'center'
  for (let i = 0; i < n; i++) {
    const position = Math.floor(((i + 0.5) * g.count) / n)
    const x = Math.round(g.x(position + g.start)) + 0.5
    const bar = g.visible[position]
    if (!bar) continue
    line(c, p.grid, x, 0, x, g.plotHeight)
    const date = day(bar.time)
    const label = isIntraday(interval)
      ? date.slice(5) + ' ' + clock(bar.time)
      : interval === '월' || interval === '주'
        ? date.slice(0, 7)
        : date.slice(5)
    c.fillStyle = p.muted
    c.fillText(label, x, g.plotHeight + 13)
  }
  c.textAlign = 'left'
  line(c, p.border, 0, g.plotHeight + 0.5, g.width, g.plotHeight + 0.5)
  line(c, p.border, g.plotWidth + 0.5, 0, g.plotWidth + 0.5, g.plotHeight)
}
function prices(c: Pen, g: Geometry, p: Palette) {
  const partitions = Math.max(2, Math.floor((g.priceBottom - g.priceTop) / 48))
  const raw = g.range / partitions
  const scale = 10 ** Math.floor(Math.log10(raw))
  const increment =
    scale * ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((f) => f * scale >= raw) ?? 10)
  const latest = g.visible.at(-1)
  if (!latest) return
  for (let price = Math.ceil(g.min / increment) * increment; price <= g.max; price += increment) {
    const y = Math.round(g.y(price)) + 0.5
    line(c, p.grid, 0, y, g.plotWidth, y)
    c.fillStyle = p.muted
    if (Math.abs(y - g.y(latest.close)) > 15)
      c.fillText(number(price), g.plotWidth + 9, y, g.width - g.plotWidth - 11)
  }
  const barWidth = Math.max(1, Math.floor(g.step * 0.69))
  g.visible.forEach((bar, i) => {
    const x = Math.round(g.x(g.start + i)) + 0.5
    const y = g.y(bar.open)
    const end = g.y(bar.close)
    const color = bar.close >= bar.open ? p.red : p.blue
    line(c, color, x, g.y(bar.high), x, g.y(bar.low))
    c.fillStyle = color
    c.fillRect(
      Math.round(x - barWidth / 2),
      Math.min(y, end),
      barWidth,
      Math.max(1, Math.abs(y - end)),
    )
  })
  for (const study of g.overlays) {
    const colors = studyColors(study)
    study.lines.forEach((series, i) => {
      const dashed = study.key === 'boll' && i === 1
      if (dashed) c.setLineDash([3, 3])
      path(c, g, series, colors[i] ?? study.color, g.y, study.key === 'boll' ? 1 : 1.55)
      c.setLineDash([])
    })
  }
  const color = latest.close >= latest.open ? p.red : p.blue
  const y = g.y(latest.close)
  c.setLineDash([3, 4])
  line(c, color + 'ad', 0, y, g.plotWidth, y)
  c.setLineDash([])
  badge(c, number(latest.close), g.plotWidth + 1, y, color, p.panel, g.width - g.plotWidth - 1)
}

function bands(c: Pen, g: Geometry, p: Palette) {
  for (const { top, height, values } of g.bands) {
    line(c, p.border, 0, top + 0.5, g.width, top + 0.5)
    const inner = height - (height < 70 ? 19 : 34)
    const end = top + height - (height < 70 ? 3 : 6)
    const max = Math.max(
      1,
      ...values.lines.flatMap((series) =>
        series.slice(g.start, g.start + g.count).map((v) => Math.abs(v ?? 0)),
      ),
    )
    const center = end - inner / 2
    const project = (v: number) =>
      values.key === 'vol'
        ? end - (inner * v) / max
        : values.key === 'rsi'
          ? end - (inner * v) / 100
          : center - ((v / max) * inner) / 2
    if (values.key === 'rsi') {
      c.fillStyle = values.color + '12'
      c.fillRect(0, project(70), g.plotWidth, inner * 0.4)
      c.setLineDash([3, 4])
      for (const level of [30, 70]) {
        line(c, values.color + '88', 0, project(level), g.plotWidth, project(level))
        c.fillStyle = p.muted
        if (inner >= 30) c.fillText(String(level), g.plotWidth + 10, project(level))
      }
      c.setLineDash([])
    } else {
      const isVol = values.key === 'vol'
      c.fillStyle = p.muted
      c.fillText(
        isVol ? volume(max) : number(max),
        g.plotWidth + 8,
        top + 22,
        g.width - g.plotWidth - 10,
      )
      if (!isVol) line(c, p.border, 0, center, g.plotWidth, center)
      g.visible.forEach((bar, i) => {
        const v = isVol ? bar.volume : values.lines[2]?.[g.start + i]
        if (v == null) return
        const positive = isVol ? bar.close >= bar.open : v >= 0
        c.fillStyle = (positive ? p.red : p.blue) + 'a8'
        c.fillRect(
          g.x(g.start + i) - g.step * 0.35,
          project(0),
          Math.max(1, g.step * 0.7),
          project(v) - project(0),
        )
      })
    }
    if (values.key !== 'vol') {
      const colors = studyColors(values)
      values.lines
        .slice(0, 2)
        .forEach((series, i) => path(c, g, series, colors[i] ?? values.color, project, 1.55))
    }
  }
}

export function paintChart(canvas: HTMLCanvasElement, g: Geometry, interval: Interval, p: Palette) {
  const c = context(canvas, g)
  drawDates(c, g, p, interval)
  prices(c, g, p)
  bands(c, g, p)
}
