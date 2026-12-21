import { benchmarks } from './data.ts'
import { findListing } from './catalog.ts'
import { useEffect, useSyncExternalStore, useMemo, useCallback } from 'react'
import { type Resource, resources } from './data.ts'
import { live } from './mode.ts'

function useResource<T>(source: Resource<T>, enabled: boolean) {
  const state = useSyncExternalStore(source.subscribe, source.read)
  useEffect(() => {
    if (enabled) source.load()
  }, [enabled, source])
  return { ...state, retry: source.load }
}

export function useStock(code: string, dart = true) {
  const data = resources(code)
  const candles = useResource(data.candles, live)
  const profile = useResource(data.profile, live && dart)
  const financials = useResource(data.financials, live && dart)
  return { candles, profile, financials }
}

export function usePrices(codes: readonly string[], market?: string) {
  const sources = useMemo(() => {
    if (!live) return []
    const all = new Set(codes)
    if (market && all.size === 0) all.add(market)
    return [
      ...new Set(
        [...all].map((code) => (findListing(code) ? resources(code).candles : benchmarks)),
      ),
    ]
  }, [codes, market])
  const subscribe = useCallback(
    (notify: () => void) => {
      const unsubscribe = sources.map((s) => s.subscribe(notify))
      return () => unsubscribe.forEach((fn) => fn())
    },
    [sources],
  )
  useEffect(() => {
    sources.forEach((s) => s.load())
  }, [sources])
  const version = useSyncExternalStore(subscribe, () =>
    sources.map((s) => (s.read().data ? '1' : s.read().error ? 'E' : '0')).join(''),
  )
  const failure = sources.find((s) => s.read().error)
  return {
    version,
    loading: version.includes('0'),
    error: failure?.read().error,
    retry: failure?.load,
  }
}
