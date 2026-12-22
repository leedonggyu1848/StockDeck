import { api, type FlowHistory, type InvestorRankings, type Trading } from './api.ts'
import { currentPeriod, today, hasToss } from './connectionState.ts'
import { dayMs } from './series.ts'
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
function fetchFlows(code: string, oldest: number, kinds = '') {
  return api<FlowHistory>(
    'stocks/' +
      code +
      '/flows?oldest=' +
      oldest +
      '&latest=' +
      today +
      (kinds ? '&kinds=' + kinds : ''),
  )
}
const earlierFlows = new Map<string, Resource<FlowHistory>>()

export function stockFlows(code: string) {
  const flows = resource(() => fetchFlows(code, flowStart()))
  const recentFlows = resource(() => fetchFlows(code, today - 45 * dayMs))
  function flowSource(from?: number, kinds = '') {
    if (!hasToss) return flows
    const start = Math.min(flowStart(), from ?? Infinity)
    if (!kinds && start === flowStart()) return flows
    const key = [code, start, kinds].join('.')
    const current = earlierFlows.get(key)
    if (current) return current
    for (const [id, item] of earlierFlows) {
      if (earlierFlows.size < 32) break
      if (!item.active() && !item.read().loading) earlierFlows.delete(id)
    }
    const source = resource(() => fetchFlows(code, start, kinds))
    earlierFlows.set(key, source)
    return source
  }

  return { flows, recentFlows, flowSource }
}
