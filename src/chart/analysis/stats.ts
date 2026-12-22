import { clock, day } from '../../market/format.ts'
import { barEnd, bucket, isIntraday, type Interval, type Bar } from '../../market/series.ts'

export type Period = readonly [number, number]
export const mean = (items: readonly number[]) =>
  items.length ? items.reduce((a, b) => a + b, 0) / items.length : 0
export const rate = (start: number, end: number) => 100 * (end / start - 1)

// 주·월봉에는 첫 거래일만 찍혀 있으므로 마지막 봉이 끝나는 실제 세션을 일봉에서 찾는다.
export function tradingSpan(first: Bar, last: Bar, interval: Interval, daily: readonly Bar[]) {
  if (isIntraday(interval)) {
    const start = bucket(first.time, '일'),
      end = bucket(last.time, '일')
    let days = 0,
      previous = -Infinity
    for (const b of daily) {
      const day = bucket(b.time, '일')
      if (day > end) break
      if (day >= start && day !== previous) days++
      previous = day
    }
    return { days, through: barEnd(last) }
  }
  const unit = interval
  const start = bucket(first.time, unit)
  const end = bucket(last.time, unit)
  let days = 0
  let through = barEnd(last)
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
const header = '\uFEFF봉 시작(KST),시가,고가,저가,종가,거래량\r\n'
function csvRows(bars: readonly Bar[]) {
  return bars
    .map((b) =>
      [day(b.time) + ' ' + clock(b.time), b.open, b.high, b.low, b.close, b.volume].join(','),
    )
    .join('\r\n')
}
export function priceCsv(bars: readonly Bar[]) {
  return header + csvRows(bars)
}
export async function csvBlob(bars: readonly Bar[]) {
  const parts: BlobPart[] = [header]
  for (let i = 0; i < bars.length; i += 5000) {
    if (i) {
      parts.push('\r\n')
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0)
      })
    }
    parts.push(new Blob([csvRows(bars.slice(i, i + 5000))]))
  }
  return new Blob(parts, { type: 'text/csv;charset=utf-8' })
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
  function lowerBound(t: number) {
    let lo = 0,
      hi = bars.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (bars[mid]!.time < t) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  const first = lowerBound(start),
    last = lowerBound(end + 1) - 1
  return first < 0 || last < first ? null : [first, last]
}
