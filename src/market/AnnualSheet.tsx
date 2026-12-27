import { useEffect, useMemo, useState } from 'react'
import { Button, Select, Segmented } from '@/ui'
import { annualComparison, publishedAnnual } from '../company/annualComparison.ts'
import { receiptUrl } from './api.ts'
import type { Listing } from './catalog.ts'
import { day } from './format.ts'
import { resources } from './stockResources.ts'
import { useResourceVersion } from './useData.ts'
import { CsvButton } from './CsvButton.tsx'
import { comparisonCsv } from './comparisonExport.ts'
import { MeasureTable } from './MeasureTable.tsx'

export function AnnualSheet({
  stocks,
  time,
  year,
  years,
  select,
}: {
  stocks: Listing[]
  time: number
  year: number
  years: number[]
  select: (year: number) => void
}) {
  const requests = useMemo(() => stocks.map((s) => resources(s.code).annual(year)), [stocks, year])
  useResourceVersion(requests)
  useEffect(() => {
    for (const source of requests) source.load()
  }, [requests])
  const entries = requests.map((source, i) => {
    const { data, error, loading } = source.read()
    const report = publishedAnnual(data?.data ?? [], year, time)
    return { stock: stocks[i]!, source, report, data, error, loading: loading || (!data && !error) }
  })
  const [mode, setMode] = useState<'공시 수치' | '매출 100원당'>('공시 수치')
  const normalized = mode === '매출 100원당'
  const summary = annualComparison(
    entries.map((e) => e.report),
    normalized,
  )
  return (
    <>
      <div className="row wrap">
        <Select
          variant="compact"
          aria-label="비교 사업연도"
          value={year}
          onChange={(e) => select(Number(e.target.value))}
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {y}년 사업보고서
            </option>
          ))}
        </Select>
        <Segmented
          label="금액 표시"
          options={['공시 수치', '매출 100원당'] as const}
          value={mode}
          onChange={setMode}
        />
        <CsvButton
          label="실적 비교표"
          title="현재 표시 방식과 사업보고서 접수일·원문 링크를 함께 저장해요."
          disabled={entries.some((e) => e.loading)}
          filename={`StockDeck-${day(time)}-${year}년-${normalized ? '매출100원당' : '연간실적'}비교-${stocks.length}종목.csv`}
          contents={() => comparisonCsv(stocks, summary.rows, { kind: '연간 실적', year, entries })}
        />
        <small role="status">
          OpenDART · 기준일까지 공시 {summary.count}/{stocks.length}종목
        </small>
      </div>
      {normalized && (
        <small>
          매출을 100원으로 맞춰 이익과 현금흐름을 비교해요. 항목끼리 겹치는 금액이 있어 모두 더하면
          안 돼요. 매출이 0원 이하이면 계산하지 않아요.
        </small>
      )}
      {summary.mixed && (
        <small className="mixed-scope" role="status">
          연결과 별도 재무제표가 섞여 있어 비교 막대를 숨겼어요. 각 회사의 공시 기준을 확인하세요.
        </small>
      )}
      {entries.map(({ stock, data, error }) => {
        if (error)
          return (
            <small key={stock.code} role="alert">
              {stock.name} · {error}
            </small>
          )
        if (data?.warning)
          return (
            <small key={stock.code} role="status">
              {stock.name} · {data.warning} {day(data.updated * 1000)}에 저장한 자료예요.
            </small>
          )
        return null
      })}
      <MeasureTable
        key={String(year) + mode}
        rows={summary.rows}
        stocks={stocks}
        label={year + '년 연간 실적 비교'}
        showBars={!summary.mixed && summary.count > 1}
        scopes={entries.map(({ report, error, loading }) =>
          loading
            ? '조회 중'
            : error
              ? '조회 오류'
              : report
                ? report.consolidated
                  ? '연결'
                  : '별도'
                : '자료 없음',
        )}
      >
        <tr>
          <th scope="row">
            기준 · 원문<small>공시일</small>
          </th>
          {entries.map(({ report, stock, source, error, loading }) => (
            <td key={stock.code}>
              {loading ? (
                <small>조회 중…</small>
              ) : error ? (
                <Button
                  size="sm"
                  onClick={source.refresh}
                  aria-label={stock.name + ' 실적 다시 시도'}
                >
                  다시 시도
                </Button>
              ) : report ? (
                <>
                  <a
                    href={receiptUrl(report.receipt)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={stock.name + ' ' + year + '년 사업보고서 원문'}
                  >
                    {report.consolidated ? '연결' : '별도'} ↗
                  </a>
                  <small>{day(report.time)}</small>
                </>
              ) : (
                <small>기준일 자료 없음</small>
              )}
            </td>
          ))}
        </tr>
      </MeasureTable>
      <small>
        시세 기준일까지 접수된 해당 연도 보고서만 사용해요. 잉여현금흐름은 영업현금흐름에서 유형자산
        취득액을 뺀 값이에요.{' '}
        {normalized
          ? '모든 행에 같은 눈금을 쓰고, 계산이 끝난 뒤에 반올림해요.'
          : '부채비율은 자본 대비 부채의 비율로, 자본이 0 이하면 표시하지 않아요. 막대 길이는 같은 행에서만 비교해요.'}
      </small>
    </>
  )
}
