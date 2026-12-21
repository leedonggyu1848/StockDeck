import { dayMs, minuteMs, type Bar, type Interval } from '../market/series.ts'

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
  const day = Math.floor(time / dayMs) * dayMs
  if (interval === '일') return nextWeekday(day + dayMs)
  const next = time + minuteMs * (interval === '1시간' ? 60 : interval === '15분' ? 15 : 5)
  return next < day + 390 * minuteMs ? next : nextWeekday(day + dayMs)
}
const clocks = new WeakMap<readonly Bar[], { interval: Interval; times: Stamp[] }>()
export function timeline(bars: readonly Bar[], interval: Interval): readonly Stamp[] {
  const previous = clocks.get(bars)
  if (previous?.interval === interval) return previous.times
  const times: Stamp[] = [...bars]
  let time = bars.at(-1)?.time
  if (time == null) return bars
  // 500봉을 표시하고 60% 여백을 둔 경우에도 드로잉을 이어갈 수 있다.
  for (let i = 0; i < 752; i++) {
    time = nextTime(time, interval)
    times.push({ time })
  }
  clocks.set(bars, { interval, times })
  return times
}
