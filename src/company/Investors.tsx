import { useState } from 'react'
import { resources } from '../market/data.ts'
import { useResource } from '../market/useData.ts'
import type { Listing } from '../market/catalog.ts'
import type { StockFlow } from '../market/api.ts'
import { day, number, signed, tone, eok } from '../market/format.ts'

const investors = [
  ['foreign', '외국인'],
  ['institute', '기관'],
  ['retail', '개인'],
] as const
const institutions = [
  ['pension', '연기금'],
  ['fund', '투신'],
  ['other', '기타 기관'],
] as const
const latest = [
  ['foreignRate', '외국인 보유율', '%'],
  ['program', '프로그램 순매수', '순매수'],
  ['shortVolume', '공매도 거래량', '주'],
  ['shortRatio', '공매도 비중', '%'],
  ['credit', '신용융자 잔고', '주'],
  ['creditRate', '신용잔고율', '%'],
  ['loan', '대차잔고', '원'],
] as const

function reading(value: number, unit: string) {
  switch (unit) {
    case '%':
      return Number(value.toFixed(3)) + '%'
    case '원':
      return eok(value) + '원'
    case '순매수':
      return signed(value) + '주'
    default:
      return number(value) + unit
  }
}

function Recent({ rows }: { rows: StockFlow[] }) {
  return (
    <section>
      <h3>
        최근 수급 지표 <small>항목별 최종 기준일</small>
      </h3>
      <dl className="trend-details">
        {latest.map(([key, title, unit]) => {
          const row = rows.findLast((r) => r[key] != null)
          const value = row?.[key]
          return (
            <div key={key}>
              <dt>{title}</dt>
              <dd>
                {row && <small>{day(row.time).slice(5)}</small>}{' '}
                <b className={key === 'program' && value != null ? tone(value) : ''}>
                  {value == null ? '—' : reading(value, unit)}
                </b>
              </dd>
            </div>
          )
        })}
      </dl>
    </section>
  )
}

export function Investors({ stock }: { stock: Listing }) {
  const [period, choose] = useState(5)
  const [detail, show] = useState(false)
  const { loading, data, error, retry } = useResource(resources(stock.code).flows, true)
  const keys = detail ? institutions : investors
  const rows =
    data?.records.filter((row) => investors.some(([key]) => row[key] != null)).slice(-period) ?? []
  const warning = error || data?.warnings.join(' · ')
  return (
    <div className="company-overview stock-trends">
      {loading && <p role="status">토스증권에서 수급을 조회하고 있어요…</p>}
      {warning && (
        <p role="alert">
          {warning} <button onClick={retry}>다시 시도</button>
        </p>
      )}
      {data && (
        <>
          <section>
            <h3>
              종목별 순매수 <small>토스증권 · 단위 주</small>
            </h3>
            <div className="row period-switch">
              {[5, 10, 20].map((n) => (
                <button key={n} aria-pressed={n === period} onClick={() => choose(n)}>
                  {n}일
                </button>
              ))}
              <button className="push" aria-pressed={detail} onClick={() => show(!detail)}>
                기관 상세
              </button>
            </div>
            {rows.length ? (
              <>
                <div className="flow-cards">
                  {keys.map(([key, label]) => {
                    const total = rows.every((row) => row[key] != null)
                      ? rows.reduce((sum, row) => sum + (row[key] ?? 0), 0)
                      : null
                    return (
                      <div key={key}>
                        <span>{label}</span>
                        <strong className={total == null ? '' : tone(total)}>
                          {total === null ? '—' : signed(total)}
                        </strong>
                      </div>
                    )
                  })}
                </div>
                <table>
                  <thead>
                    <tr>
                      <th>거래일</th>
                      {keys.map(([key, label]) => (
                        <th key={key}>{label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.toReversed().map((row) => (
                      <tr key={row.time}>
                        <td>{day(row.time).slice(5)}</td>
                        {keys.map(([key]) => {
                          const value = row[key]
                          return (
                            <td key={key} className={value == null ? '' : tone(value)}>
                              {value == null ? '—' : signed(value)}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            ) : (
              <p>투자자별 거래 자료가 없어요.</p>
            )}
          </section>
          <Recent rows={data.records} />
          <small>
            투자자별 순매수는 KRX·NXT 통합, 프로그램은 KRX 기준이에요. 장중 잠정치는 바뀔 수 있어요.
            아직 발표되지 않은 수치와 그 합계는 —로 표시해요.
          </small>
          <button className="refresh-trends" disabled={loading} onClick={retry}>
            수급 다시 조회
          </button>
        </>
      )}
    </div>
  )
}
