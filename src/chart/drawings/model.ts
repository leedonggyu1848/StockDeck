import { intervals, type Interval } from '../../market/series.ts'
import { oneOf, isRecord } from '../../validation.ts'
import { between, isColor, isStroke, stroke, type Stroke } from '../studies/config.ts'

export type Point = { time: number; price: number }
export const drawingKinds = [
  'trend',
  'ray',
  'infinite',
  'horizontal',
  'vertical',
  'avwap',
  'parallel',
  'regression',
  'fib',
  'extension',
  'zones',
  'square',
  'circle',
  'triangle',
  'polygon',
  'pen',
  'brush',
  'highlight',
  'text',
  'note',
  'bubble',
  'price',
  'ruler',
  'long',
  'short',
  'elliott',
  'correction',
  'abcd',
] as const
export type DrawingKind = (typeof drawingKinds)[number]
export type Tool = DrawingKind | 'cursor' | 'range'
export const tools: Record<Tool, string> = {
  cursor: '커서 · 이동',
  trend: '추세선',
  ray: '반직선',
  infinite: '무한 직선',
  horizontal: '수평선',
  vertical: '수직선',
  avwap: 'Anchored VWAP',
  parallel: '평행 채널',
  regression: '선형회귀 채널',
  fib: '피보나치 되돌림',
  extension: '피보나치 확장',
  zones: '피보나치 시간대',
  square: '사각형',
  circle: '원 · 타원',
  triangle: '삼각형',
  polygon: '다각형',
  pen: '펜',
  brush: '브러시',
  highlight: '형광펜',
  text: '텍스트',
  note: '메모',
  bubble: '말풍선',
  price: '가격 라벨',
  ruler: '구간 측정',
  long: '롱 포지션',
  short: '숏 포지션',
  elliott: '엘리엇 충격파',
  correction: '엘리엇 조정파',
  abcd: 'ABCD 패턴',
  range: '구간 분석',
}
export function isFreehand(tool: Tool) {
  return tool === 'pen' || tool === 'brush' || tool === 'highlight'
}
export function hasText(tool: Tool) {
  return tool === 'text' || tool === 'note' || tool === 'bubble'
}
export function isPosition(tool: Tool) {
  return tool === 'long' || tool === 'short'
}
export function anchorCount(tool: Tool) {
  if (
    hasText(tool) ||
    tool === 'price' ||
    tool === 'horizontal' ||
    tool === 'vertical' ||
    tool === 'avwap'
  )
    return 1
  if (tool === 'parallel' || tool === 'triangle' || tool === 'extension') return 3
  if (tool === 'abcd' || tool === 'correction') return 4
  if (tool === 'elliott') return 6
  if (tool === 'polygon') return Infinity
  return 2
}
export function toolHelp(tool: Tool) {
  const n = anchorCount(tool)
  if (tool === 'cursor') return ''
  if (tool === 'polygon') return '꼭짓점을 클릭하고 더블클릭 또는 Enter로 완성'
  if (tool === 'range') return '분석할 구간을 드래그하세요'
  if (tool === 'avwap') return 'Anchored VWAP · 시작 봉을 클릭하세요'
  if (isFreehand(tool)) return tools[tool] + ' · 드래그해서 그리세요'
  if (isPosition(tool)) return tools[tool] + ' · 진입가에서 목표가까지 드래그'
  return (
    tools[tool] +
    ' · ' +
    (n === 1
      ? '차트를 클릭하세요'
      : n === 2
        ? '드래그하거나 두 점을 클릭하세요'
        : n + '개 지점을 차례로 클릭하세요')
  )
}

export type Drawing = Stroke & {
  origin?: 'ai'
  id: string
  code: string
  interval: Interval
  kind: DrawingKind
  start: Point
  end: Point
  points: readonly Point[]
  text: string
  hidden: boolean
  locked: boolean
  allIntervals: boolean
  left: boolean
  right: boolean
  stop: number
  quantity: number
}
export function newDrawing(
  kind: DrawingKind,
  code: string,
  interval: Interval,
  color: string,
  start: Point,
): Drawing {
  const direction = kind === 'short' ? -1 : 1
  return {
    id: crypto.randomUUID(),
    kind,
    code,
    interval,
    ...stroke(color),
    width: kind === 'brush' ? 5 : kind === 'highlight' ? 6 : 2,
    opacity: kind === 'highlight' ? 0.38 : 1,
    start,
    end: start,
    points: [],
    text: '',
    hidden: false,
    locked: false,
    allIntervals: false,
    left: kind === 'infinite',
    right: kind === 'infinite' || kind === 'ray',
    stop: Math.max(1, Math.round(start.price * (1 - 0.02 * direction))),
    quantity: 1,
  }
}
export function anchors(d: Drawing): Point[] {
  if (anchorCount(d.kind) === 1) return [d.start]
  return [d.start, ...d.points, d.end]
}
export function withAnchors(d: Drawing, items: readonly Point[]): Drawing {
  const start = items[0] ?? d.start
  return { ...d, start, end: items.at(-1) ?? start, points: items.slice(1, -1) }
}
export function positionEnd(d: Drawing, p: Point): Drawing {
  if (!isPosition(d.kind)) return { ...d, end: p }
  const direction = d.kind === 'long' ? 1 : -1
  const distance =
    Math.abs(p.price - d.start.price) || Math.max(2, Math.round(d.start.price * 0.035))
  return {
    ...d,
    end: { time: p.time, price: Math.max(1, d.start.price + direction * distance) },
    stop: Math.max(1, d.start.price - direction * Math.max(1, Math.round(distance / 2))),
  }
}
export function positionResult(d: Drawing) {
  const direction = d.kind === 'long' ? 1 : -1
  const reward = direction * (d.end.price - d.start.price)
  const risk = direction * (d.start.price - d.stop)
  return {
    valid: reward > 0 && risk > 0,
    ratio: risk > 0 ? reward / risk : 0,
    profit: reward * d.quantity,
    loss: risk * d.quantity,
  }
}
function isPoint(p: unknown): p is Point {
  return isRecord(p) && between(p.time, 0, 8.64e15) && between(p.price, 1, 1e18)
}
function isDrawing(d: unknown): d is Drawing {
  if (
    !isRecord(d) ||
    (d.origin !== undefined && d.origin !== 'ai') ||
    !oneOf(d.kind, drawingKinds) ||
    typeof d.code !== 'string' ||
    !oneOf(d.interval, intervals) ||
    !isPoint(d.start) ||
    !isPoint(d.end)
  )
    return false
  return (
    typeof d.id === 'string' &&
    d.id.length > 0 &&
    Array.isArray(d.points) &&
    d.points.every(isPoint) &&
    typeof d.text === 'string' &&
    typeof d.hidden === 'boolean' &&
    typeof d.locked === 'boolean' &&
    typeof d.allIntervals === 'boolean' &&
    typeof d.left === 'boolean' &&
    typeof d.right === 'boolean' &&
    between(d.stop, 1, 1e18) &&
    between(d.quantity, 1, 100000000) &&
    Number.isInteger(d.quantity) &&
    isStroke(d)
  )
}
export function readDrawings(value: unknown): Drawing[] | null {
  if (!Array.isArray(value)) return null
  const result: Drawing[] = []
  for (const d of value) {
    if (isDrawing(d)) result.push(d)
    else if (
      isRecord(d) &&
      d.id === undefined &&
      oneOf(d.kind, ['trend', 'horizontal', 'square', 'ruler'] as const) &&
      typeof d.code === 'string' &&
      oneOf(d.interval, intervals) &&
      isPoint(d.start) &&
      isPoint(d.end) &&
      isColor(d.color)
    ) {
      result.push({ ...newDrawing(d.kind, d.code, d.interval, d.color, d.start), end: d.end })
    } else return null
  }
  return new Set(result.map((d) => d.id)).size === result.length ? result : null
}
