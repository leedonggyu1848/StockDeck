import { Button, Table } from '@/ui'
import { useEffect } from 'react'
import { useVisitState } from './visits.tsx'
import { receiptUrl, type Earnings } from '../market/api.ts'
import { day, number, tone } from '../market/format.ts'
import { trailingEarnings } from '../market/earnings.ts'
import { Notice } from '../market/Notice.tsx'
import type { StockData } from '../market/useData.ts'

type Row = Earnings & { quarter?: number }
const labels = { sales: '매출액', profit: '영업이익', net: '순이익' } as const
const metrics = ['sales', 'profit', 'net'] as const
const periods = ['연간', '분기', '최근 4분기'] as const
const amount = (n: number | null) => (n === null ? '—' : number(n))
const label = (row: Row) =>
  row.quarter ? String(row.year).slice(2) + '.' + row.quarter + 'Q' : String(row.year)

function Results({ rows }: { rows: Row[] }) {
  const [metric, setMetric] = useVisitState('metric', 'sales')
  const recent = rows.slice(-4)
  const max = Math.max(1, ...recent.map((row) => Math.abs(row[metric] ?? 0)))
  return (
    <>
      <div className="row period-switch">
        {metrics.map((k) => (
          <Button key={k} aria-pressed={metric === k} onClick={() => setMetric(k)}>
            {labels[k]}
          </Button>
        ))}
      </div>
      <div className="financial-bars">
        {recent.map((row) => {
          const value = row[metric]
          return (
            <div key={label(row)}>
              <small>{amount(value)}</small>
              <i
                style={{
                  height: (Math.abs(value ?? 0) / max) * 74,
                  background: (value ?? 0) < 0 ? 'var(--blue)' : 'var(--accent)',
                }}
              />
              <span>{label(row)}</span>
            </div>
          )
        })}
      </div>
      <Table className="income-table">
        <thead>
          <tr>
            <th>보고서</th>
            {metrics.map((key) => (
              <th key={key}>{labels[key]}</th>
            ))}
            <th>영업이익률</th>
          </tr>
        </thead>
        <tbody>
          {rows.toReversed().map((r) => (
            <tr key={label(r)}>
              <td>
                <a
                  title={day(r.time) + ' 기준 · 보고서 열기'}
                  href={receiptUrl(r.receipt)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {label(r)} {r.consolidated ? '연결' : '별도'} ↗
                </a>
              </td>
              {metrics.map((key) => (
                <td key={key} className={tone(Math.min(0, r[key] ?? 0))}>
                  {amount(r[key])}
                </td>
              ))}
              <td>{r.margin === null ? '—' : r.margin.toFixed(2) + '%'}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </>
  )
}

export function Statements({ data }: { data: StockData }) {
  const [period, setPeriod] = useVisitState('statement', '연간')
  const annual = period === '연간'
  const source = annual ? data.financials : data.quarters
  const load = source.load
  useEffect(() => {
    load()
  }, [load])
  const quarters = data.quarters.data?.data ?? []
  const rows = annual
    ? (data.financials.data?.data ?? [])
    : period === '분기'
      ? quarters
      : trailingEarnings(quarters)
  return (
    <section>
      <h3>
        {period} 실적 <small>OpenDART · 억 원</small>
      </h3>
      <div className="row period-switch">
        {periods.map((p) => (
          <Button key={p} aria-pressed={period === p} onClick={() => setPeriod(p)}>
            {p}
          </Button>
        ))}
      </div>
      <Notice state={source} source={'OpenDART ' + period + ' 실적'} />
      {source.data &&
        (rows.length ? <Results rows={rows} /> : <p>표시할 {period} 실적이 없어요.</p>)}
      <p>
        연결 우선, 미공시 값은 —로 표시해요.{' '}
        {annual
          ? 'ROE는 순이익을 기초·기말 평균 자본으로, BPS는 기말 자본을 자기주식 제외 유통주식 총수로 나눠요. 지배주주 지분이 있으면 해당 지분과 순이익을 사용해요.'
          : '사업연도 기준이에요. 4분기는 연간 금액에서 같은 기준의 3분기 누적 금액을 차감해요.'}
        {period === '최근 4분기' &&
          ' 각 행은 해당 분기까지 같은 회계 기준으로 연속된 네 분기의 합계예요. 링크는 마지막 분기의 보고서를 열어요.'}
      </p>
    </section>
  )
}
