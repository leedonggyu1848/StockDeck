import { chartTint } from '../../ui/tokens/chart.ts'
import { eok, volume } from '../../market/format.ts'
import { line, path, trace, clip, type Pen, type Palette } from '../canvas.ts'
import type { Geometry } from '../geometry.ts'
import type { StudyValues } from '../indicators.ts'
import { profile } from './technical.ts'

const compact = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 })
export function label(n: number | undefined | null, unit: string) {
  if (n == null) return '—'
  if (unit === '억') return eok(n)
  if (unit === '주') return (n < 0 ? '−' : '') + volume(Math.abs(n)) + unit
  if (Math.abs(n) > 1e7) return compact.format(n / 1e8) + '억' + unit
  return compact.format(n) + unit
}

function drawProfile(c: Pen, g: Geometry, study: StudyValues) {
  const { levels, step } = profile(g.visible, study.periods[0] ?? 24)
  const peak = Math.max(1, ...levels.map((s) => s.volume))
  const style = study.strokes[0]
  c.save()
  c.fillStyle = study.color
  for (const { price, volume } of levels) {
    const width = (g.plotWidth * 0.27 * volume) / peak
    const top = g.y(price + step / 2)
    c.globalAlpha = (style?.opacity ?? 1) * (volume === peak ? 0.5 : 0.22)
    c.fillRect(g.plotWidth - width, top, width, Math.max(1, g.y(price - step / 2) - top - 1))
  }
  c.restore()
}

function drawCloud(c: Pen, g: Geometry, study: StudyValues, end: number) {
  const a = study.lines[2],
    b = study.lines[3]
  if (!a || !b) return
  for (let i = g.start + 1; i < end; i++) {
    const v = a[i],
      w = b[i],
      u = a[i - 1],
      z = b[i - 1]
    if (v == null || w == null || u == null || z == null) continue
    const stroke = study.strokes[v >= w ? 2 : 3]
    if (!stroke) continue
    c.save()
    c.globalAlpha = stroke.opacity * 0.18
    c.fillStyle = stroke.color
    c.beginPath()
    c.moveTo(g.x(i - 1), g.y(u))
    c.lineTo(g.x(i), g.y(v))
    c.lineTo(g.x(i), g.y(w))
    c.lineTo(g.x(i - 1), g.y(z))
    c.fill()
    c.restore()
  }
}

export function paintStudies(c: Pen, g: Geometry, s: StudyValues, project: (n: number) => number) {
  const style = s.def.display
  const end = g.start + g.count
  if (style === 'profile') return drawProfile(c, g, s)
  const projected =
    style === 'cloud' && g.offset === 0
      ? end + Math.ceil((g.plotWidth - g.innerWidth) / g.step)
      : end
  if (style === 'cloud') drawCloud(c, g, s, projected)
  if (style === 'volume' || style === 'macd') {
    c.save()
    const volume = style === 'volume'
    const zero = project(0)
    trace(
      g,
      end,
      (i) => (volume ? g.bars[i]?.volume : s.lines[2]?.[i]),
      (i, v) => {
        const bar = g.bars[i]!
        const stroke = s.strokes[volume ? (bar.close >= bar.open ? 0 : 1) : 2]
        if (!stroke) return
        c.fillStyle = stroke.color
        c.globalAlpha = stroke.opacity * (!volume && v < 0 ? 0.42 : 0.76)
        const width = Math.max(1, g.step * Math.min(0.95, stroke.width * 0.46))
        c.fillRect(g.x(i) - width / 2, zero, width, project(v) - zero)
      },
    )
    c.restore()
    if (volume) return
  }
  s.lines.forEach((series, i) => {
    const stroke = s.strokes[i]
    if (!stroke || (style === 'macd' && i === 2)) return
    path(c, g, series, stroke, project, i === 2 || i === 3 ? projected : end, style === 'dots')
  })
}

export function studyBounds(s: StudyValues, start: number, count: number) {
  if (s.def.domain) return s.def.domain
  const includeZero = s.key === 'vol' || s.key === 'macd'
  let lo = includeZero ? 0 : Infinity,
    hi = includeZero ? 0 : -Infinity
  const end = start + count
  for (const series of s.lines) {
    for (let i = start; i < end; i++) {
      const v = series[i]
      if (v == null) continue
      lo = Math.min(lo, v)
      hi = Math.max(hi, v)
    }
  }
  if (lo === Infinity) return [0, 1] as const
  const pad = hi === lo ? Math.max(1, Math.abs(hi) * 0.04) : 0
  return [lo - pad, hi + pad] as const
}

// 합친 창은 지표별 단위를 유지하고, 축 눈금은 맨 앞 지표에 맞춘다.
export function paintBands(c: Pen, g: Geometry, p: Palette) {
  for (const { top, height, items } of g.bands) {
    line(c, p.border, 0, top + 0.5, g.width, top + 0.5)
    const inner = Math.max(1, height - (height < 70 ? 23 : 35))
    const bottom = top + height - (height < 70 ? 3 : 7)
    items.forEach((study, i) => {
      const [low, high] = studyBounds(study, g.start, g.count)
      const project = (n: number) => bottom - ((n - low) / (high - low)) * inner
      c.save()
      clip(c, g.width, top + 1, height - 1)
      if (i === 0) {
        const levels = study.def.levels.filter((n) => n >= low && n <= high)
        if (levels.length === 2) {
          const [a = 0, b = 1] = levels
          c.fillStyle = chartTint(study.color, 'studyBand')
          c.fillRect(0, project(b), g.plotWidth, project(a) - project(b))
        }
        c.setLineDash([3, 4])
        for (const n of levels)
          line(c, chartTint(study.color, 'studyLevel'), 0, project(n), g.plotWidth, project(n))
        c.setLineDash([])
        if (!levels.length && low < 0 && high > 0)
          line(c, p.border, 0, project(0), g.plotWidth, project(0))
        if (g.display.axis) {
          c.fillStyle = p.muted
          const ticks = levels.length === 2 ? levels : [high, low]
          for (const value of inner > 28 ? ticks : ticks.slice(0, 1))
            c.fillText(
              label(value, study.def.unit),
              g.plotWidth + 8,
              Math.min(top + height - 7, project(value)),
              g.width - g.plotWidth - 10,
            )
        }
      }
      clip(c, g.plotWidth, top + 1, height - 1)
      paintStudies(c, g, study, project)
      c.restore()
    })
  }
}
