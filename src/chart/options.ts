import type { Pricing } from '../market/series.ts'
import { live } from '../market/mode.ts'
import { isRecord, oneOf } from '../validation.ts'
import { between, isColor } from './studies/config.ts'

export const chartTypes = ['캔들', '선', '영역', '하이킨 아시'] as const
export const scales = ['일반', '로그', '백분율'] as const
export const maxPadding = 0.6
// 드래그로 확보하는 일시적인 여백과 설정에서 지정한 여백을 구분한다.
export const maxPanPadding = 0.1
export const paddingStep = 0.5
export type Display = Pricing & {
  type: (typeof chartTypes)[number]
  scale: (typeof scales)[number]
  grid: boolean
  axis: boolean
  lastPrice: boolean
  background: string
  rising: string
  falling: string
  padding: number
  yZoom: number
  yShift: number
}
export const autoPrice = { yZoom: 1, yShift: 0 }
export const standard: Display = {
  type: '캔들',
  scale: '일반',
  adjusted: !live,
  grid: true,
  axis: true,
  lastPrice: true,
  background: '',
  rising: '',
  falling: '',
  padding: 0.035,
  ...autoPrice,
}
export function isDisplay(v: unknown): v is Display {
  return (
    isRecord(v) &&
    oneOf(v.type, chartTypes) &&
    oneOf(v.scale, scales) &&
    typeof v.adjusted === 'boolean' &&
    (v.unified === undefined || typeof v.unified === 'boolean') &&
    typeof v.grid === 'boolean' &&
    typeof v.axis === 'boolean' &&
    typeof v.lastPrice === 'boolean' &&
    [v.background, v.rising, v.falling].every((color) => color === '' || isColor(color)) &&
    between(v.padding, 0, maxPadding) &&
    between(v.yZoom, 0.2, 8) &&
    between(v.yShift, -3, 3)
  )
}
