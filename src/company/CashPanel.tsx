import { useState } from 'react'
import { Button, Segmented, Select } from '@/ui'
import { receiptUrl } from '../market/api.ts'
import { CsvButton } from '../market/CsvButton.tsx'
import type { Listing } from '../market/catalog.ts'
import { cashCsv } from './cashExport.ts'
import { day } from '../market/format.ts'
import { cashValue, cashReading } from './cashReading.ts'
import {
  cashBars,
  cashLabels,
  cashPeriod,
  cashSpans,
  cashWindows,
  type CashMetric,
  type CashWindow,
} from './cashWindows.ts'
import { FinancialHistory } from './FinancialBars.tsx'
import { useVisitState } from './visits.tsx'
import type { Report } from './earningsComparison.ts'
import './cashPanel.css'

function Bridge({
  data,
  unit,
  metric,
  choose,
}: {
  data: CashWindow
  unit: boolean
  metric: CashMetric
  choose: (next: CashMetric) => void
}) {
  const values = unit ? data.per100 : data.totals
  const { zero, bars } = cashBars(values)
  return (
    <div className="cash-bridge" role="group" aria-label="이익과 현금 항목">
      <div className="cash-step">
        <small>항목 선택</small>
        <small aria-hidden="true" />
        <small>{unit ? '매출 100원당' : '총액'}</small>
        <small>{unit ? '총액' : '매출 100원당'}</small>
      </div>
      {bars.map(({ key, value, mark }) => (
        <Button
          key={key}
          className="cash-step"
          aria-label={cashLabels[key] + ' 추이 보기'}
          aria-description={
            unit
              ? '매출 100원당 ' +
                cashValue(value, true) +
                ' · 총액 ' +
                cashValue(data.totals[key], false)
              : '총액 ' +
                cashValue(value, false) +
                ' · 매출 100원당 ' +
                cashValue(data.per100[key], true)
          }
          aria-pressed={metric === key}
          onClick={() => choose(key)}
        >
          <span>
            {key === 'capex' ? '− ' : key === 'free' ? '= ' : ''}
            {cashLabels[key]}
          </span>
          <span className="cash-track" aria-hidden="true">
            <i style={{ left: zero + '%' }} />
            {mark && (
              <span data-metric={key} style={{ left: mark.left + '%', width: mark.width + '%' }} />
            )}
            {mark && key === 'capex' && (
              <>
                <i className="cash-from" style={{ left: mark.from + '%' }} />
                <i className="cash-to" style={{ left: mark.to + '%' }} />
              </>
            )}
          </span>
          <b>{cashValue(value, unit)}</b>
          <small>{cashValue((unit ? data.totals : data.per100)[key], !unit)}</small>
        </Button>
      ))}
    </div>
  )
}

function Sources({ data }: { data: CashWindow }) {
  return (
    <div className="row wrap cash-receipts">
      <small>보고서 원문</small>
      {data.sources.map((r) => (
        <a
          href={receiptUrl(r.receipt)}
          title={day(r.time) + ' 공시'}
          key={r.receipt}
          target="_blank"
          rel="noopener noreferrer"
        >
          {r.year}년 {r.consolidated ? '연결' : '별도'} ↗
        </a>
      ))}
    </div>
  )
}

const units = ['매출 100원당', '총액'] as const
export function CashPanel({
  rows,
  current,
  select,
  stock,
  updated,
}: {
  rows: readonly Report[]
  current: Report
  select: (r: Report) => void
  stock: Listing
  updated: number
}) {
  const [metric, setMetric] = useVisitState('cashMetric', 'free')
  const [span, setSpan] = useVisitState('cashSpan', 1)
  const [mode, setMode] = useVisitState('cashUnit', '매출 100원당')
  const unit = mode === '매출 100원당'
  const [end, setEnd] = useState(current.year)
  const data = cashWindows(rows, span)
  const index = data.findIndex((d) => d.end === end)
  const active = data[index]
  const issue = unit ? active?.unitIssue : active?.issue
  const scope = active?.report?.consolidated ?? current.consolidated
  const latest = data.at(-1)
  function selectYear(i: number) {
    const entry = data[i]!
    setEnd(entry.end)
    if (entry.report) select(entry.report)
  }
  if (!latest) return <p>2015년 이후의 연간 재무제표가 필요해요.</p>
  if (!active)
    return (
      <div className="row wrap">
        <p>{end}년은 요약 손익만 있어요.</p>
        <Button onClick={() => selectYear(data.length - 1)}>{latest.end}년 보기</Button>
      </div>
    )
  const name = cashLabels[metric]
  const series = data.map((d) => {
    const different = d.report && d.report.consolidated !== scope
    const value = different ? null : (unit ? d.per100 : d.totals)[metric]
    const reason =
      (unit ? d.unitIssue : d.issue) ||
      (different ? '선택 연도와 연결·별도 기준이 달라요.' : value === null ? d.partial : '')
    return {
      label: String(d.end),
      value,
      text: cashValue(value, unit, true),
      title: cashPeriod(d) + ' · ' + name + ' · ' + (reason || cashValue(value, unit)),
    }
  })
  return (
    <section className="cash-panel" aria-label="연간 이익과 현금">
      <div className="row wrap cash-tools">
        <Select
          label="종료 연도"
          variant="compact"
          value={index}
          onChange={(e) => selectYear(Number(e.target.value))}
        >
          {data
            .map((d, i) => (
              <option key={d.end} value={i}>
                {d.end}년
              </option>
            ))
            .reverse()}
        </Select>
        <div className="row wrap" role="group" aria-label="현금흐름 합산 기간">
          {cashSpans.map((n) => (
            <Button size="sm" key={n} onClick={() => setSpan(n)} aria-pressed={n === span}>
              {n}년
            </Button>
          ))}
        </div>
        <div className="push">
          <Segmented label="현금흐름 단위" options={units} value={mode} onChange={setMode} />
        </div>
        <CsvButton
          label="이익과 현금"
          title={
            span + '년 합계 기준으로 모든 연도의 총액, 매출 100원당 금액과 보고서 원문을 저장해요.'
          }
          disabled={false}
          filename={
            'StockDeck-' + stock.code + '-이익과현금-' + span + '년-' + day(updated * 1000) + '.csv'
          }
          contents={() => cashCsv(stock, data, span, updated)}
        />
      </div>
      <div className="cash-reading">
        <div aria-live="polite">
          <div className="row wrap">
            <b>
              {cashPeriod(active)}
              {span > 1 ? ' 합계' : ''}
              {!active.issue ? ' · ' + (scope ? '연결' : '별도') : ''}
            </b>
            <small className="push">매출 {cashValue(active.sales, false)}</small>
          </div>
          {issue ? (
            <p role="status">
              {issue}
              {unit && !active.issue
                ? ' 총액으로 바꿔 확인하세요.'
                : span > 1
                  ? ' 기간을 줄이거나 종료 연도를 바꿔 보세요.'
                  : ''}
            </p>
          ) : (
            <strong>{cashReading(unit ? active.per100 : active.totals, unit)}</strong>
          )}
          {active.partial && <small>{active.partial}</small>}
        </div>
        {!active.issue && <Bridge data={active} unit={unit} metric={metric} choose={setMetric} />}
      </div>
      <div className="row wrap">
        <h3>{name} 추이</h3>
        <small>
          {span === 1 ? '연간' : '각 연도까지 ' + span + '년 합계'} · {mode}
        </small>
        <small className="push">막대를 눌러 종료 연도 선택</small>
      </div>
      <FinancialHistory
        entries={series}
        label={name + ' 추이'}
        choice={{ index, select: selectYear }}
      />
      <Sources data={active} />
      <small>
        영업현금흐름에서 유형자산 취득액만 빼서 잉여현금흐름을 구해요. 순이익에는 감가상각비가
        반영되고 매출과 대금 회수 시점도 달라 현금흐름과 차이가 날 수 있어요.
      </small>
      <small>
        매출 100원당 금액은 기간 합계를 매출 합계로 나눠요. 각 값을 따로 반올림해 끝자리가 다를 수
        있어요. 기록이 빠지거나 회계 기준이 다르면 막대를 비워요.
      </small>
    </section>
  )
}
