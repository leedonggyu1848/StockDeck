import type { Listing } from './catalog.ts'
import type { MarketContext } from './context.ts'
import { compactWon, day, number, percent, perShare, volume, won } from './format.ts'
import { activityMetrics } from './activity.ts'
import { listedChange } from './rankings.ts'

type Unit =
  | 'perHundred'
  | 'perShare'
  | 'price'
  | 'amount'
  | 'volume'
  | 'percent'
  | 'change'
  | 'difference'
  | 'multiple'
export type Measure = {
  name: string
  unit: Unit
  values: number[]
  note?: string
}

export function measurement(value: number, unit: Unit) {
  if (!Number.isFinite(value)) return '—'
  switch (unit) {
    case 'perHundred':
      return (
        value.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '원'
      )
    case 'perShare':
      return perShare(value)
    case 'price':
      return won(value)
    case 'amount':
      return compactWon(value)
    case 'volume':
      return volume(value) + '주'
    case 'change':
      return percent(value)
    case 'difference':
      return percent(value) + 'p'
    case 'percent':
      return value.toFixed(2) + '%'
    case 'multiple':
      return value.toFixed(2) + '배'
  }
}

export function exactAmount(value: number, unit: Unit) {
  if (!Number.isFinite(value)) return undefined
  if (unit === 'volume') return number(value) + '주'
  return unit === 'amount' ? won(value) : undefined
}

// 단위가 같은 매출 100원당 표는 행 간에도 축을 공유한다. 등락률 및 음수가 있는 행은 0을 가운데 놓는다.
export function comparisonScale({ unit, values }: Measure, axis = values) {
  const valid = axis.filter(Number.isFinite)
  const peak = Math.max(0, ...valid.map(Math.abs))
  const centered = unit === 'change' || unit === 'difference' || valid.some((v) => v < 0)
  const start = centered ? 50 : 0
  return {
    centered,
    bars: values.map((value) => {
      if (!Number.isFinite(value)) return null
      const width = peak ? (Math.abs(value) / peak) * (100 - start) : 0
      return { left: (value < 0 ? start - width : start) + '%', width: width + '%' }
    }),
  }
}

export function priceMeasures(
  stocks: readonly Listing[],
  context: MarketContext | undefined,
  relative: boolean,
): Measure[] {
  const time = stocks[0]?.quote?.time
  const validHistory = context && context.days[0] === time ? context : undefined
  const rows = stocks.map((s) => activityMetrics(s, validHistory?.activity[s.code]))
  const change = (n: 1 | 5 | 20 | 60): Measure => {
    const rates = stocks.map((stock, i) =>
      n === 1 ? listedChange(stock) : rows[i]![`${n}일 등락률`],
    )
    const base = rates[0] ?? Number.NaN
    const date = validHistory?.days[n]
    return {
      name: (n === 1 ? '당일' : n + '일') + (relative ? ' 차이' : ' 등락률'),
      unit: relative ? 'difference' : 'change',
      values: relative ? rates.map((v) => v - base) : rates,
      note:
        n === 1 ? '전일 대비' : date ? day(date) + '부터' : validHistory ? '자료 부족' : undefined,
    }
  }
  return [
    { name: '종가', unit: 'price', values: stocks.map((s) => s.price) },
    { name: '시가총액', unit: 'amount', values: stocks.map((s) => s.capitalization * 1e8) },
    change(1),
    change(5),
    change(20),
    change(60),
    { name: '거래대금', unit: 'amount', values: stocks.map((s) => s.quote?.amount ?? Number.NaN) },
    { name: '거래량', unit: 'volume', values: stocks.map((s) => s.quote?.volume ?? Number.NaN) },
    { name: '거래대금 배수', unit: 'multiple', values: rows.map((r) => r['거래대금 배수']) },
    { name: '거래량 배수', unit: 'multiple', values: rows.map((r) => r['거래량 배수']) },
    {
      name: '회전율',
      unit: 'percent',
      note: '거래량 ÷ 상장주식',
      values: stocks.map((s) =>
        s.quote && s.quote.shares > 0 ? (100 * s.quote.volume) / s.quote.shares : Number.NaN,
      ),
    },
  ]
}
