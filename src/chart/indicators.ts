import type { Bar } from '../market/series.ts'
import type { Study } from './model.ts'

export type Series = readonly (number | null)[]
export type StudyValues = Study & { lines: readonly Series[] }

export function sma(data: readonly number[], period: number): Series {
  let sum = 0
  return data.map((v, i) => {
    sum += v - (data[i - period] ?? 0)
    return i < period - 1 ? null : sum / period
  })
}

// 첫 완전한 구간은 단순 평균으로 시작한다. MACD 시그널의 선행 공백도 유지한다.
export function ema(data: Series, period: number): Series {
  let total = 0,
    count = 0,
    average = 0
  const weight = 2 / (period + 1)
  return data.map((value) => {
    if (value === null) return null
    if (count < period) {
      count++
      total += value
      if (count < period) return null
      average = total / period
    } else average += weight * (value - average)
    return average
  })
}

export function rsi(data: readonly number[], period: number): Series {
  let gain = 0,
    loss = 0
  return data.map((price, i) => {
    const previous = data[i - 1]
    if (previous === undefined) return null
    const up = Math.max(0, price - previous),
      down = Math.max(0, previous - price)
    if (i <= period) {
      gain += up / period
      loss += down / period
      if (i < period) return null
    } else {
      gain = (gain * (period - 1) + up) / period
      loss = (loss * (period - 1) + down) / period
    }
    return loss + gain === 0 ? 50 : (100 * gain) / (gain + loss)
  })
}

function difference(a: Series, b: Series): Series {
  return a.map((x, i) => {
    const y = b[i]
    return x === null || y == null ? null : x - y
  })
}

export function macd(data: readonly number[], fast: number, slow: number, period: number) {
  const line = difference(ema(data, fast), ema(data, slow))
  const signal = ema(line, period)
  return [line, signal, difference(line, signal)]
}

export function bollinger(data: readonly number[], period: number, multiple: number) {
  const means = sma(data, period)
  const squares = sma(
    data.map((v) => v * v),
    period,
  )
  const distance = means.map((mean, i) =>
    mean === null ? null : multiple * Math.sqrt(Math.max(0, (squares[i] ?? 0) - mean ** 2)),
  )
  return [
    means.map((v, i) => (v === null ? null : v + (distance[i] ?? 0))),
    means,
    difference(means, distance),
  ]
}

export function calculate(bars: readonly Bar[], studies: readonly Study[]): StudyValues[] {
  const closes = bars.map((b) => b.close)
  function lines(s: Study): Series[] {
    const [a = 1, b = 1, c = 1] = s.periods
    switch (s.key) {
      case 'vol':
        return [bars.map((b) => b.volume)]
      case 'ma':
        return s.periods.map((period) => sma(closes, period))
      case 'ema':
        return [ema(closes, a)]
      case 'boll':
        return bollinger(closes, a, b)
      case 'rsi':
        return [rsi(closes, a)]
      case 'macd':
        return macd(closes, a, b, c)
    }
  }
  return studies.map((study) => ({ ...study, lines: lines(study) }))
}
