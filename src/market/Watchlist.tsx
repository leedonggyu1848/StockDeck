import { useMemo } from 'react'
import { Button, IconButton, useLocal } from '@/ui'
import { findListing, type Listing } from './catalog.ts'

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

export function Star({ watch, stock }: { watch: Watchlist; stock: Listing }) {
  const active = watch.codes.has(stock.code)
  return (
    <IconButton
      icon="star"
      className="watch-star"
      label={stock.name + ' 관심 종목 ' + (active ? '해제' : '추가')}
      aria-pressed={active}
      onClick={() => watch.toggle(stock.code)}
    />
  )
}

export function StockStar({ stock }: { stock: Listing }) {
  const watch = useWatchlist()
  if (stock.archived) return null
  return (
    <>
      <Star watch={watch} stock={stock} />
      {watch.error && <small role="alert">관심 종목 저장 실패</small>}
    </>
  )
}

export function WatchNotice({ watch, source }: { watch: Watchlist; source: readonly Listing[] }) {
  const active = new Set(source.filter((s) => s.quote?.volume !== 0).map((s) => s.code))
  const hidden = [...watch.codes].filter((code) => !active.has(code))
  if (!watch.codes.size)
    return (
      <div className="watch-notice">
        시장 목록의 별표를 누르면 관심 종목을 이 브라우저에 저장해요.
      </div>
    )
  if (!hidden.length) return null
  return (
    <details className="watch-notice">
      <summary>기준일에 거래 기록이 없는 관심 종목 {hidden.length}개</summary>
      <div className="row wrap">
        {hidden.map((code) => (
          <Button
            key={code}
            icon="close"
            onClick={() => watch.toggle(code)}
            aria-label={code + ' 관심 종목 해제'}
          >
            {findListing(code)?.name ?? code} · {code}
          </Button>
        ))}
      </div>
    </details>
  )
}
