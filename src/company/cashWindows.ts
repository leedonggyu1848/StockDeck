import { cashSummary, type Report } from './earningsComparison.ts'

export const cashLabels = {
  net: '순이익',
  operating: '영업현금흐름',
  capex: '유형자산 취득',
  free: '잉여현금흐름',
} as const
export const cashMetrics = ['net', 'operating', 'capex', 'free'] as const
export const cashSpans = [1, 3, 5, 10] as const
export type CashSpan = (typeof cashSpans)[number]
export type CashMetric = (typeof cashMetrics)[number]
type Amount = number | null
export type CashValues = Record<CashMetric, Amount>

function sum(rows: Report[], read: (r: Report) => Amount | undefined): Amount {
  if (!rows.length) return null
  let total = 0
  for (const row of rows) {
    const value = read(row)
    if (value == null || !Number.isFinite(value)) return null
    total += value
  }
  return Number(total.toFixed(8))
}

function period(rows: Report[], end: number, span: CashSpan) {
  const start = end - span + 1
  const sources = rows.filter((r) => r.year >= start && r.year <= end)
  const report = sources.find((r) => r.year === end)
  const missing: number[] = []
  for (let year = start; year <= end; year++) {
    if (!sources.some((r) => r.year === year)) missing.push(year)
  }
  const issue = missing.length
    ? missing.join('·') + '년 연간 현금흐름 자료 없음'
    : sources.length !== span
      ? '같은 사업연도에 보고서가 두 개 이상 있어요.'
      : sources.some((r) => r.consolidated !== report?.consolidated)
        ? '연결·별도 기준이 달라요.'
        : ''
  const records = issue ? [] : sources
  const sales = sum(records, (r) => r.sales)
  const net = sum(records, (r) => r.net)
  const operating = sum(records, (r) => r.details?.operating)
  const capex = sum(records, (r) => r.details?.capex)
  const remainder = cashSummary({ operating, capex }).free
  const free = remainder === null ? null : Number(remainder.toFixed(8))
  const totals = { net, operating, capex, free }
  const per = (v: Amount) => (v !== null && sales !== null && sales > 0 ? (100 * v) / sales : null)
  const per100 = { net: per(net), operating: per(operating), capex: per(capex), free: per(free) }
  const unitIssue =
    issue ||
    (sales === null ? '매출 자료가 부족해요.' : sales <= 0 ? '매출 합계가 0 이하예요.' : '')
  const missingFields = cashMetrics
    .filter((k) => k !== 'free' && totals[k] === null)
    .map((k) => cashLabels[k])
  const partial =
    issue || !missingFields.length
      ? ''
      : missingFields.join('·') + ' 자료가 부족해 관련 수치를 비웠어요.'
  return { start, end, report, sources, issue, unitIssue, partial, sales, totals, per100 }
}

export type CashWindow = ReturnType<typeof period>

// 한 칸은 해당 연도까지의 합계다. 중간 연도가 비어도 이전 자료를 당겨 채우지 않는다.
// 2015년 이전 요약 손익에는 현금흐름이 없다. 재무상태표의 기말 잔액도 합산하지 않는다.
export function cashWindows(reports: readonly Report[], span: CashSpan) {
  const annual = reports
    .filter((r) => r.quarter == null && r.year >= 2015)
    .sort((a, b) => a.year - b.year)
  if (!annual.length) return []
  const oldest = annual[0]!.year
  const latest = annual.at(-1)!.year
  return Array.from({ length: latest - oldest + 1 }, (_, i) => period(annual, oldest + i, span))
}

export function cashPeriod({ start, end }: CashWindow) {
  return (start === end ? '' : start + '~') + end + '년'
}

// 순이익은 비교용으로 따로 둔다. 유형자산 취득액만 영업현금흐름부터 거꾸로 쌓는다.
export function cashBars(values: CashValues) {
  const { net, operating, free } = values
  const axis = [0, net ?? 0, operating ?? 0, free ?? 0]
  const low = Math.min(...axis),
    high = Math.max(...axis)
  const x = (v: number) => (high === low ? 50 : 100 * ((v - low) / (high - low)))
  const zero = x(0)
  const bars = cashMetrics.map((key) => {
    const value = values[key]
    const first = key === 'capex' ? operating : 0
    const last = key === 'capex' ? free : value
    if (first === null || last === null) return { key, value, mark: null }
    const left = x(Math.min(first, last)),
      right = x(Math.max(first, last))
    return { key, value, mark: { left, width: right - left, from: x(first), to: x(last) } }
  })
  return { zero, bars }
}
