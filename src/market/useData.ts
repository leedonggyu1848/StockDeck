import { useEffect, useSyncExternalStore, useMemo, useCallback } from 'react'
import { isSector, sectorLine } from './sectors.ts'
import { findListing, type Listing } from './catalog.ts'
import {
  benchmarks,
  filingArchives,
  hasToss,
  priceSource,
  type Resource,
  resources,
} from './data.ts'
import type { Bounds } from './api.ts'
import type { Interval, Pricing } from './series.ts'
import { live } from './mode.ts'

export function useResource<T>(source: Resource<T>, enabled: boolean) {
  const state = useSyncExternalStore(source.subscribe, source.read)
  useEffect(() => {
    if (enabled) source.load()
  }, [enabled, source])
  return { ...state, retry: source.refresh, load: source.load }
}

export function useStock(
  code: string,
  loadCandles = true,
  profileNeeded = true,
  financialsNeeded = true,
) {
  const data = resources(code)
  const candles = useResource(data.candles, live && loadCandles)
  const profile = useResource(data.profile, live && profileNeeded)
  const financials = useResource(data.financials, live && financialsNeeded)
  const quarters = useResource(data.quarters, false)
  const filings = useResource(data.filings, false)
  return { candles, profile, financials, quarters, filings }
}
export type StockData = ReturnType<typeof useStock>

export function useFilingArchives(stock: Listing, first?: number, through?: number) {
  const years = useMemo(
    () =>
      stock.quote && first != null && through != null
        ? filingArchives(stock.code, first, through)
        : [],
    [stock, first, through],
  )
  const sources = useMemo(() => years.map(({ source }) => source), [years])
  const version = useResourceVersion(sources)
  const archived = useMemo(
    () => sources.flatMap((source) => source.read().data?.data ?? []),
    // 접수번호 목록은 같은 출처의 응답 버전이 바뀔 때 다시 읽는다.
    // oxlint-disable-next-line react/exhaustive-deps
    [sources, version],
  )
  return { years, archived }
}

export function usePrices(
  codes: readonly string[],
  interval: Interval,
  { adjusted, unified }: Pricing,
  selected?: Bounds,
  market?: string,
) {
  const sources = useMemo(() => {
    if (!live) return []
    const all = new Set(codes)
    if (market && all.size === 0) all.add(market)
    return [
      ...new Set(
        [...all].map((code) =>
          isSector(code)
            ? sectorLine(code)
            : findListing(code) || hasToss
              ? priceSource(code, interval, { adjusted, unified }, selected)
              : benchmarks,
        ),
      ),
    ]
  }, [codes, interval, adjusted, unified, selected, market])
  useEffect(() => {
    sources.forEach((s) => s.load())
  }, [sources])
  const version = useResourceVersion(sources)
  const failure = sources.find((s) => s.read().error)
  return {
    version,
    loading: sources.some((s) => !s.read().data && !s.read().error),
    error: failure?.read().error,
    retry: failure?.refresh,
  }
}

// 여러 자료를 구독하되, 조회 시작 시점은 화면별로 결정한다.
export function useResourceVersion(sources: readonly Resource<unknown>[]) {
  const subscribe = useCallback(
    (notify: () => void) => {
      const unsubscribe = sources.map((s) => s.subscribe(notify))
      return () => unsubscribe.forEach((fn) => fn())
    },
    [sources],
  )
  return useSyncExternalStore(subscribe, () =>
    sources
      .map((s) => {
        const { version, loading, error } = s.read()
        return version + (loading ? 'pending' : error ? 'error' : 'done')
      })
      .join(','),
  )
}
