import type { Bounds } from './api.ts'
import { breadth } from './breadth.ts'
import type { Listing } from './catalog.ts'
import type { MarketContext } from './context.ts'
import { contributions } from './contributions.ts'
import { number } from './format.ts'
import { marketBaseline } from './marketBaseline.ts'
import { periodDates, type Session } from './sessions.ts'

type Input = {
  stocks: readonly Listing[]
  previous?: readonly Listing[]
  bounds: Bounds
  context?: MarketContext
  records?: readonly Session[]
}

export function dailyBrief({ stocks, previous, bounds, context, records }: Input) {
  const time = bounds.latest
  const active = stocks.filter((s) => !s.archived && s.quote?.time === time)
  const overall = breadth(active, '전체')
  const expected = records && periodDates(records, bounds, 1).times[0]
  const base =
    expected != null && context?.days[1] === expected && context.days[0] === time ? expected : null
  const columns = (['KOSPI', 'KOSDAQ'] as const).map((market) => {
    const summary = breadth(active, market)
    const reference =
      context && records ? marketBaseline(context, records, bounds, market, 20, summary) : null
    const weights =
      base != null && previous ? contributions(active, previous, market, time, base) : null
    const leaders = summary.stocks
      .filter((s) => s.quote!.volume > 0 && s.quote!.amount > 0)
      .toSorted((a, b) => b.quote!.amount - a.quote!.amount || a.code.localeCompare(b.code))
      .slice(0, 5)
    return { market, summary, leaders, reference, weights: weights?.rows.length ? weights : null }
  })
  return {
    time,
    overall,
    columns,
    heading: heading(overall, columns[0]!.summary, columns[1]!.summary),
  }
}

type Summary = ReturnType<typeof breadth>
function heading(all: Summary, main: Summary, other: Summary) {
  if (!all.count) return '등락률을 확인한 거래 종목이 없어요.'
  const spread = main.advance - other.advance
  if (!Number.isFinite(spread))
    return '등락률이 있는 ' + number(all.count) + '종목 중 ' + number(all.up) + '종목이 올랐어요.'
  if (Math.abs(spread) < 1e-10) return '두 시장의 상승 종목 비율이 같아요.'
  if (Math.abs(spread) < 0.05) return '두 시장의 상승 종목 비율 차이는 0.1%p 미만이에요.'
  return (
    '상승 종목 비율은 ' +
    (spread > 0 ? 'KOSPI가 KOSDAQ보다 ' : 'KOSDAQ이 KOSPI보다 ') +
    Math.abs(spread).toFixed(1) +
    '%p 높아요.'
  )
}

export type DayBrief = ReturnType<typeof dailyBrief>
export type MarketColumn = DayBrief['columns'][number]
