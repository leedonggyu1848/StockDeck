import { chartTint, ruleColors } from '../../ui/tokens/chart.ts'
import type { Bar } from '../../market/series.ts'
import { isRecord, oneOf } from '../../validation.ts'
import type { Pen } from '../canvas.ts'
import type { Geometry } from '../geometry.ts'
import { isColor } from '../studies/config.ts'
import { formula, formulaError } from '../studies/formula.ts'

export const marks = ['배경', '상승 화살표', '하락 화살표', '캔들 색', '텍스트'] as const
export type Rule = {
  id: string
  name: string
  expression: string
  color: string
  style: (typeof marks)[number]
  enabled: boolean
}
export const samples: Rule[] = [
  {
    id: 'rsi',
    name: 'RSI 과매도',
    expression: 'RSI(14) < 30',
    color: ruleColors.rsi,
    style: '배경',
    enabled: true,
  },
  {
    id: 'vol',
    name: '거래량 급증',
    expression: 'V > SMA(V, 20) * 2',
    color: ruleColors.vol,
    style: '상승 화살표',
    enabled: true,
  },
  {
    id: 'ma',
    name: '20봉선 돌파',
    expression: 'C > SMA(C, 20) AND LAG(C, 1) <= LAG(SMA(C, 20), 1)',
    color: ruleColors.ma,
    style: '텍스트',
    enabled: true,
  },
]
export function isRule(v: unknown): v is Rule {
  return (
    isRecord(v) &&
    typeof v.id === 'string' &&
    typeof v.name === 'string' &&
    typeof v.expression === 'string' &&
    !formulaError(v.expression) &&
    isColor(v.color) &&
    oneOf(v.style, marks) &&
    typeof v.enabled === 'boolean'
  )
}
export function highlights(bars: readonly Bar[], rules: readonly Rule[]) {
  const out = new Map<number, Rule[]>()
  for (const rule of rules) {
    if (!rule.enabled) continue
    formula(rule.expression, bars).forEach((match, i) => {
      if (!match) return
      const items = out.get(i)
      if (items) items.push(rule)
      else out.set(i, [rule])
    })
  }
  return out
}

export function paintMarks(c: Pen, g: Geometry, background: boolean, font: string) {
  if (!g.signals?.size) return
  c.save()
  c.font = font
  c.textAlign = 'center'
  const occupied = new Map<string, number>()
  g.visible.forEach((bar, i) => {
    const index = g.start + i
    const x = g.x(index)
    let top = g.y(bar.high) - 9,
      bottom = g.y(bar.low) + 9
    for (const rule of g.signals?.get(index) ?? []) {
      if (background) {
        if (rule.style === '배경') {
          c.fillStyle = chartTint(rule.color, 'rule')
          c.fillRect(x - g.step / 2, 0, g.step, g.priceBottom)
        }
        continue
      }
      c.fillStyle = rule.color
      if (rule.style === '텍스트') {
        const width = c.measureText(rule.name).width + 5
        if ((occupied.get(rule.id) ?? -Infinity) + width > x) continue
        occupied.set(rule.id, x)
        c.fillText(rule.name, x, top)
        top -= 14
      } else if (rule.style === '하락 화살표') {
        c.fillText('▼', x, top)
        top -= 12
      } else if (rule.style === '상승 화살표') {
        c.fillText('▲', x, bottom)
        bottom += 12
      }
    }
  })
  c.restore()
}
