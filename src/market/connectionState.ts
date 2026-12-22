import type { Bounds } from './api.ts'
import type { Listing } from './catalog.ts'
import {
  dayMs,
  isIntraday,
  tradingDay,
  usesToss,
  resolvePriceBasis,
  pricing,
  type Pricing,
  type Interval,
} from './series.ts'

let period: Bounds
export let hasToss = false
export function initializeMarket(config: { period: Bounds; hasToss: boolean }) {
  period = config.period
  hasToss = config.hasToss
}
// 연결 상태는 종목 목록을 받은 뒤에 결정된다. 예시 시세도 수정주가가 기본이다.
export function defaultAdjusted(stock: Listing) {
  return !stock.quote || hasToss
}
export function currentPeriod() {
  return period
}

export const firstMinuteDay = Date.UTC(2022, 10, 23)
export const today = tradingDay(Date.now())
export const recentMinutes = { oldest: today - 6 * dayMs, latest: today }
export function seriesPeriod(interval: Interval, choice: boolean | Pricing, selected?: Bounds) {
  if (isIntraday(interval)) return selected ?? recentMinutes
  // 통합 일봉은 KRX 저장 기간과 독립적으로 서버가 허용하는 첫날부터 조회한다.
  return usesToss(interval, choice) ? { oldest: 0, latest: today } : period
}

export function sourceLabel(interval: Interval, choice: boolean | Pricing, stock?: Listing) {
  if (stock && !stock.quote) return pricing(choice).adjusted ? '예시 수정주가' : '예시 원주가'
  switch (resolvePriceBasis(interval, choice)) {
    case 'krx-raw':
      return 'KRX 원주가'
    case 'toss-raw':
      return '토스 통합 · 원주가'
    case 'toss-adjusted':
      return '토스 통합 · 수정주가'
  }
}
