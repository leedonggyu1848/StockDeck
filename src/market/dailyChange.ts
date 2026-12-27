import { dayMs, type Bar } from './series.ts'
import { day } from './format.ts'
import type { Session } from './sessions.ts'

export type CalendarDay = { time: number; bar?: Bar; rate: number; unchecked: boolean }
export type NonBarPrice = { time: number; close: number; reference: number }

// 시장 전체가 비어 있는 날과 거래일인데 종목 일봉만 없는 날을 구별한다.
// 확인하지 않은 평일은 거래가 없었다고 가정할 수 없다.
export function calendarIndex(daily: readonly Bar[], sessions: readonly Session[]) {
  const market = new Map(sessions.map((s) => [s.time, s.count]))
  const byTime = new Map(daily.map((b) => [b.time, b]))
  return (time: number): CalendarDay | undefined => {
    const count = market.get(time)
    const row = byTime.get(time)
    if (!row) {
      if (count === 0) return
      if (count == null) {
        const weekday = new Date(time).getUTCDay()
        if (weekday === 6 || weekday === 0) return
      }
    }
    const bar = count && row && row.volume > 0 && row.close > 0 ? row : undefined
    const rate =
      bar?.reference && bar.reference > 0
        ? (100 * (bar.close - bar.reference)) / bar.reference
        : Number.NaN
    return { time, bar, rate, unchecked: !count }
  }
}

// 월별 비교는 첫 거래일 등락을 포함한다. 선택 구간은 첫 봉 시가에서 시작한다.
// 반올림한 등락률을 이어 곱하면 장기간에 걸쳐 오차가 쌓이므로 가격으로 계산한다.
export function compoundChange(
  days: readonly CalendarDay[],
  start: 'open' | 'reference',
  middle?: ReadonlyMap<number, NonBarPrice>,
) {
  if (!days.length) return Number.NaN
  let factor = 1
  for (const [i, { bar, time, unchecked }] of days.entries()) {
    // 기간 등락률의 첫 가격은 호출자가 확인한 직전 거래일 종가다. 마지막 날은 거래 일봉이 필요하다.
    const price =
      bar ?? (start === 'reference' && i < days.length - 1 ? middle?.get(time) : undefined)
    if (unchecked || !price || price.close <= 0) return Number.NaN
    const base = i === 0 && start === 'open' ? bar?.open : price.reference
    if (!base || base <= 0 || !Number.isFinite(base)) return Number.NaN
    factor *= price.close / base
  }
  const change = (factor - 1) * 100
  return Math.abs(change) < 1e-10 ? 0 : change
}

// 기준가가 달라지는 날에만 배율을 바꾼다. 같은 종가로 돌아왔을 때
// 전일 대비 등락률의 누적 오차로 고점 회복을 놓치지 않도록 한다.
export function linkedCloses(bars: readonly Bar[]) {
  const fail = (issue: string) => ({ issue, prices: null })
  const prices: number[] = []
  let correction = 1
  for (const [i, bar] of bars.entries()) {
    if (!(bar.volume > 0) || !(bar.close > 0) || !Number.isFinite(bar.close))
      return fail(day(bar.time) + ' 거래 일봉 없음')
    if (i > 0) {
      const base = bar.reference
      if (!base || base <= 0 || !Number.isFinite(base))
        return fail(day(bar.time) + ' 등락 기준가 없음')
      const previous = bars[i - 1]!.close
      if (previous !== base) correction *= previous / base
    }
    const price = correction * bar.close
    if (!Number.isFinite(price) || price <= 0) return fail(day(bar.time) + ' 누적 등락 계산 불가')
    prices.push(price)
  }
  return { issue: '', prices }
}

export function rangeChange(
  daily: readonly Bar[],
  sessions: readonly Session[],
  from: number,
  through: number,
) {
  const read = calendarIndex(daily, sessions)
  const bars: Bar[] = []
  const unchecked: number[] = []
  const absent: number[] = []
  const noBase: number[] = []
  const duplicate: number[] = []
  const seen = new Set<number>()
  for (const { time } of daily) {
    if (time < from || time > through) continue
    if (seen.has(time)) duplicate.push(time)
    seen.add(time)
  }
  for (let time = from; time <= through; time += dayMs) {
    const entry = read(time)
    if (!entry) continue
    if (entry.unchecked) unchecked.push(time)
    else if (!entry.bar) absent.push(time)
    else if (time !== from && !Number.isFinite(entry.rate)) noBase.push(time)
    else bars.push(entry.bar)
  }
  const first = bars[0]
  const complete =
    first?.time === from &&
    bars.at(-1)?.time === through &&
    !unchecked.length &&
    !absent.length &&
    !noBase.length &&
    !duplicate.length &&
    first.open > 0 &&
    Number.isFinite(first.open)
  const prices = complete ? linkedCloses(bars).prices : null
  const rate = prices ? 100 * (prices.at(-1)! / first!.open - 1) : Number.NaN
  return {
    unchecked,
    absent,
    noBase,
    duplicate: [...new Set(duplicate)],
    rate: Math.abs(rate) < 1e-10 ? 0 : rate,
    path: prices && Number.isFinite(rate) ? { bars, prices } : null,
  }
}
