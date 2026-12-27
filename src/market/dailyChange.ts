import { dayMs, type Bar } from './series.ts'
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

export function rangeChange(
  daily: readonly Bar[],
  sessions: readonly Session[],
  from: number,
  through: number,
) {
  const read = calendarIndex(daily, sessions)
  const days: CalendarDay[] = []
  const unchecked: number[] = []
  const absent: number[] = []
  const noBase: number[] = []
  for (let time = from; time <= through; time += dayMs) {
    const entry = read(time)
    if (!entry) continue
    days.push(entry)
    if (entry.unchecked) unchecked.push(time)
    else if (!entry.bar) absent.push(time)
    else if (time !== from && !Number.isFinite(entry.rate)) noBase.push(time)
  }
  return {
    unchecked,
    absent,
    noBase,
    rate:
      days[0]?.time === from && days.at(-1)?.time === through
        ? compoundChange(days, 'open')
        : Number.NaN,
  }
}
