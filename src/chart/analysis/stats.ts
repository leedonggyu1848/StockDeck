import { clock, dateTime, day } from '../../market/format.ts'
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
// 집계 봉의 시작일을 고저점으로 간주하지 않는다. 동률이면 첫 발생 시각으로 이동한다.
export function rangeDetails(bars: readonly Bar[], raw: readonly Bar[]) {
  let high = bars[0],
    low = bars[0]
  if (!high || !low) return null
  let volume = 0,
    amount: number | null = 0
  for (const bar of bars) {
    if (bar.high > high.high) high = bar
    if (bar.low < low.low) low = bar
    volume += bar.volume
    if (amount != null && bar.amount != null) amount += bar.amount
    else amount = null
  }
  function locate(bar: Bar, key: 'high' | 'low') {
    const end = barEnd(bar)
    const match = raw.find((b) => b.time >= bar.time && b.time <= end && b[key] === bar[key])
    return { bar, time: match?.time }
  }
  return { high: locate(high, 'high'), low: locate(low, 'low'), volume, amount }
}

type CsvDetails = { interval: Interval; source: '토스 통합' | 'KRX' | '예시'; adjusted: boolean }
function header(extra?: CsvDetails) {
  return (
    '\uFEFF봉 시작(KST),시가,고가,저가,종가,거래량' +
    (extra
      ? ',주기,시세 출처,수정주가 여부,마지막 포함 일시(KST),KRX 거래대금(원),KRX 시가총액(원),KRX 상장주식 수(주)'
      : '') +
    '\r\n'
  )
}
const stamp = (time: number) => day(time) + ' ' + clock(time)
function csvRows(bars: readonly Bar[], extra?: CsvDetails) {
  return bars
    .map((b) => {
      const fields: (string | number | undefined)[] = [
        stamp(b.time),
        b.open,
        b.high,
        b.low,
        b.close,
        b.volume,
      ]
      if (extra)
        fields.push(
          extra.interval + '봉',
          extra.source,
          extra.adjusted ? 'Y' : 'N',
          dateTime(barEnd(b), extra.interval),
          b.amount,
          b.cap,
          b.shares,
        )
      return fields.join(',')
    })
    .join('\r\n')
}
export function priceCsv(bars: readonly Bar[], extra?: CsvDetails) {
  return header(extra) + csvRows(bars, extra)
}
export async function csvBlob(bars: readonly Bar[], extra?: CsvDetails) {
  const parts: BlobPart[] = [header(extra)]
  for (let i = 0; i < bars.length; i += 5000) {
    if (i) {
      parts.push('\r\n')
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0)
      })
    }
    parts.push(new Blob([csvRows(bars.slice(i, i + 5000), extra)]))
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
