import { useMemo } from 'react'
import { Button } from '@/ui'
import { listings } from './catalog.ts'
import { breadth } from './breadth.ts'
import { day, number } from './format.ts'
import { currentPeriod } from './connectionState.ts'
import type { Market } from './rankings.ts'

export function BreadthStrip({
  summary,
}: {
  summary: Pick<ReturnType<typeof breadth>, 'up' | 'flat' | 'down'>
}) {
  return (
    <span className="board-strip" aria-hidden="true">
      <i className="up" style={{ flex: summary.up }} />
      <i style={{ flex: summary.flat }} />
      <i className="down" style={{ flex: summary.down }} />
    </span>
  )
}

export function MarketSummary({ select }: { select: (market: Market) => void }) {
  const rows = useMemo(
    () =>
      (['KOSPI', 'KOSDAQ'] as const)
        .map((market) => ({
          market,
          summary: breadth(listings, market),
        }))
        .filter((r) => r.summary.count > 0),
    [],
  )
  const date = day(currentPeriod().latest)
  if (!rows.length) return null
  return (
    <div className="row top-markets" aria-label="시장별 상승 종목 비율" role="group">
      <div className="top-markets-date">
        <span>상승 종목 비율</span>
        <small>{date.slice(5)} KRX 종가</small>
      </div>
      {rows.map(({ market, summary: s }) => {
        const value = s.advance.toFixed(1) + '%'
        return (
          <Button
            key={market}
            aria-label={market + ' 상승 종목 비율 ' + value + ' · 시장 열기'}
            title={
              date +
              ' · ' +
              market +
              ' ' +
              number(s.count) +
              '종목 중 상승 ' +
              number(s.up) +
              ' · 보합 ' +
              number(s.flat) +
              ' · 하락 ' +
              number(s.down)
            }
            onClick={() => select(market)}
          >
            <span>{market}</span>
            <b>{value}</b>
            <BreadthStrip summary={s} />
          </Button>
        )
      })}
    </div>
  )
}
