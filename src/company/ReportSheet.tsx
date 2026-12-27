import { Segmented } from '@/ui'
import { CsvButton } from '../market/CsvButton.tsx'
import type { Listing } from '../market/catalog.ts'
import { day } from '../market/format.ts'
import { Notice } from '../market/Notice.tsx'
import type { StockData } from '../market/useData.ts'
import { reportLabel, type Report } from './earningsComparison.ts'
import { reportCsv } from './reportExport.ts'
import { ReportGrid } from './ReportGrid.tsx'
import { CashPanel } from './CashPanel.tsx'
import { useVisitState } from './visits.tsx'
import { periods, type ReportMetric, type ReportPeriod } from './reportMatrix.ts'

type Props = {
  stock: Listing
  source: StockData['financials'] | StockData['quarters']
  current: Report | undefined
  rows: Report[]
  metric: ReportMetric
  period: ReportPeriod
  setPeriod: (value: ReportPeriod) => void
  setMetric: (metric: ReportMetric) => void
  select: (label: string) => void
}
export default function ReportSheet({
  stock,
  source,
  current,
  rows,
  metric,
  period,
  setPeriod,
  setMetric,
  select,
}: Props) {
  const records = source.data
  const [cashView, setCashView] = useVisitState('cashView', false)
  const cash = cashView && period === '연간'
  const pick = (r: Report) => select(r === rows.at(-1) ? '' : reportLabel(r))
  return (
    <div className="report-grid">
      <div className="row wrap">
        <Segmented
          label="실적표 집계"
          options={[...periods, '이익과 현금'] as const}
          value={cash ? '이익과 현금' : period}
          onChange={(next) => {
            setCashView(next === '이익과 현금')
            setPeriod(next === '이익과 현금' ? '연간' : next)
          }}
        />
        <small className="push">OpenDART · 사업연도 기준</small>
        {!cash && records && current && (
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
        (current && cash ? (
          <CashPanel
            rows={rows}
            current={current}
            select={pick}
            stock={stock}
            updated={source.data.updated}
          />
        ) : current ? (
          <ReportGrid
            rows={rows}
            current={current}
            metric={metric}
            select={(r, k) => {
              pick(r)
              setMetric(k)
            }}
            rolling={period === '최근 4분기'}
          />
        ) : (
          <p>표시할 {period} 실적이 없어요.</p>
        ))}
    </div>
  )
}
