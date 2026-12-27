import { csv } from '../ui/csv.ts'
import { receiptUrl } from '../market/api.ts'
import type { Listing } from '../market/catalog.ts'
import { day } from '../market/format.ts'
import { cashLabels, cashMetrics, type CashSpan, type CashWindow } from './cashWindows.ts'

export function cashCsv(
  stock: Pick<Listing, 'name' | 'code'>,
  data: readonly CashWindow[],
  span: CashSpan,
  updated: number,
) {
  const indices = Array.from({ length: span }, (_, i) => i)
  const columns = [
    '종목코드',
    '종목명',
    '합산 연수',
    '시작 연도',
    '종료 연도',
    '회계 기준',
    '매출액(억원)',
    ...cashMetrics.map((key) => cashLabels[key] + '(억원)'),
    ...cashMetrics.map((key) => '매출 100원당 ' + cashLabels[key] + '(원)'),
    '합산 제한',
    '항목 누락',
    '매출 기준 환산 제한',
    '자료',
    '조회일(KST)',
    '잉여현금흐름 계산',
    ...indices.map((i) => '보고서 원문 · 종료 연도' + (i ? ' − ' + i : '')),
  ]
  return csv({
    columns,
    rows: data.map((d) => {
      if (d.end - d.start + 1 !== span) throw Error('합산 기간이 달라요.')
      const scope = d.issue || !d.report ? null : d.report.consolidated ? '연결' : '별도'
      return [
        stock.code,
        stock.name,
        span,
        d.start,
        d.end,
        scope,
        d.sales,
        ...cashMetrics.map((key) => d.totals[key]),
        ...cashMetrics.map((key) => d.per100[key]),
        d.issue,
        d.partial,
        d.unitIssue,
        'OpenDART 연간 재무제표',
        day(updated * 1000).replaceAll('.', '-'),
        '영업현금흐름 − 유형자산 취득액',
        ...indices.map((i) => {
          const record = d.sources.find((r) => r.year === d.end - i)
          return record ? receiptUrl(record.receipt) : null
        }),
      ]
    }),
  })
}
