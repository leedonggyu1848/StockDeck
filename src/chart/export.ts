import { download } from '../ui/download.ts'
import { sourceLabel } from '../market/data.ts'
import { eventGroups, styles } from './events/events.ts'
import { barEnd, type Bar } from '../market/series.ts'
import { dateTime, won } from '../market/format.ts'
import { palette } from './canvas.ts'
import { drawShape } from './drawings/paintDrawing.ts'
import { anchorCaption } from './drawings/avwap.ts'
import type { Geometry } from './geometry.ts'
import type { ChartState, Drawing } from './model.ts'
import { paintChart } from './paint.ts'
import { studyCaption } from './studies/config.ts'
import { label } from './studies/paintStudies.ts'

export function exportChart(
  g: Geometry,
  state: ChartState,
  lines: readonly Drawing[],
  raw: readonly Bar[],
) {
  const surface = document.createElement('canvas')
  const p = palette(g.display)
  paintChart(surface, g, state.interval, p)
  const c = surface.getContext('2d')
  const last = g.visible.at(-1)
  if (!c || !last) return
  for (const d of lines) drawShape(c, g, d, false, p)
  const i = g.start + g.count - 1
  const source = sourceLabel(state.interval, state.display, state.stock)
  const name = [
    state.stock.name,
    state.interval + '봉',
    dateTime(barEnd(last), state.interval),
    state.display.type,
    source + (g.basisMarks.length ? ' · 기준가 차이 ' + g.basisMarks.length + '일' : ''),
  ].join(' · ')
  const base = raw[i]
  const price =
    state.display.type === '하이킨 아시' && base
      ? '합성 종가 ' + won(last.close) + '   ·   변환 전 ' + won(base.close)
      : won(last.close)
  c.fillStyle = p.text
  c.font = p.titleFont
  const title = name + '    ' + price
  const split = g.priceTop > 40 && c.measureText(title).width > g.plotWidth - 20
  c.fillText(split ? name : title, 12, 17, g.plotWidth - 20)
  if (split) c.fillText(price, 12, 39, g.plotWidth - 20)
  c.font = p.detailFont
  c.fillStyle = p.dim
  if (!split && g.priceTop > 40)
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
      g.comparisons.map((s) => s.name + ' ' + g.formatComparison(s, i)).join('    '),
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
    if (blob) download(blob, name.replaceAll(':', '-') + '.png')
  }, 'image/png')
}
