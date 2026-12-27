import { PeriodSheet } from './PeriodSheet.tsx'
import { AnnualSheet } from './AnnualSheet.tsx'
import { comparisonYears } from '../company/annualComparison.ts'
import { useState, type ReactNode } from 'react'
import { Dialog, Segmented } from '@/ui'
import type { Listing } from './catalog.ts'
import { day } from './format.ts'
import { priceMeasures } from './comparison.ts'
import { CsvButton } from './CsvButton.tsx'
import { comparisonCsv } from './comparisonExport.ts'
import { currentPeriod } from './connectionState.ts'
import { MeasureTable } from './MeasureTable.tsx'
import type { MarketContext } from './context.ts'
import type { Resource } from './resource.ts'
import { useResource } from './useData.ts'
import { HistoryGap, Notice } from './Notice.tsx'
import './comparison.css'

function QuoteComparison({
  stocks,
  source,
}: {
  stocks: Listing[]
  source: Resource<MarketContext>
}) {
  const context = useResource(source, true)
  const [view, setView] = useState<'등락률' | '첫 종목과 차이'>('등락률')
  const relative = view === '첫 종목과 차이'
  const time = stocks[0]!.quote!.time
  const rows = priceMeasures(stocks, context.data, relative)
  const rebased = stocks.filter((s) => context.data?.activity[s.code]?.rebase)
  return (
    <>
      <div className="row wrap">
        <Segmented
          label="등락률 표시"
          options={['등락률', '첫 종목과 차이'] as const}
          value={view}
          onChange={setView}
        />
        <CsvButton
          label="시세 비교표"
          title="현재 표시 방식과 등락 기준가 변경일을 함께 저장해요."
          disabled={context.loading || (!context.data && !context.error)}
          filename={`StockDeck-${day(time)}-${relative ? '등락률차이' : '시세'}비교-${stocks.length}종목.csv`}
          contents={() =>
            comparisonCsv(stocks, rows, {
              kind: '시세',
              past: currentPeriod().latest !== time,
              context: context.data,
            })
          }
        />
        {relative && <small>각 등락률에서 {stocks[0]!.name}의 같은 기간 등락률을 빼요.</small>}
      </div>
      <HistoryGap data={context.data} />
      <Notice state={context} source="기간 비교" />
      <MeasureTable stocks={stocks} rows={rows} label="선택 종목 시세 비교" />
      <small>5·20·60일은 일별 등락률을 누적했어요. 배수는 직전 20거래일 평균과 비교해요.</small>
      {!!rebased.length && (
        <small>
          최근 60거래일 중 등락 기준가가 바뀐 종목 · {rebased.map((s) => s.name).join(', ')}
        </small>
      )}
    </>
  )
}

export function ComparisonSheet({
  stocks,
  source,
  close,
  children,
}: {
  stocks: Listing[]
  source: Resource<MarketContext>
  close: () => void
  children: ReactNode
}) {
  const time = stocks[0]!.quote!.time
  const [mode, setMode] = useState<'시세' | '기간 흐름' | '연간 실적'>('시세')
  const years = comparisonYears(time)
  const [year, setYear] = useState(years[0])
  return (
    <Dialog title="종목 비교표" wide close={close}>
      <div className="comparison-sheet">
        <div className="row wrap">
          <Segmented
            label="비교 자료"
            options={
              year == null
                ? (['시세', '기간 흐름'] as const)
                : (['시세', '기간 흐름', '연간 실적'] as const)
            }
            value={mode}
            onChange={setMode}
          />
          <b>{day(time)} KRX 종가</b>
          <span className="push" />
          {children}
        </div>
        {mode === '기간 흐름' ? (
          <PeriodSheet time={time} stocks={stocks} />
        ) : mode === '연간 실적' && year != null ? (
          <AnnualSheet stocks={stocks} year={year} years={years} time={time} select={setYear} />
        ) : (
          <QuoteComparison stocks={stocks} source={source} />
        )}
        {mode !== '기간 흐름' && (
          <small>
            {mode === '시세' && '막대 길이는 같은 행 안에서만 비교해요. '}값이 없거나 계산할 수
            없으면 —로 표시해요.
          </small>
        )}
      </div>
    </Dialog>
  )
}
