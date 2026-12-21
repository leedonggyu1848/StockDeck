import { sourceLabel } from '../market/data.ts'
import { live } from '../market/mode.ts'
import { eventGroups, styles } from './events/events.ts'
import { day, won } from '../market/format.ts'
import { palette } from './canvas.ts'
import { drawShape } from './drawings/paintDrawing.ts'
import { anchorCaption } from './drawings/avwap.ts'
import type { Geometry } from './geometry.ts'
import type { ChartState, Drawing } from './model.ts'
import { paintChart } from './paint.ts'
import { studyCaption } from './studies/config.ts'
import { label } from './studies/paintStudies.ts'

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
}

export function exportChart(g: Geometry, state: ChartState, lines: readonly Drawing[]) {
  const surface = document.createElement('canvas')
  const p = palette(g.display)
  paintChart(surface, g, state.interval, p)
  const c = surface.getContext('2d')
  const last = g.visible.at(-1)
  if (!c || !last) return
  for (const d of lines) drawShape(c, g, d, false, p)
  const name = state.stock.name + ' · ' + state.interval + '봉 · ' + day(last.time)
  c.fillStyle = p.text
  c.font = 'bold 14px sans-serif'
  c.fillText(
    name +
      '   ' +
      won(last.close) +
      (live ? '   · ' + sourceLabel(state.interval, state.display) : '   · 목데이터'),
    12,
    17,
    g.plotWidth - 20,
  )
  c.font = '12px sans-serif'
  c.fillStyle = p.dim
  const i = g.start + g.count - 1
  if (g.priceTop > 40)
    c.fillText(
      '시 ' +
        won(last.open) +
        '    고 ' +
        won(last.high) +
        '    저 ' +
        won(last.low) +
        '    종 ' +
        won(last.close),
      12,
      39,
      g.plotWidth - 20,
    )
  if (g.priceTop > 60) {
    const anchored = [...g.avwaps].map(
      ([d, line]) => anchorCaption(d) + ' ' + label(line.values[i], ''),
    )
    c.fillText(
      [...anchored, ...g.overlays.map(studyCaption)].join('     '),
      12,
      61,
      g.plotWidth - 20,
    )
  }
  if (g.comparisons.length)
    c.fillText(
      g.comparisons
        .map((s) => s.name + ' ' + g.formatPrice((s.prices[i] ?? 0) * (s.factor ?? 1)))
        .join('    '),
      12,
      82,
      g.plotWidth - 20,
    )
  for (const band of g.bands) {
    c.fillText(
      band.items
        .map((s) => studyCaption(s) + '   ' + label(s.lines[0]?.[i], s.def.unit))
        .join('     '),
      12,
      band.top + (g.maximized ? 38 : 13),
      g.plotWidth - 20,
    )
  }
  for (const { x, kind, items } of eventGroups(g, g.events)) {
    const style = styles[kind]
    c.fillStyle = style.color
    c.beginPath()
    c.arc(x, g.priceBottom - 18, 9, 0, 2 * Math.PI)
    c.fill()
    c.fillStyle = p.panel
    c.textAlign = 'center'
    c.fillText(items.length > 1 ? String(items.length) : style.symbol, x, g.priceBottom - 18, 14)
  }
  surface.toBlob((blob) => {
    if (blob) download(blob, name + '.png')
  }, 'image/png')
}
