import type { Annual, Earnings, Quarter } from '../market/api.ts'
export type Report = Earnings & Pick<Annual, 'details'> & { quarter?: Quarter['quarter'] }
export const reportLabel = (r: Report) =>
  r.year + '년' + (r.quarter ? ' ' + r.quarter + '분기' : '')
export type Basis = '전년 동기' | '직전 분기'
export function previousReport(rows: readonly Report[], target: Report, basis: Basis) {
  const previousQuarter = basis === '직전 분기' && target.quarter != null
  const year = previousQuarter && target.quarter !== 1 ? target.year : target.year - 1
  const quarter = previousQuarter
    ? target.quarter === 1
      ? 4
      : target.quarter! - 1
    : target.quarter
  return rows.find((r) => r.year === year && r.quarter === quarter)
}

export function earningsChange(
  value: number | null,
  previous: number | null,
  kind: 'profit' | 'sales' | 'margin',
) {
  if (value == null || previous == null || !Number.isFinite(value) || !Number.isFinite(previous))
    return null
  const diff = value - previous
  const result = (label: string) => ({ diff, label })
  if (kind === 'margin') return result((diff > 0 ? '+' : '') + diff.toFixed(2) + '%p')
  if (!diff) return result('변동 없음')
  if (kind === 'profit') {
    if (previous < 0 && value > 0) return result('흑자 전환')
    if (previous > 0 && value < 0) return result('적자 전환')
    if (previous < 0 && value < 0) return result(diff > 0 ? '적자 축소' : '적자 확대')
    if (!value) return result('손익분기')
    if (!previous) return result(value > 0 ? '흑자 발생' : '적자 발생')
  }
  if (previous <= 0) return result('증감률 제외')
  return result((diff > 0 ? '+' : '') + ((diff * 100) / previous).toFixed(1) + '%')
}

export function cashSummary(details: NonNullable<Annual['details']>) {
  const { operating, capex, liabilities, equity } = details
  return {
    free: operating != null && capex != null ? operating - capex : null,
    liabilityRatio:
      liabilities != null && equity != null && equity > 0 ? (100 * liabilities) / equity : null,
  }
}
