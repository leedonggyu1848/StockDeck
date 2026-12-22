import { useEffect, useMemo } from 'react'
import type { Listing } from '../market/catalog.ts'
import { dayMs, type Bar } from '../market/series.ts'
import { getBars, hasMoreFilings, hasToss, recentFilingStart, resources } from '../market/data.ts'
import { useFilingArchives, useResource, type StockData } from '../market/useData.ts'
import { eventsFor } from '../chart/events/events.ts'
import { defaultEvents } from '../chart/events/model.ts'
import {
  flowKinds,
  groups,
  history,
  indicatorFlowKinds,
  sampleHistory,
  type Basis,
  type Key,
} from './indicators.ts'

function unavailable(state: { error?: string; loading: boolean; data?: unknown }) {
  if (state.error) return '조회 실패'
  if (state.loading || !state.data) return '조회 중…'
  return '선택 기간 미제공'
}

export function indicatorPeriod(daily: readonly Bar[], years: number) {
  const latest = daily.at(-1)?.time ?? 0
  const end = new Date(latest)
  end.setUTCFullYear(end.getUTCFullYear() - years)
  const start = years ? end.getTime() : -Infinity
  // 전년 비교는 1년 전 기준일에서 휴장일을 고려해 7일 전까지 찾는다.
  const oldest = Math.max(daily[0]?.time ?? 0, start - 374 * dayMs)
  return { start, oldest, latest, bars: daily.filter((b) => b.time >= oldest) }
}

export function useIndicatorData(
  stock: Listing,
  data: StockData,
  basis: Basis,
  years: number,
  keys: Key[],
) {
  const daily = data.candles.data?.get('일') ?? getBars(stock)
  const { bars, start, oldest, latest } = useMemo(
    () => indicatorPeriod(daily, years),
    [daily, years],
  )
  const kinds = indicatorFlowKinds(keys)
  const showFlows = !!stock.quote && hasToss && !stock.archived && !!kinds && bars.length > 0
  const sources = resources(stock.code)
  const showRank = !!stock.quote && keys.includes('rank') && bars.length > 0
  const ranks = useResource(sources.capitalRanks({ oldest, latest }), showRank)
  const flow = useResource(
    showFlows ? sources.flowSource(oldest, kinds, latest) : sources.flows,
    showFlows,
  )
  const records = showFlows ? flow.data?.records : undefined
  const load = data.quarters.load
  useEffect(() => {
    if (stock.quote) load()
  }, [stock.quote, load])
  const annual = data.financials.data?.data
  const quarters = data.quarters.data?.data
  const rows = useMemo(() => {
    if (stock.quote)
      return history({
        bars,
        annual: annual ?? [],
        quarters: quarters ?? [],
        flows: records,
        basis,
        start,
        ranks: showRank ? new Map(ranks.data) : undefined,
      })
    return sampleHistory(stock, bars, basis, start)
  }, [bars, stock, annual, quarters, basis, start, records, showRank, ranks.data])
  const { years: archives, archived } = useFilingArchives(stock, rows[0]?.time, rows.at(-1)?.time)
  const full =
    !!stock.quote && latest >= recentFilingStart && hasMoreFilings(data.profile.data?.data)
  const loadRecent = full ? data.filings.load : undefined
  useEffect(() => {
    loadRecent?.()
  }, [loadRecent])
  const events = useMemo(
    () =>
      !rows.length
        ? []
        : eventsFor(stock, daily.slice(-rows.length), '일', false, defaultEvents, archived).filter(
            (e) => e.kind !== '뉴스' && e.time >= rows[0]!.time && e.time <= rows.at(-1)!.time,
          ),
    // eventsFor가 읽는 기업 개요와 공시 캐시도 변경을 구독한다.
    // oxlint-disable-next-line react/exhaustive-deps
    [rows, stock, daily, data.profile.data, data.filings.data, archived],
  )

  const flowBlocked =
    stock.quote && kinds
      ? stock.archived
        ? '보관 종목 수급 미지원'
        : !hasToss
          ? '토스증권 연결 필요'
          : null
      : null
  function emptyReason(key: Key) {
    if (!stock.quote) return '선택 기간 미제공'
    const kind = flowKinds[key]
    if (kind) {
      if (flowBlocked) return flowBlocked
      if (!flow.loading && flow.data?.failedKinds?.includes(kind)) return '조회 실패'
      return unavailable(flow)
    }
    if (key === 'rank') return unavailable(ranks)
    if (groups['시장']!.includes(key)) return unavailable(data.candles)
    const income = [
      'sales',
      'profit',
      'net',
      'margin',
      'netMargin',
      'salesGrowth',
      'profitGrowth',
    ].includes(key)
    return unavailable(income && basis !== '연간' ? data.quarters : data.financials)
  }
  return {
    rows,
    events,
    archives,
    full,
    showFlows,
    flow,
    showRank,
    ranks,
    flowBlocked,
    emptyReason,
  }
}
