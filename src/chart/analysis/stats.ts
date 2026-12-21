import { clock, day } from '../../market/format.ts'
import { bucket, isIntraday, type Interval, type Bar } from '../../market/series.ts'

export type Period = readonly [number, number]
export const mean = (items: readonly number[]) =>
  items.length ? items.reduce((a, b) => a + b, 0) / items.length : 0
export const rate = (start: number, end: number) => 100 * (end / start - 1)

// 주·월봉에는 첫 거래일만 찍혀 있으므로 마지막 봉이 끝나는 실제 세션을 일봉에서 찾는다.
export function tradingSpan(first: Bar, last: Bar, interval: Interval, daily: readonly Bar[]) {
  if (isIntraday(interval)) {
    const keys = new Set(
      daily
        .map((s) => bucket(s.time, '일'))
        .filter((day) => day >= bucket(first.time, '일') && day <= bucket(last.time, '일')),
    )
    return { days: keys.size, through: last.time }
  }
  const unit = interval
  const start = bucket(first.time, unit)
  const end = bucket(last.time, unit)
  let days = 0
  let through = last.time
  for (const session of daily) {
    const current = bucket(session.time, unit)
    if (current < start) continue
    if (current > end) break
    days++
    through = Math.max(through, session.time)
  }
  return { days, through }
}

export function statistics(bars: readonly Bar[]) {
  const first = bars[0],
    last = bars.at(-1)
  if (!first || !last) return null
  let peak = first.open,
    trough = first.open,
    low = first.low,
    high = first.high,
    mdd = 0,
    rally = 0
  const changes: number[] = []
  let previous = first.open
  for (const bar of bars) {
    changes.push(rate(previous, bar.close))
    previous = bar.close
    low = Math.min(low, bar.low)
    high = Math.max(high, bar.high)
    peak = Math.max(peak, bar.close)
    trough = Math.min(trough, bar.close)
    mdd = Math.min(mdd, rate(peak, bar.close))
    rally = Math.max(rally, rate(trough, bar.close))
  }
  const positive = changes.filter((n) => n > 0)
  const negative = changes.filter((n) => n < 0)
  const average = mean(changes)
  return {
    count: bars.length,
    open: first.open,
    close: last.close,
    low,
    high,
    profit: rate(first.open, last.close),
    mdd,
    rally,
    volatility: Math.sqrt(mean(changes.map((v) => (v - average) ** 2))),
    up: positive.length,
    down: negative.length,
    flat: bars.length - positive.length - negative.length,
    meanUp: mean(positive),
    meanDown: mean(negative),
    volume: mean(bars.map((b) => b.volume)),
  }
}
export function priceCsv(bars: readonly Bar[]) {
  return (
    '\uFEFF일시(KST),시가,고가,저가,종가,거래량\r\n' +
    bars
      .map((b) =>
        [day(b.time) + ' ' + clock(b.time), b.open, b.high, b.low, b.close, b.volume].join(','),
      )
      .join('\r\n')
  )
}

export function periodForDates(
  bars: readonly Bar[],
  interval: Interval,
  from: string,
  to: string,
): Period | null {
  // 일봉의 time은 KST 09시(UTC 00시)이고 분봉 입력은 한국시간이다.
  const start = Date.parse(isIntraday(interval) ? from + '+09:00' : from)
  const end = Date.parse(isIntraday(interval) ? to + '+09:00' : to)
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return null
  const first = bars.findIndex((b) => b.time >= start)
  const last = bars.findLastIndex((b) => b.time <= end)
  return first < 0 || last < first ? null : [first, last]
}
