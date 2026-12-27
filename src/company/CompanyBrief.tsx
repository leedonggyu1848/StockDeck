import { useMemo } from 'react'
import { Button } from '@/ui'
import { listings, type Listing, type Quote } from '../market/catalog.ts'
import { day, percent, number, tone, won, eok, compactWon } from '../market/format.ts'
import { listedChange, turnover } from '../market/rankings.ts'
import { contextSource } from '../market/context.ts'
import { HistoryGap, Notice } from '../market/Notice.tsx'
import { useResource, type StockData } from '../market/useData.ts'
import { priceRange } from './priceRange.ts'
import { briefMarket, briefReports, type BriefMarket } from './companyBrief.ts'
import { BriefPerformance } from './BriefPerformance.tsx'
import { BriefAccounts } from './BriefAccounts.tsx'
import '../ui/briefPrint.css'
import './companyBrief.css'

type Props = { stock: Listing; quote: Quote; data: StockData }
function Statistics({ quote: q, market }: { quote: Quote; market: BriefMarket | null }) {
  const ratio = market?.ratio ?? Number.NaN
  const rotation = turnover(q)
  return (
    <dl className="company-stats">
      <div>
        <dt>시가총액</dt>
        <dd>{eok(q.capitalization)}원</dd>
        <small>{q.capRank ? q.market + ' ' + number(q.capRank) + '위' : '순위 미제공'}</small>
      </div>
      <div>
        <dt>거래대금</dt>
        <dd>{compactWon(q.amount)}</dd>
        <small>{q.amountRank ? q.market + ' ' + number(q.amountRank) + '위' : '순위 미제공'}</small>
      </div>
      <div>
        <dt>거래대금 배수</dt>
        <dd>{Number.isFinite(ratio) ? ratio.toFixed(2) + '배' : '—'}</dd>
        <small>직전 20거래일 평균 대비</small>
      </div>
      <div>
        <dt>거래량</dt>
        <dd>{number(q.volume)}주</dd>
        <small>회전율 {Number.isFinite(rotation) ? rotation.toFixed(2) + '%' : '—'}</small>
      </div>
    </dl>
  )
}

function Range({ quote, data }: Pick<Props, 'quote' | 'data'>) {
  const state = data.candles
  const bars = state.data?.get('일')
  const r = bars && priceRange(bars, quote.time, '52주')
  if (!bars || state.error) return <Notice source="KRX 일봉" state={state} />
  if (!r || r.last.time !== quote.time || r.last.close !== quote.price)
    return <small>기준일과 일치하는 일봉이 없어 52주 범위를 표시하지 않아요.</small>
  return (
    <section className="company-span" aria-label="52주 원주가 범위">
      <div className="row wrap">
        <h3>52주 원주가 범위</h3>
        <small>
          {day(r.first.time)} – {day(r.last.time)} · {r.count}개 일봉
          {r.partial && ' · 저장된 기간만'}
        </small>
        {r.position != null && (
          <b className="push">종가는 저가에서 고가까지 {r.position.toFixed(1)}% 지점</b>
        )}
      </div>
      {r.position != null && (
        <div className="price-range" aria-hidden="true">
          <i style={{ left: r.position + '%' }} />
        </div>
      )}
      <div className="row wrap">
        <span>
          저가 <b>{won(r.low.low)}</b> <small>{day(r.low.time)}</small>
        </span>
        <span className="push">
          고가 <b>{won(r.high.high)}</b> <small>{day(r.high.time)}</small>
        </span>
      </div>
      {!!r.changes.length && (
        <small>
          구간 중 기준가가 달라진 날이 있어 원주가 범위에 가격 단위 변화가 포함될 수 있어요.
        </small>
      )}
    </section>
  )
}

export default function CompanyBrief({ stock, quote: q, data }: Props) {
  const comparable = !stock.archived && q.volume > 0
  const context = useResource(contextSource, comparable)
  const history = context.data
  const market = useMemo(
    () => (history ? briefMarket(stock, listings, history) : null),
    [stock, history],
  )
  const rate = listedChange(stock)
  const { financials } = data
  const reports = financials.data && briefReports(financials.data.data, q.time)
  const busy = [data.candles, financials, ...(comparable ? [context] : [])].some(
    (r) => !r.data && !r.error,
  )
  return (
    <article className="company-brief print-brief" aria-label={stock.name + ' 시세와 실적'}>
      <header>
        <div>
          <strong>{stock.name}</strong>{' '}
          <span>
            {stock.code} · {q.market}
          </span>
          <small>
            {stock.archived ? '마지막 저장 시세' : 'KRX 종가'} · {day(q.time)}
          </small>
        </div>
        <div className="row wrap">
          <strong>{won(q.price)}</strong>
          {q.volume ? <b className={tone(rate)}>{percent(rate)}</b> : <b>미거래</b>}
        </div>
        <Button
          size="sm"
          icon="report"
          variant="secondary"
          disabled={busy}
          onClick={() => window.print()}
        >
          인쇄 · PDF
        </Button>
      </header>
      <Statistics quote={q} market={market} />
      {comparable && (
        <>
          <Notice source="시장 시세" state={context} />
          <HistoryGap data={history} />
          {market && <BriefPerformance data={market} market={q.market} />}
        </>
      )}
      <Range quote={q} data={data} />
      <Notice state={financials} />
      {reports ? (
        <BriefAccounts data={reports} />
      ) : (
        financials.data && <small>시세일까지 공개된 연간 실적 자료가 없어요.</small>
      )}
      <footer>
        금융위원회 주식시세정보 · KRX 원주가{' '}
        {reports && (
          <>
            · OpenDART · {reports.end.year}년 실적 공개 기준 {day(reports.end.time)}
          </>
        )}
        <small>
          시세일까지 공개된 자료예요. 비교할 수 없는 값은 —로 표시해요. 차이는 반올림 전 값으로
          계산해요.
        </small>
      </footer>
    </article>
  )
}
