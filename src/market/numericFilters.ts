import { isRecord, oneOf } from '../validation.ts'
import { activityMetrics, comparisons } from './activity.ts'
import type { Listing } from './catalog.ts'
import type { MarketContext } from './context.ts'
import { listedChange, turnover } from './rankings.ts'

export const dailyFields = [
  '거래대금',
  '시가총액',
  '당일 등락률',
  '종가',
  '거래량',
  '회전율',
] as const
export const numericFields = [...dailyFields, ...comparisons] as const
export type NumericField = (typeof numericFields)[number]
export type NumericRange = {
  field: NumericField
  min: number | null
  max: number | null
  exclusive: boolean
}

export function numericUnit(field: NumericField) {
  switch (field) {
    case '시가총액':
    case '거래대금':
      return '억원'
    case '거래량':
      return '주'
    case '종가':
      return '원'
    case '거래대금 배수':
    case '거래량 배수':
      return '배'
    case '당일 등락률':
    case '회전율':
    case '5일 등락률':
    case '20일 등락률':
    case '60일 등락률':
      return '%'
  }
}

export function readValue(stock: Listing, field: NumericField, context?: MarketContext) {
  const q = stock.quote
  if (!q || !q.volume || stock.archived) return Number.NaN
  if (oneOf(field, comparisons))
    return context?.days[0] === q.time
      ? activityMetrics(stock, context.activity[stock.code])[field]
      : Number.NaN
  switch (field) {
    case '시가총액':
      return stock.capitalization > 0 ? stock.capitalization : Number.NaN
    case '거래대금':
      return q.amount / 1e8
    case '거래량':
      return q.volume
    case '종가':
      return stock.price > 0 ? stock.price : Number.NaN
    case '당일 등락률':
      return listedChange(stock)
    case '회전율':
      return turnover(q)
  }
}

export const needsHistory = (ranges: readonly NumericRange[]) =>
  ranges.some((r) => oneOf(r.field, comparisons))

// 계산 오차로 10.000000000000002%가 10% 이하에서 빠지지 않도록 입력 해상도에 맞춘다.
export const rangePrecision = (n: number) => Number(n.toFixed(8))

// 하한은 포함한다. 막대가 서로 겹치지 않도록 분포의 상한은 '미만'으로 지정한다.
export function inRange(raw: number, { min, max, exclusive }: NumericRange) {
  const value = rangePrecision(raw)
  return (
    Number.isFinite(value) &&
    (min === null || value >= min) &&
    (max === null || (exclusive ? value < max : value <= max))
  )
}

function validate({ field, min, max, exclusive }: NumericRange) {
  const unit = numericUnit(field)
  for (const n of [min, max]) {
    if (n === null) continue
    if (!Number.isFinite(n) || Math.abs(n) > Number.MAX_SAFE_INTEGER)
      return '유효한 숫자를 입력하세요.'
    if (rangePrecision(n) !== n) return '소수점 아래 여덟 자리까지 입력하세요.'
    if (!field.endsWith('등락률') && n < 0) return field + '에는 0 이상을 입력하세요.'
    if ((unit === '주' || unit === '원') && !Number.isInteger(n))
      return field + '에는 정수를 입력하세요.'
  }
  if (min !== null && max !== null && (min > max || (min === max && exclusive)))
    return exclusive ? '상한을 하한보다 크게 입력하세요.' : '상한이 하한보다 작아요.'
  return ''
}

function parseLimit(text: string) {
  const n = text.trim()
  if (!n) return null
  if (!/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?$|^[+-]?\.\d+$/.test(n)) return Number.NaN
  return Number(n.replaceAll(',', ''))
}
export function readLimits(field: NumericField, lower: string, upper: string, exclusive: boolean) {
  const min = parseLimit(lower),
    max = parseLimit(upper)
  const next = { field, min, max, exclusive: max !== null && exclusive }
  const issue = validate(next)
  return { range: issue || (min === null && max === null) ? null : next, issue }
}

export function restoreRanges(data: unknown): NumericRange[] | null {
  if (data === undefined) return []
  if (!Array.isArray(data) || data.length > numericFields.length) return null
  const result: NumericRange[] = []
  for (const item of data) {
    if (!isRecord(item)) return null
    const { field, min, max, exclusive } = item
    if (
      !oneOf(field, numericFields) ||
      !(min === null || typeof min === 'number') ||
      !(max === null || typeof max === 'number') ||
      typeof exclusive !== 'boolean' ||
      (max === null && (min === null || exclusive)) ||
      result.some((r) => r.field === field)
    )
      return null
    const range = { field, min, max, exclusive }
    if (validate(range)) return null
    result.push(range)
  }
  return result
}

export const limitText = (n: number | null) =>
  n === null ? '' : n.toLocaleString('en-US', { maximumFractionDigits: 8, useGrouping: false })

export function rangeText({ field, min, max, exclusive }: NumericRange) {
  const format = (n: number) =>
    n.toLocaleString('ko-KR', { maximumFractionDigits: 8 }) + numericUnit(field)
  return [
    field,
    min === null ? '' : format(min) + ' 이상',
    max === null ? '' : format(max) + (exclusive ? ' 미만' : ' 이하'),
  ]
    .filter(Boolean)
    .join(' ')
}

export function applyRanges(
  stocks: readonly Listing[],
  ranges: readonly NumericRange[],
  context?: MarketContext,
) {
  let rows = stocks
  const stages = ranges.map((range) => {
    const start = rows.length
    let missing = 0
    rows = rows.filter((stock) => {
      const value = readValue(stock, range.field, context)
      if (!Number.isFinite(value)) missing++
      return inRange(value, range)
    })
    return { range, start, missing, kept: rows.length }
  })
  return { rows, stages }
}
