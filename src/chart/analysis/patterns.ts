import { findListing, listings } from '../../market/catalog.ts'
import { marketBars } from '../../market/history.ts'
import type { Bar, Interval } from '../../market/series.ts'
import { mean, rate, type Period } from './stats.ts'

export type Query = {
  code: string
  interval: Interval
  adjusted: boolean
  range: Period
  all: boolean
  horizon: number
  volumeWeight: number
}
export type Match = {
  code: string
  from: number
  to: number
  score: number
  price: number
  volume: number
  total?: number
  sample?: { time: number; close: number }[]
  forward: number
}
function logs(bars: readonly Bar[]) {
  return {
    price: bars.map((b) => Math.log(b.close)),
    volume: bars.map((b) => Math.log1p(b.volume)),
  }
}

// 기준 구간과 모든 후보의 가격 수준과 거래량 단위가 달라도 모양을 비교할 수 있도록 표준화한다.
function normalized(data: number[]) {
  const center = mean(data)
  const shifted = data.map((v) => v - center)
  const norm = Math.sqrt(shifted.reduce((s, v) => s + v * v, 0))
  return norm ? shifted.map((v) => v / norm) : shifted
}

export function correlation(target: readonly number[], values: readonly number[], offset = 0) {
  const n = target.length
  if (!n || n + offset > values.length) return 0
  let sum = 0,
    squares = 0,
    dot = 0
  const origin = values[offset] ?? 0
  for (let j = 0; j < n; j++) {
    const v = (values[offset + j] ?? 0) - origin
    sum += v
    squares += v * v
    dot += v * (target[j] ?? 0)
  }
  const norm = Math.sqrt(Math.max(0, squares - (sum * sum) / n))
  return norm ? Math.max(-1, Math.min(1, dot / norm)) : 0
}
export function pearson(a: readonly number[], b: readonly number[]) {
  return correlation(normalized([...a]), b)
}

export function searchPatterns(query: Query) {
  const {
    code,
    range: [start, end],
    horizon,
    interval,
    adjusted,
    volumeWeight: weight,
  } = query
  const stock = findListing(code)
  if (!stock || start < 0 || horizon < 1 || end - start < 4 || weight < 0 || weight > 1) return []
  const data = marketBars(stock, interval, adjusted)
  if (end >= data.length) return []
  const reference = logs(data.slice(start, end + 1))
  const n = reference.price.length
  const price = normalized(reference.price),
    volume = normalized(reference.volume)
  const candidates: Match[] = []
  for (const listing of query.all ? listings : [stock]) {
    const bars = marketBars(listing, interval, adjusted)
    const values = logs(bars)
    for (let from = 0; from + n + horizon <= bars.length; from++) {
      const to = from + n - 1
      const last = bars[to],
        future = bars[to + horizon]
      // 후보의 사후 수익률까지 선택 시작일 이전에 확정된 사례만 비교한다.
      if (!last || !future || future.time >= (data[start]?.time ?? 0)) break
      const p = correlation(price, values.price, from)
      const v = correlation(volume, values.volume, from)
      const score = 100 * ((1 - weight) * p + weight * v)
      if (score <= 0) continue
      candidates.push({
        code: listing.code,
        from,
        to,
        price: p,
        volume: v,
        score,
        forward: rate(last.close, future.close),
      })
    }
  }
  const result: Match[] = []
  candidates.sort((a, b) => b.score - a.score)
  for (const candidate of candidates) {
    if (
      result.some(
        (other) =>
          other.code === candidate.code && other.from <= candidate.to && candidate.from <= other.to,
      )
    )
      continue
    result.push(candidate)
    if (result.length === 30) break
  }
  return result
}
