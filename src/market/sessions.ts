import { dayListings, type Quote } from './catalog.ts'
import { api, type Bounds } from './api.ts'
import { day } from './format.ts'
import { resource } from './resource.ts'
import { dayMs } from './series.ts'

export type Session = { time: number; count: number; checked: number }
export const loadSessions = () => api<Session[]>('market/sessions')
export const storedSessions = resource(loadSessions)

export function recentSessions(records: readonly Session[], today: number) {
  const byDate = new Map(records.map((row) => [row.time, row]))
  const result = []
  for (let t = today - dayMs; result.length < 5; t -= dayMs) {
    const weekday = new Date(t).getUTCDay()
    if (weekday !== 0 && weekday !== 6) result.push({ time: t, session: byDate.get(t) })
  }
  return result.reverse()
}

export function coverage(records: readonly Session[]) {
  const years = new Map<string, { active: number; empty: number; rows: number }>()
  for (const row of records) {
    const year = day(row.time).slice(0, 4)
    const value = years.get(year) ?? { active: 0, empty: 0, rows: 0 }
    if (row.count > 0) value.active++
    else value.empty++
    value.rows += row.count
    years.set(year, value)
  }
  return [...years]
}

export function tradingDates(records: readonly Session[], { oldest, latest }: Bounds) {
  return records
    .filter((r) => r.count > 0 && r.time <= latest && r.time >= oldest)
    .map((r) => r.time)
    .sort((a, b) => a - b)
}

export async function loadDay(time: number) {
  const quotes = await api<Quote[]>('market/day/' + time)
  if (!quotes.length || quotes.some((q) => q.time !== time)) {
    throw Error('요청한 기준일의 시세를 확인할 수 없어요.')
  }
  return dayListings(quotes)
}
