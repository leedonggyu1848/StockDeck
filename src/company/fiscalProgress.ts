import { earningsChange, type Report } from './earningsComparison.ts'
import { reportLabels, type ReportMetric } from './reportMatrix.ts'

type Amount = 'sales' | 'profit' | 'net'
type Value = number | null
type Fields = Record<ReportMetric, Value>
type QuarterSource = {
  q: number
  row?: Report
  issue: string
}

const precision = (value: number) => Number(value.toFixed(8))
const valid = (n: Value): n is number => n != null && Number.isFinite(n)
export const spanLabel = (end: number) => (end === 1 ? '1분기' : '1~' + end + '분기')

function sum(slots: readonly QuarterSource[], field: Amount): Value {
  let total = 0
  for (const slot of slots) {
    if (!slot.row || slot.issue) return null
    const value = slot.row[field]
    if (!valid(value)) return null
    total += value
  }
  return Number.isFinite(total) ? precision(total) : null
}

// 금액은 같은 사업연도에 속하는 개별 분기부터 합친다. 이익률은 두 합계로 다시 구한다.
function aggregate(slots: QuarterSource[]) {
  const sales = sum(slots, 'sales')
  const profit = sum(slots, 'profit')
  const net = sum(slots, 'net')
  const margin = sales != null && sales > 0 && profit != null ? (100 * profit) / sales : null
  const fields: Fields = { sales, profit, net, margin }
  const issues = slots.filter((s) => s.issue).map((s) => s.q + '분기 ' + s.issue)
  const time = issues.length ? null : Math.max(...slots.map((s) => s.row!.time))
  return { slots, fields, issue: issues.join(' · '), time }
}
export type PeriodTotal = ReturnType<typeof aggregate>

export function missingTotal(total: PeriodTotal, key: ReportMetric) {
  if (total.issue) return total.issue
  if (valid(total.fields[key])) return ''
  if (key === 'margin' && total.fields.sales != null && total.fields.sales <= 0)
    return '매출 합계 0 이하'
  const fields: ReportMetric[] = key === 'margin' ? ['sales', 'profit'] : [key]
  const missing = total.slots.flatMap((s) =>
    fields.filter((f) => !valid(s.row![f])).map((f) => s.q + '분기 ' + reportLabels[f]),
  )
  return (missing.join(' · ') || reportLabels[key]) + ' 자료 부족'
}

function rowFor(reports: readonly Report[], year: number, end: number, consolidated: boolean) {
  const steps = Array.from({ length: end }, (_, i): QuarterSource => {
    const q = i + 1
    const matches = reports.filter((r) => r.year === year && r.quarter === q)
    const row = matches.length === 1 ? matches[0] : undefined
    const issue =
      matches.length > 1
        ? '자료 중복'
        : !row
          ? '자료 없음'
          : row.consolidated !== consolidated
            ? '연결·별도 기준 다름'
            : ''
    return { q, row, issue }
  })
  const periods = steps.map((s, i) => ({
    q: s.q,
    report: s.row,
    single: aggregate([s]),
    cumulative: aggregate(steps.slice(0, i + 1)),
  }))
  return { year, periods, total: periods.at(-1)!.cumulative }
}

export function comparePeriods(current: PeriodTotal, past: PeriodTotal, key: ReportMetric) {
  const issue = missingTotal(current, key),
    priorIssue = missingTotal(past, key)
  const latest = current.fields[key],
    previous = past.fields[key]
  const result = earningsChange(latest, previous, key === 'net' ? 'profit' : key)
  const difference = result ? precision(result.diff) : null
  return { latest, previous, issue, priorIssue, difference, label: result?.label ?? '' }
}

export function fiscalProgress(reports: readonly Report[], target: Report) {
  const { year, quarter: end, consolidated } = target
  if (!end || !Number.isInteger(end) || end < 1 || end > 4) throw Error('비교할 분기를 고르세요.')
  const years = reports.filter((r) => r.quarter != null).map((r) => r.year)
  const oldest = Math.max(year - 4, Math.min(year - 1, ...years))
  const annual = Array.from({ length: year - oldest + 1 }, (_, i) =>
    rowFor(reports, oldest + i, end, consolidated),
  )
  const current = annual.at(-1)!,
    prior = annual.at(-2)!
  const pairs = current.periods.map((part, i) => ({ part, before: prior.periods[i]! }))
  return { year, end, consolidated, annual, current, prior, pairs }
}
export type FiscalProgress = ReturnType<typeof fiscalProgress>

export function progressDetails(data: FiscalProgress, key: ReportMetric) {
  const result = comparePeriods(data.current.total, data.prior.total, key)
  const rows = data.pairs.map(({ part, before }) => ({
    quarter: part.q,
    single: comparePeriods(part.single, before.single, key),
    cumulative: comparePeriods(part.cumulative, before.cumulative, key),
  }))
  const comparable = rows.filter((r) => r.single.difference != null)
  const up = comparable.filter((r) => r.single.difference! > 0)
  const down = comparable.filter((r) => r.single.difference! < 0)
  const peak = Math.max(0, ...comparable.map((r) => Math.abs(r.single.difference!)))
  const largest = peak ? comparable.filter((r) => Math.abs(r.single.difference!) === peak) : []
  return { result, rows, count: comparable.length, up: up.length, down: down.length, largest }
}
