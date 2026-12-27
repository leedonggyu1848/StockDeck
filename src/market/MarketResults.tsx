import { useState } from 'react'
import { Button, Checkbox, IconButton, Table } from '@/ui'
import { comparisonColors } from '../ui/tokens/chart.ts'
import type { Listing } from './catalog.ts'
import type { MarketContext } from './context.ts'
import { Star, type Watchlist } from './Watchlist.tsx'
import { eok, number, percent, tone, volume, won } from './format.ts'
import { live } from './mode.ts'
import { listedChange, rankValue, type Ranking } from './rankings.ts'
import { comparisons, activityMetrics, type Comparison } from './activity.ts'

const pickLimit = comparisonColors.length + 1
export const money = (value: number) =>
  Number.isFinite(value) ? (value < 1e8 ? won(value) : eok(value / 1e8) + '원') : '—'

export type OpenStock = (stock: Listing, kind: 'company' | 'chart', codes?: string[]) => void
export function Selection({
  picks,
  toggle,
  open,
}: {
  picks: Listing[]
  toggle: (stock: Listing) => void
  open: OpenStock
}) {
  return (
    <div className="board-picks row wrap">
      {picks.length === 0 && (
        <small>함께 볼 종목을 2~{pickLimit}개 고르세요. 첫 종목이 기준이 돼요.</small>
      )}
      {picks.map((stock, i) => (
        <Button
          icon="close"
          key={stock.code}
          size="sm"
          aria-label={stock.name + ' 비교에서 제외'}
          onClick={() => toggle(stock)}
        >
          {i === 0 && '기준 · '}
          {stock.name}
        </Button>
      ))}
      <Button
        variant="primary"
        className="push"
        disabled={picks.length < 2}
        onClick={() => {
          if (picks[0])
            open(
              picks[0],
              'chart',
              picks.slice(1).map((s) => s.code),
            )
        }}
      >
        비교 차트 열기 · {picks.length}/{pickLimit}
      </Button>
    </div>
  )
}

export function Results({
  rows,
  order,
  open,
  context,
  watch,
  picks,
  toggle,
}: {
  rows: Listing[]
  order: Ranking | Comparison
  open: OpenStock
  context?: MarketContext
  watch: Watchlist
  picks: Listing[] | null
  toggle: (stock: Listing) => void
}) {
  const [limit, setLimit] = useState(25)
  return (
    <div className="board-results">
      <Table variant="sticky" aria-label="조건에 맞는 종목">
        <thead>
          <tr>
            <th>종목</th>
            <th>종가</th>
            <th>등락률</th>
            {context ? (
              comparisons.map((k) => (
                <th key={k} className={k === order ? 'compare-key' : ''}>
                  {k.replace(' 등락률', '')}
                </th>
              ))
            ) : (
              <>
                {live && <th>거래대금</th>}
                <th>거래량</th>
                <th>시가총액</th>
              </>
            )}
            <th>열기</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, limit).map((stock) => {
            const rate = listedChange(stock)
            const values = context && activityMetrics(stock, context.activity[stock.code])
            const amount = rankValue(stock, '거래대금')
            const count = rankValue(stock, '거래량')
            return (
              <tr key={stock.code}>
                <td aria-label={stock.name}>
                  <div className="row">
                    {picks ? (
                      <Checkbox
                        aria-label={stock.name + ' 비교 선택'}
                        checked={picks.includes(stock)}
                        disabled={picks.length >= pickLimit && !picks.includes(stock)}
                        onChange={() => toggle(stock)}
                      />
                    ) : (
                      <Star watch={watch} stock={stock} />
                    )}
                    <Button title={stock.name + ' 회사정보'} onClick={() => open(stock, 'company')}>
                      <b>{stock.name}</b>
                      <small>
                        {stock.market} · {stock.code}
                      </small>
                    </Button>
                  </div>
                </td>
                <td>{won(stock.price)}</td>
                <td className={tone(rate)}>{percent(rate)}</td>
                {values ? (
                  comparisons.map((key) => {
                    const v = values[key]
                    const ratio = key.endsWith('배수')
                    return (
                      <td key={key} className={ratio ? (v >= 2 ? 'strong-ratio' : '') : tone(v)}>
                        {ratio ? (Number.isFinite(v) ? v.toFixed(2) + '배' : '—') : percent(v)}
                      </td>
                    )
                  })
                ) : (
                  <>
                    {live && <td title={won(amount)}>{money(amount)}</td>}
                    <td title={number(count) + '주'}>{volume(count)}주</td>
                    <td>{eok(stock.capitalization)}원</td>
                  </>
                )}
                <td>
                  <IconButton
                    label={stock.name + ' 차트 열기'}
                    icon="chart"
                    onClick={() => open(stock, 'chart')}
                  />
                </td>
              </tr>
            )
          })}
        </tbody>
      </Table>
      {!rows.length && <p className="empty-message">조건에 맞는 종목이 없어요.</p>}
      {limit < rows.length && (
        <Button className="board-more" onClick={() => setLimit(limit + 50)}>
          {order} 순으로 더 보기 · {number(rows.length - limit)}개 남음
        </Button>
      )}
    </div>
  )
}
