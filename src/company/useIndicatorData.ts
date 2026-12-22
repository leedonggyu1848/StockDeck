import { useEffect, useMemo } from 'react'
import type { Listing } from '../market/catalog.ts'
import { dayMs } from '../market/series.ts'
import { getBars, hasToss, resources } from '../market/data.ts'
import { useResource, type StockData } from '../market/useData.ts'
import { eventsFor } from '../chart/events/events.ts'
import { defaultEvents } from '../chart/events/model.ts'
import { history, sampleHistory, type Basis, type Key } from './indicators.ts'

export function useIndicatorData(
  stock: Listing,
  data: StockData,
  basis: Basis,
  years: number,
  keys: Key[],
) {
  const showFlows = !!stock.quote && hasToss && !stock.archived
  const showRank = !!stock.quote && keys.includes('rank')
  const ranks = useResource(resources(stock.code).capitalRanks, showRank)
  const flow = useResource(resources(stock.code).flows, showFlows)
  const load = data.quarters.load
  useEffect(() => {
    if (stock.quote) load()
  }, [stock.quote, load])
  const daily = getBars(stock)
  const annual = data.financials.data?.data
  const quarters = data.quarters.data?.data
  const rows = useMemo(() => {
    const end = new Date(daily.at(-1)?.time ?? 0)
    end.setUTCFullYear(end.getUTCFullYear() - years)
    const start = years ? end.getTime() : -Infinity
    const bars = daily.filter((b) => b.time >= start - 374 * dayMs)
    if (stock.quote)
      return history({
        bars,
        annual: annual ?? [],
        quarters: quarters ?? [],
        flows: flow.data?.records,
        basis,
        start,
        ranks: new Map(ranks.data),
      })
    return sampleHistory(stock, bars, basis, start)
  }, [daily, stock, annual, quarters, basis, years, flow.data, ranks.data])
  const events = useMemo(
    () =>
      !rows.length
        ? []
        : eventsFor(stock, daily.slice(-rows.length), '일', false, defaultEvents).filter(
            (e) => e.kind !== '뉴스' && e.time >= rows[0]!.time && e.time <= rows.at(-1)!.time,
          ),
    // eventsFor가 읽는 기업 개요와 공시 캐시도 변경을 구독한다.
    // oxlint-disable-next-line react/exhaustive-deps
    [rows, stock, daily, data.profile.data, data.filings.data],
  )

  return { rows, events, showFlows, flow, showRank, ranks }
}
