import { OrderBook } from './OrderBook.tsx'
import { useResource } from '../market/useData.ts'
import { Investors } from './Investors.tsx'
import { useState } from 'react'
import { receiptUrl, type Annual, type Filing, type Profile } from '../market/api.ts'
import type { Listing, Quote } from '../market/catalog.ts'
import { getBars, resources, hasToss } from '../market/data.ts'
import { day, eok, number, tone, won } from '../market/format.ts'
import { dayMs } from '../market/series.ts'
import type { StockData } from '../market/useData.ts'
import { Notice } from '../market/Notice.tsx'
import type { CompanyState } from './model.ts'
import { Metrics } from './Metrics.tsx'

function Disclosures({ filings }: { filings: Filing[] }) {
  const [query, setQuery] = useState('')
  const filtered = filings.filter((f) =>
    (f.title + ' ' + f.filer).toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <section>
      <h3>
        공시 <small>최근 1년 · 최대 100건</small>
      </h3>
      <input
        type="search"
        className="filing-search"
        aria-label="공시 검색"
        placeholder="공시명 또는 제출인 검색"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {!filtered.length && <p>일치하는 공시가 없어요.</p>}
      {filtered.map((f) => (
        <a
          key={f.receipt}
          className="filing"
          href={receiptUrl(f.receipt)}
          target="_blank"
          rel="noopener noreferrer"
        >
          <small>
            {day(f.time)} · {f.filer}
          </small>
          <span>{f.title} ↗</span>
        </a>
      ))}
    </section>
  )
}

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
      <div className="company-block">
        <h3>
          거래 정보 <small>KRX · {day(latest)} 종가</small>
        </h3>
        <Metrics
          items={[
            ['시가총액', eok(stock.capitalization) + '원'],
            ['거래량', number(quote.volume) + '주'],
            ['거래대금', eok(quote.amount / 1e8) + '원'],
            ['상장주식', number(quote.shares) + '주'],
          ]}
        />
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
const earnings = (n: number | null) => (n === null ? '—' : number(n))

function ListingDetails({ code }: { code: string }) {
  const { data, error, retry } = useResource(resources(code).info, true)
  if (!data)
    return (
      <p>
        {error ? (
          <>
            {error} <button onClick={retry}>다시 시도</button>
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
          ['KRX', !detail ? '—' : detail.krxTradingSuspended ? '거래 정지' : '정상'],
          [
            'NXT',
            !detail
              ? '—'
              : !detail.nxtSupported
                ? '미지원'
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

function Statements({ rows }: { rows: Annual[] }) {
  const [metric, set] = useState<'sales' | 'profit' | 'net'>('sales')
  const labels = { sales: '매출액', profit: '영업이익', net: '순이익' } as const
  if (!rows.length) return <p>최근 4개 사업연도의 연간 재무제표가 없어요.</p>
  const max = Math.max(1, ...rows.map((row) => Math.abs(row[metric] ?? 0)))
  return (
    <>
      <h3>
        연간 실적 <small>OpenDART · 억 원</small>
      </h3>
      <div className="row period-switch">
        {(['sales', 'profit', 'net'] as const).map((k) => (
          <button key={k} aria-pressed={metric === k} onClick={() => set(k)}>
            {labels[k]}
          </button>
        ))}
      </div>
      <div className="financial-bars">
        {rows.map((row) => {
          const value = row[metric]
          return (
            <div key={row.year}>
              <small>{earnings(value)}</small>
              <i
                style={{
                  height: (Math.abs(value ?? 0) / max) * 74,
                  background: (value ?? 0) < 0 ? 'var(--blue)' : 'var(--accent)',
                }}
              />
              <span>{row.year}</span>
            </div>
          )
        })}
      </div>
      <table>
        <thead>
          <tr>
            <th>사업보고서</th>
            <th>매출액</th>
            <th>영업이익</th>
            <th>순이익</th>
          </tr>
        </thead>
        <tbody>
          {rows.toReversed().map((r) => (
            <tr key={r.year}>
              <td>
                <a
                  title={day(r.time) + ' 접수'}
                  href={receiptUrl(r.receipt)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {r.year} {r.consolidated ? '연결' : '별도'} ↗
                </a>
              </td>
              <td>{earnings(r.sales)}</td>
              <td className={tone(Math.min(0, r.profit ?? 0))}>{earnings(r.profit)}</td>
              <td>{earnings(r.net)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        연결 우선, 미공시 값은 —로 표시해요. ROE는 순이익을 기초·기말 평균 자본으로, BPS는 기말
        자본을 자기주식 제외 유통주식 총수로 나눠요. 지배주주 지분이 있으면 해당 지분과 순이익을
        사용해요.
      </p>
    </>
  )
}

export function CompanyData({
  stock,
  quote,
  section,
  data,
}: {
  stock: Listing
  quote: Quote
  section: CompanyState['section']
  data: StockData
}) {
  if (section === '호가') return <OrderBook code={stock.code} />
  if (section === '수급') return <Investors stock={stock} />
  if (section === '개요') return <Overview stock={stock} quote={quote} data={data} />
  if (section === '재무')
    return (
      <>
        <Notice state={data.financials} />
        {data.financials.data && <Statements rows={data.financials.data.data} />}
      </>
    )
  const profile = data.profile.data?.data
  return (
    <>
      <Notice state={data.profile} />
      {section === '기업정보' && hasToss && !stock.archived && <ListingDetails code={stock.code} />}
      {profile &&
        (section === '기업정보' ? (
          <CompanyProfile profile={profile} />
        ) : (
          <Disclosures filings={profile.filings} />
        ))}
    </>
  )
}
