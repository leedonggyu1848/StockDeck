import { seriesPeriod } from '../../market/data.ts'
import type { Bounds } from '../../market/api.ts'
import type { Bar, Interval, Pricing } from '../../market/series.ts'
import type { Period } from './stats.ts'

const seen = new WeakMap<readonly Bar[], number>()
const fields = ['time', 'open', 'high', 'low', 'close', 'volume'] as const

// 같은 봉 개수로 거래량이나 종가만 정정된 경우도 구분한다.
// Rust와 같은 순서로 64비트 실수의 리틀엔디언 바이트에 FNV-1a를 적용한다.
export function seriesChecksum(bars: readonly Bar[]) {
  const known = seen.get(bars)
  if (known !== undefined) return known
  const number = new DataView(new ArrayBuffer(8))
  let hash = 0x811c9dc5
  for (const bar of bars) {
    for (const field of fields) {
      number.setFloat64(0, bar[field], true)
      for (let i = 0; i < 8; i++) hash = Math.imul(hash ^ number.getUint8(i), 0x01000193)
    }
  }
  const result = hash >>> 0
  seen.set(bars, result)
  return result
}

export function selection(
  code: string,
  interval: Interval,
  range: Period,
  pricing: Pricing,
  period: Bounds | undefined,
  bars: readonly Bar[],
) {
  return {
    code,
    interval,
    range,
    adjusted: pricing.adjusted,
    unified: pricing.unified,
    bounds: seriesPeriod(interval, pricing, period),
    expected: bars.length,
    checksum: seriesChecksum(bars),
  }
}
