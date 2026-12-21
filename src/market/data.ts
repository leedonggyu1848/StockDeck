import type { FlowHistory } from './api.ts'
import { api, message, type Annual, type Bounds, type Cached, type Profile } from './api.ts'
import type { Listing } from './catalog.ts'
import { getBars as sampleBars } from './mock.ts'
import { aggregate, dayMs, isIntraday, tradingDay, type Bar, type Interval } from './series.ts'

type Load<T> = { data?: T; error?: string; loading: boolean; progress?: string; version: number }

// 같은 종목을 바라보는 여러 창의 요청과 결과를 공유한다.
export function resource<T>(request: (progress: (label: string) => void) => Promise<T>) {
  let state: Load<T> = { loading: false, version: 0 }
  const listeners = new Set<() => void>()
  function change(next: Load<T>) {
    state = next
    for (const fn of listeners) fn()
  }
  function refresh() {
    if (state.loading) return
    const watched = listeners.size > 0
    const version = state.version + 1
    change({ data: state.data, loading: true, version })
    request((progress) => {
      if (watched && !listeners.size) throw Error('조회가 중단됐어요.')
      change({ ...state, progress })
    }).then(
      (data) => change({ data, loading: false, version }),
      (error) => change({ data: state.data, error: message(error), loading: false, version }),
    )
  }
  return {
    read: () => state,
    load: () => {
      if (state.data === undefined) refresh()
    },
    refresh,
    active: () => listeners.size > 0,
    subscribe: (notify: () => void) => {
      listeners.add(notify)
      return () => {
        listeners.delete(notify)
      }
    },
  }
}
export type Resource<T> = ReturnType<typeof resource<T>>

let period: Bounds
export let hasToss = false
export function setPeriod(bounds: Bounds, toss = false) {
  period = bounds
  hasToss = toss
}
export function currentPeriod() {
  return period
}

export const firstMinuteDay = Date.UTC(2022, 10, 23)
export const today = tradingDay(Date.now())
export const recentMinutes = { oldest: today - 6 * dayMs, latest: today }
export function seriesPeriod(interval: Interval, adjusted: boolean, selected?: Bounds) {
  if (isIntraday(interval)) return selected ?? recentMinutes
  return adjusted ? { oldest: period.oldest, latest: today } : period
}

export function sourceLabel(interval: Interval, adjusted: boolean) {
  if (!isIntraday(interval) && !adjusted) return 'KRX 원주가'
  return '토스 통합 · ' + (adjusted ? '수정주가' : '원주가')
}

function stockResources(code: string) {
  const path = 'stocks/' + code + '/'
  return {
    candles: resource(async () => {
      const { oldest, latest } = currentPeriod()
      const bars = await api<Bar[]>(path + 'candles?oldest=' + oldest + '&latest=' + latest)
      const daily = bars.map((b) => ({ ...b, endTime: b.time }))
      return new Map<Interval, readonly Bar[]>([
        ['일', daily],
        ['주', aggregate(daily, '주')],
        ['월', aggregate(daily, '월')],
      ])
    }),
    flows: resource(() => fetchFlows(code, flowStart())),
    profile: resource(() => api<Cached<Profile>>(path + 'company')),
    financials: resource(() => api<Cached<Annual[]>>(path + 'financials')),
  }
}

const byCode = new Map<string, ReturnType<typeof stockResources>>()
export function resources(code: string) {
  let found = byCode.get(code)
  if (!found) {
    found = stockResources(code)
    byCode.set(code, found)
  }
  return found
}

function flowStart() {
  return Math.min(period.oldest, today - 45 * dayMs)
}
function fetchFlows(code: string, oldest: number) {
  return api<FlowHistory>('stocks/' + code + '/flows?oldest=' + oldest + '&latest=' + today)
}
const earlierFlows = new Map<string, Resource<FlowHistory>>()
export function flowSource(code: string, from?: number) {
  if (!hasToss || !from || from >= flowStart()) return resources(code).flows
  const key = code + '.' + from
  const current = earlierFlows.get(key)
  if (current) return current
  const source = resource(() => fetchFlows(code, from))
  earlierFlows.set(key, source)
  return source
}

type Series = Map<Interval, readonly Bar[]>
const seriesCache = new Map<string, Resource<Series>>()

// 분봉은 긴 구간도 일주일씩 나눠 받아 지나간 페이지를 SQLite에서 재사용한다.
// 같은 종목·같은 기준의 네 주기는 한 번 받은 1분봉을 공유한다.
export function priceSource(
  code: string,
  interval: Interval,
  adjusted: boolean,
  selected?: Bounds,
): Resource<Series> {
  const index = code === 'KOSPI' || code === 'KOSDAQ'
  const minute = isIntraday(interval)
  if (!index && !minute && !adjusted) return resources(code).candles
  const { oldest, latest } = seriesPeriod(interval, adjusted, selected)
  const key = [code, minute, !index && adjusted, oldest, latest].join('.')
  const found = seriesCache.get(key)
  if (found) return found
  for (const [id, item] of seriesCache) {
    if (seriesCache.size < 20) break
    if (!item.active() && !item.read().loading) seriesCache.delete(id)
  }
  const source = resource<Series>(async (progress) => {
    const raw: Bar[] = []
    const days = minute ? 7 : 3660
    const count = Math.ceil(((latest - oldest) / dayMs + 1) / days)
    for (let i = 0; i < count; i++) {
      const first = oldest + i * days * dayMs
      const last = Math.min(latest, first + (days - 1) * dayMs)
      progress(count > 1 ? i + 1 + ' / ' + count + ' 구간' : '')
      const params = new URLSearchParams({
        minute: String(minute),
        adjusted: String(adjusted && !index),
        oldest: String(first),
        latest: String(last),
      })
      const page = await api<Bar[]>('series/' + code + '?' + params)
      for (const bar of page) raw.push({ ...bar, endTime: bar.time })
    }
    const data: Series = new Map()
    if (minute) {
      data.set('1분', raw)
      for (const unit of ['5분', '15분', '1시간'] as const) data.set(unit, aggregate(raw, unit))
    } else {
      data.set('일', raw)
      data.set('주', aggregate(raw, '주'))
      data.set('월', aggregate(raw, '월'))
    }
    return data
  })
  seriesCache.set(key, source)
  return source
}

const empty: readonly Bar[] = []
export function getBars(stock: Listing, interval: Interval = '일'): readonly Bar[] {
  if (!stock.quote) return sampleBars(stock, interval)
  return resources(stock.code).candles.read().data?.get(interval) ?? empty
}

export const benchmarks = resource(() => {
  const { oldest, latest } = currentPeriod()
  return api<Record<string, Array<Pick<Bar, 'time' | 'close'>>>>(
    'benchmarks?oldest=' + oldest + '&latest=' + latest,
  )
})
