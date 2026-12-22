import { isRule, type Rule } from './analysis/rules.ts'
import { isCompare, noCompare, type Compare } from './analysis/compare.ts'
import type { Listing } from '../market/catalog.ts'
import { defaultAdjusted, firstMinuteDay, hasToss, today } from '../market/data.ts'
import type { Bounds } from '../market/api.ts'
import { dayMs, isIntraday, intervals, type Interval } from '../market/series.ts'
import { oneOf, isRecord } from '../validation.ts'

import { isEvents, defaultEvents, type Events } from './events/model.ts'
import {
  restorePricing,
  isDisplay,
  maxPanPadding,
  paddingStep,
  standard,
  type Display,
} from './options.ts'
import { definitions } from './studies/registry.ts'
import { defaultStudy, readStudies, type Study } from './studies/config.ts'
import { readDrawings, type Drawing } from './drawings/model.ts'

export { definitions, type Definition } from './studies/registry.ts'
export { defaultStudy, validPeriods, type Study } from './studies/config.ts'

export { drawingKinds, type Point, type DrawingKind, type Drawing } from './drawings/model.ts'
export type DrawingPrefs = { hidden: boolean; magnet: boolean }
const defaults: DrawingPrefs = { hidden: false, magnet: false }
function isPrefs(value: unknown): value is DrawingPrefs {
  return isRecord(value) && typeof value.hidden === 'boolean' && typeof value.magnet === 'boolean'
}
const targetKinds = ['공시 접수', '구간 고가', '구간 저가'] as const
export type ChartState = {
  kind: 'chart'
  target?: { kind: (typeof targetKinds)[number]; time: number }
  stock: Listing
  interval: Interval
  minutePeriod?: Bounds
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

export function defaultDisplay(stock: Listing): Display {
  return { ...standard, adjusted: defaultAdjusted(stock) }
}

export function chartState(stock: Listing): ChartState {
  return {
    kind: 'chart',
    stock,
    interval: '일',
    count: 120,
    offset: 0,
    display: defaultDisplay(stock),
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
  const { compare = noCompare, rules = [], minutePeriod } = value
  const selected =
    isRecord(minutePeriod) &&
    typeof minutePeriod.oldest === 'number' &&
    typeof minutePeriod.latest === 'number' &&
    minutePeriod.oldest >= firstMinuteDay &&
    minutePeriod.latest <= today &&
    minutePeriod.oldest <= minutePeriod.latest &&
    minutePeriod.oldest % dayMs === 0 &&
    minutePeriod.latest % dayMs === 0
      ? { oldest: minutePeriod.oldest, latest: minutePeriod.latest }
      : undefined
  const drawings = readDrawings(value.drawings)
  const saved = value.display === undefined ? defaultDisplay(stock) : value.display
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
    !isDisplay(saved) ||
    !studies ||
    !drawings ||
    !isPrefs(drawingPrefs)
  )
    return null
  // 이전 버전은 드래그한 여백도 저장했다. 설정 슬라이더로 고를 수 있던 값은 유지한다.
  const steps = (saved.padding * 100) / paddingStep
  let display =
    saved.padding > maxPanPadding && Math.abs(steps - Math.round(steps)) > 1e-8
      ? { ...saved, padding: standard.padding }
      : saved
  if (stock.quote) display = restorePricing(display, hasToss)
  const { target } = value
  return {
    kind: 'chart',
    stock,
    interval: stock.quote && !hasToss && isIntraday(interval) ? '일' : interval,
    ...(selected ? { minutePeriod: selected } : {}),
    ...(isRecord(target) &&
    oneOf(target.kind, targetKinds) &&
    typeof target.time === 'number' &&
    target.time >= 0 &&
    target.time < 8.64e15
      ? { target: { kind: target.kind, time: target.time } }
      : {}),
    count,
    offset,
    display,
    studies,
    drawings,
    drawingPrefs,
    events,
    compare,
    rules,
  }
}
