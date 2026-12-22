import { api, type Bounds } from './api.ts'
import { seriesPeriod, today } from './connectionState.ts'
import { resource, type Resource } from './resource.ts'
import { resources } from './stockResources.ts'
import { refreshSession } from './session.ts'
import {
  aggregate,
  dayMs,
  isIntraday,
  tradingDay,
  pricing,
  usesToss,
  type Pricing,
  type Bar,
  type Interval,
} from './series.ts'

type Series = Map<Interval, readonly Bar[]>
const seriesCache = new Map<string, Resource<Series>>()

// Closed sessions keep their original objects. Only today's buckets need aggregation.
export function mergeMinutes(raw: Bar[], prior?: Series, latest = today): Series {
  const data: Series = new Map()
  function append(unit: Interval, tail: Bar[]) {
    const old = prior?.get(unit)
    if (!old) return tail
    let end = old.length
    while (end && tradingDay(old[end - 1]!.time) >= latest) end--
    if (
      old.length - end === tail.length &&
      tail.every((v, i) => {
        const b = old[end + i]!
        return (
          v.time === b.time &&
          v.endTime === b.endTime &&
          v.open === b.open &&
          v.close === b.close &&
          v.low === b.low &&
          v.high === b.high &&
          v.volume === b.volume
        )
      })
    )
      return old
    return old.slice(0, end).concat(tail)
  }
  const minutes = append('1분', raw)
  if (prior && minutes === prior.get('1분')) return prior
  data.set('1분', minutes)
  for (const unit of ['5분', '15분', '1시간'] as const)
    data.set(unit, append(unit, aggregate(raw, unit)))
  return data
}

function trimSeries() {
  let bars = 0
  const size = (entry: Resource<Series>) =>
    Array.from(entry.read().data?.values() ?? []).reduce((n, v) => n + v.length, 0)
  for (const item of seriesCache.values()) bars += size(item)
  for (const [id, item] of seriesCache) {
    if (seriesCache.size <= 20 && bars <= 1_000_000) break
    if (!item.active() && !item.read().loading) {
      bars -= size(item)
      seriesCache.delete(id)
    }
  }
}

// 같은 종목·같은 기준의 네 주기는 한 번 받은 1분봉을 공유한다.
export function priceSource(
  code: string,
  interval: Interval,
  choice: boolean | Pricing,
  selected?: Bounds,
): Resource<Series> {
  const index = code === 'KOSPI' || code === 'KOSDAQ'
  const minute = isIntraday(interval)
  const { adjusted } = pricing(choice)
  if (!index && !usesToss(interval, choice)) return resources(code).candles
  const { oldest, latest } = seriesPeriod(interval, choice, selected)
  const key = [code, minute, !index && adjusted, oldest, latest].join('.')
  const found = seriesCache.get(key)
  if (found) {
    seriesCache.delete(key)
    seriesCache.set(key, found)
    return found
  }
  const source = resource<Series>(async (progress, previous) => {
    const prior = latest === today ? previous?.get(minute ? '1분' : '일') : undefined
    const begin = prior ? latest : oldest
    const raw: Bar[] = minute ? [] : (prior?.filter((b) => tradingDay(b.time) < latest) ?? [])
    const days = minute ? 7 : 3660
    const count = Math.ceil(((latest - begin) / dayMs + 1) / days)
    for (let i = 0; i < count; i++) {
      const first = begin + i * days * dayMs
      const last = Math.min(latest, first + (days - 1) * dayMs)
      progress(count > 1 ? i + 1 + ' / ' + count + ' 구간' : '')
      const params = new URLSearchParams({
        minute: String(minute),
        adjusted: String(adjusted && !index),
        oldest: String(first),
        latest: String(last),
      })
      const path = 'series/' + code + '?'
      if (minute && i % 4 === 0 && i + 3 < count) {
        const batch = new URLSearchParams(params)
        batch.set('latest', String(Math.min(latest, first + 27 * dayMs)))
        batch.set('cached', 'true')
        const cached = await api<Bar[] | null>(path + batch)
        if (cached) {
          for (const bar of cached) raw.push({ ...bar, endTime: bar.time })
          i += 3
          continue
        }
      }
      const page = await api<Bar[]>(path + params)
      for (const bar of page) raw.push({ ...bar, endTime: bar.time })
    }
    if (minute) return mergeMinutes(raw, prior ? previous : undefined, latest)
    return new Map<Interval, readonly Bar[]>([
      ['일', raw],
      ['주', aggregate(raw, '주')],
      ['월', aggregate(raw, '월')],
    ])
  })
  const result = latest === today ? refreshSession(source) : source
  const managed = {
    ...result,
    subscribe(fn: () => void) {
      const stop = result.subscribe(fn)
      return () => {
        stop()
        queueMicrotask(trimSeries)
      }
    },
  }
  seriesCache.set(key, managed)
  return managed
}
