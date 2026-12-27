import { watchComparison, type Comparison } from './activity.ts'
import type { MarketContext } from './context.ts'
import type { Market } from './rankings.ts'
import { number, percent, tone } from './format.ts'
import { Button, IconButton } from '@/ui'
import { findListing, type Listing } from './catalog.ts'
import { useWatchlist, type Watchlist } from './useWatchlist.ts'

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

export function WatchSummary({
  rows,
  reference,
  market,
  history,
  sort,
}: {
  rows: readonly Listing[]
  reference: readonly Listing[]
  market: Market
  history?: MarketContext
  sort: Comparison
}) {
  if (!rows.length) return null
  const s = watchComparison(rows, reference, history, sort)
  return (
    <section className="watch-summary" aria-label="관심 종목과 시장 비교">
      <div>
        <b>관심 목록 · {s.period}</b>
        <div className="row wrap">
          <span className="up">상승 {number(s.up)}</span>
          <span>보합 {number(s.flat)}</span>
          <span className="down">하락 {number(s.down)}</span>
          {s.count < rows.length && <span>제외 {number(rows.length - s.count)}</span>}
        </div>
      </div>
      <div>
        <span>관심 {number(s.count)}종목 중앙값</span>
        <b className={tone(s.median)}>{percent(s.median)}</b>
      </div>
      <div>
        <span>
          {market} {number(s.total)}종목 중앙값
        </span>
        <b>{percent(s.baseline)}</b>
      </div>
      <div title="반올림 전 관심 종목 중앙값에서 시장 중앙값을 뺀 차이">
        <span>시장과 차이</span>
        <b className={tone(s.gap)}>{Number.isFinite(s.gap) ? percent(s.gap) + 'p' : '—'}</b>
      </div>
    </section>
  )
}
