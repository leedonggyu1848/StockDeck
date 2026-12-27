import type { Listing } from '../market/catalog.ts'
import { periods, reportCsv } from './reportExport.ts'
import { CsvButton } from '../market/CsvButton.tsx'
import { ReportGrid } from './ReportGrid.tsx'
import { reportLabels as labels, measures, type ReportMetric } from './reportMatrix.ts'
import { reportLabel, type Report as Row } from './earningsComparison.ts'
import { EarningsComparison } from './EarningsComparison.tsx'
import { FinancialBars } from './FinancialBars.tsx'
import { Button, Table, Dialog, Segmented } from '@/ui'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useVisitState } from './visits.tsx'
import { receiptUrl } from '../market/api.ts'
import { day, number, tone } from '../market/format.ts'
import { trailingEarnings } from '../market/earnings.ts'
import { Notice } from '../market/Notice.tsx'
import type { StockData } from '../market/useData.ts'

const metrics = ['sales', 'profit', 'net'] as const
const amount = (n: number | null) =>
  n == null ? '—' : n !== 0 && Math.abs(n) < 1 ? n.toFixed(2) : number(n)
const valueLabel = (r: Row, key: keyof typeof labels, unit = false) => {
  if (key === 'margin') return r.margin == null ? '—' : r.margin.toFixed(2) + '%'
  return amount(r[key]) + (unit && r[key] != null ? '억' : '')
}
const label = (row: Row) =>
  row.quarter ? String(row.year).slice(2) + '.' + row.quarter + 'Q' : String(row.year)

function Results({
  rows,
  current,
  select,
  showChange,
  metric,
  setMetric,
}: {
  metric: ReportMetric
  setMetric: (metric: ReportMetric) => void
  rows: Row[]
  current: Row
  select: (label: string) => void
  showChange: () => void
}) {
  const scroll = useRef<HTMLDivElement>(null)
  const index = rows.indexOf(current)
  useLayoutEffect(() => {
    const area = scroll.current
    const column = area?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (!area || !column) return
    function reveal(view: HTMLElement, active: HTMLElement) {
      const n = Math.max(1, Math.floor(view.clientWidth / 82))
      view.style.setProperty('--column-width', view.clientWidth / n + 'px')
      const left = active.offsetLeft
      const right = left + active.offsetWidth
      if (left < view.scrollLeft) view.scrollLeft = left
      else if (right > view.scrollLeft + view.clientWidth)
        view.scrollLeft = right - view.clientWidth
    }
    reveal(area, column)
    const observer = new ResizeObserver(() => reveal(area, column))
    observer.observe(area)
    return () => observer.disconnect()
  }, [rows.length, index, metric])
  return (
    <>
      <div className="row wrap period-switch income-metrics">
        {measures.map((k) => (
          <Button size="sm" key={k} aria-pressed={metric === k} onClick={() => setMetric(k)}>
            {labels[k]}
          </Button>
        ))}
      </div>
      <div
        className="income-history"
        ref={scroll}
        role="region"
        aria-label={labels[metric] + ' 추이'}
      >
        <FinancialBars
          entries={rows.map((row) => ({
            label: label(row),
            value: row[metric],
            text: valueLabel(row, metric),
            title:
              reportLabel(row) +
              ' · ' +
              (row.consolidated ? '연결' : '별도') +
              ' · ' +
              labels[metric] +
              ' ' +
              valueLabel(row, metric, true),
          }))}
          choice={{
            index,
            select: (i) => select(i === rows.length - 1 ? '' : reportLabel(rows[i]!)),
          }}
        />
      </div>
      <div className="row wrap income-selected">
        <span>
          {reportLabel(current)} · {current.consolidated ? '연결' : '별도'}
        </span>
        <b>
          {labels[metric]} {valueLabel(current, metric, true)}
        </b>
        <Button icon="up" className="push" size="sm" onClick={showChange}>
          실적 변화 보기
        </Button>
      </div>
      <IncomeTable rows={rows} current={current} />
    </>
  )
}

function IncomeTable({ rows, current }: { rows: Row[]; current: Row }) {
  const area = useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = useState(false)
  useLayoutEffect(() => {
    const container = area.current
    const table = container?.querySelector('table')
    if (!container || !table) return
    const measure = () => setOverflow(container.scrollWidth > container.clientWidth)
    const observer = new ResizeObserver(measure)
    observer.observe(table)
    observer.observe(container)
    measure()
    return () => observer.disconnect()
  }, [])
  return (
    <>
      {overflow && (
        <small className="income-hint">영업이익률까지 보려면 표를 가로로 스크롤하세요.</small>
      )}
      <div
        className="income-scroll"
        ref={area}
        role="region"
        aria-label="보고서별 실적"
        // 좌우 방향키로 표를 가로 스크롤할 때만 영역을 탭 순서에 포함한다.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={overflow ? 0 : undefined}
      >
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
              <tr key={label(r)} aria-current={r === current ? true : undefined}>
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
                <td>{valueLabel(r, 'margin')}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    </>
  )
}

export function Statements({ data, stock }: { data: StockData; stock: Listing }) {
  const [expanded, setExpanded] = useVisitState('reportOpen', false)
  const [metric, setMetric] = useVisitState('metric', 'sales')
  const comparison = useRef<HTMLDivElement>(null)
  const [period, setPeriod] = useVisitState('statement', '연간')
  const [picks, setPicks] = useVisitState('reportSelection', {})
  const annual = period === '연간'
  const source = annual ? data.financials : data.quarters
  const records = source.data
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
  const current = rows.find((r) => reportLabel(r) === picks[period]) ?? rows.at(-1)
  const select = (label: string) => setPicks({ ...picks, [period]: label })
  return (
    <section>
      <h3>
        {period} 실적
        <Button icon="grid" size="sm" className="report-trigger" onClick={() => setExpanded(true)}>
          실적 한눈에
        </Button>
        <small>OpenDART · 억 원</small>
      </h3>
      {expanded && (
        <Dialog title={stock.name + ' · 실적 한눈에'} close={() => setExpanded(false)} wide>
          <div className="report-grid">
            <div className="row wrap">
              <Segmented
                label="실적표 집계"
                options={periods}
                value={period}
                onChange={setPeriod}
              />
              <small className="push">OpenDART · 사업연도 기준</small>
              {records && current && (
                <CsvButton
                  label={period + ' 실적'}
                  title={period + ' 전체 기간의 실적, 전년 대비, 보고서 원문 주소를 저장해요.'}
                  disabled={false}
                  filename={
                    'StockDeck-' +
                    stock.code +
                    '-' +
                    period.replace(' ', '') +
                    '실적-' +
                    day(records.updated * 1000) +
                    '.csv'
                  }
                  contents={() => reportCsv(stock, period, records)}
                />
              )}
            </div>
            <Notice state={source} source={'OpenDART ' + period + ' 실적'} />
            {source.data &&
              (current ? (
                <ReportGrid
                  rows={rows}
                  current={current}
                  metric={metric}
                  select={(r, k) => {
                    select(r === rows.at(-1) ? '' : reportLabel(r))
                    setMetric(k)
                  }}
                  rolling={period === '최근 4분기'}
                />
              ) : (
                <p>표시할 {period} 실적이 없어요.</p>
              ))}
          </div>
        </Dialog>
      )}
      <div className="row period-switch">
        {periods.map((p) => (
          <Button key={p} aria-pressed={period === p} onClick={() => setPeriod(p)}>
            {p}
          </Button>
        ))}
      </div>
      <Notice state={source} source={'OpenDART ' + period + ' 실적'} />
      {source.data &&
        (current ? (
          <>
            <div ref={comparison}>
              <EarningsComparison
                rows={rows}
                current={current}
                select={select}
                rolling={period === '최근 4분기'}
              />
            </div>
            <Results
              rows={rows}
              current={current}
              select={select}
              metric={metric}
              setMetric={setMetric}
              showChange={() => {
                const panel = comparison.current
                panel?.querySelector('select')?.focus({ preventScroll: true })
                panel?.scrollIntoView({ block: 'start' })
              }}
            />
          </>
        ) : (
          <p>표시할 {period} 실적이 없어요.</p>
        ))}
      <p>
        {annual &&
          rows.some((r) => r.year < 2015) &&
          '2015년 이전은 사업보고서의 요약재무정보에서 확인한 실적이에요. '}
        미공시 값은 —로 표시해요.{' '}
        {annual
          ? 'ROE는 순이익을 기초·기말 평균 자본으로, BPS는 기말 자본을 자기주식 제외 유통주식 총수로 나눠요. 지배주주 지분이 있으면 해당 지분과 순이익을 사용해요.'
          : '사업연도 기준이에요. 4분기는 연간 금액에서 같은 기준의 3분기 누적 금액을 차감해요.'}
        {period === '최근 4분기' &&
          ' 각 행은 해당 분기까지 같은 회계 기준으로 연속된 네 분기의 합계예요. 링크는 마지막 분기의 보고서를 열어요.'}
      </p>
    </section>
  )
}
