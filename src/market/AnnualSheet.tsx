import { useEffect, useMemo } from 'react'
import { Button, Select } from '@/ui'
import { annualComparison, publishedAnnual } from '../company/annualComparison.ts'
import { receiptUrl } from './api.ts'
import type { Listing } from './catalog.ts'
import { day } from './format.ts'
import { resources } from './stockResources.ts'
import { useResourceVersion } from './useData.ts'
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
  const summary = annualComparison(entries.map((e) => e.report))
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
        <small role="status">
          OpenDART · 기준일까지 공시 {summary.count}/{stocks.length}종목
        </small>
      </div>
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
        key={year}
        rows={summary.rows}
        stocks={stocks}
        label={year + '년 연간 실적 비교'}
        showBars={!summary.mixed && summary.count > 1}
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
        취득액을 뺀 값이에요. 부채비율은 부채를 자본으로 나눈 비율로, 자본이 0 이하면 표시하지
        않아요.
      </small>
    </>
  )
}
