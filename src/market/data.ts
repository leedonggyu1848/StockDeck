import { api, message, type Annual, type Bounds, type Cached, type Profile } from './api.ts'
import type { Listing } from './catalog.ts'
import { getBars as sampleBars } from './mock.ts'
import { aggregate, type Bar, type Interval } from './series.ts'

type Load<T> = { data?: T; error?: string; loading: boolean }

// 같은 종목을 바라보는 여러 창의 요청과 결과를 공유한다.
export function resource<T>(request: () => Promise<T>) {
  let state: Load<T> = { loading: false }
  const listeners = new Set<() => void>()
  function change(next: Load<T>) {
    state = next
    for (const fn of listeners) fn()
  }
  function load() {
    if (state.loading || state.data) return
    change({ loading: true })
    request().then(
      (data) => change({ data, loading: false }),
      (error) => change({ error: message(error), loading: false }),
    )
  }
  return {
    read: () => state,
    load,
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
export function setPeriod(bounds: Bounds) {
  period = bounds
}
export function currentPeriod() {
  return period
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
