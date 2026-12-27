import { useMemo } from 'react'
import { Button } from '@/ui'
import { compactWon, number, percent, tone } from './format.ts'
import { BreadthStrip } from './MarketSummary.tsx'
import type { Listing } from './catalog.ts'
import { sizeSummary, type CapGroup } from './size.ts'

const ratio = (n: number) => (Number.isFinite(n) ? n.toFixed(1) + '%' : '—')

export function SizeSummary({
  stocks,
  selected,
  select,
}: {
  stocks: readonly Listing[]
  selected: CapGroup | null
  select: (value: CapGroup | null) => void
}) {
  const groups = useMemo(() => sizeSummary(stocks), [stocks])
  return (
    <section className="size-summary" aria-label="시가총액별 시장 비교">
      <div className="size-columns" aria-hidden="true">
        <span>시가총액</span>
        <span>거래 종목</span>
        <span>상승 비율</span>
        <span>등락률 중앙값</span>
        <span>거래대금</span>
        <span>대금 비중</span>
      </div>
      {groups.map(({ group, summary: s, amountShare, count }) => (
        <Button
          key={group}
          className="size-columns"
          disabled={!count}
          aria-pressed={selected === group}
          aria-label={
            group +
            ' · ' +
            number(count) +
            '종목 · 상승 비율 ' +
            ratio(s.advance) +
            ' · 등락률 중앙값 ' +
            percent(s.median) +
            ' · 거래대금 ' +
            compactWon(s.amount) +
            ' · 비중 ' +
            ratio(amountShare)
          }
          onClick={() => select(selected === group ? null : group)}
        >
          <b>{group}</b>
          <span>
            {number(count)}
            <small>개</small>
          </span>
          <span
            className="size-advance"
            title={
              '상승 ' + number(s.up) + ' · 보합 ' + number(s.flat) + ' · 하락 ' + number(s.down)
            }
          >
            <BreadthStrip summary={s} />
            <b>{ratio(s.advance)}</b>
          </span>
          <b className={tone(s.median)}>{percent(s.median)}</b>
          <span>{compactWon(s.amount)}</span>
          <span className="size-amount">
            {Number.isFinite(amountShare) && <i style={{ width: amountShare + '%' }} />}
            <b>{ratio(amountShare)}</b>
          </span>
        </Button>
      ))}
      <small>
        구간을 누르면 해당 종목만 보여요. 구간은 하한을 포함하고 상한은 제외해요. 대금 비중은 선택한
        시장의 거래대금 합계 대비예요.
      </small>
    </section>
  )
}
