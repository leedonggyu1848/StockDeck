import type { Listing } from '../market/catalog.ts'
import { multiple } from '../market/context.ts'
import {
  calendarIndex,
  compoundChange,
  type CalendarDay,
  type NonBarPrice,
} from '../market/dailyChange.ts'
import { day } from '../market/format.ts'
import { dayMs, type Bar } from '../market/series.ts'
import type { Session } from '../market/sessions.ts'
import type { PositionSet, Reading } from './stockPosition.ts'

function meanTrade(days: CalendarDay[], end: number) {
  if (end < 20) return null
  let total = 0
  for (let i = end - 20; i < end; i++) {
    const amount = days[i]!.bar?.amount
    if (amount == null) return null
    total += amount
  }
  return total / 20
}

// 과거 공표 등락률은 별도로 보관하지 않으므로 과거일 시세 API와 같은 규칙으로 복원한다.
// 종가, 기준가는 원 단위 정수다. 음수도 절댓값부터 반올림해 정확히 절반이면 0에서 멀어진다.
function dailyRate(bar: Bar | undefined) {
  if (!bar?.reference || bar.reference <= 0) return Number.NaN
  const delta = bar.close - bar.reference
  return (Math.sign(delta) * Math.round((Math.abs(delta) * 10000) / bar.reference)) / 100
}

function rates(
  stock: Listing,
  days: CalendarDay[],
  i: number,
  middle: Map<number, NonBarPrice>,
): Reading {
  const { time, bar } = days[i]!
  const change = (n: number) =>
    days[i - n]?.bar
      ? compoundChange(days.slice(i - n + 1, i + 1), 'reference', middle)
      : Number.NaN
  const today = time === stock.quote?.time
  return {
    time,
    code: stock.code,
    name: stock.name,
    metrics: {
      '당일 등락률': today ? (stock.quote?.rate ?? Number.NaN) : dailyRate(bar),
      '5일 등락률': change(5),
      '20일 등락률': change(20),
      '60일 등락률': change(60),
      거래대금: bar?.amount != null ? bar.amount / 1e8 : Number.NaN,
      '거래대금 배수': multiple(bar?.amount, meanTrade(days, i)),
      회전율: bar?.shares && bar.shares > 0 ? (100 * bar.volume) / bar.shares : Number.NaN,
      시가총액: bar?.cap && bar.cap > 0 ? bar.cap / 1e8 : Number.NaN,
    },
  }
}

type Result = { set: PositionSet | null; issue: string }
export function ownHistory(
  stock: Listing,
  bars: readonly Bar[],
  sessions: readonly Session[],
  oldest: number,
  n: 60 | 250,
  nonBars: readonly NonBarPrice[] = [],
): Result {
  const quote = stock.quote
  const fail = (issue: string) => ({ set: null, issue })
  if (!quote?.volume || stock.archived) return fail('기준일 거래가 없어요.')
  const read = calendarIndex(bars, sessions)
  const last = read(quote.time)?.bar
  if (!last) return fail('기준일의 KRX 거래 일봉을 확인할 수 없어요.')
  if (
    last.close !== quote.price ||
    last.volume !== quote.volume ||
    last.amount !== quote.amount ||
    last.shares !== quote.shares ||
    (last.cap != null && last.cap / 1e8 !== quote.capitalization) ||
    (last.reference != null && last.reference !== quote.previous)
  )
    return fail('기준일의 종목 목록과 KRX 일봉이 달라요. 새로고침 후 다시 확인하세요.')
  const days: CalendarDay[] = []
  let issue = ''
  // 첫 관측일의 60일 등락률에 쓸 과거 기록까지 확보한다. 거래 정지일도 시장의 하루다.
  for (let t = quote.time; t >= oldest && days.length < n + 60; t -= dayMs) {
    const point = read(t)
    if (!point) continue
    if (point.unchecked) {
      issue = day(t) + ' 거래 여부를 확인할 수 없어 그 이후의 기록만 반영해요.'
      break
    }
    days.push(point)
  }
  if (!days.length) return fail('기준일의 거래 기록이 없어요.')
  days.reverse()
  const offset = Math.max(0, days.length - n)
  const middle = new Map(nonBars.map((p) => [p.time, p]))
  if (days.some((d) => d.bar && middle.has(d.time)))
    return fail('일봉과 미거래일 기록이 겹쳐요. 새로고침 후 다시 확인하세요.')
  const readings = days.slice(offset).map((_, i) => rates(stock, days, i + offset, middle))
  const selected = readings.at(-1)!
  return {
    set: {
      scope: '이 종목의 과거',
      label:
        day(readings[0]!.time) + ' – ' + day(selected.time) + ' · ' + readings.length + '거래일',
      readings,
      selected,
    },
    issue,
  }
}
