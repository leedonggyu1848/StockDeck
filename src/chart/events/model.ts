import { isRecord, oneOf } from '../../validation.ts'
import { intervals, type Interval } from '../../market/series.ts'
import type { Fill } from '../analysis/backtest.ts'
import { between } from '../studies/config.ts'

export const eventKinds = ['실적', '배당', '분할', '공시', '뉴스', '매수', '매도', '노트'] as const
export type EventKind = (typeof eventKinds)[number]
export type Memo = {
  id: string
  code: string
  time: number
  end: number
  interval: Interval
  text: string
}
export type Trades = {
  code: string
  interval: Interval
  adjusted: boolean
  unified?: boolean
  fills: readonly Fill[]
}
export type Events = {
  visible: readonly EventKind[]
  memos: readonly Memo[]
  trades: Trades | null
}
export const defaultEvents: Events = { visible: eventKinds, memos: [], trades: null }
function isTime(t: unknown): t is number {
  return between(t, 0, 8.64e15)
}
function isMemo(m: unknown): m is Memo {
  return (
    isRecord(m) &&
    typeof m.id === 'string' &&
    typeof m.code === 'string' &&
    isTime(m.time) &&
    isTime(m.end) &&
    m.time <= m.end &&
    oneOf(m.interval, intervals) &&
    typeof m.text === 'string'
  )
}
function isFill(f: unknown): f is Fill {
  return (
    isRecord(f) &&
    isTime(f.time) &&
    between(f.price, 1, 1e18) &&
    oneOf(f.side, ['buy', 'sell'] as const)
  )
}
function isTrades(v: unknown): v is Trades {
  return (
    isRecord(v) &&
    typeof v.code === 'string' &&
    oneOf(v.interval, intervals) &&
    typeof v.adjusted === 'boolean' &&
    (v.unified === undefined || typeof v.unified === 'boolean') &&
    Array.isArray(v.fills) &&
    v.fills.every(isFill)
  )
}
export function isEvents(value: unknown): value is Events {
  return (
    isRecord(value) &&
    Array.isArray(value.visible) &&
    value.visible.every((k) => oneOf(k, eventKinds)) &&
    Array.isArray(value.memos) &&
    value.memos.every(isMemo) &&
    (value.trades === null || isTrades(value.trades))
  )
}
export function enable(events: Events, ...kinds: EventKind[]): Events {
  return { ...events, visible: [...new Set([...events.visible, ...kinds])] }
}
