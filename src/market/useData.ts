import { useEffect, useSyncExternalStore } from 'react'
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
