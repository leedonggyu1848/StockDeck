import { peerReturns } from '../market/activity.ts'
import type { Annual } from '../market/api.ts'
import type { Listing } from '../market/catalog.ts'
import { multiple, type MarketContext } from '../market/context.ts'
import { number, percent } from '../market/format.ts'
import { cashSummary, earningsChange } from './earningsComparison.ts'

// 같은 사업연도에 정정본이 있으면 시세일까지 공개된 마지막 자료를 사용한다.
export function briefReports(reports: readonly Annual[], through: number) {
  const years = new Map<number, Annual>()
  for (const r of reports) {
    if (r.time <= through && r.time >= (years.get(r.year)?.time ?? 0)) years.set(r.year, r)
  }
  if (!years.size) return null
  const newest = Math.max(...years.keys())
  const end = years.get(newest)!
  const first = Math.max(newest - 4, Math.min(...years.keys()))
  const rows = Array.from({ length: newest - first + 1 }, (_, i) => {
    const year = first + i
    const original = years.get(year)
    const mixed = !!original && original.consolidated !== end.consolidated
    const report = mixed ? undefined : original
    const free = report && year >= 2015 ? cashSummary(report.details ?? {}).free : null
    return { year, report, mixed, free }
  })
  const previous = rows.at(-2)?.report
  const change = previous
    ? {
        sales: earningsChange(end.sales, previous.sales, 'sales'),
        profit: earningsChange(end.profit, previous.profit, 'profit'),
        margin: earningsChange(end.margin, previous.margin, 'margin'),
      }
    : null
  const perHundred = (v: number | null | undefined) =>
    end.sales != null && end.sales > 0 && v != null && Number.isFinite(v)
      ? (v * 100) / end.sales
      : null
  const cash = rows.at(-1)!.free
  return { end, rows, change, net: perHundred(end.net), free: perHundred(cash) }
}

function relation(gap: number) {
  const absolute = Math.abs(gap)
  if (absolute < 1e-10) return '과 같아요.'
  if (absolute < 0.005) return '과의 차이가 0.01%p 미만이에요.'
  return '보다 ' + absolute.toFixed(2) + '%p ' + (gap > 0 ? '높아요.' : '낮아요.')
}

export function briefMarket(stock: Listing, list: readonly Listing[], context: MarketContext) {
  const rows = peerReturns(stock, list, context)
  if (!rows.length) return null
  const activity = context.activity[stock.code]
  const month = rows.find((r) => r.n === 20)!
  const signal = activity?.trend20Bps
  const trend =
    signal?.length === 21 &&
    signal[0] === 0 &&
    signal.every(Number.isSafeInteger) &&
    month.base != null &&
    Math.abs(signal[20]! - month.rate * 100) <= 0.500001
      ? signal.map((v, i) => ({ time: context.days[20 - i]!, value: v / 100 }))
      : null
  const gap = month.gap
  const intro = '20거래일 등락률은 ' + percent(month.rate) + '예요.'
  const compare = stock.market + ' ' + number(month.count) + '종목 중앙값'
  const heading =
    !Number.isFinite(gap) || month.count < 2 ? null : intro + ' ' + compare + relation(gap)
  const ratio = multiple(stock.quote!.amount, activity?.meanAmount)
  return { rows, trend, heading, ratio, rebase: activity?.rebase }
}
export type BriefMarket = NonNullable<ReturnType<typeof briefMarket>>
export type BriefReports = NonNullable<ReturnType<typeof briefReports>>
