import { eok, number } from '../market/format.ts'
import { earningsChange, previousReport, type Report } from './earningsComparison.ts'

export const periods = ['연간', '분기', '최근 4분기'] as const
export type ReportPeriod = (typeof periods)[number]

export const measures = ['sales', 'profit', 'net', 'margin'] as const
export type ReportMetric = (typeof measures)[number]
export const reportLabels = {
  sales: '매출액',
  profit: '영업이익',
  net: '순이익',
  margin: '영업이익률',
} as const

export function reportValue(field: ReportMetric, value: number | null, full = false) {
  if (value == null || !Number.isFinite(value)) return '—'
  if (field === 'margin') return value.toFixed(2) + '%'
  if (value !== 0 && Math.abs(value) < 0.005) return number(value * 10000) + '만원'
  if (full || (value !== 0 && Math.abs(value) < 1))
    return value.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + '억원'
  return eok(value)
}

export function reportCell(reports: readonly Report[], report: Report, metric: ReportMetric) {
  const previous = previousReport(reports, report, '전년 동기')
  const comparable = previous && previous.consolidated === report.consolidated
  const value = report[metric]
  const change = comparable
    ? earningsChange(value, previous[metric], metric === 'net' ? 'profit' : metric)
    : null
  const reason = !previous
    ? '전년 자료 없음'
    : !comparable
      ? '연결·별도 기준 다름'
      : !change
        ? '공시 값 부족'
        : ''
  return { report, metric, previous, value, change, reason }
}
export type ReportCell = ReturnType<typeof reportCell>

// 연간은 열마다 다른 지표, 분기와 최근 4분기는 같은 지표의 1~4분기다.
// 빠진 분기나 연도 때문에 비교 대상이 한 칸씩 밀리지 않게 실제 회계 기간으로 배치한다.
export function reportMatrix(
  reports: readonly Report[],
  metric: ReportMetric,
  scope = reports.at(-1)?.consolidated,
) {
  const quarterly = reports.some((r) => r.quarter != null)
  const available = reports.map((r) => r.year)
  const latest = Math.max(...available)
  const years = reports.length
    ? Array.from({ length: latest - Math.min(...available) + 1 }, (_, i) => latest - i)
    : []
  const rows = years.map((year) => {
    const periods = reports.filter((r) => r.year === year)
    const cells = measures.map((field, i) => {
      const report = periods.find((r) => r.quarter === (quarterly ? i + 1 : undefined))
      return report ? reportCell(reports, report, quarterly ? metric : field) : null
    })
    return { year, cells }
  })
  const slots = rows.flatMap((r) => r.cells).filter((c) => c !== null)
  const peak = (field: ReportMetric) =>
    Math.max(
      0,
      ...slots
        .filter(
          (c) =>
            c.report.consolidated === scope &&
            c.metric === field &&
            c.value != null &&
            Number.isFinite(c.value),
        )
        .map((c) => Math.abs(c.value!)),
    )
  const mixed = new Set(reports.map((r) => r.consolidated)).size > 1
  return {
    rows,
    slots,
    mixed,
    quarterly,
    columns: measures.map((key, i) => (quarterly ? i + 1 + '분기' : reportLabels[key])),
    peaks: {
      sales: peak('sales'),
      profit: peak('profit'),
      net: peak('net'),
      margin: peak('margin'),
    },
  }
}
