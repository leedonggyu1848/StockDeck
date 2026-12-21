import type { Listing } from './catalog.ts'
import { aggregate, dayMs, isIntraday, minuteMs, type Bar, type Interval } from './series.ts'

// 고정된 가상 세션. 주말만 제외하며 실제 휴장일, 상장일, 호가 단위를 재현하지 않는다.
export const sampleEnd = Date.UTC(2026, 10, 30)

function randomSequence(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
}

function dailyBars(stock: Listing): Bar[] {
  const random = randomSequence(Number(stock.code) + 17)
  const result: Bar[] = []
  let close = stock.price
  const unit = stock.price >= 50000 ? 100 : 10
  const round = (v: number) => Math.max(unit, Math.round(v / unit) * unit)
  const activity = Math.sqrt(stock.capitalization) * 6200
  for (let time = sampleEnd; result.length < 2600; time -= dayMs) {
    const weekday = new Date(time).getUTCDay()
    if (weekday === 0 || weekday === 6) continue
    const i = result.length
    const drift = 0.00035 + 0.006 * Math.sin(i * 0.15) + 0.003 * Math.sin(i * 0.055)
    const previous =
      i === 0 ? stock.previous : round(close * Math.exp((random() + random() - 1) * 0.038 - drift))
    const open = round(previous * (1 + (random() - 0.5) * 0.012))
    result.push({
      time,
      open,
      close,
      high: round(Math.max(open, close) * (1 + random() * 0.013)),
      low: round(Math.min(open, close) * (1 - random() * 0.013)),
      volume: Math.round(
        activity * (0.48 + random() ** 3 * 1.35 + Math.abs(close / previous - 1) * 20),
      ),
    })
    close = previous
  }
  return result.reverse()
}

function intradayBars(daily: readonly Bar[], stock: Listing, step: number) {
  const random = randomSequence(Number(stock.code) + 53)
  const count = 390 / step
  return daily.slice(-40).flatMap((day) => {
    let open = day.open
    const highIndex = Math.floor(random() * count)
    const lowIndex = Math.floor(random() * count)
    // 장 초반과 마감의 거래량을 키우되 일봉의 총 거래량은 정확히 보존한다.
    const weights = Array.from(
      { length: count },
      (_, i) => (0.6 + random()) * (1 + 3 * ((2 * i) / (count - 1) - 1) ** 4),
    )
    const total = weights.reduce((sum, weight) => sum + weight, 0)
    let cumulative = 0
    return weights.map((weight, i) => {
      const before = Math.round((day.volume * cumulative) / total)
      cumulative += weight
      const range = day.high - day.low
      const close =
        i === count - 1
          ? day.close
          : Math.round(
              Math.min(
                day.high,
                Math.max(
                  day.low,
                  open + (day.close - open) / (count - i) + (random() - 0.5) * range * 0.18,
                ),
              ),
            )
      const bar: Bar = {
        time: day.time + i * step * minuteMs,
        open,
        close,
        high:
          i === highIndex
            ? day.high
            : Math.min(day.high, Math.max(open, close) + Math.round(random() * range * 0.04)),
        low:
          i === lowIndex
            ? day.low
            : Math.max(day.low, Math.min(open, close) - Math.round(random() * range * 0.04)),
        volume: Math.round((day.volume * cumulative) / total) - before,
      }
      open = close
      return bar
    })
  })
}

const cache = new Map<string, readonly Bar[]>()
export function getBars(stock: Listing, interval: Interval = '일'): readonly Bar[] {
  if (stock.quote) throw Error('실제 종목에 예시 봉을 생성할 수 없어요.')
  const key = stock.code + interval
  const cached = cache.get(key)
  if (cached) return cached
  const bars =
    interval === '일'
      ? dailyBars(stock)
      : interval === '5분' || interval === '1분'
        ? intradayBars(getBars(stock), stock, interval === '1분' ? 1 : 5)
        : aggregate(getBars(stock, isIntraday(interval) ? '5분' : '일'), interval)
  cache.set(key, bars)
  return bars
}
