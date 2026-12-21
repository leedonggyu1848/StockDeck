import { dayMs, minuteMs, tradingDay, type Bar, type Interval } from '../market/series.ts'
import { maxPadding } from './options.ts'

type Stamp = Pick<Bar, 'time'>

// 오른쪽 여백에는 시간 좌표만 만든다. 계산과 백테스트에는 원래 시세 배열만 넘긴다.
function nextWeekday(time: number) {
  const weekday = new Date(time).getUTCDay()
  return time + (weekday === 0 ? 1 : weekday === 6 ? 2 : 0) * dayMs
}
export function nextTime(time: number, interval: Interval) {
  const date = new Date(time)
  if (interval === '월')
    return nextWeekday(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1))
  if (interval === '주') return time + dayMs * (8 - (date.getUTCDay() || 7))
  const day = tradingDay(time)
  if (interval === '일') return nextWeekday(day + dayMs)
  const next = time + minuteMs * (interval === '1시간' ? 60 : parseInt(interval, 10))
  const extended = time >= day + 390 * minuteMs
  return next < day + (extended ? 660 : 390) * minuteMs ? next : nextWeekday(day + dayMs)
}
const clocks = new WeakMap<readonly Bar[], { interval: Interval; times: Stamp[] }>()
export function timeline(bars: readonly Bar[], interval: Interval): readonly Stamp[] {
  const previous = clocks.get(bars)
  if (previous?.interval === interval) return previous.times
  const times: Stamp[] = [...bars]
  let time = bars.at(-1)?.time
  if (time == null) return bars
  // 전체 이력을 최대 여백과 함께 표시할 때 오른쪽 경계까지 좌표를 확보한다.
  const lastIndex = Math.ceil(bars.length / (1 - maxPadding))
  while (times.length <= lastIndex) {
    time = nextTime(time, interval)
    times.push({ time })
  }
  clocks.set(bars, { interval, times })
  return times
}
