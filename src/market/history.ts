import { sampleDetails } from './catalog.ts'
import { getBars, priceSource } from './data.ts'
import type { Bounds } from './api.ts'
import type { Listing } from './catalog.ts'
import { sampleEnd } from './mock.ts'
import {
  aggregate,
  dayMs,
  isIntraday,
  tradingDay,
  pricing,
  type Pricing,
  type Bar,
  type Interval,
} from './series.ts'
export { tradingDay } from './series.ts'

export type Action = { kind: 'split' | 'dividend'; time: number; amount: number }
const cache = new Map<string, readonly Bar[]>()
export function actions(stock: Listing): Action[] {
  if (stock.quote) return []
  const daily = getBars(stock)
  const { dividend } = sampleDetails(stock)
  const schedule: Action[] = []
  for (const [index, bar] of daily.entries()) {
    const age = daily.length - 1 - index
    if (age === 78) schedule.push({ time: bar.time, kind: 'split', amount: 2 })
    if (dividend > 0 && age % 260 === 36)
      schedule.push({ time: bar.time, kind: 'dividend', amount: dividend })
  }
  return schedule
}

// 원본 생성기는 수정주가를 만든다. 가상 분할과 배당락 직전의 비수정 가격을 역산한다.
function unadjusted(stock: Listing, base: readonly Bar[]) {
  const schedule = actions(stock)
  let priceFactor = 1,
    split = 1
  return base
    .toReversed()
    .map((b) => {
      const row = {
        time: b.time,
        open: Math.round(b.open * priceFactor),
        high: Math.round(b.high * priceFactor),
        low: Math.round(b.low * priceFactor),
        close: Math.round(b.close * priceFactor),
        volume: Math.round(b.volume / split),
      }
      const action = schedule.at(-1)
      if (action && b.time === action.time) {
        if (action.kind === 'split') {
          priceFactor *= action.amount
          split *= action.amount
        } else
          priceFactor +=
            (action.amount * split) /
            (getBars(stock).find((day) => day.time === action.time)?.close ?? b.close)
        schedule.pop()
      }
      return row
    })
    .reverse()
}

export function marketBars(
  stock: Listing,
  interval: Interval,
  choice: boolean | Pricing = !stock.quote,
  selected?: Bounds,
): readonly Bar[] {
  if (stock.quote)
    return priceSource(stock.code, interval, choice, selected).read().data?.get(interval) ?? []
  if (pricing(choice).adjusted) return getBars(stock, interval)
  const key = stock.code + interval
  const known = cache.get(key)
  if (known) return known
  const base = interval === '1분' ? '1분' : isIntraday(interval) ? '5분' : '일'
  const bars =
    interval === base
      ? unadjusted(stock, getBars(stock, base))
      : aggregate(marketBars(stock, base, false), interval)
  cache.set(key, bars)
  return bars
}

export function heikinAshi(bars: readonly Bar[]): Bar[] {
  let previous: Bar | undefined
  return bars.map((b) => {
    const open = previous ? (previous.open + previous.close) / 2 : (b.open + b.close) / 2
    const close = (b.high + b.low + b.open + b.close) / 4
    previous = {
      ...b,
      open,
      close,
      high: Math.max(open, close, b.high),
      low: Math.min(open, close, b.low),
    }
    return previous
  })
}

export function investorDay(stock: Listing, b: Bar, age: number) {
  const amount = (b.volume * b.close) / 1e8
  const phase = (Number(stock.code) % 83) + age * 0.76
  const foreign = Math.round(amount * (0.018 + 0.082 * Math.sin(phase)))
  const institute = Math.round(amount * (0.012 + 0.051 * Math.cos(phase * 0.7)))
  const pension = Math.round(institute * 0.49 + Math.sin(phase * 0.3) * amount * 0.008)
  const fund = Math.round(institute * 0.34 + Math.cos(phase * 0.6) * amount * 0.006)
  const shortRatio = 3.6 + 2.8 * Math.sin(phase * 0.08) + 0.3 * Math.sin(phase)
  return {
    foreign,
    institute,
    retail: -foreign - institute,
    pension,
    fund,
    other: institute - pension - fund,
    program: Math.round(amount * 0.04 * Math.cos(phase * 0.5)),
    amount,
    foreignRate: 30 + (Number(stock.code) % 11) + 7 * Math.sin(phase * 0.013),
    shortRatio,
    shortVolume: Math.round((b.volume * shortRatio) / 100),
    shortBalance: Math.round(stock.capitalization * (0.014 + 0.005 * Math.sin(phase * 0.037))),
    creditRate: 1.2 + 0.74 * Math.cos(phase * 0.024),
    loan: Math.round(stock.capitalization * (0.03 + 0.006 * Math.sin(phase * 0.032))),
    credit: Math.round((stock.capitalization * (1.2 + 0.74 * Math.cos(phase * 0.024))) / 100),
  }
}

export function dailyHistory(stock: Listing) {
  if (stock.quote) return []
  const rows = getBars(stock)
  return rows.map((bar, i) => ({ time: bar.time, ...investorDay(stock, bar, rows.length - 1 - i) }))
}

// 발표가 반영되는 날은 분기 종료 뒤 45일, 최근 연도 말은 3월 31일로 가정한다.
export function quarterReports(listing: Listing) {
  const stock = sampleDetails(listing)
  const reports = []
  for (let year = 2015; year <= new Date(sampleEnd).getUTCFullYear(); year++) {
    for (let quarter = 1; quarter <= 4; quarter++) {
      let time =
        quarter === 4 ? Date.UTC(year + 1, 2, 31) : Date.UTC(year, quarter * 3, 0) + 45 * dayMs
      while ([0, 6].includes(new Date(time).getUTCDay())) time += dayMs
      if (time > sampleEnd) continue
      const last = year === 2025 && quarter === 4
      const phase = Number(stock.code) + year + (quarter - 4) * 0.25
      const factor =
        year >= 2022 ? 0.78 + (year - 2022) * 0.06 : Math.max(0.26, 0.78 + (year - 2022) * 0.05)
      const sales = last ? stock.sales : Math.round(stock.sales * (factor + Math.cos(phase) * 0.12))
      const profit = last
        ? stock.profit
        : Math.round(
            stock.profit * (Math.max(0.4, 0.58 + (year - 2022) * 0.09) + Math.cos(phase) * 0.36),
          )
      const eps = stock.per
        ? ((stock.price / stock.per) * profit) / (stock.profit || 1)
        : (profit * 1e8) / ((stock.capitalization * 1e8) / stock.price)
      const bps = (stock.price / stock.pbr) * (last ? 1 : factor + 0.04 * Math.sin(phase))
      const margin = (100 * profit) / sales
      const dividend = stock.dividend * Math.min(1, factor + 0.05)
      reports.push({
        time,
        year,
        quarter,
        eps,
        bps,
        sales,
        profit,
        margin,
        roe: (100 * eps) / bps,
        dividend,
        consensus: eps * (1.07 + 0.12 * Math.sin(phase * 3)),
      })
    }
  }
  return reports
}

// 과거 연도의 정정 보고서가 늦게 접수돼도 최신 연도의 실적을 덮지 않는다.
export function annualHistory<T extends { time: number; year: number }>(reports: readonly T[]) {
  const history: T[] = []
  for (const report of reports.toSorted((a, b) => a.time - b.time || a.year - b.year)) {
    if (report.year >= (history.at(-1)?.year ?? 0)) history.push(report)
  }
  return history
}

// 일별 수치가 확정된 이후에만 분봉에 노출한다. 주·월봉은 마지막 포함 거래일로 정렬한다.
export function alignHistory<T extends { time: number }>(
  rows: readonly T[],
  bars: readonly Bar[],
  interval: Interval,
  afterClose = false,
) {
  let next = 0
  return bars.map((bar, i) => {
    const intraday = isIntraday(interval)
    const end = intraday
      ? tradingDay(bar.time) - (afterClose ? dayMs : 0)
      : (bar.endTime ?? (bars[i + 1]?.time ?? sampleEnd + dayMs) - 1)
    while (next < rows.length && (rows[next]?.time ?? Infinity) <= end) next++
    return rows[next - 1]
  })
}
