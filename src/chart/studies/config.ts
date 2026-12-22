import { strokeColors } from '../../ui/tokens/chart.ts'
import { isRecord, oneOf } from '../../validation.ts'
import { definition, definitions, type Definition, type StudyId } from './registry.ts'
import { formulaError } from './formula.ts'

export const dashes = ['solid', 'dash', 'dot'] as const
export type Stroke = {
  color: string
  width: number
  opacity: number
  dash: (typeof dashes)[number]
}
export type Study = {
  key: StudyId
  id: string
  periods: readonly number[]
  strokes: readonly Stroke[]
  hidden: boolean
  name: string
  expression: string
  lane: string
  height: number
}
export const isColor = (s: unknown): s is string =>
  typeof s === 'string' && /^#[a-f0-9]{6}$/i.test(s)
export function between(v: unknown, a: number, b: number): v is number {
  return typeof v === 'number' && v >= a && v <= b
}
export function isStroke(v: unknown): v is Stroke {
  return (
    isRecord(v) &&
    isColor(v.color) &&
    between(v.width, 0.5, 6) &&
    between(v.opacity, 0, 1) &&
    oneOf(v.dash, dashes)
  )
}
export const stroke = (color: string): Stroke => ({ color, width: 1.5, opacity: 1, dash: 'solid' })
export function defaultStudy(def: Definition): Study {
  const colors =
    def.key === 'ma'
      ? [def.color, ...strokeColors.ma]
      : def.key === 'vol'
        ? strokeColors.volume
        : def.key === 'supertrend'
          ? [def.color, strokeColors.supertrendDown]
          : [def.color, ...strokeColors.extra]
  return {
    key: def.key,
    id: def.key,
    periods: def.defaults,
    strokes: def.lines.map((_, i) => stroke(colors[i] ?? def.color)),
    hidden: false,
    name: def.symbol,
    expression: def.key === 'custom' ? '(C / SMA(C, 20) - 1) * 100' : '',
    lane: def.placement === 'price' ? 'price' : def.key,
    height: 0,
  }
}
export function copyStudy(s: Study): Study {
  const id = crypto.randomUUID()
  return { ...s, id, lane: s.lane === s.id ? id : s.lane }
}

export function decimalField(def: Definition, i: number) {
  return (
    ['perBand', 'pbrBand', 'sar'].includes(def.key) ||
    ['표준편차', '배수', '폭 (%)'].includes(def.fields[i] ?? '')
  )
}
export function validPeriods(def: Definition, periods: unknown): periods is number[] {
  if (!Array.isArray(periods) || periods.length !== def.fields.length) return false
  if (
    !periods.every((n, i) => between(n, 0.01, 250) && (decimalField(def, i) || Number.isInteger(n)))
  )
    return false
  if (def.key === 'macd' && periods[0] >= periods[1]) return false
  if (def.key === 'sar' && (periods[0] > periods[1] || periods[1] > 100)) return false
  if (def.key === 'perBand' || def.key === 'pbrBand')
    return periods[0] < periods[1] && periods[1] < periods[2]
  return true
}
export function readStudies(value: unknown): Study[] | null {
  if (!Array.isArray(value)) return null
  const studies: Study[] = []
  for (const entry of value) {
    if (!isRecord(entry)) return null
    const def = definitions.find((d) => d.key === entry.key)
    if (!def || !validPeriods(def, entry.periods)) return null
    const base = defaultStudy(def)
    if (entry.id === undefined && isColor(entry.color)) {
      studies.push({
        ...base,
        periods: entry.periods,
        strokes: [stroke(entry.color), ...base.strokes.slice(1)],
      })
      continue
    }
    const { id, hidden, expression, name, lane, height, strokes } = entry
    if (
      typeof id !== 'string' ||
      !id ||
      typeof hidden !== 'boolean' ||
      typeof name !== 'string' ||
      typeof lane !== 'string' ||
      !between(height, 0, 0.9) ||
      typeof expression !== 'string' ||
      (def.key === 'custom' && formulaError(expression)) ||
      !Array.isArray(strokes) ||
      strokes.length !== def.lines.length ||
      !strokes.every(isStroke)
    )
      return null
    studies.push({
      key: def.key,
      id,
      periods: entry.periods,
      hidden,
      expression,
      name,
      lane,
      height,
      strokes,
    })
  }
  return new Set(studies.map((s) => s.id)).size === studies.length ? studies : null
}
export function studyCaption(study: Study) {
  return [study.name || definition(study.key).symbol, ...study.periods].join(' ')
}
