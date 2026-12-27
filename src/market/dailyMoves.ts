import { api } from './api.ts'
import { median } from './breadth.ts'
import type { Listing } from './catalog.ts'
import { currentPeriod } from './connectionState.ts'
import type { Market } from './rankings.ts'
import { resource } from './resource.ts'

type Exchange = Listing['market']
type Value = number | 'idle' | 'unknown'
type Series = { code: string; market: Exchange; bps: (Value | null)[] }
type Moves = {
  days: number[]
  publishedDay: number | null
  missingWeekday?: number
  rows: Series[]
}
type Observation = { market: Exchange; value: Value }
const inconsistent = '거래일별 시세가 일치하지 않아요. 시장 목록을 다시 열어 보세요.'

// 0.01%p를 한 단위로 유지한다. 종목 수가 짝수이면 중앙값의 마지막 자리가 0.005%p일 수 있다.
function summarize(values: number[]) {
  const up = values.filter((v) => v > 0).length,
    down = values.filter((v) => v < 0).length
  return { value: median(values), count: values.length, up, down, flat: values.length - up - down }
}

export function indexMoves(data: Moves, latest: number, market: Market) {
  const { days, missingWeekday, publishedDay } = data
  if (
    days[0] !== latest ||
    days.length > 60 ||
    days.some((t, i) => !Number.isSafeInteger(t) || (i && t >= days[i - 1]!)) ||
    (publishedDay != null && !days.includes(publishedDay))
  )
    throw Error(inconsistent)
  const byCode = new Map<string, (Observation | undefined)[]>()
  const samples = days.map(() => [] as number[])
  for (const { code, market: scope, bps } of data.rows) {
    if (!['KOSPI', 'KOSDAQ'].includes(scope) || bps.length !== days.length)
      throw Error(inconsistent)
    // 이동 상장한 종목은 거래일에 따라 소속 시장이 다르다. 하루에 같은 코드를 두 번 셀 수는 없다.
    const points = byCode.get(code) ?? Array<Observation | undefined>(days.length)
    for (const [i, value] of bps.entries()) {
      if (value === null) continue
      if (points[i] || (value !== 'idle' && value !== 'unknown' && !Number.isSafeInteger(value)))
        throw Error(inconsistent)
      points[i] = { market: scope, value }
      if (typeof value === 'number' && (market === '전체' || scope === market))
        samples[i]!.push(value)
    }
    byCode.set(code, points)
  }
  const dates = days.map((time, i) => ({
    time,
    index: i,
    published: time === publishedDay,
    market: summarize(samples[i]!),
  }))
  return { days, missingWeekday, market, dates, byCode }
}
export type MoveHistory = ReturnType<typeof indexMoves>

export function moveSource(time: number, market: Market) {
  return resource(async () => {
    const path = 'market/moves?oldest=' + currentPeriod().oldest + '&latest=' + time
    return indexMoves(await api<Moves>(path), time, market)
  })
}

export const moveViews = ['하루 등락률', '시장과 차이'] as const
export type MoveView = (typeof moveViews)[number]
export const moveValue = (point: { rate: number; gap: number }, view: MoveView) =>
  view === '하루 등락률' ? point.rate : point.gap

function readMove(observation: Observation | undefined, base: number) {
  const value = observation?.value
  const reason =
    value === 'idle'
      ? '미거래'
      : value === 'unknown'
        ? '등락률 미제공'
        : value == null
          ? '시세 없음'
          : ''
  const rate = typeof value === 'number' ? value : Number.NaN
  return { market: observation?.market, reason, rate, gap: rate - base }
}

function summarizeRow(values: number[]) {
  const available = values.filter(Number.isFinite)
  return { count: available.length, positive: available.filter((v) => v > 0).length }
}

// 표에 보이는 기준일 종목을 고정한다. 시세가 없는 종목은 해당 날짜의 분모에서만 빠진다.
export function moveTable(
  history: MoveHistory,
  stocks: readonly Listing[],
  offset: number,
  span: number,
) {
  const dates = history.dates.slice(offset, offset + span).reverse()
  if (!dates.length || !stocks.length || new Set(stocks.map((s) => s.code)).size !== stocks.length)
    throw Error(inconsistent)
  const rows = stocks.map((stock) => {
    const records = history.byCode.get(stock.code)
    const current = records?.[0],
      quote = stock.quote
    if (
      !current ||
      current.market !== stock.market ||
      !quote ||
      quote.time !== history.days[0] ||
      current.value !==
        (quote.volume === 0
          ? 'idle'
          : quote.rate == null
            ? 'unknown'
            : Math.round(quote.rate * 100))
    )
      throw Error(inconsistent)
    const cells = dates.map((d) => readMove(records?.[d.index], d.market.value))
    return {
      stock,
      cells,
      up: summarizeRow(cells.map((c) => c.rate)),
      above: summarizeRow(cells.map((c) => c.gap)),
    }
  })
  const columns = dates.map((d, i) => {
    const sample = rows.map((row) => row.cells[i]!.rate).filter(Number.isFinite)
    const summary = summarize(sample)
    return { ...d, group: summary, rate: summary.value, gap: summary.value - d.market.value }
  })
  return {
    rows,
    columns,
    market: history.market,
    latest: history.days[0]!,
    marketUp: summarizeRow(columns.map((d) => d.market.value)),
    up: summarizeRow(columns.map((d) => d.rate)),
    above: summarizeRow(columns.map((d) => d.gap)),
  }
}
export type MoveTable = ReturnType<typeof moveTable>
export type MoveRow = MoveTable['rows'][number]
export type MoveColumn = MoveTable['columns'][number]

export function moveText(bps: number, unit = '%') {
  if (!Number.isFinite(bps)) return '—'
  return (bps > 0 ? '+' : '') + (bps / 100).toFixed(Number.isInteger(bps) ? 2 : 3) + unit
}
