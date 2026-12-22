import type { Bar } from '../../market/series.ts'
import { tradingDay } from '../../market/history.ts'
import { ema, sma, type Series } from './averages.ts'

export function smooth(
  data: Series,
  n: number,
  kind: 'weighted' | 'mean' | 'wilder' = 'mean',
): Series {
  let total = 0,
    weighted = 0,
    valid = 0,
    previous: number | null = null
  return data.map((v, i) => {
    if (v === null) {
      valid = weighted = total = 0
      previous = null
      return null
    }
    if (kind === 'wilder' && previous !== null) {
      previous = (previous * (n - 1) + v) / n
      return previous
    }
    if (valid >= n) {
      weighted -= total
      total -= data[i - n]!
    }
    total += v
    weighted += v * Math.min(++valid, n)
    if (valid < n) return null
    if (valid % (4 * n) === 0) {
      total = weighted = 0
      for (let j = 0; j < n; j++) {
        const value = data[i - j]!
        total += value
        weighted += value * (n - j)
      }
    }
    previous = kind === 'weighted' ? weighted / ((n * (n + 1)) / 2) : total / n
    return previous
  })
}

export function pair(a: Series, b: Series, fn: (a: number, b: number) => number): Series {
  return a.map((v, i) => {
    const y = b[i]
    if (v === null || y == null) return null
    const result = fn(v, y)
    return Number.isFinite(result) ? result : null
  })
}
export function lag(a: Series, n: number): Series {
  return a.map((_, i) => a[i - n] ?? null)
}
export function hull(data: Series, n: number) {
  return smooth(
    pair(
      smooth(data, Math.max(1, Math.floor(n / 2)), 'weighted'),
      smooth(data, n, 'weighted'),
      (x, y) => 2 * x - y,
    ),
    Math.round(Math.sqrt(n)),
    'weighted',
  )
}
export function extrema(data: Series, n: number, op: 'min' | 'max') {
  const queue = new Int32Array(n)
  let start = 0,
    end = 0,
    valid = 0
  return data.map((v, i) => {
    if (v === null) {
      start = end = valid = 0
      return null
    }
    if (start < end && queue[start % n]! <= i - n) start++
    while (start < end) {
      const tail = data[queue[(end - 1) % n]!]!
      if (op === 'max' ? tail > v : tail < v) break
      end--
    }
    queue[end++ % n] = i
    return ++valid < n ? null : data[queue[start % n]!]!
  })
}
export function channel(bars: readonly Bar[], n: number) {
  const high = extrema(
    bars.map((b) => b.high),
    n,
    'max',
  )
  const low = extrema(
    bars.map((b) => b.low),
    n,
    'min',
  )
  return [high, pair(high, low, (x, y) => (x + y) / 2), low] as const
}
export function stochastic(close: Series, high: Series, low: Series, n: number) {
  const upper = extrema(high, n, 'max'),
    lower = extrema(low, n, 'min')
  return close.map((v, i) => {
    const a = upper[i],
      b = lower[i]
    if (v === null || a == null || b == null) return null
    return a === b ? 50 : ((v - b) * 100) / (a - b)
  })
}
export function typical(b: Bar) {
  return (b.high + b.low + b.close) / 3
}
export function cci(bars: readonly Bar[], n: number) {
  const data = bars.map(typical),
    mean = sma(data, n)
  return data.map((v, i) => {
    const avg = mean[i]
    if (avg == null) return null
    let sum = 0
    for (let j = i + 1 - n; j <= i; j++) sum += Math.abs(data[j]! - avg)
    const deviation = sum / n
    return deviation === 0 ? 0 : (v - avg) / (0.015 * deviation)
  })
}

export function atr(bars: readonly Bar[], n: number) {
  return smooth(
    bars.map(({ high, low }, i) => {
      const prev = bars[i - 1]?.close ?? high
      return Math.max(high, prev) - Math.min(low, prev)
    }),
    n,
    'wilder',
  )
}
export function directional(bars: readonly Bar[], n: number) {
  const range = atr(bars, n)
  const di = (positive: boolean) => {
    const dm = bars.map((bar, i) => {
      const prev = bars[i - 1]
      if (!prev) return 0
      const up = bar.high - prev.high,
        down = prev.low - bar.low
      return positive ? (up > down && up > 0 ? up : 0) : down > up && down > 0 ? down : 0
    })
    return pair(smooth(dm, n, 'wilder'), range, (d, r) => (r === 0 ? 0 : (100 * d) / r))
  }
  const plus = di(true),
    minus = di(false)
  const dx = pair(plus, minus, (a, b) => (a + b === 0 ? 0 : (Math.abs(a - b) * 100) / (a + b)))
  return { plus, minus, adx: smooth(dx, n, 'wilder') }
}
export function supertrend(bars: readonly Bar[], n: number, multiplier: number) {
  const ranges = atr(bars, n)
  let upper = Infinity,
    lower = -Infinity,
    bull = false
  const up: Series[number][] = [],
    down: Series[number][] = []
  bars.forEach((b, i) => {
    const r = ranges[i]
    if (r == null) {
      up.push(null)
      down.push(null)
      return
    }
    const mid = (b.high + b.low) / 2
    const prev = bars[i - 1]?.close ?? b.close
    upper = prev > upper ? mid + multiplier * r : Math.min(upper, mid + multiplier * r)
    lower = prev < lower ? mid - multiplier * r : Math.max(lower, mid - multiplier * r)
    bull = bull ? b.close >= lower : b.close > upper
    up.push(bull ? lower : null)
    down.push(bull ? null : upper)
  })
  return [up, down]
}

export function parabolic(bars: readonly Bar[], step: number, cap: number): Series {
  let bull = true,
    extreme = 0,
    accel = step,
    stop = 0
  return bars.map((bar, i) => {
    const last = bars[i - 1]
    if (!last) {
      stop = bar.low
      extreme = bar.high
      return null
    }
    const before = bars[i - 2] ?? last
    stop += accel * (extreme - stop)
    stop = bull ? Math.min(stop, last.low, before.low) : Math.max(stop, last.high, before.high)
    if (bull ? bar.low < stop : bar.high > stop) {
      bull = !bull
      stop = extreme
      extreme = bull ? bar.high : bar.low
      accel = step
    } else if (bull ? bar.high > extreme : bar.low < extreme) {
      extreme = bull ? bar.high : bar.low
      accel = Math.min(cap, accel + step)
    }
    return stop
  })
}

export function keltner(bars: readonly Bar[], n: number, period: number, multiplier: number) {
  const center = ema(
      bars.map((b) => b.close),
      n,
    ),
    range = atr(bars, period)
  return [
    pair(center, range, (a, b) => a + b * multiplier),
    center,
    pair(center, range, (a, b) => a - b * multiplier),
  ]
}
export function cloud(bars: readonly Bar[], fast: number, slow: number, long: number) {
  const base = channel(bars, fast)[1],
    signal = channel(bars, slow)[1]
  const spanA = pair(base, signal, (a, b) => (a + b) / 2)
  const spanB = channel(bars, long)[1]
  return [
    base,
    signal,
    [...Array<null>(slow).fill(null), ...spanA],
    [...Array<null>(slow).fill(null), ...spanB],
    lag(
      bars.map((b) => b.close),
      -slow,
    ),
  ]
}
function volumeWeightedPrices(bars: readonly Bar[], first: number, resetDaily: boolean): Series {
  let turnover = 0,
    volume = 0,
    lastDay = -1
  return bars.map((b, i) => {
    if (i < first) return null
    if (resetDaily && tradingDay(b.time) !== lastDay) {
      turnover = volume = 0
      lastDay = tradingDay(b.time)
    }
    turnover += typical(b) * b.volume
    volume += b.volume
    return volume ? turnover / volume : null
  })
}
export function vwap(bars: readonly Bar[], intraday: boolean) {
  return volumeWeightedPrices(bars, 0, intraday)
}
export function anchoredVwap(bars: readonly Bar[], first: number) {
  return volumeWeightedPrices(bars, first, false)
}
export function obv(bars: readonly Bar[]) {
  let total = 0
  return bars.map((b, i) => {
    total += Math.sign(b.close - (bars[i - 1]?.close ?? b.close)) * b.volume
    return total
  })
}
export function mfi(bars: readonly Bar[], n: number) {
  const flows = bars.map((bar, i) => {
    const prev = bars[i - 1]
    return prev ? Math.sign(typical(bar) - typical(prev)) * bar.volume * typical(bar) : 0
  })
  return pair(
    sma(
      flows.map((v) => Math.max(0, v)),
      n,
    ),
    sma(
      flows.map((v) => Math.max(0, -v)),
      n,
    ),
    (x, y) => (x + y === 0 ? 50 : (100 * x) / (x + y)),
  ).map((v, i) => (i < n ? null : v))
}

export function profile(bars: readonly Bar[], bins: number) {
  let low = Infinity,
    high = -Infinity
  for (const b of bars) {
    low = Math.min(low, b.low)
    high = Math.max(high, b.high)
  }
  const step = Math.max(0.0001, (high - low) / bins)
  const levels = Array.from({ length: bins }, (_, i) => ({
    price: low + (i + 0.5) * step,
    volume: 0,
  }))
  for (const b of bars) {
    const start = Math.max(0, Math.min(bins - 1, Math.floor((b.low - low) / step)))
    const end = Math.min(bins - 1, Math.floor((b.high - low) / step))
    for (let i = start; i <= end; i++) {
      const level = levels[i]
      if (level) level.volume += b.volume / (end - start + 1)
    }
  }
  return { levels, step }
}
