import type { Bounds, Filing } from '../market/api.ts'
import { calendarIndex, compoundChange, type CalendarDay } from '../market/dailyChange.ts'
import { day } from '../market/format.ts'
import { dayMs, referenceChanges, type Bar } from '../market/series.ts'
import type { Session } from '../market/sessions.ts'

export const afterBases = ['첫날 종가', '직전 종가'] as const
export type AfterBasis = (typeof afterBases)[number]
export const eventPeriods = ['직전 5일', '첫날', '1일 뒤', '5일 뒤', '20일 뒤'] as const
export type EventPeriod = (typeof eventPeriods)[number]
export type EventMetric = {
  label: EventPeriod
  rate: number | null
  issue: string
  from?: Bar
  through?: Bar
  rebased: ReturnType<typeof referenceChanges>
}
type WindowDay = { offset: number; point: CalendarDay }
export type FilingEvent = {
  time: number
  filings: Filing[]
  first?: CalendarDay
  metrics: EventMetric[]
  days: WindowDay[]
}

function metric(
  label: EventPeriod,
  calendar: CalendarDay[],
  start: number,
  end: number,
  issue: string,
): EventMetric {
  const empty = (message: string): EventMetric => ({
    label,
    rate: null,
    issue: message,
    rebased: [],
  })
  if (issue) return empty(issue)
  if (start < 0) return empty('이전 시세 부족')
  const days = calendar.slice(start, end + 1)
  const unchecked = days.find((d) => d.unchecked)
  if (unchecked) return empty(day(unchecked.time) + ' 거래일 미확인')
  const absent = days.find((d) => !d.bar)
  if (absent) return empty(day(absent.time) + ' 거래 일봉 없음')
  if (end >= calendar.length) return empty('이후 시세 부족')
  const rate = compoundChange(days.slice(1), 'reference')
  if (!Number.isFinite(rate)) return empty('등락 기준가 부족')
  const bars = days.map((d) => d.bar!)
  const from = bars[0]!,
    through = bars.at(-1)!
  return {
    label,
    rate,
    issue: '',
    from,
    through,
    rebased: referenceChanges(bars, from.time, through.time),
  }
}

// 접수일이 휴장일이면 그 뒤 첫 시장 거래일을 쓴다. 종목이 거래되지 않은 날을
// 건너뛰거나 미확인 평일 너머의 봉을 임의의 N번째 거래일로 표시하지 않는다.
export function filingEvents(
  filings: readonly Filing[],
  daily: readonly Bar[],
  records: readonly Session[],
  bounds: Bounds,
  basis: AfterBasis,
) {
  const read = calendarIndex(daily, records)
  const calendar: CalendarDay[] = []
  for (let time = bounds.oldest; time <= bounds.latest; time += dayMs) {
    const point = read(time)
    if (point) calendar.push(point)
  }
  const byDay = new Map<number, Filing[]>()
  for (const f of filings) {
    const list = byDay.get(f.time)
    if (list) list.push(f)
    else byDay.set(f.time, [f])
  }
  return [...byDay]
    .sort(([a], [b]) => b - a)
    .map(([time, items]): FilingEvent => {
      const anchor = calendar.findIndex((d) => d.time >= time)
      const issue =
        time < bounds.oldest
          ? '시세 기간 이전'
          : anchor < 0
            ? '접수 이후 시세 없음'
            : calendar[anchor]!.unchecked
              ? day(calendar[anchor]!.time) + ' 거래일 미확인'
              : ''
      const base = basis === '첫날 종가' ? anchor : anchor - 1
      const at = (label: EventPeriod, start: number, end: number) =>
        metric(label, calendar, start, end, issue)
      const days: WindowDay[] = []
      if (!issue) {
        for (let i = anchor - 1; i >= Math.max(0, anchor - 5); i--) {
          const point = calendar[i]!
          if (point.unchecked) break
          days.unshift({ offset: i - anchor, point })
        }
        for (let i = anchor; i <= Math.min(calendar.length - 1, anchor + 20); i++) {
          const point = calendar[i]!
          if (point.unchecked) break
          days.push({ offset: i - anchor, point })
        }
      }
      return {
        time,
        filings: items,
        first: issue ? undefined : calendar[anchor],
        days,
        metrics: [
          at('직전 5일', anchor - 6, anchor - 1),
          at('첫날', anchor - 1, anchor),
          at('1일 뒤', base, anchor + 1),
          at('5일 뒤', base, anchor + 5),
          at('20일 뒤', base, anchor + 20),
        ],
      }
    })
}
