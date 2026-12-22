import { api, type Calendar, type MarketDay } from './api.ts'
import { today } from './connectionState.ts'
import { resource, type Resource } from './resource.ts'
import { minuteMs, tradingDay } from './series.ts'

export const calendar = resource(() => api<Calendar>('calendar'))

const refreshDelay = 5000

// 지금까지 받아야 하는 마지막 갱신 시각. 거래가 끝난 후에도 놓친 마감 봉을 확인한다.
export function sessionRefreshTime(time: number, schedule?: MarketDay) {
  const date = tradingDay(time)
  const minute = Math.floor((time - refreshDelay) / minuteMs) * minuteMs
  const due = (start: number, end: number) =>
    minute < start ? 0 : Math.min(minute, end + minuteMs) + refreshDelay

  if (schedule && Date.parse(schedule.date) === date) {
    if (!schedule.integrated) return 0
    return Math.max(
      0,
      ...Object.values(schedule.integrated).map((s) =>
        s ? due(Date.parse(s.startTime), Date.parse(s.endTime)) : 0,
      ),
    )
  }
  // 거래 일정이 아직 없을 때는 한국 시간 평일 08:00~20:00을 사용한다.
  const weekday = new Date(date).getUTCDay()
  return weekday === 0 || weekday === 6 ? 0 : due(date - 60 * minuteMs, date + 11 * 60 * minuteMs)
}

export function refreshSession<T>(source: Resource<T>): Resource<T> {
  let timer: number | undefined
  let checked = 0
  function catchUp() {
    const now = Date.now()
    if (
      !source.active() ||
      tradingDay(now) !== today ||
      document.hidden ||
      document.querySelector('dialog[open]') ||
      source.read().loading
    )
      return
    if (checked < sessionRefreshTime(now, calendar.read().data?.today)) {
      checked = now
      source.refresh()
    }
  }
  function schedule() {
    const wait = minuteMs - ((Date.now() - refreshDelay) % minuteMs)
    timer = window.setTimeout(() => {
      if (tradingDay(Date.now()) !== today) return
      catchUp()
      schedule()
    }, wait)
  }
  return {
    ...source,
    subscribe(fn) {
      if (!source.active()) {
        if (checked) queueMicrotask(catchUp)
        else checked = Date.now()
        document.addEventListener('visibilitychange', catchUp)
        schedule()
      }
      const stop = source.subscribe(fn)
      return () => {
        stop()
        if (!source.active()) {
          clearTimeout(timer)
          document.removeEventListener('visibilitychange', catchUp)
        }
      }
    },
  }
}
