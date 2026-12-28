import { useMemo } from 'react'
import { useLocal } from '../ui/presets.tsx'

function decode(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  return [
    ...new Set(
      input.filter(
        (code): code is string => typeof code === 'string' && /^[0-9A-Z]{6}$/.test(code),
      ),
    ),
  ]
}
export function useWatchlist() {
  const { value, save, error } = useLocal('watchlist', decode)
  const codes = useMemo(() => new Set(value), [value])
  return {
    codes,
    error,
    toggle: (code: string) =>
      save(codes.has(code) ? value.filter((c) => c !== code) : [...value, code]),
  }
}
export type Watchlist = ReturnType<typeof useWatchlist>
