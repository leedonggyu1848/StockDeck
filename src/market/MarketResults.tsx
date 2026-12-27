import type { NumericRange } from './numericFilters.ts'
import { ComparisonSheet } from './ComparisonSheet.tsx'
import type { Resource } from './resource.ts'
import { useState } from 'react'
import { Button, Checkbox, IconButton, Table } from '@/ui'
import { comparisonColors } from '../ui/tokens/chart.ts'
import type { Listing } from './catalog.ts'
import type { MarketContext } from './context.ts'
import { Star } from './Watchlist.tsx'
import type { Watchlist } from './useWatchlist.ts'
import { compactWon, day, eok, number, percent, tone, volume, won } from './format.ts'
import { CsvButton } from './CsvButton.tsx'
import { marketCsv } from './export.ts'
import { live } from './mode.ts'
import { listedChange, rankValue, type Ranking } from './rankings.ts'
import { comparisons, activityMetrics, type Comparison } from './activity.ts'
import './marketCards.css'

export const pickLimit = comparisonColors.length + 1

export type OpenStock = (stock: Listing, kind: 'company' | 'chart', codes?: string[]) => void
export function Selection({
  picks,
  toggle,
  open,
  source,
}: {
  source: Resource<MarketContext>
  picks: Listing[]
  toggle: (stock: Listing) => void
  open: OpenStock
}) {
  const [sheet, setSheet] = useState(false)
  const chart = (
    <Button
      variant="primary"
      className={live ? undefined : 'push'}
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
  )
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
      {live && (
        <Button
          className="push"
          variant="secondary"
          disabled={picks.length < 2}
          onClick={() => setSheet(true)}
        >
          비교표 보기
        </Button>
      )}
      {chart}
      {sheet && (
        <ComparisonSheet stocks={picks} source={source} close={() => setSheet(false)}>
          {chart}
        </ComparisonSheet>
      )}
    </div>
  )
}

export function ComparisonNotes({
  history,
  sort,
  rows,
  compact,
}: {
  history: MarketContext
  sort: Comparison
  rows: Listing[]
  compact: boolean
}) {
  const available = rows.filter((s) =>
    Number.isFinite(activityMetrics(s, history.activity[s.code])[sort]),
  ).length
  const note = (
    <div className="board-definitions">
      {([5, 20, 60] as const)
        .map((n) => (history.days[n] ? n + '일 전 ' + day(history.days[n]) : n + '일 자료 부족'))
        .join(' · ')}
      {rows.length > 0 && (
        <>
          {' '}
          · {sort} 계산 가능 {number(available)}/{number(rows.length)}종목
        </>
      )}
      <br />
      기간 등락률은 매일의 종가와 등락 기준가로 계산한 누적 변동이에요. 배수는 직전 20거래일 평균
      대비예요.
      <details>
        <summary>기준가 변경과 비교 조건 읽기</summary>
        기준가 변경은 전일 종가와 다음 거래일의 등락 계산 기준가가 달랐던 종목이에요. 최근 60거래일
        안에 마지막으로 달라진 날을 표시해요. 분할·병합 등으로 가격 단위가 달라질 수 있어 기준가
        변경이 포함된 20일 구간은 거래량 배수와 고가·저가 돌파 비교에서 제외해요. 돌파는 기준일
        종가와 직전 20거래일 고가·저가를 비교해요. 누적 등락률은 현금배당을 포함하지 않으며, 자료가
        부족하면 —로 표시해요.
      </details>
    </div>
  )
  if (!compact) return note
  return (
    <details className="board-definitions">
      <summary>
        {sort} 계산 가능 {number(available)}/{number(rows.length)}종목 · 비교 날짜와 계산 방법
      </summary>
      {note}
    </details>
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
    <div className="board-results" data-columns={context ? 5 : live ? 3 : 2}>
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
            const activity = context?.activity[stock.code]
            const values = context && activityMetrics(stock, activity)
            const changed = activity?.rebase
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
                      {changed && (
                        <small
                          className="changed-basis"
                          title={won(changed.previous) + ' → ' + won(changed.base)}
                        >
                          기준가 변경 · {day(changed.time).slice(5)}
                        </small>
                      )}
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
                      <td
                        key={key}
                        data-label={key}
                        data-ordered={key === order}
                        className={ratio ? (v >= 2 ? 'strong-ratio' : '') : tone(v)}
                      >
                        {ratio ? (Number.isFinite(v) ? v.toFixed(2) + '배' : '—') : percent(v)}
                      </td>
                    )
                  })
                ) : (
                  <>
                    {live && (
                      <td
                        data-label="거래대금"
                        data-ordered={order === '거래대금'}
                        title={won(amount)}
                      >
                        {compactWon(amount)}
                      </td>
                    )}
                    <td
                      data-label="거래량"
                      data-ordered={order === '거래량'}
                      title={number(count) + '주'}
                    >
                      {volume(count)}주
                    </td>
                    <td data-label="시가총액" data-ordered={order === '시가총액'}>
                      {eok(stock.capitalization)}원
                    </td>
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

export function ExportList({
  rows,
  time,
  past,
  context,
  ranges,
}: {
  ranges: NumericRange[]
  rows: Listing[]
  time: number
  past: boolean
  context?: MarketContext
}) {
  const kind = context ? '기간비교' : '당일시세'
  return (
    <CsvButton
      label="시장 목록"
      title={'검색·필터 결과 전체 ' + number(rows.length) + '종목을 저장해요.'}
      disabled={!rows.length}
      filename={`StockDeck-${day(time)}-${kind}-${rows.length}종목.csv`}
      contents={() => marketCsv(rows, past, context, ranges)}
    />
  )
}
