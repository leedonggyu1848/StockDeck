import { Indicators } from './Indicators.tsx'
import { LivePrice } from '../market/LivePrice.tsx'
import { Metrics } from './Metrics.tsx'
import { CompanyData } from './CompanyData.tsx'
import { useStock } from '../market/useData.ts'
import { sampleDetails } from '../market/catalog.ts'
import { useState } from 'react'
import type { Listing } from '../market/catalog.ts'
import { getBars, hasToss } from '../market/data.ts'
import { annualResults, flows, flowTotal, fundamentals, reports } from '../market/company.ts'
import { change, day, eok, number, percent, signed, tone, volume, won } from '../market/format.ts'
import { StockSearch, Mark } from '../ui/StockSearch.tsx'
import { Icon } from '../ui/Icon.tsx'
import { Trend } from '../ui/Trend.tsx'
import type { ViewProps } from '../workspace/commands.tsx'
import { createPanel } from '../workspace/state.ts'
import { sections, type CompanyState } from './model.ts'
import './company.css'

type Props = { stock: Listing }

function Quote({ stock }: Props) {
  const delta = stock.price - stock.previous
  const trend = getBars(stock)
    .slice(-45)
    .map((bar) => bar.close)
  return (
    <div className="company-price row">
      <Mark stock={stock} />
      <div className="quote-main">
        <div className="row">
          <b>{stock.name}</b>
          <small>
            {stock.market} · {stock.sector || stock.code}
          </small>
        </div>
        <div className="row">
          {stock.quote && hasToss && <small>KRX {day(stock.quote.time).slice(5)}</small>}
          <strong>{won(stock.price)}</strong>
          <span className={tone(delta)}>
            {signed(delta)}원 ({percent(change(stock))})
          </span>
        </div>
        {stock.quote && hasToss && !stock.archived && <LivePrice code={stock.code} />}
      </div>
      {trend.length > 1 && (
        <div className="spark push" title="최근 45거래일">
          <Trend
            fill
            label={stock.name + ' 45거래일 가격'}
            lines={[
              {
                values: trend,
                color: trend[0] && trend[0] > stock.price ? 'var(--blue)' : 'var(--red)',
              },
            ]}
          />
        </div>
      )}
    </div>
  )
}

function FlowCards({ stock, period = 5 }: Props & { period?: number }) {
  const total = flowTotal(flows(stock).slice(0, period))
  return (
    <div>
      <h3>
        투자자별 순매수 <small>최근 {period}거래일</small>
      </h3>
      <div className="flow-cards">
        {[total.foreign, total.institute, total.retail].map((net, i) => (
          <div key={i}>
            <span>{['외국인', '기관', '개인'][i]}</span>
            <strong className={tone(net)}>{signed(net)}억</strong>
          </div>
        ))}
      </div>
    </div>
  )
}
function Overview({ stock: listing }: Props) {
  const stock = sampleDetails(listing)
  const f = fundamentals(stock)
  return (
    <div className="company-overview">
      <div className="company-block">
        <Metrics
          items={[
            ['시가총액', eok(stock.capitalization) + ' 원'],
            ['PER', stock.per ? stock.per.toFixed(1) + '배' : '적자'],
            ['거래량', volume(f.volume) + ' 주'],
            ['PBR', stock.pbr.toFixed(2) + '배'],
            ['배당수익률', f.yieldRate.toFixed(2) + '%'],
            ['ROE', f.roe === null ? '—' : f.roe.toFixed(1) + '%'],
          ]}
        />
      </div>
      <div className="company-block">
        <FlowCards stock={stock} />
      </div>
      <div className="company-block">
        <h3>52주 가격 범위</h3>
        <div className="price-range">
          <i style={{ left: ((stock.price - f.low) / (f.high - f.low)) * 100 + '%' }} />
        </div>
        <div className="row">
          <small>최저 {won(f.low)}</small>
          <small className="push">최고 {won(f.high)}</small>
        </div>
      </div>
      <section className="wide-info company-block">
        <h3>기업 소개</h3>
        <p>{stock.description}</p>
      </section>
      <section className="wide-info company-block">
        <Financials stock={stock} />
      </section>
      <section className="wide-info company-block">
        <News stock={stock} />
      </section>
    </div>
  )
}
function Profile({ stock: listing }: Props) {
  const stock = sampleDetails(listing)
  const f = fundamentals(stock)
  return (
    <div className="company-block">
      <h3>{stock.name} 소개</h3>
      <p>{stock.description}</p>
      <Metrics
        items={[
          ['종목코드', stock.code],
          ['시장', stock.market],
          ['업종', stock.sector],
          ['배당금', won(stock.dividend)],
          ['EPS', f.eps === null ? '—' : won(f.eps)],
          ['BPS', won(f.bps)],
          ['52주 최고', won(f.high)],
          ['52주 최저', won(f.low)],
        ]}
      />
    </div>
  )
}
function Financials({ stock }: Props) {
  const rows = annualResults(stock)
  const [field, setField] = useState<'sales' | 'profit'>('sales')
  const high = Math.max(1, ...rows.map((r) => Math.abs(r[field])))
  return (
    <div className="financials">
      <h3>
        연간 실적 <small>단위 · 억 원</small>
      </h3>
      <div className="row">
        <button aria-pressed={field === 'sales'} onClick={() => setField('sales')}>
          매출액
        </button>
        <button aria-pressed={field === 'profit'} onClick={() => setField('profit')}>
          영업이익
        </button>
      </div>
      <div className="financial-bars">
        {rows.map((r) => (
          <div key={r.year}>
            <small>{eok(r[field])}</small>
            <i
              style={{
                height: (Math.abs(r[field]) / high) * 70 + '%',
                background: r[field] < 0 ? 'var(--blue)' : 'var(--edge)',
              }}
            />
            <small>{r.year}</small>
          </div>
        ))}
      </div>
      <table>
        <thead>
          <tr>
            <th>연도</th>
            <th>매출액</th>
            <th>영업이익</th>
            <th>이익률</th>
          </tr>
        </thead>
        <tbody>
          {rows.toReversed().map((r) => (
            <tr key={r.year}>
              <td>{r.year}</td>
              <td>{number(r.sales)}</td>
              <td>{number(r.profit)}</td>
              <td>{r.margin.toFixed(1)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
function Investors({ stock }: Props) {
  const [period, setPeriod] = useState(5)
  return (
    <>
      <div className="row period-switch">
        {[5, 10, 20].map((n) => (
          <button key={n} aria-pressed={n === period} onClick={() => setPeriod(n)}>
            {n}일
          </button>
        ))}
      </div>
      <FlowCards stock={stock} period={period} />
      <table>
        <thead>
          <tr>
            <th>날짜</th>
            <th>외국인</th>
            <th>기관</th>
            <th>개인</th>
          </tr>
        </thead>
        <tbody>
          {flows(stock)
            .slice(0, period)
            .map((row) => (
              <tr key={row.date}>
                <td>{row.date}</td>
                {[row.foreign, row.institute, row.retail].map((v, i) => (
                  <td key={i} className={tone(v)}>
                    {signed(v)}억
                  </td>
                ))}
              </tr>
            ))}
        </tbody>
      </table>
    </>
  )
}
function News({ stock }: Props) {
  return (
    <div>
      <h3>
        뉴스·공시 <small>가상 기사 및 공시</small>
      </h3>
      {reports(stock).map((item) => (
        <details key={item.date}>
          <summary>
            <small>
              {item.label} · {item.date}
            </small>
            {item.title}
          </summary>
          <p>{item.body}</p>
        </details>
      ))}
    </div>
  )
}
const views = {
  개요: Overview,
  기업정보: Profile,
  재무: Financials,
  수급: Investors,
  '뉴스·공시': News,
}

export function CompanyPanel({ state, update, open }: ViewProps<CompanyState>) {
  const { stock } = state
  const showToss = !!stock.quote && hasToss && !stock.archived
  const available = sections.filter((name) =>
    name === '호가' ? showToss : name !== '수급' || !stock.quote || showToss,
  )
  const section = available.includes(state.section) ? state.section : '개요'
  const Content = section === '호가' || section === '지표 추이' ? Overview : views[section]
  const data = useStock(stock.code)
  const openChart = (item: Listing) => open(createPanel('chart', item))
  return (
    <div className="company-panel">
      <div className="company-tools row">
        <StockSearch
          label="회사정보 종목 검색"
          stock={stock}
          onSelect={(stock) => update({ ...state, stock })}
        />
        <button className="push" onClick={() => openChart(stock)}>
          <Icon name="chart" />
          차트 열기
        </button>
      </div>
      <div className="company-scroll" key={stock.code + section}>
        {stock.archived && stock.quote && (
          <p className="empty-message">저장된 마지막 시세 · {day(stock.quote.time)} 기준</p>
        )}
        <Quote stock={stock} />
        <div className="company-nav" role="tablist" aria-label="회사정보 항목">
          {available.map((name) => (
            <button
              role="tab"
              key={name}
              aria-selected={name === section}
              onClick={() => update({ ...state, section: name })}
            >
              {stock.quote && name === '뉴스·공시' ? '공시' : name}
            </button>
          ))}
        </div>
        <div className="company-content" role="tabpanel">
          {section === '지표 추이' ? (
            <Indicators stock={stock} data={data} />
          ) : stock.quote ? (
            <CompanyData
              section={section}
              stock={stock}
              quote={stock.quote}
              data={data}
              openChart={openChart}
            />
          ) : (
            <Content stock={stock} />
          )}
        </div>
      </div>
    </div>
  )
}
