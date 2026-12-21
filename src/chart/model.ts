import type { Listing } from '../market/catalog.ts'
import { intervals, type Interval } from '../market/series.ts'
import { oneOf, isRecord } from '../validation.ts'

export const definitions = [
  {
    key: 'ma',
    name: '이동평균선',
    symbol: 'MA',
    fields: ['단기', '중기', '장기'],
    defaults: [5, 20, 60],
    color: '#ecaa38',
  },
  {
    key: 'ema',
    name: '지수이동평균선',
    symbol: 'EMA',
    fields: ['기간'],
    defaults: [12],
    color: '#e075c2',
  },
  {
    key: 'boll',
    name: '볼린저 밴드',
    symbol: 'BOLL',
    fields: ['기간', '표준편차'],
    defaults: [20, 2],
    color: '#509bec',
  },
  { key: 'vol', name: '거래량', symbol: 'VOL', fields: [], defaults: [], color: '#469bdb' },
  {
    key: 'rsi',
    name: '상대강도지수',
    symbol: 'RSI',
    fields: ['기간'],
    defaults: [14],
    color: '#9771fa',
  },
  {
    key: 'macd',
    name: '이동평균 수렴·확산',
    symbol: 'MACD',
    fields: ['단기', '장기', '시그널'],
    defaults: [12, 26, 9],
    color: '#459ee4',
  },
] as const
export type Definition = (typeof definitions)[number]
export type StudyId = Definition['key']
export type Study = { key: StudyId; periods: readonly number[]; color: string }
export const defaultStudy = ({ key, defaults, color }: Definition): Study => ({
  key,
  periods: defaults,
  color,
})

export function validPeriods(def: Definition, periods: unknown): periods is number[] {
  if (!Array.isArray(periods) || periods.length !== def.fields.length) return false
  if (!periods.every((n) => Number.isInteger(n) && n >= 1 && n <= 250)) return false
  if (def.key === 'macd' && periods[0] >= periods[1]) return false
  return true
}

export type Point = { time: number; price: number }
export const drawingKinds = ['trend', 'horizontal', 'square', 'ruler'] as const
export type DrawingKind = (typeof drawingKinds)[number]
export type Drawing = {
  code: string
  interval: Interval
  kind: DrawingKind
  start: Point
  end: Point
  color: string
}
export type ChartState = {
  kind: 'chart'
  stock: Listing
  interval: Interval
  count: number
  offset: number
  studies: readonly Study[]
  drawings: readonly Drawing[]
}

export function chartState(stock: Listing): ChartState {
  return {
    kind: 'chart',
    stock,
    interval: '일',
    count: 110,
    offset: 0,
    studies: definitions.filter((d) => ['ma', 'vol', 'rsi'].includes(d.key)).map(defaultStudy),
    drawings: [],
  }
}

const isColor = (s: unknown): s is string => typeof s === 'string' && /^#[a-f0-9]{6}$/i.test(s)
function isPoint(p: unknown): p is Point {
  return (
    isRecord(p) &&
    typeof p.time === 'number' &&
    Number.isFinite(p.time) &&
    typeof p.price === 'number' &&
    Number.isFinite(p.price)
  )
}
function isDrawing(d: unknown): d is Drawing {
  return (
    isRecord(d) &&
    oneOf(d.kind, drawingKinds) &&
    typeof d.code === 'string' &&
    oneOf(d.interval, intervals) &&
    isPoint(d.start) &&
    isPoint(d.end) &&
    isColor(d.color)
  )
}
function isStudy(s: unknown): s is Study {
  if (!isRecord(s) || !isColor(s.color)) return false
  const def = definitions.find((d) => d.key === s.key)
  return !!def && validPeriods(def, s.periods)
}
export function restoreChart(value: Record<string, unknown>, stock: Listing): ChartState | null {
  const { interval, count, offset, studies, drawings } = value
  if (
    !oneOf(interval, intervals) ||
    typeof count !== 'number' ||
    !Number.isInteger(count) ||
    count < 10 ||
    count > 600 ||
    typeof offset !== 'number' ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset > 10000 ||
    !Array.isArray(studies) ||
    !studies.every(isStudy) ||
    new Set(studies.map((s) => s.key)).size !== studies.length ||
    !Array.isArray(drawings) ||
    !drawings.every(isDrawing)
  )
    return null
  return { kind: 'chart', stock, interval, count, offset, studies, drawings }
}
