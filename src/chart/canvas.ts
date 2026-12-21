import type { Geometry } from './geometry.ts'
import { standard, type Display } from './options.ts'
import type { Stroke } from './studies/config.ts'
import type { Series } from './indicators.ts'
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
export function palette(display: Display = standard) {
  const style = getComputedStyle(document.documentElement)
  const get = (key: string) => style.getPropertyValue('--' + key).trim()
  return {
    red: display.rising || get('red'),
    blue: display.falling || get('blue'),
    muted: get('muted'),
    grid: get('grid'),
    border: get('border'),
    dim: get('dim'),
    panel: display.background || get('panel'),
    text: get('text'),
  }
}
export type Palette = ReturnType<typeof palette>
export type Pen = CanvasRenderingContext2D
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

export function path(
  c: Pen,
  g: Geometry,
  data: Series,
  stroke: Stroke,
  project: (n: number) => number,
  limit = g.start + g.count,
  dots = false,
) {
  c.save()
  c.globalAlpha = stroke.opacity
  c.strokeStyle = stroke.color
  c.fillStyle = stroke.color
  c.lineWidth = stroke.width
  c.setLineDash(stroke.dash === 'dash' ? [6, 4] : stroke.dash === 'dot' ? [1, 3] : [])
  c.beginPath()
  let next = true
  for (let i = g.start; i < limit; i++) {
    const v = data[i]
    if (v == null) {
      next = true
      continue
    }
    const x = g.x(i),
      y = project(v)
    if (dots) {
      const radius = stroke.width + 0.3
      c.moveTo(x + radius, y)
      c.arc(x, y, radius, 0, 2 * Math.PI)
    } else if (next) c.moveTo(x, y)
    else c.lineTo(x, y)
    next = false
  }
  if (dots) c.fill()
  else c.stroke()
  c.restore()
}

export function clip(c: Pen, width: number, top: number, height: number) {
  c.beginPath()
  c.rect(0, top, width, height)
  c.clip()
}
