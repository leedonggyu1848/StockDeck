import type { Listing } from './catalog.ts'
import { kstOffset, isIntraday, type Interval } from './series.ts'
const integer = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 })
export const number = (n: number) => integer.format(n)
export const won = (n: number) => number(n) + '원'
export const perShare = (n: number | null) =>
  n != null && Number.isFinite(n)
    ? n.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + '원'
    : '—'
export const signed = (n: number) => (n > 0 ? '+' : '') + number(n)
export const percent = (p: number) =>
  Number.isFinite(p) ? (p > 0 ? '+' : '') + p.toFixed(2) + '%' : '—'
export const tone = (n: number) => (n > 0 ? 'up' : n < 0 ? 'down' : '')
export const change = (s: Listing) =>
  s.quote?.rate ?? (s.previous > 0 ? (s.price / s.previous - 1) * 100 : Number.NaN)
export const volume = (amount: number) =>
  amount >= 1e8
    ? (amount / 1e8).toFixed(2) + '억'
    : amount >= 1e4
      ? number(amount / 1e4) + '만'
      : number(amount)
export function eok(value: number) {
  if (Math.abs(value) < 10000) return number(value) + '억'
  return (value / 10000).toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '조'
}
export function compactWon(value: number) {
  if (!Number.isFinite(value)) return '—'
  if (Math.abs(value) < 1e8) return won(value)
  if (Math.abs(value) < 1e10)
    return (value / 1e8).toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + '억원'
  return eok(value / 1e8) + '원'
}
export const day = (time: number) =>
  new Date(time + kstOffset).toISOString().slice(0, 10).replaceAll('-', '.')
export function dateTime(time: number, interval: Interval) {
  return day(time) + (isIntraday(interval) ? ' ' + clock(time) : '')
}
export const clock = (time: number) => new Date(time + kstOffset).toISOString().slice(11, 16)
