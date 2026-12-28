import { useState } from 'react'
import { Button, Segmented, Select } from '@/ui'
import { CsvButton } from '../market/CsvButton.tsx'
import type { Listing } from '../market/catalog.ts'
import { day } from '../market/format.ts'
import { reportLabel, type Report } from './earningsComparison.ts'
import { fiscalProgress, missingTotal, spanLabel, type FiscalProgress } from './fiscalProgress.ts'
import { fiscalCsv } from './fiscalExport.ts'
import { FinancialHistory } from './FinancialBars.tsx'
import { FiscalSteps } from './FiscalSteps.tsx'
import { measures, reportLabels, reportValue, type ReportMetric } from './reportMatrix.ts'
import './fiscalPanel.css'

type Props = {
  stock: Listing
  current: Report
  rows: Report[]
  metric: ReportMetric
  setMetric: (metric: ReportMetric) => void
  select: (row: Report) => void
  updated: number
}

function History({
  data,
  metric,
  select,
}: Pick<Props, 'metric' | 'select'> & { data: FiscalProgress }) {
  const [index, setIndex] = useState(data.annual.length - 1)
  const row = data.annual[index] ?? data.current
  const period = spanLabel(data.end)
  const title = period + ' ' + reportLabels[metric] + ' 비교'
  const last = row.periods.at(-1)?.report
  const years = data.annual.map(({ year, total }) => ({
    label: String(year),
    value: total.fields[metric],
    text: reportValue(metric, total.fields[metric]),
    title:
      year +
      '년 ' +
      period +
      ' ' +
      reportLabels[metric] +
      ' · ' +
      (missingTotal(total, metric) || reportValue(metric, total.fields[metric], true)),
  }))
  return (
    <div className="fiscal-history">
      <div className="row wrap">
        <b>같은 기간 비교 · {period}</b>
        <small className="push">
          선택 연도까지 최대 5년 · {data.consolidated ? '연결' : '별도'}
        </small>
      </div>
      <FinancialHistory label={title} entries={years} choice={{ index, select: setIndex }} />
      <div className="row wrap fiscal-year" aria-live="polite">
        <b>{row.year}년</b>
        <span>
          {missingTotal(row.total, metric) || reportValue(metric, row.total.fields[metric], true)}
        </span>
        {last && last !== data.current.periods.at(-1)?.report && (
          <Button className="push" size="sm" variant="secondary" onClick={() => select(last)}>
            이 연도로 비교
          </Button>
        )}
      </div>
    </div>
  )
}

export function FiscalPanel({ stock, current, rows, metric, setMetric, select, updated }: Props) {
  const data = fiscalProgress(rows, current)
  return (
    <div className="fiscal-panel">
      <div className="row wrap fiscal-controls">
        <Select
          variant="compact"
          value={reportLabel(current)}
          aria-label="누적 실적 종료 분기"
          onChange={(e) => {
            const next = rows.find((r) => reportLabel(r) === e.target.value)
            if (next) select(next)
          }}
        >
          {rows.toReversed().map((r) => (
            <option value={reportLabel(r)} key={reportLabel(r)}>
              {reportLabel(r)}까지
            </option>
          ))}
        </Select>
        <Segmented
          label="누적 실적 항목"
          options={measures}
          value={metric}
          renderLabel={(k) => reportLabels[k]}
          onChange={setMetric}
        />
        <div className="push">
          <CsvButton
            label="분기 누적"
            filename={
              'StockDeck-' +
              stock.code +
              '-' +
              data.year +
              '-' +
              data.end +
              '분기누적-' +
              day(updated * 1000) +
              '.csv'
            }
            title="표시 연도별로 선택 분기까지 네 지표의 분기·누적 실적, 전년 차이와 원문 주소를 저장해요."
            disabled={false}
            contents={() => fiscalCsv(stock, data, updated)}
          />
        </div>
      </div>
      <FiscalSteps data={data} metric={metric} />
      <History key={reportLabel(current)} data={data} metric={metric} select={select} />
      <small>
        저장된 개별 분기 금액을 합산해요. 이후 정정 등에 따라 보고서의 누적 공시액과 다를 수 있어요.
        {data.end === 4 &&
          ' 4분기는 같은 기준의 연간 금액에서 3분기 누적 공시액을 뺀 값이에요.'}{' '}
        자료가 없거나 연결·별도 기준이 섞이면 해당 누적값은 비워요.
      </small>
    </div>
  )
}
