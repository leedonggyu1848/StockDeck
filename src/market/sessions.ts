import { api } from './api.ts'
import { day } from './format.ts'
import { dayMs } from './series.ts'

export type Session = { time: number; count: number; checked: number }
export const loadSessions = () => api<Session[]>('market/sessions')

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
