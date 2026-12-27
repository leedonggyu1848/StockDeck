import { Button } from '@/ui'
import { Statements } from './Statements.tsx'
import { OrderBook } from './OrderBook.tsx'
import { useResource, type StockData } from '../market/useData.ts'
import { Investors } from './Investors.tsx'
import { Disclosures } from './Disclosures.tsx'
import type { Profile } from '../market/api.ts'
import type { Listing, Quote } from '../market/catalog.ts'
import { getBars, resources, hasToss } from '../market/data.ts'
import { day, eok, number, won } from '../market/format.ts'
import { dayMs } from '../market/series.ts'
import { Notice } from '../market/Notice.tsx'
import type { CompanyState } from './model.ts'
import { RelativePerformance } from './RelativePerformance.tsx'
import { Metrics } from './Metrics.tsx'

function Overview({ stock, quote, data }: { stock: Listing; quote: Quote; data: StockData }) {
  const latest = quote.time
  const bars = getBars(stock).filter((b) => b.time > latest - 364 * dayMs)
  const low = Math.min(...bars.map((b) => b.low))
  const high = Math.max(...bars.map((b) => b.high))
  const position =
    high === low ? 50 : Math.min(100, Math.max(0, (100 * (stock.price - low)) / (high - low)))
  const annual = data.financials.data?.data.findLast((r) => r.time <= latest)
  const multiple = (value: number | null) =>
    value !== null && value > 0 ? (stock.price / value).toFixed(2) + '배' : '—'
  return (
    <div className="company-overview">
      <RelativePerformance stock={stock} />
      <div className="company-block">
        <h3>
          거래 정보{' '}
          <small>
            KRX · {quote.market} · {day(latest)} 종가
          </small>
        </h3>
        <Metrics
          items={[
            ['시가총액', eok(stock.capitalization) + '원'],
            ['거래량', number(quote.volume) + '주'],
            ['거래대금', eok(quote.amount / 1e8) + '원'],
            ['상장주식', number(quote.shares) + '주'],
            ['시총 순위', quote.capRank ? number(quote.capRank) + '위' : '—'],
            ['거래대금 순위', quote.amountRank ? number(quote.amountRank) + '위' : '—'],
            ['거래량 회전율', quote.shares > 0 ? ratio((100 * quote.volume) / quote.shares) : '—'],
            ['평균 체결가', quote.volume > 0 ? won(quote.amount / quote.volume) : '—'],
          ]}
        />
        {quote.division && <p>코스닥 소속부 · {quote.division}</p>}
        <Notice state={data.candles} source="KRX" />
        {bars.length > 0 && (
          <>
            <div className="price-range">
              <i style={{ left: position + '%' }} />
            </div>
            <div className="row">
              <span className="down">{won(low)}</span>
              <small className="push">{day(bars[0]!.time)} 이후</small>
              <span className="push up">{won(high)}</span>
            </div>
          </>
        )}
      </div>
      <div className="company-block">
        <h3>
          투자 지표{' '}
          <small>
            {annual
              ? annual.year + '년 실적 · ' + (annual.consolidated ? '연결' : '별도')
              : 'OpenDART'}
          </small>
        </h3>
        <Notice state={data.financials} />
        {annual ? (
          <Metrics
            items={[
              ['PER', multiple(annual.eps)],
              ['PBR', multiple(annual.bps)],
              ['EPS', money(annual.eps)],
              ['BPS', money(annual.bps)],
              ['ROE', ratio(annual.roe)],
              ['영업이익률', ratio(annual.margin)],
              ['주당배당금', money(annual.dividend)],
              [
                '배당수익률',
                ratio(
                  annual.dividend === null || stock.price <= 0
                    ? null
                    : (annual.dividend * 100) / stock.price,
                ),
              ],
            ]}
          />
        ) : (
          data.financials.data && <p>해당 종목의 연간 재무자료가 없어요.</p>
        )}
      </div>
    </div>
  )
}

const money = (n: number | null) => (n === null ? '—' : won(n))
const ratio = (n: number | null) => (n === null ? '—' : n.toFixed(2) + '%')
function ListingDetails({ code }: { code: string }) {
  const { data, error, retry } = useResource(resources(code).info, true)
  if (!data)
    return (
      <p>
        {error ? (
          <>
            {error} <Button onClick={retry}>다시 시도</Button>
          </>
        ) : (
          '상장 정보 조회 중…'
        )}
      </p>
    )
  const detail = data.koreanMarketDetail
  return (
    <section className="listing-details">
      <h3>
        상장 정보 <small>토스증권 · {data.isinCode}</small>
      </h3>
      <Metrics
        items={[
          ['상장일', data.listDate?.replaceAll('-', '.') ?? '—'],
          [
            '주식 구분',
            data.isCommonShare
              ? '보통주'
              : data.securityType === 'STOCK'
                ? '보통주 외'
                : data.securityType,
          ],
          [
            'KRX',
            !detail
              ? '—'
              : detail.liquidationTrading
                ? '정리매매'
                : detail.krxTradingSuspended
                  ? '거래 정지'
                  : '정상',
          ],
          [
            'NXT',
            !detail
              ? '—'
              : !detail.nxtSupported
                ? '미지원'
                : detail.nxtTradingSuspended == null
                  ? '거래 상태 미제공'
                  : detail.nxtTradingSuspended
                    ? '거래 정지'
                    : '대상 종목',
          ],
        ]}
      />
    </section>
  )
}

function CompanyProfile({ profile: p }: { profile: Profile }) {
  return (
    <>
      <h3>{p.name}</h3>
      <p>{p.english}</p>
      <Metrics
        items={[
          ['대표자', p.ceo || '—'],
          ['설립일', p.established.replace(/^(\d{4})(\d\d)(\d\d)$/, '$1.$2.$3') || '—'],
          ['업종 코드', p.industryCode || '—'],
          ['결산월', p.fiscalMonth ? p.fiscalMonth + '월' : '—'],
        ]}
      />
      <p>
        {p.address}
        <br />
        {p.homepage}
      </p>
      <small>금융감독원 OpenDART 기업개황</small>
    </>
  )
}

export function CompanyData({
  stock,
  quote,
  section,
  data,
  openChart,
}: {
  openChart: (item: Listing, filingTime?: number) => void
  stock: Listing
  quote: Quote
  section: CompanyState['section']
  data: StockData
}) {
  if (section === '호가') return <OrderBook code={stock.code} />
  if (section === '수급') return <Investors stock={stock} openChart={openChart} />
  if (section === '개요') return <Overview stock={stock} quote={quote} data={data} />
  if (section === '재무') return <Statements data={data} />
  const profile = data.profile.data?.data
  return (
    <>
      <Notice state={data.profile} />
      {section === '기업정보' && hasToss && !stock.archived && <ListingDetails code={stock.code} />}
      {profile &&
        (section === '기업정보' ? (
          <CompanyProfile profile={profile} />
        ) : (
          <Disclosures
            key={stock.code}
            code={stock.code}
            profile={profile}
            bars={data.candles.data?.get('일') ?? []}
            loading={data.candles.loading}
            openChart={(time) => openChart(stock, time)}
          />
        ))}
    </>
  )
}
