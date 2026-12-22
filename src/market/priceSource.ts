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

function dailySeries(raw: Bar[]): Series {
  return new Map<Interval, readonly Bar[]>([
    ['일', raw],
    ['주', aggregate(raw, '주')],
    ['월', aggregate(raw, '월')],
  ])
}

function previewStart(interval: Interval, latest: number) {
  if (interval === '월') {
    const d = new Date(latest)
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 119, 1)
  }
  return latest - (interval === '주' ? 1000 : 364) * dayMs
}

// 미리보기는 분석·비교용 data와 분리한다. 앞 이력과 합친 뒤 주·월 경계도 다시 집계한다.
async function dailyHistory(
  code: string,
  adjusted: boolean,
  interval: Interval,
  latest: number,
  progress: (label: string, preview?: Series) => void,
  prior?: Series,
) {
  async function page(oldest: number, through: number, history = false) {
    const query = new URLSearchParams({
      minute: 'false',
      adjusted: String(adjusted),
      oldest: String(oldest),
      latest: String(through),
    })
    if (history) query.set('history', 'true')
    const rows = await api<Bar[]>(
      'series/' + code + '?' + query,
      history ? { signal: AbortSignal.timeout(180_000) } : undefined,
    )
    return rows.map((bar) => ({ ...bar, endTime: bar.time }))
  }
  const previous = prior?.get('일')
  if (prior && previous) {
    const todayBars = await page(latest, latest)
    const last = previous.at(-1)
    const old = last && tradingDay(last.time) === latest ? last : undefined
    // 같은 일봉은 분석 창의 기준과 참조를 유지한다. 장전·휴장일의 빈 결과도 변경이 아니다.
    const next = todayBars[0]
    if (
      (!next && !old) ||
      (next &&
        old &&
        next.time === old.time &&
        next.open === old.open &&
        next.high === old.high &&
        next.low === old.low &&
        next.close === old.close &&
        next.volume === old.volume &&
        next.cap === old.cap &&
        next.amount === old.amount &&
        next.shares === old.shares)
    )
      return prior
    return dailySeries((old ? previous.slice(0, -1) : previous).concat(todayBars))
  }
  const first = Math.max(0, previewStart(interval, latest))
  const recent = await page(first, latest)
  const preview = dailySeries(recent)
  if (first === 0) return preview
  progress('과거 이력 불러오는 중…', preview)
  const older = await page(0, first - dayMs, true)
  return older.length ? dailySeries(older.concat(recent)) : preview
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
    const prior = latest === today ? previous : undefined
    if (!minute) return dailyHistory(code, adjusted && !index, interval, latest, progress, prior)
    const begin = prior ? latest : oldest
    const raw: Bar[] = []
    const days = 7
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
      if (i % 4 === 0 && i + 3 < count) {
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
    return mergeMinutes(raw, prior, latest)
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
