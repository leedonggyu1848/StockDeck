import { api, type FlowHistory, type InvestorRankings, type Trading } from './api.ts'
import { currentPeriod, today, hasToss } from './connectionState.ts'
import { barEnd, dayMs, isIntraday, tradingDay, type Bar, type Interval } from './series.ts'
import { fetchFlows } from './flowHistory.ts'
import { resource, type Resource } from './resource.ts'

export const investorRankings = resource(() => api<InvestorRankings>('rankings/investors'))
const marketInvestors = (market: string) =>
  resource(() => api<Trading>('markets/' + market + '/investors'))
export const investorMarkets = {
  KOSPI: marketInvestors('KOSPI'),
  KOSDAQ: marketInvestors('KOSDAQ'),
}

function flowStart() {
  return Math.min(currentPeriod().oldest, today - 45 * dayMs)
}
const earlierFlows = new Map<string, Resource<FlowHistory>>()

export function stockFlows(code: string) {
  const flows = resource<FlowHistory>((progress) =>
    fetchFlows(code, { oldest: flowStart(), latest: today }, '', progress),
  )
  const recentFlows = resource(() =>
    fetchFlows(code, { oldest: today - 45 * dayMs, latest: today }),
  )
  function flowSource(from?: number, kinds = '', latest = today) {
    if (!hasToss) return flows
    const oldest = Math.max(0, from ?? flowStart())
    if (!kinds && oldest === flowStart() && latest === today) return flows
    const key = [code, oldest, latest, kinds].join('.')
    const current = earlierFlows.get(key)
    if (current) return current
    for (const [id, item] of earlierFlows) {
      if (earlierFlows.size < 32) break
      if (!item.active() && !item.read().loading) earlierFlows.delete(id)
    }
    const source = resource<FlowHistory>((progress) =>
      fetchFlows(code, { oldest, latest }, kinds, progress),
    )
    earlierFlows.set(key, source)
    return source
  }

  function chartFlows(bars: readonly Bar[], interval: Interval, kinds: string) {
    const first = bars[0],
      last = bars.at(-1)
    if (!kinds || !first || !last || !hasToss) return flows
    // 분봉은 전일 확정치와 기존 누적 수급의 시작일을 유지한다.
    const start = tradingDay(first.time)
    return flowSource(
      isIntraday(interval) ? Math.min(flowStart(), start - 45 * dayMs) : start,
      kinds,
      Math.min(today, tradingDay(barEnd(last))),
    )
  }
  return { flows, recentFlows, flowSource, chartFlows }
}
