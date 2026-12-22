import { chartTint } from '../../ui/tokens/chart.ts'
import { badge, clip, type Pen, type Palette } from '../canvas.ts'
import type { Geometry } from '../geometry.ts'
import type { Drawing } from './model.ts'
import { handles } from './math.ts'
import { shapes } from './shapes.ts'

export function drawShape(c: Pen, g: Geometry, d: Drawing, selected: boolean, p: Palette) {
  if (d.hidden || !g.priceBottom) return
  c.save()
  clip(c, g.plotWidth, 0, g.priceBottom)
  c.globalAlpha = d.opacity
  c.lineWidth = d.width + (selected ? 0.6 : 0)
  c.strokeStyle = d.color
  c.fillStyle = chartTint(d.color, 'drawing')
  c.setLineDash(d.dash === 'dot' ? [1, 4] : d.dash === 'dash' ? [7, 4] : [])
  const toneColor = (tone?: string) =>
    tone === 'good' ? p.target : tone === 'bad' ? p.stop : d.color
  for (const shape of shapes(g, d)) {
    c.save()
    switch (shape.kind) {
      case 'box': {
        const { a, b, tone } = shape
        const color = toneColor(tone)
        c.fillStyle = chartTint(color, tone ? 'position' : 'box')
        c.fillRect(a.x, a.y, b.x - a.x, b.y - a.y)
        c.strokeStyle = color
        c.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y)
        break
      }
      case 'caption': {
        const { point, label, tone, width } = shape
        badge(
          c,
          label,
          point.x,
          point.y,
          tone === 'plain' ? p.panel : toneColor(tone),
          tone === 'plain' ? d.color : tone ? p.onSolid : p.panel,
          width,
        )
        break
      }
      case 'path':
        if (shape.thickness) c.lineWidth = shape.thickness
        c.beginPath()
        for (const { x, y } of shape.points) c.lineTo(x, y)
        if (shape.fill) {
          c.closePath()
          c.fill()
        }
        c.stroke()
        break
      case 'oval': {
        const { a, b } = shape
        c.beginPath()
        c.ellipse(
          (a.x + b.x) / 2,
          (a.y + b.y) / 2,
          Math.abs(a.x - b.x) / 2,
          Math.abs(a.y - b.y) / 2,
          0,
          0,
          2 * Math.PI,
        )
        c.fill()
        c.stroke()
        break
      }
    }
    c.restore()
  }
  if (selected || d.kind === 'avwap') {
    if (selected) c.globalAlpha = 1
    c.setLineDash([])
    c.fillStyle = d.locked ? p.muted : p.panel
    c.lineWidth = 1.7
    for (const {
      point: { x, y },
    } of handles(g, d)) {
      c.beginPath()
      c.arc(x, y, selected ? 4.4 : 3, 0, Math.PI * 2)
      c.fill()
      c.stroke()
    }
  }
  c.restore()
}
