import { drawingColors } from '../ui/tokens/chart.ts'
import { isChatStudy, type StudyContext } from '../chart/studies/availability.ts'
import { anchorPoint } from '../chart/drawings/avwap.ts'
import { newDrawing, withAnchors, type Drawing } from '../chart/drawings/model.ts'
import { changeSeries } from '../chart/transitions.ts'
import { chartState, type ChartState } from '../chart/model.ts'
import { isCompare } from '../chart/analysis/compare.ts'
import { definition, definitions } from '../chart/studies/registry.ts'
import { copyStudy, defaultStudy, validPeriods, type Study } from '../chart/studies/config.ts'
import { findListing } from '../market/catalog.ts'
import { hasToss } from '../market/data.ts'
import { bucket, isIntraday, tradingDay, type Bar } from '../market/series.ts'
import { loadBars, parseStamp } from './chartData.ts'
import type { ChartStep } from './protocol.ts'

export function openChart(code: string): ChartStep {
  return {
    type: 'chart',
    code,
    target: 'new',
    interval: null,
    bars: null,
    months: null,
    compare: [],
    studies: [],
    drawings: [],
  }
}
export function listed(code: string) {
  const stock = findListing(code)
  if (!stock) throw Error('종목 목록에 없는 코드예요. ' + code)
  return stock
}

function addStudies(
  existing: readonly Study[],
  requests: ChartStep['studies'],
  context: StudyContext,
) {
  if (!requests.length) return existing
  const studies = [...existing]
  for (const { key, periods } of requests) {
    const def = definitions.find((d) => d.key === key && isChatStudy(d, context))
    if (!def) throw Error('지원하지 않는 지표예요. ' + key)
    const values = periods.length ? periods : def.defaults
    // A request for two MAs must not replace the user's existing three-line study.
    if (def.key === 'ma' && values.length !== 3) {
      if (!values.length) throw Error('이동평균 기간이 필요해요.')
      for (const period of values) {
        if (studies.some((s) => s.key === 'ma' && !s.hidden && s.periods.includes(period))) continue
        add(defaultStudy(definition('sma')), [period])
      }
    } else add(defaultStudy(def), values)
  }
  function add(base: Study, periods: readonly number[]) {
    if (!validPeriods(definition(base.key), periods))
      throw Error(base.name + ' 지표의 매개변수를 확인하세요.')
    const same = studies.findIndex(
      (s) => s.key === base.key && s.periods.every((n, i) => n === periods[i]),
    )
    if (same >= 0) {
      const current = studies[same]!
      if (current.hidden) studies[same] = { ...current, hidden: false }
    } else {
      const next = studies.some((s) => s.id === base.id) ? copyStudy(base) : base
      studies.push({ ...next, periods })
    }
  }
  return studies
}

function monthCount(bars: readonly Bar[], months: number) {
  const last = bars.at(-1)!
  const date = new Date(tradingDay(last.endTime ?? last.time))
  const first = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - months, 1)
  const start = new Date(first)
  const maxDay = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate()
  start.setUTCDate(Math.min(date.getUTCDate(), maxDay))
  return bars.filter((b) => tradingDay(b.endTime ?? b.time) >= start.getTime()).length
}
function draw(
  chart: ChartState,
  bars: readonly Bar[],
  spec: ChartStep['drawings'][number],
): Drawing {
  const { interval, stock } = chart
  function point({ date, price }: typeof spec.start) {
    const ms = date ? parseStamp(date) : null
    const bar =
      ms === null
        ? bars.at(-1)
        : bars.find((b) => bucket(b.time, interval) === bucket(ms, interval))
    if (!bar) throw Error('해당 차트에 그릴 수 없는 날짜예요. ' + date)
    return spec.kind === 'avwap' ? anchorPoint(bar) : { time: bar.time, price }
  }
  const start = point(spec.start)
  const color = spec.text.includes('저항')
    ? drawingColors.resistance
    : spec.text.includes('지지')
      ? drawingColors.support
      : drawingColors.ai
  const base = newDrawing(spec.kind, stock.code, interval, color, start)
  const points = [start]
  if (['trend', 'ray', 'square', 'fib'].includes(spec.kind)) {
    if (!spec.end) throw Error('도형의 끝점이 필요해요.')
    const end = point(spec.end)
    if (end.time === start.time) throw Error('서로 다른 두 봉을 선택하세요.')
    points.push(end)
  }
  return { ...withAnchors(base, points), origin: 'ai', text: spec.text }
}

export function clearDrawings(chart: ChartState, code: string) {
  const drawings = chart.drawings.filter((d) => d.origin !== 'ai' || d.code !== code || d.locked)
  return drawings.length === chart.drawings.length ? chart : { ...chart, drawings }
}

export async function configureChart(
  step: ChartStep,
  existing: ChartState | undefined,
  signal: AbortSignal,
  basis?: ChartState,
) {
  const stock = listed(step.code)
  const chart = existing ?? chartState(stock)
  // New panes use the price basis of the candles the assistant queried without copying user edits.
  if (!existing && basis?.stock.code === stock.code) {
    const { adjusted, unified, type } = basis.display
    chart.display = { ...chart.display, adjusted, unified, type }
    chart.interval = basis.interval
    chart.minutePeriod = basis.minutePeriod
  }
  if (step.months && step.bars) throw Error('기간은 개월 수 또는 봉 수 중 하나만 지정하세요.')
  const interval = step.interval ?? chart.interval
  if (chart.stock.code !== stock.code) throw Error('차트의 종목이 변경됐어요.')
  if (stock.quote && !hasToss && isIntraday(interval))
    throw Error('분봉에는 토스증권 연결이 필요해요.')
  const reset = interval !== chart.interval || step.bars !== null || step.months !== null
  const next: ChartState = {
    ...(reset ? changeSeries(chart, { interval, count: step.bars ?? chart.count }) : chart),
    studies: addStudies(chart.studies, step.studies, { live: !!stock.quote, hasToss }),
  }
  if (step.compare.length) {
    const codes = [...new Set([...chart.compare.codes, ...step.compare])]
    if (codes.length > 6 || codes.includes(stock.code) || !isCompare({ codes, anchor: null }))
      throw Error('비교 대상은 기준 종목을 제외하고 최대 6개예요.')
    next.compare = { ...chart.compare, codes }
  }
  if (step.months || step.drawings.length) {
    const bars = await loadBars(next, signal)
    if (!bars.length) throw Error('선택한 종목의 시세가 없어요.')
    if (step.months) next.count = monthCount(bars, step.months)
    if (step.drawings.length) {
      const drawings = [...chart.drawings]
      for (const item of step.drawings) {
        const d = draw(next, bars, item)
        if (
          !drawings.some(
            (v) =>
              v.origin === 'ai' &&
              v.code === stock.code &&
              v.interval === interval &&
              v.kind === d.kind &&
              v.text === d.text &&
              v.start.time === d.start.time &&
              v.start.price === d.start.price &&
              v.end.time === d.end.time &&
              v.end.price === d.end.price,
          )
        )
          drawings.push(d)
      }
      next.drawings = drawings
      next.drawingPrefs = { ...chart.drawingPrefs, hidden: false }
    }
  }
  return next
}
