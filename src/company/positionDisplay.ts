import { compactWon, number, percent } from '../market/format.ts'
import {
  positionFields,
  positionOf,
  type PositionField,
  type PositionSet,
  type Position,
} from './stockPosition.ts'

export function metricLabel(field: PositionField, value: number) {
  if (!Number.isFinite(value)) return '—'
  if (field === '거래대금' || field === '시가총액') return compactWon(value * 1e8)
  if (field === '회전율') return value.toFixed(2) + '%'
  if (field === '거래대금 배수') return value.toFixed(2) + '배'
  return percent(value)
}

export function positionRows(sets: (PositionSet | null)[]) {
  return positionFields.map((field) => ({
    field,
    value: sets[0]?.selected.metrics[field] ?? Number.NaN,
    positions: sets.map((s) => s && positionOf(s, field)),
  }))
}
export type PositionRow = ReturnType<typeof positionRows>[number]

export function rankText(p: Position | null) {
  if (!p?.rank) return '—'
  if (p.count === 1) return '비교 부족'
  return (p.ties > 1 ? '공동 ' : '') + number(p.rank) + '위'
}
export function rankLabel(p: Position | null, unit: '종목' | '일') {
  if (!p?.rank) return '자료 부족'
  if (p.count === 1) return '비교 대상이 하나예요.'
  return (
    number(p.count) +
    unit +
    ' 중 ' +
    rankText(p) +
    (p.ties > 1 ? ' (' + number(p.ties) + unit + ' 동률)' : '')
  )
}

export const fieldNote: Record<PositionField, string> = {
  '당일 등락률': '종가가 당일 등락 기준가에서 얼마나 변했는지 보여요.',
  '5일 등락률': '5거래일 전 종가를 시작점으로 매일 등락을 이었어요.',
  '20일 등락률': '20거래일 전 종가를 시작점으로 매일 등락을 이었어요.',
  '60일 등락률': '60거래일 전 종가를 시작점으로 매일 등락을 이었어요.',
  거래대금: '하루 동안 거래된 주식의 금액을 더한 값이에요.',
  '거래대금 배수': '각 날짜의 거래대금을 그 직전 20거래일 평균으로 나눠요. 1배가 평소 수준이에요.',
  회전율: '하루 거래량을 그날의 상장 주식 수로 나눈 비율이에요.',
  시가총액: '그날의 종가와 상장 주식 수를 곱한 금액이에요.',
}
