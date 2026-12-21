import type { Listing } from '../market/catalog.ts'
import { intervals, type Interval } from '../market/series.ts'
import { oneOf, isRecord } from '../validation.ts'

import { isDisplay, standard, type Display } from './options.ts'
import { definitions } from './studies/registry.ts'
import { defaultStudy, readStudies, isColor, type Study } from './studies/config.ts'
export { definitions, type Definition } from './studies/registry.ts'
export { defaultStudy, validPeriods, type Study } from './studies/config.ts'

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
  display: Display
  offset: number
  studies: readonly Study[]
  drawings: readonly Drawing[]
}

export function chartState(stock: Listing): ChartState {
  return {
    kind: 'chart',
    stock,
    interval: '일',
    count: 120,
    offset: 0,
    display: standard,
    studies: definitions.filter((d) => ['ma', 'vol', 'rsi'].includes(d.key)).map(defaultStudy),
    drawings: [],
  }
}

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
export function restoreChart(value: Record<string, unknown>, stock: Listing): ChartState | null {
  const { interval, count, offset, drawings } = value
  const display = value.display === undefined ? standard : value.display
  const studies = readStudies(value.studies)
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
    !isDisplay(display) ||
    !studies ||
    !Array.isArray(drawings) ||
    !drawings.every(isDrawing)
  )
    return null
  return { kind: 'chart', stock, interval, count, offset, display, studies, drawings }
}
