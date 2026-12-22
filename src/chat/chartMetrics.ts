import { mean, rate } from '../chart/analysis/stats.ts'
import type { Benchmark } from '../chart/analysis/compare.ts'
import type { StudyValues, Series } from '../chart/indicators.ts'
import { profile } from '../chart/studies/technical.ts'
import { barEnd, type Bar } from '../market/series.ts'

type Stamp = (time: number) => string

function changes(line: Series, periods: number) {
  const now = line.at(-1),
    before = line.at(-1 - periods)
  return now == null || before == null ? null : now - before
}

// Crossings require consecutive, non-missing observations, including the one
// before the first displayed bar. Never infer a crossing from sampled candles.
function crossings(study: StudyValues, history: readonly Bar[], date: Stamp) {
  const { lines, key, periods } = study
  const events: { date: string; pair: string; direction: string }[] = []
  function check(
    i: number,
    left: Series | undefined,
    right: Series | number | undefined,
    pair: string,
  ) {
    const old = left?.[i - 1],
      now = left?.[i]
    const a = typeof right === 'number' ? right : right?.[i - 1]
    const b = typeof right === 'number' ? right : right?.[i]
    if (old == null || now == null || a == null || b == null) return
    const direction = old <= a && now > b ? '상향' : old >= a && now < b ? '하향' : null
    if (direction) events.push({ date: date(barEnd(history[i]!)), pair, direction })
  }
  for (let i = Math.max(1, history.length - 20); i < history.length; i++) {
    if (key === 'rsi') {
      check(i, lines[0], 30, 'RSI/30')
      check(i, lines[0], 70, 'RSI/70')
    }
    if (key === 'macd') check(i, lines[0], lines[1], 'MACD/시그널')
    if (key === 'ma')
      for (let j = 1; j < lines.length; j++)
        check(i, lines[j - 1], lines[j], 'MA' + periods[j - 1] + '/MA' + periods[j])
  }
  return events.slice(-6)
}

export function indicatorData(
  studies: readonly StudyValues[],
  history: readonly Bar[],
  date: Stamp,
) {
  return studies.map((study) => {
    const { key, periods, lines, def } = study
    const values = lines.map((line) => line.at(-1) ?? null)
    const result = { key, periods, unit: def.unit, values }
    if (!['ma', 'sma', 'ema', 'rsi', 'macd'].includes(key)) return result
    const latest = history.at(-1)!.close
    const moving = key === 'ma' || key === 'sma' || key === 'ema'
    return {
      ...result,
      recent: history.slice(-6).map((b, i, tail) => ({
        date: date(barEnd(b)),
        values: lines.map((line) => line.at(i - tail.length) ?? null),
      })),
      delta1: lines.map((line) => changes(line, 1)),
      delta5: lines.map((line) => changes(line, 5)),
      crosses: crossings(study, history, date),
      ...(moving && {
        deviationPct: values.map((v) => (v != null && v > 0 ? rate(v, latest) : null)),
        slopePerBar5: lines.map((line) => {
          const change = changes(line, 5)
          return change == null ? null : change / 5
        }),
      }),
    }
  })
}

export function priceMetrics(
  history: readonly Bar[],
  references: readonly Benchmark[],
  date: Stamp,
) {
  const current = history.at(-1)!
  const prior20 = history.slice(-21, -1)
  const previousMean = prior20.length === 20 ? mean(prior20.map((b) => b.volume)) : null
  const returns = [1, 5, 20, 60].map((n) => {
    const before = history.at(-n - 1)
    const pct = before && before.close > 0 ? rate(before.close, current.close) : null
    const comparisons = references.map((ref) => {
      const a = ref.closes[history.length - n - 1],
        b = ref.closes[history.length - 1]
      const change = a != null && a > 0 && b != null && b > 0 ? rate(a, b) : null
      return {
        name: ref.name,
        returnPct: change,
        excessPp: pct != null && change != null ? pct - change : null,
      }
    })
    return {
      bars: n,
      from: before ? date(barEnd(before)) : null,
      baseClose: before?.close ?? null,
      returnPct: pct,
      comparisons,
    }
  })
  return {
    through: date(barEnd(current)),
    close: current.close,
    returns,
    volume: current.volume,
    prior20MeanVolume: previousMean,
    volumeRatio: previousMean && previousMean > 0 ? current.volume / previousMean : null,
  }
}

// Confirm a local extreme only after two subsequent bars. Candidates are
// observations on the displayed series, never synthetic forecasts.
export function priceLevels(bars: readonly Bar[], date: Stamp, bins: number) {
  const latest = bars.at(-1)!
  const points: { index: number; kind: '지지' | '저항'; price: number }[] = []
  for (let i = bars.length - 3; i >= 2; i--) {
    const b = bars[i]!
    const neighbors = [bars[i - 2]!, bars[i - 1]!, bars[i + 1]!, bars[i + 2]!]
    if (b.low <= latest.close && neighbors.every((v) => b.low < v.low))
      points.push({ index: i, kind: '지지', price: b.low })
    if (b.high >= latest.close && neighbors.every((v) => b.high > v.high))
      points.push({ index: i, kind: '저항', price: b.high })
  }
  const candidates = ['지지', '저항'].flatMap((kind) => {
    const seen = new Set<number>()
    return points.filter((p) => {
      if (p.kind !== kind || seen.has(p.price) || seen.size >= 2) return false
      seen.add(p.price)
      return true
    })
  })
  const { levels, step } = profile(bars, bins)
  const total = levels.reduce((s, b) => s + b.volume, 0)
  const zones =
    levels.every((l) => l.volume === levels[0]?.volume) ||
    bars.every((b) => b.high === latest.low && b.low === latest.low)
      ? []
      : levels
          .filter((l) => l.volume > 0)
          .sort((a, b) => b.volume - a.volume)
          .slice(0, 3)
          .map((l) => ({
            low: l.price - step / 2,
            high: l.price + step / 2,
            volumeSharePct: (100 * l.volume) / total,
          }))
  return {
    indices: candidates.map((p) => p.index),
    pivots: candidates.map(({ index, ...point }) => ({ ...point, date: date(bars[index]!.time) })),
    volumeProfile: { bins, zones },
  }
}
