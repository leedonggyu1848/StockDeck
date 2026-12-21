import { isRule, type Rule } from './analysis/rules.ts'
import { isCompare, noCompare, type Compare } from './analysis/compare.ts'
import type { Listing } from '../market/catalog.ts'
import { isIntraday, intervals, type Interval } from '../market/series.ts'
import { oneOf, isRecord } from '../validation.ts'

import { isEvents, defaultEvents, type Events } from './events/model.ts'
import { isDisplay, standard, type Display } from './options.ts'
import { definitions } from './studies/registry.ts'
import { defaultStudy, readStudies, type Study } from './studies/config.ts'
export { definitions, type Definition } from './studies/registry.ts'
export { defaultStudy, validPeriods, type Study } from './studies/config.ts'

import { readDrawings, type Drawing } from './drawings/model.ts'
export { drawingKinds, type Point, type DrawingKind, type Drawing } from './drawings/model.ts'
export type DrawingPrefs = { hidden: boolean; magnet: boolean }
const defaults: DrawingPrefs = { hidden: false, magnet: false }
function isPrefs(value: unknown): value is DrawingPrefs {
  return isRecord(value) && typeof value.hidden === 'boolean' && typeof value.magnet === 'boolean'
}
export type ChartState = {
  kind: 'chart'
  stock: Listing
  interval: Interval
  count: number
  rules: readonly Rule[]
  compare: Compare
  events: Events
  display: Display
  offset: number
  studies: readonly Study[]
  drawings: readonly Drawing[]
  drawingPrefs: DrawingPrefs
}

export function chartState(stock: Listing): ChartState {
  return {
    kind: 'chart',
    stock,
    interval: '일',
    count: 120,
    offset: 0,
    display: standard,
    events: defaultEvents,
    compare: noCompare,
    rules: [],
    studies: definitions.filter((d) => ['ma', 'vol', 'rsi'].includes(d.key)).map(defaultStudy),
    drawings: [],
    drawingPrefs: defaults,
  }
}

export function restoreChart(value: Record<string, unknown>, stock: Listing): ChartState | null {
  const { interval, count, offset, drawingPrefs = defaults, events = defaultEvents } = value
  const { compare = noCompare, rules = [] } = value
  const drawings = readDrawings(value.drawings)
  const display = value.display === undefined ? standard : value.display
  const studies = readStudies(value.studies)
  if (
    !oneOf(interval, intervals) ||
    typeof count !== 'number' ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    typeof offset !== 'number' ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Array.isArray(rules) ||
    !rules.every(isRule) ||
    !isCompare(compare) ||
    !isEvents(events) ||
    !isDisplay(display) ||
    !studies ||
    !drawings ||
    !isPrefs(drawingPrefs)
  )
    return null
  return {
    kind: 'chart',
    stock,
    interval: stock.quote && isIntraday(interval) ? '일' : interval,
    count,
    offset,
    display: stock.quote ? { ...display, adjusted: false } : display,
    studies,
    drawings,
    drawingPrefs,
    events,
    compare,
    rules,
  }
}
