import {
  api,
  fetchCapitalRanks,
  type Bounds,
  type Annual,
  type Cached,
  type Filing,
  type PriceLimits,
  type Profile,
  type Quarter,
  type StockInfo,
  type StockWarning,
} from './api.ts'
import { today, currentPeriod } from './connectionState.ts'
import type { NonBarPrice } from './dailyChange.ts'
import { stockFlows } from './flows.ts'
import { resource, type Resource } from './resource.ts'
import { aggregate, dayMs, tradingDay, type Bar, type Interval } from './series.ts'
import type { Listing } from './catalog.ts'
import { getBars as sampleBars } from './mock.ts'

export function hasMoreFilings(profile?: Profile) {
  if (!profile) return false
  return profile.filingCount == null
    ? profile.filings.length >= 100
    : profile.filingCount > profile.filings.length
}

function rankCache(code: string) {
  const entries: { bounds: Bounds; source: Resource<[number, number][]> }[] = []
  return (bounds: Bounds) => {
    const { oldest, latest } = bounds
    for (const entry of entries) {
      const saved = entry.bounds
      const state = entry.source.read()
      if (
        saved.oldest <= oldest &&
        saved.latest >= latest &&
        !state.error &&
        (state.data || state.loading)
      )
        return entry.source
    }
    const exact = entries.find((e) => e.bounds.oldest === oldest && e.bounds.latest === latest)
    if (exact) return exact.source
    const source = resource(() => fetchCapitalRanks(code, bounds))
    entries.push({ bounds, source })
    return source
  }
}

function stockResources(code: string) {
  const path = 'stocks/' + code + '/'
  const archives = new Map<number, Resource<Cached<Filing[]>>>()
  const years = new Map<number, Resource<Cached<Annual[]>>>()
  return {
    archives,
    years,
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
    nonBarPrices: resource(() => {
      const { oldest, latest } = currentPeriod()
      return api<NonBarPrice[]>(path + 'non-bar-prices?oldest=' + oldest + '&latest=' + latest)
    }),
    capitalRanks: rankCache(code),
    info: resource(() => api<StockInfo>(path + 'info')),
    limits: resource(() => api<PriceLimits>(path + 'limits')),
    warnings: resource(async () => ({
      items: await api<StockWarning[]>(path + 'warnings'),
      checked: new Date().toISOString(),
    })),
    ...stockFlows(code),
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
    annual(year: number) {
      let value = years.get(year)
      if (!value) {
        value = resource(() => api<Cached<Annual[]>>(path + 'financials?year=' + year))
        years.set(year, value)
      }
      return value
    },
    financials: resource(() =>
      api<Cached<Annual[]>>(path + 'financials', { signal: AbortSignal.timeout(180_000) }),
    ),
    quarters: resource(() =>
      api<Cached<Quarter[]>>(path + 'quarters', { signal: AbortSignal.timeout(180_000) }),
    ),
  }
}

const byCode = new Map<string, ReturnType<typeof stockResources>>()
export function resources(code: string) {
  let found = byCode.get(code)
  if (!found) {
    if (byCode.size >= 64)
      for (const [id, entry] of byCode) {
        if (byCode.size < 64) break
        const sources = [
          ...Object.values(entry),
          ...entry.archives.values(),
          ...entry.years.values(),
        ]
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
