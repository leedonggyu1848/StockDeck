export type Bar = {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
  amount?: number
  cap?: number
  shares?: number
  reference?: number
  endTime?: number
}

export const intervals = ['1분', '5분', '15분', '1시간', '일', '주', '월'] as const
export type Interval = (typeof intervals)[number]
export const isIntraday = (interval: Interval) =>
  interval === '1분' || interval === '5분' || interval === '15분' || interval === '1시간'
// unified는 일·주·월 원주가의 거래소 범위다. 분봉과 수정주가는 통합시세다.
export type Pricing = { adjusted: boolean; unified?: boolean }
export function pricing(input: boolean | Pricing): Pricing {
  return typeof input === 'boolean' ? { adjusted: input } : input
}
export type PriceBasis = 'krx-raw' | 'toss-raw' | 'toss-adjusted'

export function resolvePriceBasis(interval: Interval, choice: boolean | Pricing): PriceBasis {
  const { adjusted, unified } = pricing(choice)
  if (adjusted) return 'toss-adjusted'
  return isIntraday(interval) || unified ? 'toss-raw' : 'krx-raw'
}

// 저장 형식과 서버 요청에는 기존 필드를 유지한다. 명시적 KRX 선택은 false로 저장한다.
export function toPricingParams(basis: PriceBasis): Pricing {
  if (basis === 'toss-adjusted') return { adjusted: true, unified: undefined }
  return { adjusted: false, unified: basis === 'toss-raw' }
}

export function usesToss(interval: Interval, input: boolean | Pricing) {
  return resolvePriceBasis(interval, input) !== 'krx-raw'
}
export const dayMs = 86_400_000
export const minuteMs = 60_000
export const kstOffset = 9 * 60 * minuteMs
export const tradingDay = (time: number) => Math.floor((time + kstOffset) / dayMs) * dayMs

// 한국 장 시작 09:00은 UTC 00:00이다. 분봉은 각 세션 시작부터 묶는다.
export function bucket(time: number, interval: Interval) {
  switch (interval) {
    case '월': {
      const date = new Date(time + kstOffset)
      return date.getUTCFullYear() * 12 + date.getUTCMonth()
    }
    case '주':
      return Math.floor((tradingDay(time) + 3 * dayMs) / (7 * dayMs))
    case '일':
      return tradingDay(time) / dayMs
    case '1시간':
      return Math.floor(time / (60 * minuteMs))
    case '15분':
      return Math.floor(time / (15 * minuteMs))
    case '5분':
      return Math.floor(time / (5 * minuteMs))
    case '1분':
      return Math.floor(time / minuteMs)
  }
}

// time은 봉의 식별자다. 종가와 기간 표시는 마지막으로 포함한 시각을 쓴다.
export function barEnd(bar: Pick<Bar, 'time' | 'endTime'>) {
  return bar.endTime ?? bar.time
}

export function aggregate(bars: readonly Bar[], interval: Interval): Bar[] {
  const result: Bar[] = []
  let group: number | undefined
  for (const bar of bars) {
    const next = bucket(bar.time, interval)
    const tail = result.at(-1)
    if (!tail || next !== group) {
      const first = { ...bar }
      if (interval === '일') delete first.endTime
      else delete first.reference
      result.push(first)
      group = next
    } else {
      tail.high = Math.max(tail.high, bar.high)
      tail.low = Math.min(tail.low, bar.low)
      tail.close = bar.close
      tail.volume += bar.volume
      // 거래대금은 기간 전체, 시가총액과 주식 수는 마지막 거래일의 값이 필요하다.
      if (bar.amount != null && tail.amount != null) tail.amount += bar.amount
      else delete tail.amount
      if (bar.cap != null) tail.cap = bar.cap
      else delete tail.cap
      if (bar.shares != null) tail.shares = bar.shares
      else delete tail.shares
      if (interval !== '일') tail.endTime = barEnd(bar)
    }
  }
  return result
}

// 원주가 일봉은 직전 봉의 종가보다 공표된 등락 기준가를 우선한다.
// 하이킨 아시와 집계 봉의 비교에는 합성·집계된 가격을 사용한다.
export function candleChange(bar: Bar, prior?: Bar, synthetic = false) {
  const base = synthetic ? undefined : bar.reference
  const previous = base ?? prior?.close ?? bar.open
  const delta = bar.close - previous
  return {
    delta,
    rate: previous > 0 ? (100 * delta) / previous : Number.NaN,
    changed: base != null && base > 0 && prior != null && prior.close !== base,
  }
}

export function referenceChanges(daily: readonly Bar[], from: number, through: number) {
  const result: { time: number; previous: number; base: number }[] = []
  for (let i = 1; i < daily.length; i++) {
    const bar = daily[i]!
    if (bar.time > through) break
    const prior = daily[i - 1]!
    if (
      prior.time < from ||
      bar.reference == null ||
      bar.reference <= 0 ||
      bar.reference === prior.close
    )
      continue
    result.push({ time: bar.time, previous: prior.close, base: bar.reference })
  }
  return result
}
