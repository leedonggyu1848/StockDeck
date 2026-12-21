import { number } from '../market/format.ts'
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

export function OrderBook({ code }: { code: string }) {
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
        <button className="push" onClick={retry}>
          호가 새로고침
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {data &&
        (!count ? (
          <p>표시할 호가가 없어요.</p>
        ) : (
          <table className="book-table">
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
          </table>
        ))}
    </section>
  )
}
