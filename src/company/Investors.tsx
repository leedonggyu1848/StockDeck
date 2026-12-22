import { Button, Table } from '@/ui'
import { useVisitState } from './visits.tsx'
import { Rankings } from './Rankings.tsx'
import { investors, amountInEok } from './trading.ts'
import { resources, investorMarkets, investorRankings } from '../market/data.ts'
import { useResource } from '../market/useData.ts'
import type { Listing } from '../market/catalog.ts'
import type { StockFlow, TradingDay, Trading, Deal } from '../market/api.ts'
import { quotedAt } from '../market/realtime.ts'
import { day, number, signed, tone, eok } from '../market/format.ts'

const institutions = [
  ['financialInvestment', '금융투자'],
  ['insurance', '보험'],
  ['trust', '투신'],
  ['privateEquityFund', '사모펀드'],
  ['bank', '은행'],
  ['otherFinancialInstitution', '기타금융'],
  ['pensionFund', '연기금'],
] as const
const categories = [...investors, ['otherCorporation', '기타법인']] as const
const latest = [
  ['foreignRate', '외국인 보유율', '%'],
  ['foreignQuantity', '외국인 보유 수량', '주'],
  ['program', '프로그램 순매수', '순매수'],
  ['shortVolume', '공매도 거래량', '주'],
  ['shortRatio', '공매도 거래량 비중', '%'],
  ['shortAmount', '공매도 거래대금', '원'],
  ['shortAmountRatio', '공매도 거래대금 비중', '%'],
  ['credit', '신용융자 잔고', '주'],
  ['creditRate', '신용잔고율', '%'],
  ['stockLoan', '신용대주 잔고', '주'],
  ['loanQuantity', '대차잔고 수량', '주'],
  ['loan', '대차잔고 금액', '원'],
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

function total(rows: TradingDay[], group: string, field: keyof Deal) {
  let sum = 0
  for (const row of rows) {
    const value = row.groups[group]?.[field]
    if (value == null) return null
    sum += value
  }
  return sum
}

function display(value: number | null | undefined, won: boolean, net = true) {
  if (value == null) return '—'
  if (won) return amountInEok(value, net)
  return net ? signed(value) : number(value)
}

function Summary({ trading }: { trading: Trading }) {
  const [period, setPeriod] = useVisitState('period', 5)
  const [detail, setDetail] = useVisitState('detail', false)
  const rows = trading.records.slice(-period)
  const won = trading.unit === 'KRW'
  const update = rows.at(-1)?.updatedAt
  if (!rows.length) return <p>투자자별 거래 자료가 없어요.</p>
  return (
    <section>
      <h3>
        {won ? '시장 순매수' : '종목별 순매수'}{' '}
        <small>토스증권 · 단위 {won ? '억 원' : '주'}</small>
      </h3>
      <div className="row period-switch">
        {[1, 5, 10, 20].map((n) => (
          <Button key={n} aria-pressed={n === period} onClick={() => setPeriod(n)}>
            {n}일
          </Button>
        ))}
        <Button className="push" aria-pressed={detail} onClick={() => setDetail(!detail)}>
          기관 상세
        </Button>
      </div>
      <div className="flow-cards">
        {investors.map(([key, label]) => {
          const net = total(rows, key, 'net')
          return (
            <div key={key}>
              <span>{label}</span>
              <strong className={tone(net ?? 0)}>{display(net, won)}</strong>
            </div>
          )
        })}
      </div>
      <div className="investor-span row">
        <small>
          {day(rows[0]!.time)} – {day(rows.at(-1)!.time)} · {rows.length}거래일
        </small>
        {update && <small className="push">{quotedAt(update)} 갱신</small>}
      </div>
      <div className="investor-table">
        {detail ? (
          <Table>
            <thead>
              <tr>
                <th>기간 합계</th>
                <th>매수</th>
                <th>매도</th>
                <th>순매수</th>
              </tr>
            </thead>
            <tbody>
              {[...categories, ...institutions].map(([key, title]) => {
                const net = total(rows, key, 'net')
                return (
                  <tr key={key} className={key === 'financialInvestment' ? 'detail-start' : ''}>
                    <th scope="row">{title}</th>
                    <td>{display(total(rows, key, 'buy'), won, false)}</td>
                    <td>{display(total(rows, key, 'sell'), won, false)}</td>
                    <td className={tone(net ?? 0)}>{display(net, won)}</td>
                  </tr>
                )
              })}
            </tbody>
          </Table>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>거래일</th>
                {categories.map(([key, label]) => (
                  <th key={key}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.toReversed().map((row) => (
                <tr key={row.time}>
                  <td>{day(row.time).slice(5)}</td>
                  {categories.map(([key]) => {
                    const net = row.groups[key]?.net
                    return (
                      <td key={key} className={tone(net ?? 0)}>
                        {display(net, won)}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
      <small>
        {won
          ? '시장 외국인 거래대금은 등록·미등록 외국인의 합계예요.'
          : '종목 수급은 KRX·NXT 통합 거래량이며 외국인은 등록외국인 기준이에요. 프로그램은 KRX 기준이에요.'}{' '}
        장중 잠정치는 바뀔 수 있어요. 미발표 수치와 그 합계는 —로 표시해요.
      </small>
    </section>
  )
}

const scopes = ['종목', 'KOSPI', 'KOSDAQ', '금액 순위'] as const
export function Investors({
  stock,
  openChart,
}: {
  stock: Listing
  openChart: (item: Listing) => void
}) {
  const [scope, setScope] = useVisitState('scope', '종목')
  const single = scope === '종목'
  const ranked = scope === '금액 순위'
  const stockFlows = useResource(resources(stock.code).recentFlows, single)
  const market = useResource(
    investorMarkets[single || ranked ? stock.market : scope],
    !single && !ranked,
  )
  const rankings = useResource(investorRankings, ranked)
  const { loading, error, retry } = single ? stockFlows : ranked ? rankings : market
  const warning = error || (single && stockFlows.data?.warnings.join(' · '))
  const trading = single ? stockFlows.data?.investors : market.data
  return (
    <>
      <div className="row wrap period-switch">
        {scopes.map((s) => (
          <Button key={s} aria-pressed={scope === s} onClick={() => setScope(s)}>
            {s}
          </Button>
        ))}
        <Button className="push refresh-trends" disabled={loading} onClick={retry}>
          수급 다시 조회
        </Button>
      </div>
      {loading && <p role="status">토스증권에서 수급을 조회하고 있어요…</p>}
      {warning && (
        <p role="alert">
          {warning} <Button onClick={retry}>다시 시도</Button>
        </p>
      )}
      <div className="company-overview stock-trends">
        {ranked && rankings.data && (
          <Rankings data={rankings.data} stock={stock} openChart={openChart} />
        )}
        {!ranked && trading && <Summary trading={trading} />}
        {single && stockFlows.data && <Recent rows={stockFlows.data.records} />}
      </div>
    </>
  )
}
