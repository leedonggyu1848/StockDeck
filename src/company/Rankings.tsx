import { Button, Table } from '@/ui'
import { useState } from 'react'
import type { InvestorRankings } from '../market/api.ts'
import { findListing, type Listing } from '../market/catalog.ts'
import { quotedAt } from '../market/realtime.ts'
import { amountInEok, investors } from './trading.ts'

type Props = { data: InvestorRankings; stock: Listing; openChart: (item: Listing) => void }

export function Rankings({ data, stock, openChart }: Props) {
  const [group, setGroup] = useState<keyof InvestorRankings>('foreigner')
  const [buy, setBuy] = useState(true)
  const ranking = data[group]
  const rows = buy ? ranking.netBuyRankings : ranking.netSellRankings
  const available = rows.flatMap((row) => {
    const listing = findListing(row.symbol)
    return listing && !listing.archived ? [{ row, listing }] : []
  })
  return (
    <>
      <section>
        <h3>
          {stock.name} 수급 순위 <small>토스증권 · 억 원</small>
        </h3>
        <div className="investor-table">
          <Table aria-label="현재 종목 투자자별 금액 순위">
            <thead>
              <tr>
                <th>투자자</th>
                <th>순위</th>
                <th>순매수액</th>
                <th>기준 시각</th>
              </tr>
            </thead>
            <tbody>
              {investors.map(([key, label]) => {
                const { netBuyRankings, netSellRankings, rankedAt } = data[key]
                const bought = netBuyRankings.find((r) => r.symbol === stock.code)
                const row = bought ?? netSellRankings.find((r) => r.symbol === stock.code)
                return (
                  <tr key={key}>
                    <th scope="row">{label}</th>
                    <td>{row ? (bought ? '순매수 ' : '순매도 ') + row.rank + '위' : '—'}</td>
                    <td className={!row ? '' : bought ? 'up' : 'down'}>
                      {row ? amountInEok(Number(row.amount) * (bought ? 1 : -1)) : '—'}
                    </td>
                    <td>
                      <small>{rankedAt ? quotedAt(rankedAt) : '미발표'}</small>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </Table>
        </div>
        <small>
          KRX·NXT 통합 금액 기준으로 순매수·순매도 각각 상위 100개까지 받아요. 순위에 없거나
          미발표인 값은 —로 표시해요. 장중 잠정치는 바뀔 수 있고 개인은 장 마감 전까지 전 거래일
          기준이에요.
        </small>
      </section>
      <section>
        <h3>
          국내 주식 순위 <small>{quotedAt(ranking.rankedAt)}</small>
        </h3>
        <div className="row wrap period-switch">
          {investors.map(([key, label]) => (
            <Button key={key} aria-pressed={key === group} onClick={() => setGroup(key)}>
              {label}
            </Button>
          ))}
          <Button className="push" aria-pressed={buy} onClick={() => setBuy(true)}>
            순매수
          </Button>
          <Button aria-pressed={!buy} onClick={() => setBuy(false)}>
            순매도
          </Button>
        </div>
        <small>
          ETF를 포함한 원래 순위 중 KRX 일봉을 저장한 종목만 보여요. 종목명을 누르면 차트가 열려요.
        </small>
        {available.length ? (
          <div className="investor-table">
            <Table aria-label="국내 주식 금액 순위" className="ranking-table">
              <thead>
                <tr>
                  <th>순위</th>
                  <th>종목명</th>
                  <th>{buy ? '순매수' : '순매도'}액 (억 원)</th>
                </tr>
              </thead>
              <tbody>
                {available.map(({ row, listing }) => (
                  <tr key={listing.code} aria-current={listing.code === stock.code}>
                    <th scope="row">{row.rank}</th>
                    <td>
                      <Button
                        onClick={() => openChart(listing)}
                        aria-label={listing.name + ' 차트 열기'}
                      >
                        {listing.name}
                      </Button>
                    </td>
                    <td className={buy ? 'up' : 'down'}>
                      {amountInEok(Number(row.amount), false)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        ) : (
          <p>표시할 순위가 없어요.</p>
        )}
      </section>
    </>
  )
}
