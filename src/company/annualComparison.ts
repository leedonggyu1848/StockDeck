import type { Annual } from '../market/api.ts'
import type { Measure } from '../market/comparison.ts'
import { cashSummary } from './earningsComparison.ts'

export function comparisonYears(time: number) {
  const year = new Date(time).getUTCFullYear()
  return Array.from({ length: Math.max(0, year - 2015) }, (_, i) => year - 1 - i)
}

export function publishedAnnual(rows: readonly Annual[], year: number, through: number) {
  return rows.findLast((r) => r.year === year && r.time <= through)
}

export function annualComparison(reports: readonly (Annual | undefined)[], perHundred = false) {
  const published = reports.filter((r) => r != null)
  const mixed = new Set(published.map((r) => r.consolidated)).size > 1
  function metric(
    name: string,
    unit: Measure['unit'],
    read: (r: Annual) => number | null | undefined,
  ): Measure {
    return {
      name,
      unit,
      values: reports.map((r) => {
        const value = r && read(r)
        if (value == null || !Number.isFinite(value)) return Number.NaN
        if (unit === 'perHundred') {
          const sales = r?.sales
          return sales != null && Number.isFinite(sales) && sales > 0
            ? (value * 100) / sales
            : Number.NaN
        }
        return unit === 'amount' ? Math.round(value * 1e8) : value
      }),
    }
  }
  const amount = perHundred ? 'perHundred' : 'amount'
  const income = [
    metric('매출액', amount, (r) => r.sales),
    metric('영업이익', amount, (r) => r.profit),
    metric('순이익', amount, (r) => r.net),
  ]
  const cash = [
    metric('영업현금흐름', amount, (r) => r.details?.operating),
    metric('유형자산 취득', amount, (r) => r.details?.capex),
    metric('잉여현금흐름', amount, (r) => cashSummary(r.details ?? {}).free),
  ]
  const rows = perHundred
    ? [...income, ...cash]
    : [
        ...income,
        metric('영업이익률', 'percent', (r) => r.margin),
        metric('ROE', 'percent', (r) => r.roe),
        ...cash,
        metric('자산', 'amount', (r) => r.details?.assets),
        metric('부채', 'amount', (r) => r.details?.liabilities),
        metric('자본', 'amount', (r) => r.details?.equity),
        metric('부채비율', 'percent', (r) => cashSummary(r.details ?? {}).liabilityRatio),
        metric('EPS', 'perShare', (r) => r.eps),
        metric('BPS', 'perShare', (r) => r.bps),
        metric('주당배당금', 'perShare', (r) => r.dividend),
      ]
  return { mixed, count: published.length, rows }
}
