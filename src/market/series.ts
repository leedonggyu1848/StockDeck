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
export function usesToss(interval: Interval, input: boolean | Pricing) {
  const { adjusted, unified } = pricing(input)
  return isIntraday(interval) || adjusted || !!unified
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

export function aggregate(bars: readonly Bar[], interval: Interval): Bar[] {
  const result: Bar[] = []
  let group: number | undefined
  for (const bar of bars) {
    const next = bucket(bar.time, interval)
    const tail = result.at(-1)
    if (!tail || next !== group) {
      result.push({ ...bar })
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
      if (bar.endTime != null) tail.endTime = bar.endTime
    }
  }
  return result
}
