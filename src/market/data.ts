import type { FlowHistory, InvestorRankings, StockInfo } from './api.ts'
import {
  api,
  message,
  type Annual,
  type Bounds,
  type Cached,
  type Profile,
  type Filing,
  type Quarter,
  type Trading,
  type Calendar,
  type MarketDay,
  type StockWarning,
  type PriceLimits,
} from './api.ts'
import type { Listing } from './catalog.ts'
import { getBars as sampleBars } from './mock.ts'
import {
  aggregate,
  dayMs,
  isIntraday,
  minuteMs,
  tradingDay,
  pricing,
  usesToss,
  type Pricing,
  type Bar,
  type Interval,
} from './series.ts'

type Load<T> = { data?: T; error?: string; loading: boolean; progress?: string; version: number }

// 같은 종목을 바라보는 여러 창의 요청과 결과를 공유한다.
export function resource<T>(
  request: (progress: (label: string) => void, previous?: T) => Promise<T>,
) {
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
    }, state.data).then(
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
// 연결 상태는 종목 목록을 받은 뒤에 결정된다. 예시 시세도 수정주가가 기본이다.
export function defaultAdjusted(stock: Listing) {
  return !stock.quote || hasToss
}
export function currentPeriod() {
  return period
}

export const firstMinuteDay = Date.UTC(2022, 10, 23)
export const today = tradingDay(Date.now())
export const recentMinutes = { oldest: today - 6 * dayMs, latest: today }
export function seriesPeriod(interval: Interval, choice: boolean | Pricing, selected?: Bounds) {
  if (isIntraday(interval)) return selected ?? recentMinutes
  // 통합 일봉은 KRX 저장 기간과 독립적으로 서버가 허용하는 첫날부터 조회한다.
  return usesToss(interval, choice) ? { oldest: 0, latest: today } : period
}

export function sourceLabel(interval: Interval, choice: boolean | Pricing) {
  const { adjusted } = pricing(choice)
  if (!usesToss(interval, choice)) return 'KRX 원주가'
  return '토스 통합 · ' + (adjusted ? '수정주가' : '원주가')
}

export function hasMoreFilings(profile?: Profile) {
  if (!profile) return false
  return profile.filingCount == null
    ? profile.filings.length >= 100
    : profile.filingCount > profile.filings.length
}

function stockResources(code: string) {
  const path = 'stocks/' + code + '/'
  const archives = new Map<number, Resource<Cached<Filing[]>>>()
  return {
    archives,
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
    capitalRanks: resource(() => api<[number, number][]>(path + 'capital-ranks')),
    info: resource(() => api<StockInfo>(path + 'info')),
    limits: resource(() => api<PriceLimits>(path + 'limits')),
    warnings: resource(async () => ({
      items: await api<StockWarning[]>(path + 'warnings'),
      checked: new Date().toISOString(),
    })),
    flows: resource(() => fetchFlows(code, flowStart())),
    recentFlows: resource(() => fetchFlows(code, today - 45 * dayMs)),
    profile: resource(() => api<Cached<Profile>>(path + 'company')),
    filings: resource(() => api<Cached<Filing[]>>(path + 'filings')),
    archive(year: number) {
      let value = archives.get(year)
      if (!value) {
        value = resource(() => api<Cached<Filing[]>>(path + 'filings?year=' + year))
        archives.set(year, value)
      }
      return value
    },
    financials: resource(() => api<Cached<Annual[]>>(path + 'financials')),
    quarters: resource(() => api<Cached<Quarter[]>>(path + 'quarters')),
  }
}

const byCode = new Map<string, ReturnType<typeof stockResources>>()
export function resources(code: string) {
  let found = byCode.get(code)
  if (!found) {
    if (byCode.size >= 64)
      for (const [id, entry] of byCode) {
        if (byCode.size < 64) break
        const sources = [...Object.values(entry), ...entry.archives.values()]
        if (sources.every((v) => !('active' in v) || (!v.active() && !v.read().loading)))
          byCode.delete(id)
      }
    found = stockResources(code)
    byCode.set(code, found)
  }
  return found
}

// 최근 1년은 공시 목록에서 받는다. 더 오래된 기간만 연도별로 선택해 조회한다.
export const recentFilingStart = today - 365 * dayMs
export type FilingArchive = { year: number; source: Resource<Cached<Filing[]>> }
export function filingArchives(code: string, first: number, last: number): FilingArchive[] {
  const from = tradingDay(first)
  const through = Math.min(tradingDay(last), recentFilingStart - dayMs)
  if (through < from) return []
  const start = Math.max(1999, new Date(from).getUTCFullYear())
  const end = new Date(through).getUTCFullYear()
  return Array.from({ length: end - start + 1 }, (_, i) => {
    const year = end - i
    return { year, source: resources(code).archive(year) }
  })
}

export const investorRankings = resource(() => api<InvestorRankings>('rankings/investors'))
const marketInvestors = (market: string) =>
  resource(() => api<Trading>('markets/' + market + '/investors'))
export const investorMarkets = {
  KOSPI: marketInvestors('KOSPI'),
  KOSDAQ: marketInvestors('KOSDAQ'),
}

function flowStart() {
  return Math.min(period.oldest, today - 45 * dayMs)
}
function fetchFlows(code: string, oldest: number, kinds = '') {
  return api<FlowHistory>(
    'stocks/' +
      code +
      '/flows?oldest=' +
      oldest +
      '&latest=' +
      today +
      (kinds ? '&kinds=' + kinds : ''),
  )
}
const earlierFlows = new Map<string, Resource<FlowHistory>>()
export function flowSource(code: string, from?: number, kinds = '') {
  if (!hasToss) return resources(code).flows
  const start = Math.min(flowStart(), from ?? Infinity)
  if (!kinds && start === flowStart()) return resources(code).flows
  const key = [code, start, kinds].join('.')
  const current = earlierFlows.get(key)
  if (current) return current
  for (const [id, item] of earlierFlows) {
    if (earlierFlows.size < 32) break
    if (!item.active() && !item.read().loading) earlierFlows.delete(id)
  }
  const source = resource(() => fetchFlows(code, start, kinds))
  earlierFlows.set(key, source)
  return source
}

type Series = Map<Interval, readonly Bar[]>
const seriesCache = new Map<string, Resource<Series>>()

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

function refreshSession(source: Resource<Series>): Resource<Series> {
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
