import { viewport } from '../chart/geometry.ts'
import { calculate } from '../chart/indicators.ts'
import { chartState, defaultStudy, type ChartState } from '../chart/model.ts'
import { definition } from '../chart/studies/registry.ts'
import { backtest, strategies } from '../chart/analysis/backtest.ts'
import { statistics } from '../chart/analysis/stats.ts'
import type { Listing } from '../market/catalog.ts'
import { hasToss, priceSource, resources, sourceLabel, type Resource } from '../market/data.ts'
import { marketBars, heikinAshi } from '../market/history.ts'
import { bucket, isIntraday, kstOffset, type Bar, type Interval } from '../market/series.ts'
import { sampleIndices } from '../ui/sampling.ts'
import type { Query } from './protocol.ts'

// Reuse the resource that feeds the screen. Unsubscribe on cancellation without disrupting peers.
export async function readResource<T>(resource: Resource<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted()
  const cached = resource.read()
  if (cached.data !== undefined && !cached.error) return cached.data
  return new Promise((resolve, reject) => {
    function abort() {
      stop()
      reject(signal.reason)
    }
    const stop = resource.subscribe(() => {
      const { data, loading, error } = resource.read()
      if (loading) return
      signal.removeEventListener('abort', abort)
      stop()
      if (error || data === undefined) reject(Error(error || '자료가 없어요.'))
      else resolve(data)
    })
    signal.addEventListener('abort', abort, { once: true })
    if (cached.error) resource.refresh()
    else resource.load()
  })
}

export function stamp(time: number, interval: Interval = '일') {
  const local = new Date(time + kstOffset).toISOString()
  return isIntraday(interval) ? local.slice(0, 16) + '+09:00' : local.slice(0, 10)
}
export function parseStamp(raw: string) {
  const date = raw.slice(0, 10)
  const ms = Date.parse(raw.length === 10 || /Z|[+-]\d\d:\d\d$/.test(raw) ? raw : raw + '+09:00')
  if (
    !Number.isFinite(ms) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    throw Error('날짜를 확인하세요.')
  return ms
}

export function chartSummary(chart: ChartState) {
  const { stock, interval, display, minutePeriod } = chart
  const all = marketBars(stock, interval, display, minutePeriod)
  const view = viewport(chart, all.length)
  const end = all.length - view.offset
  const source = stock.quote
    ? sourceLabel(interval, display)
    : '예시 ' + (display.adjusted ? '수정주가' : '원주가')
  return {
    code: stock.code,
    interval,
    source: source + ' · ' + display.type,
    count: view.count,
    from: view.count ? stamp(all[end - view.count]!.time, interval) : null,
    to: view.count ? stamp(all[end - 1]!.time, interval) : null,
    studies: chart.studies
      .filter((s) => !s.hidden)
      .slice(0, 12)
      .map((s) => [s.key, ...s.periods].join(' ')),
  }
}

export async function loadBars(chart: ChartState, signal: AbortSignal) {
  const { stock, interval, display, minutePeriod } = chart
  if (stock.quote) {
    if (isIntraday(interval) && !hasToss) throw Error('분봉에 필요한 토스증권 연결이 없어요.')
    await readResource(priceSource(stock.code, interval, display, minutePeriod), signal)
  }
  const bars = marketBars(stock, interval, display, minutePeriod)
  return display.type === '하이킨 아시' ? heikinAshi(bars) : bars
}

function periodEnd(chart: ChartState, bar: Bar) {
  if (bar.endTime != null) return bar.endTime
  const { stock, interval, display } = chart
  if (interval !== '주' && interval !== '월') return bar.time
  const key = bucket(bar.time, interval)
  return (
    marketBars(stock, '일', display).findLast((b) => bucket(b.time, interval) === key)?.time ??
    bar.time
  )
}

function performance(bars: readonly Bar[], start: number) {
  return Object.entries(strategies).map(([name, rule]) => {
    const report = backtest(bars, [start, bars.length - 1], rule)
    return {
      name,
      ...rule,
      profit: report?.active.profit,
      mdd: report?.active.drawdown,
      fills: report?.fills.length,
      holdProfit: report?.hold.profit,
    }
  })
}

export async function candleData(
  stock: Listing,
  shown: ChartState | undefined,
  query: Query,
  signal: AbortSignal,
) {
  const chart = shown ?? chartState(stock)
  const interval = query.interval ?? chart.interval
  const visible = query.kind === 'chart' && shown && interval === chart.interval
  const target = { ...chart, interval }
  const all = await loadBars(target, signal)
  const view = viewport(target, all.length)
  const cutoff = query.until
    ? parseStamp(query.until) + (query.until.length === 10 ? 15 * 3600000 - 1 : 0)
    : Infinity
  const right = visible ? all.length - view.offset : all.length
  let end = right
  while (end && query.until && periodEnd(target, all[end - 1]!) > cutoff) end--
  const count = query.count ?? (visible ? view.count : query.kind === 'backtest' ? 250 : 60)
  const start = Math.max(visible ? right - view.count : 0, end - count)
  const bars = all.slice(start, end)
  if (!bars.length) throw Error('조회할 봉이 없어요.')
  // As in the range analysis panel, trades and returns use the underlying rather than synthetic series.
  const synthetic = target.display.type === '하이킨 아시'
  const underlying = synthetic
    ? marketBars(stock, interval, target.display, target.minutePeriod)
    : all
  const stats = statistics(underlying.slice(start, end))
  const displayStats = synthetic ? statistics(bars) : stats
  const data = {
    ...chartSummary(target),
    count: bars.length,
    from: stamp(bars[0]!.time, interval),
    to: stamp(bars.at(-1)!.time, interval),
    through: stamp(periodEnd(target, bars.at(-1)!), interval),
    basis:
      'KRW, 주, KST. profit은 첫 시가 대비 마지막 종가 %, mdd는 최대 낙폭 %, volume은 평균 거래량.' +
      (synthetic ? ' stats·백테스트는 기초 시세, rows·지표·displayStats는 하이킨 아시.' : ''),
    stats,
  }
  if (query.kind === 'backtest')
    return {
      ...data,
      execution: '직전 종가 신호, 다음 시가 체결, 비용 0%, 단순 보유와 비교',
      results: performance(underlying.slice(0, end), start),
    }
  const studies = chart.studies.filter((s) => !s.hidden && s.key !== 'custom').slice(0, 10)
  for (const key of ['ma', 'rsi', 'macd'] as const)
    if (!studies.some((s) => s.key === key)) studies.push(defaultStudy(definition(key)))
  const indicators = calculate(
    all.slice(0, end),
    studies,
    stock,
    interval,
    undefined,
    stock.quote ? resources(stock.code).flows.read().data?.records : undefined,
  ).map(({ key, periods, lines, def }) => ({
    key,
    periods,
    unit: def.unit,
    values: lines.map((line) => line.at(-1) ?? null),
  }))
  // Bound token use, but always include the period's actual high/low anchors for drawing.
  const indices = new Set(
    sampleIndices(
      bars.map((b) => b.close),
      30,
    ),
  )
  indices.add(bars.findIndex((b) => b.high === displayStats?.high))
  indices.add(bars.findIndex((b) => b.low === displayStats?.low))
  const rows = [...indices]
    .sort((a, b) => a - b)
    .map((i) => {
      const b = bars[i]!
      return [stamp(b.time, interval), b.open, b.high, b.low, b.close, b.volume]
    })
  return {
    ...data,
    ...(synthetic && { displayStats }),
    indicators,
    compare: chart.compare.codes,
    drawings: chart.drawings
      .filter(
        (d) => !d.hidden && d.code === stock.code && (d.allIntervals || d.interval === interval),
      )
      .slice(-16)
      .map((d) => ({
        kind: d.kind,
        start: [stamp(d.start.time, interval), d.start.price],
        end: [stamp(d.end.time, interval), d.end.price],
      })),
    columns: ['KST', '시가', '고가', '저가', '종가', '거래량'],
    sampled: rows.length < bars.length,
    rows,
  }
}
