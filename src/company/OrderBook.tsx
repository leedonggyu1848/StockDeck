import { Button, Table } from '@/ui'
import { useEffect } from 'react'
import { resources } from '../market/data.ts'
import { useResource } from '../market/useData.ts'
import { number, won } from '../market/format.ts'
import { quotedAt, useBook, type Level } from '../market/realtime.ts'

function volume(level: Level | undefined, side: 'ask' | 'bid', max: number) {
  if (!level) return <td>—</td>
  const size = Number(level.volume)
  return (
    <td className={side}>
      <i style={{ width: (size / max) * 100 + '%' }} />
      {number(size)}
    </td>
  )
}

function total(rows: Level[]) {
  return number(rows.reduce((sum, row) => sum + Number(row.volume), 0))
}

const warningNames: Record<string, string> = {
  LIQUIDATION_TRADING: '정리매매',
  OVERHEATED: '단기과열',
  INVESTMENT_WARNING: '투자경고',
  INVESTMENT_RISK: '투자위험',
  VI_STATIC_AND_DYNAMIC: '정적·동적 VI',
  VI_STATIC: '정적 VI',
  VI_DYNAMIC: '동적 VI',
  STOCK_WARRANTS: '신주인수권',
}

export function OrderBook({ code }: { code: string }) {
  const sources = resources(code)
  const limits = useResource(sources.limits, false)
  const warnings = useResource(sources.warnings, false)
  useEffect(() => {
    sources.limits.refresh()
    sources.warnings.refresh()
  }, [sources])
  const { data, state, error, retry } = useBook(code)
  const asks = data?.asks ?? []
  const bids = data?.bids ?? []
  const count = Math.max(asks.length, bids.length)
  const max = Math.max(1, ...[...asks, ...bids].map((r) => Number(r.volume)))
  return (
    <section>
      <h3>
        통합 호가{' '}
        <small>
          토스증권 · {data ? quotedAt(data.timestamp) : error ? '조회 실패' : '조회 중…'}
        </small>
      </h3>
      <div className="book-status row">
        <small>
          {state === 'ready'
            ? '실시간 구독 중 · 원, 주'
            : state === 'pending'
              ? '연결 중…'
              : '스트림 대기 · 15초 간격 조회'}
        </small>
        <Button
          className="push"
          onClick={() => {
            void retry()
            limits.retry()
            warnings.retry()
          }}
        >
          호가 새로고침
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
      {warnings.data?.items.map((w, i) => (
        <p className="warning-stock" key={i}>
          {w.exchange} {warningNames[w.warningType] ?? w.warningType}{' '}
          {w.startDate && ' · ' + w.startDate + '부터'} {w.endDate && ' ' + w.endDate + '까지'}
        </p>
      ))}
      {data &&
        (!count ? (
          <p>표시할 호가가 없어요.</p>
        ) : (
          <Table className="book-table">
            <thead>
              <tr>
                <th>매도 잔량</th>
                <th>매도 호가</th>
                <th>매수 호가</th>
                <th>매수 잔량</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: count }, (_, i) => {
                const ask = asks[i],
                  bid = bids[i]
                return (
                  <tr key={i}>
                    {volume(ask, 'ask', max)}
                    <td className="ask price">{ask ? number(Number(ask.price)) : '—'}</td>
                    <td className="bid price">{bid ? number(Number(bid.price)) : '—'}</td>
                    {volume(bid, 'bid', max)}
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr>
                <td>{total(asks)}</td>
                <th colSpan={2} scope="row">
                  표시 잔량 합계
                </th>
                <td>{total(bids)}</td>
              </tr>
            </tfoot>
          </Table>
        ))}
      {limits.data && (
        <div className="row book-limits">
          <span>
            상한가{' '}
            <b className="up">
              {limits.data.upperLimitPrice ? won(Number(limits.data.upperLimitPrice)) : '—'}
            </b>
          </span>
          <span>
            하한가{' '}
            <b className="down">
              {limits.data.lowerLimitPrice ? won(Number(limits.data.lowerLimitPrice)) : '—'}
            </b>
          </span>
          <small>{quotedAt(limits.data.timestamp)} 기준</small>
        </div>
      )}
      {limits.error && <small>가격 제한 조회 실패 · {limits.error}</small>}
      {warnings.error ? (
        <p role="alert">유의사항 조회 실패 · {warnings.error}</p>
      ) : (
        warnings.data && (
          <small>
            {quotedAt(warnings.data.checked)} 조회 · 활성 유의사항 {warnings.data.items.length}건
          </small>
        )
      )}
    </section>
  )
}
