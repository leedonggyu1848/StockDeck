import { toPricingParams, type PriceBasis, type Pricing } from '../market/series.ts'
import { isRecord, oneOf } from '../validation.ts'
import { between, isColor } from './studies/config.ts'

export const chartTypes = ['캔들', '선', '영역', '하이킨 아시'] as const
export const scales = ['일반', '로그', '백분율'] as const
export const comparisonScaleNote = (saved: Display['scale']) =>
  '비교 중에는 백분율 축을 사용해요. 비교를 종료하면 ' + saved + ' 축으로 돌아가요.'
export type Display = Pricing & {
  // 통합 시세 실패로 임시 전환한 경우와 사용자가 고정한 KRX를 구별한다.
  keepKrx?: true
  type: (typeof chartTypes)[number]
  scale: (typeof scales)[number]
  grid: boolean
  axis: boolean
  lastPrice: boolean
  background: string
  rising: string
  falling: string
  yZoom: number
  yShift: number
}
export const autoPrice = { yZoom: 1, yShift: 0 }
export const standard: Display = {
  type: '캔들',
  scale: '일반',
  adjusted: true,
  grid: true,
  axis: true,
  lastPrice: true,
  background: '',
  rising: '',
  falling: '',
  ...autoPrice,
}
export function isDisplay(v: unknown): v is Display {
  return (
    isRecord(v) &&
    oneOf(v.type, chartTypes) &&
    oneOf(v.scale, scales) &&
    typeof v.adjusted === 'boolean' &&
    (v.keepKrx === undefined || v.keepKrx === true) &&
    (v.unified === undefined || typeof v.unified === 'boolean') &&
    typeof v.grid === 'boolean' &&
    typeof v.axis === 'boolean' &&
    typeof v.lastPrice === 'boolean' &&
    [v.background, v.rising, v.falling].every((color) => color === '' || isColor(color)) &&
    between(v.yZoom, 0.2, 8) &&
    between(v.yShift, -3, 3)
  )
}

export const priceOptions = [
  { basis: 'toss-adjusted', label: '수정주가' },
  { basis: 'toss-raw', label: '원주가' },
] as const satisfies readonly { basis: PriceBasis; label: string }[]

export function selectPricing(display: Display, basis: PriceBasis): Display {
  return { ...display, ...toPricingParams(basis), keepKrx: basis === 'krx-raw' ? true : undefined }
}

export function restorePricing(saved: Display, hasToss: boolean): Display {
  if (saved.keepKrx && !saved.adjusted && saved.unified === false) return saved
  // 이전 기본값에는 unified가 없고, 직접 고른 원주가에는 true/false가 있다.
  if (hasToss && !saved.adjusted && saved.unified === undefined) return { ...saved, adjusted: true }
  if (hasToss && !saved.adjusted && saved.unified === false) return { ...saved, unified: true }
  if (!hasToss && (saved.adjusted || saved.unified))
    return { ...saved, adjusted: false, unified: undefined }
  return saved
}
