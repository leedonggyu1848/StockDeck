import type { Listing } from './catalog.ts'
import { listedChange, type Market } from './rankings.ts'

export const bands = [
  '−5% 이하',
  '−5 ~ −2',
  '−2 ~ 0',
  '보합',
  '0 ~ +2',
  '+2 ~ +5',
  '+5% 이상',
] as const
export const limits = [
  '−5% 이하',
  '−5% 초과 −2% 이하',
  '−2% 초과 0% 미만',
  '0%',
  '0% 초과 +2% 미만',
  '+2% 이상 +5% 미만',
  '+5% 이상',
] as const

export function bandIndex(rate: number) {
  if (!Number.isFinite(rate)) return -1
  if (rate === 0) return 3
  const distance = Math.abs(rate) >= 5 ? 3 : Math.abs(rate) >= 2 ? 2 : 1
  return 3 + Math.sign(rate) * distance
}

export function median(values: readonly number[]) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (!sorted.length) return Number.NaN
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

// 종가 등락률 분포는 거래가 있고 등락률이 공표된 종목만 사용한다.
// 거래대금은 등락률 누락 여부와 관계없이 합산한다.
export function breadth(list: readonly Listing[], market: Market) {
  const stocks = list.filter((s) => !s.archived && (market === '전체' || s.market === market))
  const bins = bands.map(() => 0)
  const rates: number[] = []
  const amounts: number[] = []
  let idle = 0
  for (const stock of stocks) {
    const q = stock.quote
    if (q && q.volume === 0) {
      idle++
      continue
    }
    if (q && Number.isFinite(q.amount)) amounts.push(q.amount)
    const rate = listedChange(stock)
    const bin = bandIndex(rate)
    if (bin < 0) continue
    bins[bin] = bins[bin]! + 1
    rates.push(rate)
  }
  const up = rates.filter((v) => v > 0).length
  const flat = bins[3]!
  const amount = amounts.length ? amounts.reduce((a, b) => a + b, 0) : Number.NaN
  const leaders = amounts
    .sort((a, b) => b - a)
    .slice(0, 5)
    .reduce((a, b) => a + b, 0)
  return {
    stocks,
    bins,
    count: rates.length,
    up,
    flat,
    down: rates.length - up - flat,
    idle,
    missing: stocks.length - idle - rates.length,
    median: median(rates),
    advance: rates.length ? (up * 100) / rates.length : Number.NaN,
    amount,
    concentration: amount > 0 && amounts.length > 5 ? (100 * leaders) / amount : Number.NaN,
  }
}
